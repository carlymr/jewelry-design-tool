import { BEAD_SHAPES, type BeadVisual } from "./bead-visual";
import { CATEGORIES } from "./types";

// The model occasionally invents a category ("Chain", "Bezel"); one bad
// value must not sink a 30-line receipt, so category is free text in the AI
// routes' schemas and normalized here instead of enum-validated. Exact (case-
// insensitive) matches map to CATEGORIES; these synonyms cover the rest.
const CATEGORY_SYNONYMS: Record<string, string> = {
  bead: "Beads",
  cabochon: "Cabochons",
  finding: "Findings",
  clasp: "Findings",
  "jump ring": "Findings",
  crimp: "Findings",
  chain: "Chain",
  setting: "Bezel settings",
  "bezel setting": "Bezel settings",
  bezel: "Bezel settings",
  blank: "Bezel settings",
  "pendant blank": "Bezel settings",
  mounting: "Bezel settings",
  bail: "Bails",
  charm: "Pendants & charms",
  pendant: "Pendants & charms",
  "pendants and charm": "Pendants & charms",
  connector: "Connectors",
  link: "Connectors",
  cord: "Stringing",
  thread: "Stringing",
  tool: "Tools",
};

/** The category rule as the AI routes state it, so their prompts follow
 * CATEGORIES instead of keeping their own copies. */
export const CATEGORY_GUIDE = `One of: ${CATEGORIES.join(", ")}. Bezel settings are bezel cups, pendant blanks and cabochon mountings; Pendants & charms are ready-made focal pieces that hang (metal charms, carved or drilled stone pendants) but not loose cabochons; Connectors are links with a loop or hole at each end; Bails are pinch and pendant bails; Chain is chain sold by length; Findings are the small hardware: jump rings, clasps, crimps, wire guards, spacers.`;

export function normalizeCategory(raw: string): string {
  const key = raw.trim().toLowerCase();
  const exact = CATEGORIES.find((c) => c.toLowerCase() === key);
  if (exact) return exact;
  return CATEGORY_SYNONYMS[key] ?? CATEGORY_SYNONYMS[key.replace(/s$/, "")] ?? "Other";
}

/** The category a component shape belongs in, for rows created from a
 * visual alone (the photo import): bead shapes are Beads, and components
 * not covered here (jump rings, clasps) are Findings. */
export function categoryForShape(shape: BeadVisual["shape"]): string {
  switch (shape) {
    case "cabochon":
      return "Cabochons";
    case "bezel":
      return "Bezel settings";
    case "bail":
      return "Bails";
    case "connector":
    case "figure-eight":
      return "Connectors";
    case "chain":
      return "Chain";
    case "pendant":
    case "triangle":
      return "Pendants & charms";
    default:
      return (BEAD_SHAPES as readonly string[]).includes(shape) ? "Beads" : "Findings";
  }
}
