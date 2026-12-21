"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ChevronDown, ChevronRight, ExternalLink, X } from "lucide-react";
import BeadSwatch from "@/components/BeadSwatch";
import PhotoVisualButton from "@/components/PhotoVisualButton";
import type { PhotoPatch } from "@/components/PhotoReview";
import { LotPanel } from "@/components/LotSpecify";
import {
  clearMaterialFace,
  getMaterial,
  listLotItems,
  replaceMaterialFace,
  setCabochonTurn,
  updateMaterial,
} from "@/lib/materials";
import { faceUrlOf, useFaceUrls, type FaceImage } from "@/lib/material-faces";
import { getOrder, receiptPageUrl, receiptUrls } from "@/lib/orders";
import { generateVisualForName } from "@/lib/visuals";
import {
  formatSizeMm,
  stoneTurn,
  hangsBelow,
  turns,
  type StoneTurn,
} from "@/lib/bead-visual";
import {
  applyDraftFields,
  draftHangs,
  parseDraftSize,
  previewVisual,
  visualDraftOf,
  type VisualDraft,
} from "@/lib/visual-draft";
import {
  ColorFields,
  fieldClass,
  LotToggle,
  parseStockDraft,
  StockFields,
  updateStock,
  VisualFields,
  type StockDraft,
  type VisualField,
} from "@/components/MaterialFields";
import { isGeneric } from "@/lib/generic-catalog";
import { isLot, lotPrice } from "@/lib/lots";
import type { Material, Order } from "@/lib/types";

// The one place a material's details are viewed and edited — opened from the
// inventory table's pencil and the palette's details button, so the two
// surfaces can't drift apart (GRA-35).

/** Where a material came from: order header, listing line, receipt link.
 * Rendered inside the detail modal and as the inventory table's inline peek. */

/** The turn choices, worded for a piece hanging below the string and for one
 * strung inline (a bead, or a stone drilled through). */
const HANGING_TURNS: [StoneTurn, string][] = [
  [0, "0° — length across the string"],
  [90, "90° — length up and down (default)"],
  [180, "180° — length across, flipped over"],
  [270, "270° — length up and down, flipped over"],
];
const INLINE_TURNS: [StoneTurn, string][] = [
  [0, "0° — length along the string, drilled through the length (default)"],
  [90, "90° — drilled across the width"],
  [180, "180° — length along the string, flipped end to end"],
  [270, "270° — drilled across the width, flipped over"],
];
export function SourcePanel({
  material,
  order,
  lot,
  onError,
}: {
  material: Material;
  order: Order | undefined;
  /** The lot this row was specified from, when it was (GRA-36). */
  lot?: Material | null;
  onError: (message: string) => void;
}) {
  const src = material.source;

  // The receipt is a plain link, signed as the panel opens: a tab opened from
  // script after the click is a pop-up to the browser, and gets blocked.
  const receiptPath = order?.receipt_path ?? null;
  const [receipt, setReceipt] = useState<{ path: string; url: string } | null>(null);
  useEffect(() => {
    if (!receiptPath) return;
    let stale = false;
    receiptUrls([receiptPath])
      .then((urls) => {
        const url = urls.get(receiptPath);
        if (stale) return;
        if (url) setReceipt({ path: receiptPath, url });
        else onError("Couldn't make the link to the receipt. Close this and open it again to retry.");
      })
      .catch(() => {
        if (!stale) onError("Couldn't make the link to the receipt. Close this and open it again to retry.");
      });
    return () => {
      stale = true;
    };
    // onError is the modal's setter; a new function each render must not re-sign.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [receiptPath]);
  const receiptHref =
    receipt && receipt.path === receiptPath ? receiptPageUrl(receipt.url, receipt.path, src?.page) : null;

  return (
    <div className="text-xs text-gray-600 bg-purple-50/60 border border-purple-100 rounded-md px-3 py-2 space-y-1">
      {order && (
        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
          <span className="font-medium text-gray-800">
            {order.platform}
            {order.seller ? ` · ${order.seller}` : ""}
          </span>
          <span>order {order.order_number}</span>
          {order.order_date && <span>· {order.order_date}</span>}
          {order.total != null && <span>· ${Number(order.total).toFixed(2)} total</span>}
          {order.receipt_path &&
            (receiptHref ? (
              <a
                href={receiptHref}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-purple-700 hover:underline"
              >
                <ExternalLink className="w-3 h-3" /> View receipt
                {src?.page ? ` (p. ${src.page})` : ""}
              </a>
            ) : (
              <span className="inline-flex items-center gap-1 text-gray-400">
                <ExternalLink className="w-3 h-3" /> View receipt
              </span>
            )
          )}
        </div>
      )}
      {src && (
        <>
          <div className="text-gray-700">{src.listing_title}</div>
          {src.variation && <div className="font-mono text-gray-800">{src.variation}</div>}
          <div>${src.line_price.toFixed(2)} paid for this line</div>
        </>
      )}
      {material.lot_id && (
        <div className="text-teal-800">
          Specified from the lot{lot ? ` "${lot.name}"` : ""}: ${Number(material.lot_cost ?? 0).toFixed(2)}
          {lot ? ` of its $${lotPrice(lot).toFixed(2)}` : ""}
        </div>
      )}
    </div>
  );
}

/** One titled group of the modal's fields. With `onToggle` its heading is a
 * button that shows or hides the fields; `summary` stands in while hidden. */
function Section({
  title,
  children,
  open = true,
  onToggle,
  summary,
}: {
  title: string;
  children: ReactNode;
  open?: boolean;
  onToggle?: () => void;
  summary?: ReactNode;
}) {
  const heading = "text-[11px] font-semibold uppercase tracking-wide text-gray-500";
  return (
    <section className="py-4 first:pt-0 last:pb-0 space-y-3">
      {onToggle ? (
        <button
          type="button"
          onClick={onToggle}
          aria-expanded={open}
          className="w-full flex items-center justify-between gap-3 text-left rounded hover:bg-gray-50 -mx-1 px-1 py-0.5"
        >
          <span className={`${heading} inline-flex items-center gap-1`}>
            {open ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
            {title}
          </span>
          {!open && summary && (
            <span className="text-[11px] text-gray-400 inline-flex items-center gap-1.5 min-w-0">{summary}</span>
          )}
        </button>
      ) : (
        <h3 className={heading}>{title}</h3>
      )}
      {open && children}
    </section>
  );
}

interface Props {
  material: Material;
  onClose: () => void;
  onChanged: () => Promise<void>;
  /** Post-save warnings (e.g. a failed visual refresh) go to the parent's
   * error banner, since the modal is gone by then. */
  onError: (message: string) => void;
  /** How many of this material designs have used up (GRA-70), so a count
   * from a photo of what's on hand becomes stock; undefined where unknown. */
  used?: number | null;
}

/** A cabochon's face photo (GRA-15): the real stone, drawn clipped to its
 * outline on the board. Writes straight to the row, like the camera button,
 * so an upload is never left unrecorded. */
function FacePhoto({
  material,
  faceUrl,
  onChanged,
  onError,
}: {
  material: Material;
  faceUrl: FaceImage | null;
  onChanged: () => Promise<void>;
  onError: (message: string) => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);

  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    onError("");
    try {
      await action();
    } catch (e) {
      onError(`"${material.name}": ${e instanceof Error ? e.message : "Couldn't update the face photo"}`);
    } finally {
      setBusy(false);
    }
  };

  const replace = (file: File) =>
    run(async () => {
      await replaceMaterialFace(material, file);
      await onChanged();
    });

  const remove = () => {
    if (!window.confirm("Remove this face photo? The board will draw the generated face instead.")) {
      return;
    }
    return run(async () => {
      await clearMaterialFace(material);
      await onChanged();
    });
  };

  return (
    <div className="flex items-center gap-3">
      <span className="w-16 h-16 shrink-0 rounded-lg bg-gray-100 border border-gray-200 overflow-hidden flex items-center justify-center">
        {faceUrl ? (
          <img
            src={faceUrl.href}
            alt={`Face photo of ${material.name}`}
            className="w-full h-full object-cover"
          />
        ) : (
          <span role="status" className="text-[10px] text-gray-400 text-center leading-tight px-1">
            {material.face_path ? "Loading…" : "No face photo"}
          </span>
        )}
      </span>
      <div className="flex flex-col gap-1 text-xs min-w-0">
        <span className="text-gray-400">
          Shown cropped to the stone&apos;s outline, centered on the photo. Use a close-up with the stone in the middle.
        </span>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => inputRef.current?.click()}
            disabled={busy}
            aria-label={material.face_path ? "Replace face photo" : "Upload face photo"}
            aria-busy={busy}
            className="px-2 py-1 border border-purple-300 rounded text-purple-700 hover:bg-purple-50 disabled:opacity-50"
          >
            {busy ? "Saving…" : material.face_path ? "Replace" : "Upload"}
          </button>
          {material.face_path && (
            <button
              type="button"
              onClick={remove}
              disabled={busy}
              aria-label="Remove face photo"
              className="px-2 py-1 border border-gray-300 rounded text-gray-600 hover:bg-gray-50 disabled:opacity-50"
            >
              Remove
            </button>
          )}
        </div>
      </div>
      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        aria-label="Face photo file"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) replace(file);
          e.target.value = "";
        }}
      />
    </div>
  );
}

export default function MaterialDetailModal({
  material,
  onClose,
  onChanged,
  onError,
  used,
}: Props) {
  const [name, setName] = useState(material.name);
  const [stock, setStock] = useState<StockDraft>(() =>
    updateStock(
      {
        category: material.category,
        unit_cost: String(material.unit_cost),
        unit_type: material.unit_type,
        quantity: String(material.quantity),
        is_lot: material.is_lot,
        lot_price: lotPrice(material).toFixed(2),
        total: "",
        cost_basis: "unit",
      },
      {}
    )
  );
  // Null when the row has no visual yet: there is nothing to correct.
  const [look, setLook] = useState<VisualDraft | null>(() =>
    material.visual ? visualDraftOf(material.visual) : null
  );
  const [regenVisual, setRegenVisual] = useState(false);
  const regenTouched = useRef(false);
  // Which visual fields the owner changed: those outrank a regenerated visual.
  const touched = useRef(new Set<VisualField>());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  // The photo itself is shown here, so this asks for the original.
  const faceUrls = useFaceUrls([material.face_path], "full");
  // Focus the dialog rather than a field: a field would bring up the keyboard
  // on mobile, but keyboard users still need focus to start inside the dialog.
  const dialogRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    dialogRef.current?.focus();
  }, []);
  const generic = isGeneric(material);
  // The draft's flag, not the row's: relabeling happens as the box is ticked.
  const lot = stock.is_lot;

  // Lots (GRA-36): the lot a row came from, and a lot's own specified rows —
  // fetched here for the same reason as the order below.
  const [parentLot, setParentLot] = useState<Material | null>(null);
  const [lotItems, setLotItems] = useState<Material[]>([]);
  useEffect(() => {
    let stale = false;
    if (material.lot_id) {
      getMaterial(material.lot_id)
        .then((m) => {
          if (!stale) setParentLot(m);
        })
        .catch(() => {});
    }
    if (material.is_lot) {
      listLotItems(material.id)
        .then((rows) => {
          if (!stale) setLotItems(rows);
        })
        .catch(() => {});
    }
    return () => {
      stale = true;
    };
  }, [material.id, material.lot_id, material.is_lot]);

  // Provenance: the modal fetches its own order so either surface can open it
  // without carrying an orders map around.
  const [order, setOrder] = useState<Order | undefined>(undefined);
  useEffect(() => {
    if (!material.order_id) return;
    let stale = false;
    getOrder(material.order_id)
      .then((o) => {
        if (!stale && o) setOrder(o);
      })
      .catch(() => {});
    return () => {
      stale = true;
    };
  }, [material.order_id]);

  const setStockDraft = (patch: Partial<StockDraft>) => setStock((f) => updateStock(f, patch));
  const setLookDraft = (patch: Partial<VisualDraft>, field: VisualField) => {
    touched.current.add(field);
    setLook((d) => (d ? { ...d, ...patch } : d));
  };

  // A photo's accepted changes are already on the row; take them into the
  // draft too, or Save would write the old values back over them.
  const takePhotoPatch = async (patch?: PhotoPatch) => {
    await onChanged();
    if (!patch) return;
    if (patch.name) {
      setName(patch.name);
      // The row already has the new name, and its visual came from the photo.
      regenTouched.current = false;
      setRegenVisual(false);
    }
    if (patch.quantity != null) setStockDraft({ quantity: String(patch.quantity) });
    if (patch.visual) {
      setLook(visualDraftOf(patch.visual));
      touched.current.clear();
    }
  };

  // A rename usually means the visual (derived from the name) is wrong too, so
  // renaming auto-checks the regenerate box — until the owner toggles it.
  const handleName = (value: string) => {
    setName(value);
    if (!regenTouched.current) setRegenVisual(value.trim() !== material.name);
  };

  // What Save would draw: the stored visual with the form's edits so far.
  const preview = useMemo(
    () => (material.visual && look && !lot ? previewVisual(material.visual, look) : material.visual),
    [material.visual, look, lot]
  );
  const face = faceUrlOf(material, faceUrls);
  const showLook = !!look && !lot;
  // Color and finish starts collapsed for a stone with a face photo, and
  // follows the photo being added or removed until the owner toggles it.
  const hasFace = !!material.face_path && look?.shape === "cabochon";
  const [colorOverride, setColorOverride] = useState<boolean | null>(null);
  const colorOpen = !hasFace || (colorOverride ?? false);

  const handleSave = async () => {
    setBusy(true);
    setError("");
    try {
      const trimmed = name.trim();
      if (!trimmed) throw new Error("Material name is required");
      const { quantity, unit_cost } = parseStockDraft(stock, generic);
      // Size (GRA-46): only validated when the owner edited it, so a row with
      // an odd stored value can still have its other fields saved. Checked
      // before anything is written so a rejected size leaves the row untouched.
      const edited = touched.current;
      if (look && edited.has("size")) parseDraftSize(look);
      await updateMaterial(material.id, {
        name: trimmed,
        category: stock.category,
        unit_cost,
        unit_type: stock.unit_type.trim() || "piece",
        ...(quantity === null ? {} : { quantity }),
        ...(generic ? {} : { is_lot: stock.is_lot }),
      });
      const prior = material.visual;
      let regenError: string | null = null;
      let base = prior;
      let regenerated = false;
      if (regenVisual && !lot) {
        try {
          const visual = await generateVisualForName(material.id, trimmed);
          if (visual) {
            // How the piece is turned is the owner's choice, not the model's guess.
            // So is which way up it sits, unless the name says (a diamond).
            base = {
              ...visual,
              turn: prior && turns(prior) ? prior.turn ?? null : null,
              way_up: prior?.way_up ?? visual.way_up ?? null,
            };
            regenerated = true;
          }
        } catch (e) {
          regenError = e instanceof Error ? e.message : "unknown error";
        }
      }
      // What the owner set outranks the base, generated or stored. A typed
      // size goes with the shape it was typed for: onto a regenerated visual
      // only if the shape still matches (a chain's fixed 25.4 must not follow
      // the model onto a bead).
      if (base && look && (regenerated || edited.size > 0)) {
        const next = applyDraftFields(
          base,
          look,
          edited,
          !regenerated || edited.has("shape") || base.shape === prior?.shape
        );
        if (regenerated || JSON.stringify(next) !== JSON.stringify(prior)) {
          await updateMaterial(material.id, { visual: next });
        }
      }
      await onChanged();
      onClose();
      if (regenError) {
        onError(`Changes saved, but the visual refresh failed: ${regenError}`);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to save");
      setBusy(false);
    }
  };

  return (
    <div
      ref={dialogRef}
      tabIndex={-1}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-2 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={`Details for ${material.name}`}
      // Keys must not leak to the surface underneath (the board's bead
      // hotkeys especially), and the backdrop deliberately doesn't
      // click-to-close — a stray click shouldn't discard edits.
      onKeyDown={(e) => {
        e.stopPropagation();
        if (busy) return;
        if (e.key === "Escape") onClose();
        else if (
          e.key === "Enter" &&
          !(e.target instanceof HTMLSelectElement) &&
          !(e.target instanceof HTMLButtonElement)
        ) {
          handleSave();
        }
      }}
    >
      {/* Header and footer stay put; only the fields scroll, so the preview
          and Save are always in reach. */}
      <div className={`bg-white rounded-xl shadow-xl w-full ${showLook ? "max-w-4xl" : "max-w-xl"} max-h-[92vh] sm:max-h-[88vh] flex flex-col overflow-hidden`}>
        <div className="flex items-center justify-between gap-3 px-5 py-3 border-b border-gray-200 bg-gray-50">
          <div className="flex items-center gap-4 min-w-0">
            <span
              className="w-20 h-20 shrink-0 rounded-lg bg-white border border-gray-200 flex items-center justify-center"
              title={showLook ? "Preview of the look as edited" : undefined}
            >
              <BeadSwatch visual={preview} size={60} seed={material.id} face={face} />
            </span>
            <div className="min-w-0">
              <h2 className="text-base font-semibold text-gray-900 leading-snug">
                {material.name}
              </h2>
              <p className="text-xs text-gray-500">
                {[stock.category, preview && formatSizeMm(preview)].filter(Boolean).join(" · ")}
              </p>
              {showLook && (
                <p className="text-[11px] text-gray-400">The picture updates as you edit. Nothing is kept until Save.</p>
              )}
            </div>
          </div>
          <button
            onClick={onClose}
            disabled={busy}
            className="p-1 text-gray-400 hover:text-gray-600 rounded shrink-0 self-start"
            title="Close"
            aria-label="Close"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Two columns on a wide screen: what it is and where it came from
            on the left, how it looks on the right. One column on a phone. */}
        <div className={`flex-1 overflow-y-auto px-5 py-4 ${showLook ? "md:grid md:grid-cols-2 md:gap-x-8 md:items-start" : ""}`}>
          <div className="divide-y divide-gray-100">
          <Section title="Details">
            <label className="block text-xs text-gray-600">
              Name
              <span className="mt-1 flex items-center gap-1">
                <input
                  type="text"
                  value={name}
                  onChange={(e) => handleName(e.target.value)}
                  disabled={busy}
                  className={fieldClass}
                />
                {!lot && (
                  <PhotoVisualButton
                    material={material}
                    onUpdated={takePhotoPatch}
                    onError={setError}
                    used={used}
                    className="p-2 text-gray-400 hover:text-purple-600 shrink-0"
                  />
                )}
              </span>
            </label>
            {/* A lot is never drawn — what's specified out of it is. */}
            {!lot && (
              <label
                className="flex items-center gap-1.5 text-xs text-gray-600 cursor-pointer"
                title="Regenerates the swatch artwork from the corrected name. Anything you set by hand below is kept."
              >
                <input
                  type="checkbox"
                  checked={regenVisual}
                  disabled={busy}
                  onChange={(e) => {
                    regenTouched.current = true;
                    setRegenVisual(e.target.checked);
                  }}
                  className="rounded border-gray-300 text-purple-600 focus:ring-purple-500"
                />
                Refresh visual from name
              </label>
            )}
            <StockFields draft={stock} onChange={setStockDraft} busy={busy} generic={generic} />
            {!generic && (
              <LotToggle
                draft={stock}
                onChange={setStockDraft}
                busy={busy}
                // A row can't be both a lot and something specified out of
                // one, and un-lotting would orphan the items pointing here.
                locked={
                  material.lot_id
                    ? "This material was specified out of a lot, so it can't be one itself"
                    : material.is_lot && lotItems.length > 0
                      ? `${lotItems.length} material${lotItems.length === 1 ? " was" : "s were"} specified from this lot — delete or re-link those first`
                      : null
                }
              />
            )}
          </Section>

          {(material.source || material.order_id || material.lot_id || isLot(material)) && (
            <Section title={isLot(material) ? "Source and contents" : "Where it came from"}>
              {(material.source || material.order_id || material.lot_id) && (
                <SourcePanel material={material} order={order} lot={parentLot} onError={setError} />
              )}
              {isLot(material) && <LotPanel lot={material} items={lotItems} />}
            </Section>
          )}
          </div>

          <div className="divide-y divide-gray-100 border-t border-gray-100 mt-4 pt-4 md:border-t-0 md:mt-0 md:pt-0">
          {material.visual?.shape === "cabochon" && (
            <Section title="Face photo">
              <FacePhoto material={material} faceUrl={face} onChanged={onChanged} onError={setError} />
            </Section>
          )}

          {look && !lot && (
            <Section
              title="Color and finish"
              // A stone with a face photo is drawn from the photo, so its
              // colors are tucked away until asked for.
              open={colorOpen}
              onToggle={hasFace ? () => setColorOverride(!colorOpen) : undefined}
              summary={
                <>
                  <span
                    className="w-3 h-3 rounded-full border border-gray-300 shrink-0"
                    style={{ background: look.color }}
                  />
                  Drawn from the face photo
                </>
              }
            >
              <ColorFields
                draft={look}
                onChange={setLookDraft}
                busy={busy}
                note={
                  hasFace
                    ? "This stone is drawn from its face photo, so the color shows only where the photo doesn't (and in the color filter)."
                    : null
                }
              />
            </Section>
          )}

          {look && !lot && (
            <Section title="Shape and size">
              <VisualFields
                draft={look}
                category={stock.category}
                onChange={setLookDraft}
                busy={busy}
                turnControl={
                  // Offered for the saved shape and attachment only: a change to
                  // either in the form isn't saved yet, and a change between
                  // hanging and inline resets the turn when it is.
                  // Only a bezel setting has it: a bead's, stone's or pendant's
                  // Hole setting says how it sits.
                  material.visual &&
                  material.visual.shape === "bezel" &&
                  turns(material.visual) &&
                  look.shape === material.visual.shape &&
                  hangsBelow(material.visual) === draftHangs(look) && (
                    <label className="block text-xs text-gray-600">
                      Turned on the string
                      <select
                        value={stoneTurn(material.visual)}
                        onChange={async (e) => {
                          setBusy(true);
                          setError("");
                          try {
                            await setCabochonTurn(material, Number(e.target.value) as StoneTurn);
                            await onChanged();
                          } catch (err) {
                            setError(err instanceof Error ? err.message : "Couldn't save how the stone is turned");
                          } finally {
                            setBusy(false);
                          }
                        }}
                        disabled={busy}
                        className={`${fieldClass} mt-1 bg-white`}
                      >
                        {(hangsBelow(material.visual) ? HANGING_TURNS : INLINE_TURNS).map(([value, label]) => (
                          <option key={value} value={value}>
                            {label}
                          </option>
                        ))}
                      </select>
                    </label>
                  )
                }
              />
            </Section>
          )}

          </div>
        </div>

        <div className="flex items-center justify-between gap-3 px-5 py-3 border-t border-gray-200 bg-white">
          <p role="alert" className="text-sm text-red-600 min-w-0">
            {error}
          </p>
          <div className="flex gap-2 shrink-0">
            <button
              onClick={onClose}
              disabled={busy}
              className="px-4 py-2 text-sm border border-gray-300 rounded-lg hover:bg-gray-50 disabled:opacity-40"
            >
              Cancel
            </button>
            <button
              onClick={handleSave}
              disabled={busy}
              className="px-4 py-2 text-sm bg-purple-600 text-white rounded-lg hover:bg-purple-700 disabled:bg-gray-400"
            >
              {busy ? "Saving…" : "Save"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
