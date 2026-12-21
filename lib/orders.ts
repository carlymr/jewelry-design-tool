import { getSupabase } from "./supabase";
import { getUserId } from "./auth";
import { extensionForMediaType } from "./photo-upload";
import type { NewOrder, Order } from "./types";

export const RECEIPT_ARCHIVE_BUCKET = "receipt-archive";

export async function listOrders(): Promise<Order[]> {
  const { data, error } = await getSupabase()
    .from("orders")
    .select("*")
    .order("order_date", { ascending: false, nullsFirst: false });
  if (error) throw new Error(error.message);
  return data ?? [];
}

/** Create the order for a receipt, or update it if this order number was
 * imported before (re-uploading a receipt must not create a twin). The
 * archived-file link is deliberately not part of this write: it's set only
 * after a successful archive, so a failed re-archive can't blank a good one.
 * user_id is stamped client-side like the other lib/ writers (the DB default
 * would do; this keeps the insert explicit). */
export async function upsertOrder(order: Omit<NewOrder, "receipt_path">): Promise<Order> {
  const user_id = await getUserId();
  const { data, error } = await getSupabase()
    .from("orders")
    .upsert({ ...order, user_id }, { onConflict: "user_id,platform,order_number" })
    .select()
    .single();
  if (error) throw new Error(error.message);
  return data;
}

/** One order by id, for showing a material's provenance. */
export async function getOrder(id: string): Promise<Order | null> {
  const { data, error } = await getSupabase()
    .from("orders")
    .select("*")
    .eq("id", id)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return data;
}

/** The order previously imported for this platform + order number, if any —
 * lets the import preview show what a re-upload will update. */
export async function findOrder(platform: string, orderNumber: string): Promise<Order | null> {
  const { data, error } = await getSupabase()
    .from("orders")
    .select("*")
    .eq("platform", platform)
    .eq("order_number", orderNumber)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return data;
}

export async function updateOrder(id: string, fields: Partial<NewOrder>): Promise<void> {
  const { error } = await getSupabase().from("orders").update(fields).eq("id", id);
  if (error) throw new Error(error.message);
}

/** Archive the receipt file under the owner's folder; returns the path. */
export async function archiveReceipt(orderId: string, file: Blob, mediaType: string) {
  const user_id = await getUserId();
  const path = `${user_id}/${orderId}.${extensionForMediaType(mediaType)}`;
  const { error } = await getSupabase()
    .storage.from(RECEIPT_ARCHIVE_BUCKET)
    .upload(path, file, { contentType: mediaType, upsert: true });
  if (error) throw new Error(`Receipt archive failed: ${error.message}`);
  return path;
}

/** How long a receipt link lasts. It is put on the page as a plain link when
 * the page loads, so it has to outlive a page left open for the day. */
const RECEIPT_LINK_SECONDS = 60 * 60 * 24;

/** A receipt link opened at `page`, when the viewer honors the PDF fragment. */
export function receiptPageUrl(url: string, path: string, page?: number | null): string {
  return page && path.endsWith(".pdf") ? `${url}#page=${page}` : url;
}

/** Signed URLs for archived receipts, by path, in one request. They are made
 * ahead of the click so "View receipt" can be an ordinary link: a tab opened
 * from script is a pop-up to the browser (Firefox refused it even on the
 * click), and a real link never is. A path that couldn't be signed is left
 * out. */
export async function receiptUrls(paths: string[]): Promise<Map<string, string>> {
  const unique = [...new Set(paths)];
  if (unique.length === 0) return new Map();
  const { data, error } = await getSupabase()
    .storage.from(RECEIPT_ARCHIVE_BUCKET)
    .createSignedUrls(unique, RECEIPT_LINK_SECONDS);
  if (error || !data) throw new Error(error?.message ?? "Could not open receipt");
  const urls = new Map<string, string>();
  for (const row of data) if (row.path && row.signedUrl && !row.error) urls.set(row.path, row.signedUrl);
  return urls;
}
