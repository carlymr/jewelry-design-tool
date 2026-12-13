"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { X } from "lucide-react";
import BeadSwatch from "@/components/BeadSwatch";
import {
  fieldClass,
  LotToggle,
  parseStockDraft,
  StockFields,
  updateStock,
  ColorFields,
  VisualFields,
  type StockDraft,
} from "@/components/MaterialFields";
import { PhotoFillButton, PhotoFillSummary, useObjectUrl } from "@/components/PhotoReview";
import { addMaterials, replaceMaterialFace, updateMaterial } from "@/lib/materials";
import { formatSizeMm } from "@/lib/bead-visual";
import type { PhotoAnalysis } from "@/lib/photo-analysis";
import { generateVisualForName } from "@/lib/visuals";
import {
  applyDraftFields,
  parseDraftSize,
  emptyVisualDraft,
  visualDraftOf,
  visualFromDraft,
  type VisualDraft,
  type VisualField,
} from "@/lib/visual-draft";

// Adding a material by hand (from the inventory's Add Material button). The
// same fields as the detail modal (components/MaterialFields.tsx), so what a
// photo reads — or gets wrong — can be corrected before the row exists.

const emptyStock = (): StockDraft => ({
  category: "Beads",
  unit_cost: "",
  unit_type: "piece",
  quantity: "",
  is_lot: false,
  lot_price: "",
  total: "",
  cost_basis: "unit",
});

// Only the fields the owner touches are used when there's no photo; the
// rest come from the visual generated from the name.
const emptyLook = emptyVisualDraft;

interface Props {
  onClose: () => void;
  /** After each successful save (the modal may stay open for another). */
  onCreated: () => Promise<void>;
  /** Post-save warnings (a failed visual or face photo) go to the parent's banner. */
  onError: (message: string) => void;
}

export default function AddMaterialModal({ onClose, onCreated, onError }: Props) {
  const [name, setName] = useState("");
  const [stock, setStock] = useState<StockDraft>(emptyStock);
  const [look, setLook] = useState<VisualDraft>(emptyLook);
  const touched = useRef(new Set<VisualField>());
  // The name was filled in by a photo, so the next photo may replace it.
  const nameFromPhoto = useRef(false);
  const [photo, setPhoto] = useState<{ analysis: PhotoAnalysis; photo: File } | null>(null);
  const [readingPhoto, setReadingPhoto] = useState(false);
  const [withVisual, setWithVisual] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [added, setAdded] = useState(0);
  const nameRef = useRef<HTMLInputElement>(null);
  const photoUrl = useObjectUrl(photo?.photo ?? null);
  const lot = stock.is_lot;
  // The look fields apply to a photo's visual, or to one generated from the name.
  const showLook = !lot && (!!photo || withVisual);

  useEffect(() => {
    nameRef.current?.focus();
  }, []);

  const setStockDraft = (patch: Partial<StockDraft>) => setStock((f) => updateStock(f, patch));
  const setLookDraft = (patch: Partial<VisualDraft>, field: VisualField) => {
    touched.current.add(field);
    setLook((d) => ({ ...d, ...patch }));
  };

  // What will be drawn: the photo's visual with the corrections so far.
  const preview = useMemo(() => {
    if (!photo) return null;
    try {
      return visualFromDraft(photo.analysis.visual, look);
    } catch {
      return photo.analysis.visual; // a half-typed size
    }
  }, [photo, look]);

  // A name the owner typed is kept (it was sent as the name); stock is what
  // the photo counted, since nothing uses a new material yet. The photo's
  // reading replaces the look fields, which can then be corrected.
  const takePhoto = (analysis: PhotoAnalysis, file: File) => {
    setPhoto({ analysis, photo: file });
    setLook(visualDraftOf(analysis.visual));
    touched.current.clear();
    if (!name.trim() || nameFromPhoto.current) {
      setName(analysis.name);
      nameFromPhoto.current = true;
    }
    setStockDraft({
      category: analysis.category,
      ...(analysis.count !== null ? { quantity: String(analysis.count) } : {}),
    });
  };

  const clearPhoto = () => {
    setPhoto(null);
    setLook(emptyLook());
    touched.current.clear();
  };

  const reset = () => {
    setName("");
    nameFromPhoto.current = false;
    setStock(emptyStock());
    clearPhoto();
    setWithVisual(true);
  };

  const save = async (another: boolean) => {
    setBusy(true);
    setError("");
    try {
      const trimmed = name.trim();
      if (!trimmed) throw new Error("Material name is required");
      const { quantity, unit_cost } = parseStockDraft(stock);
      // Checked before anything is written. A lot is never drawn.
      const fromPhoto = !lot && photo ? visualFromDraft(photo.analysis.visual, look) : null;
      const generate = !lot && !photo && withVisual;
      if (generate && touched.current.has("size")) parseDraftSize(look);
      const [row] = await addMaterials([
        {
          name: trimmed,
          category: stock.category,
          quantity: quantity ?? 0,
          unit_cost,
          unit_type: stock.unit_type.trim() || "piece",
          supplier: "",
          is_lot: lot,
          visual: fromPhoto,
        },
      ]);
      if (!row) throw new Error("Could not create the material");
      let warning: string | null = null;
      if (fromPhoto?.shape === "cabochon" && photo) {
        try {
          await replaceMaterialFace(row, photo.photo);
        } catch (e) {
          warning = `its face photo didn't save (${e instanceof Error ? e.message : "unknown error"})`;
        }
      } else if (generate) {
        try {
          const visual = await generateVisualForName(row.id, trimmed);
          if (visual) {
            await updateMaterial(row.id, {
              visual: applyDraftFields(visual, look, touched.current),
            });
          }
        } catch (e) {
          warning = `the visual failed (${e instanceof Error ? e.message : "unknown error"})`;
        }
      }
      await onCreated();
      if (warning) onError(`Added ${trimmed}, but ${warning}.`);
      if (another) {
        setAdded((n) => n + 1);
        reset();
        setBusy(false);
        nameRef.current?.focus();
      } else {
        onClose();
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to add the material");
      setBusy(false);
    }
  };

  const blocked = busy || readingPhoto;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Add a material"
      // Keys stay in the dialog; the backdrop doesn't close it, so a stray
      // click can't discard what was typed.
      onKeyDown={(e) => {
        e.stopPropagation();
        if (busy) return;
        if (e.key === "Escape") onClose();
        else if (
          e.key === "Enter" &&
          !readingPhoto &&
          !(e.target instanceof HTMLSelectElement) &&
          !(e.target instanceof HTMLButtonElement)
        ) {
          save(false);
        }
      }}
    >
      <div className="bg-white rounded-xl shadow-xl w-full max-w-lg max-h-[85vh] overflow-y-auto p-5">
        <div className="flex items-start justify-between gap-3 mb-4">
          <div className="flex items-center gap-3 min-w-0">
            {preview && (
              <span className="w-12 flex justify-center shrink-0">
                <BeadSwatch
                  visual={preview}
                  size={44}
                  seed="new-material"
                  face={preview.shape === "cabochon" && photoUrl ? { href: photoUrl, rotation: 0 } : null}
                />
              </span>
            )}
            <div className="min-w-0">
              <h2 className="text-base font-semibold text-gray-900 leading-snug">Add a material</h2>
              <p className="text-xs text-gray-500">
                {preview
                  ? formatSizeMm(preview)
                  : added > 0
                    ? `${added} added so far`
                    : "Type it in, or start from a photo."}
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            disabled={busy}
            className="p-1 text-gray-400 hover:text-gray-600 rounded shrink-0"
            title="Close"
            aria-label="Close"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="space-y-3">
          <label className="block text-xs text-gray-600">
            Name
            <input
              ref={nameRef}
              type="text"
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                nameFromPhoto.current = false;
              }}
              placeholder="Picture Jasper Beads 8mm Round"
              disabled={busy}
              className={`${fieldClass} mt-1`}
            />
          </label>

          {!lot && (
            <div className="flex flex-wrap items-center gap-2">
              <PhotoFillButton
                name={nameFromPhoto.current ? undefined : name}
                disabled={busy}
                onBusy={setReadingPhoto}
                onResult={takePhoto}
                onError={setError}
              />
              {!photo && (
                <span className="text-xs text-gray-500 flex-1 min-w-48">
                  Fills in the name, type, count, size and look. Lay the pieces out beside a ruler
                  for the best size and count.
                </span>
              )}
              {photo && (
                <div className="w-full">
                  <PhotoFillSummary
                    analysis={photo.analysis}
                    photo={photo.photo}
                    onClear={clearPhoto}
                    disabled={busy}
                  />
                </div>
              )}
            </div>
          )}

          <StockFields draft={stock} onChange={setStockDraft} busy={busy} />

          {!lot && !photo && (
            <label
              className="inline-flex items-center gap-1.5 text-xs text-gray-600 cursor-pointer"
              title="Draws the swatch from the name so it can go on the board right away"
            >
              <input
                type="checkbox"
                checked={withVisual}
                disabled={busy}
                onChange={(e) => setWithVisual(e.target.checked)}
                className="rounded border-gray-300 text-purple-600 focus:ring-purple-500"
              />
              Generate visual from name
            </label>
          )}
          {showLook && (
            <>
              {!photo && (
                <p className="text-xs text-gray-500 -mb-1">
                  Shape, size and color come from the name. Set any of them here to override it.
                </p>
              )}
              <VisualFields draft={look} onChange={setLookDraft} busy={busy} category={stock.category} />
              <ColorFields draft={look} onChange={setLookDraft} busy={busy} />
            </>
          )}

          <LotToggle draft={stock} onChange={setStockDraft} busy={busy} />

          {error && (
            <p role="alert" className="text-sm text-red-600">
              {error}
            </p>
          )}

          <div className="flex justify-end gap-2 pt-1">
            <button
              onClick={onClose}
              disabled={busy}
              className="px-4 py-2 text-sm border border-gray-300 rounded-lg hover:bg-gray-50 disabled:opacity-40"
            >
              {added > 0 ? "Done" : "Cancel"}
            </button>
            <button
              onClick={() => save(true)}
              disabled={blocked}
              className="px-4 py-2 text-sm border border-purple-300 text-purple-700 rounded-lg hover:bg-purple-50 disabled:opacity-40"
              title="Save this one and keep the form open for the next"
            >
              Save &amp; add another
            </button>
            <button
              onClick={() => save(false)}
              disabled={blocked}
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
