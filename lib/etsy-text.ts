// Etsy's rules for listing text, with no server-only imports, so both the
// routes (publish, update) and the browser (the update preview, GRA-59) clean
// text the same way. What the preview shows is then what a route sends.

// Etsy's character rules (from the createDraftListing reference). Cleaning
// here beats a 400 for a stray emoji or slash in generated text.
export function cleanTitle(title: string): string {
  let t = title.replace(/[^\p{L}\p{Nd}\p{P}\p{Sm}\p{Zs}™©®]/gu, " ");
  // %, :, & and + may each appear only once; later ampersands become "and".
  for (const ch of ["%", ":", "&", "+"]) {
    const first = t.indexOf(ch);
    if (first === -1) continue;
    const tail = t.slice(first + 1).split(ch).join(ch === "&" ? "and" : "");
    t = t.slice(0, first + 1) + tail;
  }
  return t.replace(/\s+/g, " ").trim().slice(0, 140);
}

export function cleanList(items: string[], invalid: RegExp, maxLen: number, maxCount: number): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of items) {
    // Stripped characters become spaces so "boho/gift" stays two words.
    let item = raw.replace(invalid, " ").replace(/\s+/g, " ").trim();
    if (item.length > maxLen) {
      // Cut at a word boundary rather than mid-word when there is one.
      const cut = item.slice(0, maxLen + 1).lastIndexOf(" ");
      item = (cut > 0 ? item.slice(0, cut) : item.slice(0, maxLen)).trim();
    }
    const key = item.toLowerCase();
    if (!item || seen.has(key)) continue;
    seen.add(key);
    out.push(item);
    if (out.length === maxCount) break;
  }
  return out;
}

/** cleanList arguments for Etsy's tags: allowed characters, 20 long, 13 at most. */
export const TAG_RULES = [/[^\p{L}\p{Nd}\p{Zs}\-'™©®]/gu, 20, 13] as const;
/** cleanList arguments for Etsy's materials: 45 long, 13 at most. */
export const MATERIAL_RULES = [/[^\p{L}\p{Nd}\p{Zs}]/gu, 45, 13] as const;

/** A design's tags as Etsy will store them. */
export const cleanTags = (tags: string[]) => cleanList(tags, ...TAG_RULES);
/** A design's materials as Etsy will store them. */
export const cleanMaterials = (materials: string[]) => cleanList(materials, ...MATERIAL_RULES);
