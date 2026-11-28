"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import MaterialDetailModal from "@/components/MaterialDetail";
import MaterialPicker from "@/components/MaterialPicker";
import StrandPreview, { type PreviewElement } from "@/components/StrandPreview";
import { MAX_DESIGN_PHOTOS, type Design, type DesignListing, type Material } from "@/lib/types";
import { BEAD_SHAPES, COMPONENT_SHAPES, plainVisual, type BeadVisual } from "@/lib/bead-visual";
import { GENERIC_CATALOG, isGeneric } from "@/lib/generic-catalog";
import { isLot } from "@/lib/lots";
import { namingIssue } from "@/lib/naming";
import {
  genericsForIdentify,
  IDENTIFY_MAX_PHOTOS,
  inventoryForIdentify,
  lotsForIdentify,
} from "@/lib/identify";
import { updateDesign } from "@/lib/designs";
import { removeImportQueueItem, type ImportQueueItem } from "@/lib/import-queue";
import {
  createImportedDesign,
  identifyPhotos,
  isResolvable,
  planFromResult,
  raiseStockToUse,
  resolveMaterials,
  strandUsage,
  type ResolvedMap,
  type ReviewMaterial,
  type ReviewPlan,
} from "@/lib/piece-import";

// The photo import (GRA-12): photos and an optional description in, a reviewed
// plan out, and a design created from it. The happy case is a piece whose
// materials are all in the inventory already, so matched materials are the
// main content and anything new is called out for the owner to decide.

interface Props {
  materials: Material[];
  onClose: () => void;
  onImported: (design: Design, notice: string | null) => void;
  onMaterialsChanged: () => Promise<void>;
  /** Start from an existing Etsy listing (GRA-53): its photos, a description
   * hint, and the listing link recorded on the new design. */
  initialPhotos?: File[];
  initialDescription?: string;
  etsyListingUrl?: string;
  /** The design's starting name, and the listing as it stands on Etsy, saved
   * as the design's listing so pricing starts from the current text (GRA-58). */
  initialName?: string;
  etsyListing?: DesignListing;
  /** The import queue item these photos came from (GRA-54), removed once the
   * design is saved. */
  queueItem?: ImportQueueItem;
  /** A dialog over the design board, or the full page of /import (GRA-54). */
  variant?: "dialog" | "page";
}

const PHOTO_TIPS =
  "One flat photo of the whole strand with a ruler in the same plane works best. Close-ups are optional and help with small or similar beads.";

const sizeLabel = (v: BeadVisual | null | undefined) =>
  v ? `${v.length_mm} × ${v.width_mm} mm` : null;

export default function PieceImport({
  materials,
  onClose,
  onImported,
  onMaterialsChanged,
  initialPhotos,
  initialDescription,
  etsyListingUrl,
  initialName,
  etsyListing,
  queueItem,
  variant = "dialog",
}: Props) {
  // A plan starts with the name it was handed (an Etsy listing's title).
  const named = (p: ReviewPlan): ReviewPlan => (initialName ? { ...p, name: initialName } : p);
  // A set identified ahead of time (GRA-54) opens straight at the review.
  const seededPlan = queueItem?.identification
    ? named(planFromResult(queueItem.identification, initialDescription ?? null))
    : null;
  const [step, setStep] = useState<"capture" | "review">(seededPlan ? "review" : "capture");
  const [description, setDescription] = useState(initialDescription ?? "");
  const [files, setFiles] = useState<File[]>(initialPhotos ?? []);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [plan, setPlan] = useState<ReviewPlan | null>(seededPlan);
  const [lengthText, setLengthText] = useState(seededPlan ? String(seededPlan.lengthIn) : "");
  // The material whose detail view is open, by id so it re-reads after a save.
  const [viewingId, setViewingId] = useState<string | null>(null);
  // The photo open at full size in the review, by index, so the materials can
  // be checked against it.
  const [zoomed, setZoomed] = useState<number | null>(null);
  // The photos become the design's listing photos unless the owner unticks this.
  const [keepPhotos, setKeepPhotos] = useState(true);
  // Which way a material is being added: a new one typed in, or an existing
  // inventory row that the model didn't identify.
  const [adding, setAdding] = useState<"new" | "inventory" | null>(null);
  // The run of strand elements selected for reassignment, by index.
  const [selected, setSelected] = useState<{ start: number; end: number } | null>(null);
  const [anchor, setAnchor] = useState<number | null>(null);
  // Materials created for the current plan, kept across a failed save so a
  // retry reuses them. Cleared whenever a new identification replaces the plan.
  const resolved = useRef<ResolvedMap>(new Map());
  const panelRef = useRef<HTMLDivElement>(null);

  // Focus moves into the dialog on each step. Escape closes it when no save or
  // identification is running and no detail view is open (that view handles
  // its own Escape).
  useEffect(() => {
    panelRef.current?.focus();
  }, [step]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // Escape closes the dialog only; the page keeps a review in progress.
      if (e.key === "Escape" && zoomed !== null) {
        setZoomed(null);
        return;
      }
      if (variant === "dialog" && e.key === "Escape" && !busy && !viewingId) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [busy, viewingId, onClose, zoomed]);

  // Object URLs are made in the effect, not during render, so strict mode's
  // mount-unmount-mount doesn't revoke URLs that are still on screen.
  const [previews, setPreviews] = useState<string[]>([]);
  useEffect(() => {
    const urls = files.map((f) => URL.createObjectURL(f));
    setPreviews(urls);
    return () => urls.forEach((u) => URL.revokeObjectURL(u));
  }, [files]);

  const lots = useMemo(() => materials.filter((m) => isLot(m)), [materials]);
  const inventory = useMemo(
    () => materials.filter((m) => !isLot(m) && !isGeneric(m)),
    [materials]
  );
  const byId = useMemo(() => new Map(materials.map((m) => [m.id, m])), [materials]);
  const genericByKey = useMemo(() => new Map(GENERIC_CATALOG.map((e) => [e.key, e])), []);
  const viewing = viewingId ? byId.get(viewingId) ?? null : null;

  // What each strand element will look like: the owner's own row for a match,
  // the catalog visual for a finding, otherwise the model's proposal.
  const planStrand = plan?.strand;
  const planMaterials = plan?.materials;
  const previewElements = useMemo<PreviewElement[]>(() => {
    if (!planStrand || !planMaterials) return [];
    const byRef = new Map(planMaterials.map((m) => [m.ref, m]));
    return planStrand.flatMap((ref, i) => {
      const m = byRef.get(ref);
      if (!m || m.removed) return [];
      const visual =
        (m.matchId ? byId.get(m.matchId)?.visual : null) ??
        (m.genericKey ? genericByKey.get(m.genericKey)?.visual : null) ??
        m.visual ??
        null;
      return [{ key: `${ref}-${i}`, visual }];
    });
  }, [planStrand, planMaterials, byId, genericByKey]);

  const identify = async () => {
    setBusy(true);
    setError("");
    try {
      const result = await identifyPhotos(
        // Identify takes a few photos; any beyond that are kept for the listing.
        files.slice(0, IDENTIFY_MAX_PHOTOS),
        description.trim() || null,
        inventoryForIdentify(materials),
        lotsForIdentify(materials),
        genericsForIdentify()
      );
      const next = named(planFromResult(result, description.trim() || null));
      resolved.current.clear();
      setPlan(next);
      setLengthText(String(next.lengthIn));
      setStep("review");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not identify the piece.");
    } finally {
      setBusy(false);
    }
  };

  const updateMaterial = (ref: string, change: Partial<ReviewMaterial>) =>
    setPlan((p) =>
      p && {
        ...p,
        materials: p.materials.map((m) => (m.ref === ref ? { ...m, ...change } : m)),
      }
    );

  const lengthIn = parseFloat(lengthText);
  const lengthOk = Number.isFinite(lengthIn) && lengthIn > 0 && lengthIn < 100;

  // Matched and catalog materials are the happy path; everything else is new
  // and needs a decision before the design can be created.
  const existing = plan?.materials.filter((m) => m.matchId || m.genericKey) ?? [];
  const existingIds = new Set(existing.map((m) => m.matchId).filter((id): id is string => !!id));
  const fresh = plan?.materials.filter((m) => !m.matchId && !m.genericKey) ?? [];
  // How many strand elements each material is used for. Unused materials are
  // not created, and don't need a pick.
  const used = useMemo(() => (plan ? strandUsage(plan) : new Map<string, number>()), [plan]);
  const unresolved = (plan?.materials ?? []).filter(
    (m) => !m.removed && (used.get(m.ref) ?? 0) > 0 && !isResolvable(m)
  );
  const canCreate = !!plan && unresolved.length === 0 && lengthOk && !busy;

  // The visual an element draws with: the owner's row for a match, the catalog
  // entry for a finding, otherwise the model's proposal.
  const visualOfRef = (ref: string): BeadVisual | null => {
    const m = plan?.materials.find((x) => x.ref === ref);
    if (!m) return null;
    return (
      (m.matchId ? byId.get(m.matchId)?.visual : null) ??
      (m.genericKey ? genericByKey.get(m.genericKey)?.visual : null) ??
      m.visual ??
      null
    );
  };

  const addMaterial = (input: {
    name: string;
    kind: ReviewMaterial["kind"];
    shape: BeadVisual["shape"];
    lengthMm: number;
    widthMm: number;
    color: string;
  }) => {
    setPlan((p) =>
      p && {
        ...p,
        materials: [
          ...p.materials,
          {
            ref: `added-${Date.now()}`,
            kind: input.kind,
            name: input.name.trim(),
            confidence: "high",
            matchId: null,
            genericKey: null,
            lotId: null,
            visual: plainVisual({
              shape: input.shape,
              lengthMm: input.lengthMm,
              widthMm: input.widthMm,
              color: input.color,
            }),
            removed: false,
          },
        ],
      }
    );
    setAdding(null);
  };

  // An inventory row the model missed: it is a match from the start, so it needs
  // no visual of its own. The owner assigns elements to it in the strand editor.
  const addFromInventory = (row: Material) => {
    setPlan((p) =>
      p && {
        ...p,
        materials: [
          ...p.materials,
          {
            ref: `inv-${row.id}`,
            kind: CATEGORY_KIND(row.category),
            name: row.name,
            confidence: "high",
            matchId: row.id,
            genericKey: null,
            lotId: null,
            visual: row.visual,
            removed: false,
          },
        ],
      }
    );
    setAdding(null);
  };

  // Click an element to select it, shift-click another to select the run
  // between them, then choose the material for the whole selection.
  const pickElement = (i: number, shift: boolean) => {
    if (shift && anchor !== null) {
      setSelected({ start: Math.min(anchor, i), end: Math.max(anchor, i) });
    } else {
      setAnchor(i);
      setSelected({ start: i, end: i });
    }
  };

  const reassignSelected = (ref: string) => {
    if (!plan || !selected || !ref) return;
    setPlan({
      ...plan,
      strand: plan.strand.map((r, i) => (i >= selected.start && i <= selected.end ? ref : r)),
    });
    setSelected(null);
    setAnchor(null);
  };

  const create = async () => {
    if (!plan) return;
    setBusy(true);
    setError("");
    try {
      const nextPlan = { ...plan, lengthIn };
      await resolveMaterials(nextPlan, lots, resolved.current);
      // Inventory the piece draws on has at least what the piece uses.
      await raiseStockToUse(nextPlan, resolved.current, materials);
      const created = await createImportedDesign(
        nextPlan,
        resolved.current,
        keepPhotos ? files : []
      );
      let design = created.design;
      let linkError: string | null = null;
      if (etsyListingUrl) {
        // The piece is already on Etsy, so it goes straight to Listed.
        try {
          design = await updateDesign(design.id, {
            etsy_listing_url: etsyListingUrl,
            status: "listed",
            ...(etsyListing ? { listing: etsyListing } : {}),
          });
        } catch (e) {
          linkError = e instanceof Error ? e.message : "the link could not be saved";
        }
      }
      const { photoError, skipped } = created;
      // A queued set is used up once its design is saved. If the design's
      // photos failed, the queue item stays so the photos aren't lost; the
      // design already exists, so a second review would make a duplicate.
      let queueNote: string | null = null;
      if (queueItem && !photoError) {
        try {
          await removeImportQueueItem(queueItem);
        } catch {
          queueNote =
            "The design is saved, but its queue item couldn't be removed. Discard it from From queue… so it isn't reviewed twice";
        }
      } else if (queueItem) {
        queueNote =
          "The design's photos failed to save, so the queued item is still under From queue…. Discard it there once you've checked the design";
      }
      const notes = [
        skipped > 0 ? `${skipped} strand element${skipped === 1 ? "" : "s"} left out` : null,
        photoError ? `Design saved, but its photos failed: ${photoError}` : null,
        linkError ? `Design saved, but its Etsy link failed: ${linkError}` : null,
        queueNote,
      ].filter(Boolean);
      onImported(design, notes.length ? notes.join(". ") : null);
    } catch (e) {
      const message = e instanceof Error ? e.message : "Could not create the design.";
      setError(
        resolved.current.size > 0
          ? `${message} Materials already created are kept. Press Create design to try again. Changing a material's choice creates a new one.`
          : `${message} Press Create design to try again.`
      );
    } finally {
      setBusy(false);
    }
  };

  const dialog = variant === "dialog";
  return (
    <div
      className={
        dialog
          ? "fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4"
          : "mx-auto w-full max-w-4xl px-4 py-6"
      }
      role={dialog ? "dialog" : undefined}
      aria-modal={dialog ? "true" : undefined}
      aria-labelledby="piece-import-title"
    >
      <div
        ref={panelRef}
        tabIndex={-1}
        className={
          dialog
            ? "w-full max-w-4xl max-h-[90vh] overflow-auto rounded-lg bg-white shadow-xl focus:outline-none"
            : "w-full rounded-lg border border-gray-200 bg-white focus:outline-none"
        }
      >
        <div className="flex items-center justify-between border-b border-gray-200 px-5 py-3">
          <h2 id="piece-import-title" className="text-lg font-semibold text-gray-900">
            {step === "capture" ? "Create a design from a photo" : "Check the materials"}
          </h2>
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            className="text-sm text-gray-600 hover:text-gray-900 disabled:opacity-50"
          >
            Cancel
          </button>
        </div>

        {step === "capture" && (
          <div className="space-y-4 p-5">
            <label className="block">
              <span className="text-sm font-medium text-gray-700">
                Describe the piece <span className="text-gray-500">(optional)</span>
              </span>
              <textarea
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                rows={2}
                maxLength={300}
                placeholder="e.g. 18 inch necklace, 8mm black onyx rounds, gold spacers, a jasper pendant"
                className="mt-1 w-full rounded-md border border-gray-300 px-3 py-2 text-sm"
              />
            </label>

            <div>
              <span className="block text-sm font-medium text-gray-700">Photos</span>
              <div className="mt-1 flex flex-wrap items-center gap-3">
                <label className="inline-flex cursor-pointer items-center rounded-md border border-gray-300 bg-white px-3 py-2 text-sm font-medium text-gray-800 shadow-sm hover:bg-gray-50 focus-within:ring-2 focus-within:ring-gray-900 focus-within:ring-offset-2">
                  {files.length > 0 ? "Choose different photos" : "Choose photos"}
                  <input
                    type="file"
                    accept="image/*"
                    multiple
                    onChange={(e) => {
                      const picked = Array.from(e.target.files ?? []).slice(0, MAX_DESIGN_PHOTOS);
                      setFiles(picked);
                      e.target.value = "";
                    }}
                    className="sr-only"
                  />
                </label>
                <span className="text-sm text-gray-600">
                  {files.length === 0
                    ? "No photos yet"
                    : `${files.length} photo${files.length === 1 ? "" : "s"} selected`}
                </span>
              </div>
              <p className="mt-1 text-xs text-gray-500">{PHOTO_TIPS}</p>
              {previews.length > 0 && (
                <div className="mt-2 flex gap-2 overflow-x-auto">
                  {previews.map((src) => (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img key={src} src={src} alt="" className="h-24 w-24 rounded object-cover" />
                  ))}
                </div>
              )}
            </div>

            {error && <p className="text-sm text-red-700">{error}</p>}

            <div className="flex justify-end">
              <div className="flex flex-col items-end">
                <button
                  type="button"
                  onClick={identify}
                  disabled={files.length === 0 || busy}
                  className="rounded-md bg-gray-900 px-4 py-2 text-sm text-white disabled:opacity-50"
                >
                  {busy ? "Identifying…" : "Identify materials"}
                </button>
                {busy && (
                  <p role="status" className="mt-2 text-right text-xs text-gray-600">
                    Identifying your photos. This can take up to a minute.
                  </p>
                )}
              </div>
            </div>
          </div>
        )}

        {step === "review" && plan && (
          <div className="space-y-6 p-5">
            <label className="block text-sm text-gray-700">
              Design name
              <input
                value={plan.name}
                onChange={(e) => setPlan({ ...plan, name: e.target.value })}
                maxLength={120}
                placeholder="e.g. Moonstone and tourmaline necklace"
                className="mt-1 w-full rounded-md border border-gray-300 px-3 py-2 text-sm"
              />
            </label>

            <div className="flex flex-wrap items-end justify-between gap-4">
              <p className="text-sm text-gray-700">
                {plan.strand.length} elements · {existing.length} from your inventory
                {fresh.length > 0 && (
                  <span className="font-medium text-amber-800"> · {fresh.length} new</span>
                )}
              </p>
              <label className="text-sm text-gray-700">
                Length (inches)
                <input
                  type="number"
                  step="0.25"
                  value={lengthText}
                  onChange={(e) => setLengthText(e.target.value)}
                  aria-invalid={!lengthOk}
                  className={`ml-2 w-24 rounded-md border px-2 py-1 ${
                    lengthOk ? "border-gray-300" : "border-red-400"
                  }`}
                />
              </label>
            </div>

            {previews.length > 0 && (
              <section aria-labelledby="photos-heading" className="space-y-2">
                <h3 id="photos-heading" className="text-sm font-semibold text-gray-900">
                  Photos ({previews.length})
                </h3>
                <div className="flex gap-2 overflow-x-auto">
                  {previews.map((src, i) => (
                    <button
                      key={src}
                      type="button"
                      onClick={() => setZoomed(i)}
                      aria-label={`Enlarge photo ${i + 1} of ${previews.length}`}
                      className="shrink-0 rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-purple-500"
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={src} alt="" className="h-40 w-40 rounded-md object-cover" />
                    </button>
                  ))}
                </div>
                <p className="text-xs text-gray-500">Click a photo to enlarge it.</p>
              </section>
            )}

            <section aria-labelledby="preview-heading" className="space-y-2">
              <h3 id="preview-heading" className="text-sm font-semibold text-gray-900">
                Preview as worn ({lengthOk ? lengthIn : plan.lengthIn} in)
              </h3>
              <div className="rounded-md border border-gray-200 bg-stone-50 p-3">
                <StrandPreview
                  elements={previewElements}
                  targetMm={(lengthOk ? lengthIn : plan.lengthIn) * 25.4}
                />
              </div>
              <p className="text-xs text-gray-500">
                A quick picture to check the piece looks right. The board draws the same strand.
              </p>
            </section>

            {fresh.length === 0 && (
              <p className="rounded-md bg-green-50 px-3 py-2 text-sm text-green-900">
                Every material on this piece is already in your inventory.
              </p>
            )}

            {existing.length > 0 && (
              <section aria-labelledby="matched-heading" className="space-y-2">
                <h3 id="matched-heading" className="text-sm font-semibold text-gray-900">
                  From your inventory
                </h3>
                {existing.map((m) => (
                  <MatchedRow
                    key={m.ref}
                    material={m}
                    row={m.matchId ? byId.get(m.matchId) ?? null : null}
                    genericName={m.genericKey ? genericByKey.get(m.genericKey)?.name : undefined}
                    uses={used.get(m.ref) ?? 0}
                    inventory={inventory}
                    onView={setViewingId}
                    onChange={(change) => updateMaterial(m.ref, change)}
                  />
                ))}
              </section>
            )}

            {fresh.length > 0 && (
              <section aria-labelledby="new-heading" className="space-y-2">
                <h3 id="new-heading" className="text-sm font-semibold text-amber-900">
                  Not in your inventory yet
                </h3>
                <p className="text-xs text-gray-600">
                  These are created when you confirm. Check each one, or pick the existing material it is.
                </p>
                {fresh.map((m) => (
                  <NewRow
                    key={m.ref}
                    material={m}
                    lots={lots}
                    lotRow={m.lotId ? byId.get(m.lotId) ?? null : null}
                    uses={used.get(m.ref) ?? 0}
                    inventory={inventory}
                    onView={setViewingId}
                    onChange={(change) => updateMaterial(m.ref, change)}
                  />
                ))}
              </section>
            )}

            <section aria-labelledby="add-heading" className="space-y-2">
              <h3 id="add-heading" className="sr-only">Add a material</h3>
              {adding === "new" && (
                <AddMaterialForm onAdd={addMaterial} onCancel={() => setAdding(null)} />
              )}
              {adding === "inventory" && (
                <div className="rounded-md border border-gray-300 bg-white p-3 space-y-2">
                  <p className="text-sm font-medium text-gray-900">Add from your inventory</p>
                  <ExistingPicker
                    inventory={inventory.filter((row) => !existingIds.has(row.id))}
                    onChoose={(id) => {
                      const row = byId.get(id);
                      if (row) addFromInventory(row);
                    }}
                  />
                  <div className="flex justify-end">
                    <button type="button" onClick={() => setAdding(null)} className="text-xs text-gray-600 underline">
                      Cancel
                    </button>
                  </div>
                </div>
              )}
              {adding === null && (
                <div className="flex flex-wrap gap-4 text-sm">
                  <button type="button" onClick={() => setAdding("inventory")} className="text-gray-800 underline">
                    + Add a material from your inventory
                  </button>
                  <button type="button" onClick={() => setAdding("new")} className="text-gray-800 underline">
                    + Add a new material
                  </button>
                </div>
              )}
            </section>

            <details className="rounded-md border border-gray-200 p-3" open={!!selected || undefined}>
              <summary className="cursor-pointer text-sm font-semibold text-gray-900">
                Which material is each element?
              </summary>
              <p className="mt-2 text-xs text-gray-600">
                Click an element, shift-click another to select the run between them, then choose
                its material. Use this to split a material the model merged, or to correct a match
                that only applies to some elements.
              </p>
              <ol className="mt-3 flex flex-wrap gap-1.5">
                {plan.strand.map((ref, i) => {
                  const m = plan.materials.find((x) => x.ref === ref);
                  const inRun = !!selected && i >= selected.start && i <= selected.end;
                  return (
                    <li key={i}>
                      <button
                        type="button"
                        aria-pressed={inRun}
                        title={m?.name ?? "Unassigned"}
                        onClick={(e) => pickElement(i, e.shiftKey)}
                        className={`flex items-center gap-1 rounded border px-1.5 py-0.5 text-xs ${
                          inRun ? "border-gray-900 ring-2 ring-gray-900" : "border-gray-200"
                        } ${m?.removed ? "line-through opacity-40" : ""}`}
                      >
                        <span
                          className="inline-block h-3 w-3 rounded-full border border-gray-300"
                          style={{ backgroundColor: visualOfRef(ref)?.color ?? "#d1d5db" }}
                        />
                        {i + 1}
                      </button>
                    </li>
                  );
                })}
              </ol>
              {selected && (
                <div className="mt-3 flex flex-wrap items-center gap-2 text-sm">
                  <span className="text-gray-700">
                    {selected.end - selected.start + 1} selected, assign to
                  </span>
                  <select
                    value=""
                    onChange={(e) => reassignSelected(e.target.value)}
                    aria-label="Assign selected elements to material"
                    className="rounded-md border border-gray-300 bg-white px-2 py-1 text-sm"
                  >
                    <option value="">Choose a material…</option>
                    {plan.materials
                      .filter((m) => !m.removed)
                      .map((m) => (
                        <option key={m.ref} value={m.ref}>
                          {m.name || "(unnamed)"}
                        </option>
                      ))}
                  </select>
                  <button
                    type="button"
                    onClick={() => {
                      setSelected(null);
                      setAnchor(null);
                    }}
                    className="text-xs text-gray-600 underline"
                  >
                    Clear selection
                  </button>
                </div>
              )}
            </details>

            {unresolved.length > 0 && (
              <p className="text-sm text-amber-800">
                {unresolved.length} material{unresolved.length === 1 ? "" : "s"} need a pick from your
                inventory before the design can be created.
              </p>
            )}
            {files.length > 0 && (
              <label className="flex items-start gap-2 text-sm text-gray-700">
                <input
                  type="checkbox"
                  checked={keepPhotos}
                  onChange={(e) => setKeepPhotos(e.target.checked)}
                  className="mt-1"
                />
                <span>
                  Keep these photos as the design&apos;s listing photos
                  <span className="block text-xs text-gray-500">
                    The first photo becomes the primary listing photo. Untick to discard them.
                  </span>
                </span>
              </label>
            )}
            {error && <p className="text-sm text-red-700">{error}</p>}

            <div className="flex justify-between">
              <button
                type="button"
                onClick={() => setStep("capture")}
                disabled={busy}
                className="rounded-md border border-gray-300 px-4 py-2 text-sm text-gray-700 disabled:opacity-50"
              >
                Back
              </button>
              <button
                type="button"
                onClick={create}
                disabled={!canCreate}
                className="rounded-md bg-gray-900 px-4 py-2 text-sm text-white disabled:opacity-50"
              >
                {busy ? "Creating…" : "Create design"}
              </button>
            </div>
          </div>
        )}
      </div>

      {zoomed !== null && previews[zoomed] && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Photo ${zoomed + 1} of ${previews.length}`}
          className="fixed inset-0 z-[60] flex flex-col items-center justify-center gap-3 bg-black/80 p-4"
          onClick={() => setZoomed(null)}
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={previews[zoomed]}
            alt=""
            className="max-h-[80vh] max-w-full rounded-md object-contain"
          />
          <div className="flex items-center gap-2" onClick={(e) => e.stopPropagation()}>
            {previews.length > 1 && (
              <>
                <button
                  type="button"
                  onClick={() => setZoomed((zoomed + previews.length - 1) % previews.length)}
                  className="min-h-11 rounded-md bg-white px-4 text-sm text-gray-900"
                >
                  Previous
                </button>
                <span className="text-sm text-white">
                  {zoomed + 1} of {previews.length}
                </span>
                <button
                  type="button"
                  onClick={() => setZoomed((zoomed + 1) % previews.length)}
                  className="min-h-11 rounded-md bg-white px-4 text-sm text-gray-900"
                >
                  Next
                </button>
              </>
            )}
            <button
              type="button"
              autoFocus
              onClick={() => setZoomed(null)}
              className="min-h-11 rounded-md bg-white px-4 text-sm text-gray-900"
            >
              Close
            </button>
          </div>
        </div>
      )}

      {viewing && (
        <MaterialDetailModal
          material={viewing}
          onClose={() => setViewingId(null)}
          onChanged={onMaterialsChanged}
          onError={setError}
        />
      )}
    </div>
  );
}

function RemoveToggle({
  removed,
  onChange,
}: {
  removed: boolean;
  onChange: (change: Partial<ReviewMaterial>) => void;
}) {
  return (
    <button
      type="button"
      onClick={() => onChange({ removed: !removed })}
      className="text-xs text-gray-600 underline hover:text-gray-900"
    >
      {removed ? "Restore" : "Leave out of this design"}
    </button>
  );
}

/** A material the owner already has. Name, category and size are shown so the
 * match can be checked at a glance; "View details" opens the inventory row. */
function MatchedRow({
  material: m,
  row,
  genericName,
  uses,
  inventory,
  onView,
  onChange,
}: {
  material: ReviewMaterial;
  row: Material | null;
  genericName: string | undefined;
  uses: number;
  inventory: Material[];
  onView: (id: string) => void;
  onChange: (change: Partial<ReviewMaterial>) => void;
}) {
  const [picking, setPicking] = useState(false);
  const color = row?.visual?.color ?? "#d1d5db";
  const title = row?.name ?? genericName ?? m.name;
  const detail = [
    row ? [row.category, sizeLabel(row.visual)].filter(Boolean).join(" · ") : "Catalog finding",
    `${uses} in strand`,
  ].join(" · ");

  return (
    <div
      className={`rounded-md border p-3 ${
        m.removed ? "border-dashed border-gray-300 opacity-60" : "border-gray-200"
      }`}
    >
      <div className="flex flex-wrap items-center gap-3">
        <span
          className="inline-block h-5 w-5 shrink-0 rounded-full border border-gray-300"
          style={{ backgroundColor: color }}
        />
        <div className="min-w-0 flex-1">
          <p className={`truncate text-sm font-medium text-gray-900 ${m.removed ? "line-through" : ""}`}>
            {title}
          </p>
          <p className="text-xs text-gray-500">{detail}</p>
        </div>
        {row && (
          <button
            type="button"
            onClick={() => onView(row.id)}
            className="rounded-md border border-gray-300 px-2.5 py-1 text-xs text-gray-800 hover:bg-gray-50"
          >
            View details
          </button>
        )}
        {!m.genericKey && (
          <button
            type="button"
            onClick={() => setPicking((p) => !p)}
            aria-expanded={picking}
            className="text-xs text-gray-700 underline"
          >
            {picking ? "Close" : "Change"}
          </button>
        )}
        {!m.genericKey && (
          <button
            type="button"
            onClick={() => onChange({ matchId: null, lotId: null })}
            className="text-xs text-gray-700 underline"
            title="This is a different material: name it as new, for example one from a lot"
          >
            Not this one: create as new
          </button>
        )}
        <RemoveToggle removed={m.removed} onChange={onChange} />
      </div>

      {picking && (
        <ExistingPicker
          inventory={inventory}
          onChoose={(id) => {
            onChange({ matchId: id, lotId: null, genericKey: null });
            setPicking(false);
          }}
        />
      )}
    </div>
  );
}

/** A material the inventory doesn't have yet: created on confirm, unless the
 * owner picks an existing row or takes it from a lot. */
function NewRow({
  material: m,
  lots,
  lotRow,
  uses,
  inventory,
  onView,
  onChange,
}: {
  material: ReviewMaterial;
  lots: Material[];
  lotRow: Material | null;
  uses: number;
  inventory: Material[];
  onView: (id: string) => void;
  onChange: (change: Partial<ReviewMaterial>) => void;
}) {
  const [picking, setPicking] = useState(false);
  const [pickingLot, setPickingLot] = useState(false);
  const color = m.visual?.color ?? "#d1d5db";

  return (
    <div
      className={`rounded-md border p-3 ${
        m.removed ? "border-dashed border-gray-300 opacity-60" : "border-amber-300 bg-amber-50/40"
      }`}
    >
      <div className="flex flex-wrap items-center gap-3">
        <span
          className="inline-block h-5 w-5 shrink-0 rounded-full border border-gray-300"
          style={{ backgroundColor: color }}
        />
        <input
          value={m.name}
          onChange={(e) => onChange({ name: e.target.value })}
          aria-invalid={!!namingIssue(m.name)}
          aria-describedby={namingIssue(m.name) ? `${m.ref}-naming` : undefined}
          className={`min-w-0 flex-1 rounded-md border bg-white px-2 py-1 text-sm ${
            namingIssue(m.name) ? "border-amber-500" : "border-gray-300"
          }`}
          aria-label="Material name"
        />
        <span className="text-xs text-gray-600">
          {m.kind}
          {sizeLabel(m.visual) ? ` · ${sizeLabel(m.visual)}` : ""}
          {m.confidence === "low" ? " · check this" : ""}
        </span>
        <RemoveToggle removed={m.removed} onChange={onChange} />
      </div>

      {!m.removed && namingIssue(m.name) && (
        <p id={`${m.ref}-naming`} className="mt-2 text-xs text-amber-800">
          {namingIssue(m.name)}
        </p>
      )}

      {!m.removed && (
        <div className="mt-2 flex flex-wrap items-center gap-3 text-sm text-gray-700">
          {lots.length > 0 && (
            <>
              <span className="text-xs text-gray-700">
                {lotRow ? `From lot: ${lotRow.name}` : "Not from a lot"}
              </span>
              <button
                type="button"
                onClick={() => {
                  setPickingLot((p) => !p);
                  setPicking(false);
                }}
                aria-expanded={pickingLot}
                className="rounded-md border border-gray-300 bg-white px-2.5 py-1 text-xs text-gray-800 hover:bg-gray-50"
              >
                {pickingLot ? "Close lot list" : lotRow ? "Change lot…" : "Take from a lot…"}
              </button>
              {lotRow && (
                <button
                  type="button"
                  onClick={() => onChange({ lotId: null })}
                  className="text-xs text-gray-700 underline"
                >
                  Remove lot
                </button>
              )}
            </>
          )}
          {lotRow && (
            <button
              type="button"
              onClick={() => onView(lotRow.id)}
              className="rounded-md border border-gray-300 bg-white px-2.5 py-1 text-xs text-gray-800 hover:bg-gray-50"
            >
              View lot
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              setPicking((p) => !p);
              setPickingLot(false);
            }}
            aria-expanded={picking}
            className="text-xs text-gray-700 underline"
          >
            {picking ? "Close" : "Use an existing material instead"}
          </button>
          {!m.visual && (
            <span className="text-amber-800">No visual yet: pick an existing material.</span>
          )}
        </div>
      )}

      {picking && (
        <ExistingPicker
          inventory={inventory}
          onChoose={(id) => {
            onChange({ matchId: id, lotId: null, genericKey: null });
            setPicking(false);
          }}
        />
      )}
      {pickingLot && (
        <MaterialPicker
          materials={lots}
          filters={false}
          searchPlaceholder="Search your lots by name, type or supplier…"
          searchLabel="Search your lots"
          emptyText="No lots in your inventory."
          onChoose={(id) => {
            onChange({ lotId: id });
            setPickingLot(false);
          }}
        />
      )}
    </div>
  );
}

/** Choosing a material the owner already has: the inventory page's search and
 * filters, so a stone can be found by type, colour or size and not only by
 * remembering its name. */
function ExistingPicker({
  inventory,
  onChoose,
}: {
  inventory: Material[];
  onChoose: (id: string) => void;
}) {
  return (
    <MaterialPicker
      materials={inventory}
      onChoose={onChoose}
      searchPlaceholder="Search your inventory…"
      searchLabel="Search your inventory"
      emptyText="Nothing else in your inventory to choose."
    />
  );
}

const CATEGORY_KIND = (category: string): ReviewMaterial["kind"] => {
  if (category === "Cabochons") return "stone";
  if (category === "Findings") return "hardware";
  return "bead";
};

const DEFAULT_SHAPE: Record<ReviewMaterial["kind"], BeadVisual["shape"]> = {
  bead: "round",
  stone: "cabochon",
  hardware: "jump-ring",
};

const KIND_SHAPES: Record<ReviewMaterial["kind"], readonly BeadVisual["shape"][]> = {
  bead: BEAD_SHAPES,
  stone: ["cabochon"],
  hardware: COMPONENT_SHAPES,
};

function AddMaterialForm({
  onAdd,
  onCancel,
}: {
  onAdd: (input: {
    name: string;
    kind: ReviewMaterial["kind"];
    shape: BeadVisual["shape"];
    lengthMm: number;
    widthMm: number;
    color: string;
  }) => void;
  onCancel: () => void;
}) {
  const [name, setName] = useState("");
  const [kind, setKind] = useState<ReviewMaterial["kind"]>("bead");
  const [shape, setShape] = useState<BeadVisual["shape"]>(DEFAULT_SHAPE.bead);
  const [lengthText, setLengthText] = useState("6");
  const [widthText, setWidthText] = useState("6");
  const [color, setColor] = useState("#9ca3af");

  // A chain element is always one 1-inch segment, so its length is fixed.
  const isChain = shape === "chain";
  const lengthMm = isChain ? 25.4 : parseFloat(lengthText);
  const widthMm = parseFloat(widthText);
  const valid =
    name.trim().length > 0 &&
    Number.isFinite(lengthMm) &&
    lengthMm > 0 &&
    Number.isFinite(widthMm) &&
    widthMm > 0;

  return (
    <div className="rounded-md border border-gray-300 bg-white p-3 space-y-3">
      <p className="text-sm font-medium text-gray-900">New material</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="text-sm text-gray-700">
          Name
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. Tiger's Eye Beads 6mm Round"
            className="mt-1 w-full rounded-md border border-gray-300 px-2 py-1 text-sm"
          />
        </label>
        <label className="text-sm text-gray-700">
          Kind
          <select
            value={kind}
            onChange={(e) => {
              const next = e.target.value as ReviewMaterial["kind"];
              setKind(next);
              setShape(DEFAULT_SHAPE[next]);
            }}
            className="mt-1 w-full rounded-md border border-gray-300 bg-white px-2 py-1 text-sm"
          >
            <option value="bead">Bead</option>
            <option value="stone">Cabochon or pendant stone</option>
            <option value="hardware">Hardware</option>
          </select>
        </label>
        <label className="text-sm text-gray-700">
          Shape
          <select
            value={shape}
            onChange={(e) => setShape(e.target.value as BeadVisual["shape"])}
            className="mt-1 w-full rounded-md border border-gray-300 bg-white px-2 py-1 text-sm"
          >
            {KIND_SHAPES[kind].map((sh) => (
              <option key={sh} value={sh}>
                {sh}
              </option>
            ))}
          </select>
        </label>
        <div className="flex gap-3">
          <label className="text-sm text-gray-700">
            Length (mm)
            <input
              type="number"
              step="0.5"
              value={isChain ? "25.4" : lengthText}
              disabled={isChain}
              onChange={(e) => setLengthText(e.target.value)}
              className="mt-1 w-24 rounded-md border border-gray-300 px-2 py-1 text-sm disabled:bg-gray-100"
            />
          </label>
          <label className="text-sm text-gray-700">
            Width (mm)
            <input
              type="number"
              step="0.5"
              value={widthText}
              onChange={(e) => setWidthText(e.target.value)}
              className="mt-1 w-24 rounded-md border border-gray-300 px-2 py-1 text-sm"
            />
          </label>
        </div>
        <label className="text-sm text-gray-700">
          Colour
          <input
            type="color"
            value={color}
            onChange={(e) => setColor(e.target.value)}
            className="mt-1 h-8 w-16 rounded border border-gray-300 bg-white"
          />
        </label>
      </div>
      <p className="text-xs text-gray-500">
        Finish and drill can be refined in the details once the material is created.
      </p>
      <div className="flex justify-end gap-2">
        <button type="button" onClick={onCancel} className="rounded-md border border-gray-300 px-3 py-1.5 text-sm text-gray-700">
          Cancel
        </button>
        <button
          type="button"
          disabled={!valid}
          onClick={() => onAdd({ name, kind, shape, lengthMm, widthMm, color })}
          className="rounded-md bg-gray-900 px-3 py-1.5 text-sm text-white disabled:opacity-50"
        >
          Add material
        </button>
      </div>
    </div>
  );
}

