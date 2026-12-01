import { NextRequest, NextResponse } from "next/server";
import { sqlite } from "@/db";
import { shouldUseV2 } from "@/db/v2/runtime";
import { requireAuth, AuthError } from "@/lib/auth/service";
import { getClosetSyncStatus, syncClosetWithCurio } from "@/lib/sync/closet";
import { getV2SyncConnectorStatus, syncClosetV2 } from "@/lib/v2/sync/runners";

export async function GET(req: NextRequest) {
  try {
    const { user } = await requireAuth(req);
    if (shouldUseV2(sqlite, user.id)) {
      return NextResponse.json({
        success: true,
        ...getV2SyncConnectorStatus(
          sqlite,
          user.id,
          "closet",
          (process.env.CLOSET_API_URL || "http://host.docker.internal:8710").replace(/\/+$/, "")
        ),
      });
    }
    const status = getClosetSyncStatus(user.id);
    return NextResponse.json({ success: true, ...status });
  } catch (error: any) {
    if (error instanceof AuthError) {
      return NextResponse.json({ error: error.message }, { status: error.statusCode });
    }
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const { user } = await requireAuth(req);
    let body: { force?: boolean; ifStaleMs?: number } = {};
    try {
      body = await req.json();
    } catch {
      body = {};
    }

    if (shouldUseV2(sqlite, user.id)) {
      const result = await syncClosetV2(sqlite, user.id);
      return NextResponse.json({ success: true, ...result });
    }

    const result = await syncClosetWithCurio(user.id, {
      force: Boolean(body?.force),
      ifStaleMs: typeof body?.ifStaleMs === "number" ? body.ifStaleMs : undefined,
    });

    return NextResponse.json({ success: true, ...result });
  } catch (error: any) {
    if (error instanceof AuthError) {
      return NextResponse.json({ error: error.message }, { status: error.statusCode });
    }
    return NextResponse.json(
      { success: false, error: error.message || "Closet sync failed" },
      { status: 503 }
    );
  }
}
