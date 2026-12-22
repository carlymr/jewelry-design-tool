import { z } from "zod";

// Render-ready visual spec for a bead, generated once by Claude (from the
// receipt's product photos, a user-uploaded close-up, or the material name)
// and stored in materials.visual. BeadSwatch renders it; the three API
// routes (process-receipt, generate-visuals, analyze-photo) share this
// schema so specs are identical regardless of provenance.

export const COLOR_FAMILIES = [
  "red",
  "orange",
  "yellow",
  "green",
  "blue",
  "purple",
  "pink",
  "brown",
  "black",
  "white",
  "gray",
  "gold",
  "silver",
  "clear",
  "multicolor",
] as const;

export type ColorFamily = (typeof COLOR_FAMILIES)[number];

export const BEAD_SHAPES = [
  "round",
  "rondelle",
  "bicone",
  "tube",
  "cube",
  "octagon",
  "oval",
  "teardrop",
  "chip",
  "heishi",
  "seed",
  "nugget",
  "flower",
  "arrow",
] as const;

// Non-bead components that can sit on a strand. Rendered with dedicated
// SVG treatments in BeadSwatch (link chains, wire outlines) rather than the
// filled-silhouette pipeline beads use.
export const COMPONENT_SHAPES = [
  "chain",
  "jump-ring",
  "lobster-clasp",
  "toggle-clasp",
  "hook-clasp",
  "spring-ring-clasp",
  "connector",
  "figure-eight",
  "triangle",
  "cabochon",
  "bezel",
  "bail",
  "pendant",
] as const;

export const VISUAL_SHAPES = [...BEAD_SHAPES, ...COMPONENT_SHAPES] as const;

// How a focal piece (cabochon, bezel setting, ready-made pendant) attaches:
// stored as `drill`, since for stones it is where the hole is. It decides
// whether the piece hangs (from a ring, a placeholder for missing hardware,
// or straight from the wire) or links inline, and how much string it takes.
export const DRILL_TYPES = ["none", "front-back", "top", "center", "both-ends"] as const;
export type DrillType = (typeof DRILL_TYPES)[number];

/** Shapes that hang from the strand (or link into it) and so carry an
 * attachment (`drill`) and a turn. */
export const HANGING_SHAPES: ReadonlySet<string> = new Set(["cabochon", "bezel", "pendant"]);
export const hangs = (v: { shape: string } | null | undefined) => !!v && HANGING_SHAPES.has(v.shape);

/** Whether a shape is a bead (`BEAD_SHAPES`), as against a component. */
export const isBead = (v: { shape: string } | null | undefined) =>
  !!v && (BEAD_SHAPES as readonly string[]).includes(v.shape);

/** Shapes that record where they are drilled (`drill`): the hanging shapes,
 * and beads, which are either drilled through or top-drilled. */
export const carriesDrill = (v: { shape: string } | null | undefined) => hangs(v) || isBead(v);

/** The drill choices a bead offers. A top-drilled bead (a briolette or drop,
 * its hole across the top) hangs below the string like a pendant on the wire;
 * any other strings through its hole. */
export const BEAD_DRILL_OPTIONS: { value: DrillType; label: string }[] = [
  { value: "center", label: "Drilled through (strings inline; turn it if drilled across the width)" },
  { value: "top", label: "Top-drilled (hangs from the string)" },
];

/** The attachment choices each hanging shape offers, in menu order, with
 * their wording for that shape. */
export const ATTACHMENT_OPTIONS: Record<string, { value: DrillType; label: string }[]> = {
  cabochon: [
    { value: "none", label: "Undrilled (needs a setting or bail)" },
    { value: "front-back", label: "Front-to-back near the top (pinch bail)" },
    { value: "top", label: "Side-drilled across the top (hangs from the wire)" },
    { value: "center", label: "Drilled through (strings inline; turn it if drilled across the width)" },
    { value: "both-ends", label: "Hole at each end (links inline, like a connector)" },
  ],
  bezel: [
    { value: "top", label: "Loop at the top (hangs from the wire)" },
    { value: "front-back", label: "Loop at the top (hangs from a jump ring)" },
    { value: "both-ends", label: "Loop at each end (links inline, like a connector)" },
    { value: "none", label: "No loop (needs a bail)" },
  ],
  pendant: [
    { value: "front-back", label: "Loop or hole at the top (hangs from a jump ring or bail)" },
    { value: "top", label: "Side-drilled across the top (hangs from the wire)" },
    { value: "both-ends", label: "Loop or hole at each end (links inline, like a connector)" },
    { value: "center", label: "Drilled through (strings inline; turn it if drilled across the width)" },
    { value: "none", label: "No loop or hole (needs a bail)" },
  ],
};

/** What an unrecorded attachment means for each shape: a cabochon from a
 * stone shop is undrilled unless something says otherwise, a bezel setting
 * hangs from its own loop, and a charm or pendant comes with a loop. */
export const DEFAULT_ATTACHMENT: Record<string, DrillType> = {
  cabochon: "none",
  bezel: "top",
  pendant: "front-back",
  // Teardrop beads are almost always drilled across the point, so they dangle.
  teardrop: "top",
};

/** The drill or attachment choices a shape offers, in menu order: none for a
 * shape that carries no drill. */
export function attachmentOptions(shape: string): { value: DrillType; label: string }[] {
  return ATTACHMENT_OPTIONS[shape] ?? (isBead({ shape }) ? BEAD_DRILL_OPTIONS : []);
}

/** What an unrecorded drill means for a shape (see DEFAULT_ATTACHMENT): a
 * bead other than a teardrop is drilled through. */
export function defaultAttachment(shape: string): DrillType {
  return DEFAULT_ATTACHMENT[shape] ?? (isBead({ shape }) ? "center" : "none");
}

/** A drill value kept only if the shape offers it, otherwise null: a value
 * left over from another shape (a bead that was a cabochon) reads as unset. */
export function drillFor(shape: string, drill: DrillType | null | undefined): DrillType | null {
  return drill && attachmentOptions(shape).some((o) => o.value === drill) ? drill : null;
}

/** The wording for a shape's attachment, as its menu shows it. */
export function attachmentLabel(shape: string, drill: DrillType | null | undefined): string {
  const offered = attachmentOptions(shape);
  const options = offered.length ? offered : ATTACHMENT_OPTIONS.cabochon;
  const value = drill ?? defaultAttachment(shape);
  return options.find((o) => o.value === value)?.label ?? options[0].label;
}

/** Cabochon wording, for surfaces that only ever show stones. */
export const DRILL_LABELS: Record<DrillType, string> = Object.fromEntries(
  ATTACHMENT_OPTIONS.cabochon.map((o) => [o.value, o.label])
) as Record<DrillType, string>;

// Face outline of a cabochon, the recess of a bezel setting, or the shape of
// a connector. Round vs oval is decided by the dimensions, so 'oval' covers
// both. Stalactite and trapiche slices get their own entries because their
// look is the outline plus a signature pattern (concentric rings / six radial
// spokes). The later entries (octagon onward) are mostly metal shapes.
export const CAB_OUTLINES = [
  "oval",
  "rectangle",
  "triangle",
  "pentagon",
  "hexagon",
  "teardrop",
  "marquise",
  "stalactite",
  "trapiche",
  "freeform",
  "octagon",
  "heart",
  "star",
  "leaf",
  "flower",
  "s-shape",
  "butterfly",
] as const;
export type CabOutline = (typeof CAB_OUTLINES)[number];
export const CAB_OUTLINE_LABELS: Record<CabOutline, string> = {
  oval: "Oval / round",
  rectangle: "Rectangle / square",
  triangle: "Triangle",
  pentagon: "Pentagon",
  hexagon: "Hexagon",
  teardrop: "Teardrop / pear",
  marquise: "Marquise",
  stalactite: "Stalactite slice",
  trapiche: "Trapiche slice",
  freeform: "Freeform",
  octagon: "Octagon",
  heart: "Heart",
  star: "Star",
  leaf: "Leaf",
  flower: "Flower",
  "s-shape": "S-shape",
  butterfly: "Butterfly",
};

// How a chain's links look. Unset draws as cable.
export const CHAIN_STYLES = [
  "cable",
  "curb",
  "rolo",
  "box",
  "figaro",
  "rope",
  "snake",
  "ball",
  "figure-eight",
] as const;
export type ChainStyle = (typeof CHAIN_STYLES)[number];
export const CHAIN_STYLE_LABELS: Record<ChainStyle, string> = {
  cable: "Cable",
  curb: "Curb",
  rolo: "Rolo",
  box: "Box",
  figaro: "Figaro",
  rope: "Rope",
  snake: "Snake",
  ball: "Ball",
  "figure-eight": "Figure 8",
};
/** Shapes that carry an outline. */
export const OUTLINED_SHAPES: ReadonlySet<string> = new Set(["cabochon", "bezel", "connector", "pendant"]);
export const hasOutline = (v: { shape: string } | null | undefined) =>
  !!v && OUTLINED_SHAPES.has(v.shape);

// Which way up a straight-sided outline sits (GRA-91): a point at the top, or
// a flat side. It is a fact about the outline, not a turn: a hexagon's two
// ways are a sixth of a turn apart, which the quarter turns of `turn` can't
// reach, and the sizes stay top to bottom and side to side either way.
export const WAYS_UP = ["point", "flat"] as const;
export type WayUp = (typeof WAYS_UP)[number];

// How a bezel's recess sits in the piece, set apart from the piece's own
// shape and turn: a recess that is longer one way stands tall or lies across,
// and one with a point has it at the piece's top, bottom or a side. "Top" is
// the piece's own top, the x=0 end of its box (where its loop is once it
// hangs).
export const RECESS_SITS = ["tall", "across", "point-top", "point-bottom", "point-left", "point-right"] as const;
export type RecessSits = (typeof RECESS_SITS)[number];

/** The outlines that have a way up, and what an unset `way_up` means for
 * each. For a star "flat" is a point at the bottom; for a rectangle "point"
 * is a corner at the top, a diamond. */
export const DEFAULT_WAY_UP: Partial<Record<CabOutline, WayUp>> = {
  triangle: "point",
  pentagon: "point",
  hexagon: "point",
  star: "point",
  octagon: "flat",
  rectangle: "flat",
};

/** Outlines whose other way up is the same shape upside down: turning one end
 * for end swaps point and flat side. */
const ODD_OUTLINES: ReadonlySet<string> = new Set(["triangle", "pentagon", "star"]);

const otherWayUp = (w: WayUp): WayUp => (w === "point" ? "flat" : "point");

type Outlined = { shape: string; outline?: CabOutline | "" | null; recess_outline?: CabOutline | "" | null };

/** The straight-sided outline a piece's `way_up` describes, or null when it
 * has none. A bezel's is its outer shape (the recess's shape when the outer
 * one is unset, "same shape as the recess"); its recess has its own
 * (`recessWayUp`). */
export function pointedOutline(v: Outlined | null | undefined): CabOutline | null {
  if (!v || !hasOutline(v)) return null;
  const pointed = (o: CabOutline | "" | null | undefined) => (o && DEFAULT_WAY_UP[o] ? o : null);
  if (v.shape === "bezel") return pointed(v.outline || v.recess_outline);
  return pointed(v.outline);
}

/** Which way up a piece's outline sits, or null when it has no such outline.
 * Unset means the outline's default (DEFAULT_WAY_UP). */
export function wayUp(v: (Outlined & { way_up?: WayUp | "" | null }) | null | undefined): WayUp | null {
  const outline = pointedOutline(v);
  return outline ? v!.way_up || DEFAULT_WAY_UP[outline]! : null;
}

/** How a hanging-shape element attaches to the strand, from its `drill`
 * (unset means DEFAULT_ATTACHMENT for its shape): "bail" hangs from a ring,
 * "placeholder" from a dashed ring standing in for hardware it still needs
 * (so an unrecorded cabochon drill looks like "needs attention", not like a
 * confirmed hole), "wire" hangs with the wire through its top (a side drill,
 * or a bezel's own loop), "inline" links into the strand like a bead (drilled
 * through, or a hole or loop at each end). A top-drilled bead is "wire" too;
 * any other bead, and every component, is null: it strings as itself. */
export type PendantAttachment = "bail" | "placeholder" | "wire" | "inline";
export function pendantAttachment(
  v: BeadVisual | null | undefined
): PendantAttachment | null {
  if (!v) return null;
  if (isBead(v)) return (drillFor(v.shape, v.drill) ?? defaultAttachment(v.shape)) === "top" ? "wire" : null;
  if (!hangs(v)) return null;
  switch (v.drill ?? DEFAULT_ATTACHMENT[v.shape]) {
    case "center":
    case "both-ends":
      return "inline";
    case "top":
      return "wire";
    case "front-back":
      return "bail";
    default:
      return "placeholder";
  }
}

export const BeadVisualSchema = z.object({
  shape: z
    .enum(VISUAL_SHAPES)
    .describe(
      "Closest basic shape. Beads: use 'chip' or 'nugget' for irregular stones, 'octagon' for cornerless/faceted cubes, 'flower' for carved flower beads. Components: 'chain' for link chain, 'jump-ring' for plain rings, 'lobster-clasp' for lobster clasps, 'toggle-clasp' for toggle ring-and-bar clasps, 'hook-clasp' for S-hooks and hook-and-eye clasps, 'spring-ring-clasp' for spring ring clasps, 'connector' for links with a loop or hole at each end (spacer bars, flower and leaf connectors, open round or hexagon links; its outline says which), 'figure-eight' for infinity links and double-ring connectors, 'triangle' for triangle charms and open geometric connectors, 'cabochon' for flat-backed focal stones (drawn hanging as a pendant), 'pendant' for ready-made focal pieces that hang (metal charms, carved or drilled stone pendants; not loose cabochons), with outline for its shape, 'bezel' for pendant blanks / bezel settings / cabochon bases (length_mm and width_mm are the whole piece; the recess the stone fits goes in recess_length_mm and recess_width_mm), 'bail' for pinch bails and pendant bails."
    ),
  length_mm: z
    .number()
    .describe(
      "Size in mm along the stringing-hole axis — how far one element advances a strand. For an 8x4mm rondelle this is 4; for an 8mm round bead it is 8. A teardrop bead is the exception: its length_mm is always point to base (the larger number), wherever it is drilled. Sellers write 'AxB mm' in either order, so decide by shape, not position: rondelles, heishi, arrow (chevron) beads, flower beads and seed beads are drilled through their thin dimension, so length_mm is the SMALLER number (a '1x3mm arrow' is length 1, width 3); tubes and bicones are drilled lengthwise, so length_mm is the larger. For 'chain' always use 25.4: one placed element represents a 1-inch segment."
    ),
  width_mm: z
    .number()
    .describe(
      "Size in mm perpendicular to the hole axis (the visible diameter/height when strung). For an 8x4mm rondelle this is 8."
    ),
  color: z
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/)
    .describe('Dominant color as a 6-digit hex string, e.g. "#7a9bac"'),
  color_family: z
    .enum(COLOR_FAMILIES)
    .nullable()
    .describe(
      "General color family for search/filtering. Use gold/silver for metallics, multicolor for rainbow assortments."
    ),
  color_secondary: z
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/)
    .nullable()
    .describe(
      "Secondary 6-digit hex color for marbling, speckles, or banding; null for a uniform bead"
    ),
  finish: z
    .enum(["matte", "glossy", "metallic", "pearl", "transparent"])
    .describe("Surface finish. Gemstones are usually glossy; metals metallic."),
  pattern: z
    .enum(["solid", "marbled", "speckled", "banded"])
    .describe(
      "Color distribution. Jaspers/agates are often marbled or banded; most glass and metal is solid."
    ),
  faceted: z.boolean().describe("True if the bead surface is faceted rather than smooth"),
  drill: z
    .enum(DRILL_TYPES)
    .nullable()
    .describe(
      "Cabochons, bezel settings, pendants and beads (null for components). For a bead only two values apply: 'top' = top-drilled, a hole across the top so it dangles below the string (briolettes, drops, anything described as top drilled or side drilled at the top), and 'center' = drilled through so it strings inline; leave a bead null unless the listing or photo says which (a teardrop bead is then taken as top-drilled, any other bead as drilled through). For the others, how the piece attaches: 'none' = no hole or loop, needs a bezel setting or glue-on bail; 'front-back' = a hole through the face or a loop at the top, hangs from a pinch bail or jump ring; 'top' = side-drilled: a hole running side to side across the top edge, parallel to the face, so the wire passes straight through and the piece hangs below it (for a bezel setting: its own loop at the top, which the wire passes through); 'center' = drilled through the length (or across the middle), so it strings inline like a bead; 'both-ends' = a hole or loop at each end, so it links inline like a connector. Null when not stated: a cabochon is then taken as undrilled, a bezel as hanging from its own loop, and a pendant or charm as having a loop at the top."
    ),
  outline: z
    .enum(CAB_OUTLINES)
    .nullable()
    .describe(
      "Cabochons, bezel settings, connectors and pendants only (null for everything else). Face outline of the stone, the outer shape of a bezel setting, the shape of a pendant or charm, or of a connector's body (null for a plain bar with end loops): 'oval' covers round and oval (the dimensions decide), 'rectangle' covers square/cushion/bar, 'teardrop' covers pear, 'marquise' for pointed-both-ends navettes, 'stalactite' for stalactite/agate slices (lumpy outline with concentric rings), 'trapiche' for trapiche slices (round-to-hexagonal with six radial spokes), 'freeform' for irregular cuts; 'octagon', 'heart', 'star', 'leaf', 'flower', 's-shape' and 'butterfly' mostly for metal connectors and charms. Read it from a shape word in the name or the photo; null when unknown (drawn as oval)."
    ),
  recess_length_mm: z
    .number()
    .nullable()
    .describe(
      "Bezel settings only (null for everything else): the long side of the recess, the stone it fits, in mm. Always set it for a bezel; the listing's stated cabochon or blank size is the recess."
    ),
  recess_width_mm: z
    .number()
    .nullable()
    .describe(
      "Bezel settings only (null for everything else): the short side of the recess in mm (equal to recess_length_mm for a round recess)."
    ),
  recess_outline: z
    .enum(CAB_OUTLINES)
    .nullable()
    .describe(
      "Bezel settings only (null for everything else): the shape of the recess, from the same list as outline. The setting's own outline is its outer shape, which is often the same (a plain oval cup) but can differ (an oval recess in a flower or rose frame)."
    ),
  recess_way_up: z
    .enum(WAYS_UP)
    .nullable()
    .describe(
      "Bezel settings whose recess has straight sides (triangle, pentagon, hexagon, octagon, rectangle, star) inside a frame of a different shape; null for everything else. What the recess has at the piece's top as it hangs: 'point' or 'flat', as for way_up, which describes the frame. Set it only when a photo shows it; otherwise null."
    ),
  recess_sits: z
    .enum(RECESS_SITS)
    .nullable()
    .describe(
      "Bezel settings only (null for everything else): how the recess sits in the piece as it hangs, when a photo shows it. For an oval, rectangle or other recess that is longer one way: 'tall' = its long side runs top to bottom, 'across' = side to side. For a teardrop, heart or leaf recess: where its point is, 'point-top', 'point-bottom', 'point-left' or 'point-right'. Null when not seen."
    ),
  chain_style: z
    .enum(CHAIN_STYLES)
    .nullable()
    .describe(
      "Chain only (null for everything else). The link style named in the listing: cable (plain oval links), curb (flattened twisted links), rolo (round links), box, figaro (long and short links), rope (twisted), snake (smooth flexible tube), ball (bead chain), figure-eight. Null when not stated."
    ),
  way_up: z
    .enum(WAYS_UP)
    .nullable()
    .describe(
      "Cabochons, bezel settings, pendants and connectors whose outline has straight sides (triangle, pentagon, hexagon, octagon, rectangle, star); null for everything else. What is at the top as the piece hangs: 'point' = a point or corner at the top, 'flat' = a flat side at the top (for a star, 'flat' = a point at the bottom). A square or rectangle hung from a corner (the name says diamond, rhombus or kite) is outline 'rectangle' with way_up 'point'. For a connector it is what the two loops are on. Set it only when a photo shows it or the name says it; otherwise null (a triangle, pentagon, hexagon or star is then drawn point up, an octagon or rectangle flat side up)."
    ),
  turn: z
    .number()
    .nullable()
    .describe(
      "Beads, cabochons, bezel settings and pendants (null for components). Degrees the piece is turned clockwise on the strand, in steps of 90: 0, 90, 180 or 270. Null means 90 (length up and down) for a piece that hangs (a top-drilled bead included), 0 (length along the string) for one that strings inline. Leave null; the owner sets it."
    ),
});

export type BeadVisual = z.infer<typeof BeadVisualSchema>;

export type StoneTurn = 0 | 90 | 180 | 270;

/** Degrees a hanging-shape piece is turned clockwise on the strand, from
 * its drawing with the length running along the string. Unset means 90 for a
 * piece that hangs (length up and down, as cabochons have always hung) and 0
 * for one that strings inline (length along the string, drilled through the
 * length). `hanging` overrides the attachment: a stone set in a bezel or put
 * on a bail hangs whatever its drill. An inline piece turned 90° or 270° has
 * its width along the string: drilled across the width, the point of a
 * teardrop or leaf down or up. */
export function stoneTurn(visual: BeadVisual, hanging?: boolean): StoneTurn {
  if (typeof visual.turn !== "number") {
    return (hanging ?? hangsBelow(visual)) ? 90 : 0;
  }
  const quarters = Math.round(visual.turn / 90);
  return (((quarters % 4) + 4) % 4) * 90 as StoneTurn;
}

/** Shapes that can be turned on the string (`visual.turn`): the hanging
 * shapes and every bead, so a teardrop, leaf or arrow can point any way and
 * a bead drilled across its width shows that. Components keep their drawn
 * orientation. */
export const turns = (v: { shape: string } | null | undefined) => hangs(v) || isBead(v);

/** Whether a piece hangs below the string (from a bail, the wire or a
 * placeholder) rather than stringing inline. Of the beads, only a top-drilled
 * one does. */
export const hangsBelow = (v: BeadVisual) => {
  const attachment = pendantAttachment(v);
  return attachment !== null && attachment !== "inline";
};

/** Diameter (mm) of each end loop of a bezel connector (a bezel with a loop
 * at each end), 0 for anything else. The loops sit outside the frame, so the
 * piece takes its length plus two loops on the string. */
export function connectorLoopMm(v: BeadVisual | null | undefined): number {
  if (!v || v.shape !== "bezel" || v.drill !== "both-ends") return 0;
  return Math.min(3, Math.max(1.5, Math.min(v.length_mm, v.width_mm) * 0.15));
}

/** Whether a piece is drawn turned by `stoneTurn`: every turnable shape,
 * whether it hangs below the string or strings inline. (`setting` is kept for
 * callers that pass a bezel; a set stone hangs, which `stoneTurn` is told.) */
export function turnsOnString(visual: BeadVisual, _setting?: unknown): boolean {
  return turns(visual);
}

/** The turn of a piece that strings inline (a bead, or a stone or pendant
 * drilled through or with a hole at each end), and 0 for anything else,
 * including pieces that hang below the string. At 90° or 270° its width runs
 * along the string. */
export function inlineTurn(visual: BeadVisual | null | undefined): StoneTurn {
  return visual && turns(visual) && !hangsBelow(visual) ? stoneTurn(visual, false) : 0;
}

/** Shapes drilled through their thin dimension — discs and chevrons that
 * stack face to face on the wire — so `length_mm` (along the hole) can never
 * be the larger number. Deliberately only the unambiguous cases: a tube or
 * bicone is usually drilled lengthwise but a flat bar can be drilled across,
 * and a teardrop hangs or strings depending on where the hole is. */
export const HOLE_THROUGH_THIN_AXIS: ReadonlySet<BeadVisual["shape"]> = new Set<
  BeadVisual["shape"]
>(["rondelle", "heishi", "arrow", "flower", "seed"]);

/** Fix a model-generated visual whose "AxB" size landed on the wrong axes
 * (GRA-47): sellers write the two numbers in either order, so for shapes
 * where the hole provably runs through the thin dimension the smaller one
 * is forced along the strand. Applied to every visual the AI routes return;
 * never to a size the owner typed, which is taken as given. */
export function normalizeOrientation<V extends BeadVisual>(visual: V): V {
  if (HOLE_THROUGH_THIN_AXIS.has(visual.shape) && visual.length_mm > visual.width_mm) {
    return { ...visual, length_mm: visual.width_mm, width_mm: visual.length_mm };
  }
  return normalizeBezel(visual);
}

/** Wall a bezel setting is drawn with when its outer size isn't known: a
 * little over a tenth of the recess's short side, at least 1 mm and at most
 * 0.3 of it. */
export const bezelRimMm = (recessLong: number, recessShort: number) => {
  const short = Math.min(recessLong, recessShort);
  return Math.min(Math.max(1, short * 0.12), short * 0.3);
};

/** A bezel setting's recess: the stone it fits. Rows saved before the
 * recess had its own fields stored it as the size and outline, so that is
 * the fallback (see normalizeBezel). */
export function recessOf(v: BeadVisual): { length_mm: number; width_mm: number; outline: CabOutline | null } {
  if (v.recess_length_mm && v.recess_width_mm) {
    return { length_mm: v.recess_length_mm, width_mm: v.recess_width_mm, outline: v.recess_outline ?? v.outline ?? null };
  }
  return { length_mm: v.length_mm, width_mm: v.width_mm, outline: v.outline ?? null };
}

/** A bezel visual in its current form: `length_mm`/`width_mm`/`outline` the
 * whole piece and `recess_*` the recess. A bezel saved before the recess had
 * its own fields stored the recess as its size; that becomes the recess, and
 * the outer size is the recess plus the wall it has always been drawn with
 * (`bezelRimMm`). An outer size no bigger than the recess on an axis is
 * widened the same way. Anything but a bezel comes back unchanged. */
export function normalizeBezel<V extends BeadVisual>(v: V): V {
  if (v.shape !== "bezel") return v;
  const legacy = !(v.recess_length_mm && v.recess_width_mm);
  const recess = recessOf(v);
  const rim = bezelRimMm(recess.length_mm, recess.width_mm);
  // The outer size is compared axis to axis with the recess turned to match.
  const outerLengthwise = v.length_mm >= v.width_mm;
  const recessLengthwise = recess.length_mm >= recess.width_mm;
  const [rl, rw] =
    outerLengthwise === recessLengthwise
      ? [recess.length_mm, recess.width_mm]
      : [recess.width_mm, recess.length_mm];
  const length_mm = legacy || v.length_mm <= rl ? rl + 2 * rim : v.length_mm;
  const width_mm = legacy || v.width_mm <= rw ? rw + 2 * rim : v.width_mm;
  return {
    ...v,
    length_mm: Math.round(length_mm * 10) / 10,
    width_mm: Math.round(width_mm * 10) / 10,
    outline: legacy ? recess.outline : v.outline ?? null,
    recess_length_mm: recess.length_mm,
    recess_width_mm: recess.width_mm,
    recess_outline: recess.outline,
  };
}

/** Recess outlines with a point at one end, and whether the drawn outline
 * (`outlinePath`) has that point at the top (x=0) or the bottom. */
const RECESS_POINT_AT_TOP: Partial<Record<CabOutline, boolean>> = { teardrop: true, heart: false, leaf: false };

/** What kind of choice a recess of this outline has in how it sits: "point"
 * (where its point is), "sides" (tall or across, for a shape that looks the
 * same end for end), or none (a triangle, pentagon or star: its recess way up
 * says it all). */
export function recessSitsClass(outline: CabOutline | "" | null | undefined): "point" | "sides" | null {
  const o = outline || "oval";
  if (RECESS_POINT_AT_TOP[o] !== undefined) return "point";
  return ODD_OUTLINES.has(o) ? null : "sides";
}

type RecessSource = {
  shape: string;
  length_mm: number;
  width_mm: number;
  outline?: CabOutline | "" | null;
  way_up?: WayUp | "" | null;
  recess_outline?: CabOutline | "" | null;
  recess_way_up?: WayUp | "" | null;
  recess_sits?: RecessSits | "" | null;
};

/** What a bezel's recess has at the piece's top, or null when its outline has
 * no straight sides. A plain cup (outer shape unset) has one way up for both;
 * a recess never given its own follows the piece's, as it always did. */
export function recessWayUp(v: RecessSource): WayUp | null {
  const outline = v.recess_outline || v.outline;
  if (!outline || !DEFAULT_WAY_UP[outline]) return null;
  return (v.outline ? v.recess_way_up || v.way_up : v.way_up) || DEFAULT_WAY_UP[outline]!;
}

/** How a bezel's recess sits (see RECESS_SITS), with what an unset
 * `recess_sits` has always meant: a recess longer one way lies along the
 * piece's longer side, and a pointed one is drawn the way its outline is
 * (a teardrop point up, a heart or leaf point down). Null when the outline
 * has no such choice. `recess` is its size. */
export function recessSits(v: RecessSource, recess: { length_mm: number; width_mm: number }): RecessSits | null {
  const cls = recessSitsClass(v.recess_outline || v.outline);
  if (cls === "point") {
    if (v.recess_sits && v.recess_sits.startsWith("point-")) return v.recess_sits;
    return RECESS_POINT_AT_TOP[(v.recess_outline || v.outline) as CabOutline] ? "point-top" : "point-bottom";
  }
  if (cls === "sides") {
    if (v.recess_sits === "tall" || v.recess_sits === "across") return v.recess_sits;
    return v.length_mm >= v.width_mm ? "tall" : "across";
  }
  return null;
}

/** Where a bezel's recess is drawn in the piece's own box: an outline of
 * `length_mm` × `width_mm` with way up `way`, centred and turned `rot`
 * degrees clockwise. Take a normalized bezel (`normalizeBezel`). */
export function recessPlacement(bezel: BeadVisual): {
  outline: CabOutline | null;
  length_mm: number;
  width_mm: number;
  rot: StoneTurn;
  way: WayUp | null;
} {
  const recess = recessOf(bezel);
  const cls = recessSitsClass(recess.outline);
  const sits = recessSits(bezel, recess);
  let { length_mm, width_mm } = recess;
  let rot: StoneTurn = 0;
  if (cls === "sides") {
    // Drawn long side along x, then laid across if that is how it sits.
    [length_mm, width_mm] = [Math.max(length_mm, width_mm), Math.min(length_mm, width_mm)];
    rot = sits === "across" ? 90 : 0;
  } else if (cls === "point") {
    // From where the outline's point is drawn to where it should be.
    const quarters = { "point-top": 0, "point-right": 1, "point-bottom": 2, "point-left": 3 }[
      sits as "point-top" | "point-right" | "point-bottom" | "point-left"
    ];
    const drawn = RECESS_POINT_AT_TOP[recess.outline as CabOutline] ? 0 : 2;
    rot = ((((quarters - drawn) % 4) + 4) % 4) * 90 as StoneTurn;
  } else if (recess.length_mm >= recess.width_mm !== bezel.length_mm >= bezel.width_mm) {
    // A triangle, pentagon or star recess: fitted to the piece's longer side.
    [length_mm, width_mm] = [width_mm, length_mm];
  }
  return { outline: recess.outline, length_mm, width_mm, rot, way: turnedWay(recess.outline, recessWayUp(bezel), rot) };
}

/** The way up to draw an outline with so that, once turned `rot`, it shows
 * `way` at the top: a hexagon on its side shows the other one. */
function turnedWay(outline: CabOutline | null, way: WayUp | null, rot: number): WayUp | null {
  return way && outline === "hexagon" && rot % 180 !== 0 ? otherWayUp(way) : way;
}

/** How a stone sits in a bezel's recess, in the piece's own box: turned `rot`
 * degrees clockwise about the centre, drawn with way up `way`. The stone
 * follows the recess: long side along its long side, point where its point
 * is. Take a normalized bezel. */
export function stoneInRecess(bezel: BeadVisual, stone: BeadVisual): { rot: StoneTurn; way: WayUp | null } {
  const place = recessPlacement(bezel);
  const extra = stone.length_mm >= stone.width_mm === place.length_mm >= place.width_mm ? 0 : 90;
  const rot = ((place.rot + extra) % 360) as StoneTurn;
  return { rot, way: turnedWay(place.outline, recessWayUp(bezel), rot) };
}

/** The Recess sits setting for a bezel: its choices, worded by where things
 * are in the piece, or null when the recess looks the same every way. A
 * bezel connector lies along the string, so its ends are its two loops. */
export function recessSitsSetting(v: RecessSource & { drill?: DrillType | null | "" }, recess: {
  length_mm: number;
  width_mm: number;
}): { value: RecessSits; options: { value: RecessSits; label: string }[] } | null {
  const cls = recessSitsClass(v.recess_outline || v.outline);
  const value = recessSits(v, recess);
  if (!cls || !value) return null;
  const link = v.drill === "both-ends";
  if (cls === "sides") {
    const [long, short] = [Math.max(recess.length_mm, recess.width_mm), Math.min(recess.length_mm, recess.width_mm)];
    // A round or square recess sits the same either way.
    if (!(long > 0) || !(short > 0) || long / short < 1.05) return null;
    return {
      value,
      options: link
        ? [
            { value: "tall", label: "Runs from loop to loop" },
            { value: "across", label: "Lies across, between the loops" },
          ]
        : [
            { value: "tall", label: "Stands tall in the piece (long side up and down)" },
            { value: "across", label: "Lies across the piece (long side from side to side)" },
          ],
    };
  }
  return {
    value,
    options: link
      ? [
          { value: "point-top", label: "Point toward the left loop" },
          { value: "point-bottom", label: "Point toward the right loop" },
          { value: "point-right", label: "Point up" },
          { value: "point-left", label: "Point down" },
        ]
      : [
          { value: "point-top", label: "Point at the top" },
          { value: "point-bottom", label: "Point at the bottom" },
          { value: "point-left", label: "Point to the left" },
          { value: "point-right", label: "Point to the right" },
        ],
  };
}

/** The recess's own Which way up setting: offered when the recess has
 * straight sides and the piece around it has a shape of its own (a plain cup
 * has one way up for both). Worded like the piece's. */
export function recessWayUpSetting(v: RecessSource & { drill?: DrillType | null | ""; turn?: number | null }) {
  if (v.shape !== "bezel" || !v.outline) return null;
  return wayUpSetting({ shape: "bezel", outline: v.recess_outline, drill: v.drill, turn: v.turn });
}

/** A millimeter value trimmed for display: 25.4 stays, 4.0 reads "4". */
export const fmtMm = (n: number) => String(Number(n.toFixed(2)));

/** Human-readable size, "4 × 2 mm" (across × along the strand for beads, so it
 * reads like a seller's listing; long × short for pendants, where the long
 * axis hangs). Cabochons and bezels store the long face dimension in
 * `length_mm`, so the two orders coincide with "bigger number first". */
export function formatSizeMm(visual: BeadVisual | null | undefined): string | null {
  if (!visual) return null;
  const fmt = fmtMm;
  if (visual.shape === "chain") return `${fmt(visual.width_mm)} mm links, 1" per element`;
  if (visual.shape === "bezel") {
    const r = recessOf(visual);
    const pair = (a: number, b: number) => (a === b ? `${fmt(a)} mm` : `${fmt(Math.max(a, b))} × ${fmt(Math.min(a, b))} mm`);
    return `fits ${pair(r.length_mm, r.width_mm)}, ${pair(visual.length_mm, visual.width_mm)} overall`;
  }
  if (visual.length_mm === visual.width_mm) return `${fmt(visual.width_mm)} mm`;
  if (hasOutline(visual)) return `${fmt(visual.length_mm)} × ${fmt(visual.width_mm)} mm`;
  return `${fmt(visual.width_mm)} × ${fmt(visual.length_mm)} mm`;
}

function hexToHsl(hex: string): [number, number, number] {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return [0, 0, 0.5];
  const n = parseInt(m[1], 16);
  const r = ((n >> 16) & 255) / 255;
  const g = ((n >> 8) & 255) / 255;
  const b = (n & 255) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h: number;
  if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) / 6;
  else if (max === g) h = ((b - r) / d + 2) / 6;
  else h = ((r - g) / d + 4) / 6;
  return [h * 360, s, l];
}

/** Size buckets for filtering, keyed on the element's visible width. The
 * split above 8mm keeps focal pieces (cabochons, chain segments) out of the
 * bucket ordinary large beads live in. */
export const SIZE_BUCKETS = [
  { key: "xs", label: "< 4mm", min: 0, max: 4 },
  { key: "s", label: "4–6mm", min: 4, max: 6 },
  { key: "m", label: "6–8mm", min: 6, max: 8 },
  { key: "l", label: "8–15mm", min: 8, max: 15 },
  { key: "xl", label: "15mm +", min: 15, max: Infinity },
] as const;

export function sizeBucketOf(visual: BeadVisual | null | undefined): string | null {
  if (!visual) return null;
  const size = Math.max(visual.width_mm, visual.length_mm);
  const bucket = SIZE_BUCKETS.find((b) => size >= b.min && size < b.max);
  return bucket?.key ?? null;
}

/**
 * Color family for filtering. Newer visuals carry it from generation; older
 * ones (stored before the field existed) fall back to deriving it from the
 * hex color and finish.
 */
export function colorFamilyOf(visual: BeadVisual | null | undefined): ColorFamily | null {
  if (!visual) return null;
  if (visual.color_family) return visual.color_family;
  const [h, s, l] = hexToHsl(visual.color);
  if (visual.finish === "metallic") {
    if (h >= 25 && h <= 60 && s > 0.2) return "gold";
    if (s < 0.2) return "silver";
  }
  if (l < 0.12) return "black";
  if (l > 0.92 && s < 0.15) return "white";
  // HSL saturation runs high near white (an off-white reads as 30% saturated),
  // so pale colors are judged by chroma: how far apart the channels really are.
  const chroma = s * (1 - Math.abs(2 * l - 1));
  if (l > 0.8 && chroma < 0.14) return "white";
  if (s < 0.12 || chroma < 0.08) return "gray";
  if (h < 15 || h >= 345) return l < 0.3 ? "brown" : "red";
  if (h < 45) return l < 0.45 ? "brown" : "orange";
  if (h < 68) return "yellow";
  if (h < 165) return "green";
  if (h < 255) return "blue";
  if (h < 300) return "purple";
  return "pink";
}

/** A plain visual for a shape the owner describes by hand, or a bare starting
 * point for a catalog finding: solid, glossy, undrilled. Finish, pattern and
 * drill are refined later in the material's detail view. */
export function plainVisual(opts: {
  shape: BeadVisual["shape"];
  lengthMm: number;
  widthMm: number;
  color: string;
}): BeadVisual {
  return {
    shape: opts.shape,
    length_mm: opts.lengthMm,
    width_mm: opts.widthMm,
    color: opts.color,
    color_family: null,
    color_secondary: null,
    finish: "glossy",
    pattern: "solid",
    faceted: false,
    drill: null,
    outline: opts.shape === "cabochon" ? "oval" : null,
    recess_length_mm: null,
    recess_width_mm: null,
    recess_outline: null,
    recess_way_up: null,
    recess_sits: null,
    chain_style: null,
    way_up: null,
    turn: null,
  };
}

// ---------------------------------------------------------------------------
// Where the hole is (GRA-90). The owner sees one Hole setting, named by a
// place on the shape, and sizes named by the shape; underneath, both are the
// stored `drill` and `turn`. Bezel settings keep their own attachment and
// turn controls.

/** How much a shape tells its ends apart: a teardrop has a point and a round
 * end; a directional outline (heart, leaf…) has a top and a bottom as it is
 * normally worn; a triangle or pentagon ("polygon") has a point and a flat
 * side, and which is at the top is its `way_up`, not a turn; anything else is
 * symmetric, and only how it sits tells its two sizes apart. */
export type ShapeClass = "teardrop" | "directional" | "polygon" | "symmetric";
const DIRECTIONAL_OUTLINES: ReadonlySet<string> = new Set(["heart", "leaf", "freeform", "s-shape", "butterfly"]);
const POLYGON_OUTLINES: ReadonlySet<string> = new Set(["triangle", "pentagon"]);
export function shapeClass(v: { shape: string; outline?: string | null }): ShapeClass {
  if (v.shape === "teardrop") return "teardrop";
  if (v.shape === "cabochon" || v.shape === "pendant") {
    if (v.outline === "teardrop") return "teardrop";
    if (v.outline && DIRECTIONAL_OUTLINES.has(v.outline)) return "directional";
    if (v.outline && POLYGON_OUTLINES.has(v.outline)) return "polygon";
  }
  return "symmetric";
}

/** A connector whose outline has a top (a butterfly, heart, leaf, teardrop…),
 * so where its two loops are is a real choice: at the shape's top and bottom,
 * or one at each side. A symmetric one just swaps its two sizes. */
export const connectorHasTop = (v: { shape: string; outline?: string | null } | null | undefined) =>
  !!v &&
  v.shape === "connector" &&
  !!v.outline &&
  (v.outline === "teardrop" || DIRECTIONAL_OUTLINES.has(v.outline) || POLYGON_OUTLINES.has(v.outline));

/** Whether a connector is strung upright: a loop at each side of its shape,
 * the shape's top up, rather than a loop at its top and one at its bottom
 * with the shape lying along the string. Stored as a quarter turn; unset
 * means upright for a butterfly (its loops are on its wings) and lying for
 * the rest. */
export function connectorUpright(v: { shape: string; outline?: string | null; turn?: number | null } | null | undefined): boolean {
  if (!v || !connectorHasTop(v)) return false;
  if (typeof v.turn !== "number") return v.outline === "butterfly";
  return Math.round(v.turn / 90) % 2 !== 0;
}

/** Whether a piece looks different reversed along the string, so its
 * placement's Flip shows: a teardrop, a one-way outline, a chevron. */
export const looksOneWay = (v: { shape: string; outline?: string | null } | null | undefined) =>
  !!v && (v.shape === "arrow" || shapeClass(v) !== "symmetric" || connectorHasTop(v));

/** Shapes described by the Hole setting: beads, cabochons and pendants. */
export const hasHoleSetting = (v: { shape: string } | null | undefined) =>
  !!v && (isBead(v) || v.shape === "cabochon" || v.shape === "pendant");

/** Whether a drill value hangs the piece below the string. */
export const drillHangs = (drill: DrillType) => drill !== "center" && drill !== "both-ends";

/** One choice in the Hole menu. `turn` is what the choice fixes; null leaves
 * the turn alone (a symmetric shape's sizes say which way it sits, and an
 * undrilled piece has its own Hangs from setting). */
export interface HoleOption {
  key: string;
  label: string;
  drill: DrillType;
  turn: StoneTurn | null;
}

/** The Hole menu for a shape, in menu order, worded by the shape's own
 * features. */
export function holeOptions(v: { shape: string; outline?: string | null }): HoleOption[] {
  if (!hasHoleSetting(v)) return [];
  const bead = isBead(v);
  const hole = v.shape === "pendant" ? "hole or loop" : "hole";
  const Hole = v.shape === "pendant" ? "Hole or loop" : "Hole";
  const cls = shapeClass(v);
  const opt = (drill: DrillType, turn: StoneTurn | null, label: string): HoleOption => ({
    key: `${drill}:${turn ?? ""}`,
    label,
    drill,
    turn,
  });
  if (cls === "symmetric") {
    const through = opt("center", null, "Strung through (the string runs through it)");
    const top = opt("top", null, "Across the top (hangs from the string)");
    if (bead) return [through, top];
    return [
      opt("none", null, `No ${hole} (needs a bezel or bail)`),
      top,
      opt("front-back", null, `${Hole} front to back at the top (hangs from a ring or bail)`),
      through,
      opt("both-ends", null, `A ${hole} at each end (links in like a connector)`),
    ];
  }
  if (cls === "polygon") {
    // Which end is up is the Which way up setting, so every choice here is
    // upright or lying, never upside down.
    return [
      opt("none", 90, `No ${hole} (needs a bezel or bail)`),
      opt("top", 90, "Across the top (hangs from the string)"),
      opt("front-back", 90, `${Hole} front to back at the top (hangs from a ring or bail)`),
      opt("center", 0, "Point to flat side (lies along the string)"),
      opt("center", 90, "Side to side through the middle (upright on the string)"),
      opt("both-ends", 0, `A ${hole} at each end (links in like a connector)`),
    ];
  }
  const [a, b, through] =
    cls === "teardrop"
      ? ["the point", "the round end", "Point to round end"]
      : ["the top", "the bottom", "Top to bottom"];
  const up = cls === "teardrop" ? "point up" : "upright";
  const down = cls === "teardrop" ? "point down" : "upside down";
  const acrossA = opt("top", 90, `Across ${a} (hangs from the string, ${up})`);
  const acrossB = opt("top", 270, `Across ${b} (hangs from the string, ${down})`);
  const lengthwise = opt("center", 0, `${through} (lies along the string)`);
  const middle = opt("center", 90, "Side to side through the middle (upright on the string)");
  if (bead) return [acrossA, lengthwise, middle, acrossB];
  return [
    opt("none", null, `No ${hole} (needs a bezel or bail)`),
    acrossA,
    opt("front-back", 90, `${Hole} front to back at ${a} (hangs from a ring or bail)`),
    lengthwise,
    middle,
    acrossB,
    opt("front-back", 270, `${Hole} front to back at ${b} (hangs ${down})`),
    opt("both-ends", 0, `A ${hole} at each end (links in like a connector)`),
  ];
}

/** The Hole choice a stored drill and turn amount to. A lying piece stored
 * turned end for end reads as lying (its direction is the placement's Flip
 * now), and an upright one as upright whichever end is up. */
export function holeOptionOf(v: {
  shape: string;
  outline?: string | null;
  drill?: DrillType | null | "";
  turn?: number | null;
}): HoleOption | null {
  const options = holeOptions(v);
  if (!options.length) return null;
  const drill = (isBead(v) ? drillFor(v.shape, v.drill || null) : v.drill || null) ?? defaultAttachment(v.shape);
  const same = options.filter((o) => o.drill === drill);
  if (same.length <= 1) return same[0] ?? null;
  const turn = draftTurn(v.turn, drillHangs(drill));
  return (
    same.find((o) => o.turn === turn) ??
    (drillHangs(drill) ? undefined : same.find((o) => o.turn === turn % 180)) ??
    same[0]
  );
}

/** A turn as stored, in quarter turns, or the default for how the piece sits. */
function draftTurn(turn: number | null | undefined, hanging: boolean): StoneTurn {
  if (typeof turn !== "number") return hanging ? 90 : 0;
  return ((((Math.round(turn / 90) % 4) + 4) % 4) * 90) as StoneTurn;
}

/** Which end an undrilled teardrop or directional piece hangs from: the
 * Hangs from choices, as turns. Empty for a symmetric shape, whose sizes say
 * which way it hangs, and for a triangle or pentagon, whose Which way up
 * setting does. */
export function hangsFromOptions(v: { shape: string; outline?: string | null }): { turn: StoneTurn; label: string }[] {
  const cls = shapeClass(v);
  if (cls === "symmetric" || cls === "polygon" || !hasHoleSetting(v)) return [];
  return cls === "teardrop"
    ? [
        { turn: 90, label: "The point" },
        { turn: 270, label: "The round end" },
        { turn: 0, label: "A side" },
      ]
    : [
        { turn: 90, label: "The top" },
        { turn: 270, label: "The bottom (upside down)" },
        { turn: 0, label: "A side" },
      ];
}

/** The Which way up setting for a piece whose outline has straight sides, or
 * null when it has none to offer. Worded by what is seen: at the top for a
 * piece that hangs or stands upright on the string, at each end for one lying
 * along it (where a triangle or pentagon has nothing to choose: its direction
 * is the placement's Flip). */
export function wayUpSetting(v: {
  shape: string;
  outline?: CabOutline | "" | null;
  recess_outline?: CabOutline | "" | null;
  drill?: DrillType | null | "";
  turn?: number | null;
}): { label: string; options: { value: WayUp; label: string }[] } | null {
  const outline = pointedOutline(v);
  if (!outline) return null;
  // Whether the piece hangs, and whether its drawn length runs up and down.
  let hanging = false;
  let vertical: boolean;
  if (v.shape === "connector") {
    vertical = connectorUpright({ shape: v.shape, outline: v.outline || null, turn: v.turn });
  } else {
    hanging = drillHangs(v.drill || defaultAttachment(v.shape));
    vertical = draftTurn(v.turn, hanging) % 180 !== 0;
  }
  const odd = ODD_OUTLINES.has(outline);
  if (!vertical && odd) return null;
  const corner = outline === "rectangle" ? "corner" : "point";
  const diamond = outline === "rectangle" ? " (a diamond)" : "";
  const label = (shown: WayUp): string => {
    if (!vertical && !hanging) {
      return shown === "point" ? `A ${corner} at each end${diamond}` : "A flat side at each end";
    }
    if (outline === "star") return shown === "point" ? "A point at the top" : "A point at the bottom";
    if (shown === "flat") return outline === "triangle" ? "A flat side at the top (point down)" : "A flat side at the top";
    return outline === "triangle"
      ? "The point at the top"
      : outline === "rectangle"
        ? "A corner at the top (hangs as a diamond)"
        : "A point at the top";
  };
  // A hexagon hanging on its side shows the other one at its top.
  const swap = hanging && !vertical && outline === "hexagon";
  const first = DEFAULT_WAY_UP[outline]!;
  return {
    label: vertical || hanging ? "Which way up" : v.shape === "connector" ? "Loops are on" : "At each end",
    options: [first, otherWayUp(first)].map((value) => ({ value, label: label(swap ? otherWayUp(value) : value) })),
  };
}

/** A triangle or pentagon saved turned upside down (turn 270, from before
 * `way_up`) in its current form: the other way up, upright. Drawn the same.
 * Applied to every row lib/materials.ts returns, so nothing else sees the
 * old form. */
export function normalizeWayUp<V extends BeadVisual>(v: V): V {
  if (v.turn !== 270 || !hangs(v)) return v;
  const outline = v.shape === "bezel" ? v.outline ?? v.recess_outline : v.outline;
  if (!outline || !POLYGON_OUTLINES.has(outline)) return v;
  return { ...v, way_up: otherWayUp(v.way_up ?? DEFAULT_WAY_UP[outline]!), turn: 90 };
}

/** The two size fields of a piece with a Hole setting: what each is called,
 * and which stored number it shows. A teardrop's and a directional shape's
 * sizes are named by the shape and never move. A symmetric shape's are named
 * by how it sits (along and across the hole, or top to bottom and side to
 * side), so the first field is whichever stored number lies that way. */
export function sizeFields(v: {
  shape: string;
  outline?: string | null;
  drill?: DrillType | null | "";
  turn?: number | null;
}): { first: { label: string; field: "length_mm" | "width_mm" }; second: { label: string; field: "length_mm" | "width_mm" } } {
  const cls = shapeClass(v);
  const fields = (a: string, b: string, swapped = false) => ({
    first: { label: `${a} (mm)`, field: swapped ? ("width_mm" as const) : ("length_mm" as const) },
    second: { label: `${b} (mm)`, field: swapped ? ("length_mm" as const) : ("width_mm" as const) },
  });
  if (cls === "teardrop") return fields("Point to round end", "Side to side");
  if (cls === "directional") return fields("Top to bottom", "Side to side");
  if (cls === "polygon") return fields("Point to flat side", "Side to side");
  const drill = (isBead(v) ? drillFor(v.shape, v.drill || null) : v.drill || null) ?? defaultAttachment(v.shape);
  const hanging = drillHangs(drill);
  const turn = draftTurn(v.turn, hanging);
  if (hanging) return fields("Top to bottom", "Side to side", turn % 180 === 0);
  return drill === "both-ends"
    ? fields("End to end", "Across", turn % 180 !== 0)
    : fields("Along the hole", "Across the hole", turn % 180 !== 0);
}

/** A piece's hole in words, for tooltips. */
export function holeLabel(v: BeadVisual): string {
  return holeOptionOf(v)?.label ?? attachmentLabel(v.shape, v.drill);
}
