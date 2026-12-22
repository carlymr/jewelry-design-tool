"use client";

import { useEffect, useState, type ReactNode } from "react";
import { ArrowLeftRight } from "lucide-react";
import {
  CAB_OUTLINES,
  CAB_OUTLINE_LABELS,
  CHAIN_STYLES,
  CHAIN_STYLE_LABELS,
  attachmentOptions,
  attachmentLabel,
  connectorHasTop,
  connectorUpright,
  drillHangs,
  fmtMm,
  hangsFromOptions,
  hasHoleSetting,
  hasOutline,
  holeOptionOf,
  holeOptions,
  pendantAttachment,
  plainVisual,
  sizeFields,
  turns,
  wayUp,
  wayUpSetting,
  recessSitsClass,
  recessSitsSetting,
  recessWayUp,
  recessWayUpSetting,
  type RecessSits,
  type CabOutline,
  type ChainStyle,
  type DrillType,
  type WayUp,
} from "@/lib/bead-visual";
import { FIT_SLACK_MM } from "@/lib/bezel-fit";
import { beadLengthMm } from "@/lib/strand-spacing";
import { toCents } from "@/lib/lots";
import {
  contrastOf,
  drawsPattern,
  draftHangs,
  FINISHES,
  foldedField,
  parseHex,
  PATTERNS,
  shapeMenu,
  shapeMenuValue,
  type VisualDraft,
  type VisualField,
  type VisualShape,
} from "@/lib/visual-draft";

export type { VisualField };
import { CATEGORIES } from "@/lib/types";

// The fields of a material, shared by the detail modal (GRA-35), the Add
// material modal and specifying from a lot, so every surface that creates
// or edits a material offers the same things in the same way. Controlled:
// each surface keeps its own draft and decides what to save.

export const fieldClass =
  "w-full px-2 py-1.5 text-sm border border-gray-300 rounded focus:ring-purple-500 focus:border-purple-500 disabled:bg-gray-100";

/** Numeric fields stay raw text while editing — binding a parsed number back
 * to the input eats in-progress entries like "0." before the decimals are typed. */
export interface StockDraft {
  category: string;
  unit_cost: string;
  unit_type: string;
  quantity: string;
  /** An unsorted assortment whose contents are specified as other rows. */
  is_lot: boolean;
  /** Lots only: what the whole parcel cost. The price is what the owner
   * knows; unit_cost is derived from it on save, so resizing a parcel
   * (100 carat → 3 pieces) keeps what was paid instead of the old rate. */
  lot_price: string;
  /** Everything the stock cost: the cost per unit times the stock. */
  total: string;
  /** Which cost the owner typed. The other follows it, and changing the
   * stock re-derives the other one, so a typed figure is never rewritten. */
  cost_basis: "unit" | "total";
}

/** Up to four decimals, as input text: 12 / 7 reads "1.7143", 2 reads "2". */
const costText = (n: number) => String(Number(n.toFixed(4)));

/** Apply an edit to a stock draft and re-derive whichever cost the owner
 * didn't type: total from cost per unit × stock, or cost per unit from total
 * ÷ stock. Lots keep their own whole price, so nothing is derived for one.
 * Use this for every change, a photo's count included. */
export function updateStock(d: StockDraft, patch: Partial<StockDraft>): StockDraft {
  const next: StockDraft = { ...d, ...patch };
  if ("total" in patch) next.cost_basis = "total";
  else if ("unit_cost" in patch) next.cost_basis = "unit";
  if (next.is_lot) return next;
  const qty = parseFloat(next.quantity);
  if (next.cost_basis === "total") {
    const total = parseFloat(next.total);
    if (qty > 0 && total >= 0) next.unit_cost = costText(total / qty);
  } else {
    const unit = parseFloat(next.unit_cost);
    next.total = qty > 0 && unit >= 0 ? toCents(qty * unit).toFixed(2) : "";
  }
  return next;
}

/** Validated numbers from a stock draft. `generic` rows keep no stock, so
 * their quantity comes back null and is left alone. */
export function parseStockDraft(
  d: StockDraft,
  generic = false
): { quantity: number | null; unit_cost: number } {
  // A blank stock is none, as the old inline add form had it.
  const quantity = generic ? null : d.quantity.trim() === "" ? 0 : parseFloat(d.quantity);
  if (quantity !== null && (Number.isNaN(quantity) || quantity < 0)) {
    throw new Error(`${d.is_lot ? "Lot size" : "Stock"} must be a non-negative number`);
  }
  if (d.is_lot) {
    const price = parseFloat(d.lot_price);
    if (Number.isNaN(price) || price < 0) throw new Error("Lot price must be a non-negative number");
    if (!(quantity! > 0)) throw new Error("A lot's size must be positive");
    return { quantity, unit_cost: price / quantity! };
  }
  if (d.cost_basis === "total" && d.total.trim() !== "") {
    const total = parseFloat(d.total);
    if (Number.isNaN(total) || total < 0) throw new Error("Total cost must be a non-negative number");
    if (!(quantity! > 0)) {
      throw new Error("Enter how many are in stock, so the total can be split into a cost per unit");
    }
    return { quantity, unit_cost: total / quantity! };
  }
  const unit_cost = d.unit_cost.trim() === "" ? 0 : parseFloat(d.unit_cost);
  if (Number.isNaN(unit_cost) || unit_cost < 0) throw new Error("Cost must be a non-negative number");
  return { quantity, unit_cost };
}

/** Category, cost (or a lot's whole price), unit and stock. */
export function StockFields({
  draft,
  onChange,
  busy,
  generic = false,
}: {
  draft: StockDraft;
  onChange: (patch: Partial<StockDraft>) => void;
  busy: boolean;
  /** A generic finding keeps no stock (GRA-17). */
  generic?: boolean;
}) {
  const lot = draft.is_lot;
  return (
    <div className="grid grid-cols-2 gap-3">
      <label className="block text-xs text-gray-600">
        Category
        <select
          value={draft.category}
          onChange={(e) => onChange({ category: e.target.value })}
          disabled={busy}
          className={`${fieldClass} mt-1 bg-white`}
        >
          {CATEGORIES.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
      </label>
      {lot ? (
        <label className="block text-xs text-gray-600">
          Lot price ($, whole parcel)
          <input
            type="number"
            step="0.01"
            min="0"
            value={draft.lot_price}
            onChange={(e) => onChange({ lot_price: e.target.value })}
            disabled={busy}
            className={`${fieldClass} mt-1`}
          />
          <span className="block mt-0.5 text-gray-500">
            {(() => {
              const price = parseFloat(draft.lot_price);
              const qty = parseFloat(draft.quantity);
              return price >= 0 && qty > 0
                ? `= $${(price / qty).toFixed(4)} per ${draft.unit_type.trim() || "unit"}`
                : "Per-unit cost follows from the price and size.";
            })()}
          </span>
        </label>
      ) : (
        <label className="block text-xs text-gray-600">
          Cost per unit ($)
          <input
            type="number"
            step="0.01"
            min="0"
            value={draft.unit_cost}
            onChange={(e) => onChange({ unit_cost: e.target.value })}
            disabled={busy}
            className={`${fieldClass} mt-1`}
          />
        </label>
      )}
      <label className="block text-xs text-gray-600">
        Unit
        <input
          type="text"
          value={draft.unit_type}
          onChange={(e) => onChange({ unit_type: e.target.value })}
          disabled={busy}
          className={`${fieldClass} mt-1`}
        />
      </label>
      {generic ? (
        <p className="text-xs text-gray-500 self-end pb-1.5">Generic finding — no stock tracked.</p>
      ) : (
        <label className="block text-xs text-gray-600">
          {lot ? `Lot size (${draft.unit_type.trim() || "units"} as sold)` : "In stock"}
          <input
            type="number"
            min="0"
            value={draft.quantity}
            onChange={(e) => onChange({ quantity: e.target.value })}
            disabled={busy}
            className={`${fieldClass} mt-1`}
          />
        </label>
      )}
      {!lot && !generic && (
        <>
          <label className="block text-xs text-gray-600">
            Total cost ($)
            <input
              type="number"
              step="0.01"
              min="0"
              value={draft.total}
              onChange={(e) => onChange({ total: e.target.value })}
              disabled={busy}
              className={`${fieldClass} mt-1`}
            />
          </label>
          <p className="text-xs text-gray-500 self-end pb-1.5">
            {draft.cost_basis === "total"
              ? parseFloat(draft.quantity) > 0
                ? "Cost per unit is the total split over the stock."
                : "Enter the stock to split the total into a cost per unit."
              : "Cost per unit × stock. Type either cost and the other follows."}
          </p>
        </>
      )}
    </div>
  );
}

/** The "this is a lot" box. Ticking carries the figure across: the row's
 * total becomes the lot price, or the lot price spreads back over units. */
export function LotToggle({
  draft,
  onChange,
  busy,
  locked,
}: {
  draft: StockDraft;
  onChange: (patch: Partial<StockDraft>) => void;
  busy: boolean;
  /** Why the box can't change, if it can't (from a lot, or has items). */
  locked?: string | null;
}) {
  return (
    <label
      className="inline-flex items-center gap-1.5 text-xs text-gray-600 cursor-pointer"
      title={
        locked ??
        "An unsorted assortment (a bag of mixed beads, a parcel of uncounted stones): never placed on the board itself; what it held is specified as separate materials"
      }
    >
      <input
        type="checkbox"
        checked={draft.is_lot}
        disabled={busy || !!locked}
        onChange={(e) => {
          const qty = parseFloat(draft.quantity);
          const cost = parseFloat(draft.unit_cost);
          const price = parseFloat(draft.lot_price);
          onChange({
            is_lot: e.target.checked,
            ...(e.target.checked
              ? { lot_price: (qty >= 0 && cost >= 0 ? toCents(qty * cost) : 0).toFixed(2) }
              : qty > 0 && price >= 0
                ? { unit_cost: costText(price / qty) }
                : {}),
          });
        }}
        className="rounded border-gray-300 text-purple-600 focus:ring-purple-500"
      />
      This is a lot — stock above is the parcel size as sold
    </label>
  );
}

/** How much string a piece in this draft takes, in words, or null while its
 * size is half-typed. */
function stringTaken(draft: VisualDraft): string | null {
  const lengthMm = parseFloat(draft.length_mm);
  const widthMm = parseFloat(draft.width_mm);
  if (!(lengthMm > 0) || !(widthMm > 0)) return null;
  const visual = {
    ...plainVisual({ shape: draft.shape, lengthMm, widthMm, color: "#888888" }),
    drill: draft.drill || null,
    outline: draft.outline || null,
    turn: draft.turn ?? null,
  };
  const mm = fmtMm(Math.round(beadLengthMm({ visual }) * 10) / 10);
  // A piece on a ring, bail or setting takes the hardware's width.
  const attachment = pendantAttachment(visual);
  return attachment === "bail" || attachment === "placeholder"
    ? `Takes about ${mm} mm of string: the width of its ring, bail or setting.`
    : `Takes ${mm} mm of string.`;
}

/** Field labels for the two axes, by what the shape stores in them. */
function sizeLabels(shape: VisualShape): { length: string; width: string } {
  switch (shape) {
    case "cabochon":
    case "pendant":
      return { length: "Length (mm)", width: "Width (mm)" };
    case "bezel":
      return { length: "Overall length (mm)", width: "Overall width (mm)" };
    case "chain":
      return { length: "Per element (mm)", width: "Link width (mm)" };
    default:
      // A bead's length runs along the string unless it is turned.
      return turns({ shape })
        ? { length: "Length (mm)", width: "Width (mm)" }
        : { length: "Along strand (mm)", width: "Across (mm)" };
  }
}

/** Shape, size (with a swap), drill and face outline. `onChange` names which
 * field the owner touched, so a surface can let a typed value outrank a
 * generated one. */
export function VisualFields({
  draft,
  onChange,
  busy,
  turnControl,
  category,
}: {
  /** The material's category: decides which shapes the Shape menu offers. */
  category?: string;
  draft: VisualDraft;
  onChange: (patch: Partial<VisualDraft>, field: VisualField) => void;
  busy: boolean;
  /** How a hanging stone is turned (the detail modal writes it at once). */
  turnControl?: ReactNode;
}) {
  const fixedLength = draft.shape === "chain";
  const labels = sizeLabels(draft.shape);
  const hangs = draftHangs(draft);
  // Beads, cabochons and pendants: one Hole setting, and sizes named by the
  // shape. Everything else keeps its own labels.
  const outlined = hasOutline(draft);
  const holed = hasHoleSetting(draft);
  const { first, second } = holed
    ? sizeFields(draft)
    : {
        first: { label: labels.width, field: "width_mm" as const },
        second: { label: labels.length, field: "length_mm" as const },
      };
  const holes = holeOptions(draft);
  const currentHole = holeOptionOf(draft);
  const hangsFrom = hangsFromOptions(draft);
  const showHangsFrom = hangsFrom.length > 0 && currentHole?.drill === "none";
  const pickHole = (key: string) => {
    if (!key) return onChange({ drill: "" }, "drill");
    const option = holes.find((o) => o.key === key);
    if (!option) return;
    // A choice that names an end fixes the turn. One that doesn't keeps it,
    // unless the piece changes between hanging and lying on the string.
    const stays = currentHole ? drillHangs(currentHole.drill) === drillHangs(option.drill) : false;
    onChange(
      { drill: option.drill, turn: option.turn ?? (stays ? draft.turn : draft.turn === undefined ? undefined : null) },
      "drill"
    );
  };
  // A straight-sided outline: a point or a flat side at the top.
  const wayUpChoice = wayUpSetting(draft);
  // The recess's own settings: how it sits in the piece, apart from the
  // piece's shape. Sizes still being typed count as zero.
  const recessDraft = {
    ...draft,
    length_mm: parseFloat(draft.length_mm) || 0,
    width_mm: parseFloat(draft.width_mm) || 0,
  };
  const recessSize = {
    length_mm: parseFloat(draft.recess_length_mm ?? "") || 0,
    width_mm: parseFloat(draft.recess_width_mm ?? "") || 0,
  };
  const recessSitsChoice = draft.shape === "bezel" ? recessSitsSetting(recessDraft, recessSize) : null;
  const recessWayChoice = recessWayUpSetting(recessDraft);
  const recessPointed = recessSitsClass(draft.recess_outline || draft.outline) === "point";
  // In some categories the Shape menu picks the outline or link style itself.
  const folded = foldedField(category, draft.shape);
  const menu = shapeMenu(category, draft);
  const pick = (value: string) => {
    const option = menu.flatMap((g) => g.shapes).find((o) => o.value === value);
    if (!option) return;
    const { shape, length_mm, outline, chain_style } = option.patch;
    // Each field is reported on its own, so only what changed counts as set
    // by hand (and outranks a regenerated visual).
    if (shape !== undefined && shape !== draft.shape) {
      // A stored turn belonged to the old shape.
      const turn = draft.turn === undefined ? {} : { turn: null };
      onChange(length_mm !== undefined ? { shape, length_mm, ...turn } : { shape, ...turn }, "shape");
    }
    if (outline !== undefined) onChange({ outline }, "outline");
    if (chain_style !== undefined) onChange({ chain_style }, "style");
  };

  return (
    <div className="grid grid-cols-2 gap-3">
      <label className="block text-xs text-gray-600">
        Shape
        <select
          value={shapeMenuValue(category, draft)}
          onChange={(e) => pick(e.target.value)}
          disabled={busy}
          className={`${fieldClass} mt-1 bg-white`}
        >
          {menu.map((g) => (
            <optgroup key={g.label} label={g.label}>
              {g.shapes.map((s) => (
                <option key={s.value} value={s.value}>
                  {s.label}
                </option>
              ))}
            </optgroup>
          ))}
        </select>
      </label>
      {outlined && folded !== "outline" ? (
        <label className="block text-xs text-gray-600">
          {draft.shape === "bezel"
            ? "Outer shape"
            : draft.shape === "connector"
              ? "Outline"
              : draft.shape === "pendant"
                ? "Shape"
                : "Face shape"}
          <select
            value={draft.outline}
            onChange={(e) => onChange({ outline: e.target.value as CabOutline | "" }, "outline")}
            disabled={busy}
            className={`${fieldClass} mt-1 bg-white`}
          >
            <option value="">
              {draft.shape === "connector"
                ? "Plain bar with end loops"
                : draft.shape === "bezel"
                  ? "Same shape as the recess"
                  : "Not recorded (oval)"}
            </option>
            {CAB_OUTLINES.map((o) => (
              <option key={o} value={o}>
                {CAB_OUTLINE_LABELS[o]}
              </option>
            ))}
          </select>
        </label>
      ) : draft.shape === "chain" && folded !== "chain_style" ? (
        <label className="block text-xs text-gray-600">
          Link style
          <select
            value={draft.chain_style}
            onChange={(e) => onChange({ chain_style: e.target.value as ChainStyle | "" }, "style")}
            disabled={busy}
            className={`${fieldClass} mt-1 bg-white`}
          >
            <option value="">Not recorded (cable)</option>
            {CHAIN_STYLES.map((c) => (
              <option key={c} value={c}>
                {CHAIN_STYLE_LABELS[c]}
              </option>
            ))}
          </select>
        </label>
      ) : (
        <span />
      )}
      <div className="col-span-2">
        <div className="flex items-end gap-2">
          <label className="block text-xs text-gray-600 flex-1">
            {first.label}
            <input
              type="number"
              step="0.1"
              min="0"
              value={draft[first.field]}
              onChange={(e) => onChange({ [first.field]: e.target.value }, "size")}
              disabled={busy || (fixedLength && first.field === "length_mm")}
              className={`${fieldClass} mt-1`}
            />
          </label>
          {/* Beads, stones and pendants are placed by their Hole setting:
              swapping the numbers would only squash the shape. */}
          {!turns(draft) && (
            <button
              type="button"
              onClick={() =>
                onChange({ length_mm: draft.width_mm, width_mm: draft.length_mm }, "size")
              }
              disabled={busy || fixedLength}
              className="p-1.5 mb-0.5 text-gray-400 hover:text-purple-600 disabled:opacity-40 shrink-0"
              title={`Swap ${first.label.toLowerCase()} and ${second.label.toLowerCase()}`}
              aria-label={`Swap ${first.label} and ${second.label}`}
            >
              <ArrowLeftRight className="w-4 h-4" />
            </button>
          )}
          <label className="block text-xs text-gray-600 flex-1">
            {second.label}
            <input
              type="number"
              step="0.1"
              min="0"
              value={draft[second.field]}
              onChange={(e) => onChange({ [second.field]: e.target.value }, "size")}
              disabled={busy || (fixedLength && second.field === "length_mm")}
              className={`${fieldClass} mt-1`}
            />
          </label>
        </div>
        <p className="mt-1 text-[11px] text-gray-500">
          {fixedLength
            ? "A placed chain element is always a 1-inch segment; only the link width is drawn."
            : draft.shape === "bezel"
              ? `The whole piece, frame and loop included. The recess below is what decides which stones fit. To change which way it ${hangs ? "hangs" : "sits on the string"}, use Turned on the string.`
              : holed
                ? [
                    "These are the sizes of the piece itself. The Hole setting below decides how it sits on the string; it never changes these numbers.",
                    stringTaken(draft),
                  ]
                    .filter(Boolean)
                    .join(" ")
                : "“Along strand” is the direction the string passes through. If it is drawn turned the wrong way, swap the two."}
        </p>
      </div>
      {draft.shape === "bezel" && (
        <div className="col-span-2 grid grid-cols-3 gap-2">
          <label className="block text-xs text-gray-600">
            Recess shape
            <select
              value={draft.recess_outline ?? ""}
              onChange={(e) => onChange({ recess_outline: e.target.value as CabOutline | "" }, "recess")}
              disabled={busy}
              className={`${fieldClass} mt-1 bg-white`}
            >
              <option value="">Not recorded (oval)</option>
              {CAB_OUTLINES.map((o) => (
                <option key={o} value={o}>
                  {CAB_OUTLINE_LABELS[o]}
                </option>
              ))}
            </select>
          </label>
          <label className="block text-xs text-gray-600">
            Recess length (mm)
            <input
              type="number"
              step="0.1"
              min="0"
              value={draft.recess_length_mm ?? ""}
              onChange={(e) => onChange({ recess_length_mm: e.target.value }, "recess")}
              disabled={busy}
              className={`${fieldClass} mt-1`}
            />
          </label>
          <label className="block text-xs text-gray-600">
            Recess width (mm)
            <input
              type="number"
              step="0.1"
              min="0"
              value={draft.recess_width_mm ?? ""}
              onChange={(e) => onChange({ recess_width_mm: e.target.value }, "recess")}
              disabled={busy}
              className={`${fieldClass} mt-1`}
            />
          </label>
          <p className="col-span-3 -mt-1 text-[11px] text-gray-500">
            The recess is the stone it holds: a stone fits when it has this shape and is up to {FIT_SLACK_MM} mm
            smaller on each side.
          </p>
          {(recessSitsChoice || recessWayChoice) && (
            <div className="col-span-3 grid grid-cols-2 gap-2">
              {recessSitsChoice && (
                <label className={`block text-xs text-gray-600 ${recessWayChoice ? "" : "col-span-2"}`}>
                  Recess sits
                  <select
                    value={recessSitsChoice.value}
                    onChange={(e) => onChange({ recess_sits: e.target.value as RecessSits }, "recess")}
                    disabled={busy}
                    className={`${fieldClass} mt-1 bg-white`}
                  >
                    {recessSitsChoice.options.map((o) => (
                      <option key={o.value} value={o.value}>
                        {o.label}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              {recessWayChoice && (
                <label className={`block text-xs text-gray-600 ${recessSitsChoice ? "" : "col-span-2"}`}>
                  Recess: {recessWayChoice.label.toLowerCase()}
                  <select
                    value={recessWayUp(recessDraft) ?? ""}
                    onChange={(e) => onChange({ recess_way_up: e.target.value as WayUp }, "recess")}
                    disabled={busy}
                    className={`${fieldClass} mt-1 bg-white`}
                  >
                    {recessWayChoice.options.map((o) => (
                      <option key={o.value} value={o.value}>
                        {o.label}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <p className="col-span-2 -mt-1 text-[11px] text-gray-500">
                How the recess sits in the piece, whatever the piece&apos;s own shape. A stone set in it sits the same
                way.
                {recessPointed && " The recess length runs from its point to the opposite end."}
              </p>
            </div>
          )}
        </div>
      )}
      {holed ? (
        <>
          <label className={`block text-xs text-gray-600 ${showHangsFrom ? "" : "col-span-2"}`}>
            Hole
            <select
              value={draft.drill ? currentHole?.key ?? "" : ""}
              onChange={(e) => pickHole(e.target.value)}
              disabled={busy}
              className={`${fieldClass} mt-1 bg-white`}
            >
              {/* An unrecorded hole is only offered where it means something
                  different from a recorded one: a cabochon nobody has checked. */}
              {(!draft.drill || draft.shape === "cabochon") && (
                <option value="">
                  Not recorded ({(currentHole?.label ?? "").replace(/ \(.*\)$/, "").toLowerCase()})
                </option>
              )}
              {holes.map((o) => (
                <option key={o.key} value={o.key}>
                  {o.label}
                </option>
              ))}
            </select>
          </label>
          {/* With no hole, where the hardware goes is the owner's choice. */}
          {showHangsFrom && (
            <label className="block text-xs text-gray-600">
              Hangs from
              <select
                value={hangsFrom.some((o) => o.turn === draft.turn) ? draft.turn ?? 90 : draft.turn === 180 ? 0 : 90}
                onChange={(e) => onChange({ turn: Number(e.target.value) }, "drill")}
                disabled={busy}
                className={`${fieldClass} mt-1 bg-white`}
              >
                {hangsFrom.map((o) => (
                  <option key={o.turn} value={o.turn}>
                    {o.label}
                  </option>
                ))}
              </select>
            </label>
          )}
        </>
      ) : (
        attachmentOptions(draft.shape).length > 0 && (
          <label className="block text-xs text-gray-600">
            How it attaches
            <select
              value={draft.drill}
              onChange={(e) => onChange({ drill: e.target.value as DrillType | "" }, "drill")}
              disabled={busy}
              className={`${fieldClass} mt-1 bg-white`}
            >
              <option value="">
                Not recorded ({attachmentLabel(draft.shape, null).replace(/ \(.*\)$/, "").toLowerCase()})
              </option>
              {attachmentOptions(draft.shape).map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          </label>
        )
      )}
      {wayUpChoice && (
        <label className="block text-xs text-gray-600 col-span-2">
          {wayUpChoice.label}
          <select
            value={wayUp(draft) ?? ""}
            onChange={(e) => onChange({ way_up: e.target.value as WayUp }, "way_up")}
            disabled={busy}
            className={`${fieldClass} mt-1 bg-white`}
          >
            {wayUpChoice.options.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        </label>
      )}
      {connectorHasTop({ shape: draft.shape, outline: draft.outline || null }) && (
        <label className="block text-xs text-gray-600 col-span-2">
          Loops
          <select
            value={connectorUpright({ shape: draft.shape, outline: draft.outline || null, turn: draft.turn }) ? "sides" : "ends"}
            onChange={(e) => onChange({ turn: e.target.value === "sides" ? 90 : 0 }, "drill")}
            disabled={busy}
            className={`${fieldClass} mt-1 bg-white`}
          >
            <option value="sides">One at each side (the shape sits upright on the string)</option>
            <option value="ends">At its top and bottom (the shape lies along the string)</option>
          </select>
        </label>
      )}
      {turnControl}
    </div>
  );
}

/** Colors offered as one-click starting points: stone neutrals first, then
 * the common stone hues and the two metals. */
const COLOR_PRESETS: { hex: string; name: string }[] = [
  { hex: "#f4f1ea", name: "Off-white" },
  { hex: "#e3d8c3", name: "Cream" },
  { hex: "#b9b8b4", name: "Light gray" },
  { hex: "#7f8083", name: "Gray" },
  { hex: "#3b3c40", name: "Charcoal" },
  { hex: "#141414", name: "Black" },
  { hex: "#7a4e2d", name: "Brown" },
  { hex: "#b3282d", name: "Red" },
  { hex: "#d9762b", name: "Orange" },
  { hex: "#e2c13d", name: "Yellow" },
  { hex: "#3f8f5a", name: "Green" },
  { hex: "#2f8f8f", name: "Teal" },
  { hex: "#2f5fa8", name: "Blue" },
  { hex: "#7a4fa3", name: "Purple" },
  { hex: "#e08aa8", name: "Pink" },
  { hex: "#c9a24a", name: "Gold" },
  { hex: "#c4c7cc", name: "Silver" },
];

/** One color: the browser's picker on a swatch, and the hex beside it for
 * pasting an exact value. The text is kept as typed and only reported once
 * it is a whole color. */
function ColorInput({
  label,
  value,
  onChange,
  busy,
  unsetNote,
}: {
  label: string;
  /** "#rrggbb", or "" when no color is set yet. */
  value: string;
  onChange: (hex: string) => void;
  busy: boolean;
  /** Shown in the hex field while no color is set. */
  unsetNote?: string;
}) {
  const [text, setText] = useState(value);
  useEffect(() => setText(value), [value]);
  return (
    <div className="text-xs text-gray-600">
      <span>{label}</span>
      <span className="mt-1 flex items-center gap-2">
        <span
          className={`relative w-9 h-9 shrink-0 rounded-md border ${
            value ? "border-gray-300" : "border-dashed border-gray-400"
          } overflow-hidden focus-within:ring-2 focus-within:ring-purple-500`}
          style={{ background: value || "repeating-linear-gradient(45deg,#f3f4f6 0 6px,#e5e7eb 6px 12px)" }}
        >
          <input
            type="color"
            value={value || "#888888"}
            onChange={(e) => onChange(e.target.value)}
            disabled={busy}
            aria-label={`${label}: open the color picker`}
            title="Pick a color"
            className="absolute inset-0 w-full h-full opacity-0 cursor-pointer disabled:cursor-default"
          />
        </span>
        <input
          type="text"
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            const hex = parseHex(e.target.value);
            if (hex) onChange(hex);
          }}
          onBlur={() => setText(value)}
          disabled={busy}
          placeholder={unsetNote ?? "#rrggbb"}
          spellCheck={false}
          aria-label={`${label} as a hex code`}
          className={`${fieldClass} font-mono`}
        />
      </span>
    </div>
  );
}

/** The piece's colors and surface: main color (picker, hex or a preset),
 * pattern with its second color, finish and facets. Reports each field by
 * name like VisualFields, so a color set by hand outranks a regenerated one.
 * On a new material every field starts unset and comes from the name or
 * photo unless it is set here. */
export function ColorFields({
  draft,
  onChange,
  busy,
  note,
}: {
  draft: VisualDraft;
  onChange: (patch: Partial<VisualDraft>, field: VisualField) => void;
  busy: boolean;
  /** A line under the main color (the detail modal's face-photo note). */
  note?: ReactNode;
}) {
  const patterned = drawsPattern(draft.shape);
  return (
    <div className="grid grid-cols-2 gap-3">
      <div className="col-span-2">
        <ColorInput
          label="Main color"
          value={draft.color}
          onChange={(hex) => onChange({ color: hex }, "color")}
          busy={busy}
          unsetNote="From the name"
        />
        <div className="mt-2 flex flex-wrap gap-1.5" role="group" aria-label="Common colors">
          {COLOR_PRESETS.map((c) => {
            const on = draft.color.toLowerCase() === c.hex;
            return (
              <button
                key={c.hex}
                type="button"
                onClick={() => onChange({ color: c.hex }, "color")}
                disabled={busy}
                title={c.name}
                aria-label={c.name}
                aria-pressed={on}
                className={`w-6 h-6 rounded-full border ${
                  on ? "border-purple-600 ring-2 ring-purple-300" : "border-gray-300 hover:border-gray-500"
                } disabled:opacity-50`}
                style={{ background: c.hex }}
              />
            );
          })}
        </div>
        {note && <p className="mt-1.5 text-[11px] text-gray-500">{note}</p>}
      </div>
      {patterned && (
        <label className="block text-xs text-gray-600">
          Pattern
          <select
            value={draft.pattern}
            onChange={(e) => {
              const pattern = e.target.value as VisualDraft["pattern"];
              // A pattern needs a second color to draw with.
              const needsSecond = pattern !== "" && pattern !== "solid" && !draft.color_secondary;
              onChange(
                needsSecond ? { pattern, color_secondary: contrastOf(draft.color) } : { pattern },
                "pattern"
              );
            }}
            disabled={busy}
            className={`${fieldClass} mt-1 bg-white`}
          >
            {draft.pattern === "" && <option value="">From the name</option>}
            {PATTERNS.map((p) => (
              <option key={p.value} value={p.value}>
                {p.label}
              </option>
            ))}
          </select>
        </label>
      )}
      {patterned &&
        (draft.pattern !== "" && draft.pattern !== "solid" ? (
          <ColorInput
            label="Pattern color"
            value={draft.color_secondary}
            onChange={(hex) => onChange({ color_secondary: hex }, "pattern")}
            busy={busy}
          />
        ) : (
          <span />
        ))}
      <label className="block text-xs text-gray-600">
        Finish
        <select
          value={draft.finish}
          onChange={(e) => onChange({ finish: e.target.value as VisualDraft["finish"] }, "finish")}
          disabled={busy}
          className={`${fieldClass} mt-1 bg-white`}
        >
          {draft.finish === "" && <option value="">From the name</option>}
          {FINISHES.map((f) => (
            <option key={f.value} value={f.value}>
              {f.label}
            </option>
          ))}
        </select>
      </label>
      {patterned && (
        <label className="block text-xs text-gray-600">
          Surface
          <select
            value={draft.faceted === null ? "" : draft.faceted ? "faceted" : "smooth"}
            onChange={(e) => onChange({ faceted: e.target.value === "faceted" }, "faceted")}
            disabled={busy}
            className={`${fieldClass} mt-1 bg-white`}
          >
            {draft.faceted === null && <option value="">From the name</option>}
            <option value="smooth">Smooth</option>
            <option value="faceted">Faceted</option>
          </select>
        </label>
      )}
    </div>
  );
}
