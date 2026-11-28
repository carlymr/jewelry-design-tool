import { NextRequest, NextResponse } from "next/server";
import { authorizedUser } from "@/lib/api-token";
import { EtsyError, etsyErrorResponse, openImageToken } from "@/lib/etsy-server";

// GET ?t=: the bytes of one photo of the connected shop's listing (GRA-53).
// `t` is a token from /api/etsy/listing, sealed for this caller, so the route
// only ever fetches a photo URL that Etsy reported for a listing in their shop
// and makes no Etsy API call of its own (GRA-58: re-checking the listing for
// every photo ran into Etsy's per-second limit).

export const maxDuration = 30;

export async function GET(request: NextRequest) {
  const user = await authorizedUser(request);
  if (!user) return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  try {
    const url = openImageToken(request.nextUrl.searchParams.get("t") ?? "", user.id);
    const res = await fetch(url);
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
