import { getSupabase } from "./supabase";
import { DESIGN_PHOTOS_BUCKET } from "./design-photos";
import { ownedPhotoUrls, removeOwnedPhotos, uploadOwnedPhoto } from "./photo-upload";

// The import queue (GRA-54): photos taken on a phone, kept until they're
// reviewed on a laptop. Items are rows in import_queue (migration 0019); the
// photos sit under {user_id}/queue/{id}/ in design-photos. Adding never
// identifies anything, so the phone needs no AI call and no review.

/** The most photos one queue item holds: identify takes four in one call. */
export const MAX_QUEUE_PHOTOS = 4;

export interface ImportQueueItem {
  id: string;
  description: string | null;
  photo_paths: string[];
  created_at: string;
}

export async function listImportQueue(): Promise<ImportQueueItem[]> {
  const { data, error } = await getSupabase()
    .from("import_queue")
    .select("id, description, photo_paths, created_at")
    .order("created_at", { ascending: false });
  if (error) throw new Error(error.message);
  return data ?? [];
}

/** Uploads the photos, then records the item. If the row can't be written the
 * photos are removed, so a failed add leaves nothing behind. */
export async function addToImportQueue(
  description: string | null,
  files: File[]
): Promise<ImportQueueItem> {
  if (files.length === 0 || files.length > MAX_QUEUE_PHOTOS) {
    throw new Error(`Add between 1 and ${MAX_QUEUE_PHOTOS} photos.`);
  }
  const id = crypto.randomUUID();
  const paths: string[] = [];
  try {
    for (const file of files) {
      paths.push(await uploadOwnedPhoto(DESIGN_PHOTOS_BUCKET, `queue/${id}`, file));
    }
    const { data, error } = await getSupabase()
      .from("import_queue")
      .insert({ id, description: description || null, photo_paths: paths })
      .select("id, description, photo_paths, created_at")
      .single();
    if (error) throw new Error(error.message);
    return data;
  } catch (e) {
    await removeOwnedPhotos(DESIGN_PHOTOS_BUCKET, paths).catch(() => {});
    throw e;
  }
}

/** Downloads a queue item's photos as files, in their stored order. */
export async function loadImportQueuePhotos(item: ImportQueueItem): Promise<File[]> {
  const urls = await ownedPhotoUrls(DESIGN_PHOTOS_BUCKET, item.photo_paths);
  return Promise.all(
    item.photo_paths.map(async (path, i) => {
      const url = urls[path];
      if (!url) throw new Error("A queued photo is missing from storage.");
      const res = await fetch(url);
      if (!res.ok) throw new Error(`Couldn't download a queued photo (${res.status}).`);
      const blob = await res.blob();
      return new File([blob], `queued-${i + 1}.${path.split(".").pop() ?? "jpg"}`, {
        type: blob.type || "image/jpeg",
      });
    })
  );
}

/** Removes a queue item: the row first, so it disappears even if a photo
 * can't be deleted, then its photos. */
export async function removeImportQueueItem(item: ImportQueueItem): Promise<void> {
  const { error } = await getSupabase().from("import_queue").delete().eq("id", item.id);
  if (error) throw new Error(error.message);
  await removeOwnedPhotos(DESIGN_PHOTOS_BUCKET, item.photo_paths);
}
