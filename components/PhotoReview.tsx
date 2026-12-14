"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Camera, RefreshCw, X } from "lucide-react";
import BeadSwatch from "@/components/BeadSwatch";
import { CAB_OUTLINE_LABELS, hasOutline, wayUp, type BeadVisual } from "@/lib/bead-visual";
import {
  mergePhotoVisual,
  SIZE_BASIS_LABELS,
  sizeDiffers,
  sizeText,
  type PhotoAnalysis,
} from "@/lib/photo-analysis";
import { analyzeMaterialPhoto } from "@/lib/visuals";
import { tracksStock } from "@/lib/stock-use";
import type { Material, NewMaterial } from "@/lib/types";

// Photos that improve a material's data (GRA-9, GRA-50). Two surfaces:
// the review dialog, where a photo of an existing material proposes changes
// that are applied only when ticked; and the button + summary that fill a
// new material's form (inventory's Add form, specifying from a lot).

/** The fields a photo can change on an existing row. */
export type PhotoPatch = Pick<Partial<NewMaterial>, "name" | "quantity" | "visual">;

/** An unset outline draws as an oval, except on a connector: a plain bar. */
const outlineKey = (v: BeadVisual | null | undefined) =>
  v?.outline ?? (v?.shape === "connector" ? "bar" : "oval");
const outlineLabel = (v: BeadVisual | null | undefined) =>
  v?.outline ? CAB_OUTLINE_LABELS[v.outline] : v?.shape === "connector" ? "Plain bar" : CAB_OUTLINE_LABELS.oval;
/** Which way up a straight-sided outline sits, in a few words. */
const wayNote = (v: BeadVisual | null | undefined) => {
  const way = wayUp(v);
  if (!way) return "";
  if (v?.outline === "star") return way === "point" ? ", point up" : ", point down";
  return way === "point" ? (v?.outline === "rectangle" ? ", corner up" : ", point up") : ", flat side up";
};

/** An object URL for a picked file, revoked when it changes or unmounts. */
export function useObjectUrl(file: File | null): string | null {
  const url = useMemo(() => (file ? URL.createObjectURL(file) : null), [file]);
  useEffect(
    () => () => {
      if (url) URL.revokeObjectURL(url);
    },
    [url]
  );
  return url;
}

interface ReviewProps {
  material: Material;
  analysis: PhotoAnalysis;
  photo: File;
  /** How many of this material designs have used up (GRA-70): the photo
   * shows what's on hand, and stock is what was bought, so the two add up.
   * Undefined where the designs aren't loaded. */
  used?: number | null;
  /** A cabochon's photo is already saved as its face; this only offers the
   * rest (size, outline, stock). */
  faceSaved: boolean;
  /** Writes the accepted changes; the dialog closes when it resolves. */
  onApply: (patch: PhotoPatch) => Promise<void>;
  onClose: () => void;
}

/** What a photo of an existing material says differs from the row, each
 * change ticked only when the evidence is strong: the look always (that's
 * what the camera was for), a size only when measured against a ruler, a
 * count only when every piece was plainly countable, and a rename never. */
export function PhotoReviewDialog({
  material,
  analysis,
  photo,
  used,
  faceSaved,
  onApply,
  onClose,
}: ReviewProps) {
  const prior = material.visual;
  const next = analysis.visual;
  const photoUrl = useObjectUrl(photo);

  // A cabochon's photo became its face; its generated colors aren't offered.
  const offerLook = !faceSaved;
  const offerSize = !!prior && sizeDiffers(prior, next);
  const offerOutline =
    hasOutline(next) &&
    hasOutline(prior) &&
    (outlineKey(next) !== outlineKey(prior) || (!!next.way_up && wayUp(next) !== wayUp(prior)));
  // Which way up is only named when the photo showed it.
  const outlineChange = next.way_up
    ? `${outlineLabel(prior)}${wayNote(prior)} → ${outlineLabel(next)}${wayNote(next)}`
    : `${outlineLabel(prior)} → ${outlineLabel(next)}`;
  const offerName = analysis.name.trim() !== "" && analysis.name.trim() !== material.name;
  const stockTracked = tracksStock(material) && analysis.count !== null;
  const usedKnown = typeof used === "number";

  const [look, setLook] = useState(offerLook);
  const [size, setSize] = useState(offerSize && analysis.size_basis === "ruler");
  const [outline, setOutline] = useState(offerOutline);
  const [rename, setRename] = useState(false);
  const [onHand, setOnHand] = useState(String(analysis.count ?? ""));
  const [stock, setStock] = useState(analysis.count_exact);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const dialogRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    dialogRef.current?.focus();
  }, []);

  const onHandN = parseInt(onHand, 10);
  const newStock = Number.isNaN(onHandN) ? null : onHandN + (used ?? 0);
  const offerStock = stockTracked && (newStock === null || newStock !== Number(material.quantity));

  const merged = mergePhotoVisual(prior, next, {
    look: offerLook && look,
    size: offerSize && size,
    outline: offerOutline && outline,
  });
  const nothingOffered = !offerLook && !offerSize && !offerOutline && !offerName && !offerStock;
  const nothingTicked =
    !(offerLook && look) &&
    !(offerSize && size) &&
    !(offerOutline && outline) &&
    !(offerName && rename) &&
    !(offerStock && stock);

  const apply = async () => {
    setError("");
    const patch: PhotoPatch = {};
    if (merged) patch.visual = merged;
    if (offerName && rename) patch.name = analysis.name.trim();
    if (offerStock && stock) {
      if (newStock === null || onHandN < 0) {
        setError("Enter how many are on hand, or untick stock.");
        return;
      }
      patch.quantity = newStock;
    }
    setBusy(true);
    try {
      await onApply(patch);
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to save");
      setBusy(false);
    }
  };

  const row = (
    checked: boolean,
    onChange: (v: boolean) => void,
    label: string,
    body: React.ReactNode
  ) => (
    <label className="flex items-start gap-2 py-2 border-t border-gray-100 cursor-pointer">
      <input
        type="checkbox"
        checked={checked}
        disabled={busy}
        onChange={(e) => onChange(e.target.checked)}
        className="mt-0.5 rounded border-gray-300 text-purple-600 focus:ring-purple-500"
      />
      <span className="min-w-0 flex-1 text-sm text-gray-800">
        <span className="font-medium">{label}</span>
        <span className="block text-xs text-gray-600">{body}</span>
      </span>
    </label>
  );

  return (
    <div
      ref={dialogRef}
      tabIndex={-1}
      className="fixed inset-0 z-[60] flex items-center justify-center bg-black/30 p-4"
      role="dialog"
      aria-modal="true"
      aria-label={`Changes from the photo of ${material.name}`}
      onKeyDown={(e) => {
        // Keys must not reach the board or the detail modal underneath.
        e.stopPropagation();
        if (!busy && e.key === "Escape") onClose();
      }}
    >
      <div className="bg-white rounded-xl shadow-xl w-full max-w-md max-h-[85vh] overflow-y-auto p-5">
        <div className="flex items-start justify-between gap-3 mb-3">
          <div className="min-w-0">
            <h2 className="text-base font-semibold text-gray-900 leading-snug">
              What the photo shows
            </h2>
            <p className="text-xs text-gray-500 truncate">{material.name}</p>
          </div>
          <button
            onClick={onClose}
            disabled={busy}
            className="p-1 text-gray-400 hover:text-gray-600 rounded shrink-0"
            title="Close without changing anything"
            aria-label="Close"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {photoUrl && (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={photoUrl}
            alt=""
            className="w-full max-h-40 object-contain rounded-md bg-gray-50 mb-2"
          />
        )}
        {faceSaved && (
          <p className="text-xs text-gray-600 mb-2">The photo is saved as the stone's face.</p>
        )}

        {nothingOffered ? (
          <p className="text-sm text-gray-700 py-2">
            The photo agrees with what's recorded{offerLook ? "" : " for its size and stock"}.
            {analysis.count === null &&
              tracksStock(material) &&
              " It doesn't show the stock to count (a close-up of a piece or two), so stock is unchanged."}
          </p>
        ) : (
          <div>
            {offerLook &&
              row(
                look,
                setLook,
                "Look",
                <span className="flex items-center gap-2 mt-1">
                  <BeadSwatch visual={prior} size={32} seed={material.id} />
                  <span aria-hidden>→</span>
                  <BeadSwatch visual={next} size={32} seed={material.id} />
                  <span>Colors, finish and shape from the photo</span>
                </span>
              )}
            {offerSize &&
              prior &&
              row(
                size,
                setSize,
                "Size",
                <>
                  {sizeText(prior)} → {sizeText(next)}
                  <span className="block text-gray-500">{SIZE_BASIS_LABELS[analysis.size_basis]}</span>
                </>
              )}
            {offerOutline &&
              row(outline, setOutline, "Outline", outlineChange)}
            {offerStock &&
              row(
                stock,
                setStock,
                "Stock",
                <>
                  <span className="flex flex-wrap items-center gap-1 mt-1">
                    <input
                      type="number"
                      min="0"
                      step="1"
                      value={onHand}
                      disabled={busy}
                      onChange={(e) => {
                        setOnHand(e.target.value);
                        setStock(true);
                      }}
                      className="w-16 px-1.5 py-0.5 text-sm border border-gray-300 rounded"
                      aria-label="Pieces on hand"
                    />
                    on hand
                    {usedKnown && used! > 0 && <> + {used} used in designs</>}
                    {" "}→ stock {Number(material.quantity)} → {newStock ?? "?"}
                  </span>
                  <span className="block text-gray-500">
                    {analysis.count_exact
                      ? "Counted from the photo."
                      : "Estimated from the photo: some pieces may be hidden. Check the count."}
                    {!usedKnown &&
                      " What designs have used isn't known here, so this sets stock to what's on hand."}
                  </span>
                </>
              )}
            {offerName &&
              row(rename, setRename, "Rename", <>to “{analysis.name.trim()}”</>)}
          </div>
        )}

        {error && (
          <p role="alert" className="text-sm text-red-600 mt-2">
            {error}
          </p>
        )}

        <div className="flex justify-end gap-2 pt-3">
          <button
            onClick={onClose}
            disabled={busy}
            className="px-4 py-2 text-sm border border-gray-300 rounded-lg hover:bg-gray-50 disabled:opacity-40"
          >
            {nothingOffered ? "Close" : "Don't change"}
          </button>
          {!nothingOffered && (
            <button
              onClick={apply}
              disabled={busy || nothingTicked}
              className="px-4 py-2 text-sm bg-purple-600 text-white rounded-lg hover:bg-purple-700 disabled:bg-gray-400"
            >
              {busy ? "Saving…" : "Apply ticked"}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

interface FillButtonProps {
  /** The name typed so far, if the owner trusts it; otherwise the photo names it. */
  name?: string;
  /** Context, such as the lot the material is coming out of. */
  hint?: string;
  disabled?: boolean;
  onResult: (analysis: PhotoAnalysis, photo: File) => void;
  onError: (message: string) => void;
  onBusy?: (busy: boolean) => void;
  className?: string;
}

/** "From photo" for a material that doesn't exist yet: reads a photo and
 * hands back the reading for the form to fill in. Nothing is saved. */
export function PhotoFillButton({
  name,
  hint,
  disabled,
  onResult,
  onError,
  onBusy,
  className,
}: FillButtonProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);

  const read = async (file: File) => {
    setBusy(true);
    onBusy?.(true);
    onError("");
    try {
      onResult(await analyzeMaterialPhoto(file, { name, hint }), file);
    } catch (e) {
      onError(e instanceof Error ? e.message : "Failed to read the photo");
    } finally {
      setBusy(false);
      onBusy?.(false);
    }
  };

  return (
    <>
      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) read(file);
          e.target.value = "";
        }}
      />
      <button
        type="button"
        onClick={() => inputRef.current?.click()}
        disabled={disabled || busy}
        aria-busy={busy}
        className={
          className ??
          "inline-flex items-center gap-1.5 px-3 py-1.5 text-sm border border-purple-300 text-purple-700 rounded-lg hover:bg-purple-50 disabled:opacity-40"
        }
        title="Take or choose a photo: the name, type, size, count and look are filled in for you to check. A ruler in the photo gives the most accurate size."
      >
        {busy ? (
          <RefreshCw className="w-4 h-4 animate-spin" />
        ) : (
          <Camera className="w-4 h-4" />
        )}
        {busy ? "Reading photo…" : "From photo"}
      </button>
    </>
  );
}

/** What a photo filled in on a new material's form, and a way to drop it. */
export function PhotoFillSummary({
  analysis,
  photo,
  onClear,
  disabled,
}: {
  analysis: PhotoAnalysis;
  photo: File;
  onClear: () => void;
  disabled?: boolean;
}) {
  const url = useObjectUrl(photo);
  const cabochon = analysis.visual.shape === "cabochon";
  return (
    <div className="flex items-center gap-3 text-xs text-gray-600 bg-purple-50/60 border border-purple-100 rounded-md px-3 py-2">
      <span className="w-10 flex justify-center shrink-0">
        <BeadSwatch
          visual={analysis.visual}
          size={36}
          seed="photo"
          face={cabochon && url ? { href: url, rotation: 0 } : null}
        />
      </span>
      <span className="min-w-0 flex-1">
        From the photo: {sizeText(analysis.visual)} ({SIZE_BASIS_LABELS[analysis.size_basis]})
        {analysis.count !== null &&
          ` · ${analysis.count} ${analysis.count_exact ? "counted" : "estimated — check it"}`}
        .{" "}
        {cabochon
          ? "The photo is kept as the stone's face."
          : "The swatch is drawn from the photo."}{" "}
        Check the name and numbers before saving.
      </span>
      <button
        type="button"
        onClick={onClear}
        disabled={disabled}
        className="p-1 text-gray-400 hover:text-gray-600 rounded shrink-0"
        title="Don't use the photo"
        aria-label="Don't use the photo"
      >
        <X className="w-4 h-4" />
      </button>
    </div>
  );
}
