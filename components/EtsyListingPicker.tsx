"use client";

import { useEffect, useState } from "react";
import { fetchEtsyListings, type EtsyListingSummary } from "@/lib/etsy";

// Chooses one of the connected shop's active listings (GRA-53). Used to link
// an existing listing to a design and to start a design from one. Pages are
// loaded on demand; the search narrows only the pages already loaded.

interface Props {
  title: string;
  onPick: (listing: EtsyListingSummary) => void;
  onClose: () => void;
}

export default function EtsyListingPicker({ title, onPick, onClose }: Props) {
  const [results, setResults] = useState<EtsyListingSummary[]>([]);
  const [total, setTotal] = useState<number | null>(null);
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const loadMore = async () => {
    setLoading(true);
    setError("");
    try {
      const page = await fetchEtsyListings(results.length);
      setTotal(page.count);
      setResults((prev) => [...prev, ...page.results]);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't load your Etsy listings.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadMore();
    // Loads the first page once; later pages come from the button.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const q = query.trim().toLowerCase();
  const shown = q ? results.filter((l) => l.title.toLowerCase().includes(q)) : results;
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
        <div className="px-4 py-3 border-b border-gray-100">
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
          {!error && total === 0 && (
            <p className="px-4 py-3 text-sm text-gray-600">No active listings in your shop.</p>
          )}
          <ul>
            {shown.map((l) => (
              <li key={l.listing_id} className="border-b border-gray-100 last:border-0">
                <button
                  type="button"
                  onClick={() => onPick(l)}
                  className="w-full text-left px-4 py-3 text-sm text-gray-800 hover:bg-purple-50"
                >
                  {l.title}
                </button>
              </li>
            ))}
          </ul>
          {hasMore && (
            <div className="px-4 py-3">
              <button
                type="button"
                onClick={loadMore}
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
      </div>
    </div>
  );
}
