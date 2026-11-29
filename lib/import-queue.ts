import { getSupabase } from "./supabase";
import { DESIGN_PHOTOS_BUCKET, deleteDesignPhotos, designPhotoUrls } from "./design-photos";
import { uploadOwnedPhoto } from "./photo-upload";
import {
  genericsForIdentify,
  IDENTIFY_MAX_PHOTOS,
  inventoryForIdentify,
  lotsForIdentify,
  type IdentifyResult,
} from "./identify";
import { identifyPhotos } from "./piece-import";
import { loadEtsySeed, type EtsyOrigin } from "./etsy-import";
import { MAX_DESIGN_PHOTOS, type Material } from "./types";

// The import queue (GRA-54): photos taken on a phone, kept until they're
// reviewed on a laptop. Items are rows in import_queue (migration 0019); the
// photos sit under {user_id}/queue/{id}/ in design-photos. Adding never
// identifies anything, so the phone needs no AI call and no review.

/** The most photos one queue item holds. More than identify takes, so the
 * extra photos are kept for listing, and identify is sent the first few. */
export const MAX_QUEUE_PHOTOS = MAX_DESIGN_PHOTOS;

export interface ImportQueueItem {
  id: string;
  description: string | null;
  photo_paths: string[];
  created_at: string;
  /** The identify result, once the set has been identified (migration 0020). */
  identification: IdentifyResult | null;
  identified_at: string | null;
  /** Set when the set came from an Etsy listing (migration 0024): what its
   * design keeps from the listing. Null for phone sets. */
  etsy: EtsyOrigin | null;
}

/** What a queued set is called: its Etsy listing's title, or the owner's note. */
export const queueLabel = (item: ImportQueueItem) =>
  item.etsy?.name || item.description || "No description";

const QUEUE_COLUMNS =
  "id, description, photo_paths, created_at, identification, identified_at, etsy";

export async function listImportQueue(): Promise<ImportQueueItem[]> {
  const { data, error } = await getSupabase()
    .from("import_queue")
    .select(QUEUE_COLUMNS)
    .order("created_at", { ascending: false });
  if (error) throw new Error(error.message);
  return data ?? [];
}

/** Uploads the photos, then records the item. If the row can't be written the
 * photos are removed, so a failed add leaves nothing behind. */
export async function addToImportQueue(
  description: string | null,
  files: File[],
  etsy: EtsyOrigin | null = null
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
      .insert({ id, description: description || null, photo_paths: paths, etsy })
      .select(QUEUE_COLUMNS)
      .single();
    if (error) throw new Error(error.message);
    return data;
  } catch (e) {
    await deleteDesignPhotos(paths).catch(() => {});
    throw e;
  }
}

/** Queues one of the shop's Etsy listings (GRA-58): its photos are copied
 * into the queue with the listing's details, to be identified and reviewed
 * later like a phone set. */
export async function queueEtsyListing(listingId: number): Promise<ImportQueueItem> {
  const seed = await loadEtsySeed(listingId);
  if (seed.photos.length === 0) throw new Error("That listing has no photos.");
  return addToImportQueue(seed.description, seed.photos, seed.origin);
}

/** A display URL for each item's first photo, keyed by item id. */
export async function queueThumbnailUrls(
  items: ImportQueueItem[]
): Promise<Record<string, string>> {
  const urls = await designPhotoUrls(items.map((i) => i.photo_paths[0]), "thumb");
  const byItem: Record<string, string> = {};
  for (const item of items) {
    const url = urls[item.photo_paths[0]];
    if (url) byItem[item.id] = url;
  }
  return byItem;
}

/** Downloads a queue item's photos as files, in their stored order. */
export async function loadImportQueuePhotos(item: ImportQueueItem): Promise<File[]> {
  const urls = await designPhotoUrls(item.photo_paths);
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

/** Removes a queue item. The row is the item: once it's deleted the item is
 * gone, so only a failed row delete is an error. Its photos are cleaned up
 * after; if that fails they're left in storage, which doesn't stop the item
 * being removed. */
export async function removeImportQueueItem(item: ImportQueueItem): Promise<void> {
  const { error } = await getSupabase().from("import_queue").delete().eq("id", item.id);
  if (error) throw new Error(error.message);
  await deleteDesignPhotos(item.photo_paths).catch(() => {});
}

/** Identifies a queued set against the owner's inventory and keeps the result
 * on its row, so opening the set later doesn't wait on the model. */
export async function identifyQueueItem(
  item: ImportQueueItem,
  materials: Material[]
): Promise<IdentifyResult> {
  // Identify takes at most IDENTIFY_MAX_PHOTOS in one call; the first ones are
  // the ones that matter (the full strand comes first), and the rest are kept.
  const files = (await loadImportQueuePhotos(item)).slice(0, IDENTIFY_MAX_PHOTOS);
  const result = await identifyPhotos(
    files,
    item.description,
    inventoryForIdentify(materials),
    lotsForIdentify(materials),
    genericsForIdentify()
  );
  const { error } = await getSupabase()
    .from("import_queue")
    .update({ identification: result, identified_at: new Date().toISOString() })
    .eq("id", item.id);
  if (error) throw new Error(error.message);
  return result;
}
