import {
  fmtMm,
  carriesDrill,
  drillFor,
  formatSizeMm,
  hasOutline,
  pointedOutline,
  turns,
  type BeadVisual,
} from "./bead-visual";

// Reading a material from a photo (GRA-9, GRA-50): what app/api/analyze-photo
// reports, and how a reading is applied. Pure (the route imports it); the
// fetch wrapper is analyzeMaterialPhoto() in lib/visuals.ts. The route only
// reports what it sees: an existing material confirms each change, a new one
// fills its form.

/** How the route judged a material's size, from strongest to weakest. */
export const SIZE_BASES = ["ruler", "reference", "name", "typical"] as const;
export type SizeBasis = (typeof SIZE_BASES)[number];

export const SIZE_BASIS_LABELS: Record<SizeBasis, string> = {
  ruler: "measured against the ruler in the photo",
  reference: "judged against something in the photo",
  name: "from the size in the name",
  typical: "a typical size, nothing in the photo to measure by",
};

export interface PhotoAnalysis {
  /** A name under the naming convention; the given name, for a named material. */
  name: string;
  /** One of CATEGORIES (normalized by the route). */
  category: string;
  visual: BeadVisual;
  size_basis: SizeBasis;
  /** Pieces in the photo; null when it can't stand for the stock (a close-up
   * of one piece) or the material is sold by length. */
  count: number | null;
  /** Every piece plainly visible and countable. */
  count_exact: boolean;
}

/** Whether a photo's size differs from the stored one by more than rounding. */
export function sizeDiffers(prior: BeadVisual, next: BeadVisual): boolean {
  const near = (a: number, b: number) => Math.abs(a - b) < 0.05;
  return !near(prior.length_mm, next.length_mm) || !near(prior.width_mm, next.width_mm);
}

export const sizeText = (v: BeadVisual) => formatSizeMm(v) ?? `${fmtMm(v.width_mm)} mm`;

/** The visual to store for an existing material from the parts of a photo's
 * reading the owner accepted. `look` takes the photo's colors, shape and
 * finish; `size` its dimensions; `outline` its face outline and which way up
 * it sits. What the owner
 * set by hand — how a cabochon is turned, its drill when the photo saw none
 * — stays. Returns null when nothing changes. */
export function mergePhotoVisual(
  prior: BeadVisual | null,
  next: BeadVisual,
  take: { look: boolean; size: boolean; outline: boolean }
): BeadVisual | null {
  if (!prior) return take.look ? next : null;
  if (!take.look && !take.size && !take.outline) return null;
  let v: BeadVisual = take.look ? { ...next } : { ...prior };
  if (take.look) {
    // Hand-set details outrank the photo, as they do a refresh from the name.
    if (turns(v)) v.turn = turns(prior) ? prior.turn ?? null : null;
    if (carriesDrill(v)) {
      v.drill = drillFor(v.shape, next.drill ?? prior.drill);
    }
    if (hasOutline(v) && !take.outline) {
      v.outline = hasOutline(prior) ? prior.outline ?? null : v.outline;
    }
    // Which way up it sits comes with the outline; a photo that doesn't
    // show it leaves what was set.
    v.way_up = (take.outline ? next.way_up : null) ?? prior.way_up ?? null;
    // Sizes were taken against the old shape's axes; keep them only when the
    // shape stayed (a rondelle that turns out round keeps nothing odd).
    if (!take.size && prior.shape === v.shape) {
      v = { ...v, length_mm: prior.length_mm, width_mm: prior.width_mm };
    }
  } else {
    if (take.size) v = { ...v, length_mm: next.length_mm, width_mm: next.width_mm };
    if (take.outline && hasOutline(v)) {
      v.outline = next.outline ?? null;
      v.way_up = next.way_up ?? prior.way_up ?? null;
    }
  }
  if (v.shape === "chain") v.length_mm = 25.4;
  if (v.shape === "bezel") {
    // How the recess sits is kept unless the photo shows it; a row from
    // before the recess had its own way up carries it in way_up.
    const priorBezel = prior.shape === "bezel" ? prior : null;
    v.recess_way_up = next.recess_way_up ?? priorBezel?.recess_way_up ?? priorBezel?.way_up ?? null;
    v.recess_sits = next.recess_sits ?? priorBezel?.recess_sits ?? null;
  }
  if (!pointedOutline(v)) v.way_up = null;
  return v;
}
