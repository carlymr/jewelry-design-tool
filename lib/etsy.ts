import { apiHeaders } from "./auth";
import type { ListedPackage, Package } from "./shipping";
import { DIMENSION_UNITS, WEIGHT_UNITS } from "./types";

export { DIMENSION_UNITS, WEIGHT_UNITS };

// Client wrappers for the Etsy routes (GRA-37). The server side lives in
// lib/etsy-server.ts; the routes import only this module's types.

export interface EtsyOption {
  id: number;
  label: string;
}

export interface EtsyShippingProfile extends EtsyOption {
  /** Calculated profiles price shipping from the package, so Etsy requires
   * the listing's weight and dimensions. */
  calculated: boolean;
}

/** Packaged weight and size, required with a calculated shipping profile. */
export type EtsyPackage = Package;

export type EtsyShopInfo =
  | { connected: false }
  | {
      connected: true;
      shop_name: string;
      shipping_profiles: EtsyShippingProfile[];
      processing_profiles: EtsyOption[];
      return_policies: EtsyOption[];
      /** The shop's sections, in the shop's own order. */
      sections: EtsyOption[];
      /** Leaf jewelry categories, path relative to Jewelry ("Necklaces > Beaded Necklaces"). */
      categories: { id: number; path: string }[];
    };

export interface EtsyPublishRequest {
  title: string;
  description: string;
  tags: string[];
  materials?: string[];
  price: number;
  taxonomy_id: number;
  shipping_profile_id: number;
  readiness_state_id?: number;
  return_policy_id?: number;
  /** The shop section to file the listing under; left out for none. */
  shop_section_id?: number;
  package?: EtsyPackage;
  /** Always "i_did": this app publishes the owner's handmade pieces. */
  who_made: "i_did";
  when_made: string;
  photo_paths: string[];
}

export interface EtsyPublishResult {
  listing_id: number;
  /** Public URL; it resolves once the draft is activated. */
  listing_url: string;
  /** The seller's listing editor for the draft. */
  edit_url: string;
  photo_errors: string[];
}

/** Etsy's current-era "when made" value. Etsy rolls the era's end year
 * forward with the calendar ("2020_2026" in 2026), so it's computed rather
 * than hardcoded; check it against the spec's `when_made` enum if Etsy ever
 * starts a new decade bucket. */
export const CURRENT_ERA_WHEN_MADE = `2020_${new Date().getFullYear()}`;

/** Etsy's "when was it made" choices that fit this shop. */
export const WHEN_MADE_OPTIONS: readonly (readonly [string, string])[] = [
  [CURRENT_ERA_WHEN_MADE, `2020–${new Date().getFullYear()} (already made)`],
  ["made_to_order", "Made to order"],
];

/** A remembered when-made value, or the current era if it's no longer one
 * of the options (e.g. last year's era). */
export const validWhenMade = (value: string) =>
  WHEN_MADE_OPTIONS.some(([v]) => v === value) ? value : CURRENT_ERA_WHEN_MADE;

/** A route error with its HTTP status, so callers can tell a rejected
 * request (4xx: nothing happened) from an ambiguous failure. */
export class EtsyApiError extends Error {
  constructor(
    message: string,
    public status: number
  ) {
    super(message);
  }
}

async function call<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(path, { ...init, headers: await apiHeaders() });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new EtsyApiError(json.error || `Request failed (${res.status})`, res.status);
  return json as T;
}

export const fetchEtsyShop = () => call<EtsyShopInfo>("/api/etsy/shop");

export const disconnectEtsy = () => call<EtsyShopInfo>("/api/etsy/shop", { method: "DELETE" });

/** The Etsy authorization URL to send the browser to. */
export const startEtsyConnect = async () =>
  (await call<{ url: string }>("/api/etsy/connect", { method: "POST" })).url;

export const finishEtsyConnect = (code: string, state: string) =>
  call<{ shop_id: number }>("/api/etsy/callback", {
    method: "POST",
    body: JSON.stringify({ code, state }),
  });

export const publishToEtsy = (req: EtsyPublishRequest) =>
  call<EtsyPublishResult>("/api/etsy/publish", {
    method: "POST",
    body: JSON.stringify(req),
  });

// --- existing listings (GRA-53) ---

export interface EtsyListingSummary {
  listing_id: number;
  title: string;
  url: string;
  /** From the shop's sold-out listings rather than its active ones. */
  sold: boolean;
}

export interface EtsyListingDetail {
  listing_id: number;
  title: string;
  description: string;
  url: string;
  /** Etsy says it's sold out: the piece sold. */
  sold: boolean;
  tags: string[];
  materials: string[];
  /** Null when the listing has no single price. */
  price: number | null;
  /** Packaged weight and size as Etsy holds them; any part may be unset. */
  package: ListedPackage;
  /** One token per photo, in order, for fetchEtsyListingImage. Short-lived. */
  image_tokens: string[];
}

/** The listing id in an Etsy listing URL (…/listing/123456789/…), or null. */
export function etsyListingId(url: string | null | undefined): number | null {
  const m = url ? /\/listing\/(\d+)/.exec(url) : null;
  return m ? Number(m[1]) : null;
}

/** The ids of the listings these URLs point at. */
export const etsyListingIds = (urls: (string | null | undefined)[]) =>
  new Set(urls.map(etsyListingId).filter((id): id is number => id !== null));

/** One page of the shop's active listings, or with `sold` its sold-out ones. */
export const fetchEtsyListings = (offset: number, sold = false) =>
  call<{ count: number; offset: number; results: EtsyListingSummary[] }>(
    `/api/etsy/listings?offset=${offset}${sold ? "&state=sold_out" : ""}`
  );

export const fetchEtsyListing = (id: number) =>
  call<EtsyListingDetail>(`/api/etsy/listing?id=${id}`);

/** One image of a listing, as a File named for its position. */
export async function fetchEtsyListingImage(listingId: number, token: string, index: number): Promise<File> {
  const res = await fetch(`/api/etsy/listing-image?t=${encodeURIComponent(token)}`, {
    headers: await apiHeaders(),
  });
  if (!res.ok) {
    const json = await res.json().catch(() => ({}));
    throw new EtsyApiError(json.error || `Request failed (${res.status})`, res.status);
  }
  const blob = await res.blob();
  const ext = blob.type === "image/png" ? "png" : blob.type === "image/webp" ? "webp" : "jpg";
  return new File([blob], `etsy-${listingId}-${index + 1}.${ext}`, { type: blob.type || "image/jpeg" });
}

// --- updating an existing listing (GRA-59) ---

/** Only the fields present are changed on Etsy. Photos are never touched. */
export interface EtsyUpdateRequest {
  listing_id: number;
  title?: string;
  description?: string;
  tags?: string[];
  materials?: string[];
  price?: number;
  package?: EtsyPackage;
}

export interface EtsyUpdateResult {
  /** The fields Etsy accepted, e.g. ["title", "tags", "package", "price"]. */
  updated: string[];
  /** Why the price wasn't changed, when it was asked for and wasn't. */
  price_note: string | null;
}

export const updateEtsyListing = (req: EtsyUpdateRequest) =>
  call<EtsyUpdateResult>("/api/etsy/update", { method: "POST", body: JSON.stringify(req) });

/** sessionStorage key for the page to return to after connecting Etsy. */
export const ETSY_RETURN_KEY = "jdt-etsy-return";
