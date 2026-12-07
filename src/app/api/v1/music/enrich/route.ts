import { NextRequest, NextResponse } from "next/server";
import { sqlite } from "@/db";
import { shouldUseV2 } from "@/db/v2/runtime";
import { AuthError, requireAuth } from "@/lib/auth/service";
import { handleV2EnrichMusicPost } from "@/lib/v2/api/musicEnrich";

export async function POST(req: NextRequest) {
  try {
    const { user } = await requireAuth(req);
    if (!shouldUseV2(sqlite, user.id)) {
      return NextResponse.json(
        { error: "Music enrichment requires Schema v2.1" },
        { status: 400 }
      );
    }

    const body = await req.json().catch(() => ({}));
    const limit = typeof body?.limit === "number" ? body.limit : 25;
    const result = await handleV2EnrichMusicPost(sqlite, user.id, { limit });
    return NextResponse.json(result);
  } catch (err: any) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.statusCode });
    }
    return NextResponse.json(
      { error: err?.message || "Music enrichment failed" },
      { status: 500 }
    );
  }
}
