"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Plus } from "lucide-react";
import { listDesigns } from "@/lib/designs";
import { designPhotoUrls } from "@/lib/design-photos";
import { listImportQueue, type ImportQueueItem } from "@/lib/import-queue";
import { DESIGN_STATUS_LABELS, type Design, type DesignStatus } from "@/lib/types";

// The home page (GRA-55): what's waiting for review from the phone, then the
// designs grouped by where they are. Archived designs wait behind a toggle.

const SECTIONS: { status: DesignStatus; title: string }[] = [
  { status: "design", title: "Designs" },
  { status: "construction", title: "In construction" },
  { status: "finished", title: "Finished, unlisted" },
  { status: "listed", title: "Listed on Etsy" },
  { status: "sold", title: "Sold" },
];

export default function DesignList() {
  const [designs, setDesigns] = useState<Design[] | null>(null);
  const [queue, setQueue] = useState<ImportQueueItem[] | null>(null);
  const [thumbs, setThumbs] = useState<Record<string, string>>({});
  const [showArchived, setShowArchived] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    Promise.all([listDesigns(), listImportQueue()])
      .then(([list, items]) => {
        setDesigns(list);
        setQueue(items);
      })
      .catch((e) => setError(e instanceof Error ? e.message : "Couldn't load your designs."));
  }, []);

  // Signed display URLs for the thumbnails, keyed by storage path.
  useEffect(() => {
    const paths = (designs ?? []).flatMap((d) => (d.thumbnail_path ? [d.thumbnail_path] : []));
    if (paths.length === 0) return;
    designPhotoUrls(paths)
      .then(setThumbs)
      .catch(() => {}); // cards still work without pictures
  }, [designs]);

  const byStatus = useMemo(() => {
    const map = new Map<DesignStatus, Design[]>();
    for (const d of designs ?? []) map.set(d.status, [...(map.get(d.status) ?? []), d]);
    return map;
  }, [designs]);

  const archived = byStatus.get("archived") ?? [];
  const loaded = designs !== null && queue !== null;

  return (
    <main className="max-w-6xl mx-auto p-4 sm:p-6">
      <div className="mb-6 flex items-center justify-between gap-3">
        <h1 className="text-2xl sm:text-3xl font-bold text-gray-900">Designs</h1>
        <Link
          href="/design/new"
          className="flex items-center gap-2 px-3 py-2 rounded-md bg-purple-700 text-white text-sm font-medium"
        >
          <Plus className="w-4 h-4" /> New design
        </Link>
      </div>

      {error && (
        <p role="alert" className="mb-4 text-sm text-red-700">
          {error}
        </p>
      )}
      {!loaded && !error && <p className="text-sm text-gray-500">Loading…</p>}

      {queue && queue.length > 0 && (
        <section className="mb-8">
          <h2 className="font-semibold text-gray-900 mb-2">To review ({queue.length})</h2>
          <ul className="divide-y divide-gray-200 border border-gray-200 rounded-lg bg-white">
            {queue.map((item) => (
              <li key={item.id}>
                <Link href={`/import?queue=${item.id}`} className="flex items-center justify-between gap-3 p-3 hover:bg-purple-50">
                  <span className="text-sm text-gray-900 truncate">
                    {item.description || "No description"}
                  </span>
                  <span className="shrink-0 text-xs text-gray-600">
                    {item.identified_at ? "Ready to review" : "Waiting to identify"}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      {SECTIONS.map(({ status, title }) => {
        const list = byStatus.get(status) ?? [];
        return (
          <Section key={status} title={title} designs={list} thumbs={thumbs} loaded={loaded} />
        );
      })}

      {archived.length > 0 && (
        <section className="mb-8">
          <button
            type="button"
            onClick={() => setShowArchived((v) => !v)}
            className="text-sm text-purple-700 hover:text-purple-900"
          >
            {showArchived ? "Hide" : "Show"} archived ({archived.length})
          </button>
          {showArchived && (
            <Grid designs={archived} thumbs={thumbs} />
          )}
        </section>
      )}
    </main>
  );
}

function Section({
  title,
  designs,
  thumbs,
  loaded,
}: {
  title: string;
  designs: Design[];
  thumbs: Record<string, string>;
  loaded: boolean;
}) {
  return (
    <section className="mb-8">
      <h2 className="font-semibold text-gray-900 mb-2">
        {title} {loaded && `(${designs.length})`}
      </h2>
      {loaded && designs.length === 0 ? (
        <p className="text-sm text-gray-500">None yet.</p>
      ) : (
        <Grid designs={designs} thumbs={thumbs} />
      )}
    </section>
  );
}

function Grid({ designs, thumbs }: { designs: Design[]; thumbs: Record<string, string> }) {
  return (
    <ul className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
      {designs.map((d) => (
        <li key={d.id}>
          <Card design={d} thumb={d.thumbnail_path ? thumbs[d.thumbnail_path] : undefined} />
        </li>
      ))}
    </ul>
  );
}

function Card({ design, thumb }: { design: Design; thumb?: string }) {
  return (
    <Link
      href={`/design/${design.id}`}
      className="block overflow-hidden rounded-lg border border-gray-200 bg-white hover:shadow-sm"
    >
      <div className="flex aspect-[4/3] items-center justify-center bg-gray-100">
        {thumb ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={thumb} alt="" className="h-full w-full object-contain" />
        ) : (
          <span className="text-xs text-gray-400">No picture yet</span>
        )}
      </div>
      <div className="p-3">
        <p className="truncate text-sm font-medium text-gray-900">{design.name}</p>
        <p className="text-xs text-gray-500">
          {DESIGN_STATUS_LABELS[design.status]}
          {design.etsy_listing_url ? " · on Etsy" : ""}
        </p>
      </div>
    </Link>
  );
}
