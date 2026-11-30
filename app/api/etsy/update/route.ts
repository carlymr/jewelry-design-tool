import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { authorizedUser } from "@/lib/api-token";
import {
  cleanList,
  cleanTitle,
  EtsyError,
  etsyAccess,
  etsyErrorResponse,
  etsyFetch,
  MATERIAL_RULES,
  ownedListing,
  TAG_RULES,
} from "@/lib/etsy-server";
import { PackageSchema } from "@/lib/shipping";
import type { EtsyUpdateResult } from "@/lib/etsy";

// Updates an existing listing in the connected shop from a design (GRA-59).
// Only the fields the request names are changed, so the owner's preview decides
// what is sent. Photos are never touched.
//
// Text (title, description, tags, materials) and the packaged weight and size
// (GRA-65) go through updateListing. Price
// does not live there: it is part of the listing's inventory, which Etsy only
// replaces as a whole. So the price is changed only for the simple case, one
// product with one offering, by sending back the inventory Etsy returned with
// the price swapped. Anything with variations is left alone and reported.

export const maxDuration = 60;

const BodySchema = z
  .object({
    listing_id: z.number().int().positive(),
    title: z.string().min(1).max(1000).optional(),
    description: z.string().min(1).max(20000).optional(),
    tags: z.array(z.string().max(200)).max(50).optional(),
    materials: z.array(z.string().max(200)).max(50).optional(),
    // Bounded: this goes to a live listing, and Etsy's floor is $0.20.
    price: z.number().min(0.2).max(50000).optional(),
    package: PackageSchema.optional(),
  })
  .refine(
    (b) =>
      [b.title, b.description, b.tags, b.materials, b.price, b.package].some(
        (v) => v !== undefined
      ),
    "Nothing to update."
  );

interface Inventory {
  products: {
    sku?: string;
    property_values?: {
      property_id: number;
      property_name?: string;
      scale_id?: number | null;
      value_ids?: number[];
      values?: string[];
    }[];
    offerings: {
      quantity: number;
      is_enabled: boolean;
      readiness_state_id?: number | null;
    }[];
  }[];
  price_on_property?: number[];
  quantity_on_property?: number[];
  sku_on_property?: number[];
}

export async function POST(request: NextRequest) {
  const user = await authorizedUser(request);
  if (!user) return NextResponse.json({ error: "Unauthorized." }, { status: 401 });

  let body: z.infer<typeof BodySchema>;
  try {
    body = BodySchema.parse(await request.json());
  } catch {
    return NextResponse.json({ error: "Invalid update request." }, { status: 400 });
  }

  try {
    const access = await etsyAccess(request.headers.get("authorization")!, user.id);
    if (!access) throw new EtsyError(400, "Connect your Etsy shop first (or reconnect).");
    const { accessToken, shopId } = access;
    // Refuses a listing that isn't in the connected shop.
    await ownedListing(access, body.listing_id);

    const result: EtsyUpdateResult = { updated: [], price_note: null };

    // A value that cleans to nothing would blank the field on the live listing
    // (or be refused), so it's rejected here, before anything is sent. Clearing
    // a field isn't something this route does.
    const form = new URLSearchParams();
    const setNonEmpty = (field: string, value: string) => {
      if (!value) throw new EtsyError(400, `The ${field} would be empty after Etsy's text rules.`);
      form.set(field, value);
    };
    if (body.title !== undefined) setNonEmpty("title", cleanTitle(body.title));
    if (body.description !== undefined) setNonEmpty("description", body.description.trim());
    if (body.tags !== undefined) setNonEmpty("tags", cleanList(body.tags, ...TAG_RULES).join(","));
    if (body.materials !== undefined) {
      setNonEmpty("materials", cleanList(body.materials, ...MATERIAL_RULES).join(","));
    }
    const sent = [...form.keys()];
    if (body.package) {
      for (const [key, value] of Object.entries(body.package)) form.set(key, String(value));
      sent.push("package");
    }
    if (sent.length > 0) {
      await etsyFetch(`/application/shops/${shopId}/listings/${body.listing_id}`, {
        method: "PATCH",
        accessToken,
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: form,
      });
      result.updated.push(...sent);
    }

    if (body.price !== undefined) {
      // The text is already saved by now, so a price problem is reported, not
      // thrown: the owner needs to know which half went through.
      try {
        // Stock is read and written back with nothing awaited in between, to
        // keep the window for a sale landing mid-update as short as possible.
        const inventory = await etsyFetch<Inventory>(
          `/application/listings/${body.listing_id}/inventory`,
          { accessToken }
        );
        const product = inventory.products.length === 1 ? inventory.products[0] : null;
        const offering = product?.offerings.length === 1 ? product.offerings[0] : null;
        if (!product || !offering) {
          result.price_note =
            "The price wasn't changed: this listing has variations, so set its prices on Etsy.";
        } else {
          await etsyFetch(`/application/listings/${body.listing_id}/inventory`, {
            method: "PUT",
            accessToken,
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              products: [
                {
                  sku: product.sku ?? "",
                  property_values: (product.property_values ?? []).map((p) => ({
                    property_id: p.property_id,
                    property_name: p.property_name,
                    // Left out when there's no scale, not sent as null.
                    ...(p.scale_id != null ? { scale_id: p.scale_id } : {}),
                    value_ids: p.value_ids ?? [],
                    values: p.values ?? [],
                  })),
                  offerings: [
                    {
                      price: Number(body.price.toFixed(2)),
                      // Stock and visibility are sent back exactly as read.
                      quantity: offering.quantity,
                      is_enabled: offering.is_enabled,
                      ...(offering.readiness_state_id
                        ? { readiness_state_id: offering.readiness_state_id }
                        : {}),
                    },
                  ],
                },
              ],
              price_on_property: inventory.price_on_property ?? [],
              quantity_on_property: inventory.quantity_on_property ?? [],
              sku_on_property: inventory.sku_on_property ?? [],
            }),
          });
          result.updated.push("price");
        }
      } catch (e) {
        // Etsy's own reason is useful to the owner; anything else stays in the log.
        if (!(e instanceof EtsyError)) console.error("Etsy price update failed", e);
        result.price_note = `The price wasn't changed: ${
          e instanceof EtsyError ? e.message : "the update didn't go through"
        }. Set it on Etsy, or try again.`;
      }
    }

    return NextResponse.json(result);
  } catch (error) {
    return etsyErrorResponse(error);
  }
}
