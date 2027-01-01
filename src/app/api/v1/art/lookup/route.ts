import { NextRequest, NextResponse } from "next/server";
import { AuthError, requireAuth } from "@/lib/auth/service";
import { searchArtworks } from "@/lib/enrichment/providers/artworks";

export async function GET(req: NextRequest) {
  try {
    await requireAuth(req);
    const q = (req.nextUrl.searchParams.get("q") || "").trim();
    if (q.length < 2) {
      return NextResponse.json({ candidates: [] });
    }
    const candidates = await searchArtworks(q, { limit: 6 });
    return NextResponse.json({ candidates });
  } catch (err: unknown) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.statusCode });
    }
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Artwork lookup failed" },
      { status: 500 }
    );
  }
}
