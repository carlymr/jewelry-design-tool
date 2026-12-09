import { hangs, pendantAttachment, recessOf, type BeadVisual } from "./bead-visual";
import { beadLengthMm, CABOCHON_ADVANCE_MM } from "./strand-spacing";
import type { DesignBead, Material } from "./types";

// Which bezel settings a cabochon can be set into (GRA-29). Pure functions
// over visuals so the board, replace mode, pricing and the palette badge
// all agree.

/** How much larger than the stone a recess may be (per axis, in mm) and
 * still hold it — bezel walls get pushed in to close a small gap, but a
 * 25 mm stone rattles in a 30 mm setting. */
export const FIT_SLACK_MM = 1.5;

/** Long and short face dimensions: a stone's face, or a bezel's recess
 * (not its outer size). A stone can be set either way round, so fit
 * compares long-to-long and short-to-short. */
export const faceAxes = (v: BeadVisual): [number, number] => {
  const face = v.shape === "bezel" ? recessOf(v) : v;
  return [Math.max(face.length_mm, face.width_mm), Math.min(face.length_mm, face.width_mm)];
};

/** A stone's face outline, or a bezel's recess outline; null counts as oval. */
const outlineOf = (v: BeadVisual) => (v.shape === "bezel" ? recessOf(v).outline : v.outline) ?? "oval";

/** A material known to carry a bezel visual. */
type Bezel = Material & { visual: BeadVisual };

/** Whether `bezel`'s recess holds `cab`: same face outline (null counts as
 * oval), and the recess at least as large as the stone on both axes but by
 * no more than `FIT_SLACK_MM`. */
export function fits(cab: BeadVisual, bezel: BeadVisual): boolean {
  if (cab.shape !== "cabochon" || bezel.shape !== "bezel") return false;
  if (outlineOf(cab) !== outlineOf(bezel)) return false;
  const [cabLong, cabShort] = faceAxes(cab);
  const [recessLong, recessShort] = faceAxes(bezel);
  const within = (stone: number, recess: number) =>
    recess >= stone && recess - stone <= FIT_SLACK_MM;
  return within(cabLong, recessLong) && within(cabShort, recessShort);
}

/** `size` turned so its long axis lies on the same field as `like`'s. */
function alignTo(
  size: { length_mm: number; width_mm: number },
  like: { length_mm: number; width_mm: number }
): { length_mm: number; width_mm: number } {
  return size.length_mm >= size.width_mm === like.length_mm >= like.width_mm
    ? { length_mm: size.length_mm, width_mm: size.width_mm }
    : { length_mm: size.width_mm, width_mm: size.length_mm };
}

/** The bezel's recess and outer size oriented like the stone: if the two
 * were recorded with their long axes on different fields, swap so long
 * lines up with long. Rendering a set stone lays it inside the recess,
 * centered in the outer box. */
export function alignedRecessMm(
  bezel: BeadVisual,
  stone: BeadVisual
): { length_mm: number; width_mm: number } {
  return alignTo(recessOf(bezel), stone);
}
export function alignedOuterMm(
  bezel: BeadVisual,
  stone: BeadVisual
): { length_mm: number; width_mm: number } {
  // The outer box follows the recess, which follows the stone.
  const recess = recessOf(bezel);
  const outer = alignTo(bezel, recess);
  return recess.length_mm >= recess.width_mm === stone.length_mm >= stone.width_mm
    ? outer
    : { length_mm: outer.width_mm, width_mm: outer.length_mm };
}

/** Bezel-setting materials in `materials` that fit `cab`, in name order. */
export function fittingBezels(cab: Material, materials: Material[]): Material[] {
  return settingCandidates(cab, materials).fitting;
}

/** Everything the Set into… picker needs: the bezels that fit, plus — for
 * explaining an empty list — the bezels sharing the stone's outline and
 * whichever of those comes nearest to its size. */
export function settingCandidates(
  cab: Material,
  materials: Material[]
): { fitting: Material[]; sameOutline: Material[]; closest: Bezel | null } {
  const stone = cab.visual;
  if (!stone || stone.shape !== "cabochon") {
    return { fitting: [], sameOutline: [], closest: null };
  }
  const bezels = materials
    .filter((m): m is Bezel => m.visual?.shape === "bezel")
    .sort((a, b) => a.name.localeCompare(b.name));
  const sameOutline = bezels.filter((m) => outlineOf(m.visual) === outlineOf(stone));
  const fitting = sameOutline.filter((m) => fits(stone, m.visual));
  const [cabLong, cabShort] = faceAxes(stone);
  // Nearest by the worse of the two axis gaps, so a bezel that's right on
  // one axis but far off on the other doesn't win.
  const gap = (m: Bezel) => {
    const [l, s] = faceAxes(m.visual);
    return Math.max(Math.abs(l - cabLong), Math.abs(s - cabShort));
  };
  const closest = sameOutline.reduce<Bezel | null>(
    (best, m) => (best === null || gap(m) < gap(best) ? m : best),
    null
  );
  return { fitting, sameOutline, closest };
}

/** The bezel a placed cabochon actually sits in: `setting_id` resolved to a
 * material, but only while the bead's material is still a cabochon and the
 * setting still exists as a bezel. A stale id (material deleted, reshaped)
 * resolves to nothing, so rendering, stock counts, the working set and
 * pricing all drop it the same way. */
export function resolveSetting(
  bead: DesignBead,
  materialById: Map<string, Material>
): Material | undefined {
  if (!bead.setting_id) return undefined;
  if (materialById.get(bead.material_id)?.visual?.shape !== "cabochon") return undefined;
  const setting = materialById.get(bead.setting_id);
  return setting?.visual?.shape === "bezel" ? setting : undefined;
}

/** The bail a placed piece actually hangs from (GRA-61): `bail_id` resolved
 * to a material, while the bead's material is still a hanging shape (cabochon,
 * pendant or bezel setting), the bail still
 * exists as a bail, and the stone isn't set in a bezel (a set stone hangs from
 * its bezel's loop, so the setting wins). A stale id resolves to nothing, the
 * same way a stale setting does. */
export function resolveBail(
  bead: DesignBead,
  materialById: Map<string, Material>
): Material | undefined {
  if (!bead.bail_id) return undefined;
  if (!hangs(materialById.get(bead.material_id)?.visual)) return undefined;
  if (resolveSetting(bead, materialById)) return undefined;
  const bail = materialById.get(bead.bail_id);
  return bail?.visual?.shape === "bail" ? bail : undefined;
}

/** The hardware a placed cabochon is mounted in or on: its bezel setting, or
 * its bail. Counted as used material wherever placed elements are. */
export const resolveMount = (bead: DesignBead, materialById: Map<string, Material>) =>
  resolveSetting(bead, materialById) ?? resolveBail(bead, materialById);

/** How far a placed element advances the strand, in mm: the one measure the
 * board and the pricing tab share. A stone in a bezel takes its bail loop's
 * width; a stone on a bail takes the bail's; anything else its own. */
export function advanceMm(bead: DesignBead, materialById: Map<string, Material>): number {
  const setting = resolveSetting(bead, materialById);
  // A bezel connector links inline: the set stone takes the connector's
  // length on the string. Any other setting hangs from its loop.
  if (setting?.visual && pendantAttachment(setting.visual) === "inline") return beadLengthMm(setting);
  if (setting) return CABOCHON_ADVANCE_MM;
  const bail = resolveBail(bead, materialById);
  // A bail recorded with no real length would take no room and stack the
  // pendant on its neighbour, so it falls back to the generic loop's width.
  if (bail?.visual) {
    return bail.visual.length_mm >= 1 ? bail.visual.length_mm : CABOCHON_ADVANCE_MM;
  }
  return beadLengthMm(materialById.get(bead.material_id));
}
