"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import PieceImport from "@/components/PieceImport";
import { fetchEtsyListing, fetchEtsyListingImage } from "@/lib/etsy";
import { listImportQueue, loadImportQueuePhotos, type ImportQueueItem } from "@/lib/import-queue";
import { IMPORTED_DESIGN_KEY } from "@/lib/piece-import";
import { useMaterials } from "@/lib/useMaterials";
import { MAX_DESIGN_PHOTOS, type Design, type DesignListing } from "@/lib/types";

// The photo import as its own page (GRA-54), so the design board isn't on
// screen behind it. `?queue=<id>` opens a queued set, and `?etsy=<listing id>`
// starts from an Etsy listing; with neither, it starts from photos chosen here.
// Once a design is saved, the board opens it.

interface Seed {
  photos: File[];
  description: string | null;
  etsyUrl?: string;
  /** The design's starting name and saved listing, from an Etsy listing. */
  name?: string;
  etsyListing?: DesignListing;
  queueItem?: ImportQueueItem;
}

/** The identify hint for an Etsy listing: its title, then the sentences of its
 * description that state a size, since listing photos rarely show a ruler.
 * Identify takes 300 characters. */
function identifyHint(title: string, description: string): string {
  // "in" counts as inches only when it isn't a phrase like "1 in stock". No
  // lookbehind anywhere: older Safari can't parse one.
  const size =
    /\d\s*(?:"|”|''|inch|cm\b|mm\b|in\b(?!\s+(?:stock|a|an|the|each|one|every|my|our|this)\b))/i;
  const sized = description
    .split(/[.!?]\s+|\n+/)
    .map((s) => s.trim())
    .filter((s) => size.test(s));
  // The title is capped so the size sentences keep room in the hint.
  return [title.slice(0, 140), ...sized].join(". ").slice(0, 300);
}

const errorText = (e: unknown) => (e instanceof Error ? e.message : "unknown error");

export default function ImportPage() {
  const router = useRouter();
  const { materials, loading: materialsLoading, refresh } = useMaterials();
  const [seed, setSeed] = useState<Seed | null>(null);
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const [error, setError] = useState("");

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const queueId = params.get("queue");
    const etsyId = params.get("etsy");
    const load = async (): Promise<Seed | null> => {
      if (queueId) {
        const item = (await listImportQueue()).find((i) => i.id === queueId);
        if (!item) throw new Error("That queue item is no longer there.");
        return { photos: await loadImportQueuePhotos(item), description: item.description, queueItem: item };
      }
      if (etsyId) {
        const detail = await fetchEtsyListing(Number(etsyId));
        // Every photo the design can hold is kept; identify is sent the first
        // few (PieceImport slices them).
        const photos = await Promise.all(
          detail.image_ids
            .slice(0, MAX_DESIGN_PHOTOS)
            .map((imageId, i) => fetchEtsyListingImage(detail.listing_id, imageId, i))
        );
        return {
          photos,
          description: identifyHint(detail.title, detail.description),
          etsyUrl: detail.url,
          name: detail.title.slice(0, 120),
          // The listing as it stands on Etsy becomes the design's listing, so
          // pricing starts from the current text and price (GRA-58).
          // A listing with no single price isn't saved: a $0 listing would
          // show as the price and fail to publish. The name and photos still
          // carry over.
          etsyListing:
            detail.price && detail.price > 0
              ? {
                  title: detail.title,
                  description: detail.description,
                  tags: detail.tags,
                  materials: detail.materials,
                  price: detail.price,
                }
              : undefined,
        };
      }
      return null;
    };
    load()
      .then((s) => {
        setSeed(s);
        setStatus("ready");
      })
      .catch((e) => {
        setError(`Couldn't open that: ${errorText(e)}`);
        setStatus("error");
      });
  }, []);

  if (status === "error") {
    return (
      <main className="mx-auto max-w-4xl p-6">
        <p className="text-red-700 text-sm">{error}</p>
        <Link href="/" className="mt-4 inline-block text-sm text-purple-700 hover:text-purple-900">
          Back to the design board
        </Link>
      </main>
    );
  }
  if (status === "loading" || materialsLoading) {
    return <main className="mx-auto max-w-4xl p-6 text-sm text-gray-500">Loading…</main>;
  }

  const leave = () => router.push("/");

  return (
    <main>
      <PieceImport
        variant="page"
        materials={materials}
        onClose={leave}
        onImported={(design: Design, notice: string | null) => {
          // The board reads this once on arrival and opens the new design.
          sessionStorage.setItem(IMPORTED_DESIGN_KEY, JSON.stringify({ design, notice }));
          router.push(`/design/${design.id}`);
        }}
        onMaterialsChanged={refresh}
        initialPhotos={seed?.photos}
        initialDescription={seed?.description ?? undefined}
        etsyListingUrl={seed?.etsyUrl}
        initialName={seed?.name}
        etsyListing={seed?.etsyListing}
        queueItem={seed?.queueItem}
      />
    </main>
  );
}
