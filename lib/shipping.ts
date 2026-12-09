import { z } from "zod";
import type { BeadVisual } from "./bead-visual";
import { DIMENSION_UNITS, WEIGHT_UNITS, type DesignBead } from "./types";

// Shipping presets (GRA-65): a few saved package setups (name, package type,
// weight, size) kept in the account's pricing settings, and a design's choice
// of one. Pure helpers, no Supabase, so the Etsy routes can import them.
//
// A design stores only the preset's id (or nothing, to follow the suggestion)
// and, optionally, hand-typed numbers that replace the preset's. The package
// is worked out when it's needed, so editing a preset reaches every design
// that uses it and hasn't been overridden.

export type WeightUnit = (typeof WEIGHT_UNITS)[number];
export type DimensionUnit = (typeof DIMENSION_UNITS)[number];

/** Weight and size as typed: strings, so a field can be empty mid-edit. */
export interface PackageFields {
  weight: string;
  weight_unit: WeightUnit;
  length: string;
  width: string;
  height: string;
  dimensions_unit: DimensionUnit;
}

export interface ShippingPreset extends PackageFields {
  id: string;
  name: string;
  /** What it ships in ("Padded mailer", "Small box"). For the owner only:
   * Etsy's listing has no field for it. */
  package_type: string;
}

/** A design's shipping choice, saved in `designs.pricing.shipping`. */
export interface DesignShipping {
  /** The chosen preset; null follows the suggestion from the materials. */
  preset_id: string | null;
  /** Hand-typed weight and size for this design alone. */
  override?: PackageFields | null;
}

/** The package as Etsy's listing takes it. */
export const PackageSchema = z.object({
  item_weight: z.number().positive(),
  item_weight_unit: z.enum(WEIGHT_UNITS),
  item_length: z.number().positive(),
  item_width: z.number().positive(),
  item_height: z.number().positive(),
  item_dimensions_unit: z.enum(DIMENSION_UNITS),
});
export type Package = z.infer<typeof PackageSchema>;

/** A listing's package as Etsy reports it: any part may be unset, and the
 * units may be ones this app doesn't offer (ft, m). */
export interface ListedPackage {
  item_weight: number | null;
  item_weight_unit: string | null;
  item_length: number | null;
  item_width: number | null;
  item_height: number | null;
  item_dimensions_unit: string | null;
}

export const EMPTY_PACKAGE: PackageFields = {
  weight: "",
  weight_unit: "oz",
  length: "",
  width: "",
  height: "",
  dimensions_unit: "in",
};

export const PACKAGE_TYPES = ["Padded mailer", "Rigid mailer", "Small box", "Gift box"];

const fieldsOf = (p: PackageFields): PackageFields => ({
  weight: p.weight,
  weight_unit: p.weight_unit,
  length: p.length,
  width: p.width,
  height: p.height,
  dimensions_unit: p.dimensions_unit,
});

/** The package Etsy needs, or null while any number is missing or not positive.
 * The three sizes are sent longest first whatever order they were typed in:
 * with calculated shipping Etsy refuses a package whose length isn't its
 * largest dimension (as "Invalid Shipping Data"). */
export function toPackage(fields: PackageFields | null | undefined): Package | null {
  if (!fields) return null;
  const [weight, length, width, height] = [
    fields.weight,
    fields.length,
    fields.width,
    fields.height,
  ].map(Number);
  if (![weight, length, width, height].every((n) => Number.isFinite(n) && n > 0)) return null;
  const [longest, middle, shortest] = [length, width, height].sort((a, b) => b - a);
  return {
    item_weight: weight,
    item_weight_unit: fields.weight_unit,
    item_length: longest,
    item_width: middle,
    item_height: shortest,
    item_dimensions_unit: fields.dimensions_unit,
  };
}

/** "4 oz · 6 × 4 × 1 in". */
export const formatPackage = (p: Package) =>
  `${p.item_weight} ${p.item_weight_unit} · ${p.item_length} × ${p.item_width} × ${p.item_height} ${p.item_dimensions_unit}`;

const GRAMS: Record<string, number> = { oz: 28.349523, lb: 453.59237, g: 1, kg: 1000 };
const MM: Record<string, number> = { in: 25.4, ft: 304.8, yd: 914.4, mm: 1, cm: 10, m: 1000 };

const grams = (value: number, unit: string) => value * (GRAMS[unit] ?? NaN);

/** Whether a listing on Etsy already has this package. Compared as amounts,
 * not as typed, since Etsy may report 0.25 lb for what was sent as 4 oz. */
export function samePackage(listed: ListedPackage, mine: Package): boolean {
  const close = (a: number, b: number) => Math.abs(a - b) <= 0.005 * Math.max(a, b);
  const sizes = (p: ListedPackage) =>
    [p.item_length, p.item_width, p.item_height]
      .map((value) => (value ?? NaN) * (MM[p.item_dimensions_unit ?? ""] ?? NaN))
      .sort((a, b) => b - a);
  const theirs = sizes(listed);
  const ours = sizes(mine);
  return (
    close(
      grams(listed.item_weight ?? NaN, listed.item_weight_unit ?? ""),
      grams(mine.item_weight, mine.item_weight_unit)
    ) &&
    // Longest to shortest on both sides: which side of a box is called its
    // length is arbitrary.
    theirs.every((size, i) => close(size, ours[i]))
  );
}

/** What Etsy has now, for the update preview; "not set" when it has nothing. */
export function formatListedPackage(p: ListedPackage): string {
  const weight = p.item_weight ? `${p.item_weight} ${p.item_weight_unit ?? ""}`.trim() : "";
  const dims = [p.item_length, p.item_width, p.item_height];
  const size = dims.some((d) => d)
    ? `${dims.map((d) => d ?? "?").join(" × ")} ${p.item_dimensions_unit ?? ""}`.trim()
    : "";
  return [weight, size].filter(Boolean).join(" · ") || "not set";
}

/** How much a piece is likely to weigh packed, going by its stones. */
export type Heft = "light" | "medium" | "heavy";

/** A cabochon whose face covers at least this much (25 × 25 mm) makes a heavy
 * piece. Compared by area, so a 30 × 22 stone counts and a 40 × 12 doesn't. */
export const LARGE_CABOCHON_MM2 = 25 * 25;

/** Heavy with a large cabochon or pendant, medium with only smaller ones,
 * light for a plain beaded strand. One with no recorded size counts as small. */
export function pieceHeft(
  beads: DesignBead[],
  materialById: Map<string, { visual: BeadVisual | null }>
): Heft {
  let heft: Heft = "light";
  for (const bead of beads) {
    const visual = materialById.get(bead.material_id)?.visual;
    if (visual?.shape !== "cabochon" && visual?.shape !== "pendant") continue;
    if ((visual.length_mm ?? 0) * (visual.width_mm ?? 0) >= LARGE_CABOCHON_MM2) return "heavy";
    heft = "medium";
  }
  return heft;
}

/** The preset suggested for a piece, going by the presets' weights: the
 * heaviest for a heavy piece, the lightest for a light one, and the middle
 * one for a medium piece (the lighter of the two when there are only two).
 * Presets with no weight yet are only suggested when none has one. */
export function suggestPreset(presets: ShippingPreset[], heft: Heft): ShippingPreset | null {
  const weighed = presets
    .map((preset) => ({ preset, g: grams(Number(preset.weight), preset.weight_unit) }))
    .filter((p) => p.g > 0)
    .sort((a, b) => a.g - b.g);
  if (weighed.length === 0) return presets[0] ?? null;
  const last = weighed.length - 1;
  const index = heft === "heavy" ? last : heft === "medium" ? Math.floor(last / 2) : 0;
  return weighed[index].preset;
}

export interface ResolvedShipping {
  /** The preset in effect: the chosen one, or the suggestion. */
  preset: ShippingPreset | null;
  /** The preset came from the materials, not from a choice on this design. */
  suggested: boolean;
  overridden: boolean;
  /** The numbers in effect: the override, or the preset's. */
  fields: PackageFields | null;
  /** Ready for Etsy; null when there's no preset or a number is missing. */
  package: Package | null;
}

/** A design's package. A choice that names a deleted preset falls back to the
 * suggestion. */
export function resolveShipping(
  shipping: DesignShipping | null | undefined,
  presets: ShippingPreset[],
  heft: Heft
): ResolvedShipping {
  const chosen = presets.find((p) => p.id === shipping?.preset_id) ?? null;
  const preset = chosen ?? suggestPreset(presets, heft);
  const override = shipping?.override ?? null;
  const fields = override ?? (preset ? fieldsOf(preset) : null);
  return {
    preset,
    suggested: !chosen && !!preset,
    overridden: !!override,
    fields,
    package: toPackage(fields),
  };
}

/** The account's presets. Before presets existed the publish form remembered
 * one package (`etsy_item_*`); that carries over as a first preset until the
 * list is edited. */
export function presetsFrom(settings: {
  shipping_presets?: ShippingPreset[];
  etsy_item_weight: string;
  etsy_item_weight_unit: string;
  etsy_item_length: string;
  etsy_item_width: string;
  etsy_item_height: string;
  etsy_item_dimensions_unit: string;
}): ShippingPreset[] {
  if (Array.isArray(settings.shipping_presets)) return settings.shipping_presets;
  const { etsy_item_weight, etsy_item_length, etsy_item_width, etsy_item_height } = settings;
  if (![etsy_item_weight, etsy_item_length, etsy_item_width, etsy_item_height].some(Boolean)) {
    return [];
  }
  const unit = <T extends string>(units: readonly T[], value: string, fallback: T) =>
    units.find((u) => u === value) ?? fallback;
  return [
    {
      id: "standard",
      name: "Standard package",
      package_type: "",
      weight: etsy_item_weight,
      weight_unit: unit(WEIGHT_UNITS, settings.etsy_item_weight_unit, "oz"),
      length: etsy_item_length,
      width: etsy_item_width,
      height: etsy_item_height,
      dimensions_unit: unit(DIMENSION_UNITS, settings.etsy_item_dimensions_unit, "in"),
    },
  ];
}
