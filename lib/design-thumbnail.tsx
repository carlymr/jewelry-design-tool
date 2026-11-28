import { renderToStaticMarkup } from "react-dom/server";
import { Bead } from "@/components/BeadSwatch";
import type { BeadVisual } from "@/lib/bead-visual";
import { beadLengthMm, isPendant, pendantGeometry } from "@/lib/strand-spacing";
import { DESIGN_PHOTOS_BUCKET, deleteDesignPhotos } from "@/lib/design-photos";
import { updateDesign } from "@/lib/designs";
import { uploadOwnedPhoto } from "@/lib/photo-upload";

// The design's thumbnail (GRA-56): a few beads of the strand, centred on the
// first cabochon (or the middle when there is none), drawn in a straight row
// with the board's own bead renderer. It's a picture for the design list, so
// it's small. Stones show their generated look: face photos and bezel settings
// are not drawn, so a set stone looks like a bare cabochon here.

/** Elements in the crop. Odd, so the anchor sits in the middle. */
export const THUMB_ELEMENTS = 7;
/** Output pixels per millimetre of the crop. */
const PX_PER_MM = 10;
const PAD_MM = 4;

/** The slice of the strand to draw: THUMB_ELEMENTS long, centred on the first
 * cabochon, or on the middle element when the strand has none. */
export function thumbnailWindow(visuals: (BeadVisual | null)[]): (BeadVisual | null)[] {
  if (visuals.length === 0) return [];
  let anchor = visuals.findIndex((v) => v?.shape === "cabochon");
  if (anchor < 0) anchor = Math.floor(visuals.length / 2);
  const half = Math.floor(THUMB_ELEMENTS / 2);
  const start = Math.max(0, Math.min(anchor - half, visuals.length - THUMB_ELEMENTS));
  return visuals.slice(start, start + THUMB_ELEMENTS);
}

/** The crop as an SVG: a string through the middle, with each bead placed at
 * its advance along it. Pendants hang below, as on the board. */
function ThumbnailStrand({ visuals }: { visuals: (BeadVisual | null)[] }) {
  let x = 0;
  const items = visuals.map((v, i) => {
    const length = beadLengthMm({ visual: v });
    const item = { v, i, cx: x + length / 2 };
    x += length;
    return item;
  });
  const total = x;
  const halfWidth = Math.max(0, ...visuals.map((v) => (v && !isPendant(v) ? v.width_mm / 2 : 0)));
  const drop = Math.max(0, ...visuals.map((v) => (v && isPendant(v) ? pendantGeometry(v).drop : 0)));
  // A pendant's stone is centred on its slot and can be wider than the slot, so
  // the picture also covers the widest stone's horizontal reach.
  const reachX = (item: { v: BeadVisual | null; cx: number }) =>
    item.v && isPendant(item.v) ? Math.max(item.v.length_mm, item.v.width_mm) / 2 : 0;
  const left = Math.min(0, ...items.map((it) => it.cx - reachX(it)));
  const right = Math.max(total, ...items.map((it) => it.cx + reachX(it)));
  const top = -(halfWidth + PAD_MM);
  const height = drop + PAD_MM - top;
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
      {items.map(({ v, i, cx }) => {
        if (!v) return null; // an unset element keeps its place, drawn as nothing
        const seed = `thumb-${i}`;
        // A pendant hangs from its bail, with its stone turned by its stored
        // turn; an inline element is centred on the string.
        const g = isPendant(v) ? pendantGeometry(v) : null;
        const stoneY = g ? g.stoneTop + g.stoneL / 2 : 0;
        const turn = g ? g.turn : 0;
        return (
          <g key={seed} transform={`translate(${cx} 0)`}>
            {g?.bail && (
              <circle cx={0} cy={g.bailR * 0.6} r={g.bailR} fill="none" stroke="#9ca3af" strokeWidth={0.4} />
            )}
            <g transform={`translate(0 ${stoneY}) rotate(${turn}) translate(${-v.length_mm / 2} ${-v.width_mm / 2})`}>
              <Bead visual={v} pxPerMm={1} seed={seed} />
            </g>
          </g>
        );
      })}
    </svg>
  );
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("Couldn't draw the thumbnail."));
    img.src = url;
  });
}

/** Draws the thumbnail for a strand's visuals as a PNG, or null when there is
 * nothing to draw. */
export async function renderDesignThumbnail(visuals: (BeadVisual | null)[]): Promise<Blob | null> {
  const crop = thumbnailWindow(visuals);
  if (!crop.some(Boolean)) return null;
  const markup = renderToStaticMarkup(<ThumbnailStrand visuals={crop} />);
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
  visuals: (BeadVisual | null)[]
): Promise<string | null> {
  const blob = await renderDesignThumbnail(visuals);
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
  const path = await uploadOwnedPhoto(DESIGN_PHOTOS_BUCKET, designId, file);
  try {
    await updateDesign(designId, { thumbnail_path: path });
  } catch (e) {
    await deleteDesignPhotos([path]).catch(() => {});
    throw e;
  }
  if (previousPath) await deleteDesignPhotos([previousPath]).catch(() => {});
  return path;
}
