import { NextRequest, NextResponse } from "next/server";
import { sqlite } from "@/db";
import { shouldUseV2 } from "@/db/v2/runtime";
import { AuthError, requireAuth } from "@/lib/auth/service";
import { handleCreateV2Item, handleListV2Items } from "@/lib/v2/api/items";

export async function GET(req: NextRequest) {
  try {
    const { user } = await requireAuth(req);
    if (!shouldUseV2(sqlite, user.id)) {
      return NextResponse.json({ error: "v2 items table not enabled" }, { status: 503 });
    }
    const url = new URL(req.url);
    const res = handleListV2Items(sqlite, user.id, url.searchParams);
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
    if (!shouldUseV2(sqlite, user.id)) {
      return NextResponse.json({ error: "v2 items table not enabled" }, { status: 503 });
    }
    const body = await req.json();
    const res = await handleCreateV2Item(sqlite, user.id, body);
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
