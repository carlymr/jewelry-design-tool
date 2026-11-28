"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Plus, Trash2 } from "lucide-react";
import EtsyListingPicker from "@/components/EtsyListingPicker";
import { etsyListingIds, type EtsyListingSummary } from "@/lib/etsy";
import { listDesigns } from "@/lib/designs";
import { designPhotoUrls } from "@/lib/design-photos";
import {
  identifyQueueItem,
  listImportQueue,
  queueEtsyListing,
  queueLabel,
  queueThumbnailUrls,
  removeImportQueueItem,
  type ImportQueueItem,
} from "@/lib/import-queue";
import { useMaterials } from "@/lib/useMaterials";
import { DESIGN_STATUS_LABELS, type Design, type DesignStatus } from "@/lib/types";

// The home page (GRA-55): the phone's queued sets to review (GRA-54), then the
// designs grouped by where they are. Archived designs wait behind a toggle.

/** The sections, in the order a piece moves through them. */
const SECTIONS: DesignStatus[] = ["design", "construction", "finished", "listed", "sold"];
/** Picture URLs are signed for an hour; refresh them before they lapse. */
const PICTURE_REFRESH_MS = 50 * 60 * 1000;

export default function DesignList() {
  const [designs, setDesigns] = useState<Design[] | null>(null);
  const [queue, setQueue] = useState<ImportQueueItem[] | null>(null);
  const [thumbs, setThumbs] = useState<Record<string, string>>({});
  // First-photo pictures for the To review rows, keyed by queue item id.
  const [queueThumbs, setQueueThumbs] = useState<Record<string, string>>({});
  const [showArchived, setShowArchived] = useState(false);
  const [error, setError] = useState("");
  // Existing Etsy listings are queued in bulk (GRA-58): each one's photos and
  // details go into the queue, to be identified and reviewed like a phone set.
  const [pickingEtsy, setPickingEtsy] = useState(false);
  // Progress and result of queueing Etsy listings, shown above the list.
  const [etsyStatus, setEtsyStatus] = useState("");

  const load = useCallback(() => {
    setError("");
    // Returned, so callers can wait for the reload (the identify loop does).
    return Promise.all([listDesigns(), listImportQueue()])
      .then(([list, items]) => {
        setDesigns(list);
        setQueue(items);
      })
      .catch((e) => setError(e instanceof Error ? e.message : "Couldn't load your designs."));
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  // Identify queued sets while this page is open (GRA-54): one at a time, so
  // each review opens with its matches already in place. A set that fails isn't
  // retried until the page is reloaded.
  const { materials, loading: materialsLoading } = useMaterials();
  const [identifying, setIdentifying] = useState<string | null>(null);
  const failedIds = useRef(new Set<string>());
  // Sets identified during this visit. Reloads can land out of order (bulk
  // queueing reloads too), and a stale one must not send a set through again.
  const identifiedIds = useRef(new Set<string>());
  const [queueNotice, setQueueNotice] = useState("");
  useEffect(() => {
    if (!queue || materialsLoading || identifying) return;
    const next = queue.find(
      (i) =>
        !i.identified_at && !failedIds.current.has(i.id) && !identifiedIds.current.has(i.id)
    );
    if (!next) return;
    setIdentifying(next.id);
    identifyQueueItem(next, materials)
      .then(() => {
        identifiedIds.current.add(next.id);
        return load();
      })
      .catch((e) => {
        failedIds.current.add(next.id);
        setQueueNotice(
          `Couldn't identify a queued set: ${e instanceof Error ? e.message : "unknown error"}. It will be tried again when you reload.`
        );
      })
      .finally(() => setIdentifying(null));
  }, [queue, materials, materialsLoading, identifying, load]);

  // Queues the chosen listings one at a time: each downloads its photos through
  // our server, so running them together would only make failures harder to
  // read. The list reloads after each, so rows appear (and identifying starts)
  // while the rest are still being added.
  const queueFromEtsy = async (listings: EtsyListingSummary[]) => {
    setPickingEtsy(false);
    const failed: string[] = [];
    for (const [i, listing] of listings.entries()) {
      setEtsyStatus(`Adding ${i + 1} of ${listings.length} from Etsy…`);
      try {
        await queueEtsyListing(listing.listing_id);
        await load();
      } catch (e) {
        failed.push(`${listing.title} (${e instanceof Error ? e.message : "unknown error"})`);
      }
    }
    const added = listings.length - failed.length;
    setEtsyStatus(
      failed.length === 0
        ? `Added ${added} from Etsy. They're identified while this page is open.`
        : `Added ${added} of ${listings.length} from Etsy. Couldn't add: ${failed.join("; ")}.`
    );
  };

  const discard = async (item: ImportQueueItem) => {
    if (!confirm(`Discard "${queueLabel(item)}" and its photos?`)) return;
    setQueueNotice("");
    try {
      await removeImportQueueItem(item);
      setQueue((prev) => prev?.filter((i) => i.id !== item.id) ?? null);
    } catch {
      setQueueNotice("Couldn't discard. Check your connection and try again.");
    }
  };

  // Pictures for the To review rows; signed like the designs' pictures.
  const queueKey = (queue ?? []).map((i) => i.id).join("|");
  useEffect(() => {
    if (!queueKey) return;
    const refresh = () =>
      queueThumbnailUrls(queue ?? [])
        .then(setQueueThumbs)
        .catch(() => {}); // rows still work without pictures
    refresh();
    const timer = setInterval(refresh, PICTURE_REFRESH_MS);
    return () => clearInterval(timer);
    // The queue is read once per load; queueKey stands for its contents.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [queueKey]);

  // Signed display URLs for the pictures, refreshed on a timer.
  const picturePaths = (designs ?? []).flatMap((d) => (d.thumbnail_path ? [d.thumbnail_path] : []));
  const picturesKey = picturePaths.join("|");
  useEffect(() => {
    if (!picturesKey) return;
    const refresh = () =>
      designPhotoUrls(picturesKey.split("|"))
        .then(setThumbs)
        .catch(() => {}); // cards still work without pictures
    refresh();
    const timer = setInterval(refresh, PICTURE_REFRESH_MS);
    return () => clearInterval(timer);
  }, [picturesKey]);

  const loaded = designs !== null && queue !== null;
  const inStatus = (status: DesignStatus) => (designs ?? []).filter((d) => d.status === status);
  const archived = inStatus("archived");
  const nothingYet = loaded && designs.length === 0 && queue.length === 0;

  return (
    <main className="max-w-6xl mx-auto p-4 sm:p-6">
      <div className="mb-6 flex items-center justify-between gap-3">
        <h1 className="text-2xl sm:text-3xl font-bold text-gray-900">Designs</h1>
        <div className="flex flex-wrap items-center justify-end gap-2">
          <button
            type="button"
            onClick={() => setPickingEtsy(true)}
            className="flex min-h-11 items-center rounded-md border border-gray-300 bg-white px-4 text-sm text-gray-900 hover:bg-gray-50"
          >
            From Etsy…
          </button>
          <Link
            href="/design/new"
            className="flex min-h-11 items-center gap-2 rounded-md bg-purple-700 px-4 text-sm font-medium text-white"
          >
            <Plus className="w-4 h-4" /> New design
          </Link>
        </div>
      </div>

      {pickingEtsy && (
        <EtsyListingPicker
          title="Queue Etsy listings to review"
          manyLabel="Add to queue"
          onClose={() => setPickingEtsy(false)}
          onPickMany={queueFromEtsy}
          hiddenIds={etsyListingIds([
            ...(designs ?? []).map((d) => d.etsy_listing_url),
            ...(queue ?? []).map((i) => i.etsy?.url),
          ])}
        />
      )}

      {etsyStatus && (
        <p role="status" className="mb-4 text-sm text-gray-700">
          {etsyStatus}
        </p>
      )}
      {error && (
        <div role="alert" className="mb-4 flex items-center justify-between gap-3 text-sm text-red-700">
          <span>Couldn&apos;t load your designs. {error}</span>
          <button type="button" onClick={load} className="min-h-11 shrink-0 px-2 underline">
            Try again
          </button>
        </div>
      )}
      {!loaded && !error && <p className="text-sm text-gray-500">Loading…</p>}

      {nothingYet && (
        <div className="rounded-lg border border-dashed border-gray-300 p-6 text-center">
          <p className="text-gray-900 font-medium">No designs yet.</p>
          <p className="mt-1 text-sm text-gray-600">
            Start one on the board, or queue photos of a finished piece from your phone.
          </p>
          <div className="mt-4 flex flex-wrap justify-center gap-3 text-sm">
            <Link href="/design/new" className="min-h-11 px-3 py-3 text-purple-700 underline">
              New design
            </Link>
            <Link href="/add" className="min-h-11 px-3 py-3 text-purple-700 underline">
              Add photos
            </Link>
          </div>
        </div>
      )}

      {loaded && !error && !nothingYet && (
        <>
          {queue.length > 0 && (
            <section className="mb-8">
              <h2 className="font-semibold text-gray-900">To review ({queue.length})</h2>
              {queueNotice && (
                <p role="alert" className="mt-2 text-sm text-red-700">
                  {queueNotice}
                </p>
              )}
              <ul className="mt-2 divide-y divide-gray-200 rounded-lg border border-gray-200 bg-white">
                {queue.map((item) => (
                  <li key={item.id} className="flex items-center">
                    <Link
                      href={`/import?queue=${item.id}`}
                      className="flex min-h-11 min-w-0 flex-1 items-center justify-between gap-3 p-3 hover:bg-purple-50"
                    >
                      {queueThumbs[item.id] ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={queueThumbs[item.id]}
                          alt=""
                          className="h-14 w-14 shrink-0 rounded-md bg-gray-100 object-cover"
                        />
                      ) : (
                        <div className="h-14 w-14 shrink-0 rounded-md bg-gray-100" />
                      )}
                      <span className="min-w-0 flex-1 truncate text-sm text-gray-900">
                        {queueLabel(item)}
                        {item.etsy && <span className="ml-2 text-xs text-gray-500">Etsy</span>}
                      </span>
                      <span className="shrink-0 text-xs text-gray-600">
                        {item.identified_at
                          ? "Ready to review"
                          : identifying === item.id
                            ? "Identifying…"
                            : "Waiting to identify"}
                      </span>
                    </Link>
                    <button
                      type="button"
                      onClick={() => discard(item)}
                      disabled={identifying === item.id}
                      aria-label={`Discard ${queueLabel(item)}, ${item.photo_paths.length} ${item.photo_paths.length === 1 ? "photo" : "photos"}`}
                      title="Discard"
                      className="flex min-h-11 min-w-11 items-center justify-center text-gray-600 hover:text-red-700 disabled:opacity-40"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {SECTIONS.map((status) => {
            const list = inStatus(status);
            return (
              <section key={status} className="mb-8">
                <h2 className="font-semibold text-gray-900">
                  {DESIGN_STATUS_LABELS[status]} ({list.length})
                </h2>
                {list.length === 0 ? (
                  <p className="mt-2 text-sm text-gray-500">None yet.</p>
                ) : (
                  <Grid designs={list} thumbs={thumbs} showStatus={false} />
                )}
              </section>
            );
          })}

          {archived.length > 0 && (
            <section className="mb-8">
              <button
                type="button"
                onClick={() => setShowArchived((v) => !v)}
                aria-expanded={showArchived}
                aria-controls="archived-designs"
                className="min-h-11 py-3 text-sm text-purple-700 hover:text-purple-900"
              >
                {showArchived ? "Hide" : "Show"} archived ({archived.length})
              </button>
              {showArchived && (
                <div id="archived-designs">
                  <Grid designs={archived} thumbs={thumbs} showStatus />
                </div>
              )}
            </section>
          )}
        </>
      )}
    </main>
  );
}

function Grid({
  designs,
  thumbs,
  showStatus,
}: {
  designs: Design[];
  thumbs: Record<string, string>;
  showStatus: boolean;
}) {
  return (
    <ul className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
      {designs.map((d) => (
        <li key={d.id}>
          <Card
            design={d}
            thumb={d.thumbnail_path ? thumbs[d.thumbnail_path] : undefined}
            showStatus={showStatus}
          />
        </li>
      ))}
    </ul>
  );
}

function Card({ design, thumb, showStatus }: { design: Design; thumb?: string; showStatus: boolean }) {
  // The section heading already names the status, so a card only adds the
  // status when it's shown alone (archived), and says "On Etsy" when a live
  // listing isn't already implied by the status.
  const onEtsy = !!design.etsy_listing_url && design.status !== "listed";
  const detail = [showStatus ? DESIGN_STATUS_LABELS[design.status] : null, onEtsy ? "On Etsy" : null]
    .filter(Boolean)
    .join(" · ");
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
        {detail && <p className="text-xs text-gray-500">{detail}</p>}
      </div>
    </Link>
  );
}
