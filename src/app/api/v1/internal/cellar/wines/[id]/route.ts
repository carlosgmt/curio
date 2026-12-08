import { NextRequest, NextResponse } from "next/server";
import { sqlite } from "@/db";
import { hasV2Tables } from "@/db/v2/runtime";
import {
  handleDeleteCellarWine,
  handleGetCellarWine,
  handleUpdateCellarWine,
  projectSafeInternalWine,
  type CellarWineView,
} from "@/lib/v2/api/cellar";
import {
  resolvePrimaryCurioOwnerId,
  verifyInternalCellarAuth,
} from "@/lib/v2/api/internalAuth";

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = verifyInternalCellarAuth(req);
  if (!auth.ok) return auth.response;
  if (!hasV2Tables(sqlite)) {
    return NextResponse.json({ error: "Schema v2 not enabled" }, { status: 503 });
  }
  const ownerId = resolvePrimaryCurioOwnerId(sqlite);
  if (!ownerId) {
    return NextResponse.json({ error: "Owner not found" }, { status: 404 });
  }

  const { id } = await params;
  const res = handleGetCellarWine(sqlite, ownerId, id);
  const wine = res.body.wine ? projectSafeInternalWine(res.body.wine as CellarWineView) : undefined;
  return NextResponse.json(
    { ...res.body, ...(wine ? { wine } : {}) },
    { status: res.status }
  );
}

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = verifyInternalCellarAuth(req);
  if (!auth.ok) return auth.response;
  if (!hasV2Tables(sqlite)) {
    return NextResponse.json({ error: "Schema v2 not enabled" }, { status: 503 });
  }
  const ownerId = resolvePrimaryCurioOwnerId(sqlite);
  if (!ownerId) {
    return NextResponse.json({ error: "Owner not found" }, { status: 404 });
  }

  const { id } = await params;
  const body = await req.json().catch(() => ({}));
  const res = handleUpdateCellarWine(sqlite, ownerId, id, body);
  const wine = res.body.wine ? projectSafeInternalWine(res.body.wine as CellarWineView) : undefined;
  return NextResponse.json(
    { ...res.body, ...(wine ? { wine } : {}) },
    { status: res.status }
  );
}

export async function PUT(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = verifyInternalCellarAuth(req);
  if (!auth.ok) return auth.response;
  if (!hasV2Tables(sqlite)) {
    return NextResponse.json({ error: "Schema v2 not enabled" }, { status: 503 });
  }
  const ownerId = resolvePrimaryCurioOwnerId(sqlite);
  if (!ownerId) {
    return NextResponse.json({ error: "Owner not found" }, { status: 404 });
  }

  const { id } = await params;
  const body = await req.json().catch(() => ({}));
  const res = handleUpdateCellarWine(sqlite, ownerId, id, body);
  const wine = res.body.wine ? projectSafeInternalWine(res.body.wine as CellarWineView) : undefined;
  return NextResponse.json(
    { ...res.body, ...(wine ? { wine } : {}) },
    { status: res.status }
  );
}

export async function DELETE(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = verifyInternalCellarAuth(req);
  if (!auth.ok) return auth.response;
  if (!hasV2Tables(sqlite)) {
    return NextResponse.json({ error: "Schema v2 not enabled" }, { status: 503 });
  }
  const ownerId = resolvePrimaryCurioOwnerId(sqlite);
  if (!ownerId) {
    return NextResponse.json({ error: "Owner not found" }, { status: 404 });
  }

  const { id } = await params;
  const requireCreatedBy =
    req.nextUrl.searchParams.get("require_created_by") ||
    (auth.context.caller === "instinct" ? "instinct" : undefined);
  const res = handleDeleteCellarWine(sqlite, ownerId, id, {
    ...(requireCreatedBy ? { requireCreatedBy } : {}),
  });
  return NextResponse.json(res.body, { status: res.status });
}
