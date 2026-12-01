import { NextRequest, NextResponse } from "next/server";
import { sqlite } from "@/db";
import { hasV2Tables } from "@/db/v2/runtime";
import { AuthError, requireAuth } from "@/lib/auth/service";
import { handleCreateV2Edge, handleGetV2Edges } from "@/lib/v2/api/edges";

export async function GET(req: NextRequest) {
  try {
    const { user } = await requireAuth(req);
    if (!hasV2Tables(sqlite)) {
      return NextResponse.json({ error: "v2 edges table not enabled" }, { status: 503 });
    }
    const itemId = new URL(req.url).searchParams.get("itemId") || "";
    const res = handleGetV2Edges(sqlite, user.id, itemId);
    return NextResponse.json(res.body, { status: res.status });
  } catch (error: unknown) {
    if (error instanceof AuthError) {
      return NextResponse.json({ error: error.message }, { status: error.statusCode });
    }
    return NextResponse.json(
      { error: error instanceof Error ? error.message : String(error) },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const { user } = await requireAuth(req);
    if (!hasV2Tables(sqlite)) {
      return NextResponse.json({ error: "v2 edges table not enabled" }, { status: 503 });
    }
    const body = await req.json();
    const res = handleCreateV2Edge(sqlite, user.id, body);
    return NextResponse.json(res.body, { status: res.status });
  } catch (error: unknown) {
    if (error instanceof AuthError) {
      return NextResponse.json({ error: error.message }, { status: error.statusCode });
    }
    return NextResponse.json(
      { error: error instanceof Error ? error.message : String(error) },
      { status: 500 }
    );
  }
}
