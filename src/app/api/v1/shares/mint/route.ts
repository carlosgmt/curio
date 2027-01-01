import { NextRequest, NextResponse } from "next/server";
import { sqlite } from "@/db";
import { shouldUseV2 } from "@/db/v2/runtime";
import { AuthError, requireAuth } from "@/lib/auth/service";
import { handleV2MintCurioShare } from "@/lib/v2/api/shareProjection";

export async function POST(req: NextRequest) {
  try {
    const { user } = await requireAuth(req);
    if (!shouldUseV2(sqlite, user.id)) {
      return NextResponse.json(
        { ok: false, error: "v2_schema_required" },
        { status: 503 }
      );
    }

    const body = await req.json().catch(() => ({}));
    const res = await handleV2MintCurioShare(sqlite, user.id, body);
    return NextResponse.json(res.body, { status: res.status });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json(
        { ok: false, error: err.message },
        { status: err.statusCode }
      );
    }
    return NextResponse.json(
      { ok: false, error: "share_mint_failed" },
      { status: 500 }
    );
  }
}
