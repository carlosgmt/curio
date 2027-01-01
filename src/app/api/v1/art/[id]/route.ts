import { NextRequest, NextResponse } from "next/server";
import { sqlite } from "@/db";
import { shouldUseV2 } from "@/db/v2/runtime";
import { AuthError, requireAuth, toSafeUser, type SafeUser } from "@/lib/auth/service";
import { getOrCreateDefaultUser } from "@/lib/ingest/cascade";
import { verifySyncSecret } from "@/lib/sync/goodreadsAuthStore";
import {
  handleDeleteArtPiece,
  handleGetArtPiece,
  handleUpdateArtPiece,
} from "@/lib/v2/api/art";

async function resolveArtUser(req: NextRequest): Promise<SafeUser> {
  const provided = req.headers.get("x-curio-sync-secret")?.trim() || "";
  if (provided) {
    if (!verifySyncSecret(provided)) {
      throw new AuthError("Invalid sync secret", 401);
    }
    const user = await getOrCreateDefaultUser();
    return toSafeUser(user);
  }
  const { user } = await requireAuth(req);
  return user;
}

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const user = await resolveArtUser(req);
    if (!shouldUseV2(sqlite, user.id)) {
      return NextResponse.json({ error: "Art gallery requires Schema v2" }, { status: 503 });
    }
    const { id } = await params;
    const res = handleGetArtPiece(sqlite, user.id, id);
    return NextResponse.json(res.body, { status: res.status });
  } catch (err: unknown) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.statusCode });
    }
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to load art piece" },
      { status: 500 }
    );
  }
}

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const user = await resolveArtUser(req);
    if (!shouldUseV2(sqlite, user.id)) {
      return NextResponse.json({ error: "Art gallery requires Schema v2" }, { status: 503 });
    }
    const { id } = await params;
    const body = await req.json();
    const res = await handleUpdateArtPiece(sqlite, user.id, id, body);
    return NextResponse.json(res.body, { status: res.status });
  } catch (err: unknown) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.statusCode });
    }
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to update art piece" },
      { status: 500 }
    );
  }
}

export async function DELETE(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const user = await resolveArtUser(req);
    if (!shouldUseV2(sqlite, user.id)) {
      return NextResponse.json({ error: "Art gallery requires Schema v2" }, { status: 503 });
    }
    const { id } = await params;
    const res = handleDeleteArtPiece(sqlite, user.id, id);
    return NextResponse.json(res.body, { status: res.status });
  } catch (err: unknown) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.statusCode });
    }
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to archive art piece" },
      { status: 500 }
    );
  }
}
