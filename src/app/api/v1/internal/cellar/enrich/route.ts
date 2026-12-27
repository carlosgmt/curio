import { NextRequest, NextResponse } from "next/server";
import { sqlite } from "@/db";
import { hasV2Tables } from "@/db/v2/runtime";
import { handleV2EnrichCellarPost } from "@/lib/v2/api/cellarEnrich";
import {
  resolvePrimaryCurioOwnerId,
  verifyInternalCellarAuth,
} from "@/lib/v2/api/internalAuth";

export async function POST(req: NextRequest) {
  const auth = verifyInternalCellarAuth(req);
  if (!auth.ok) return auth.response;
  if (!hasV2Tables(sqlite)) {
    return NextResponse.json({ error: "Schema v2 not enabled" }, { status: 503 });
  }
  const ownerId = resolvePrimaryCurioOwnerId(sqlite);
  if (!ownerId) {
    return NextResponse.json({ error: "Owner not found" }, { status: 404 });
  }

  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const limit = typeof body.limit === "number" ? body.limit : 12;
  const wineId =
    typeof body.wineId === "string" && body.wineId.trim() ? body.wineId.trim() : null;
  const onlyMissingLabels = Boolean(body.onlyMissingLabels);
  const includeScores = body.includeScores !== false;

  const result = await handleV2EnrichCellarPost(sqlite, ownerId, {
    limit,
    wineId,
    onlyMissingLabels,
    includeScores,
  });
  return NextResponse.json(result, { status: 200 });
}
