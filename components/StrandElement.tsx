import { Bead, settingBoxPx } from "@/components/BeadSwatch";
import { inlineTurn, pendantAttachment, stoneTurn, type BeadVisual } from "@/lib/bead-visual";
import type { FaceImage } from "@/lib/material-faces";
import { bailHang, beadWidthMm, CABOCHON_BAIL_MM, hasBail, isPendant, topDrillInsetMm } from "@/lib/strand-spacing";

// One element of a strand, drawn the same way wherever a strand is drawn: the
// design board, the design thumbnail and the photo import's preview. The
// caller places the element's frame (origin on the string at the element's
// centre, x along the string, y the way a pendant hangs); this file decides
// whether the piece hangs or strings inline, and where its stone, bezel
// setting, bail or ring go.

/** The hardware a stone is mounted in or on, already resolved
 * (`resolveSetting` / `resolveBail`). */
export interface ElementMount {
  setting?: BeadVisual | null;
  bail?: BeadVisual | null;
}

/** How an element is drawn, with every size in `scale` units (pixels per
 * millimetre; 1 for millimetres). A hanging piece reaches `above` over the
 * string and `drop` below it and is `width` wide; an inline one is centred on
 * the string and reaches `halfWidth` either side of it. */
export function elementLayout(visual: BeadVisual, mount: ElementMount = {}, scale = 1) {
  const setting = mount.setting ?? null;
  // A stone in a bezel connector (a loop at each end) strings inline, drawn at
  // the connector's size and turned as the connector is.
  const link = setting && pendantAttachment(setting) === "inline" ? setting : null;
  // A set stone hangs from its bezel's loop, so the setting wins over a bail.
  const bail = setting ? null : mount.bail ?? null;
  if (link || !(setting || bail || isPendant(visual))) {
    const ref = link ?? visual;
    return {
      kind: "inline" as const,
      visual,
      link,
      ref,
      turn: inlineTurn(ref),
      halfWidth: (beadWidthMm({ visual: ref }) * scale) / 2,
    };
  }
  // A set stone's box is its bezel's frame.
  const box = setting
    ? settingBoxPx(setting, scale)
    : { L: visual.length_mm * scale, W: visual.width_mm * scale };
  // The piece is turned as its stored turn says (a set stone goes where its
  // bezel does); a quarter or three-quarter turn puts its length along the
  // drop, otherwise its width.
  const turn = stoneTurn(setting ?? visual, true);
  const vertical = turn % 180 !== 0;
  const stoneL = vertical ? box.L : box.W;
  const stoneW = vertical ? box.W : box.L;
  // With no real hardware, a generic ring stands in for the bail.
  const ringR = !setting && !bail && hasBail(visual) ? (CABOCHON_BAIL_MM / 2) * scale : 0;
  const hang = bail ? bailHang(bail, scale) : null;
  // A top-drilled bead has the string through its hole, a little below its top.
  const inset = topDrillInsetMm(visual, stoneL / scale) * scale;
  const stoneTop = hang ? hang.stoneTop : ringR > 0 ? ringR * 1.6 : -inset;
  return {
    kind: "hang" as const,
    visual,
    setting,
    bail,
    hang,
    box,
    turn,
    ringR,
    /** An undrilled (or unrecorded) stone with no hardware yet. */
    unset: ringR > 0 && pendantAttachment(visual) === "placeholder",
    stoneTop,
    stoneL,
    above: hang ? hang.above : Math.max(ringR, -stoneTop),
    width: Math.max(stoneW, hang?.L ?? 0),
    drop: stoneTop + stoneL,
  };
}

export type ElementLayout = ReturnType<typeof elementLayout>;

/** The element itself, in the frame described above. `face` is the stone's
 * photo as taken; it is turned back by the piece's turn here, so the photo
 * reads as taken however the stone is turned. */
export function StrandElement({
  layout: d,
  pxPerMm,
  seed,
  bailSeed = `${seed}-bail`,
  face,
  markUnset = false,
  flip = false,
}: {
  /** From `elementLayout`, at the same scale as `pxPerMm`. */
  layout: ElementLayout;
  pxPerMm: number;
  seed: string;
  bailSeed?: string;
  face?: string | null;
  /** Draw the ring of a stone that still needs a setting as a dashed amber
   * marker (the board does; a picture of the piece doesn't). */
  markUnset?: boolean;
  /** This placement is reversed along the string (`DesignBead.flip`): drawn
   * mirrored, so a piece lying along the string points the other way. */
  flip?: boolean;
}) {
  if (flip) {
    return (
      <g transform="scale(-1, 1)">
        <StrandElement layout={d} pxPerMm={pxPerMm} seed={seed} bailSeed={bailSeed} face={face} markUnset={markUnset} />
      </g>
    );
  }
  // A set stone's photo stays fixed to the stone, which lies in its bezel's
  // recess however the bezel is turned (`Bead` turns the stone itself).
  const set = d.kind === "inline" ? d.link : d.setting;
  const faceImage: FaceImage | null = face
    ? { href: face, rotation: -(set ? stoneTurn(d.visual, true) : d.turn) }
    : null;
  if (d.kind === "inline") {
    return (
      <g
        transform={`rotate(${d.turn}) translate(${(-d.ref.length_mm * pxPerMm) / 2}, ${(-d.ref.width_mm * pxPerMm) / 2})`}
      >
        <Bead visual={d.visual} setting={d.link} pxPerMm={pxPerMm} seed={seed} face={faceImage} />
      </g>
    );
  }
  const dashed = markUnset && d.unset;
  return (
    <>
      {d.ringR > 0 && (
        <circle
          cx={0}
          cy={d.ringR * 0.6}
          r={d.ringR}
          fill="none"
          stroke={dashed ? "#d97706" : "#9ca3af"}
          strokeWidth={d.ringR * 0.35}
          strokeDasharray={dashed ? `${d.ringR * 0.7} ${d.ringR * 0.5}` : undefined}
        />
      )}
      {d.hang && d.bail && (
        <g transform={`translate(${-d.hang.L / 2}, ${-d.hang.above})`}>
          <Bead visual={d.bail} pxPerMm={pxPerMm} seed={bailSeed} />
        </g>
      )}
      <g
        transform={`translate(0, ${d.stoneTop + d.stoneL / 2}) rotate(${d.turn}) translate(${-d.box.L / 2}, ${-d.box.W / 2})`}
      >
        <Bead visual={d.visual} setting={d.setting} pxPerMm={pxPerMm} seed={seed} face={faceImage} />
      </g>
    </>
  );
}
