import { connectorLoopMm, inlineTurn, isBead, pendantAttachment, shapeClass, stoneTurn, type BeadVisual } from "./bead-visual";

// How far each element advances the strand, shared by the design board and
// the photo import's preview so both place elements the same way.

// Beads without a generated visual still need to advance the strand somehow.
export const FALLBACK_BEAD_MM = 6;

// A cabochon is worn as a pendant: it hangs below the string from a bail and
// advances the strand by only the bail's width, not the stone's size. Two
// exceptions: a center-drilled stone strings inline like a bead, and a stone
// side-drilled across the top has the wire through its own top edge, so it
// takes up its full size across (see sideDrilledAcrossMm).
export const CABOCHON_ADVANCE_MM = 6;
export const CABOCHON_BAIL_MM = 4;

// Cabochons (unless center-drilled), bezel settings and top-drilled beads
// hang below the string.
export const isPendant = (v: BeadVisual | null | undefined) => {
  const a = pendantAttachment(v);
  return a !== null && a !== "inline";
};
// Wire-hung pendants have no ring; the rest hang from a bail (real, or a
// placeholder standing in for the setting an undrilled stone still needs).
export const hasBail = (v: BeadVisual) => pendantAttachment(v) !== "wire";

/** String taken up by a piece with the wire through its own top (a
 * top-drilled bead, or a cabochon or pendant side-drilled across the top):
 * its neighbours sit beside it where the hole is. For most shapes that is the
 * piece's size across the drop, which depends on how it is turned (its width
 * at the default 90°, its length at 0° or 180°); a pointed or oval stone is
 * a little narrower at its hole, so this can over-space it slightly, but
 * never lets neighbours overlap it. A teardrop hanging point up is the
 * exception: see `TEARDROP_POINT_ACROSS`. Null for anything else. */
export function sideDrilledAcrossMm(v: BeadVisual | null | undefined): number | null {
  // A bezel's "wire" is its own loop, which takes no more than a ring would.
  if (!v || v.shape === "bezel" || pendantAttachment(v) !== "wire") return null;
  const turn = stoneTurn(v);
  const across = turn % 180 !== 0 ? v.width_mm : v.length_mm;
  if (!(across > 0)) return CABOCHON_ADVANCE_MM;
  if (drilledAcrossPoint(v)) return Math.max(TOP_DRILL_MIN_MM, across * TEARDROP_POINT_ACROSS);
  return across;
}

/** A teardrop (the bead, or a cabochon or pendant cut to that outline) hung
 * point up from a hole across its point. */
const drilledAcrossPoint = (v: BeadVisual) =>
  shapeClass(v) === "teardrop" && pendantAttachment(v) === "wire" && stoneTurn(v) === 90;

// A teardrop drilled across its point is much narrower at its hole than at
// its belly, and its neighbours tuck in beside the point: the share of its
// full width it takes on the string (the drawn teardrop is about that wide an
// eighth of the way down from the point), and the least string any such
// piece takes.
export const TEARDROP_POINT_ACROSS = 0.3;
export const TOP_DRILL_MIN_MM = 1.5;

/** How far below its top the hole of a top-drilled bead, or of a teardrop
 * drilled across its point, is, in mm: the piece is drawn that much above the
 * string, so the string passes through it rather than touching its tip. Zero
 * for anything else (other side-drilled cabochons have always been drawn with
 * their top edge on the string). `dropMm` is the piece's size down the drop. */
export function topDrillInsetMm(v: BeadVisual | null | undefined, dropMm: number): number {
  if (!v || pendantAttachment(v) !== "wire") return 0;
  if (!isBead(v) && !drilledAcrossPoint(v)) return 0;
  return Math.min(3, dropMm * 0.12);
}

// A stone or pendant that strings inline and is turned a quarter turn
// (drilled across its width) puts its width along the string.
const crossways = (v: BeadVisual | null | undefined) => inlineTurn(v) % 180 !== 0;

// A bezel connector's length includes its end loops, outside the frame.
const lengthWithLoops = (v: BeadVisual | null | undefined) =>
  v ? v.length_mm + 2 * connectorLoopMm(v) : undefined;

export const beadLengthMm = (m: { visual?: BeadVisual | null } | undefined) =>
  sideDrilledAcrossMm(m?.visual) ??
  (isPendant(m?.visual)
    ? CABOCHON_ADVANCE_MM
    : (crossways(m?.visual) ? m?.visual?.width_mm : lengthWithLoops(m?.visual)) ?? FALLBACK_BEAD_MM);
export const beadWidthMm = (m: { visual?: BeadVisual | null } | undefined) =>
  isPendant(m?.visual)
    ? CABOCHON_ADVANCE_MM
    : (crossways(m?.visual) ? lengthWithLoops(m?.visual) : m?.visual?.width_mm) ?? FALLBACK_BEAD_MM;

/** Where a stone sits when it hangs from a real bail (GRA-61), at a given
 * scale. The bail draws in its own length × width box with its loop at the
 * top and its prongs pinching down to a point (see BeadSwatch's "bail"), so
 * the loop sits on the string (its centre half a stroke below it) and the
 * stone starts a little above the prongs' tip, where they grip it. Sizes are
 * floored the way the bail's own drawing floors them. */
export function bailHang(bail: BeadVisual, scale: number) {
  const L = Math.max(1, bail.length_mm * scale);
  const W = Math.max(1, bail.width_mm * scale);
  // The loop's radius, as the bail's own drawing computes it.
  const above = Math.max(0.8, Math.min(L * 0.42, W * 0.3));
  return { L, W, above, stoneTop: Math.max(0, W * 0.8 - above) };
}

/** How far an element advances the strand, in mm, given the hardware its
 * stone is mounted in or on (already resolved): the one measure every strand
 * drawing and the pricing tab share. A stone in a bezel connector takes the
 * connector's length; in any other bezel, its loop's width; on a bail, the
 * bail's; anything else its own. */
export function mountedAdvanceMm(
  visual: BeadVisual | null | undefined,
  setting?: BeadVisual | null,
  bail?: BeadVisual | null
): number {
  if (setting) {
    return pendantAttachment(setting) === "inline" ? beadLengthMm({ visual: setting }) : CABOCHON_ADVANCE_MM;
  }
  // A bail recorded with no real length would take no room and stack the
  // pendant on its neighbour, so it falls back to the generic loop's width.
  if (bail) return bail.length_mm >= 1 ? bail.length_mm : CABOCHON_ADVANCE_MM;
  return beadLengthMm({ visual });
}
