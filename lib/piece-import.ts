import { apiHeaders } from "./auth";
import type { BeadVisual } from "./bead-visual";
import { GENERIC_CATALOG } from "./generic-catalog";
import { categoryForShape } from "./categories";
import {
  addMaterials,
  ensureGenericMaterial,
  NEW_MATERIAL_DEFAULTS,
  specifyFromLot,
  updateMaterial,
} from "./materials";
import { createDesign, listDesigns, updateDesign } from "./designs";
import { tracksStock, usedByDesigns } from "./stock-use";
import { uploadDesignPhoto } from "./design-photos";
import { uploadForProcessing } from "./photo-upload";
import type { IdentifyMaterial, IdentifyRequest, IdentifyResult } from "./identify";
import { MAX_BEADS, type Design, type DesignBead, type Material } from "./types";

const MM_PER_INCH = 25.4;

/** sessionStorage key carrying a just-saved import (its design and notice)
 * from /import back to the design board, which opens the design. */
export const IMPORTED_DESIGN_KEY = "jdt-imported-design";

// Client side of the photo import (GRA-12): sends the photos to identify, and
// turns the owner's reviewed plan into materials and a design. Each material is
// created once per decision; the caller keeps the resolved rows so a retry
// after a failed save reuses them instead of creating duplicates.

export type ReviewMaterial = {
  ref: string;
  kind: IdentifyMaterial["kind"];
  name: string;
  confidence: IdentifyMaterial["confidence"];
  /** An owned inventory row this element is (set by the owner or the model). */
  matchId: string | null;
  /** A generic catalog key for hardware the catalog covers. */
  genericKey: string | null;
  /** A lot to take this new material out of, when it is one. */
  lotId: string | null;
  /** The visual the model proposed. Used for a new material; for a match it
   * is kept so "Create new instead" has something to create from. */
  visual: BeadVisual | null;
  removed: boolean;
};

export interface ReviewPlan {
  materials: ReviewMaterial[];
  strand: string[];
  lengthIn: number;
  /** The design's name, as the owner types it in review. */
  name: string;
  description: string | null;
  /** Strand entries the model sent that named no material. */
  droppedRefs: number;
}

const DEFAULT_LENGTH_IN = 7;

/** Materials already created for this plan, keyed by ref. `sig` records the
 * decision that produced the row, so a retry reuses it only when the owner's
 * choice is unchanged; `name` lets a rename reach the row instead of making a
 * second one. */
export type ResolvedMap = Map<
  string,
  /** `quantity` is the stock the import gave a row it created (absent for a
   * matched or catalog row, whose stock the import never sets). */
  { id: string; sig: string; name: string; quantity?: number }
>;

const decisionSignature = (m: ReviewMaterial) =>
  [m.matchId ?? "", m.genericKey ?? "", m.lotId ?? "", m.visual ? "visual" : ""].join("|");

const CATEGORY_FOR_KIND: Record<IdentifyMaterial["kind"], string> = {
  bead: "Beads",
  stone: "Cabochons",
  hardware: "Findings",
};

export function planFromResult(result: IdentifyResult, description: string | null): ReviewPlan {
  return {
    materials: result.materials.map((m) => ({
      ref: m.ref,
      kind: m.kind,
      name: m.name,
      confidence: m.confidence,
      matchId: m.matched_material_id,
      genericKey: m.generic_key,
      lotId: m.lot_id,
      visual: m.visual,
      removed: false,
    })),
    strand: result.strand,
    lengthIn: result.strand_length_in ?? DEFAULT_LENGTH_IN,
    name: "",
    description,
    droppedRefs: result.dropped_refs,
  };
}

/** How many strand elements use each ref. */
export const strandUsage = (plan: ReviewPlan) => {
  const counts = new Map<string, number>();
  for (const ref of plan.strand) counts.set(ref, (counts.get(ref) ?? 0) + 1);
  return counts;
};

/** A material is resolvable when it has an owned match, a catalog entry, or a
 * visual to create from. Anything else needs the owner to pick one. */
export const isResolvable = (m: ReviewMaterial) =>
  !!m.matchId || !!m.genericKey || !!m.visual;

/** Upload the photos as transient copies and ask for the identification. */
export async function identifyPhotos(
  files: File[],
  description: string | null,
  inventory: IdentifyRequest["inventory"],
  lots: IdentifyRequest["lots"],
  generics: IdentifyRequest["generics"]
): Promise<IdentifyResult> {
  const photos = [];
  for (const file of files) {
    const { path, mediaType } = await uploadForProcessing(file);
    photos.push({ path, mediaType });
  }
  const res = await fetch("/api/identify-piece", {
    method: "POST",
    headers: await apiHeaders(),
    body: JSON.stringify({ photos, description, inventory, lots, generics }),
  });
  const result = await res.json();
  if (!res.ok) throw new Error(result.error || `Request failed (${res.status})`);
  return result as IdentifyResult;
}

/** Create or resolve each kept material once. Fills `resolved` as it goes. */
export async function resolveMaterials(
  plan: ReviewPlan,
  lots: Material[],
  resolved: ResolvedMap
): Promise<void> {
  // Materials no element uses are not created: a stray row would only clutter
  // the inventory.
  const used = strandUsage(plan);
  for (const m of plan.materials) {
    if (m.removed || !used.has(m.ref)) continue;
    const sig = decisionSignature(m);
    const done = resolved.get(m.ref);
    if (done && done.sig === sig) {
      // Same decision as before: reuse the row. A rename made after a failed
      // save goes to the row we already created, not to a second one. Owned
      // rows (matches) and catalog rows keep their own names.
      // The same goes for its stock: if the strand changed since the failed
      // save, the row's count follows what the design uses now.
      if (!m.matchId && !m.genericKey) {
        const count = used.get(m.ref) ?? 0;
        if (done.name !== m.name || done.quantity !== count) {
          await updateMaterial(done.id, { name: m.name, quantity: count });
          resolved.set(m.ref, { ...done, name: m.name, quantity: count });
        }
      }
      continue;
    }

    if (m.matchId) {
      resolved.set(m.ref, { id: m.matchId, sig, name: m.name });
      continue;
    }

    if (m.genericKey) {
      const entry = GENERIC_CATALOG.find((e) => e.key === m.genericKey);
      if (!entry) throw new Error(`Unknown catalog item for "${m.name}".`);
      const row = await ensureGenericMaterial(entry);
      resolved.set(m.ref, { id: row.id, sig, name: m.name });
      continue;
    }

    if (!m.visual) throw new Error(`Pick a material for "${m.name}" before creating the design.`);

    // Hardware is filed by what it is: a bezel, bail, connector or chain
    // each has its own category.
    const category = m.kind === "hardware" ? categoryForShape(m.visual.shape) : CATEGORY_FOR_KIND[m.kind];
    // The piece exists, so there are at least as many of this material as it
    // uses. Starting stock there keeps the new design from warning that it
    // needs more than the inventory holds. Cost is still the owner's to enter.
    const quantity = used.get(m.ref) ?? 0;
    if (m.lotId) {
      const lot = lots.find((l) => l.id === m.lotId);
      if (!lot) throw new Error(`The lot for "${m.name}" is no longer in inventory.`);
      // The lot's cost slice is the owner's to enter later (see the lot panel).
      const row = await specifyFromLot(lot, {
        name: m.name,
        category,
        quantity,
        unit_type: "piece",
        lot_cost: 0,
        visual: m.visual,
      });
      resolved.set(m.ref, { id: row.id, sig, name: m.name, quantity });
      continue;
    }

    const [row] = await addMaterials([
      {
        ...NEW_MATERIAL_DEFAULTS,
        name: m.name,
        category,
        quantity,
        visual: m.visual,
      },
    ]);
    if (!row) throw new Error(`Could not create "${m.name}".`);
    resolved.set(m.ref, { id: row.id, sig, name: m.name, quantity });
  }
}

/** The strand as design beads: skips removed materials, refs that didn't
 * resolve, and anything past the board's bead cap. Returns how many were
 * skipped so the owner can be told. */
export function beadsFromPlan(
  plan: ReviewPlan,
  resolved: ResolvedMap
): { beads: DesignBead[]; skipped: number } {
  const removed = new Set(plan.materials.filter((m) => m.removed).map((m) => m.ref));
  let skipped = 0;
  const beads: DesignBead[] = [];
  for (const ref of plan.strand) {
    const id = resolved.get(ref)?.id;
    if (!id || removed.has(ref) || beads.length >= MAX_BEADS) {
      skipped += 1;
      continue;
    }
    beads.push({ material_id: id });
  }
  return { beads, skipped };
}

/** Raises the stock of any inventory material the design uses more of than is
 * left. The piece exists, and so do the other pieces made from the same
 * material, so there are at least as many as they use between them (GRA-70);
 * without this an imported design warns that it needs more than the inventory
 * holds, or leaves the material showing less than none remaining. Stock is
 * only ever raised, and never lowered. Generic catalog items and lots aren't
 * stock-counted, so they're left alone. Call it before the design is created,
 * so the design isn't among those already counted. `materials` is the
 * inventory as it was before the import: rows the import just created aren't
 * in it, and already have their count. */
export async function raiseStockToUse(
  plan: ReviewPlan,
  resolved: ResolvedMap,
  materials: Material[]
): Promise<void> {
  // Counted from the elements actually placed, per material: two entries in
  // the plan can resolve to the same inventory row.
  const need = new Map<string, number>();
  for (const b of beadsFromPlan(plan, resolved).beads) {
    need.set(b.material_id, (need.get(b.material_id) ?? 0) + 1);
  }
  const byId = new Map(materials.map((m) => [m.id, m]));
  const usedElsewhere = usedByDesigns(await listDesigns(), byId);
  for (const [id, count] of need) {
    const m = byId.get(id);
    if (!tracksStock(m)) continue;
    const total = count + (usedElsewhere.get(id) ?? 0);
    if (total > m.quantity) await updateMaterial(id, { quantity: total });
  }
}

/** Create the design from a resolved plan, then keep the photos on it. The
 * design row is created before its photos because the photo folder is keyed by
 * design id. A photo failure leaves the design in place and is reported. */
export async function createImportedDesign(
  plan: ReviewPlan,
  resolved: ResolvedMap,
  photos: File[]
): Promise<{ design: Design; photoError: string | null; skipped: number }> {
  const { beads, skipped } = beadsFromPlan(plan, resolved);
  const design = await createDesign({
    name: plan.name.trim().slice(0, 120) || "Imported piece",
    target_length_mm: Math.round(plan.lengthIn * MM_PER_INCH * 100) / 100,
    beads,
    status: "finished",
  });

  const skippedTotal = skipped + plan.droppedRefs;
  let photoError: string | null = null;
  try {
    const paths: string[] = [];
    for (const file of photos) paths.push(await uploadDesignPhoto(design.id, file));
    const saved = await updateDesign(design.id, { photo_paths: paths });
    return { design: saved, photoError, skipped: skippedTotal };
  } catch (e) {
    photoError = e instanceof Error ? e.message : "Photos could not be saved.";
    return { design, photoError, skipped: skippedTotal };
  }
}
