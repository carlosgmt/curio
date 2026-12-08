import { NextRequest, NextResponse } from "next/server";
import { sqlite } from "@/db";
import { shouldUseV2 } from "@/db/v2/runtime";
import { AuthError, requireAuth } from "@/lib/auth/service";
import {
  handleDeleteCellarEvent,
  handleLogCellarEvent,
} from "@/lib/v2/api/cellar";

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { user } = await requireAuth(req);
    if (!shouldUseV2(sqlite, user.id)) {
      return NextResponse.json({ error: "Cellar requires Schema v2" }, { status: 503 });
    }
    const { id } = await params;
    const body = await req.json();
    const res = handleLogCellarEvent(sqlite, user.id, id, body);
    return NextResponse.json(res.body, { status: res.status });
  } catch (err: unknown) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.statusCode });
    }
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to log cellar event" },
      { status: 500 }
    );
  }
}

export async function DELETE(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { user } = await requireAuth(req);
    if (!shouldUseV2(sqlite, user.id)) {
      return NextResponse.json({ error: "Cellar requires Schema v2" }, { status: 503 });
    }
    const { id } = await params;
    const sp = req.nextUrl.searchParams;
    const eventId = (sp.get("eventId") || "").trim();
    if (!eventId) {
      return NextResponse.json({ error: "eventId query parameter is required" }, { status: 400 });
    }
    const restoreQty = sp.get("restoreQty") !== "false" && sp.get("restore_qty") !== "0";
    const res = handleDeleteCellarEvent(sqlite, user.id, id, eventId, { restoreQty });
    return NextResponse.json(res.body, { status: res.status });
  } catch (err: unknown) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.statusCode });
    }
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to delete cellar event" },
      { status: 500 }
    );
  }
}
