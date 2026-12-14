import {
  BEAD_SHAPES,
  CAB_OUTLINES,
  CAB_OUTLINE_LABELS,
  CHAIN_STYLES,
  CHAIN_STYLE_LABELS,
  COMPONENT_SHAPES,
  fmtMm,
  colorFamilyOf,
  connectorHasTop,
  DEFAULT_ATTACHMENT,
  defaultAttachment,
  drillFor,
  hangs,
  hasHoleSetting,
  isBead,
  hangsBelow,
  hasOutline,
  normalizeBezel,
  pointedOutline,
  turns,
  recessOf,
  recessSitsClass,
  recessWayUp,
  type RecessSits,
  type BeadVisual,
  type WayUp,
  type CabOutline,
  type ChainStyle,
  type DrillType,
} from "./bead-visual";

// The editable part of a material's visual, as form text: shape, size, drill
// and outline, and its colors, pattern and finish. Shared by the material detail modal, the Add material modal
// and specifying from a lot, so a photo's or the model's reading can be
// corrected the same way everywhere. Pure; the fields are
// components/MaterialFields.tsx.

export type VisualShape = BeadVisual["shape"];

export interface VisualDraft {
  shape: VisualShape;
  /** Raw text while editing: a parsed number eats entries like "0.". */
  length_mm: string;
  width_mm: string;
  /** Where the hole is (beads, cabochons, pendants) or how a bezel attaches;
   * "" = not recorded. */
  drill: DrillType | "";
  /** How the piece is turned, set by the Hole and Hangs from choices; null =
   * the default for how it sits, undefined = leave the stored turn alone.
   * Ignored for a bezel, whose turn has its own control. */
  turn?: number | null;
  /** Cabochons, bezel settings and connectors; "" = not recorded (drawn
   * as oval, or as a plain bar for a connector). */
  outline: CabOutline | "";
  /** Which way up a straight-sided outline sits (a point or a flat side at
   * the top); "" = not recorded (the outline's default). */
  way_up?: WayUp | "";
  /** Chain only; "" = not recorded (drawn as cable). */
  chain_style: ChainStyle | "";
  /** Bezel settings only: the recess (the stone it fits), as text. The
   * size and outline above are then the whole piece. */
  recess_length_mm?: string;
  recess_width_mm?: string;
  recess_outline?: CabOutline | "";
  /** How the recess sits in the piece, apart from the piece's own shape. */
  recess_way_up?: WayUp | "";
  recess_sits?: RecessSits | "";
  /** Main color as "#rrggbb"; "" = not set (a new material, where it comes
   * from the name or the photo). */
  color: string;
  /** Second color, for the pattern's marbling, speckles or bands; "" = none. */
  color_secondary: string;
  pattern: BeadVisual["pattern"] | "";
  finish: BeadVisual["finish"] | "";
  /** Null = not set. */
  faceted: boolean | null;
}

export const FINISHES: { value: BeadVisual["finish"]; label: string }[] = [
  { value: "glossy", label: "Glossy (polished)" },
  { value: "matte", label: "Matte" },
  { value: "metallic", label: "Metallic" },
  { value: "pearl", label: "Pearl" },
  { value: "transparent", label: "Transparent" },
];
export const PATTERNS: { value: BeadVisual["pattern"]; label: string }[] = [
  { value: "solid", label: "Solid (one color)" },
  { value: "marbled", label: "Marbled" },
  { value: "speckled", label: "Speckled" },
  { value: "banded", label: "Banded" },
];

/** Shapes drawn as open metal (chain, clasps, rings, settings): they take
 * the main color and finish, but have no pattern or facets to draw. */
export const drawsPattern = (shape: VisualShape) =>
  (BEAD_SHAPES as readonly string[]).includes(shape) || shape === "cabochon" || shape === "pendant";

const HEX = /^#[0-9a-f]{6}$/i;
/** A typed color as stored ("#rrggbb", lower case), or null when it isn't one. */
export const parseHex = (text: string): string | null => {
  const t = text.trim();
  const full = /^#?[0-9a-f]{6}$/i.test(t) ? t : /^#?[0-9a-f]{3}$/i.test(t) ? t.replace(/[0-9a-f]/gi, "$&$&") : null;
  return full ? `#${full.replace("#", "").toLowerCase()}` : null;
};

/** A second color to start a pattern from when the piece has none: the main
 * color, darker (or lighter when it is already dark). */
export function contrastOf(hex: string): string {
  const c = parseHex(hex) ?? "#888888";
  const n = parseInt(c.slice(1), 16);
  const rgb = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  const light = (rgb[0] * 299 + rgb[1] * 587 + rgb[2] * 114) / 1000 > 90;
  return (
    "#" +
    rgb
      .map((v) => Math.round(light ? v * 0.55 : v + (255 - v) * 0.5))
      .map((v) => v.toString(16).padStart(2, "0"))
      .join("")
  );
}

/** The color part of a draft as visual fields. A changed main color (or a
 * change to or from metal) re-derives the color family, which the filters
 * read: the stored one described the old color. */
function colorsFromDraft(
  base: BeadVisual,
  d: VisualDraft,
  fields: ReadonlySet<ColorField>
): Partial<BeadVisual> {
  const out: Partial<BeadVisual> = {};
  if (fields.has("color") && HEX.test(d.color)) out.color = d.color.toLowerCase();
  if (fields.has("pattern") && d.pattern) {
    out.pattern = d.pattern;
    out.color_secondary =
      d.pattern === "solid" ? null : HEX.test(d.color_secondary) ? d.color_secondary.toLowerCase() : base.color_secondary;
  }
  if (fields.has("finish") && d.finish) out.finish = d.finish;
  if (fields.has("faceted") && d.faceted !== null) out.faceted = d.faceted;
  const color = out.color ?? base.color;
  const finish = out.finish ?? base.finish;
  const metalChanged = (finish === "metallic") !== (base.finish === "metallic");
  if (color !== base.color.toLowerCase() || metalChanged) {
    out.color_family = colorFamilyOf({ ...base, color, finish, color_family: null });
  }
  return out;
}
type ColorField = "color" | "pattern" | "finish" | "faceted";
const ALL_COLOR_FIELDS: ReadonlySet<ColorField> = new Set(["color", "pattern", "finish", "faceted"]);

/** A placed chain element is always a 1-inch segment: stock counting by the
 * inch depends on it. */
export const CHAIN_ELEMENT_MM = 25.4;

/** A stored mm value as input text, trimmed like formatSizeMm. */
export const mmText = (n: number | null | undefined) => (n == null ? "" : fmtMm(n));

const label = (s: string) => s.charAt(0).toUpperCase() + s.slice(1).replace(/-/g, " ");

export const SHAPE_GROUPS: { label: string; shapes: { value: VisualShape; label: string }[] }[] = [
  { label: "Beads", shapes: BEAD_SHAPES.map((s) => ({ value: s, label: label(s) })) },
  {
    label: "Components",
    shapes: COMPONENT_SHAPES.map((s) => ({
      value: s,
      label:
        s === "bezel"
          ? "Bezel setting"
          : s === "pendant"
            ? "Pendant or charm"
            : s === "figure-eight"
              ? "Infinity / figure eight"
              : label(s),
    })),
  },
];

/** One entry of the Shape menu: what it sets when picked. */
export interface ShapeOption {
  value: string;
  label: string;
  patch: Partial<VisualDraft>;
}
type ShapeGroup = { label: string; shapes: ShapeOption[] };

const plainOption = (s: { value: VisualShape; label: string }): ShapeOption => ({
  ...s,
  patch: s.value === "chain" ? { shape: s.value, length_mm: mmText(CHAIN_ELEMENT_MM) } : { shape: s.value },
});

/** Categories whose Shape menu also picks a second field of their main
 * shape: a cabochon's face outline, a connector's outline, a chain's link
 * style. That field then has no separate control. */
const FOLDS: Record<
  string,
  {
    shape: VisualShape;
    field: "outline" | "chain_style";
    label: string;
    options: { value: string; label: string }[];
    /** The entry for an unset field, and whether it's always offered (a
     * plain bar connector is a real choice) or only while it's unset. */
    unset: { label: string; always: boolean };
  }
> = {
  Cabochons: {
    shape: "cabochon",
    field: "outline",
    label: "Cabochon face shape",
    options: CAB_OUTLINES.map((o) => ({ value: o, label: CAB_OUTLINE_LABELS[o] })),
    unset: { label: "Not recorded (drawn oval)", always: false },
  },
  Connectors: {
    shape: "connector",
    field: "outline",
    label: "Connector",
    options: CAB_OUTLINES.map((o) => ({ value: o, label: CAB_OUTLINE_LABELS[o] })),
    unset: { label: "Bar with end loops", always: true },
  },
  "Bezel settings": {
    shape: "bezel",
    field: "outline",
    label: "Bezel setting (outer shape)",
    options: CAB_OUTLINES.map((o) => ({ value: o, label: CAB_OUTLINE_LABELS[o] })),
    unset: { label: "Same shape as the recess", always: true },
  },
  "Pendants & charms": {
    shape: "pendant",
    field: "outline",
    label: "Pendant or charm shape",
    options: CAB_OUTLINES.map((o) => ({ value: o, label: CAB_OUTLINE_LABELS[o] })),
    unset: { label: "Shape not recorded (drawn oval)", always: false },
  },
  Chain: {
    shape: "chain",
    field: "chain_style",
    label: "Chain style",
    options: CHAIN_STYLES.map((c) => ({ value: c, label: CHAIN_STYLE_LABELS[c] })),
    unset: { label: "Style not recorded (drawn as cable)", always: false },
  },
};

/** The field the Shape menu picks for this category and shape, if any. */
export function foldedField(
  category: string | undefined,
  shape: VisualShape
): "outline" | "chain_style" | null {
  const fold = category ? FOLDS[category] : undefined;
  return fold && fold.shape === shape ? fold.field : null;
}

/** The component shapes each hardware category offers. */
const COMPONENTS_BY_CATEGORY: Record<string, readonly VisualShape[]> = {
  "Bezel settings": [],
  Bails: ["bail"],
  Connectors: ["figure-eight", "triangle"],
  Chain: [],
  "Pendants & charms": [],
  Findings: ["jump-ring", "lobster-clasp", "toggle-clasp", "hook-clasp", "spring-ring-clasp", "figure-eight"],
};

/** How the "Current (not a … shape)" note names each category. */
const CATEGORY_NOUN: Record<string, string> = {
  Beads: "bead",
  Cabochons: "cabochon",
  "Bezel settings": "bezel setting",
  Bails: "bail",
  Connectors: "connector",
  Chain: "chain",
  "Pendants & charms": "pendant",
  Findings: "finding",
};

/** The Shape menu for a material's category: a cabochon lists its face
 * shapes, a connector its outlines and a chain its link styles (see FOLDS),
 * a bead the bead shapes, each hardware category its own components. Any
 * other category gets everything. A current shape outside that list stays
 * offered on its own, so opening a misfiled row never changes it silently. */
export function shapeMenu(category: string | undefined, draft: VisualDraft): ShapeGroup[] {
  const [beads, components] = SHAPE_GROUPS;
  if (!category || (category !== "Beads" && !FOLDS[category] && !COMPONENTS_BY_CATEGORY[category])) {
    return SHAPE_GROUPS.map((g) => ({ label: g.label, shapes: g.shapes.map(plainOption) }));
  }
  const groups: ShapeGroup[] = [];
  const fold = FOLDS[category];
  if (fold) {
    const isUnset = draft.shape === fold.shape && draft[fold.field] === "";
    const base: Partial<VisualDraft> =
      fold.shape === "chain" ? { shape: "chain", length_mm: mmText(CHAIN_ELEMENT_MM) } : { shape: fold.shape };
    groups.push({
      label: fold.label,
      shapes: [
        ...(fold.unset.always || isUnset
          ? [{ value: `${fold.shape}:`, label: fold.unset.label, patch: { ...base, [fold.field]: "" } }]
          : []),
        ...fold.options.map((o) => ({
          value: `${fold.shape}:${o.value}`,
          label: o.label,
          patch: { ...base, [fold.field]: o.value },
        })),
      ],
    });
  }
  if (category === "Beads") groups.push({ label: beads.label, shapes: beads.shapes.map(plainOption) });
  const allowed = COMPONENTS_BY_CATEGORY[category] ?? [];
  if (allowed.length) {
    groups.push({
      label: fold ? "Other" : components.label,
      shapes: components.shapes.filter((s) => allowed.includes(s.value)).map(plainOption),
    });
  }
  // Crimps, crimp covers and spacers are findings drawn as bead shapes.
  if (category === "Findings") groups.push({ label: beads.label, shapes: beads.shapes.map(plainOption) });

  const current = shapeMenuValue(category, draft);
  if (!groups.some((g) => g.shapes.some((s) => s.value === current))) {
    const known = SHAPE_GROUPS.flatMap((g) => g.shapes).find((s) => s.value === draft.shape);
    const noun = CATEGORY_NOUN[category] ?? category.toLowerCase();
    groups.unshift({
      label: `Current (not a ${noun} shape)`,
      shapes: [plainOption(known ?? { value: draft.shape, label: draft.shape })],
    });
  }
  return groups;
}

/** The Shape menu's selected value for a draft. */
export function shapeMenuValue(category: string | undefined, draft: VisualDraft): string {
  const field = foldedField(category, draft.shape);
  return field ? `${draft.shape}:${draft[field]}` : draft.shape;
}

export function visualDraftOf(v: BeadVisual): VisualDraft {
  return {
    shape: v.shape,
    length_mm: mmText(v.length_mm),
    width_mm: mmText(v.width_mm),
    drill: v.drill ?? "",
    turn: v.turn ?? null,
    outline: v.outline ?? "",
    way_up: v.way_up ?? "",
    chain_style: v.chain_style ?? "",
    color: v.color,
    color_secondary: v.color_secondary ?? "",
    pattern: v.pattern,
    finish: v.finish,
    faceted: v.faceted,
    ...(v.shape === "bezel"
      ? (() => {
          const b = normalizeBezel(v);
          const r = recessOf(b);
          return {
            recess_length_mm: mmText(r.length_mm),
            recess_width_mm: mmText(r.width_mm),
            recess_outline: r.outline ?? "",
            recess_way_up: recessWayUp(b) ?? "",
            // Only a choice the owner made is kept; unset follows the piece.
            recess_sits: v.recess_sits ?? "",
          };
        })()
      : {}),
  };
}

/** Whether a stone in this draft hangs and turns on the string, rather than
 * stringing through its hole (see turnsOnString in lib/bead-visual.ts). */
export const draftHangs = (d: VisualDraft) => {
  if (isBead(d)) return (drillFor(d.shape, d.drill || null) ?? defaultAttachment(d.shape)) === "top";
  if (!hangs(d)) return false;
  const attachment = d.drill || DEFAULT_ATTACHMENT[d.shape];
  return attachment !== "center" && attachment !== "both-ends";
};

/** The typed size, or an error naming what's wrong. A chain's length is
 * fixed, whatever was typed. */
export function parseDraftSize(d: VisualDraft): { length_mm: number; width_mm: number } {
  const length_mm = d.shape === "chain" ? CHAIN_ELEMENT_MM : parseFloat(d.length_mm);
  const width_mm = parseFloat(d.width_mm);
  if (!(length_mm > 0) || !(width_mm > 0)) {
    throw new Error("Size must be a positive number of millimeters on both axes");
  }
  return { length_mm, width_mm };
}

/** A bezel's typed recess, or an error; nothing for other shapes. */
export function parseDraftRecess(
  d: VisualDraft
):
  | (Pick<BeadVisual, "recess_length_mm" | "recess_width_mm" | "recess_outline"> &
      Partial<Pick<BeadVisual, "recess_way_up" | "recess_sits">>)
  | Record<string, never> {
  if (d.shape !== "bezel") return {};
  const recess_length_mm = parseFloat(d.recess_length_mm ?? "");
  const recess_width_mm = parseFloat(d.recess_width_mm ?? "");
  if (!(recess_length_mm > 0) || !(recess_width_mm > 0)) {
    throw new Error("Enter the recess size: the stone the setting fits, in millimeters");
  }
  return {
    recess_length_mm,
    recess_width_mm,
    recess_outline: d.recess_outline || null,
    ...(d.recess_way_up !== undefined ? { recess_way_up: d.recess_way_up || null } : {}),
    ...(d.recess_sits !== undefined ? { recess_sits: d.recess_sits || null } : {}),
  };
}

/** Make a visual's shape-dependent fields agree with its shape: drill and
 * turn only on hanging shapes, outline only on outlined shapes, a way up
 * only on an outline with straight sides, link
 * style only on chain, and a chain element one inch long. A bead keeps a
 * drill only if it is one a bead offers (through or top-drilled). */
export function settleShape(v: BeadVisual): BeadVisual {
  const bezel = v.shape === "bezel";
  const settled: BeadVisual = {
    ...v,
    drill: drillFor(v.shape, v.drill),
    outline: hasOutline(v) ? v.outline ?? null : null,
    way_up: pointedOutline(v) ? v.way_up ?? null : null,
    turn: turns(v) || connectorHasTop(v) ? v.turn ?? null : null,
    chain_style: v.shape === "chain" ? v.chain_style ?? null : null,
    recess_length_mm: bezel ? v.recess_length_mm ?? null : null,
    recess_width_mm: bezel ? v.recess_width_mm ?? null : null,
    recess_outline: bezel ? v.recess_outline ?? null : null,
    // The recess's own way up, when the piece around it has its own shape; a
    // row from before it existed carries it in way_up.
    recess_way_up:
      bezel && v.outline && recessWayUp(v) ? v.recess_way_up ?? v.way_up ?? null : null,
    recess_sits: bezel && sitsBelongs(v) ? v.recess_sits ?? null : null,
    ...(v.shape === "chain" ? { length_mm: CHAIN_ELEMENT_MM } : {}),
  };
  // A bezel always has its recess and an outer size around it.
  return normalizeBezel(settled);
}

/** Whether a stored `recess_sits` is a choice its recess outline offers. */
function sitsBelongs(v: BeadVisual): boolean {
  const cls = recessSitsClass(v.recess_outline || v.outline);
  if (!v.recess_sits || !cls) return false;
  return v.recess_sits.startsWith("point-") === (cls === "point");
}

/** A turn means something different for a piece that hangs (90 is length up
 * and down) and one that strings inline (90 is drilled across the width), so
 * a change of attachment between the two drops a stored turn back to that
 * attachment's default rather than reading it the other way. */
function keepTurn(base: BeadVisual, next: BeadVisual): BeadVisual {
  return turns(base) && turns(next) && hangsBelow(base) !== hangsBelow(next)
    ? { ...next, turn: null }
    : next;
}

/** `base` (turn, and any color field the draft leaves unset) with everything
 * in the draft applied. Throws when the size isn't valid. */
export function visualFromDraft(base: BeadVisual, d: VisualDraft): BeadVisual {
  const next = settleShape({
    ...base,
    ...colorsFromDraft(base, d, ALL_COLOR_FIELDS),
    shape: d.shape,
    ...parseDraftSize(d),
    drill: d.drill || null,
    ...(draftSetsTurn(d) ? { turn: d.turn ?? null } : {}),
    outline: d.outline || null,
    ...(d.way_up !== undefined ? { way_up: d.way_up || null } : {}),
    chain_style: d.chain_style || null,
    ...parseDraftRecess(d),
  });
  return draftSetsTurn(d) ? next : keepTurn(base, next);
}

/** Whether the draft's turn is to be used: the Hole and Hangs from choices
 * set it for beads, cabochons and pendants. */
const draftSetsTurn = (d: VisualDraft) =>
  d.turn !== undefined && (hasHoleSetting(d) || connectorHasTop({ shape: d.shape, outline: d.outline || null }));

/** A field of the visual the owner can set by hand. */
export type VisualField = "shape" | "size" | "drill" | "outline" | "way_up" | "style" | "recess" | ColorField;

/** An empty draft, for a new material: only what the owner sets is used. */
export const emptyVisualDraft = (): VisualDraft => ({
  shape: "round",
  length_mm: "",
  width_mm: "",
  drill: "",
  outline: "",
  chain_style: "",
  color: "",
  color_secondary: "",
  pattern: "",
  finish: "",
  faceted: null,
});

/** What the draft would draw, for a live preview: `base` with the draft
 * applied, leaving out a half-typed size or recess rather than failing. */
export function previewVisual(base: BeadVisual, d: VisualDraft): BeadVisual {
  try {
    return visualFromDraft(base, d);
  } catch {
    const fields = new Set<VisualField>(["shape", "drill", "outline", "way_up", "style", ...ALL_COLOR_FIELDS]);
    try {
      return applyDraftFields(base, d, fields);
    } catch {
      return base;
    }
  }
}

/** `base` (generated or stored) with only the fields the owner set taken
 * from the draft: what they typed outranks the model's guess, what they
 * left alone doesn't. `withSize` is false when a typed size no longer
 * belongs to the base's shape (the model changed it), so it is dropped. */
export function applyDraftFields(
  base: BeadVisual,
  d: VisualDraft,
  fields: ReadonlySet<VisualField>,
  withSize = true
): BeadVisual {
  // A hole the owner chose carries its turn with it.
  const turned = fields.has("drill") && draftSetsTurn(d);
  const keep = turned ? (_: BeadVisual, v: BeadVisual) => v : keepTurn;
  return keep(base, settleShape({
    ...base,
    ...colorsFromDraft(base, d, fields as ReadonlySet<ColorField>),
    ...(fields.has("shape") ? { shape: d.shape } : {}),
    ...(fields.has("size") && withSize ? parseDraftSize(d) : {}),
    ...(fields.has("drill") ? { drill: d.drill || null } : {}),
    ...(turned ? { turn: d.turn ?? null } : {}),
    ...(fields.has("outline") ? { outline: d.outline || null } : {}),
    ...(fields.has("way_up") && d.way_up !== undefined ? { way_up: d.way_up || null } : {}),
    ...(fields.has("style") ? { chain_style: d.chain_style || null } : {}),
    ...(fields.has("recess") ? parseDraftRecess(d) : {}),
  }));
}
