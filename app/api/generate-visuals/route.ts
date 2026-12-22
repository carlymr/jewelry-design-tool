import { NextRequest, NextResponse } from "next/server";
import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { schemaFailed, UNPARSED_RESULT_ERROR } from "@/lib/ai-response";
import { z } from "zod";
import { BeadVisualSchema, normalizeOrientation } from "@/lib/bead-visual";
import { isAuthorized } from "@/lib/api-token";
import { enforceRateLimit } from "@/lib/rate-limit";

export const maxDuration = 120;

// Fallback visual generation from material names alone, for materials that
// didn't come through the receipt path (CSV imports, hand-entered items,
// legacy inventory). Receipt-imported materials get photo-informed visuals
// from the extraction route instead. The client writes the results to the DB
// (same pattern as the rest of the inventory CRUD).

const MAX_BATCH = 60;

const RequestSchema = z.object({
  materials: z
    .array(z.object({ id: z.string(), name: z.string().min(1) }))
    .min(1)
    .max(MAX_BATCH),
});

const ResponseSchema = z.object({
  visuals: z.array(
    z.object({
      id: z.string().describe("The material id this visual belongs to, copied exactly"),
      visual: BeadVisualSchema,
    })
  ),
});

const PROMPT = `For each jewelry material below, produce a visual spec describing how to draw one element of it on a virtual beading board.

- Infer color, finish, and pattern from the material name (e.g. ocean jasper is typically mottled sea-green and glossy; hematite is dark metallic gray).
- length_mm is the dimension along the stringing hole — how far one element advances a strand. For an "8x4mm rondelle" that is 4; for an "8mm round" it is 8. If no size is given, use a sensible default for the item type.
- width_mm is the visible diameter perpendicular to the hole.
- Non-bead components get component shapes: 'chain' for link chain (chain_style from a style word in the name: Cable, Curb, Rolo, Box, Figaro, Rope, Snake, Ball, Figure 8; length_mm always 25.4 — one placed element is a 1-inch segment; width_mm is the link width), 'jump-ring', 'lobster-clasp' (typical 12x6mm), 'toggle-clasp', 'hook-clasp' for S-hooks and hook clasps, 'spring-ring-clasp' for spring ring clasps, 'connector' for links with a loop at each end (set outline from a shape word in the name — Flower, Leaf, Hexagon, Octagon, Oval, Round, Heart, Star, Butterfly, S-Shape — or null for a plain bar), 'figure-eight' for infinity links and double-ring connectors, 'triangle' for triangle charms, 'bezel' for bezel settings / pendant blanks / cabochon bases (recess_length_mm/recess_width_mm = the recess the stone fits, read from the size in the name; length_mm/width_mm = the whole piece, which names rarely state, so estimate it as the recess plus a 2–3 mm frame on each side; recess_outline from the shape word, outline the same unless the name describes a different frame), 'bail' for pinch bails and pendant bails (length_mm = width along the strand; small ≈ 5x8mm, big ≈ 8x14mm) and open geometric shapes, 'cabochon' for flat-backed focal stones (use the stone's real dimensions — cabochons are large, e.g. 25x18mm; length_mm is the long axis). Metal components are almost always metallic finish in gold or silver tones, 'pendant' for ready-made charms and pendants (metal charms, carved or drilled stone pendants; set outline to their shape and drill to how they hang: a loop at the top is 'front-back').
- For cabochons and bezel settings, set 'outline' from the shape word in the name (Oval/Round → 'oval', Rectangle/Square/Cushion → 'rectangle', Triangle → 'triangle', Pentagon → 'pentagon', Hexagon → 'hexagon', Teardrop/Pear → 'teardrop', Marquise → 'marquise', stalactite/agate slice → 'stalactite', trapiche slice → 'trapiche', Freeform → 'freeform'); null when the name has none. Everything else gets null.
- Copy each material's id exactly and return one visual per material.

Materials:
`;

export async function POST(request: NextRequest) {
  if (!(await isAuthorized(request))) {
    return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  }
  const limited = await enforceRateLimit(request, "generate-visuals");
  if (limited) return limited;
  if (!process.env.ANTHROPIC_API_KEY) {
    return NextResponse.json(
      { error: "ANTHROPIC_API_KEY is not configured on the server." },
      { status: 500 }
    );
  }

  let materials: { id: string; name: string }[];
  try {
    materials = RequestSchema.parse(await request.json()).materials;
  } catch {
    return NextResponse.json(
      { error: `Body must be { materials: [{ id, name }] } with 1–${MAX_BATCH} entries.` },
      { status: 400 }
    );
  }

  const listing = materials.map((m) => `- id: ${m.id} | name: ${m.name}`).join("\n");

  try {
    const client = new Anthropic();
    const response = await client.messages.parse({
      model: "claude-sonnet-5-6",
      max_tokens: 16000,
      thinking: { type: "adaptive" },
      messages: [{ role: "user", content: PROMPT + listing }],
      output_config: { effort: "high", format: zodOutputFormat(ResponseSchema) },
    });

    if (response.stop_reason === "refusal") {
      return NextResponse.json(
        { error: "The model declined to process this request." },
        { status: 422 }
      );
    }

    // A schema failure's content can be empty or cut short: discard it.
    const parsed = schemaFailed(response) ? null : response.parsed_output;
    if (!parsed) {
      return NextResponse.json(
        { error: UNPARSED_RESULT_ERROR },
        { status: 502 }
      );
    }

    // Only return visuals for ids we were actually asked about.
    const known = new Set(materials.map((m) => m.id));
    return NextResponse.json({
      visuals: parsed.visuals
        .filter((v) => known.has(v.id))
        .map((v) => ({ ...v, visual: normalizeOrientation(v.visual) })),
    });
  } catch (error) {
    if (error instanceof Anthropic.RateLimitError) {
      return NextResponse.json(
        { error: "Rate limited by the Anthropic API. Try again in a minute." },
        { status: 429 }
      );
    }
    if (error instanceof Anthropic.AnthropicError && !(error instanceof Anthropic.APIError)) {
      // Structured-output parse failure (truncated or schema-invalid JSON).
      return NextResponse.json({ error: UNPARSED_RESULT_ERROR }, { status: 502 });
    }
    if (error instanceof Anthropic.APIError) {
      return NextResponse.json(
        { error: `Anthropic API error (${error.status}): ${error.message}` },
        { status: 502 }
      );
    }
    const message = error instanceof Error ? error.message : "Unknown error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
