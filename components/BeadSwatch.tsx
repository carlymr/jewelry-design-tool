"use client";

import { memo, useId } from "react";
import {
  connectorLoopMm,
  connectorUpright,
  inlineTurn,
  pendantAttachment,
  stoneTurn,
  turnsOnString,
  type BeadVisual,
  type CabOutline,
  type ChainStyle,
  normalizeBezel,
  recessOf,
  DEFAULT_WAY_UP,
  type WayUp,
} from "@/lib/bead-visual";
import { alignedOuterMm, alignedRecessMm } from "@/lib/bezel-fit";
import type { FaceImage } from "@/lib/material-faces";

// Renders a bead from its stored visual spec. `Bead` is an SVG <g> at the
// origin (for composing into the strand SVG); `BeadSwatch` wraps it in a
// standalone <svg> for palettes and previews. The strand axis is horizontal:
// length_mm runs along x, width_mm along y.

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

function hexToRgb(hex: string): [number, number, number] {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return [160, 160, 160];
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** Mix a hex color toward white (amount > 0) or black (amount < 0). */
function shade(hex: string, amount: number): string {
  const [r, g, b] = hexToRgb(hex);
  const t = amount > 0 ? 255 : 0;
  const a = Math.abs(clamp(amount, -1, 1));
  const mix = (c: number) => Math.round(c + (t - c) * a);
  return `rgb(${mix(r)}, ${mix(g)}, ${mix(b)})`;
}

/** Deterministic PRNG seeded from a string, so a bead always draws the same. */
function seededRandom(seed: string): () => number {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return () => {
    h = Math.imul(h ^ (h >>> 15), h | 1);
    h ^= h + Math.imul(h ^ (h >>> 7), h | 61);
    return ((h ^ (h >>> 14)) >>> 0) / 4294967296;
  };
}

/** Scale points so their extent fills [0,L]×[0,W] — keeps irregular shapes
 * from leaving gaps between beads on the strand. */
function fillBounds(points: [number, number][], L: number, W: number): [number, number][] {
  const xs = points.map((p) => p[0]);
  const ys = points.map((p) => p[1]);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);
  const sx = maxX > minX ? L / (maxX - minX) : 1;
  const sy = maxY > minY ? W / (maxY - minY) : 1;
  return points.map(([x, y]) => [(x - minX) * sx, (y - minY) * sy]);
}

/** Closed smooth path through irregular points (for chips/nuggets). */
function blobPath(points: [number, number][]): string {
  const n = points.length;
  let d = "";
  for (let i = 0; i < n; i++) {
    const [x0, y0] = points[i];
    const [x1, y1] = points[(i + 1) % n];
    const mx = (x0 + x1) / 2;
    const my = (y0 + y1) / 2;
    d += i === 0 ? `M ${mx} ${my} ` : "";
    const [x2, y2] = points[(i + 2) % n];
    d += `Q ${x1} ${y1} ${(x1 + x2) / 2} ${(y1 + y2) / 2} `;
  }
  return d + "Z";
}

type ShapeProps = React.SVGAttributes<SVGElement>;

/** Regular polygon inscribed in the L×W box, with the first vertex on the
 * -x edge so pointed outlines (triangle, pentagon) aim toward x=0 — the
 * end nearest the bail once a pendant is rotated to hang. `offset` (radians)
 * turns it, for the other way up. */
function polygonPoints(n: number, L: number, W: number, offset = 0): [number, number][] {
  return Array.from({ length: n }, (_, i) => {
    const angle = Math.PI + offset + (i / n) * Math.PI * 2;
    return [L / 2 + (Math.cos(angle) * L) / 2, W / 2 + (Math.sin(angle) * W) / 2];
  });
}

/** Teardrop pointing toward x=0, shared by teardrop beads and cabochons. It
 * fills its L × W box: the round end is as wide as the recorded width and
 * reaches the far end, so the piece is drawn at the size it takes. */
function teardropPath(L: number, W: number): string {
  // The round end's radius along the length; a squat drop's is flattened.
  const rx = Math.min(W / 2, L / 2);
  const cx = L - rx;
  return `M 0 ${W / 2} Q ${cx / 2} 0 ${cx} 0 A ${rx} ${W / 2} 0 1 1 ${cx} ${W} Q ${cx / 2} ${W} 0 ${W / 2} Z`;
}

/** A path written in "hanging" unit coordinates, u across (0–1) and v down
 * the long axis (0 at the end nearest the bail, 1 at the far end), mapped
 * into the L×W box (x = v·L, y = u·W), so a pointed end lands toward x=L and
 * hangs at the bottom once the piece is turned to hang. Only absolute M, C,
 * L and Z commands, with coordinates in u v pairs. */
function unitPath(d: string, L: number, W: number): string {
  const out: string[] = [];
  const tokens = d.trim().split(/[\s,]+/);
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    if (/^[A-Za-z]$/.test(t)) {
      out.push(t);
      continue;
    }
    const u = Number(t);
    const v = Number(tokens[++i]);
    out.push(`${v * L} ${u * W}`);
  }
  return out.join(" ");
}

/** Star with `n` points, the first aimed toward x=0, turned by `offset`. */
function starPoints(n: number, L: number, W: number, offset = 0): [number, number][] {
  return Array.from({ length: n * 2 }, (_, i) => {
    const angle = Math.PI + offset + (i / (n * 2)) * Math.PI * 2;
    const r = i % 2 === 0 ? 0.5 : 0.22;
    return [L / 2 + Math.cos(angle) * L * r, W / 2 + Math.sin(angle) * W * r];
  });
}

/** Closed SVG path for a cabochon face (or bezel recess) outline filling the
 * L×W box. `rand` only matters for the irregular outlines. `way` is which way
 * up a straight-sided outline sits (unset: the outline's default): a point
 * or a flat side at the x=0 end, the top once the piece hangs. Either way it
 * fills the same box. */
export function outlinePath(
  outline: CabOutline | null | undefined,
  L: number,
  W: number,
  rand: () => number,
  way?: WayUp | null
): string {
  const poly = (pts: [number, number][]) =>
    `M ${pts.map(([x, y]) => `${x} ${y}`).join(" L ")} Z`;
  const point = (way ?? (outline ? DEFAULT_WAY_UP[outline] : null)) === "point";
  switch (outline) {
    case "rectangle": {
      // Corner up: a diamond, corner to corner across the box.
      if (point) {
        return poly([
          [0, W / 2],
          [L / 2, 0],
          [L, W / 2],
          [L / 2, W],
        ]);
      }
      const r = Math.min(L, W) * 0.12;
      return `M ${r} 0 H ${L - r} A ${r} ${r} 0 0 1 ${L} ${r} V ${W - r} A ${r} ${r} 0 0 1 ${L - r} ${W} H ${r} A ${r} ${r} 0 0 1 0 ${W - r} V ${r} A ${r} ${r} 0 0 1 ${r} 0 Z`;
    }
    case "triangle":
      return point
        ? poly([
            [0, W / 2],
            [L, 0],
            [L, W],
          ])
        : poly([
            [L, W / 2],
            [0, W],
            [0, 0],
          ]);
    case "pentagon":
      return poly(fillBounds(polygonPoints(5, L, W, point ? 0 : Math.PI), L, W));
    case "hexagon":
      return poly(fillBounds(polygonPoints(6, L, W, point ? 0 : Math.PI / 6), L, W));
    case "teardrop":
      return teardropPath(L, W);
    case "marquise":
      return `M 0 ${W / 2} Q ${L / 2} ${-W * 0.5} ${L} ${W / 2} Q ${L / 2} ${W * 1.5} 0 ${W / 2} Z`;
    case "trapiche":
      // Slices are cut round-to-hexagonal; a soft hexagon reads as either.
      return blobPath(fillBounds(polygonPoints(6, L, W), L, W));
    case "stalactite":
    case "freeform": {
      // Lumpy outline: more, gentler bumps for a slice than for a freeform
      // cut, which tends to have a few decisive facets.
      const n = outline === "stalactite" ? 12 : 7;
      const depth = outline === "stalactite" ? 0.18 : 0.26;
      const points: [number, number][] = [];
      for (let i = 0; i < n; i++) {
        const angle = (i / n) * Math.PI * 2;
        const jitter = 1 - depth + rand() * depth;
        points.push([
          L / 2 + Math.cos(angle) * (L / 2) * jitter,
          W / 2 + Math.sin(angle) * (W / 2) * jitter,
        ]);
      }
      return blobPath(fillBounds(points, L, W));
    }
    case "octagon":
      return poly(fillBounds(polygonPoints(8, L, W, point ? 0 : Math.PI / 8), L, W));
    case "heart":
      // Lobes toward the bail, point at the far end.
      return unitPath(
        "M .5 .25 C .5 .1 .35 0 .25 0 C .1 0 0 .12 0 .3 C 0 .55 .3 .75 .5 1 C .7 .75 1 .55 1 .3 C 1 .12 .9 0 .75 0 C .65 0 .5 .1 .5 .25 Z",
        L,
        W
      );
    case "star":
      return poly(fillBounds(starPoints(5, L, W, point ? 0 : Math.PI), L, W));
    case "leaf":
      // Rounded at the stem end, pointed at the tip.
      return unitPath("M .5 0 C .92 .04 1 .45 .5 1 C 0 .45 .08 .04 .5 0 Z", L, W);
    case "flower": {
      // Five round petals: an outward arc between each pair of valleys.
      const n = 5;
      const inner = 0.24;
      const petalR = 0.2;
      const at = (i: number): [number, number] => {
        const angle = Math.PI + ((i + 0.5) / n) * Math.PI * 2;
        return [L / 2 + Math.cos(angle) * L * inner, W / 2 + Math.sin(angle) * W * inner];
      };
      let d = `M ${at(n - 1).join(" ")}`;
      for (let i = 0; i < n; i++) {
        d += ` A ${petalR * L} ${petalR * W} 0 1 1 ${at(i).join(" ")}`;
      }
      return d + " Z";
    }
    case "s-shape":
      // A band curving one way, then the other.
      return unitPath(
        "M .6 0 C 0 0 0 .5 .5 .5 C 1 .5 1 1 .4 1 L .4 .84 C .82 .84 .82 .64 .5 .64 C -0 .64 0 .16 .6 .16 Z",
        L,
        W
      );
    case "butterfly":
      // Wings to either side of a body running down the long axis.
      return unitPath(
        "M .5 .12 C .3 0 0 .02 .04 .3 C .07 .45 .3 .5 .44 .5 C .25 .55 .04 .68 .14 .88 C .24 1 .44 .92 .5 .72 C .56 .92 .76 1 .86 .88 C .96 .68 .75 .55 .56 .5 C .7 .5 .93 .45 .96 .3 C 1 .02 .7 0 .5 .12 Z",
        L,
        W
      );
    // oval, round, unknown
    default:
      return `M 0 ${W / 2} A ${L / 2} ${W / 2} 0 1 1 ${L} ${W / 2} A ${L / 2} ${W / 2} 0 1 1 0 ${W / 2} Z`;
  }
}

function shapeElement(visual: BeadVisual, L: number, W: number, rand: () => number) {
  switch (visual.shape) {
    case "cabochon":
    case "pendant": {
      // A ready-made pendant is drawn like a stone cut to its outline; its
      // finish (metallic for a charm) does the rest.
      const d = outlinePath(visual.outline, L, W, rand, visual.way_up);
      return { el: (props: ShapeProps) => <path d={d} {...props} /> };
    }
    case "bicone":
      return {
        el: (props: ShapeProps) => (
          <polygon
            points={`0,${W / 2} ${L / 2},0 ${L},${W / 2} ${L / 2},${W}`}
            {...props}
          />
        ),
      };
    case "tube":
    case "heishi":
      return {
        el: (props: ShapeProps) => (
          <rect x={0} y={0} width={L} height={W} rx={Math.min(L, W) * 0.2} {...props} />
        ),
      };
    case "cube":
      return {
        el: (props: ShapeProps) => (
          <rect x={0} y={0} width={L} height={W} rx={Math.min(L, W) * 0.12} {...props} />
        ),
      };
    case "octagon": {
      // Cornerless cube: a square silhouette with the corners cut off.
      const cx = L * 0.29;
      const cy = W * 0.29;
      const pts = `${cx},0 ${L - cx},0 ${L},${cy} ${L},${W - cy} ${L - cx},${W} ${cx},${W} 0,${W - cy} 0,${cy}`;
      return { el: (props: ShapeProps) => <polygon points={pts} {...props} /> };
    }
    case "flower": {
      // Scalloped outline: alternating outer/inner radii smoothed into petals.
      const petals = 8;
      const points: [number, number][] = [];
      for (let i = 0; i < petals * 2; i++) {
        const angle = (i / (petals * 2)) * Math.PI * 2;
        const r = i % 2 === 0 ? 1 : 0.78;
        points.push([
          L / 2 + Math.cos(angle) * (L / 2) * r,
          W / 2 + Math.sin(angle) * (W / 2) * r,
        ]);
      }
      const d = blobPath(fillBounds(points, L, W));
      return { el: (props: ShapeProps) => <path d={d} {...props} /> };
    }
    case "arrow": {
      // Chevron pointing along the strand (>), notched at the back so a run
      // of them nests the way arrow beads do when strung.
      const pts = `0,0 ${L * 0.62},0 ${L},${W / 2} ${L * 0.62},${W} 0,${W} ${L * 0.38},${W / 2}`;
      return { el: (props: ShapeProps) => <polygon points={pts} {...props} /> };
    }
    case "teardrop": {
      const d = teardropPath(L, W);
      return { el: (props: ShapeProps) => <path d={d} {...props} /> };
    }
    case "chip":
    case "nugget": {
      const n = 9;
      const points: [number, number][] = [];
      for (let i = 0; i < n; i++) {
        const angle = (i / n) * Math.PI * 2;
        const jitter = 0.78 + rand() * 0.22;
        points.push([
          L / 2 + Math.cos(angle) * (L / 2) * jitter,
          W / 2 + Math.sin(angle) * (W / 2) * jitter,
        ]);
      }
      const d = blobPath(fillBounds(points, L, W));
      return { el: (props: ShapeProps) => <path d={d} {...props} /> };
    }
    // round, rondelle, oval, seed
    default:
      return {
        el: (props: ShapeProps) => (
          <ellipse cx={L / 2} cy={W / 2} rx={L / 2} ry={W / 2} {...props} />
        ),
      };
  }
}

/** Whether a bezel setting links into the strand (a loop at each end)
 * rather than hanging below it. */
const linksInline = (bezel: BeadVisual) => pendantAttachment(bezel) === "inline";

/** Box (px) a cabochon-in-bezel pendant occupies: the setting's outer
 * size, turned so its recess lines up with `stone`'s long axis (a fit is
 * judged long-to-long, so the bezel may have been recorded the other way
 * round). Local axes match `Bead`: L along the strand, W across. */
export function settingBoxPx(
  setting: BeadVisual,
  pxPerMm: number,
  stone: BeadVisual
): { L: number; W: number } {
  const bezel = normalizeBezel(setting);
  // A bezel connector keeps its own axes: its loops are on its length, which
  // runs along the string, and the stone is turned to lie in the recess.
  const outer = linksInline(bezel) ? bezel : alignedOuterMm(bezel, stone);
  return { L: outer.length_mm * pxPerMm, W: outer.width_mm * pxPerMm };
}

/** A bezel setting filling a boxL×boxW box: the piece in its outer outline
 * as solid metal, with the recess (recessL×recessW, its own outline)
 * centered in it as a darker well behind a thin lip. A set stone is drawn
 * over the well. */
function bezelFrame(
  outerOutline: CabOutline | null | undefined,
  recessOutline: CabOutline | null | undefined,
  boxL: number,
  boxW: number,
  recessL: number,
  recessW: number,
  paint: string,
  seed: string,
  way?: WayUp | null
) {
  const outer = outlinePath(outerOutline ?? recessOutline, boxL, boxW, seededRandom(seed + "bezel"), way);
  const well = outlinePath(recessOutline, recessL, recessW, seededRandom(seed + "recess"), way);
  const lip = Math.max(0.4, Math.min(recessL, recessW) * 0.04);
  return (
    <g>
      <path d={outer} fill={paint} />
      <g transform={`translate(${(boxL - recessL) / 2}, ${(boxW - recessW) / 2})`}>
        <path d={well} fill="rgba(0,0,0,0.32)" />
        <path d={well} fill="none" stroke="rgba(255,255,255,0.45)" strokeWidth={lip} />
      </g>
    </g>
  );
}

/** Non-bead components (chain, clasps, rings, connectors) are mostly open
 * metal shapes — strokes and bars, not filled silhouettes — so they bypass
 * the gradient/pattern/facet pipeline and draw themselves directly. Returns
 * null for bead shapes. Cabochons deliberately fall through to the bead
 * pipeline: a flat-backed stone reads like a large domed bead cut to its
 * face outline (`outlinePath`).
 * Bezels and bails are open metal like the rest and draw here. */
/** Chain drawn in its link style, filling the L×W box. Null for cable, which
 * componentElement draws itself. */
function chainElement(style: ChainStyle, L: number, W: number, paint: string): React.ReactNode | null {
  const sw = Math.max(0.6, W * 0.14);
  switch (style) {
    case "snake": {
      // A smooth tube with fine diagonal scales.
      const n = Math.max(2, Math.round(L / (W * 0.5)));
      return (
        <g>
          <rect x={0} y={W * 0.2} width={L} height={W * 0.6} rx={W * 0.3} fill={paint} />
          {Array.from({ length: n }, (_, i) => (
            <line
              key={i}
              x1={(i * L) / n}
              y1={W * 0.22}
              x2={(i * L) / n + W * 0.3}
              y2={W * 0.78}
              stroke="rgba(0,0,0,0.25)"
              strokeWidth={Math.max(0.3, W * 0.04)}
            />
          ))}
        </g>
      );
    }
    case "rope": {
      // Twisted strands: slanted links side by side.
      const step = W * 0.45;
      const n = Math.max(2, Math.round(L / step));
      return (
        <g fill="none" stroke={paint} strokeWidth={sw * 1.8} strokeLinecap="round">
          {Array.from({ length: n }, (_, i) => (
            <path
              key={i}
              d={`M ${i * (L / n)} ${W * 0.85} Q ${i * (L / n) + step * 0.2} ${W * 0.15} ${i * (L / n) + step * 1.1} ${W * 0.15}`}
            />
          ))}
        </g>
      );
    }
    case "ball": {
      // Beads on a fine wire.
      const d = W * 0.7;
      const n = Math.max(2, Math.floor(L / (d * 1.35)));
      const stride = L / n;
      return (
        <g>
          <line x1={0} y1={W / 2} x2={L} y2={W / 2} stroke={paint} strokeWidth={Math.max(0.3, W * 0.08)} />
          {Array.from({ length: n }, (_, i) => (
            <circle key={i} cx={stride * (i + 0.5)} cy={W / 2} r={d / 2} fill={paint} />
          ))}
        </g>
      );
    }
    case "cable":
      return null;
    default: {
      // Linked shapes: curb (flattened, tilted), rolo (round), box (square),
      // figure-eight (paired loops) and figaro (three short, one long).
      const unit = style === "rolo" ? W : style === "box" ? W * 0.9 : W * 1.3;
      const pattern = style === "figaro" ? [1, 1, 1, 2.4] : [1];
      const links: { x: number; len: number }[] = [];
      for (let x = 0, i = 0; x < L - unit * 0.3; i++) {
        const len = Math.min(unit * pattern[i % pattern.length], L - x);
        links.push({ x, len });
        x += len * 0.82;
      }
      return (
        <g fill="none" stroke={paint} strokeWidth={sw}>
          {links.map(({ x, len }, i) => {
            const cx = x + len / 2;
            if (style === "box") {
              return <rect key={i} x={x + sw / 2} y={W * 0.12} width={len - sw} height={W * 0.76} rx={sw * 0.3} />;
            }
            if (style === "figure-eight") {
              return (
                <g key={i}>
                  <ellipse cx={x + len * 0.27} cy={W / 2} rx={len * 0.24} ry={W * 0.32} />
                  <ellipse cx={x + len * 0.73} cy={W / 2} rx={len * 0.24} ry={W * 0.32} />
                </g>
              );
            }
            const ry = style === "rolo" ? W / 2 - sw / 2 : W * 0.36;
            return (
              <ellipse
                key={i}
                cx={cx}
                cy={W / 2}
                rx={Math.max(0.4, len / 2 - sw / 2)}
                ry={Math.max(0.4, ry)}
                transform={style === "curb" ? `rotate(${i % 2 ? 18 : -18} ${cx} ${W / 2})` : undefined}
              />
            );
          })}
        </g>
      );
    }
  }
}

function componentElement(
  visual: BeadVisual,
  L: number,
  W: number,
  paint: string,
  seed: string
): React.ReactNode | null {
  switch (visual.shape) {
    case "chain": {
      const styled = chainElement(visual.chain_style ?? "cable", L, W, paint);
      if (styled) return styled;
      // Cable: alternating wide/narrow oval links to suggest interlocking.
      const linkL = Math.min(W * 1.5, Math.max(4, L / 4));
      const n = Math.max(2, Math.round(L / (linkL * 0.72)));
      const stride = n > 1 ? (L - linkL) / (n - 1) : 0;
      const sw = Math.max(0.8, W * 0.14);
      return (
        <g>
          {Array.from({ length: n }, (_, i) => (
            <ellipse
              key={i}
              cx={linkL / 2 + i * stride}
              cy={W / 2}
              rx={i % 2 === 0 ? linkL / 2 - sw / 2 : linkL * 0.3}
              ry={i % 2 === 0 ? W / 2 - sw / 2 : W * 0.3}
              fill="none"
              stroke={paint}
              strokeWidth={sw}
            />
          ))}
        </g>
      );
    }
    case "jump-ring": {
      const sw = Math.max(0.8, Math.min(L, W) * 0.16);
      return (
        <ellipse
          cx={L / 2}
          cy={W / 2}
          rx={L / 2 - sw / 2}
          ry={W / 2 - sw / 2}
          fill="none"
          stroke={paint}
          strokeWidth={sw}
        />
      );
    }
    case "toggle-clasp": {
      // Ring on the left, T-bar on the right.
      const ringR = Math.min(L * 0.3, W / 2);
      const barH = Math.max(1.5, W * 0.18);
      return (
        <g>
          <circle
            cx={ringR}
            cy={W / 2}
            r={Math.max(0.5, ringR - Math.max(0.8, ringR * 0.18) / 2)}
            fill="none"
            stroke={paint}
            strokeWidth={Math.max(0.8, ringR * 0.3)}
          />
          <rect
            x={L * 0.55}
            y={W / 2 - barH / 2}
            width={L * 0.45}
            height={barH}
            rx={barH / 2}
            fill={paint}
          />
          <line
            x1={ringR * 2}
            y1={W / 2}
            x2={L * 0.62}
            y2={W / 2}
            stroke={paint}
            strokeWidth={Math.max(0.8, barH * 0.4)}
          />
        </g>
      );
    }
    case "lobster-clasp": {
      // Small ring, then the claw body with its characteristic hook notch.
      const ringR = Math.min(L * 0.12, W * 0.26);
      const x0 = ringR * 2;
      return (
        <g>
          <circle
            cx={ringR}
            cy={W / 2}
            r={Math.max(1, ringR - 0.5)}
            fill="none"
            stroke={paint}
            strokeWidth={Math.max(0.8, ringR * 0.5)}
          />
          <path
            d={`M ${x0} ${W * 0.5}
                C ${x0} ${W * 0.18} ${L * 0.55} ${W * 0.02} ${L * 0.78} ${W * 0.16}
                C ${L * 0.98} ${W * 0.3} ${L * 0.98} ${W * 0.52} ${L * 0.8} ${W * 0.55}
                L ${L * 0.72} ${W * 0.42}
                L ${L * 0.68} ${W * 0.58}
                C ${L * 0.72} ${W * 0.88} ${L * 0.45} ${W * 1.0} ${L * 0.3} ${W * 0.88}
                C ${x0} ${W * 0.78} ${x0} ${W * 0.62} ${x0} ${W * 0.5} Z`}
            fill={paint}
          />
        </g>
      );
    }
    case "figure-eight": {
      // Two elliptical lobes that overlap at the center (infinity links,
      // double-ring connectors). Each lobe spans half the length so their
      // strokes cross at L/2 instead of leaving a gap.
      const sw = Math.max(0.8, Math.min(L, W) * 0.14);
      const rx = L / 4 - sw / 4;
      const ry = W / 2 - sw / 2;
      if (rx <= 0 || ry <= 0) return null;
      return (
        <g fill="none" stroke={paint} strokeWidth={sw}>
          <ellipse cx={L * 0.25} cy={W / 2} rx={rx} ry={ry} />
          <ellipse cx={L * 0.75} cy={W / 2} rx={rx} ry={ry} />
        </g>
      );
    }
    case "bezel": {
      // Empty setting in its own L×W box (the whole piece), the recess
      // turned to lie the same way as the piece.
      const v = normalizeBezel(visual);
      const recess = recessOf(v);
      const scale = L / v.length_mm;
      const along = recess.length_mm >= recess.width_mm === v.length_mm >= v.width_mm;
      const [rl, rw] = along ? [recess.length_mm, recess.width_mm] : [recess.width_mm, recess.length_mm];
      if (v.drill === "both-ends") {
        // A bezel connector: the frame at full size, with a loop outside
        // each end (connectorLoopMm), drawn past the box's ends; the strand
        // leaves room for them.
        const r = (connectorLoopMm(v) * scale) / 2;
        const sw = Math.max(0.6, r * 0.45);
        return (
          <g>
            {[-r * 0.9, L + r * 0.9].map((cx) => (
              <circle key={cx} cx={cx} cy={W / 2} r={Math.max(0.4, r - sw / 2)} fill="none" stroke={paint} strokeWidth={sw} />
            ))}
            {bezelFrame(v.outline, recess.outline, L, W, rl * scale, rw * scale, paint, seed, v.way_up)}
          </g>
        );
      }
      return bezelFrame(v.outline, recess.outline, L, W, rl * scale, rw * scale, paint, seed, v.way_up);
    }
    case "bail": {
      // Pinch bail: a loop on top with two prongs pinching down to a point.
      const r = Math.max(0.8, Math.min(L * 0.42, W * 0.3));
      const sw = Math.max(0.8, r * 0.45);
      return (
        <g fill="none" stroke={paint} strokeWidth={sw} strokeLinecap="round">
          <circle cx={L / 2} cy={r + sw / 2} r={r} />
          <path
            d={`M ${L / 2 - r * 0.9} ${r * 2} Q ${L * 0.15} ${W * 0.7} ${L / 2} ${W - sw}
                Q ${L * 0.85} ${W * 0.7} ${L / 2 + r * 0.9} ${r * 2}`}
          />
        </g>
      );
    }
    case "hook-clasp": {
      // A ring, then a wire bent back into a hook (S-hooks, hook-and-eye).
      const sw = Math.max(0.8, W * 0.16);
      const r = Math.min(W * 0.28, L * 0.14);
      return (
        <g fill="none" stroke={paint} strokeWidth={sw} strokeLinecap="round">
          <circle cx={r + sw / 2} cy={W / 2} r={r} />
          <path
            d={`M ${r * 2 + sw / 2} ${W / 2} H ${L * 0.62}
                C ${L - sw} ${W / 2} ${L - sw} ${sw / 2} ${L * 0.72} ${sw / 2}
                C ${L * 0.58} ${sw / 2} ${L * 0.55} ${W * 0.22} ${L * 0.6} ${W * 0.3}`}
          />
        </g>
      );
    }
    case "spring-ring-clasp": {
      // A small ring, then the spring ring with its pull tab.
      const R = Math.min(W / 2, L * 0.36);
      const sw = Math.max(0.8, R * 0.3);
      const r = Math.min(R * 0.45, L * 0.12);
      const cx = L - R;
      return (
        <g fill="none" stroke={paint} strokeWidth={sw}>
          <circle cx={r + sw / 2} cy={W / 2} r={Math.max(0.4, r)} />
          <line x1={r * 2 + sw / 2} y1={W / 2} x2={cx - R + sw / 2} y2={W / 2} />
          <circle cx={cx} cy={W / 2} r={Math.max(0.4, R - sw / 2)} />
          <rect
            x={cx - R * 0.25}
            y={W / 2 - R - sw * 0.6}
            width={R * 0.5}
            height={sw * 1.2}
            rx={sw * 0.4}
            fill={paint}
            stroke="none"
          />
        </g>
      );
    }
    case "triangle": {
      // Open triangle outline (triangle charms, geometric connectors).
      const sw = Math.max(0.8, Math.min(L, W) * 0.14);
      const i = sw;
      return (
        <polygon
          points={`${L / 2},${i} ${L - i},${W - i} ${i},${W - i}`}
          fill="none"
          stroke={paint}
          strokeWidth={sw}
          strokeLinejoin="round"
        />
      );
    }
    case "connector": {
      if (visual.outline) {
        // A shaped link: its outline as open metal, with a loop at each end.
        const r = Math.min(Math.max(1.2, W * 0.14), L * 0.1);
        const sw = Math.max(0.7, Math.min(L, W) * 0.07);
        const bodyL = Math.max(1, L - r * 4);
        // Strung upright, the shape is drawn with its top up between the two
        // loops, which stay on the string.
        const upright = connectorUpright(visual);
        const bodyW = W - sw;
        const d = upright
          ? outlinePath(visual.outline, bodyW, bodyL, seededRandom(seed + "connector"), visual.way_up)
          : outlinePath(visual.outline, bodyL, bodyW, seededRandom(seed + "connector"), visual.way_up);
        return (
          <g>
            {[r, L - r].map((cx) => (
              <circle
                key={cx}
                cx={cx}
                cy={W / 2}
                r={Math.max(0.4, r - sw / 2)}
                fill="none"
                stroke={paint}
                strokeWidth={sw}
              />
            ))}
            <path
              d={d}
              transform={
                upright
                  ? `translate(${r * 2 + bodyL / 2}, ${W / 2}) rotate(90) translate(${-bodyW / 2}, ${-bodyL / 2})`
                  : `translate(${r * 2}, ${sw / 2})`
              }
              fill={paint}
              fillOpacity={0.35}
              stroke={paint}
              strokeWidth={sw}
              strokeLinejoin="round"
            />
          </g>
        );
      }
      // A bar with a loop at each end (spacer bars, chandelier links).
      // Capped at L/4 so the loops stay inside the element's footprint.
      const r = Math.min(Math.max(1.5, Math.min(L * 0.12, W * 0.4)), L / 4);
      const barH = Math.max(1.5, W * 0.2);
      return (
        <g>
          <circle
            cx={r}
            cy={W / 2}
            r={r - Math.max(0.6, r * 0.25) / 2}
            fill="none"
            stroke={paint}
            strokeWidth={Math.max(0.6, r * 0.5)}
          />
          <circle
            cx={L - r}
            cy={W / 2}
            r={r - Math.max(0.6, r * 0.25) / 2}
            fill="none"
            stroke={paint}
            strokeWidth={Math.max(0.6, r * 0.5)}
          />
          <rect
            x={r * 2}
            y={W / 2 - barH / 2}
            width={Math.max(1, L - r * 4)}
            height={barH}
            rx={barH / 2}
            fill={paint}
          />
        </g>
      );
    }
    default:
      return null;
  }
}

/** Fill gradient for a visual's finish, registered under `id`. */
function finishGradient(id: string, visual: BeadVisual) {
  const c = visual.color;
  return visual.finish === "metallic" ? (
      <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stopColor={shade(c, 0.55)} />
        <stop offset="35%" stopColor={shade(c, -0.1)} />
        <stop offset="52%" stopColor={shade(c, 0.45)} />
        <stop offset="72%" stopColor={shade(c, -0.35)} />
        <stop offset="100%" stopColor={shade(c, 0.1)} />
      </linearGradient>
    ) : visual.finish === "matte" ? (
      <radialGradient id={id} cx="40%" cy="35%" r="80%">
        <stop offset="0%" stopColor={shade(c, 0.12)} />
        <stop offset="100%" stopColor={shade(c, -0.15)} />
      </radialGradient>
    ) : visual.finish === "pearl" ? (
      <radialGradient id={id} cx="35%" cy="30%" r="80%">
        <stop offset="0%" stopColor={shade(c, 0.6)} />
        <stop offset="55%" stopColor={c} />
        <stop offset="100%" stopColor={shade(c, -0.12)} />
      </radialGradient>
    ) : (
      // glossy and transparent
      <radialGradient id={id} cx="35%" cy="30%" r="80%">
        <stop offset="0%" stopColor={shade(c, 0.42)} />
        <stop offset="45%" stopColor={c} />
        <stop offset="100%" stopColor={shade(c, -0.28)} />
      </radialGradient>
    );
}

interface BeadProps {
  visual: BeadVisual;
  pxPerMm: number;
  /** Seed for deterministic irregularity — pass the material id. */
  seed?: string;
  /** Bezel setting to frame a cabochon in (GRA-29): the pair draws as one
   * element the size of `settingBoxPx`, stone centered in the recess.
   * Ignored unless `visual` is a cabochon. */
  setting?: BeadVisual | null;
  /** A cabochon's face photo (GRA-15). When set it replaces the generated
   * pattern, clipped to the outline. Ignored for other shapes. */
  face?: FaceImage | null;
}

/** The bead itself, as a <g> with its top-left at the origin. Memoized so
 * strand-wide re-renders (selection, caret moves) skip unchanged beads. */
export const Bead = memo(function Bead({ visual, pxPerMm, seed = "bead", setting, face }: BeadProps) {
  const uid = useId().replace(/[^a-zA-Z0-9-]/g, "");
  const L = Math.max(1, visual.length_mm * pxPerMm);
  const W = Math.max(1, visual.width_mm * pxPerMm);
  const c = visual.color;
  const gradId = `bg-${uid}`;
  const clipId = `bc-${uid}`;
  const faceImage = visual.shape === "cabochon" ? face ?? null : null;

  if (setting && visual.shape === "cabochon" && setting.shape === "bezel") {
    // Stone in its setting: the piece drawn at its outer size, with the
    // stone centered in the recess (a fitting recess is at most slightly
    // larger than the stone).
    const bezel = normalizeBezel(setting);
    const box = settingBoxPx(bezel, pxPerMm, visual);
    const recess = alignedRecessMm(bezel, visual);
    const metalId = `bs-${uid}`;
    // The stone sits the way its setting does: a hexagon in a flat-topped
    // recess is flat-topped, whatever its own row says.
    const stone = { ...visual, way_up: bezel.way_up ?? null };
    if (linksInline(bezel)) {
      // A bezel connector: drawn as the empty connector (frame between a
      // loop at each end, in its own axes), the stone centered in its recess
      // and turned a quarter when its long axis lies across the piece's.
      const own = recessOf(bezel);
      const recessAlong =
        own.length_mm >= own.width_mm === bezel.length_mm >= bezel.width_mm
          ? own.length_mm >= own.width_mm
          : own.length_mm < own.width_mm;
      const quarter = visual.length_mm >= visual.width_mm !== recessAlong;
      return (
        <g>
          <defs>{finishGradient(metalId, setting)}</defs>
          {componentElement(bezel, box.L, box.W, `url(#${metalId})`, seed)}
          <g transform={`translate(${box.L / 2}, ${box.W / 2}) rotate(${quarter ? 90 : 0}) translate(${-L / 2}, ${-W / 2})`}>
            <Bead
              visual={stone}
              pxPerMm={pxPerMm}
              seed={seed}
              face={face && quarter ? { ...face, rotation: face.rotation - 90 } : face}
            />
          </g>
        </g>
      );
    }
    return (
      <g>
        <defs>{finishGradient(metalId, setting)}</defs>
        {bezelFrame(
          bezel.outline,
          recessOf(bezel).outline,
          box.L,
          box.W,
          recess.length_mm * pxPerMm,
          recess.width_mm * pxPerMm,
          `url(#${metalId})`,
          seed,
          bezel.way_up
        )}
        <g transform={`translate(${(box.L - L) / 2}, ${(box.W - W) / 2})`}>
          <Bead visual={stone} pxPerMm={pxPerMm} seed={seed} face={face} />
        </g>
      </g>
    );
  }

  const gradient = finishGradient(gradId, visual);

  const component = componentElement(visual, L, W, `url(#${gradId})`, seed);
  if (component) {
    return (
      <g>
        <defs>{gradient}</defs>
        {component}
      </g>
    );
  }

  const rand = seededRandom(seed + visual.shape);
  const { el: Shape } = shapeElement(visual, L, W, rand);

  const sec = visual.color_secondary;
  const patternMarks: React.ReactNode[] = [];
  if (sec && visual.pattern === "marbled") {
    for (let i = 0; i < 3; i++) {
      patternMarks.push(
        <ellipse
          key={i}
          cx={rand() * L}
          cy={rand() * W}
          rx={L * (0.18 + rand() * 0.22)}
          ry={W * (0.1 + rand() * 0.16)}
          transform={`rotate(${rand() * 180} ${L / 2} ${W / 2})`}
          fill={sec}
          opacity={0.45}
        />
      );
    }
  } else if (sec && visual.pattern === "speckled") {
    const count = 8 + Math.floor(rand() * 6);
    for (let i = 0; i < count; i++) {
      patternMarks.push(
        <circle
          key={i}
          cx={rand() * L}
          cy={rand() * W}
          r={Math.max(0.6, Math.min(L, W) * 0.05)}
          fill={sec}
          opacity={0.8}
        />
      );
    }
  } else if (sec && visual.pattern === "banded") {
    const count = 2 + Math.floor(rand() * 3);
    for (let i = 0; i < count; i++) {
      const x = rand() * L;
      patternMarks.push(
        <rect
          key={i}
          x={x}
          y={0}
          width={L * (0.08 + rand() * 0.1)}
          height={W}
          fill={sec}
          opacity={0.45}
        />
      );
    }
  }

  // Slice signatures: stalactite slices grow in concentric rings around an
  // off-center core; trapiche slices carry six radial spokes from the center.
  const sliceInk = sec ?? shade(c, -0.4);
  const outline = visual.shape === "cabochon" || visual.shape === "pendant" ? visual.outline : null;
  const sliceOverlay =
    outline === "stalactite" ? (
      <g fill="none" stroke={sliceInk} strokeOpacity={0.55} strokeWidth={0.6}>
        {[0.82, 0.64, 0.46, 0.28].map((k) => {
          const d = outlinePath("stalactite", L * k, W * k, seededRandom(seed + k));
          return (
            <path
              key={k}
              d={d}
              transform={`translate(${L * 0.5 - (L * k) / 2 + L * 0.06 * (1 - k)}, ${W * 0.5 - (W * k) / 2 - W * 0.08 * (1 - k)})`}
            />
          );
        })}
        <circle cx={L * 0.56} cy={W * 0.42} r={Math.max(0.6, Math.min(L, W) * 0.06)} fill={sliceInk} />
      </g>
    ) : outline === "trapiche" ? (
      <g stroke={sliceInk} strokeOpacity={0.75} strokeWidth={Math.max(0.6, Math.min(L, W) * 0.05)} strokeLinecap="round">
        {Array.from({ length: 6 }, (_, i) => {
          const angle = Math.PI + (i / 6) * Math.PI * 2;
          return (
            <line
              key={i}
              x1={L / 2}
              y1={W / 2}
              x2={L / 2 + (Math.cos(angle) * L) / 2}
              y2={W / 2 + (Math.sin(angle) * W) / 2}
            />
          );
        })}
        <circle cx={L / 2} cy={W / 2} r={Math.max(0.8, Math.min(L, W) * 0.09)} fill={sliceInk} stroke="none" />
      </g>
    ) : null;

  // Suggest facets without real geometry: an inscribed hexagon with short
  // radial cuts toward the edge; for octagons (cornerless cubes) an inscribed
  // diamond echoes the corner-cut faces instead.
  const facetVertices = Array.from({ length: 6 }, (_, i) => {
    const angle = (i / 6) * Math.PI * 2 + Math.PI / 6;
    return [Math.cos(angle), Math.sin(angle)] as const;
  });
  const facetOverlay = !visual.faceted ? null : visual.shape === "octagon" ? (
    <polygon
      points={`${L / 2},${W * 0.1} ${L * 0.9},${W / 2} ${L / 2},${W * 0.9} ${L * 0.1},${W / 2}`}
      fill="none"
      stroke="white"
      strokeOpacity={0.3}
      strokeWidth={0.75}
    />
  ) : (
    <g stroke="white" strokeOpacity={0.35} strokeWidth={0.75} fill="none">
      <polygon
        points={facetVertices
          .map(([cx, cy]) => `${L / 2 + cx * L * 0.3},${W / 2 + cy * W * 0.3}`)
          .join(" ")}
      />
      {facetVertices.map(([cx, cy], i) => (
        <line
          key={i}
          x1={L / 2 + cx * L * 0.3}
          y1={W / 2 + cy * W * 0.3}
          x2={L / 2 + cx * L * 0.46}
          y2={W / 2 + cy * W * 0.46}
        />
      ))}
    </g>
  );

  return (
    <g>
      <defs>
        {gradient}
        <clipPath id={clipId}>
          <Shape />
        </clipPath>
      </defs>
      <Shape
        fill={`url(#${gradId})`}
        fillOpacity={visual.finish === "transparent" ? 0.7 : 1}
        stroke={shade(c, -0.35)}
        strokeOpacity={0.5}
        strokeWidth={0.75}
      />
      <g clipPath={`url(#${clipId})`}>
        {faceImage ? (
          // The photo is the stone's real face: it replaces the generated
          // pattern, and its own highlights replace the gloss below. A quarter
          // turn swaps the photo's width and height, so it is fit to the
          // rotated box and then turned about the stone's center.
          <image
            href={faceImage.href}
            x={0}
            y={0}
            width={faceImage.rotation % 180 ? W : L}
            height={faceImage.rotation % 180 ? L : W}
            transform={`translate(${L / 2} ${W / 2}) rotate(${faceImage.rotation}) translate(${(faceImage.rotation % 180 ? -W : -L) / 2} ${(faceImage.rotation % 180 ? -L : -W) / 2})`}
            preserveAspectRatio="xMidYMid slice"
          />
        ) : (
          <>
            {patternMarks}
            {sliceOverlay}
            {facetOverlay}
          </>
        )}
      </g>
      {!faceImage &&
        (visual.finish === "glossy" ||
          visual.finish === "pearl" ||
          visual.finish === "transparent") && (
        <ellipse
          cx={L * 0.32}
          cy={W * 0.26}
          rx={L * 0.14}
          ry={W * 0.1}
          fill="white"
          opacity={visual.finish === "pearl" ? 0.35 : 0.55}
        />
      )}
    </g>
  );
});

interface BeadSwatchProps {
  visual: BeadVisual | null;
  /** Max rendered size in px; the bead is scaled to fit. */
  size?: number;
  seed?: string;
  className?: string;
  /** Bezel setting to frame a cabochon in; see `Bead`. */
  setting?: BeadVisual | null;
  /** Face photo of a cabochon; see `Bead`. */
  face?: FaceImage | null;
}

/** Standalone swatch for palettes and previews, scaled to fit `size`. */
export default function BeadSwatch({
  visual,
  size = 28,
  seed,
  className,
  setting,
  face,
}: BeadSwatchProps) {
  if (!visual) {
    return (
      <svg width={size} height={size} className={className} aria-label="No visual yet">
        <circle
          cx={size / 2}
          cy={size / 2}
          r={size / 2 - 2}
          fill="#f3f4f6"
          stroke="#d1d5db"
          strokeDasharray="3 2"
        />
        <text
          x="50%"
          y="54%"
          dominantBaseline="middle"
          textAnchor="middle"
          fontSize={size * 0.5}
          fill="#9ca3af"
        >
          ?
        </text>
      </svg>
    );
  }

  const composed =
    setting && visual.shape === "cabochon" && setting.shape === "bezel" ? setting : null;
  // Scale to the element's footprint — the setting's box when framed.
  // A bezel connector's end loops sit outside its box, so they count too.
  const loopMm = connectorLoopMm(composed ?? visual);
  const extentMm = composed
    ? Math.max(settingBoxPx(composed, 1, visual).L + 2 * loopMm, settingBoxPx(composed, 1, visual).W, 1)
    : Math.max(visual.length_mm + 2 * loopMm, visual.width_mm, 1);
  const pxPerMm = size / extentMm;
  const box = composed
    ? settingBoxPx(composed, pxPerMm, visual)
    : { L: visual.length_mm * pxPerMm, W: visual.width_mm * pxPerMm };
  // A hanging cabochon is drawn turned as the board places it, so the preview
  // matches the strand. A quarter or three-quarter turn swaps the footprint's
  // width and height. The face photo is turned back by the same amount.
  // A stone set in a bezel connector is turned as the connector is.
  const turn =
    composed && linksInline(composed)
      ? inlineTurn(composed)
      : turnsOnString(visual, composed)
        ? stoneTurn(visual, composed ? true : undefined)
        : 0;
  const swapped = turn % 180 !== 0;
  const footL = box.L + 2 * loopMm * pxPerMm;
  const w = Math.max(2, swapped ? box.W : footL);
  const h = Math.max(2, swapped ? footL : box.W);
  return (
    <svg
      width={w}
      height={h}
      viewBox={`0 0 ${w} ${h}`}
      className={className}
      overflow="visible"
    >
      <g
        transform={`translate(${w / 2} ${h / 2}) rotate(${turn}) translate(${-box.L / 2} ${-box.W / 2})`}
      >
        <Bead
          visual={visual}
          pxPerMm={pxPerMm}
          seed={seed}
          setting={composed}
          face={face ? { ...face, rotation: face.rotation - turn } : null}
        />
      </g>
    </svg>
  );
}
