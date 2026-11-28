import { NextRequest, NextResponse } from "next/server";
import { authorizedUser } from "@/lib/api-token";
import { etsyAccess, EtsyError, etsyErrorResponse, ownedListing } from "@/lib/etsy-server";

// GET ?id=&image=: the bytes of one image on the connected shop's listing
// (GRA-53). The image is looked up among the listing's own images first, so
// this never fetches an arbitrary URL.

export const maxDuration = 30;

export async function GET(request: NextRequest) {
  const user = await authorizedUser(request);
  if (!user) return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  const id = request.nextUrl.searchParams.get("id") ?? "";
  const image = request.nextUrl.searchParams.get("image") ?? "";
  if (!/^\d+$/.test(id) || !/^\d+$/.test(image)) {
    return NextResponse.json({ error: "Invalid image." }, { status: 400 });
  }
  try {
    const access = await etsyAccess(request.headers.get("authorization")!, user.id);
    if (!access) throw new EtsyError(400, "Connect your Etsy shop first (or reconnect).");
    const listing = await ownedListing(access, Number(id));
    const match = listing.images.find((i) => i.listing_image_id === Number(image));
    if (!match) throw new EtsyError(404, "That image isn't on the listing.");
    const res = await fetch(match.url_fullxfull);
    if (!res.ok) throw new EtsyError(502, `Couldn't download the image (${res.status}).`);
    return new Response(await res.arrayBuffer(), {
      headers: {
        "Content-Type": res.headers.get("content-type") ?? "image/jpeg",
        "Cache-Control": "private, no-store",
      },
    });
  } catch (error) {
    return etsyErrorResponse(error);
  }
}
