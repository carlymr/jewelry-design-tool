"use client";

import { useEffect, useRef, useState } from "react";
import { ExternalLink, RefreshCw } from "lucide-react";
import {
  EtsyApiError,
  etsyListingId,
  fetchEtsyListing,
  updateEtsyListing,
  type EtsyListingDetail,
  type EtsyUpdateRequest,
  type EtsyUpdateResult,
} from "@/lib/etsy";
import { cleanMaterials, cleanTags, cleanTitle } from "@/lib/etsy-text";
import {
  formatListedPackage,
  formatPackage,
  samePackage,
  type Package,
  type ResolvedShipping,
} from "@/lib/shipping";
import type { Design, DesignListing } from "@/lib/types";

// Pushes a design's listing to the Etsy listing it links to (GRA-59). The
// listing may be live, so the preview is the safety mechanism: the panel reads
// the listing from Etsy, shows only the fields that would change, and sends the
// ones the owner ticks. The values compared and shown are the cleaned ones
// (lib/etsy-text.ts), the same text the route sends, so "Will become" is what
// lands on Etsy. Photos are never touched, and no field is ever cleared.

type Field = "title" | "description" | "tags" | "materials" | "package" | "price";
const FIELD_LABELS: Record<Field, string> = {
  title: "Title",
  description: "Description",
  tags: "Tags",
  materials: "Materials",
  package: "Package weight and size",
  price: "Price",
};
/** Ticked to begin with. Description and price are the ones that hurt when
 * they're wrong on a live listing, so the owner ticks those deliberately. The
 * package is ticked too, unless it's only a suggested preset (see `preview`). */
const TICKED_BY_DEFAULT: Field[] = ["title", "tags", "materials", "package"];

// Order isn't meaningful for tags or materials, and Etsy may hand them back in
// a different order than they were sent, so lists are compared as sets.
const norm = (list: string[]) =>
  list.map((x) => x.trim().replace(/\s+/g, " ").toLowerCase()).sort().join("\n");
const sameList = (a: string[], b: string[]) => norm(a) === norm(b);
const money = (n: number) => `$${n.toFixed(2)}`;

interface Change {
  field: Field;
  from: string;
  to: string;
  /** Long text is shown in folding blocks. */
  long?: boolean;
  /** Shown instead of a working checkbox when the field can't be sent. */
  blocked?: string;
}

/** What the route would send for this listing: the design's text after Etsy's
 * rules. */
function cleaned(mine: DesignListing, pkg: Package | null) {
  return {
    package: pkg,
    title: cleanTitle(mine.title),
    description: mine.description.trim(),
    tags: cleanTags(mine.tags),
    materials: cleanMaterials(mine.materials ?? []),
    price: Number(mine.price.toFixed(2)),
  };
}

/** The fields where the design's listing differs from what's on Etsy. A field
 * the design has nothing for is never offered: this panel doesn't clear. */
function changesBetween(etsy: EtsyListingDetail, mine: ReturnType<typeof cleaned>): Change[] {
  const changes: Change[] = [];
  if (mine.title && etsy.title.trim() !== mine.title) {
    changes.push({ field: "title", from: etsy.title, to: mine.title });
  }
  if (mine.description && etsy.description.trim() !== mine.description) {
    changes.push({ field: "description", from: etsy.description, to: mine.description, long: true });
  }
  if (mine.tags.length > 0 && !sameList(etsy.tags, mine.tags)) {
    changes.push({ field: "tags", from: etsy.tags.join(", "), to: mine.tags.join(", ") });
  }
  if (mine.materials.length > 0 && !sameList(etsy.materials, mine.materials)) {
    changes.push({
      field: "materials",
      from: etsy.materials.join(", "),
      to: mine.materials.join(", "),
    });
  }
  if (mine.package && !samePackage(etsy.package, mine.package)) {
    changes.push({
      field: "package",
      from: formatListedPackage(etsy.package),
      to: formatPackage(mine.package),
    });
  }
  if (mine.price > 0 && (etsy.price === null || Math.abs(etsy.price - mine.price) >= 0.005)) {
    changes.push({
      field: "price",
      from: etsy.price === null ? "no single price" : money(etsy.price),
      to: money(mine.price),
      blocked:
        etsy.price === null
          ? "Can't be updated here: this listing has no single price. Set its prices on Etsy."
          : undefined,
    });
  }
  return changes;
}

/** "title", "title and price", "title, tags and price". */
const listed = (fields: Field[]) => {
  const names = fields.map((f) => FIELD_LABELS[f].toLowerCase());
  return names.length <= 1
    ? names.join("")
    : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
};

interface Props {
  design: Design;
  listing: DesignListing;
  /** The design's package from its shipping preset or override (GRA-65);
   * null until the presets have loaded. */
  shipping: ResolvedShipping | null;
  /** The listing has edits not yet saved to the design (or a save failed).
   * Etsy must not get text the design doesn't hold. */
  unsaved: boolean;
}

export default function EtsyUpdate({ design, listing, shipping, unsaved }: Props) {
  const listingId = etsyListingId(design.etsy_listing_url);
  const [changes, setChanges] = useState<Change[] | null>(null);
  const [chosen, setChosen] = useState<Set<Field>>(new Set());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<EtsyUpdateResult | null>(null);
  const [stale, setStale] = useState(false);

  // A preview belongs to one design and one version of its listing text and
  // package. An edit closes it, and says so, since the values shown are no
  // longer right.
  const pkg = shipping?.package ?? null;
  const pkgKey = pkg ? formatPackage(pkg) : "";
  const previewOpen = useRef(false);
  previewOpen.current = changes !== null;
  useEffect(() => {
    if (previewOpen.current) setStale(true);
    setChanges(null);
    setError("");
  }, [listing, pkgKey]);
  useEffect(() => {
    setChanges(null);
    setResult(null);
    setError("");
    setStale(false);
  }, [design.id]);

  if (!listingId) return null;
  const mine = cleaned(listing, pkg);
  const editUrl = `https://www.etsy.com/your/shops/me/listing-editor/edit/${listingId}`;

  const suggestedOnly = !!shipping?.suggested && !shipping.overridden;

  const preview = async () => {
    setBusy(true);
    setError("");
    setResult(null);
    setStale(false);
    try {
      const found = changesBetween(await fetchEtsyListing(listingId), mine);
      setChanges(found);
      setChosen(
        new Set(
          found
            .filter((c) => !c.blocked && TICKED_BY_DEFAULT.includes(c.field))
            // A preset nobody picked for this design is a guess from the
            // materials: offered, but not ticked onto a live listing.
            .filter((c) => c.field !== "package" || !suggestedOnly)
            .map((c) => c.field)
        )
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't read the listing from Etsy.");
    } finally {
      setBusy(false);
    }
  };

  const send = async () => {
    const req: EtsyUpdateRequest = { listing_id: listingId };
    if (chosen.has("title")) req.title = mine.title;
    if (chosen.has("description")) req.description = mine.description;
    if (chosen.has("tags")) req.tags = mine.tags;
    if (chosen.has("materials")) req.materials = mine.materials;
    if (chosen.has("package") && mine.package) req.package = mine.package;
    if (chosen.has("price")) req.price = mine.price;
    setBusy(true);
    setError("");
    try {
      setResult(await updateEtsyListing(req));
      setChanges(null);
    } catch (e) {
      const message = (e instanceof Error ? e.message : "The update failed").replace(/\.$/, "");
      const refused = e instanceof EtsyApiError && e.status < 500;
      // A 4xx means the request was refused before anything changed. Anything
      // else may have landed partly, so the preview is closed: the next step is
      // a fresh read of what's on Etsy, not a second send of the same ticks.
      if (!refused) setChanges(null);
      setError(
        refused
          ? `${message}. Nothing was changed on Etsy.`
          : `${message}. Some changes may have been saved. Check the listing on Etsy, then preview again.`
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
  const chosenFields = (changes ?? []).map((c) => c.field).filter((f) => chosen.has(f));

  return (
    <section aria-labelledby="etsy-update-heading" className="rounded-lg border border-gray-200 p-3">
      <div className="flex flex-wrap items-center gap-2">
        <h3 id="etsy-update-heading" className="flex-1 text-sm font-medium text-gray-900">
          Linked Etsy listing{" "}
          <a
            href={editUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center font-normal text-orange-700 underline"
          >
            Open on Etsy
            <ExternalLink className="ml-1 h-3 w-3" aria-hidden />
          </a>
        </h3>
        {changes === null && (
          <button
            type="button"
            onClick={preview}
            disabled={busy || unsaved}
            className="flex items-center rounded-lg bg-orange-600 px-3 py-2 text-sm text-white hover:bg-orange-700 disabled:opacity-50"
          >
            <RefreshCw className="mr-1 h-4 w-4" aria-hidden />
            {busy ? "Reading Etsy…" : "Update this listing…"}
          </button>
        )}
      </div>
      <p className="mt-1 text-xs text-gray-600">
        Changes the listing this design links to. To make a separate new listing, publish a draft
        below.
      </p>
      {unsaved && (
        <p role="status" className="mt-2 text-sm text-gray-700">
          Waiting for your changes to save to the design before Etsy can be updated.
        </p>
      )}
      {stale && changes === null && !unsaved && (
        <p role="status" className="mt-2 text-sm text-gray-700">
          The listing or its package changed, so the preview was closed. Preview again to see the difference.
        </p>
      )}

      {changes !== null && shipping && !pkg && (
        <p role="status" className="mt-2 text-sm text-amber-800">
          Package weight and size aren&apos;t included: this design has none yet. Finish them under
          Shipping on this page.
        </p>
      )}

      {changes !== null && changes.length === 0 && (
        <p role="status" className="mt-2 text-sm text-gray-700">
          The listing on Etsy already matches this one. Nothing to update.
        </p>
      )}

      {changes !== null && changes.length > 0 && (
        <div className="mt-3 space-y-3">
          <p className="text-sm text-gray-800">
            These differ from what&apos;s on Etsy. Ticked fields are saved to Etsy straight away and
            replace what&apos;s there now. That can&apos;t be undone from here, so copy anything you
            want to keep first. Photos aren&apos;t changed.
          </p>
          <ul className="space-y-3">
            {changes.map((c) => {
              const noteId = `etsy-update-${c.field}-note`;
              return (
                <li key={c.field} className="text-sm">
                  <label className="flex items-center gap-2 font-medium text-gray-900">
                    <input
                      type="checkbox"
                      checked={chosen.has(c.field)}
                      disabled={!!c.blocked || busy}
                      onChange={() => toggle(c.field)}
                      aria-describedby={noteId}
                      className="h-4 w-4"
                    />
                    {FIELD_LABELS[c.field]}
                  </label>
                  <div id={noteId} className="ml-6 mt-1 space-y-1 text-xs text-gray-700">
                    {c.blocked && <p className="text-amber-800">{c.blocked}</p>}
                    {c.field === "package" && (
                      <p className="text-gray-600">
                        {suggestedOnly
                          ? `From the ${shipping?.preset?.name || "Unnamed"} preset, which was suggested from the materials and not picked for this design. Calculated shipping is priced from these.`
                          : "From this design's Shipping card. Calculated shipping is priced from these."}
                      </p>
                    )}
                    {c.field === "price" && !c.blocked && (
                      <p className="text-gray-600">
                        Etsy keeps price with stock, so the stock count is read and sent back
                        unchanged alongside the new price.
                      </p>
                    )}
                    {c.long ? (
                      <>
                        <details>
                          <summary className="cursor-pointer">
                            On Etsy now ({c.from.length} characters)
                          </summary>
                          <p className="mt-1 whitespace-pre-wrap">{c.from}</p>
                        </details>
                        <details open>
                          <summary className="cursor-pointer">
                            Will become ({c.to.length} characters)
                          </summary>
                          <p className="mt-1 whitespace-pre-wrap">{c.to}</p>
                        </details>
                      </>
                    ) : (
                      <dl className="space-y-1">
                        <div>
                          <dt className="inline text-gray-500">On Etsy now: </dt>
                          <dd className="inline break-words">{c.from || "(empty)"}</dd>
                        </div>
                        <div>
                          <dt className="inline text-gray-500">Will become: </dt>
                          <dd className="inline break-words">{c.to}</dd>
                        </div>
                      </dl>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={send}
              disabled={busy || unsaved || chosenFields.length === 0}
              className="rounded-lg bg-orange-600 px-4 py-2 text-sm text-white hover:bg-orange-700 disabled:opacity-50"
            >
              {busy
                ? "Updating…"
                : chosenFields.length === 0
                  ? "Tick what to replace"
                  : `Replace ${listed(chosenFields)} on Etsy`}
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
      {result &&
        (result.price_note ? (
          // Part of the update didn't go through: a warning, not a routine status.
          <div role="alert" className="mt-2 rounded-md bg-amber-50 p-2 text-sm text-amber-900">
            <p className="font-medium">Partly updated</p>
            {result.updated.length > 0 && (
              <p>Saved on Etsy: {listed(result.updated as Field[])}.</p>
            )}
            <p>{result.price_note}</p>
          </div>
        ) : (
          <p role="status" className="mt-2 text-sm text-gray-800">
            {result.updated.length > 0
              ? `Updated on Etsy: ${listed(result.updated as Field[])}.`
              : "Nothing was changed on Etsy."}
          </p>
        ))}
    </section>
  );
}
