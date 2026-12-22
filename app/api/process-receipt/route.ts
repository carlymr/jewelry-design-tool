import { NextRequest, NextResponse } from "next/server";
import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { z } from "zod";
import { BeadVisualSchema, normalizeOrientation } from "@/lib/bead-visual";
import { NAMING_CONVENTION } from "@/lib/naming";
import { getSupabaseConfig } from "@/lib/supabase-config";
import { authorizedUser, isOwnUpload } from "@/lib/api-token";
import { enforceRateLimit } from "@/lib/rate-limit";
import { CATEGORY_GUIDE, normalizeCategory } from "@/lib/categories";

// Long receipts can take a few minutes with adaptive thinking; keep this above
// the SDK-side timeout so Vercel doesn't kill the function mid-generation and
// skip the `finally` cleanup below.
export const maxDuration = 300;

const RECEIPTS_BUCKET = "receipts";

// Path ownership and shape are checked with isOwnUpload() in POST.
const RECEIPT_EXTENSIONS = ["pdf", "jpg", "jpeg", "png", "gif", "webp"] as const;

// The route talks to the Storage REST API directly instead of supabase-js:
// it only needs download + delete, and supabase-js requires a native
// WebSocket at construction time, which breaks server-side on Node < 22
// (this project targets Node 24 — see .nvmrc — but keep the route free of
// supabase-js anyway).
// Storage calls run with the caller's session token: the receipts bucket is
// authenticated-only since the 0006 lockdown and owner-scoped since 0011, and
// the route holds no service key. authorizedUser() has already validated the
// header (and isOwnUpload() the path against its id) by the time this runs.
function storageConfig(authHeader: string | null) {
  const config = getSupabaseConfig();
  if (!config || !authHeader) return null;
  return {
    objectUrl: `${config.url}/storage/v1/object/${RECEIPTS_BUCKET}`,
    headers: { Authorization: authHeader, apikey: config.key },
  };
}

const ACCEPTED_IMAGE_TYPES = ["image/jpeg", "image/png", "image/gif", "image/webp"] as const;
type AcceptedImageType = (typeof ACCEPTED_IMAGE_TYPES)[number];

const ExtractedItemSchema = z.object({
  name: z
    .string()
    .describe(
      'Standardized name in the fixed slot order "[Material] [Type] [Size] [Shape] [Cut]", e.g. "Kyanite Beads 3mm Round Faceted" — no descriptive colors unless part of the stone\'s name, cut words last'
    ),
  category: z
    .string()
    .describe(
      `Material category. ${CATEGORY_GUIDE}`
    ),
  quantity_purchased: z
    .string()
    .describe('Quantity as purchased for this variant, e.g. "200 beads" or "1 spool"'),
  total_price: z
    .number()
    .describe(
      "Price allocated to this variant after discounts (a split line item divides its price across variants)"
    ),
  estimated_units: z
    .number()
    .describe("Estimated individual usable units for this variant (bead count, inches, etc.)"),
  unit_type: z.string().describe("Unit of measure: piece, inch, gram, etc."),
  unit_cost: z.number().describe("Price per unit: total_price / estimated_units"),
  lot: z
    .boolean()
    .describe(
      "true only when the line is a parcel of several or uncounted pieces whose contents cannot be identified from the receipt (sold by weight, 'random mix', a parcel of uncounted stones) — see LOTS; false for every ordinary line, including assortments split into named variants and a single stone the buyer picked from a listing (an item code such as S-16 does not make a line a lot)"
    ),
  source: z
    .object({
      listing_title: z
        .string()
        .describe("The line item's title as printed on the receipt (no cleanup; first 120 characters are enough)"),
      variation: z
        .string()
        .nullable()
        .describe(
          'Variation / personalization / selection text exactly as printed, e.g. "Iron Tiger Eye Gemstone: IR3896 30X24X5MM43CT" or "Length: 6MM 7.5\" · Qty Package: 1" (first 120 characters); null when the line has none'
        ),
      line_price: z
        .number()
        .describe("Price paid for the whole line after discounts (equals total_price for an unsplit line)"),
      page: z
        .number()
        .nullable()
        .describe("1-based page of the receipt the line appears on; null if unknown"),
    })
    .describe("Provenance: what the receipt actually said, so the item can be traced back later"),
  visual: BeadVisualSchema.nullable().describe(
    "Visual spec for anything that can sit on a strand: beads, spacers, chains, clasps, jump rings, connectors, cabochons, pendants and charms, bezel settings and bails. Color comes from the receipt's product photo checked against the material's name — see VISUALS. Null for a lot, and for items that never appear on a strand (wire, cord, thread, tools)."
  ),
});

const OrderSchema = z.object({
  platform: z
    .string()
    .describe('Marketplace or store: "Etsy", "Amazon", "Fire Mountain Gems", or the store name'),
  seller: z
    .string()
    .describe("Shop / seller name on a marketplace order (e.g. the Etsy shop); empty string for a direct store"),
  order_number: z.string().describe("Order or invoice number exactly as printed"),
  order_date: z
    .string()
    .nullable()
    .describe("Order date as YYYY-MM-DD, or null if not shown"),
  total: z.number().nullable().describe("Order total actually charged, or null"),
});

const ReceiptExtractionSchema = z.object({
  order: OrderSchema.nullable().describe(
    "The order this receipt documents; null only if the document has no order header at all"
  ),
  items: z.array(ExtractedItemSchema),
  notes: z
    .string()
    .nullable()
    .describe("Anything ambiguous or worth flagging about the extraction, or null"),
});

const EXTRACTION_PROMPT = `Extract jewelry-making materials from this receipt or invoice.

${NAMING_CONVENTION}

SPLITTING ASSORTMENTS — this is important:
- If a line item contains multiple distinct variants (different sizes, colors, materials, or finishes), split it into one extracted item per variant. Example: "1200Pcs Smooth Round Spacer Beads (4mm, 6mm, 8mm, Silver & Gold)" is 6 distinct items — silver and gold in each of the three sizes.
- This includes mixed strands: a strand whose beads are separable into distinct colors or stones is an assortment even if the listing sells it as one item. "Yellow Red Blue Tiger's Eye Beads" is 3 items (yellow, red, and blue tiger's eye); "Aquamarine Rose Quartz Amethyst Beads" is 3 items (one per stone). This applies even when the beads are the same base material or dyed — a mixed-color strand of dyed cat's eye or tiger's eye still splits into one item per color. The product photo is the deciding evidence: if a jeweler could sort the beads into piles by color, split them; the test is per-bead, not per-strand.
- Do NOT split stones that are multicolored within each individual bead — mookaite, ocean jasper, cherry blossom agate, rhodochrosite banding, rainbow moonstone flash, and the like. Every bead shows the same mix, so it is one material; keep it as a single item (this is the only case where "Multicolor" belongs in a name).
- Divide the total quantity evenly across variants unless the listing states a per-variant count (1200 beads across 6 variants = 200 each).
- Allocate the line item's price across variants in proportion to their unit counts, and compute unit_cost per variant.

LOTS AND UNITEMIZED ASSORTMENTS — the opposite of splitting:
- Split a line only when the receipt actually names its variants (listed colors, sizes, stones, or a photo that shows separable piles). When it does not — "random mix", "assorted shapes and sizes", a bag sold by the pound or gram, a parcel of cabochons sold by carat weight, or one whose title or photo shows many uncounted stones sold together — do NOT invent variants or a piece count. Emit ONE item with lot: true instead; the owner will specify what the bag actually held after sorting it.
- A lot is a parcel of several or uncounted pieces sold together. An item code does not make a line one — shops print codes on single stones and on parcels alike ("ITEM CODE: S-16" is usually ONE picked stone) — and neither does marketplace boilerplate such as "Bulk Lot Options" in a title. The signs of a parcel (pricing by weight, "lot"/"parcel"/"mix"/"assorted" wording for what is shipped, a photo of a pile sold together) mean lot whether or not the line has a code; a coded line with none of them is a single stone — see PICK-YOUR-STONE CABOCHONS.
- Name a lot by what is known: "[Material] [Type] Assortment" or "[Material] [Type] Lot" ("Jasper Beads Assortment", "Mixed Gemstone Cabochon Lot"), and keep the parcel code at the end when the line has one ("Mixed Gemstone Cabochon Lot MI-782") — the code is how the parcel is traced back to its listing photo. The word "Lot" or "Assortment" appears only in the name of an item with lot: true.
- A lot's units describe the parcel as sold: unit_type "carat", "gram", or "pound" with estimated_units = the stated weight when sold by weight; "piece" with the stated count when the listing gives one ("Lot of 15 cabochons"); otherwise unit_type "lot" with estimated_units 1. unit_cost = total_price / estimated_units either way, so quantity × unit_cost is always the lot's price.
- A lot's visual is null — it is never placed on a strand; its contents are.
- A "Personalization: drill style A/C/D" on a lot means the stones arrive drilled; say so in notes.

PICK-YOUR-STONE CABOCHONS — one-of-a-kind stones sold through generic listings:
- Stone shops sell individual cabochons through listings where the buyer picks a specific stone from a photo; the title is then generic (often plural, "Mix Shapes", or keyword-stuffed) and the actual stone is identified only by the variation/personalization line. Selection formats seen in the wild: "IR3896 30X24X5MM43CT" (stone code + L×W×H mm + carat weight), "ITEM CODE: SF-2996 24X11X4 mm", "Number: 11. 25x25x5 mm", "Price & details: 4. 38x23x6 MM, 38 CT", "Choose Your Favorite Number: 1421. 21X12X6 MM", or a calibrated-size choice like "Sizes: 9 mm".
- When such a selection is present, the item is ONE specific stone: quantity_purchased is "1 stone", estimated_units 1, unit_cost = the discounted line price. Take the dimensions from the variation, never the title: "Iron Tiger Eye Cabochon 30x24mm IR3896" (drop the height/thickness and the carat weight from the name; a shape word like Oval/Teardrop/Freeform may follow the size if the receipt photo shows it clearly — omit it rather than guess; the stone's code goes last, see below).
- Identical titles on multiple lines are DIFFERENT one-of-a-kind stones (their selection codes differ) — extract each separately, never merge.
- If the variation names a different stone than the title, trust the variation; seller dropdowns are mislabeled more often than buyer selections.
- A matched "pair" listing is 2 physical stones on one line: quantity 2, estimated_units 2, unit_cost = half the line price.
- Put the stone's identifying code at the END of its name, exactly as printed, when the selection has one: "Tibetan Turquoise Cabochon S-16", "Iron Tiger Eye Cabochon 30x24mm Oval IR3896", "Sunstone Cabochon 24x11mm SF-2996". A bare pick number is written with a "#": "Number: 11. 25x25x5 mm" → "… Cabochon 25x25mm #11". No code in the selection (a calibrated size, say) means none in the name.
- Each picked stone is its own quantity-1 item and never a lot: lot is false and the name has no "Lot", "Parcel" or "Assortment". Never merge two picks into one item with quantity 2, whether they come from different listings or from the same listing with different codes; two lines "ITEM CODE: S-2" and "ITEM CODE: S-16" are two items, "… S-2" and "… S-16". (The matched pair above is the only pick line with quantity 2; it keeps its code too.)
- Calibrated-stone listings (exact size chosen from a dropdown, Etsy quantity may exceed 1) use the chosen size in the name and the real Etsy quantity.

PENDANT BLANKS, BEZEL SETTINGS, AND BAILS:
- Bezel blanks / cabochon bases / pendant settings / mountings are Bezel settings. Name them by finish + type + the RECESS size (the stone they fit), not the outer size: "Antique Silver Plated Brass Mountings 44x37 mm (27 mm blank)" → "Antique Silver Bezel Setting 27mm Round"; "Setting For 30mm Cab, 46x31mm overall" → "Platinum Bezel Setting 30mm Round". Keep the recess shape (Round, Oval, Teardrop, Hexagon…) when stated.
- Bails (pinch bails, pendant bails, leaf/flower/branch bails) are Bails, named finish + "Pinch Bail" + size/style: "Rhodium Sterling Silver Pinch Bail Small Branch".
- The Etsy quantity is almost always 1 for these; the real count is in the variation ("Select Pieces: 5 pcs", "Number of Settings: 5", "quantity: 10 pieces") or a leading number in the title ("10 Hexagonal Charms"). Use it for estimated_units.
- A setting sold WITH a glass cabochon is still one item (the setting); mention the included stone in notes.

PROVENANCE — fill in for every item, and the order header:
- order: platform, shop/seller, order number, date (YYYY-MM-DD), and the total charged. Multi-shop marketplace checkouts print one shop per receipt: use that shop's order number and its own total, not the combined purchase.
- source.listing_title and source.variation are verbatim copies of what the receipt shows — do not normalize them; they're how a stone gets traced back to its listing later. source.line_price is the discounted price for the whole line (an assortment split into variants carries the same line_price on each variant, with total_price being the variant's share). source.page is the receipt page the line is printed on.

NON-SUPPLY LINES:
- Finished jewelry (a completed necklace, bracelet, or pendant-on-chain sold ready to wear) is not a material: category "Other", and flag it in notes.
- Tools (pliers, organizers, glue) get category "Tools" and a null visual.

PRICING:
- Apply any shop discounts, sales, or percentage-off deals shown on the receipt. If an item shows $30.00 with a 70% shop discount, the price paid was $9.00.

VISUALS:
- For each item that can sit on a strand — beads, spacers, chains, clasps, jump rings, connectors, cabochons, pendants and charms, bezel settings, bails — fill in the visual spec.
- When splitting an assortment, give each variant its own visual (the "Silver" variants get silver coloring, the 4mm variants get 4mm dimensions, and so on).

Color, pattern and finish:
- There are two sources: the product photo printed on the receipt, and the material's name. The photo shows the item actually bought, so read color, second color, pattern and finish from it when it is clear — above all for a one-of-a-kind cabochon, whose photo is that very stone. But receipt photos are small thumbnails, often dark, shadowed, color-cast, or showing a whole strand or a pile: check what you read against what the named stone normally looks like. When the thumbnail disagrees with the stone's usual look and nothing in the listing explains it (a dye, a treatment or a variety word), go with the usual look; a stone that is dark with bright streaks or flash (astrophyllite's bronze-gold blades, labradorite, golden obsidian) is not plain black just because a thumbnail reads dark. With no photo, infer from the name (ocean jasper is typically mottled sea-green).
- color is the main body color as the piece looks at arm's length — not its deepest shadow or a highlight. A stone with a pattern gets pattern 'marbled', 'speckled' or 'banded' and color_secondary for the streaks, flecks or bands; a uniform piece is 'solid' with color_secondary null.
- color_family is the family of color: gold or silver for gold- and silver-toned metal, white for off-whites and creams, clear only for colorless transparent pieces, multicolor only when no one color leads.
- Metal (findings, chain, bezel settings, bails, metal charms and connectors) is finish 'metallic', pattern 'solid', colored by its plating: antique silver and gunmetal are darker grays than bright silver; antique bronze, copper and rose gold have their own browns and pinks. Only beads, cabochons and pendants are drawn with a pattern and facets.

Shape and size:
- For a bead, length_mm is the dimension along the stringing hole (an 8x4mm rondelle advances the strand 4mm) and width_mm is the visible diameter. A teardrop bead is the exception: length_mm is always point to round end and width_mm side to side, wherever it is drilled.
- Non-bead components use the component shapes: 'chain' (length_mm always 25.4 — one element is a 1-inch segment; chain_style from the listing's style word), 'jump-ring', 'lobster-clasp', 'toggle-clasp', 'hook-clasp' (S-hooks, hooks), 'spring-ring-clasp', 'connector' (a link with a loop or hole at each end; outline from its shape word, null for a plain bar; length_mm is loop to loop along the strand, width_mm across it), 'figure-eight' (infinity links), 'triangle' (triangle charms), 'cabochon', 'pendant' (ready-made charms and pendants: metal charms, carved or drilled stone pendants; not loose cabochons), 'bezel' (settings/blanks), 'bail' (pinch bails).
- Cabochons and pendants: thickness is not rendered. For a round, oval, rectangle, marquise, hexagon, octagon, star, flower, slice or freeform piece, length_mm is the longer face dimension and width_mm the shorter. A shape with a top and a bottom is sized by the shape instead, whichever number is larger: teardrop/pear = length_mm point to round end; triangle or pentagon = point to opposite flat side; heart, leaf, butterfly, S-shape = top to bottom as it is worn; width_mm is side to side in each case. Listings usually print the larger number first without saying which way it runs: take the larger as length_mm unless the photo plainly shows a piece wider than it is tall (a butterfly, a wide heart, a low triangle).
- Cabochons: color and pattern from the receipt photo of the specific stone whenever one is shown.
- Bezel settings: length_mm/width_mm are the WHOLE piece — from an overall size when the listing gives one ("46x31mm overall"), else the recess plus a 2–3 mm frame on each side. The recess the stone fits goes in recess_length_mm (long side) and recess_width_mm (short side): the listing's stated cabochon or blank size. Always set both for a bezel.
- Bails: length_mm = the bail's width along the strand, width_mm its height (a "small" pinch bail is roughly 5x8mm, "big" about 8x14mm).
- Outline (cabochons, pendants, connectors, bezel settings; null for everything else): set 'outline' from the shape word in the listing or the photo — Oval/Round → 'oval', Rectangle/Square/Cushion/Bar/Diamond → 'rectangle', Triangle → 'triangle', Pentagon → 'pentagon', Hexagon → 'hexagon', Octagon → 'octagon', Teardrop/Pear → 'teardrop', Marquise/Navette → 'marquise', stalactite or agate slices → 'stalactite', trapiche slices → 'trapiche', Freeform/irregular → 'freeform', and 'heart', 'star', 'leaf', 'flower', 's-shape', 'butterfly' (mostly metal charms and connectors). Null when nothing states or shows it. A bezel setting has two: 'outline' is its outer shape and 'recess_outline' the shape of the recess. They are usually the same (a plain oval cup is oval and oval); they differ for a decorative frame (a round recess in a flower or leaf frame).
- Which way up (way_up; only for a triangle, pentagon, hexagon, octagon, rectangle or star outline, null for everything else): 'point' when a point or corner is at the top as the piece hangs, 'flat' when a flat side is. Set it only on evidence. The listing says it: "diamond", "rhombus" or "kite" for a square or rectangle hung from a corner is outline 'rectangle' with way_up 'point'; "point up", "pointed top", "flat top". Or the photo shows which end is the top: a loop, bail, hole, or the loop of a setting marks it. A loose undrilled cabochon has no top yet, so leave it null unless the listing says. Never guess: null draws a triangle, pentagon, hexagon or star point up and an octagon or rectangle flat side up, and the owner can change it.
- Drill (where the hole or loop is; beads, cabochons, pendants and bezel settings, null for other components):
  - Beads: 'top' when the listing says top drilled, side drilled at the top, briolette or drop (the bead dangles below the string); 'center' when it says center drilled, drilled through or length drilled; otherwise null (a teardrop bead is then taken as top-drilled, any other bead as drilled through).
  - Cabochons: 'top' for "top drilled"/"top-drilled"/"side drilled at the top"/"horizontally drilled across the top"; 'center' for "center drilled", "drilled through" or "lengthwise drilled"; 'front-back' when the listing or photo shows a hole through the face near the top; 'both-ends' for "double drilled", "two holes" or "connector"; 'none' for plain undrilled cabs (the default for stone-shop cabs). A personalization like "drill style A/C/D" means drilled in a shop-specific way — use null and mention it in notes rather than guessing.
  - Pendants and charms: 'front-back' for a loop, ring or hole at the top that a jump ring or bail goes through (the usual case, also what null means); 'top' when it is side-drilled across the top so the wire passes straight through; 'center' when drilled through its length like a bead; 'both-ends' for a loop or hole at each end; 'none' when it has no loop or hole at all.
  - Bezel settings: 'both-ends' for a connector setting with a loop at each end; 'none' for a tray with no loop; otherwise null (taken as a setting hanging from its own loop at the top).
- Turn: always null. Which way a piece is turned on the string, which end of a teardrop the hole is at, and which way a placed piece faces are the owner's to set.

ESTIMATING UNITS:
- For bead strands, estimate bead count from strand length and bead size (a 15" strand of 8mm beads is about 48 beads; a 16" strand of 6mm beads is about 67 beads).
- For wire or cord spools, estimate total length in inches.

Ignore lines with no physical goods — shipping, taxes, store credit, coupons. Do NOT drop tools or finished-jewelry lines; categorize those per NON-SUPPLY LINES above. If the document doesn't appear to be a receipt or contains no jewelry materials, return an empty items array and explain in notes.`;

export async function POST(request: NextRequest) {
  const user = await authorizedUser(request);
  if (!user) {
    return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  }
  const limited = await enforceRateLimit(request, "process-receipt");
  if (limited) return limited;
  if (!process.env.ANTHROPIC_API_KEY) {
    return NextResponse.json(
      { error: "ANTHROPIC_API_KEY is not configured on the server." },
      { status: 500 }
    );
  }

  let body: { path?: string; mediaType?: string };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const { path, mediaType } = body;
  if (!path || !mediaType) {
    return NextResponse.json(
      { error: "Request must include a storage `path` and `mediaType`." },
      { status: 400 }
    );
  }
  if (typeof path !== "string" || !isOwnUpload(path, user.id, RECEIPT_EXTENSIONS)) {
    return NextResponse.json({ error: "Invalid storage path." }, { status: 400 });
  }

  const isPdf = mediaType === "application/pdf";
  const isImage = ACCEPTED_IMAGE_TYPES.includes(mediaType as AcceptedImageType);
  if (!isPdf && !isImage) {
    return NextResponse.json(
      { error: `Unsupported file type: ${mediaType}. Upload an image or PDF.` },
      { status: 400 }
    );
  }

  const storage = storageConfig(request.headers.get("authorization"));
  if (!storage) {
    return NextResponse.json(
      { error: "Supabase is not configured on the server." },
      { status: 500 }
    );
  }

  try {
    const download = await fetch(`${storage.objectUrl}/${path}`, {
      headers: storage.headers,
    });
    if (!download.ok) {
      return NextResponse.json(
        { error: `Could not read the uploaded file (${download.status}).` },
        { status: 400 }
      );
    }

    const data = Buffer.from(await download.arrayBuffer()).toString("base64");

    const fileBlock: Anthropic.ContentBlockParam = isPdf
      ? {
          type: "document",
          source: { type: "base64", media_type: "application/pdf", data },
        }
      : {
          type: "image",
          source: {
            type: "base64",
            media_type: mediaType as AcceptedImageType,
            data,
          },
        };

    const client = new Anthropic();
    // Streamed so the SDK's 10-minute non-streaming cap doesn't bound
    // max_tokens: adaptive thinking plus a 40-line receipt's verbatim
    // provenance overflowed a non-streaming budget and truncated the JSON.
    // The stream helper applies the zod output format itself and exposes the
    // result as parsed_output; a truncated or invalid response rejects
    // finalMessage() with an AnthropicError (handled in the catch below).
    const response = await client.messages
      .stream({
        model: "claude-opus-5-5",
        max_tokens: 64000,
        thinking: { type: "adaptive" },
        messages: [
          {
            role: "user",
            content: [fileBlock, { type: "text", text: EXTRACTION_PROMPT }],
          },
        ],
        output_config: { effort: "high", format: zodOutputFormat(ReceiptExtractionSchema) },
      })
      .finalMessage();

    if (response.stop_reason === "refusal") {
      return NextResponse.json(
        { error: "The model declined to process this document." },
        { status: 422 }
      );
    }

    const parsed = response.parsed_output;
    if (!parsed) {
      return NextResponse.json(
        { error: "Could not parse a structured result from the model." },
        { status: 502 }
      );
    }

    return NextResponse.json({
      ...parsed,
      items: parsed.items.map((item) => ({
        ...item,
        category: normalizeCategory(item.category),
        visual: item.visual ? normalizeOrientation(item.visual) : item.visual,
      })),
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
      return NextResponse.json(
        { error: "Could not parse a structured result from the model — try again." },
        { status: 502 }
      );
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
    // Receipts are transient — clean up regardless of outcome.
    await fetch(`${storage.objectUrl}/${path}`, {
      method: "DELETE",
      headers: storage.headers,
    }).catch(() => {});
  }
}
