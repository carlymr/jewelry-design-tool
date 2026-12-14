import type { BeadVisual } from "./bead-visual";
import type { DesignShipping } from "./shipping";

export const CATEGORIES = [
  "Beads",
  "Cabochons",
  "Pendants & charms",
  "Bezel settings",
  "Bails",
  "Connectors",
  "Chain",
  "Findings",
  "Wire",
  "Stringing",
  "Tools",
  "Other",
] as const;

/** Categories whose items can sit on a strand: what the board's palette
 * offers (anything else with a generated visual is placeable too) and the
 * default when specifying a material out of a lot. Wire/cord/tools stay
 * inventory-only. */
export const PLACEABLE_CATEGORIES = new Set<string>([
  "Beads",
  "Cabochons",
  "Pendants & charms",
  "Bezel settings",
  "Bails",
  "Connectors",
  "Chain",
  "Findings",
]);

/** The categories actually present in a set of materials, in CATEGORIES order
 * with any unrecognized ones (free-text rows) appended alphabetically. Filter
 * dropdowns build their options from this so they never offer an empty choice. */
export function presentCategories(materials: { category: string }[]): string[] {
  const present = new Set(materials.map((m) => m.category).filter(Boolean));
  const known = CATEGORIES.filter((c) => present.has(c)) as string[];
  const extra = [...present].filter((c) => !known.includes(c)).sort();
  return [...known, ...extra];
}

/** Where a material came from — the listing details that identify it. */
export interface MaterialSource {
  listing_title: string;
  /** Variation / personalization / selection text, e.g. "IR3896 30X24X5MM43CT". */
  variation: string | null;
  /** Price paid for this line after discounts. */
  line_price: number;
  /** Receipt page the line appears on (1-based), when known. */
  page: number | null;
  /** Set when this order restocked a row that already had stock from an
   * earlier one: what the row held before this order was added, so importing
   * the same receipt again rebuilds the count instead of replacing it. */
  prior_quantity?: number;
  /** A restocked lot's rate before this order, kept with `prior_quantity` so
   * quantity × unit_cost stays what was paid across both parcels. */
  prior_unit_cost?: number;
}

/** One receipt: the order it documents and where the file is archived. */
export interface Order {
  id: string;
  user_id: string;
  platform: string;
  seller: string;
  order_number: string;
  order_date: string | null;
  total: number | null;
  receipt_path: string | null;
  created_at: string;
  updated_at: string;
}

export type NewOrder = Omit<Order, "id" | "user_id" | "created_at" | "updated_at">;

export interface Material {
  id: string;
  name: string;
  category: string;
  unit_cost: number;
  quantity: number;
  unit_type: string;
  supplier: string;
  visual: BeadVisual | null;
  order_id: string | null;
  source: MaterialSource | null;
  /** Catalog key when this row was seeded from lib/generic-catalog.ts (GRA-17);
   * null for an ordinary inventory row. Generics carry no stock. */
  generic_key: string | null;
  /** An unitemized lot or assortment (GRA-36): a bag of mixed beads or a
   * parcel of uncounted stones whose contents are specified later as
   * separate rows. Never placed on the board; `quantity` × `unit_cost` is
   * what the lot cost. */
  is_lot: boolean;
  /** The lot this row was specified out of, when it was (see lib/lots.ts). */
  lot_id: string | null;
  /** The slice of that lot's price this row took; null unless from a lot. */
  lot_cost: number | null;
  /** A close-up of a cabochon's face in the material-faces bucket (GRA-15);
   * the board draws it clipped to the outline instead of the generated face. */
  face_path: string | null;
  /** Owner; null only on legacy rows created before auth (see migration 0005). */
  user_id: string | null;
  created_at: string;
  updated_at: string;
}

export type NewMaterial = Omit<
  Material,
  | "id"
  | "created_at"
  | "updated_at"
  | "visual"
  | "user_id"
  | "order_id"
  | "source"
  | "generic_key"
  | "is_lot"
  | "lot_id"
  | "lot_cost"
  | "face_path"
> & {
  visual?: BeadVisual | null;
  order_id?: string | null;
  source?: MaterialSource | null;
  generic_key?: string | null;
  is_lot?: boolean;
  lot_id?: string | null;
  lot_cost?: number | null;
  face_path?: string | null;
};

/** One line item extracted from a receipt by the API route. */
export interface ExtractedItem {
  name: string;
  category: string;
  quantity_purchased: string;
  total_price: number;
  estimated_units: number;
  unit_type: string;
  unit_cost: number;
  visual: BeadVisual | null;
  source: MaterialSource;
  /** The line is an unitemized lot/assortment (GRA-36): imported as one
   * row to specify materials out of later, instead of guessed variants. */
  lot: boolean;
}

/** The order header the receipt route reads off a receipt. */
export interface ExtractedOrder {
  platform: string;
  seller: string;
  order_number: string;
  order_date: string | null;
  total: number | null;
}

/** A strand design: an ordered list of beads plus a target length. */
export interface Design {
  id: string;
  name: string;
  target_length_mm: number;
  beads: DesignBead[];
  pricing: DesignPricing | null;
  listing: DesignListing | null;
  /** Photos of the finished piece in the design-photos bucket, primary first
   * (GRA-38). They ground listing generation and are kept for the listing. */
  photo_paths: string[];
  /** A small picture of the strand, written on each Save (GRA-56, migration 0021). */
  thumbnail_path: string | null;
  status: DesignStatus;
  etsy_listing_url: string | null;
  /** Owner; null only on legacy rows created before auth (see migration 0005). */
  user_id: string | null;
  created_at: string;
  updated_at: string;
}

/** Where a piece is between the board and a sale (the designs_status_check
 * constraint holds the same list; 0025 is its latest form). `keeping` is a
 * finished piece that isn't for sale: kept or given away (GRA-67). */
export const DESIGN_STATUSES = [
  "design",
  "construction",
  "finished",
  "listed",
  "keeping",
  "sold",
  "archived",
] as const;
export type DesignStatus = (typeof DESIGN_STATUSES)[number];

/** Photos a design holds, all of which go to the listing generator; more
 * adds latency and tokens without describing the piece any better. Lives
 * here, not in lib/design-photos.ts, because generate-listing enforces it
 * too and must not import the browser Supabase client. */
export const MAX_DESIGN_PHOTOS = 6;

/** The board holds at most this many elements on a strand (DesignBoard). */
export const MAX_BEADS = 500;

/** Package units offered for Etsy's calculated shipping (a subset of Etsy's
 * enums). Here, not in lib/etsy.ts, so the publish route can validate with
 * them without importing the browser Supabase client. */
export const WEIGHT_UNITS = ["oz", "lb", "g", "kg"] as const;
export const DIMENSION_UNITS = ["in", "cm", "mm"] as const;

export const DESIGN_STATUS_LABELS: Record<DesignStatus, string> = {
  design: "Design",
  construction: "In construction",
  finished: "Finished, unlisted",
  listed: "Listed",
  keeping: "Keeping",
  sold: "Sold",
  archived: "Archived",
};

export interface DesignBead {
  material_id: string;
  /** The bezel-setting material this cabochon sits in (GRA-29). Only
   * meaningful on a cabochon; the pair draws and hangs as one pendant and
   * the bezel draws down stock like a placed element. */
  setting_id?: string;
  /** The bail material this cabochon hangs from (GRA-61). Only meaningful on
   * a cabochon that isn't set in a bezel; the pair draws as one pendant and
   * the bail draws down stock like a placed element. */
  bail_id?: string;
  /** This placement is reversed along the string (GRA-90): a teardrop lying
   * along the string points the other way. It belongs to the spot in the
   * design, not to the material, so one bead can go on both ways round. */
  flip?: boolean;
}

/** An off-board material used by a design (clasp, wire, etc.). */
export interface DesignExtra {
  material_id: string;
  quantity: number;
}

/** Pricing inputs saved per design; business-wide rates live in localStorage. */
export interface DesignPricing {
  labor_hours: number;
  extras: DesignExtra[];
  /** The design's shipping preset and any override (GRA-65); absent until
   * one is chosen, and the suggested preset applies meanwhile. */
  shipping?: DesignShipping;
}

/** A generated Etsy listing, editable and saved with its design. */
export interface DesignListing {
  title: string;
  description: string;
  tags: string[];
  /** Etsy's Materials field; absent on listings generated before it existed. */
  materials?: string[];
  price: number;
}

export type NewDesign = Omit<
  Design,
  | "id"
  | "created_at"
  | "updated_at"
  | "pricing"
  | "listing"
  | "user_id"
  | "photo_paths"
  | "thumbnail_path"
  | "status"
  | "etsy_listing_url"
> & {
  thumbnail_path?: string | null;
  pricing?: DesignPricing | null;
  listing?: DesignListing | null;
  photo_paths?: string[];
  status?: DesignStatus;
  etsy_listing_url?: string | null;
};
