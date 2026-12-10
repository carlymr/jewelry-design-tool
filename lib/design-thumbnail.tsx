import { renderToStaticMarkup } from "react-dom/server";
import { Bead, settingBoxPx } from "@/components/BeadSwatch";
import { inlineTurn, pendantAttachment, stoneTurn, type BeadVisual } from "@/lib/bead-visual";
import {
  bailHang,
  beadLengthMm,
  beadWidthMm,
  CABOCHON_ADVANCE_MM,
  CABOCHON_BAIL_MM,
  hasBail,
  isPendant,
} from "@/lib/strand-spacing";
import { DESIGN_PHOTOS_BUCKET, deleteDesignPhotos } from "@/lib/design-photos";
import { materialFaceUrls, type FaceImage } from "@/lib/material-faces";
import { updateDesign } from "@/lib/designs";
import { uploadOwnedPhoto } from "@/lib/photo-upload";

// The design's thumbnail (GRA-56): a few beads of the strand, centred on the
// first cabochon (or the middle when there is none), drawn in a straight row
// with the board's own bead renderer. It's a picture for the design list, so
// it's small. Cabochons show their face photo when they have one (inlined, so
// the picture stays readable). A stone's bezel setting or bail is drawn as on
// the board: a bezel connector links inline, any other mount hangs.

/** One element of a strand as the thumbnail sees it. */
export interface ThumbElement {
  visual: BeadVisual | null;
  /** The cabochon's face photo in storage (materials.face_path), if any. */
  facePath: string | null;
  /** The bezel setting the stone sits in, already resolved (`resolveSetting`). */
  setting?: BeadVisual | null;
  /** The bail the piece hangs from, already resolved (`resolveBail`). */
  bail?: BeadVisual | null;
}

/** Elements in the crop. Odd, so the anchor sits in the middle. */
export const THUMB_ELEMENTS = 7;
/** Output pixels per millimetre of the crop. */
const PX_PER_MM = 10;
const PAD_MM = 4;
/** Longest side of a face photo once shrunk for the thumbnail. */
const FACE_PX = 240;

/** The slice of the strand to draw: THUMB_ELEMENTS long, centred on the first
 * focal piece (a cabochon or a ready-made pendant), or on the middle element
 * when the strand has none. */
export function thumbnailWindow<T extends { visual: BeadVisual | null }>(elements: T[]): T[] {
  if (elements.length === 0) return [];
  let anchor = elements.findIndex((e) => e.visual?.shape === "cabochon" || e.visual?.shape === "pendant");
  if (anchor < 0) anchor = Math.floor(elements.length / 2);
  const half = Math.floor(THUMB_ELEMENTS / 2);
  const start = Math.max(0, Math.min(anchor - half, elements.length - THUMB_ELEMENTS));
  return elements.slice(start, start + THUMB_ELEMENTS);
}

/** Where one element sits and how it is drawn, in millimetres, following the
 * board's strand: `advance` along the string, and either a hanging piece
 * (stone below the string, from its bezel's loop, a bail, or a ring) or an
 * inline one (centred on the string). */
function layoutOf(e: ThumbElement) {
  const v = e.visual;
  if (!v) return { advance: beadLengthMm({ visual: null }), above: 0, below: 0, reach: 0, draw: null };
  const setting = e.setting ?? null;
  // A stone in a bezel connector strings inline, at the connector's size and
  // turned as the connector is.
  const link = setting && pendantAttachment(setting) === "inline" ? setting : null;
  const bail = setting ? null : e.bail ?? null;
  if (!link && (setting || bail || isPendant(v))) {
    const box = setting ? settingBoxPx(setting, 1, v) : { L: v.length_mm, W: v.width_mm };
    const turn = stoneTurn(v, true);
    const vertical = turn % 180 !== 0;
    const stoneL = vertical ? box.L : box.W;
    const stoneW = vertical ? box.W : box.L;
    const ringR = !setting && !bail && hasBail(v) ? CABOCHON_BAIL_MM / 2 : 0;
    const hang = bail ? bailHang(bail, 1) : null;
    const stoneTop = hang ? hang.stoneTop : ringR * 1.6;
    const advance = setting
      ? CABOCHON_ADVANCE_MM
      : bail
        ? bail.length_mm >= 1 ? bail.length_mm : CABOCHON_ADVANCE_MM
        : beadLengthMm({ visual: v });
    return {
      advance,
      above: hang ? hang.above : ringR * 0.4,
      below: stoneTop + stoneL,
      reach: Math.max(stoneW, hang?.L ?? 0) / 2,
      draw: { kind: "hang" as const, v, setting, bail, hang, box, turn, ringR, stoneY: stoneTop + stoneL / 2 },
    };
  }
  const ref = link ?? v;
  const half = beadWidthMm({ visual: ref }) / 2;
  return {
    advance: beadLengthMm({ visual: ref }),
    above: half,
    below: half,
    reach: 0,
    draw: { kind: "inline" as const, v, link, ref, turn: inlineTurn(ref) },
  };
}

/** The crop as an SVG: a string through the middle, with each bead placed at
 * its advance along it. Pendants hang below, as on the board. `faces` runs
 * alongside `elements`: a data URL, or null for the generated look. */
function ThumbnailStrand({
  elements,
  faces,
}: {
  elements: ThumbElement[];
  faces: (string | null)[];
}) {
  let x = 0;
  const items = elements.map((e, i) => {
    const layout = layoutOf(e);
    const item = { ...layout, i, cx: x + layout.advance / 2, face: faces[i] };
    x += layout.advance;
    return item;
  });
  const total = x;
  // A pendant's stone is centred on its slot and can be wider than the slot, so
  // the picture also covers the widest stone's horizontal reach.
  const left = Math.min(0, ...items.map((it) => it.cx - it.reach));
  const right = Math.max(total, ...items.map((it) => it.cx + it.reach));
  const top = -(Math.max(0, ...items.map((it) => it.above)) + PAD_MM);
  // The bottom edge clears whichever goes lower: the inline beads' lower
  // halves or a hanging pendant.
  const bottom = Math.max(0, ...items.map((it) => it.below)) + PAD_MM;
  const height = bottom - top;
  const width = right - left + PAD_MM * 2;

  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox={`${left - PAD_MM} ${top} ${width} ${height}`}
      width={width * PX_PER_MM}
      height={height * PX_PER_MM}
    >
      <rect x={left - PAD_MM} y={top} width={width} height={height} fill="#ffffff" />
      <line x1={0} y1={0} x2={total} y2={0} stroke="#a8a29e" strokeWidth={0.6} />
      {items.map(({ draw: d, i, cx, face }) => {
        if (!d) return null; // an unset element keeps its place, drawn as nothing
        const seed = `thumb-${i}`;
        // The piece is turned by `turn` as a whole, so its photo is turned back
        // by the same amount to read as taken (as the board does).
        const faceImage: FaceImage | null = face ? { href: face, rotation: (360 - d.turn) % 360 } : null;
        if (d.kind === "inline") {
          return (
            <g
              key={seed}
              transform={`translate(${cx} 0) rotate(${d.turn}) translate(${-d.ref.length_mm / 2} ${-d.ref.width_mm / 2})`}
            >
              <Bead visual={d.v} setting={d.link} pxPerMm={1} seed={seed} face={faceImage} />
            </g>
          );
        }
        return (
          <g key={seed} transform={`translate(${cx} 0)`}>
            {d.ringR > 0 && (
              <circle cx={0} cy={d.ringR * 0.6} r={d.ringR} fill="none" stroke="#9ca3af" strokeWidth={0.4} />
            )}
            {d.hang && d.bail && (
              <g transform={`translate(${-d.hang.L / 2} ${-d.hang.above})`}>
                <Bead visual={d.bail} pxPerMm={1} seed={`${seed}-bail`} />
              </g>
            )}
            <g transform={`translate(0 ${d.stoneY}) rotate(${d.turn}) translate(${-d.box.L / 2} ${-d.box.W / 2})`}>
              <Bead visual={d.v} setting={d.setting} pxPerMm={1} seed={seed} face={faceImage} />
            </g>
          </g>
        );
      })}
    </svg>
  );
}

/** A face photo as an inline JPEG, shrunk to thumbnail size. Inline (a data
 * URL), so drawing it onto the canvas can't taint the canvas. Null when it
 * can't be read; the stone is then drawn generated. */
async function faceDataUrl(path: string): Promise<string | null> {
  let bitmap: ImageBitmap | undefined;
  try {
    const url = (await materialFaceUrls([path], "thumb"))[path];
    if (!url) return null;
    const res = await fetch(url);
    if (!res.ok) return null;
    bitmap = await createImageBitmap(await res.blob());
    const scale = Math.min(1, FACE_PX / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    // A transparent photo would turn black in a JPEG, so it goes on white.
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL("image/jpeg", 0.85);
  } catch {
    return null;
  } finally {
    bitmap?.close();
  }
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("Couldn't draw the thumbnail."));
    img.src = url;
  });
}

/** Draws the thumbnail for a strand as a PNG, or null when there is nothing to
 * draw. Face photos are loaded only for the elements in the crop. */
export async function renderDesignThumbnail(elements: ThumbElement[]): Promise<Blob | null> {
  const crop = thumbnailWindow(elements);
  if (!crop.some((e) => e.visual)) return null;
  // A stone can appear several times in a strand; each face is loaded once.
  const loaded = new Map<string, Promise<string | null>>();
  const faces = await Promise.all(
    crop.map((e) => {
      if (!e.facePath) return null;
      if (!loaded.has(e.facePath)) loaded.set(e.facePath, faceDataUrl(e.facePath));
      return loaded.get(e.facePath)!;
    })
  );
  const markup = renderToStaticMarkup(
    <ThumbnailStrand elements={crop} faces={faces} />
  );
  const svgUrl = URL.createObjectURL(new Blob([markup], { type: "image/svg+xml" }));
  try {
    const img = await loadImage(svgUrl);
    const canvas = document.createElement("canvas");
    canvas.width = img.naturalWidth;
    canvas.height = img.naturalHeight;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Couldn't draw the thumbnail.");
    ctx.drawImage(img, 0, 0);
    // A null blob means the browser couldn't encode the picture; that's a
    // failure to report, not an empty strand.
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
    if (!blob) throw new Error("Couldn't draw the thumbnail.");
    return blob;
  } finally {
    URL.revokeObjectURL(svgUrl);
  }
}

/** Renders the thumbnail, stores it in the design's folder, points the design
 * row at it, and removes the picture it replaces. A failed row update removes
 * the new picture, so the design keeps its old thumbnail. */
export async function saveDesignThumbnail(
  designId: string,
  previousPath: string | null,
  elements: ThumbElement[]
): Promise<string | null> {
  const blob = await renderDesignThumbnail(elements);
  if (!blob) {
    // Nothing left to draw (an emptied strand): the old picture no longer
    // matches the design, so the row stops pointing at it.
    if (previousPath) {
      await updateDesign(designId, { thumbnail_path: null });
      await deleteDesignPhotos([previousPath]).catch(() => {});
    }
    return null;
  }
  const file = new File([blob], "thumbnail.png", { type: "image/png" });
  // Already a small picture, so it gets no thumbnail of its own.
  const path = await uploadOwnedPhoto(DESIGN_PHOTOS_BUCKET, designId, file, { thumbnail: false });
  try {
    await updateDesign(designId, { thumbnail_path: path });
  } catch (e) {
    await deleteDesignPhotos([path]).catch(() => {});
    throw e;
  }
  if (previousPath) await deleteDesignPhotos([previousPath]).catch(() => {});
  return path;
}
