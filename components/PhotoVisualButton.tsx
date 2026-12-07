"use client";

import { useRef, useState } from "react";
import { Camera, RefreshCw } from "lucide-react";
import { PhotoReviewDialog, type PhotoPatch } from "@/components/PhotoReview";
import { replaceMaterialFace, updateMaterial } from "@/lib/materials";
import { analyzeMaterialPhoto } from "@/lib/visuals";
import type { PhotoAnalysis } from "@/lib/photo-analysis";
import type { Material } from "@/lib/types";

interface Props {
  material: Material;
  /** After anything is written: the face photo, or the changes accepted in
   * the review (passed so an open form can take them in). */
  onUpdated: (patch?: PhotoPatch) => Promise<void>;
  /** Errors surface in the parent's existing error area. */
  onError: (message: string) => void;
  /** How many of this material designs have used up, for turning a count
   * of what's on hand into stock; see PhotoReviewDialog. */
  used?: number | null;
  className?: string;
}

/** Camera button: photograph the actual material. Claude reads the photo
 * for the material's look, size and how many are shown, and the review
 * dialog offers each change that differs from the row (GRA-50); nothing but
 * a cabochon's face is written without it. For a cabochon the photo is
 * saved straight away as its face (GRA-15), drawn clipped to the outline on
 * the board, and the review offers only size, outline and stock. Used in
 * the inventory table and the material detail modal. */
export default function PhotoVisualButton({
  material,
  onUpdated,
  onError,
  used,
  className,
}: Props) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [review, setReview] = useState<{
    analysis: PhotoAnalysis;
    photo: File;
    faceSaved: boolean;
  } | null>(null);
  const isCabochon = material.visual?.shape === "cabochon";

  const analyze = async (file: File) => {
    setBusy(true);
    onError("");
    let faceSaved = false;
    try {
      if (isCabochon) {
        await replaceMaterialFace(material, file);
        faceSaved = true;
        await onUpdated();
      }
      const analysis = await analyzeMaterialPhoto(file, { name: material.name });
      setReview({ analysis, photo: file, faceSaved });
    } catch (e) {
      // Errors land in a banner shared across rows, so name the material.
      const reason = e instanceof Error ? e.message : "Failed to analyze the photo";
      onError(
        faceSaved
          ? `"${material.name}": face photo saved, but reading its size and count failed: ${reason}`
          : `"${material.name}": ${reason}`
      );
    } finally {
      setBusy(false);
    }
  };

  const apply = async (patch: PhotoPatch) => {
    if (Object.keys(patch).length === 0) return;
    await updateMaterial(material.id, patch);
    await onUpdated(patch);
  };

  const label = busy
    ? isCabochon
      ? "Saving face photo and reading its size…"
      : "Reading photo… (can take up to a minute)"
    : isCabochon
      ? "Photograph the stone: saves its face, and offers its size and count"
      : "Photograph the material: offers its look, size and count to apply";

  return (
    <>
      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) analyze(file);
          e.target.value = "";
        }}
      />
      <button
        onClick={() => inputRef.current?.click()}
        disabled={busy}
        className={className ?? "p-1 text-gray-300 hover:text-purple-600 shrink-0"}
        title={label}
        aria-label={label}
        aria-busy={busy}
      >
        {busy ? (
          <RefreshCw className="w-3.5 h-3.5 animate-spin text-purple-600" />
        ) : (
          <Camera className="w-3.5 h-3.5" />
        )}
      </button>
      {review && (
        <PhotoReviewDialog
          material={material}
          analysis={review.analysis}
          photo={review.photo}
          faceSaved={review.faceSaved}
          used={used}
          onApply={apply}
          onClose={() => setReview(null)}
        />
      )}
    </>
  );
}
