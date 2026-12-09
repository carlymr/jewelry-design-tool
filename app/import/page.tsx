"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import PieceImport from "@/components/PieceImport";
import { loadEtsySeed, type EtsyOrigin } from "@/lib/etsy-import";
import { listImportQueue, loadImportQueuePhotos, type ImportQueueItem } from "@/lib/import-queue";
import { IMPORTED_DESIGN_KEY } from "@/lib/piece-import";
import { useMaterials } from "@/lib/useMaterials";
import type { Design, DesignListing } from "@/lib/types";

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
  etsySold?: boolean;
  queueItem?: ImportQueueItem;
}

/** The seed fields a design takes from its Etsy listing. */
const fromOrigin = (o: EtsyOrigin) => ({
  etsyUrl: o.url,
  name: o.name,
  etsyListing: o.listing ?? undefined,
  etsySold: o.sold ?? false,
});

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
        return {
          photos: await loadImportQueuePhotos(item),
          description: item.description,
          queueItem: item,
          // A queued Etsy listing carries the same details a direct import does.
          ...(item.etsy ? fromOrigin(item.etsy) : {}),
        };
      }
      if (etsyId) {
        const etsy = await loadEtsySeed(Number(etsyId));
        return { photos: etsy.photos, description: etsy.description, ...fromOrigin(etsy.origin) };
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
        etsySold={seed?.etsySold}
        queueItem={seed?.queueItem}
      />
    </main>
  );
}
