import { NextRequest, NextResponse } from "next/server";
import { authorizedUser } from "@/lib/api-token";
import { etsyAccess, EtsyError, etsyErrorResponse, ownedListing } from "@/lib/etsy-server";
import type { EtsyListingDetail } from "@/lib/etsy";

// GET ?id=: one of the connected shop's listings with its title, description
// and image ids (GRA-53). The image bytes come from listing-image.

export async function GET(request: NextRequest) {
  const user = await authorizedUser(request);
  if (!user) return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  const id = request.nextUrl.searchParams.get("id") ?? "";
  if (!/^\d+$/.test(id)) return NextResponse.json({ error: "Invalid listing." }, { status: 400 });
  try {
    const access = await etsyAccess(request.headers.get("authorization")!, user.id);
    if (!access) throw new EtsyError(400, "Connect your Etsy shop first (or reconnect).");
    const listing = await ownedListing(access, Number(id));
    const body: EtsyListingDetail = {
      listing_id: listing.listing_id,
      title: listing.title,
      description: listing.description,
      url: listing.url,
      tags: listing.tags,
      materials: listing.materials,
      price: listing.price,
      image_ids: listing.images.map((i) => i.listing_image_id),
    };
    return NextResponse.json(body);
  } catch (error) {
    return etsyErrorResponse(error);
  }
}
