import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { authorizedUser, isOwnDesignPhoto } from "@/lib/api-token";
import {
  cleanList,
  cleanTitle,
  EtsyError,
  etsyAccess,
  etsyErrorResponse,
  etsyFetch,
  TAG_RULES,
  MATERIAL_RULES,
} from "@/lib/etsy-server";
import { getSupabaseConfig } from "@/lib/supabase-config";
import { PackageSchema } from "@/lib/shipping";
import { MAX_DESIGN_PHOTOS } from "@/lib/types";
import type { EtsyPublishResult } from "@/lib/etsy";

// Publishes a design's listing to Etsy as a DRAFT (GRA-37): createDraftListing
// with the listing text, then the design's photos uploaded in order (rank 1 is
// the primary). Drafts aren't visible to buyers; the seller reviews and
// activates it on Etsy. Photos are read from design-photos with the caller's
// token, as generate-listing does.

export const maxDuration = 60;

const PHOTO_BUCKET = "design-photos";
/** How often, and after how long, a photo upload is sent again when Etsy
 * says the listing is still locked by the previous edit (409). */
const LOCK_RETRIES = 3;
const LOCK_WAIT_MS = 1500;
/** Photo uploads stop this long after the request starts, well inside
 * maxDuration: if the function were cut off after the draft exists, the
 * browser would never learn of the draft and would invite a duplicate. The
 * photos left over are reported like any other photo failure. The 20 s left
 * covers an upload already under way, including its rate-limit waits. */
const PHOTO_BUDGET_MS = 40_000;
const OUT_OF_TIME = "not uploaded, the publish ran out of time. Add it on Etsy";

const BodySchema = z.object({
  title: z.string().min(1).max(1000),
  description: z.string().min(1).max(20000),
  tags: z.array(z.string().max(200)).max(50),
  materials: z.array(z.string().max(200)).max(50).optional(),
  price: z.number().positive(),
  taxonomy_id: z.number().int().positive(),
  shipping_profile_id: z.number().int().positive(),
  readiness_state_id: z.number().int().positive().optional(),
  return_policy_id: z.number().int().positive().optional(),
  shop_section_id: z.number().int().positive().optional(),
  package: PackageSchema.optional(),
  who_made: z.literal("i_did"),
  when_made: z.string().regex(/^[a-z0-9_]+$/),
  photo_paths: z.array(z.string().max(300)).max(MAX_DESIGN_PHOTOS),
});

export async function POST(request: NextRequest) {
  const deadline = Date.now() + PHOTO_BUDGET_MS;
  const user = await authorizedUser(request);
  if (!user) return NextResponse.json({ error: "Unauthorized." }, { status: 401 });

  let body: z.infer<typeof BodySchema>;
  try {
    body = BodySchema.parse(await request.json());
  } catch {
    return NextResponse.json({ error: "Invalid publish request." }, { status: 400 });
  }
  if (!body.photo_paths.every((p) => isOwnDesignPhoto(p, user.id))) {
    return NextResponse.json({ error: "Invalid photo path." }, { status: 400 });
  }
  const authHeader = request.headers.get("authorization")!;

  try {
    const access = await etsyAccess(authHeader, user.id);
    if (!access) throw new EtsyError(400, "Connect your Etsy shop first (or reconnect).");
    const { accessToken, shopId } = access;

    const form = new URLSearchParams({
      quantity: "1",
      title: cleanTitle(body.title),
      description: body.description,
      price: body.price.toFixed(2),
      who_made: body.who_made,
      when_made: body.when_made,
      taxonomy_id: String(body.taxonomy_id),
      is_supply: "false",
      type: "physical",
      shipping_profile_id: String(body.shipping_profile_id),
    });
    const tags = cleanList(body.tags, ...TAG_RULES);
    if (tags.length) form.set("tags", tags.join(","));
    const materials = cleanList(body.materials ?? [], ...MATERIAL_RULES);
    if (materials.length) form.set("materials", materials.join(","));
    if (body.readiness_state_id) form.set("readiness_state_id", String(body.readiness_state_id));
    if (body.return_policy_id) form.set("return_policy_id", String(body.return_policy_id));
    if (body.shop_section_id) form.set("shop_section_id", String(body.shop_section_id));
    // The design's packaged weight and size (GRA-65). Calculated shipping
    // profiles price from them, so Etsy rejects the draft without these.
    if (body.package) {
      for (const [key, value] of Object.entries(body.package)) form.set(key, String(value));
    }

    const listing = await etsyFetch<{ listing_id: number }>(
      `/application/shops/${shopId}/listings`,
      {
        method: "POST",
        accessToken,
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: form,
      }
    );

    // The draft exists now; a photo failure is reported, not fatal. The photos
    // are read from storage together, then sent to Etsy one at a time: Etsy
    // locks a listing while it's being edited and answers 409 to a second
    // upload that arrives meanwhile, so parallel uploads lost most photos.
    // Each sets its own rank, so order is kept.
    const config = getSupabaseConfig();
    const reads = body.photo_paths.map(async (path) => {
      if (!config) throw new Error("Supabase is not configured on the server.");
      const res = await fetch(`${config.url}/storage/v1/object/${PHOTO_BUCKET}/${path}`, {
        headers: { Authorization: authHeader, apikey: config.key },
      });
      if (!res.ok) throw new Error(`couldn't read it (${res.status})`);
      return res.blob();
    });
    // A read that fails is reported in the loop below, when its turn comes.
    reads.forEach((read) => read.catch(() => {}));

    /** One photo to Etsy. The lock can outlast the previous edit's reply by a
     * moment, so a 409 is waited out and sent again. */
    const upload = async (blob: Blob, path: string, rank: number) => {
      for (let attempt = 0; ; attempt++) {
        if (Date.now() > deadline) throw new Error(OUT_OF_TIME);
        const image = new FormData();
        image.set("image", blob, path.split("/").pop()!);
        image.set("rank", String(rank));
        try {
          await etsyFetch(`/application/shops/${shopId}/listings/${listing.listing_id}/images`, {
            method: "POST",
            accessToken,
            body: image,
          });
          return;
        } catch (e) {
          if (!(e instanceof EtsyError && e.status === 409) || attempt >= LOCK_RETRIES) throw e;
          await new Promise((resolve) => setTimeout(resolve, LOCK_WAIT_MS));
        }
      }
    };
    const photoErrors: string[] = [];
    for (const [i, path] of body.photo_paths.entries()) {
      try {
        await upload(await reads[i], path, i + 1);
      } catch (e) {
        photoErrors.push(`Photo ${i + 1}: ${e instanceof Error ? e.message : "upload failed"}`);
      }
    }

    const result: EtsyPublishResult = {
      listing_id: listing.listing_id,
      listing_url: `https://www.etsy.com/listing/${listing.listing_id}`,
      edit_url: `https://www.etsy.com/your/shops/me/listing-editor/edit/${listing.listing_id}`,
      photo_errors: photoErrors,
    };
    return NextResponse.json(result);
  } catch (error) {
    return etsyErrorResponse(error);
  }
}
