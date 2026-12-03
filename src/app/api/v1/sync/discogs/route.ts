import { NextRequest, NextResponse } from "next/server";
import { sqlite } from "@/db";
import { shouldUseV2 } from "@/db/v2/runtime";
import { AuthError, requireAuth } from "@/lib/auth/service";
import { handleSyncDiscogsCollection } from "@/lib/v2/sync/discogs";

export async function POST(req: NextRequest) {
  try {
    const { user } = await requireAuth(req);
    if (!shouldUseV2(sqlite, user.id)) {
      return NextResponse.json({ error: "Curio v2 schema required" }, { status: 400 });
    }
    const body = await req.json().catch(() => ({}));
    const result = await handleSyncDiscogsCollection(sqlite, user.id, {
      username: typeof body?.username === "string" ? body.username : undefined,
      token: typeof body?.token === "string" ? body.token : undefined,
      maxPages: typeof body?.maxPages === "number" ? body.maxPages : undefined,
    });
    return NextResponse.json({ success: true, ...result });
  } catch (err: any) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.statusCode });
    }
    const msg = String(err?.message || "Failed to sync Discogs collection");
    const status = msg.startsWith("DISCOGS_CONFIG_MISSING") ? 400 : 500;
    return NextResponse.json({ error: msg }, { status });
  }
}
