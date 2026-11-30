import { resolveMount } from "./bezel-fit";
import { isGeneric } from "./generic-catalog";
import { isLot } from "./lots";
import type { Design, DesignBead, DesignStatus, Material } from "./types";

// What designs have used up (GRA-70). Pure functions, so the board, the
// inventory page and the photo import all count the same way.

/** Statuses at which a piece has used its materials: it is being made or it
 * exists. A design still being planned, or archived, leaves them available. */
const USING_STATUSES = new Set<DesignStatus>([
  "construction",
  "finished",
  "listed",
  "keeping",
  "sold",
]);

export const usesStock = (status: DesignStatus) => USING_STATUSES.has(status);

/** Whether a material's quantity is a count that designs draw down. A
 * generic's is a placeholder 0, and a lot's is the parcel as sold. */
export const tracksStock = (m: Material | null | undefined): m is Material =>
  !!m && !isGeneric(m) && !isLot(m);

/** How many of each material a strand holds, keyed in the order the materials
 * first appear on it. A cabochon's bezel setting or bail counts like a placed
 * element. */
export function strandUse(
  beads: DesignBead[],
  materialById: Map<string, Material>
): Map<string, number> {
  const counts = new Map<string, number>();
  const add = (id: string) => counts.set(id, (counts.get(id) ?? 0) + 1);
  for (const b of beads) {
    add(b.material_id);
    const mount = resolveMount(b, materialById);
    if (mount) add(mount.id);
  }
  return counts;
}

/** How many of each material the designs that use stock hold between them.
 * `exceptId` leaves one design out: the board counts its open design from the
 * strand on screen instead, so that design's use is never counted twice. */
export function usedByDesigns(
  designs: Pick<Design, "id" | "status" | "beads">[],
  materialById: Map<string, Material>,
  exceptId?: string | null
): Map<string, number> {
  const used = new Map<string, number>();
  for (const d of designs) {
    if (d.id === exceptId || !usesStock(d.status)) continue;
    for (const [id, n] of strandUse(d.beads ?? [], materialById)) {
      used.set(id, (used.get(id) ?? 0) + n);
    }
  }
  return used;
}
