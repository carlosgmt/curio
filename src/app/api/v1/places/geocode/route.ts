import { NextRequest, NextResponse } from "next/server";
import { AuthError, requireAuth } from "@/lib/auth/service";
import { geocodeMissingPlaces, getArchiveHygieneSummary } from "@/lib/geo/geocodePlaces";

export async function GET(req: NextRequest) {
  try {
    const { user } = await requireAuth(req);
    const summary = await getArchiveHygieneSummary(user.id);
    return NextResponse.json({ success: true, ...summary });
  } catch (error: any) {
    if (error instanceof AuthError) {
      return NextResponse.json({ error: error.message }, { status: error.statusCode });
    }
    return NextResponse.json(
      { error: error?.message || "Failed to load archive hygiene summary" },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const { user } = await requireAuth(req);
    const body = await req.json().catch(() => ({}));
    const limit = typeof body?.limit === "number" ? body.limit : 15;
    const result = await geocodeMissingPlaces(user.id, { limit });
    return NextResponse.json({ success: true, ...result });
  } catch (error: any) {
    if (error instanceof AuthError) {
      return NextResponse.json({ error: error.message }, { status: error.statusCode });
    }
    return NextResponse.json(
      { error: error?.message || "Failed to geocode missing places" },
      { status: 500 }
    );
  }
}
