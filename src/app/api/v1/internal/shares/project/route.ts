import { NextRequest, NextResponse } from "next/server";
import { sqlite } from "@/db";
import { hasV2Tables } from "@/db/v2/runtime";
import {
  handleV2InternalShareProject,
  verifyInternalShareAuth,
} from "@/lib/v2/api/shareProjection";

export async function GET(req: NextRequest) {
  const auth = verifyInternalShareAuth(req.headers.get("x-share-internal-auth"));
  if (!auth.ok) {
    return NextResponse.json({ ok: false, error: auth.error }, { status: auth.status });
  }
  if (!hasV2Tables(sqlite)) {
    return NextResponse.json({ ok: false, error: "v2_unavailable" }, { status: 503 });
  }

  const { searchParams } = new URL(req.url);
  const app = searchParams.get("app") ?? "";
  const ref = searchParams.get("ref") ?? "";

  const res = handleV2InternalShareProject(sqlite, { app, ref });
  return NextResponse.json(res.body, {
    status: res.status,
    headers: { "Cache-Control": "no-store" },
  });
}

export async function POST(req: NextRequest) {
  const auth = verifyInternalShareAuth(req.headers.get("x-share-internal-auth"));
  if (!auth.ok) {
    return NextResponse.json({ ok: false, error: auth.error }, { status: auth.status });
  }
  if (!hasV2Tables(sqlite)) {
    return NextResponse.json({ ok: false, error: "v2_unavailable" }, { status: 503 });
  }

  const body = await req.json().catch(() => ({}));
  const app = typeof body?.app === "string" ? body.app : "";
  const ref = typeof body?.ref === "string" ? body.ref : "";

  const res = handleV2InternalShareProject(sqlite, { app, ref });
  return NextResponse.json(res.body, {
    status: res.status,
    headers: { "Cache-Control": "no-store" },
  });
}
