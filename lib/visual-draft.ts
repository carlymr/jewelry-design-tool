import {
  BEAD_SHAPES,
  CAB_OUTLINES,
  CAB_OUTLINE_LABELS,
  COMPONENT_SHAPES,
  fmtMm,
  hasOutline,
  type BeadVisual,
  type CabOutline,
  type DrillType,
} from "./bead-visual";

// The editable part of a material's visual, as form text: shape, size, drill
// and outline. Shared by the material detail modal, the Add material modal
// and specifying from a lot, so a photo's or the model's reading can be
// corrected the same way everywhere. Pure; the fields are
// components/MaterialFields.tsx.

export type VisualShape = BeadVisual["shape"];

export interface VisualDraft {
  shape: VisualShape;
  /** Raw text while editing: a parsed number eats entries like "0.". */
  length_mm: string;
  width_mm: string;
  /** Cabochons only; "" = not recorded. */
  drill: DrillType | "";
  /** Cabochons and bezel settings; "" = not recorded (drawn as oval). */
  outline: CabOutline | "";
}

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
      label: s === "bezel" ? "Bezel setting" : s === "bail" ? "Bail" : label(s),
    })),
  },
];

type ShapeGroup = { label: string; shapes: { value: string; label: string }[] };

/** Value of a Shape-menu entry that picks a cabochon and its face outline at
 * once ("cabochon:teardrop"; "cabochon:" is an unrecorded outline). */
export const CAB_PICK = "cabochon:";

/** Whether the Shape menu itself picks the cabochon's face shape, so the
 * separate Face shape field isn't shown. */
export const foldsCabOutline = (category: string | undefined, shape: VisualShape) =>
  category === "Cabochons" && shape === "cabochon";

/** The component shapes each hardware category offers. */
const COMPONENTS_BY_CATEGORY: Record<string, readonly VisualShape[]> = {
  "Bezel settings": ["bezel"],
  Bails: ["bail"],
  Connectors: ["connector", "figure-eight", "triangle"],
  Chain: ["chain"],
  "Pendants & charms": ["triangle", "cabochon"],
  Findings: ["jump-ring", "lobster-clasp", "toggle-clasp", "figure-eight"],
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
 * shapes, a bead the bead shapes, a finding the components. Any other
 * category gets everything. A current shape outside that list stays offered
 * on its own, so opening a misfiled row never changes it silently. */
export function shapeMenu(category: string | undefined, draft: VisualDraft): ShapeGroup[] {
  const [beads, components] = SHAPE_GROUPS;
  let groups: ShapeGroup[];
  if (category === "Cabochons") {
    groups = [
      {
        label: "Cabochon face shape",
        shapes: [
          ...(draft.shape === "cabochon" && draft.outline === ""
            ? [{ value: CAB_PICK, label: "Not recorded (drawn oval)" }]
            : []),
          ...CAB_OUTLINES.map((o) => ({ value: CAB_PICK + o, label: CAB_OUTLINE_LABELS[o] })),
        ],
      },
    ];
  } else if (category === "Beads") {
    groups = [beads];
  } else if (category && COMPONENTS_BY_CATEGORY[category]) {
    const allowed = COMPONENTS_BY_CATEGORY[category];
    groups = [{ ...components, shapes: components.shapes.filter((s) => allowed.includes(s.value)) }];
    // Crimps, crimp covers and spacers are findings drawn as bead shapes.
    if (category === "Findings") groups.push(beads);
  } else {
    return SHAPE_GROUPS;
  }
  const current = shapeMenuValue(category, draft);
  const noun = CATEGORY_NOUN[category] ?? category.toLowerCase();
  if (!groups.some((g) => g.shapes.some((s) => s.value === current))) {
    const known = SHAPE_GROUPS.flatMap((g) => g.shapes).find((s) => s.value === draft.shape);
    groups = [
      { label: `Current (not a ${noun} shape)`, shapes: [{ value: draft.shape, label: known?.label ?? draft.shape }] },
      ...groups,
    ];
  }
  return groups;
}

/** The Shape menu's selected value for a draft. */
export const shapeMenuValue = (category: string | undefined, draft: VisualDraft) =>
  foldsCabOutline(category, draft.shape) ? CAB_PICK + draft.outline : draft.shape;

export function visualDraftOf(v: BeadVisual): VisualDraft {
  return {
    shape: v.shape,
    length_mm: mmText(v.length_mm),
    width_mm: mmText(v.width_mm),
    drill: v.drill ?? "",
    outline: v.outline ?? "",
  };
}

/** Whether a stone in this draft hangs and turns on the string, rather than
 * stringing through its hole (see turnsOnString in lib/bead-visual.ts). */
export const draftHangs = (d: VisualDraft) => d.shape === "cabochon" && d.drill !== "center";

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

/** Make a visual's shape-dependent fields agree with its shape: drill only on
 * cabochons, outline only on cabochons and bezels, turn only on cabochons,
 * and a chain element one inch long. */
export function settleShape(v: BeadVisual): BeadVisual {
  return {
    ...v,
    drill: v.shape === "cabochon" ? v.drill ?? null : null,
    outline: hasOutline(v) ? v.outline ?? null : null,
    turn: v.shape === "cabochon" ? v.turn ?? null : null,
    ...(v.shape === "chain" ? { length_mm: CHAIN_ELEMENT_MM } : {}),
  };
}

/** `base` (colors, finish, pattern, turn) with everything in the draft
 * applied. Throws when the size isn't valid. */
export function visualFromDraft(base: BeadVisual, d: VisualDraft): BeadVisual {
  return settleShape({
    ...base,
    shape: d.shape,
    ...parseDraftSize(d),
    drill: d.drill || null,
    outline: d.outline || null,
  });
}

/** A field of the visual the owner can set by hand. */
export type VisualField = "shape" | "size" | "drill" | "outline";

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
  return settleShape({
    ...base,
    ...(fields.has("shape") ? { shape: d.shape } : {}),
    ...(fields.has("size") && withSize ? parseDraftSize(d) : {}),
    ...(fields.has("drill") ? { drill: d.drill || null } : {}),
    ...(fields.has("outline") ? { outline: d.outline || null } : {}),
  });
}
