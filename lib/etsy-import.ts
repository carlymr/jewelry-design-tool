import { fetchEtsyListing, fetchEtsyListingImage } from "./etsy";
import { MAX_DESIGN_PHOTOS, type DesignListing } from "./types";

// What an Etsy listing brings to a design made from it (GRA-58): its photos,
// the hint identify gets, and the details the design keeps. Shared by the
// direct import (/import?etsy=) and the queue, so both carry the same things.

/** The details a design made from an Etsy listing keeps. Stored on a queued
 * set (import_queue.etsy) until its design is saved. */
export interface EtsyOrigin {
  url: string;
  /** The design's starting name: the listing title. */
  name: string;
  /** The listing as it stands on Etsy, saved as the design's listing. Null
   * when the listing has no single price: a $0 listing would show as the
   * price and fail to publish. */
  listing: DesignListing | null;
  /** The listing was sold out on Etsy, so the design is filed as Sold rather
   * than Listed. Missing on items queued before this existed. */
  sold?: boolean;
}

export interface EtsySeed {
  photos: File[];
  /** The identify hint. */
  description: string;
  origin: EtsyOrigin;
}

/** The identify hint for an Etsy listing: its title, then the sentences of its
 * description that state a size, since listing photos rarely show a ruler.
 * Identify takes 300 characters. */
export function identifyHint(title: string, description: string): string {
  // "in" counts as inches only when it isn't a phrase like "1 in stock". No
  // lookbehind anywhere: older Safari can't parse one.
  const size =
    /\d\s*(?:"|”|''|inch|cm\b|mm\b|in\b(?!\s+(?:stock|a|an|the|each|one|every|my|our|this)\b))/i;
  const sized = description
    .split(/[.!?]\s+|\n+/)
    .map((s) => s.trim())
    .filter((s) => size.test(s));
  // The title is capped so the size sentences keep room in the hint.
  return [title.slice(0, 140), ...sized].join(". ").slice(0, 300);
}

/** Reads one of the shop's listings and downloads its photos: every photo a
 * design can hold (identify is sent only the first few). */
export async function loadEtsySeed(listingId: number): Promise<EtsySeed> {
  const detail = await fetchEtsyListing(listingId);
  const photos = await Promise.all(
    detail.image_tokens
      .slice(0, MAX_DESIGN_PHOTOS)
      .map((token, i) => fetchEtsyListingImage(detail.listing_id, token, i))
  );
  return {
    photos,
    description: identifyHint(detail.title, detail.description),
    origin: {
      url: detail.url,
      name: detail.title.slice(0, 120),
      sold: detail.sold,
      listing:
        detail.price && detail.price > 0
          ? {
              title: detail.title,
              description: detail.description,
              tags: detail.tags,
              materials: detail.materials,
              price: detail.price,
            }
          : null,
    },
  };
}
