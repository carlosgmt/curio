import { NextRequest, NextResponse } from "next/server";
import { sqlite } from "@/db";
import { hasV2Tables } from "@/db/v2/runtime";
import { AuthError, getOptionalAuth, requireAuth } from "@/lib/auth/service";
import {
  handleDeleteV2Item,
  handleGetV2Item,
  handlePatchV2Item,
} from "@/lib/v2/api/items";

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    if (!hasV2Tables(sqlite)) {
      return NextResponse.json({ error: "v2 items table not enabled" }, { status: 503 });
    }
    const auth = await getOptionalAuth(req);
    const { id } = await params;
    const res = handleGetV2Item(sqlite, id, auth?.user.id ?? null);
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

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { user } = await requireAuth(req);
    if (!hasV2Tables(sqlite)) {
      return NextResponse.json({ error: "v2 items table not enabled" }, { status: 503 });
    }
    const { id } = await params;
    const body = await req.json();
    const res = await handlePatchV2Item(sqlite, id, user.id, body);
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

export async function DELETE(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { user } = await requireAuth(req);
    if (!hasV2Tables(sqlite)) {
      return NextResponse.json({ error: "v2 items table not enabled" }, { status: 503 });
    }
    const { id } = await params;
    const hard = new URL(req.url).searchParams.get("hard") === "true";
    const res = handleDeleteV2Item(sqlite, id, user.id, hard);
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
