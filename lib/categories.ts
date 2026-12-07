import { CATEGORIES } from "./types";

// The model occasionally invents a category ("Chain", "Bezel"); one bad
// value must not sink a 30-line receipt, so category is free text in the AI
// routes' schemas and normalized here instead of enum-validated. Exact (case-
// insensitive) matches map to CATEGORIES; these synonyms cover the rest.
const CATEGORY_SYNONYMS: Record<string, string> = {
  bead: "Beads",
  cabochon: "Cabochons",
  finding: "Findings",
  chain: "Findings",
  clasp: "Findings",
  setting: "Findings",
  bezel: "Findings",
  blank: "Findings",
  mounting: "Findings",
  bail: "Findings",
  charm: "Findings",
  cord: "Stringing",
  thread: "Stringing",
  tool: "Tools",
};

export function normalizeCategory(raw: string): string {
  const key = raw.trim().toLowerCase();
  const exact = CATEGORIES.find((c) => c.toLowerCase() === key);
  if (exact) return exact;
  return CATEGORY_SYNONYMS[key] ?? CATEGORY_SYNONYMS[key.replace(/s$/, "")] ?? "Other";
}
