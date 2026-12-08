import { NextRequest, NextResponse } from "next/server";
import { sqlite } from "@/db";
import { hasV2Tables } from "@/db/v2/runtime";
import {
  handleDeleteCellarEvent,
  handleLogCellarEvent,
  projectSafeInternalWine,
  type CellarWineView,
} from "@/lib/v2/api/cellar";
import {
  resolvePrimaryCurioOwnerId,
  verifyInternalCellarAuth,
} from "@/lib/v2/api/internalAuth";

export async function POST(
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
  const rawBody = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const actor =
    auth.context.caller === "instinct"
      ? `instinct:${auth.context.principal}`
      : auth.context.caller;
  const res = handleLogCellarEvent(sqlite, ownerId, id, {
    ...rawBody,
    actor: typeof rawBody.actor === "string" && rawBody.actor ? rawBody.actor : actor,
  });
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
  const sp = req.nextUrl.searchParams;
  const eventId = (sp.get("eventId") || "").trim();
  if (!eventId) {
    return NextResponse.json({ error: "eventId query parameter is required" }, { status: 400 });
  }
  const restoreQty = sp.get("restoreQty") !== "false" && sp.get("restore_qty") !== "0";
  const res = handleDeleteCellarEvent(sqlite, ownerId, id, eventId, { restoreQty });
  const wine = res.body.wine ? projectSafeInternalWine(res.body.wine as CellarWineView) : undefined;
  return NextResponse.json(
    { ...res.body, ...(wine ? { wine } : {}) },
    { status: res.status }
  );
}
