import { NextRequest, NextResponse } from "next/server";
import { sqlite } from "@/db";
import { hasV2Tables } from "@/db/v2/runtime";
import { verifySyncSecret } from "@/lib/sync/goodreadsAuthStore";
import { handleV2InternalMcpDispatch } from "@/lib/v2/api/internalMcp";

export async function POST(req: NextRequest) {
  const provided = req.headers.get("x-curio-sync-secret")?.trim() || "";
  if (!provided || !verifySyncSecret(provided)) {
    return NextResponse.json(
      { ok: false, error: "unauthorized" },
      { status: 401 }
    );
  }

  if (!hasV2Tables(sqlite)) {
    return NextResponse.json(
      { ok: false, error: "v2_schema_required" },
      { status: 503 }
    );
  }

  const body = await req.json().catch(() => null);
  if (!body || typeof body !== "object") {
    return NextResponse.json(
      { ok: false, error: "invalid_json_payload" },
      { status: 400 }
    );
  }

  try {
    const res = await handleV2InternalMcpDispatch(sqlite, body);
    return NextResponse.json(res.body, {
      status: res.status,
      headers: { "Cache-Control": "no-store" },
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "MCP dispatch error";
    return NextResponse.json({ ok: false, error: msg }, { status: 500 });
  }
}
