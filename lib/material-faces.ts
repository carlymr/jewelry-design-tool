import {
  ownedPhotoUrls,
  removeOwnedPhotos,
  uploadOwnedPhoto,
  type PhotoSize,
} from "./photo-upload";
import { useOwnedPhotoUrls } from "./photo-urls";
import type { Material } from "./types";

// Face photos for cabochons (GRA-15), kept in the owner-scoped material-faces
// bucket at {user_id}/{material_id}/{uuid}.{ext} (migration 0016). The board
// draws them clipped to the stone's outline, so they're the real pattern of
// the stone rather than the generated approximation.

export const MATERIAL_FACES_BUCKET = "material-faces";

/** A face photo ready to draw: its display URL and how far to turn it, in
 * degrees, within the stone's own drawing. */
export interface FaceImage {
  href: string;
  rotation: number;
}

/** Upload a face photo for a material; returns its storage path. The caller
 * writes the path to materials.face_path. */
export const uploadMaterialFace = (materialId: string, file: File) =>
  uploadOwnedPhoto(MATERIAL_FACES_BUCKET, materialId, file);

/** Short-lived display URLs, keyed by path. Missing objects are left out. */
export const materialFaceUrls = (paths: string[], size: PhotoSize = "full") =>
  ownedPhotoUrls(MATERIAL_FACES_BUCKET, paths, size);

export const deleteMaterialFaces = (paths: string[]) =>
  removeOwnedPhotos(MATERIAL_FACES_BUCKET, paths);

/** The face photo to draw for a material, when it has one and it has loaded.
 * Null means draw the visual's generated face instead. `turn` is the turn the
 * photo's drawing sits in (0 unless it is drawn inside a turned pendant). */
export function faceUrlOf(
  material: Pick<Material, "face_path"> | null | undefined,
  urls: Record<string, string>,
  turn = 0
): FaceImage | null {
  if (!material?.face_path) return null;
  const href = urls[material.face_path];
  return href ? { href, rotation: turn } : null;
}

const NO_URLS: Record<string, string> = {};

/** Signed URLs for the face photos among `paths`, kept fresh while the page
 * is open (see useOwnedPhotoUrls). Thumbnails unless `size` is "full": every
 * swatch and the board draw from the thumbnail, and only a view of the photo
 * itself needs the original. Failures leave the faces out rather than
 * blocking the page. */
export function useFaceUrls(
  paths: (string | null | undefined)[],
  size: PhotoSize = "thumb"
): Record<string, string> {
  return useOwnedPhotoUrls(MATERIAL_FACES_BUCKET, paths, size) ?? NO_URLS;
}
