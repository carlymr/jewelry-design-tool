import { apiHeaders } from "./auth";
import type { BeadVisual } from "./bead-visual";
import type { PhotoAnalysis } from "./photo-analysis";
import { uploadPhoto } from "./photo-upload";

/** Derive a visual spec from a material's name via the generate-visuals route. */
export async function generateVisualForName(
  id: string,
  name: string
): Promise<BeadVisual | null> {
  const res = await fetch("/api/generate-visuals", {
    method: "POST",
    headers: await apiHeaders(),
    body: JSON.stringify({ materials: [{ id, name }] }),
  });
  const result = await res.json();
  if (!res.ok) throw new Error(result.error || `Request failed (${res.status})`);
  return (result.visuals?.[0]?.visual as BeadVisual | undefined) ?? null;
}

/** Upload a photo to the transient bucket and have it read. `name` is the
 * material's name when it has one; `hint` is context for a new material. */
export async function analyzeMaterialPhoto(
  file: File,
  opts: { name?: string; hint?: string } = {}
): Promise<PhotoAnalysis> {
  const { path, mediaType } = await uploadPhoto(file);
  const res = await fetch("/api/analyze-photo", {
    method: "POST",
    headers: await apiHeaders(),
    body: JSON.stringify({
      path,
      mediaType,
      material_name: opts.name?.trim() || undefined,
      hint: opts.hint?.trim() || undefined,
    }),
  });
  const result = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(result.error || `Request failed (${res.status})`);
  return result as PhotoAnalysis;
}
