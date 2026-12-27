import { NextRequest, NextResponse } from "next/server";
import { sqlite } from "@/db";
import { shouldUseV2 } from "@/db/v2/runtime";
import { AuthError, requireAuth } from "@/lib/auth/service";
import { handleV2EnrichCellarPost } from "@/lib/v2/api/cellarEnrich";

export async function POST(req: NextRequest) {
  try {
    const { user } = await requireAuth(req);
    if (!shouldUseV2(sqlite, user.id)) {
      return NextResponse.json({ error: "Cellar enrichment requires Schema v2" }, { status: 503 });
    }
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const limit = typeof body.limit === "number" ? body.limit : 12;
    const wineId = typeof body.wineId === "string" && body.wineId.trim() ? body.wineId.trim() : null;
    const includeScores = body.includeScores !== false;

    const result = await handleV2EnrichCellarPost(sqlite, user.id, {
      limit,
      wineId,
      includeScores,
    });
    return NextResponse.json(result, { status: 200 });
  } catch (err: unknown) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.statusCode });
    }
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to enrich cellar wines" },
      { status: 500 }
    );
  }
}
