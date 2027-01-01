import { NextRequest, NextResponse } from "next/server";
import { sqlite } from "@/db";
import { shouldUseV2 } from "@/db/v2/runtime";
import { AuthError, requireAuth, toSafeUser, type SafeUser } from "@/lib/auth/service";
import { getOrCreateDefaultUser } from "@/lib/ingest/cascade";
import { verifySyncSecret } from "@/lib/sync/goodreadsAuthStore";
import { handleCreateArtPiece, handleListArtPieces } from "@/lib/v2/api/art";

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

export async function GET(req: NextRequest) {
  try {
    const user = await resolveArtUser(req);
    if (!shouldUseV2(sqlite, user.id)) {
      return NextResponse.json({ error: "Art gallery requires Schema v2" }, { status: 503 });
    }
    const sp = req.nextUrl.searchParams;
    const limitParam = sp.get("limit");
    const res = handleListArtPieces(sqlite, user.id, {
      q: sp.get("q"),
      stance: sp.get("stance"),
      format: sp.get("format"),
      framed: sp.get("framed"),
      artist: sp.get("artist"),
      room: sp.get("room"),
      includeArchitecture: sp.get("includeArchitecture") === "true" || sp.get("includeArchitecture") === "1",
      sort: sp.get("sort"),
      limit: limitParam ? Number(limitParam) : null,
    });
    return NextResponse.json(res.body, { status: res.status });
  } catch (err: unknown) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.statusCode });
    }
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to load art pieces" },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const user = await resolveArtUser(req);
    if (!shouldUseV2(sqlite, user.id)) {
      return NextResponse.json({ error: "Art gallery requires Schema v2" }, { status: 503 });
    }
    const body = await req.json();
    const res = await handleCreateArtPiece(sqlite, user.id, body);
    return NextResponse.json(res.body, { status: res.status });
  } catch (err: unknown) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.statusCode });
    }
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to create art piece" },
      { status: 500 }
    );
  }
}
