import { NextRequest, NextResponse } from "next/server";
import { reorderBoards } from "@/lib/lists/service";
import { requireAuth, AuthError } from "@/lib/auth/service";
import { sqlite } from "@/db";
import { shouldUseV2 } from "@/db/v2/runtime";
import { handleV2ReorderCollections } from "@/lib/v2/api/collections";

export async function POST(req: NextRequest) {
  try {
    const { user } = await requireAuth(req);
    const body = await req.json();

    if (shouldUseV2(sqlite, user.id)) {
      const res = handleV2ReorderCollections(sqlite, user.id, body);
      return NextResponse.json(res.body, { status: res.status });
    }

    const orderedIds = Array.isArray(body?.orderedIds) ? body.orderedIds : null;
    if (!orderedIds) {
      return NextResponse.json({ error: "Invalid payload" }, { status: 400 });
    }
    const parentId = body?.parentId ? String(body.parentId) : null;
    await reorderBoards(parentId, orderedIds, user.id);

    return NextResponse.json({ success: true });
  } catch (error: unknown) {
    if (error instanceof AuthError) {
      return NextResponse.json({ error: error.message }, { status: error.statusCode });
    }
    const message = error instanceof Error ? error.message : String(error);
    if (message.includes("FORBIDDEN")) {
      return NextResponse.json({ error: message }, { status: 403 });
    }
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
