import { NextRequest, NextResponse } from "next/server";
import { sqlite } from "@/db";
import { hasV2Tables } from "@/db/v2/runtime";
import {
  resolvePrimaryCurioOwnerId,
  verifyInternalCurioAuth,
} from "@/lib/v2/api/internalAuth";
import {
  handleV2InternalCurioGetItem,
  handleV2InternalCurioListItems,
  handleV2InternalCurioSaveItem,
} from "@/lib/v2/api/internalCurio";

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ action: string[] }> }
) {
  const auth = verifyInternalCurioAuth(req);
  if (!auth.ok) return auth.response;

  if (!hasV2Tables(sqlite)) {
    return NextResponse.json({ error: "v2_unavailable" }, { status: 503 });
  }
  const ownerId = resolvePrimaryCurioOwnerId(sqlite);
  if (!ownerId) {
    return NextResponse.json({ error: "owner_not_initialized" }, { status: 503 });
  }

  const { action } = await context.params;
  const segments = Array.isArray(action) ? action : [];

  if (segments.length === 1 && segments[0] === "items") {
    const { searchParams } = new URL(req.url);
    const limitRaw = searchParams.get("limit");
    const limit = limitRaw ? Number.parseInt(limitRaw, 10) : undefined;
    const res = handleV2InternalCurioListItems(sqlite, ownerId, {
      q: searchParams.get("q"),
      kind: searchParams.get("kind"),
      stance: searchParams.get("stance"),
      limit: Number.isFinite(limit) ? limit : undefined,
    });
    return NextResponse.json(res.body, {
      status: res.status,
      headers: { "Cache-Control": "no-store" },
    });
  }

  if (segments.length === 2 && segments[0] === "items" && segments[1]) {
    const res = handleV2InternalCurioGetItem(sqlite, ownerId, segments[1]);
    return NextResponse.json(res.body, {
      status: res.status,
      headers: { "Cache-Control": "no-store" },
    });
  }

  return NextResponse.json({ error: "not_found" }, { status: 404 });
}

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ action: string[] }> }
) {
  const auth = verifyInternalCurioAuth(req);
  if (!auth.ok) return auth.response;

  if (!hasV2Tables(sqlite)) {
    return NextResponse.json({ error: "v2_unavailable" }, { status: 503 });
  }
  const ownerId = resolvePrimaryCurioOwnerId(sqlite);
  if (!ownerId) {
    return NextResponse.json({ error: "owner_not_initialized" }, { status: 503 });
  }

  const { action } = await context.params;
  const segments = Array.isArray(action) ? action : [];

  if (segments.length === 1 && segments[0] === "items") {
    const body = await req.json().catch(() => null);
    if (!body || typeof body !== "object") {
      return NextResponse.json({ error: "invalid_json" }, { status: 400 });
    }
    const res = await handleV2InternalCurioSaveItem(
      sqlite,
      ownerId,
      body,
      auth.context.principal
    );
    return NextResponse.json(res.body, {
      status: res.status,
      headers: { "Cache-Control": "no-store" },
    });
  }

  return NextResponse.json({ error: "not_found" }, { status: 404 });
}
