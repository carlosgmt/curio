import { NextRequest, NextResponse } from "next/server";
import { sqlite } from "@/db";
import { shouldUseV2 } from "@/db/v2/runtime";
import { AuthError, requireAuth } from "@/lib/auth/service";
import { getOrCreateDefaultUser } from "@/lib/ingest/cascade";
import { verifySyncSecret } from "@/lib/sync/goodreadsAuthStore";
import { ensureInstagramTopicSubBoards } from "@/lib/sync/instagramTopics";
import { handleV2OrganizeInstagramTopics } from "@/lib/v2/api/instagramTopics";

async function resolveCallerId(req: NextRequest): Promise<string> {
  const syncSecret = req.headers.get("x-curio-sync-secret")?.trim() || "";
  if (syncSecret) {
    if (!verifySyncSecret(syncSecret)) {
      throw new AuthError("Invalid sync secret", 401);
    }
    const defaultUser = await getOrCreateDefaultUser();
    return defaultUser.id;
  }
  const { user } = await requireAuth(req);
  return user.id;
}

export async function POST(req: NextRequest) {
  try {
    const userId = await resolveCallerId(req);
    if (shouldUseV2(sqlite, userId)) {
      const result = await handleV2OrganizeInstagramTopics(sqlite, userId);
      return NextResponse.json({ success: true, ...result });
    }
    const result = await ensureInstagramTopicSubBoards(userId);
    return NextResponse.json({ success: true, ...result });
  } catch (error: any) {
    if (error instanceof AuthError) {
      return NextResponse.json({ error: error.message }, { status: error.statusCode });
    }
    return NextResponse.json(
      { error: error?.message || "Failed to organize Instagram topics" },
      { status: 500 }
    );
  }
}
