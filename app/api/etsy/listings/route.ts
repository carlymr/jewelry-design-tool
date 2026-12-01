import { NextRequest, NextResponse } from "next/server";
import { authorizedUser } from "@/lib/api-token";
import { etsyAccess, EtsyError, etsyErrorResponse, etsyFetch } from "@/lib/etsy-server";
import type { EtsyListingSummary } from "@/lib/etsy";

// GET: one page of the connected shop's active listings (GRA-53), or with
// ?state=sold_out its sold-out ones, for the pickers that link a listing to a
// design or create a design from one. Sold-out listings are the pieces that
// sold, so a design made from one is filed under Sold.

const PAGE = 50;

export async function GET(request: NextRequest) {
  const user = await authorizedUser(request);
  if (!user) return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  const offset = Math.max(0, Number(request.nextUrl.searchParams.get("offset") ?? 0) || 0);
  const sold = request.nextUrl.searchParams.get("state") === "sold_out";
  try {
    const access = await etsyAccess(request.headers.get("authorization")!, user.id);
    if (!access) throw new EtsyError(400, "Connect your Etsy shop first (or reconnect).");
    const page = await etsyFetch<{
      count: number;
      results: { listing_id: number; title: string; url: string }[];
    }>(
      sold
        ? `/application/shops/${access.shopId}/listings?state=sold_out&limit=${PAGE}&offset=${offset}`
        : `/application/shops/${access.shopId}/listings/active?limit=${PAGE}&offset=${offset}`,
      {
        accessToken: access.accessToken,
      }
    );
    const body: { count: number; offset: number; results: EtsyListingSummary[] } = {
      count: page.count,
      offset,
      results: page.results.map((l) => ({
        listing_id: l.listing_id,
        title: l.title,
        url: l.url,
        sold,
      })),
    };
    return NextResponse.json(body);
  } catch (error) {
    return etsyErrorResponse(error);
  }
}
