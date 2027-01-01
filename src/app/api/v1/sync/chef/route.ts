import { NextRequest, NextResponse } from "next/server";
import { sqlite } from "@/db";
import { shouldUseV2 } from "@/db/v2/runtime";
import { AuthError, requireAuth, toSafeUser, type SafeUser } from "@/lib/auth/service";
import { getOrCreateDefaultUser } from "@/lib/ingest/cascade";
import { getChefSyncStatus, syncChefWithCurio } from "@/lib/sync/chef";
import { verifySyncSecret } from "@/lib/sync/goodreadsAuthStore";
import { getV2SyncConnectorStatus, syncChefV2 } from "@/lib/v2/sync/runners";

async function resolveChefSyncUser(req: NextRequest): Promise<SafeUser> {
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
    const user = await resolveChefSyncUser(req);
    if (shouldUseV2(sqlite, user.id)) {
      return NextResponse.json({
        success: true,
        ...getV2SyncConnectorStatus(
          sqlite,
          user.id,
          "chef",
          (process.env.CHEF_API_URL || "http://host.docker.internal:8720").replace(/\/+$/, "")
        ),
      });
    }
    return NextResponse.json({
      success: true,
      ...getChefSyncStatus(user.id),
    });
  } catch (error: any) {
    if (error instanceof AuthError) {
      return NextResponse.json({ error: error.message }, { status: error.statusCode });
    }
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const user = await resolveChefSyncUser(req);
    const body = await req.json().catch(() => ({}));
    if (shouldUseV2(sqlite, user.id)) {
      const result = await syncChefV2(sqlite, user.id);
      return NextResponse.json({ success: true, ...result });
    }
    const result = await syncChefWithCurio(user.id, {
      force: Boolean(body?.force),
      ifStaleMs: typeof body?.ifStaleMs === "number" ? body.ifStaleMs : undefined,
    });
    return NextResponse.json({ success: true, ...result });
  } catch (error: any) {
    if (error instanceof AuthError) {
      return NextResponse.json({ error: error.message }, { status: error.statusCode });
    }
    return NextResponse.json(
      { success: false, error: error.message || "Chef UI sync failed" },
      { status: 503 }
    );
  }
}
