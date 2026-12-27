import { NextRequest, NextResponse } from "next/server";
import { sqlite } from "@/db";
import { hasV2Tables } from "@/db/v2/runtime";
import {
  handleCreateCellarWine,
  handleListCellarWines,
  projectSafeInternalWine,
  type CellarWineView,
} from "@/lib/v2/api/cellar";
import { handleV2EnrichCellarPost } from "@/lib/v2/api/cellarEnrich";
import {
  resolvePrimaryCurioOwnerId,
  verifyInternalCellarAuth,
} from "@/lib/v2/api/internalAuth";

export async function GET(req: NextRequest) {
  const auth = verifyInternalCellarAuth(req);
  if (!auth.ok) return auth.response;
  if (!hasV2Tables(sqlite)) {
    return NextResponse.json({ error: "Schema v2 not enabled" }, { status: 503 });
  }
  const ownerId = resolvePrimaryCurioOwnerId(sqlite);
  if (!ownerId) {
    return NextResponse.json({ error: "Owner not found" }, { status: 404 });
  }

  const sp = req.nextUrl.searchParams;
  const limitParam = sp.get("limit");
  const res = handleListCellarWines(sqlite, ownerId, {
    q: sp.get("q"),
    style: sp.get("style"),
    aging: sp.get("aging"),
    country: sp.get("country"),
    region: sp.get("region"),
    varietal: sp.get("varietal"),
    tier: sp.get("tier"),
    stock: sp.get("stock"),
    sort: sp.get("sort"),
    limit: limitParam ? Number(limitParam) : null,
  });
  const wines = Array.isArray(res.body.wines)
    ? (res.body.wines as CellarWineView[]).map(projectSafeInternalWine)
    : [];
  return NextResponse.json(
    {
      success: true,
      wines,
      stats: res.body.stats,
      facetsOptions: res.body.facetsOptions,
    },
    { status: res.status }
  );
}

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

  const rawBody = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const res = handleCreateCellarWine(sqlite, ownerId, {
    ...rawBody,
    createdBy: auth.context.caller === "instinct" ? "instinct" : auth.context.caller,
  });
  const wine = res.body.wine ? projectSafeInternalWine(res.body.wine as CellarWineView) : undefined;
  if (res.status === 201 && wine?.id && !wine.imageUrl) {
    void handleV2EnrichCellarPost(sqlite, ownerId, {
      wineId: wine.id,
      limit: 1,
      includeScores: true,
    }).catch(() => {});
  }
  return NextResponse.json(
    { ...res.body, ...(wine ? { wine } : {}) },
    { status: res.status }
  );
}
