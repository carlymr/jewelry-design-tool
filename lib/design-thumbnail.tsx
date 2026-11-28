import { renderToStaticMarkup } from "react-dom/server";
import { Bead } from "@/components/BeadSwatch";
import { stoneTurn, type BeadVisual } from "@/lib/bead-visual";
import { beadLengthMm, CABOCHON_BAIL_MM, hasBail, isPendant } from "@/lib/strand-spacing";
import { DESIGN_PHOTOS_BUCKET, deleteDesignPhotos } from "@/lib/design-photos";
import { updateDesign } from "@/lib/designs";
import { uploadOwnedPhoto } from "@/lib/photo-upload";

// The design's thumbnail (GRA-56): a few beads of the strand, centred on the
// first cabochon (or the middle when there is none), drawn in a straight row
// with the board's own bead renderer. It's a picture for the design list, so
// it's small and stones show their generated look (face photos aren't drawn).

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

/** How far a pendant hangs below the string, in mm (bail and stone). */
function pendantDrop(v: BeadVisual): number {
  const bail = hasBail(v);
  const stoneTop = bail ? (CABOCHON_BAIL_MM / 2) * 1.6 : 0;
  const stoneL = stoneTurn(v) % 180 !== 0 ? v.length_mm : v.width_mm;
  return stoneTop + stoneL;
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
  const drop = Math.max(0, ...visuals.map((v) => (v && isPendant(v) ? pendantDrop(v) : 0)));
  const top = -(halfWidth + PAD_MM);
  const height = drop + PAD_MM - top;
  const width = total + PAD_MM * 2;

  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox={`${-PAD_MM} ${top} ${width} ${height}`}
      width={width * PX_PER_MM}
      height={height * PX_PER_MM}
    >
      <rect x={-PAD_MM} y={top} width={width} height={height} fill="#ffffff" />
      <line x1={0} y1={0} x2={total} y2={0} stroke="#a8a29e" strokeWidth={0.6} />
      {items.map(({ v, i, cx }) => {
        if (!v) return null; // an unset element keeps its place, drawn as nothing
        const seed = `thumb-${i}`;
        if (isPendant(v)) {
          const turn = stoneTurn(v);
          const bail = hasBail(v);
          const bailR = bail ? CABOCHON_BAIL_MM / 2 : 0;
          const stoneTop = bail ? bailR * 1.6 : 0;
          const stoneL = turn % 180 !== 0 ? v.length_mm : v.width_mm;
          return (
            <g key={seed} transform={`translate(${cx} 0)`}>
              {bail && (
                <circle cx={0} cy={bailR * 0.6} r={bailR} fill="none" stroke="#9ca3af" strokeWidth={0.4} />
              )}
              <g
                transform={`translate(0 ${stoneTop + stoneL / 2}) rotate(${turn}) translate(${-v.length_mm / 2} ${-v.width_mm / 2})`}
              >
                <Bead visual={v} pxPerMm={1} seed={seed} />
              </g>
            </g>
          );
        }
        return (
          <g key={seed} transform={`translate(${cx} 0)`}>
            <g transform={`translate(${-v.length_mm / 2} ${-v.width_mm / 2})`}>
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
    return await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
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
  if (!blob) return null;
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
