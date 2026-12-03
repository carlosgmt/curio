import { NextRequest, NextResponse } from "next/server";
import { sqlite } from "@/db";
import { shouldUseV2 } from "@/db/v2/runtime";
import { AuthError, requireAuth } from "@/lib/auth/service";
import {
  handleAddKitMember,
  handleCreateV2Kit,
  handleListV2Kits,
  handleRemoveKitMember,
} from "@/lib/v2/api/kits";

export async function GET(req: NextRequest) {
  try {
    const { user } = await requireAuth(req);
    if (!shouldUseV2(sqlite, user.id)) {
      return NextResponse.json({ kits: [] });
    }
    return NextResponse.json(handleListV2Kits(sqlite, user.id));
  } catch (err: any) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.statusCode });
    }
    return NextResponse.json({ error: "Failed to list kits" }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const { user } = await requireAuth(req);
    if (!shouldUseV2(sqlite, user.id)) {
      return NextResponse.json({ error: "Curio v2 schema required" }, { status: 400 });
    }
    const body = await req.json().catch(() => ({}));
    if (typeof body?.kitId === "string" && typeof body?.memberItemId === "string") {
      const res = handleAddKitMember(sqlite, user.id, body.kitId, body.memberItemId);
      return NextResponse.json({ success: true, ...res });
    }
    const created = handleCreateV2Kit(sqlite, user.id, {
      title: String(body?.title ?? ""),
      summary: typeof body?.summary === "string" ? body.summary : null,
      primaryDomain: typeof body?.primaryDomain === "string" ? body.primaryDomain : null,
      memberItemIds: Array.isArray(body?.memberItemIds) ? body.memberItemIds.map(String) : undefined,
    });
    return NextResponse.json({ success: true, ...created }, { status: 201 });
  } catch (err: any) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.statusCode });
    }
    const msg = String(err?.message || "Failed to update kit");
    const status = msg.startsWith("INVALID_INPUT")
      ? 400
      : msg.startsWith("NOT_FOUND")
      ? 404
      : 500;
    return NextResponse.json({ error: msg }, { status });
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const { user } = await requireAuth(req);
    if (!shouldUseV2(sqlite, user.id)) {
      return NextResponse.json({ error: "Curio v2 schema required" }, { status: 400 });
    }
    const kitId = req.nextUrl.searchParams.get("kitId")?.trim() || "";
    const memberItemId = req.nextUrl.searchParams.get("memberItemId")?.trim() || "";
    if (!kitId || !memberItemId) {
      return NextResponse.json({ error: "kitId and memberItemId required" }, { status: 400 });
    }
    const res = handleRemoveKitMember(sqlite, user.id, kitId, memberItemId);
    return NextResponse.json({ success: true, ...res });
  } catch (err: any) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.statusCode });
    }
    return NextResponse.json({ error: "Failed to remove kit member" }, { status: 500 });
  }
}
