import { NextRequest, NextResponse } from "next/server";
import { sqlite } from "@/db";
import { hasV2Tables } from "@/db/v2/runtime";
import {
  handleDeleteCellarEvent,
  projectSafeInternalWine,
  type CellarWineView,
} from "@/lib/v2/api/cellar";
import {
  resolvePrimaryCurioOwnerId,
  verifyInternalCellarAuth,
} from "@/lib/v2/api/internalAuth";

export async function DELETE(
  req: NextRequest,
  { params }: { params: Promise<{ id: string; eventId: string }> }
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

  const { id, eventId } = await params;
  const sp = req.nextUrl.searchParams;
  const restoreQty = sp.get("restoreQty") !== "false" && sp.get("restore_qty") !== "0";
  const res = handleDeleteCellarEvent(sqlite, ownerId, id, eventId, { restoreQty });
  const wine = res.body.wine ? projectSafeInternalWine(res.body.wine as CellarWineView) : undefined;
  return NextResponse.json(
    { ...res.body, ...(wine ? { wine } : {}) },
    { status: res.status }
  );
}
