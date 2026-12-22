import { NextRequest, NextResponse } from "next/server";
import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { schemaFailed, UNPARSED_RESULT_ERROR } from "@/lib/ai-response";
import { z } from "zod";
import { BeadVisualSchema, normalizeOrientation } from "@/lib/bead-visual";
import { getSupabaseConfig } from "@/lib/supabase-config";
import { authorizedUser, isOwnUpload } from "@/lib/api-token";
import { enforceRateLimit } from "@/lib/rate-limit";
import { NAMING_CONVENTION } from "@/lib/naming";
import { CATEGORY_GUIDE, normalizeCategory } from "@/lib/categories";
import { SIZE_BASES } from "@/lib/photo-analysis";

export const maxDuration = 60;

// Reads one material from a photo the owner took (GRA-9, GRA-50): the visual
// spec for drawing it, plus what the photo can tell about the stock itself —
// a name and category for a material that doesn't have one yet, how big it
// is and how that was judged, and how many pieces are in the picture. The
// client decides what to apply: an existing material shows every change for
// confirmation, a new one fills its form. Same transient-storage flow as
// receipt processing: the client uploads to the receipts bucket, this route
// gets only the path and deletes the file in a finally block. Nothing is
// written to the DB here.

const BUCKET = "receipts";
// Path ownership and shape are checked with isOwnUpload() in POST.
const IMAGE_EXTENSIONS = ["jpg", "jpeg", "png", "gif", "webp"] as const;
const ACCEPTED_IMAGE_TYPES = ["image/jpeg", "image/png", "image/gif", "image/webp"] as const;
type AcceptedImageType = (typeof ACCEPTED_IMAGE_TYPES)[number];

const RequestSchema = z.object({
  path: z.string().min(1).max(200),
  mediaType: z.enum(ACCEPTED_IMAGE_TYPES),
  /** The material's name, when it has one: it identifies the stone. Absent
   * for a material being added from the photo. */
  material_name: z.string().trim().min(1).max(300).optional(),
  /** Context for a new material, e.g. the lot it is being sorted out of. */
  hint: z.string().trim().max(400).optional(),
});

const ResponseSchema = z.object({
  name: z
    .string()
    .describe(
      "The material's name under the naming convention. When the owner gave a name, return it unchanged unless the photo plainly contradicts it."
    ),
  category: z
    .string()
    .describe(CATEGORY_GUIDE),
  visual: BeadVisualSchema,
  size_basis: z
    .enum(SIZE_BASES)
    .describe(
      "How length_mm/width_mm were found: 'ruler' = measured against a ruler, calipers, bead board or grid mat in the photo; 'reference' = judged against a known object (fingers, a coin, a standard bead); 'name' = taken from the size in the name; 'typical' = a usual size for this kind of item, nothing in the photo or name to go by."
    ),
  count: z
    .number()
    .int()
    .nullable()
    .describe(
      "How many separate pieces of this material the photo shows. Null for chain, wire, cord and thread (sold by length), and null when the photo is a close-up of one or a few pieces picked out to show the look rather than the stock (a single bead in fingers, a stone on a ruler)."
    ),
  count_exact: z
    .boolean()
    .describe(
      "True only when every piece is plainly visible and separately countable, so the count is the whole stock shown: pieces spread out, a full tray. False for a pile, a bag, a strand where pieces hide each other, or anything estimated."
    ),
});

function promptFor(name: string | undefined, hint: string | undefined) {
  const subject = name
    ? `This photo shows the jewelry material named "${name}". Produce the visual spec for drawing one element of it on a virtual beading board, and report its size and how many pieces are shown.`
    : `This photo shows a jewelry material the owner is adding to inventory. Identify it, name it, and produce the visual spec for drawing one element of it on a virtual beading board, and report its size and how many pieces are shown.`;
  return `${subject}${hint ? `\n\nContext from the owner: ${hint}` : ""}

- The photo is the primary evidence: read the true colors, secondary color, finish (matte/glossy/metallic/pearl/transparent), pattern (solid/marbled/speckled/banded), faceting, and shape directly from it. Prefer what you see over what the name implies.
- Dimensions: when the photo has a ruler, calipers, bead board or grid mat, measure against it — it outranks a size in the name, which is often the seller's nominal size. Otherwise use sizes stated in the name; otherwise estimate from context (fingers, a coin, strand curvature) or typical sizes for the item type. Say which in size_basis. length_mm runs along the stringing hole; width_mm is the visible diameter. For 'chain', length_mm is always 25.4 (one 1-inch segment).
- Non-bead components use the component shapes: 'chain' (set chain_style from the links), 'jump-ring', 'lobster-clasp', 'toggle-clasp', 'hook-clasp' (S-hooks, hooks), 'spring-ring-clasp', 'connector' (a link with a loop or hole at each end; set outline to its shape, e.g. flower, leaf, hexagon, or null for a plain bar), 'figure-eight' (infinity links), 'triangle' (triangle charms), 'cabochon' (flat-backed focal stones; length_mm is the long axis), 'bezel' (bezel settings / pendant blanks — length_mm/width_mm are the whole piece, recess_length_mm/recess_width_mm/recess_outline the recess the stone fits), 'bail' (pinch bails — length_mm is the width along the strand), 'pendant' for ready-made charms and pendants (metal charms, carved or drilled stone pendants; set outline to their shape and drill to how they hang: a loop at the top is 'front-back').
- For cabochons and bezel settings, set 'outline' to the face (or recess) shape you see: 'oval' (also round), 'rectangle' (also square/cushion), 'triangle', 'pentagon', 'hexagon', 'teardrop', 'marquise', 'stalactite' (lumpy slice with concentric rings), 'trapiche' (six radial spokes), or 'freeform'. Null for every other shape. For a cabochon, set 'drill' only if a hole is visible; otherwise null.
- For a triangle, pentagon, hexagon, octagon, rectangle or star outline, set 'way_up' when the photo shows how the piece hangs or sits in its setting (a loop, bail or hole marks the top): 'point' for a point or corner at the top, 'flat' for a flat side at the top. Null when the photo doesn't show which end is up.
- Count only pieces of this one material. If the photo shows several different materials, describe and count the one that is most prominent.
- Name: identify the stone or metal as specifically as the photo allows; when unsure between two stones, choose the likelier one rather than naming both. Use the size you measured or judged.

${NAMING_CONVENTION}`;
}

// Storage calls run with the caller's session token: the receipts bucket is
// authenticated-only since the 0006 lockdown and owner-scoped since 0011, and
// the route holds no service key. authorizedUser() has already validated the
// header (and isOwnUpload() the path against its id) by the time this runs.
function storageConfig(authHeader: string | null) {
  const config = getSupabaseConfig();
  if (!config || !authHeader) return null;
  return {
    objectUrl: `${config.url}/storage/v1/object/${BUCKET}`,
    headers: { Authorization: authHeader, apikey: config.key },
  };
}

export async function POST(request: NextRequest) {
  const user = await authorizedUser(request);
  if (!user) {
    return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  }
  const limited = await enforceRateLimit(request, "analyze-photo");
  if (limited) return limited;
  if (!process.env.ANTHROPIC_API_KEY) {
    return NextResponse.json(
      { error: "ANTHROPIC_API_KEY is not configured on the server." },
      { status: 500 }
    );
  }

  let body: z.infer<typeof RequestSchema>;
  try {
    body = RequestSchema.parse(await request.json());
  } catch {
    return NextResponse.json(
      { error: "Body must include a storage path and an image mediaType." },
      { status: 400 }
    );
  }
  if (!isOwnUpload(body.path, user.id, IMAGE_EXTENSIONS)) {
    return NextResponse.json({ error: "Invalid storage path." }, { status: 400 });
  }

  const storage = storageConfig(request.headers.get("authorization"));
  if (!storage) {
    return NextResponse.json(
      { error: "Supabase is not configured on the server." },
      { status: 500 }
    );
  }

  try {
    const download = await fetch(`${storage.objectUrl}/${body.path}`, {
      headers: storage.headers,
    });
    if (!download.ok) {
      return NextResponse.json(
        { error: `Could not read the uploaded photo (${download.status}).` },
        { status: 400 }
      );
    }
    const data = Buffer.from(await download.arrayBuffer()).toString("base64");

    const client = new Anthropic();
    const response = await client.messages.parse({
      model: "claude-opus-5-6",
      max_tokens: 16000,
      thinking: { type: "adaptive" },
      messages: [
        {
          role: "user",
          content: [
            {
              type: "image",
              source: {
                type: "base64",
                media_type: body.mediaType as AcceptedImageType,
                data,
              },
            },
            { type: "text", text: promptFor(body.material_name, body.hint) },
          ],
        },
      ],
      output_config: { effort: "high", format: zodOutputFormat(ResponseSchema) },
    });

    if (response.stop_reason === "refusal") {
      return NextResponse.json(
        { error: "The model declined to process this photo." },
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

    const visual = normalizeOrientation(parsed.visual);
    return NextResponse.json({
      ...parsed,
      name: parsed.name.trim() || body.material_name || "",
      category: normalizeCategory(parsed.category),
      visual: visual.shape === "chain" ? { ...visual, length_mm: 25.4 } : visual,
      // A count below one is no count.
      count: parsed.count !== null && parsed.count >= 1 ? parsed.count : null,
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
  } finally {
    // Photos are transient — clean up regardless of outcome.
    await fetch(`${storage.objectUrl}/${body.path}`, {
      method: "DELETE",
      headers: storage.headers,
    }).catch(() => {});
  }
}
