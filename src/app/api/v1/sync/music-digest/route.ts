import { NextRequest, NextResponse } from "next/server";
import { sqlite } from "@/db";
import { shouldUseV2 } from "@/db/v2/runtime";
import { AuthError, requireAuth, toSafeUser, type SafeUser } from "@/lib/auth/service";
import { getOrCreateDefaultUser } from "@/lib/ingest/cascade";
import { verifySyncSecret } from "@/lib/sync/goodreadsAuthStore";
import {
  MusicDigestValidationError,
  handleV2MusicDigestGet,
  handleV2MusicDigestPatch,
  handleV2MusicDigestPost,
} from "@/lib/v2/api/musicDigest";

async function resolveMusicSyncUser(req: NextRequest): Promise<SafeUser> {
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
    const user = await resolveMusicSyncUser(req);
    if (!shouldUseV2(sqlite, user.id)) {
      return NextResponse.json({ error: "Curio v2 schema required" }, { status: 503 });
    }
    const payload = handleV2MusicDigestGet(sqlite, user.id);
    return NextResponse.json(payload);
  } catch (error: unknown) {
    if (error instanceof AuthError) {
      return NextResponse.json({ error: error.message }, { status: error.statusCode });
    }
    const msg = error instanceof Error ? error.message : "Failed to fetch music digest";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const user = await resolveMusicSyncUser(req);
    if (!shouldUseV2(sqlite, user.id)) {
      return NextResponse.json({ error: "Curio v2 schema required" }, { status: 503 });
    }
    const body = await req.json().catch(() => null);
    if (!body || typeof body !== "object") {
      return NextResponse.json({ error: "Invalid JSON payload" }, { status: 400 });
    }
    const result = await handleV2MusicDigestPost(sqlite, user.id, body);
    return NextResponse.json(result);
  } catch (error: unknown) {
    if (error instanceof AuthError) {
      return NextResponse.json({ error: error.message }, { status: error.statusCode });
    }
    if (error instanceof MusicDigestValidationError) {
      return NextResponse.json({ error: error.message }, { status: error.statusCode });
    }
    const msg = error instanceof Error ? error.message : "Music digest sync failed";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const { user } = await requireAuth(req);
    if (!shouldUseV2(sqlite, user.id)) {
      return NextResponse.json({ error: "Curio v2 schema required" }, { status: 503 });
    }
    const body = await req.json().catch(() => null);
    if (!body || typeof body !== "object") {
      return NextResponse.json({ error: "Invalid JSON payload" }, { status: 400 });
    }
    const result = await handleV2MusicDigestPatch(sqlite, user.id, body);
    return NextResponse.json(result);
  } catch (error: unknown) {
    if (error instanceof AuthError) {
      return NextResponse.json({ error: error.message }, { status: error.statusCode });
    }
    if (error instanceof MusicDigestValidationError) {
      return NextResponse.json({ error: error.message }, { status: error.statusCode });
    }
    const msg = error instanceof Error ? error.message : "Failed to update music digest";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
