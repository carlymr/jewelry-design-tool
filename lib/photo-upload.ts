import { getUserId } from "./auth";
import { getSupabase } from "./supabase";

// Files go straight to Supabase Storage (bypassing Vercel's ~4.5MB request
// body cap); API routes receive only the storage path and delete the file
// after processing, so the bucket stays empty. The bucket caps files at
// 20MB, which also keeps Anthropic requests under their 32MB limit.
export const MAX_UPLOAD_BYTES = 20 * 1024 * 1024;
// Images larger than this get downscaled client-side — vision doesn't need
// more resolution, and it saves tokens.
export const IMAGE_DOWNSCALE_THRESHOLD = 3 * 1024 * 1024;

// The formats the API routes (and Anthropic) accept; anything else gets
// re-encoded to JPEG client-side.
const ACCEPTED_IMAGE_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/gif",
  "image/webp",
]);

/** Re-encode an image as a JPEG no larger than `maxDim` on its long side. */
async function scaleToJpeg(source: Blob, maxDim: number, quality: number): Promise<Blob> {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(source);
  } catch {
    // Most often a format the browser can't decode (e.g. HEIC in Chromium).
    throw new Error("Couldn't read this image — try a JPG, PNG, or WebP.");
  }
  try {
    const scale = Math.min(1, maxDim / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Could not create canvas context");
    // JPEG has no transparency; without this a transparent PNG turns black.
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    return await new Promise((resolve, reject) => {
      canvas.toBlob(
        (blob) => (blob ? resolve(blob) : reject(new Error("Image compression failed"))),
        "image/jpeg",
        quality
      );
    });
  } finally {
    bitmap.close();
  }
}

export const downscaleImage = (file: Blob) => scaleToJpeg(file, 2000, 0.85);

/** File extension for the media types the buckets accept; anything else is
 * rejected here rather than producing an odd object key. */
export function extensionForMediaType(mediaType: string): string {
  const ext: Record<string, string> = {
    "application/pdf": "pdf",
    "image/jpeg": "jpg",
    "image/png": "png",
    "image/gif": "gif",
    "image/webp": "webp",
  };
  const found = ext[mediaType];
  if (!found) throw new Error(`Unsupported file type: ${mediaType}`);
  return found;
}

/** Upload a transient blob for AI processing; returns the storage path to
 * hand the API route. Lives in the receipts bucket — same lifecycle: the
 * route deletes the file whether or not processing succeeds. Paths are
 * `{user_id}/{uuid}.{ext}`: the bucket's policies (migration 0011) and the
 * routes both check the folder against the caller, so one user can't touch
 * another's in-flight upload. */
export async function uploadTransient(blob: Blob, mediaType: string): Promise<string> {
  const ext = extensionForMediaType(mediaType);
  const userId = await getUserId();
  if (!userId) throw new Error("Sign in to upload files.");
  const path = `${userId}/${crypto.randomUUID()}.${ext}`;
  const { error } = await getSupabase()
    .storage.from("receipts")
    .upload(path, blob, { contentType: mediaType });
  if (error) throw new Error(`Upload failed: ${error.message}`);
  return path;
}

/** Validate, downscale/re-encode if needed, and upload a file for AI
 * processing. The whole size/type/downscale decision tree lives here so the
 * receipt and photo flows can't drift apart. */
export async function uploadForProcessing(
  file: File,
  opts: { allowPdf?: boolean } = {}
): Promise<{ path: string; mediaType: string; blob: Blob }> {
  if (file.size > MAX_UPLOAD_BYTES) {
    throw new Error("File is too large (max 20MB).");
  }
  if (opts.allowPdf && file.type === "application/pdf") {
    return { path: await uploadTransient(file, file.type), mediaType: file.type, blob: file };
  }
  if (!file.type.startsWith("image/")) {
    throw new Error(
      opts.allowPdf
        ? "Upload an image (PNG, JPG, WebP) or PDF."
        : "Upload a photo (PNG, JPG, WebP)."
    );
  }
  const { blob, mediaType } = await prepareImage(file);
  // The processed blob is what callers should keep (e.g. to archive): it's
  // the version that was validated and is in an accepted format.
  return { path: await uploadTransient(blob, mediaType), mediaType, blob };
}

/** Validate an image and downscale/re-encode it when it's too large or in a
 * format the API routes can't take. Shared by the transient flow above and
 * the kept design photos (lib/design-photos.ts), which also go to vision. */
export async function prepareImage(file: File): Promise<{ blob: Blob; mediaType: string }> {
  if (file.size > MAX_UPLOAD_BYTES) {
    throw new Error("File is too large (max 20MB).");
  }
  if (!file.type.startsWith("image/")) {
    throw new Error("Upload a photo (PNG, JPG, WebP).");
  }
  if (file.size > IMAGE_DOWNSCALE_THRESHOLD || !ACCEPTED_IMAGE_TYPES.has(file.type)) {
    return { blob: await downscaleImage(file), mediaType: "image/jpeg" };
  }
  return { blob: file, mediaType: file.type };
}

/** Photo-only upload (camera buttons). */
export const uploadPhoto = (file: File) => uploadForProcessing(file);

// Kept photos in owner-scoped buckets (design-photos for listings,
// material-faces for cabochons). Paths are {user_id}/{folder}/{uuid}.{ext}
// and each bucket's policies check the first segment against the caller, so
// these helpers never need a service key. The modules that own a bucket
// wrap them with its name.

// Thumbnails. Kept photos are stored at up to 2000px (a megabyte or two), far
// more than a swatch or a list row needs, so each one gets a small JPEG beside
// it at the same path with a `.thumb.jpg` ending. Nothing records the
// thumbnail: its path is derived from the photo's, it is made when the photo
// is uploaded, and it is removed with it. A photo from before thumbnails (or
// whose thumbnail upload failed) is shown at full size once and repaired in
// the background, so there is nothing to backfill by hand.

// A kept photo's path is a fresh uuid and its file is never rewritten, so the
// browser may hold on to it for as long as it likes.
const PHOTO_CACHE_CONTROL = "31536000";

/** Long side of a thumbnail: enough for a cabochon drawn on the board at 2x. */
const THUMB_MAX_PX = 512;
const THUMB_SUFFIX = ".thumb.jpg";

export type PhotoSize = "full" | "thumb";

/** Where a photo's thumbnail lives. */
export function thumbPathOf(path: string): string {
  if (path.endsWith(THUMB_SUFFIX)) return path;
  return path.replace(/\.[^./]+$/, "") + THUMB_SUFFIX;
}

async function uploadThumbnail(bucket: string, path: string, source: Blob): Promise<void> {
  const thumb = await scaleToJpeg(source, THUMB_MAX_PX, 0.8);
  const { error } = await getSupabase()
    .storage.from(bucket)
    .upload(thumbPathOf(path), thumb, { contentType: "image/jpeg", cacheControl: PHOTO_CACHE_CONTROL });
  // Already there (two tabs repairing the same photo) is as good as done.
  if (error && !/exists|duplicate/i.test(error.message)) throw new Error(error.message);
}

/** Upload one kept photo under `folder` (a design or material id); returns
 * its storage path. A thumbnail is stored beside it unless `thumbnail` is
 * false (for an image that is already small). A failed thumbnail doesn't fail
 * the upload: it is made later, when the photo is first shown. */
export async function uploadOwnedPhoto(
  bucket: string,
  folder: string,
  file: File,
  opts: { thumbnail?: boolean } = {}
): Promise<string> {
  const userId = await getUserId();
  if (!userId) throw new Error("Sign in to upload photos.");
  const { blob, mediaType } = await prepareImage(file);
  const path = `${userId}/${folder}/${crypto.randomUUID()}.${extensionForMediaType(mediaType)}`;
  const { error } = await getSupabase()
    .storage.from(bucket)
    .upload(path, blob, { contentType: mediaType, cacheControl: PHOTO_CACHE_CONTROL });
  if (error) throw new Error(`Upload failed: ${error.message}`);
  if (opts.thumbnail !== false) await uploadThumbnail(bucket, path, blob).catch(() => {});
  return path;
}

// Signed URLs. They last a week and are reused until they have less than
// URL_MIN_LEFT_MS to run, across page loads (localStorage): a fresh signature
// is a new address to the browser, so signing on every load re-downloaded
// every photo, and a short-lived one did so on every visit after it lapsed.
// Anything shown for longer than URL_MIN_LEFT_MS must ask again on a timer
// (PHOTO_URL_REFRESH_MS), which keeps every URL in use valid. The stored URLs
// work without a session, so they are cleared when the session ends (onAuthChange in lib/auth.ts).
const URL_LIFETIME_S = 7 * 24 * 60 * 60;
const URL_MIN_LEFT_MS = 24 * 60 * 60 * 1000;
export const PHOTO_URL_REFRESH_MS = 60 * 60 * 1000;
const URL_CACHE_KEY = "photo-urls-v1";

type UrlCache = Record<string, [url: string, expires: number]>;
let urlCache: UrlCache | null = null;

function loadUrlCache(): UrlCache {
  if (urlCache) return urlCache;
  urlCache = {};
  try {
    const raw = JSON.parse(localStorage.getItem(URL_CACHE_KEY) ?? "{}") as UrlCache;
    const now = Date.now();
    for (const [key, entry] of Object.entries(raw)) {
      if (Array.isArray(entry) && typeof entry[0] === "string" && entry[1] > now) {
        urlCache[key] = [entry[0], entry[1]];
      }
    }
  } catch {
    // No storage (private window, server render): the cache lasts the page.
  }
  return urlCache;
}

function saveUrlCache(): void {
  const cache = loadUrlCache();
  const now = Date.now();
  for (const key of Object.keys(cache)) if (cache[key][1] <= now) delete cache[key];
  try {
    localStorage.setItem(URL_CACHE_KEY, JSON.stringify(cache));
  } catch {
    // Full or unavailable: the in-memory copy still serves this page.
  }
}

/** Forget every signed URL, in memory and in localStorage. */
export function clearPhotoUrlCache(): void {
  urlCache = {};
  try {
    localStorage.removeItem(URL_CACHE_KEY);
  } catch {
    // No storage: there was nothing kept.
  }
}

/** Signed URLs for exactly these storage paths, from the cache where it can.
 * Missing objects are left out. */
async function signPaths(bucket: string, paths: string[]): Promise<Record<string, string>> {
  const cache = loadUrlCache();
  const fresh = Date.now() + URL_MIN_LEFT_MS;
  const urls: Record<string, string> = {};
  const unsigned: string[] = [];
  for (const path of new Set(paths)) {
    const hit = cache[`${bucket}/${path}`];
    if (hit && hit[1] > fresh) urls[path] = hit[0];
    else unsigned.push(path);
  }
  if (unsigned.length === 0) return urls;
  const { data, error } = await getSupabase()
    .storage.from(bucket)
    .createSignedUrls(unsigned, URL_LIFETIME_S);
  if (error) throw new Error(error.message);
  // A minute short of the real expiry, to allow for the round trip.
  const expires = Date.now() + (URL_LIFETIME_S - 60) * 1000;
  for (const item of data ?? []) {
    if (!item.path || !item.signedUrl) continue;
    urls[item.path] = item.signedUrl;
    cache[`${bucket}/${item.path}`] = [item.signedUrl, expires];
  }
  saveUrlCache();
  return urls;
}

/** Signed display URLs, keyed by the photo's path. Missing objects are
 * left out. `thumb` gives each photo's thumbnail; a photo that has none yet
 * gets its full-size URL instead, and its thumbnail is made in the
 * background for next time. */
export async function ownedPhotoUrls(
  bucket: string,
  paths: string[],
  size: PhotoSize = "full"
): Promise<Record<string, string>> {
  if (paths.length === 0) return {};
  if (size === "full") return signPaths(bucket, paths);
  const thumbs = await signPaths(bucket, paths.map(thumbPathOf));
  const urls: Record<string, string> = {};
  const without: string[] = [];
  for (const path of paths) {
    const url = thumbs[thumbPathOf(path)];
    if (url) urls[path] = url;
    else without.push(path);
  }
  if (without.length > 0) {
    const originals = await signPaths(bucket, without);
    for (const path of without) {
      if (!originals[path]) continue;
      urls[path] = originals[path];
      repairThumbnail(bucket, path);
    }
  }
  return urls;
}

// Background repair of missing thumbnails: a couple at a time, started after
// the page has had a moment to show itself, each tried once per page load.
const REPAIR_CONCURRENCY = 2;
const REPAIR_DELAY_MS = 3000;
const repairSeen = new Set<string>();
const repairQueue: Array<() => Promise<void>> = [];
let repairsRunning = 0;

function runRepairs(): void {
  while (repairsRunning < REPAIR_CONCURRENCY && repairQueue.length > 0) {
    const job = repairQueue.shift()!;
    repairsRunning++;
    job()
      .catch(() => {}) // the photo keeps showing at full size
      .finally(() => {
        repairsRunning--;
        runRepairs();
      });
  }
}

function repairThumbnail(bucket: string, path: string): void {
  const key = `${bucket}/${path}`;
  if (repairSeen.has(key)) return;
  repairSeen.add(key);
  repairQueue.push(async () => {
    const { data, error } = await getSupabase().storage.from(bucket).download(path);
    if (error || !data) throw new Error(error?.message ?? "Download failed");
    await uploadThumbnail(bucket, path, data);
  });
  setTimeout(runRepairs, REPAIR_DELAY_MS);
}

/** Remove photos and their thumbnails. */
export async function removeOwnedPhotos(bucket: string, paths: string[]): Promise<void> {
  if (paths.length === 0) return;
  const all = [...new Set(paths.flatMap((p) => [p, thumbPathOf(p)]))];
  const { error } = await getSupabase().storage.from(bucket).remove(all);
  if (error) throw new Error(error.message);
  const cache = loadUrlCache();
  for (const path of all) delete cache[`${bucket}/${path}`];
  saveUrlCache();
}

/** Every object under `folder`, including any orphaned by an interrupted
 * upload, as full storage paths. */
export async function listOwnedFolder(bucket: string, folder: string): Promise<string[]> {
  const { data, error } = await getSupabase()
    .storage.from(bucket)
    .list(folder, { limit: 1000 });
  if (error) throw new Error(error.message);
  return (data ?? []).map((f) => `${folder}/${f.name}`);
}
