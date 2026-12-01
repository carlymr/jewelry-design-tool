"use client";

import { useEffect, useState } from "react";
import { fetchEtsyListings, type EtsyListingSummary } from "@/lib/etsy";

// Chooses one of the connected shop's listings (GRA-53). Used to link an
// existing listing to a design and to start a design from one. A switch picks
// between the active listings and the sold-out ones (pieces that sold, whose
// designs are filed under Sold). Pages are loaded on demand, per list; the
// search narrows only the pages already loaded.
//
// With `onPickMany`, rows are checkboxes and one button hands over every
// ticked listing (GRA-58: queueing several listings at once).

interface Props {
  title: string;
  onPick?: (listing: EtsyListingSummary) => void;
  /** Multi-select: called with the ticked listings, in list order. */
  onPickMany?: (listings: EtsyListingSummary[]) => void;
  /** The multi-select button's verb, e.g. "Add to queue". */
  manyLabel?: string;
  /** Listings to leave out: ones that already have a design or are queued. */
  hiddenIds?: Set<number>;
  /** Listings to mark rather than hide (GRA-64): listing id to a short note
   * such as "Linked to Blue necklace". They stay selectable. */
  notes?: Map<number, string>;
  onClose: () => void;
}

type Source = "active" | "sold";

interface ListState {
  results: EtsyListingSummary[];
  total: number | null;
  loading: boolean;
  error: string;
}

const EMPTY_LIST: ListState = { results: [], total: null, loading: false, error: "" };

const SOURCES: { id: Source; label: string }[] = [
  { id: "active", label: "Active" },
  { id: "sold", label: "Sold out" },
];

export default function EtsyListingPicker({
  title,
  onPick,
  onPickMany,
  manyLabel = "Add",
  hiddenIds,
  notes,
  onClose,
}: Props) {
  const [picked, setPicked] = useState<Set<number>>(new Set());
  const toggle = (id: number) =>
    setPicked((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const [source, setSource] = useState<Source>("active");
  const [lists, setLists] = useState<Record<Source, ListState>>({
    active: EMPTY_LIST,
    sold: EMPTY_LIST,
  });
  const [query, setQuery] = useState("");
  const { results, total, loading, error } = lists[source];

  const patch = (which: Source, change: (l: ListState) => Partial<ListState>) =>
    setLists((prev) => ({ ...prev, [which]: { ...prev[which], ...change(prev[which]) } }));

  const loadMore = async (which: Source = source) => {
    const offset = lists[which].results.length;
    patch(which, () => ({ loading: true, error: "" }));
    try {
      const page = await fetchEtsyListings(offset, which === "sold");
      patch(which, (l) => ({ total: page.count, results: [...l.results, ...page.results] }));
    } catch (e) {
      patch(which, () => ({
        error: e instanceof Error ? e.message : "Couldn't load your Etsy listings.",
      }));
    } finally {
      patch(which, () => ({ loading: false }));
    }
  };

  // Each list loads its first page the first time it's shown; later pages
  // come from the button.
  useEffect(() => {
    const l = lists[source];
    if (l.total === null && !l.loading && !l.error) loadMore(source);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [source]);

  const q = query.trim().toLowerCase();
  const available = hiddenIds ? results.filter((l) => !hiddenIds.has(l.listing_id)) : results;
  const hiddenCount = results.length - available.length;
  const shown = q ? available.filter((l) => l.title.toLowerCase().includes(q)) : available;
  const hasMore = total !== null && results.length < total;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
      // Keys stay inside the picker so the design board's shortcuts don't fire.
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === "Escape") onClose();
      }}
    >
      <div role="dialog" aria-modal="true" aria-label={title} className="w-full max-w-lg bg-white rounded-lg shadow-xl flex flex-col max-h-[80vh]">
        <div className="flex items-center justify-between px-4 py-3 border-b border-gray-200">
          <h2 className="font-semibold text-gray-900">{title}</h2>
          <button type="button" onClick={onClose} className="text-sm text-gray-500 hover:text-gray-800">
            Close
          </button>
        </div>
        <div className="px-4 py-3 border-b border-gray-100 space-y-3">
          <div role="group" aria-label="Which listings" className="inline-flex rounded-md bg-gray-100 p-1">
            {SOURCES.map((s) => (
              <button
                key={s.id}
                type="button"
                aria-pressed={source === s.id}
                onClick={() => setSource(s.id)}
                className={`min-h-9 rounded px-3 text-sm font-medium ${
                  source === s.id ? "bg-white text-gray-900 shadow-sm" : "text-gray-600 hover:text-gray-900"
                }`}
              >
                {s.label}
              </button>
            ))}
          </div>
          {source === "sold" && (
            <p className="text-xs text-gray-600">
              Pieces that sold. A design made or linked from one is filed under Sold.
            </p>
          )}
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search loaded listings"
            aria-label="Search listings"
            className="w-full px-3 py-2 border border-gray-300 rounded-md text-sm"
          />
        </div>
        <div className="flex-1 overflow-y-auto">
          {error && <p className="px-4 py-3 text-sm text-red-700">{error}</p>}
          {hiddenCount > 0 && (
            <p className="px-4 py-2 text-xs text-gray-600">
              {hiddenCount} already imported or queued {hiddenCount === 1 ? "is" : "are"} hidden.
            </p>
          )}
          {!error && total === 0 && (
            <p className="px-4 py-3 text-sm text-gray-600">
              {source === "sold" ? "No sold-out listings in your shop." : "No active listings in your shop."}
            </p>
          )}
          <ul>
            {shown.map((l) => (
              <li key={l.listing_id} className="border-b border-gray-100 last:border-0">
                {onPickMany ? (
                  <label className="flex min-h-11 cursor-pointer items-center gap-3 px-4 py-3 text-sm text-gray-800 hover:bg-purple-50">
                    <input
                      type="checkbox"
                      checked={picked.has(l.listing_id)}
                      onChange={() => toggle(l.listing_id)}
                      className="h-4 w-4 shrink-0"
                    />
                    <span>{l.title}</span>
                  </label>
                ) : (
                  <button
                    type="button"
                    onClick={() => onPick?.(l)}
                    className="w-full text-left px-4 py-3 text-sm text-gray-800 hover:bg-purple-50"
                  >
                    {l.title}
                    {notes?.has(l.listing_id) && (
                      <span className="mt-1 block text-xs font-medium text-amber-800">
                        {notes.get(l.listing_id)}
                      </span>
                    )}
                  </button>
                )}
              </li>
            ))}
          </ul>
          {hasMore && (
            <div className="px-4 py-3">
              <button
                type="button"
                onClick={() => loadMore()}
                disabled={loading}
                className="text-sm text-purple-700 hover:text-purple-900 disabled:opacity-50"
              >
                {loading ? "Loading…" : `Load more (${results.length} of ${total})`}
              </button>
            </div>
          )}
          {loading && !hasMore && results.length === 0 && (
            <p className="px-4 py-3 text-sm text-gray-500">Loading your listings…</p>
          )}
        </div>
        {onPickMany && (
          <div className="flex items-center justify-between gap-3 border-t border-gray-200 px-4 py-3">
            <span role="status" className="text-sm text-gray-600">
              {picked.size} selected
            </span>
            <button
              type="button"
              disabled={picked.size === 0}
              // Ticked listings stay ticked when the search hides them, so the
              // hand-over reads from everything loaded, not the filtered rows.
              // Both lists count, so ticks survive switching between them.
              onClick={() =>
                onPickMany(
                  [...lists.active.results, ...lists.sold.results].filter((l) =>
                    picked.has(l.listing_id)
                  )
                )
              }
              className="min-h-11 rounded-md bg-purple-700 px-4 text-sm font-medium text-white disabled:opacity-50"
            >
              {manyLabel} ({picked.size})
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
