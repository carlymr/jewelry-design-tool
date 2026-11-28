"use client";

import { useEffect, useState } from "react";
import { RefreshCw } from "lucide-react";
import {
  EtsyApiError,
  etsyListingId,
  fetchEtsyListing,
  updateEtsyListing,
  type EtsyListingDetail,
  type EtsyUpdateRequest,
  type EtsyUpdateResult,
} from "@/lib/etsy";
import type { Design, DesignListing } from "@/lib/types";

// Pushes a design's listing to the Etsy listing it links to (GRA-59). Nothing
// is sent until the owner has seen what differs: the panel reads the listing
// as it stands on Etsy, lists only the fields that would change, and sends the
// ticked ones. Photos are never touched.

type Field = "title" | "description" | "tags" | "materials" | "price";
const FIELD_LABELS: Record<Field, string> = {
  title: "Title",
  description: "Description",
  tags: "Tags",
  materials: "Materials",
  price: "Price",
};

// Order isn't meaningful for tags or materials, and Etsy may hand them back in
// a different order than they were sent, so lists are compared as sets.
const norm = (list: string[]) => list.map((x) => x.trim().toLowerCase()).sort().join("\n");
const sameList = (a: string[], b: string[]) => norm(a) === norm(b);
const money = (n: number) => `$${n.toFixed(2)}`;

interface Change {
  field: Field;
  from: string;
  to: string;
  /** Long text is folded away behind a summary. */
  long?: boolean;
  /** Shown instead of a checkbox when the field can't be sent. */
  blocked?: string;
}

/** The fields where the design's listing differs from what's on Etsy. */
function changesBetween(etsy: EtsyListingDetail, mine: DesignListing): Change[] {
  const changes: Change[] = [];
  if (etsy.title.trim() !== mine.title.trim()) {
    changes.push({ field: "title", from: etsy.title, to: mine.title });
  }
  if (etsy.description.trim() !== mine.description.trim()) {
    changes.push({ field: "description", from: etsy.description, to: mine.description, long: true });
  }
  if (!sameList(etsy.tags, mine.tags)) {
    changes.push({ field: "tags", from: etsy.tags.join(", "), to: mine.tags.join(", ") });
  }
  // Listings generated before materials existed have none; that isn't a change.
  if (mine.materials && !sameList(etsy.materials, mine.materials)) {
    changes.push({
      field: "materials",
      from: etsy.materials.join(", "),
      to: mine.materials.join(", "),
    });
  }
  if (mine.price > 0 && (etsy.price === null || Math.abs(etsy.price - mine.price) >= 0.005)) {
    changes.push({
      field: "price",
      from: etsy.price === null ? "set per variation" : money(etsy.price),
      to: money(mine.price),
      blocked:
        etsy.price === null
          ? "This listing has no single price, so set its prices on Etsy."
          : undefined,
    });
  }
  return changes;
}

export default function EtsyUpdate({ design, listing }: { design: Design; listing: DesignListing }) {
  const listingId = etsyListingId(design.etsy_listing_url);
  const [changes, setChanges] = useState<Change[] | null>(null);
  const [chosen, setChosen] = useState<Set<Field>>(new Set());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<EtsyUpdateResult | null>(null);

  // A preview belongs to one design and one version of its listing text.
  useEffect(() => {
    setChanges(null);
    setResult(null);
    setError("");
  }, [design.id, listing]);

  if (!listingId) return null;

  const preview = async () => {
    setBusy(true);
    setError("");
    setResult(null);
    try {
      const found = changesBetween(await fetchEtsyListing(listingId), listing);
      setChanges(found);
      setChosen(new Set(found.filter((c) => !c.blocked).map((c) => c.field)));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't read the listing from Etsy.");
    } finally {
      setBusy(false);
    }
  };

  const send = async () => {
    const req: EtsyUpdateRequest = { listing_id: listingId };
    if (chosen.has("title")) req.title = listing.title;
    if (chosen.has("description")) req.description = listing.description;
    if (chosen.has("tags")) req.tags = listing.tags;
    if (chosen.has("materials")) req.materials = listing.materials ?? [];
    if (chosen.has("price")) req.price = listing.price;
    setBusy(true);
    setError("");
    try {
      setResult(await updateEtsyListing(req));
      setChanges(null);
    } catch (e) {
      const message = (e instanceof Error ? e.message : "The update failed").replace(/\.$/, "");
      // A 4xx means Etsy refused before changing anything. Anything else may
      // have landed partly, so the owner is sent to check.
      setError(
        e instanceof EtsyApiError && e.status >= 400 && e.status < 500
          ? `${message}. Nothing was changed on Etsy.`
          : `${message}. Some changes may have been saved. Check the listing on Etsy before trying again.`
      );
    } finally {
      setBusy(false);
    }
  };

  const toggle = (field: Field) =>
    setChosen((prev) => {
      const next = new Set(prev);
      if (next.has(field)) next.delete(field);
      else next.add(field);
      return next;
    });

  return (
    <div className="rounded-lg border border-gray-200 p-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="flex-1 text-sm text-gray-700">
          This design is linked to an Etsy listing.
        </span>
        {changes === null && (
          <button
            type="button"
            onClick={preview}
            disabled={busy}
            className="flex items-center rounded-lg bg-orange-600 px-3 py-2 text-sm text-white hover:bg-orange-700 disabled:opacity-50"
          >
            <RefreshCw className="mr-1 h-4 w-4" />
            {busy ? "Reading Etsy…" : "Update Etsy listing…"}
          </button>
        )}
      </div>

      {changes !== null && changes.length === 0 && (
        <p role="status" className="mt-2 text-sm text-gray-700">
          The listing on Etsy already matches this one. Nothing to update.
        </p>
      )}

      {changes !== null && changes.length > 0 && (
        <div className="mt-3 space-y-3">
          <p className="text-sm text-gray-700">
            These differ from what&apos;s on Etsy. Ticked fields will be replaced on the live
            listing. Photos aren&apos;t changed.
          </p>
          <ul className="space-y-3">
            {changes.map((c) => (
              <li key={c.field} className="text-sm">
                <label className="flex items-center gap-2 font-medium text-gray-900">
                  <input
                    type="checkbox"
                    checked={chosen.has(c.field)}
                    disabled={!!c.blocked || busy}
                    onChange={() => toggle(c.field)}
                    className="h-4 w-4"
                  />
                  {FIELD_LABELS[c.field]}
                </label>
                {c.blocked && <p className="ml-6 text-xs text-amber-800">{c.blocked}</p>}
                {c.long ? (
                  <div className="ml-6 mt-1 space-y-1 text-xs text-gray-700">
                    <details>
                      <summary className="cursor-pointer">
                        On Etsy now ({c.from.length} characters)
                      </summary>
                      <p className="mt-1 whitespace-pre-wrap">{c.from}</p>
                    </details>
                    <details>
                      <summary className="cursor-pointer">
                        Will become ({c.to.length} characters)
                      </summary>
                      <p className="mt-1 whitespace-pre-wrap">{c.to}</p>
                    </details>
                  </div>
                ) : (
                  <dl className="ml-6 mt-1 space-y-1 text-xs text-gray-700">
                    <div>
                      <dt className="inline text-gray-500">On Etsy now: </dt>
                      <dd className="inline break-words">{c.from || "(empty)"}</dd>
                    </div>
                    <div>
                      <dt className="inline text-gray-500">Will become: </dt>
                      <dd className="inline break-words">{c.to || "(empty)"}</dd>
                    </div>
                  </dl>
                )}
              </li>
            ))}
          </ul>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={send}
              disabled={busy || chosen.size === 0}
              className="rounded-lg bg-orange-600 px-4 py-2 text-sm text-white hover:bg-orange-700 disabled:opacity-50"
            >
              {busy ? "Updating…" : `Update ${chosen.size} field${chosen.size === 1 ? "" : "s"} on Etsy`}
            </button>
            <button
              type="button"
              onClick={() => setChanges(null)}
              disabled={busy}
              className="rounded-lg border border-gray-300 px-4 py-2 text-sm text-gray-800 hover:bg-gray-50 disabled:opacity-50"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {error && (
        <p role="alert" className="mt-2 text-sm text-red-700">
          {error}
        </p>
      )}
      {result && (
        <div role="status" className="mt-2 text-sm text-gray-800">
          {result.updated.length > 0 ? (
            <p>
              Updated on Etsy:{" "}
              {result.updated.map((f) => FIELD_LABELS[f as Field] ?? f).join(", ")}.
            </p>
          ) : (
            <p>Nothing was changed on Etsy.</p>
          )}
          {result.price_note && <p className="text-amber-800">{result.price_note}</p>}
        </div>
      )}
    </div>
  );
}
