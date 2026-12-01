import { NextRequest, NextResponse } from "next/server";
import { and, desc, eq, or } from "drizzle-orm";
import { db, globalEntities, sqlite, users, userSaves } from "@/db";
import { shouldUseV2 } from "@/db/v2/runtime";
import { AuthError, requireAuth } from "@/lib/auth/service";
import { getConnectedSavesMap } from "@/lib/connections/service";
import { computeLibraryStats, toLibraryBookView } from "@/lib/books/library";
import { findDuplicateBookGroups } from "@/lib/books/deduplicate";
import { getV2LibraryBooksPayload } from "@/lib/v2/projection/legacyViews";
import {
  getGoodreadsAuthRecord,
  getOrCreateSyncSecret,
} from "@/lib/sync/goodreadsAuthStore";

export async function GET(req: NextRequest) {
  try {
    const { user } = await requireAuth(req);

    // Ensure host cron sync secret is provisioned in data directory
    try {
      getOrCreateSyncSecret();
    } catch {
      // ignore if read-only in tests
    }

    if (shouldUseV2(sqlite, user.id)) {
      const v2Payload = getV2LibraryBooksPayload(sqlite, user.id);
      const authRec = getGoodreadsAuthRecord(user.id);
      const hasCookie = Boolean(authRec?.cookie);
      return NextResponse.json({
        ...v2Payload,
        goodreadsStatus: {
          ...v2Payload.goodreadsStatus,
          configured: Boolean(
            (authRec?.goodreadsUserId || v2Payload.goodreadsStatus.goodreadsUserId) && hasCookie
          ),
          goodreadsUserId: authRec?.goodreadsUserId || v2Payload.goodreadsStatus.goodreadsUserId,
          hasCookie,
        },
      });
    }

    const rows = await db
      .select({
        save: userSaves,
        entity: globalEntities,
      })
      .from(userSaves)
      .leftJoin(globalEntities, eq(userSaves.entityId, globalEntities.id))
      .where(
        and(
          eq(userSaves.userId, user.id),
          eq(userSaves.isPrivateMemo, false),
          or(
            eq(globalEntities.coreType, "BOOK"),
            eq(userSaves.typePath, "/product/book")
          )
        )
      )
      .orderBy(desc(userSaves.createdAt));

    const saveIds = rows.map((r) => r.save.id);
    const connectionsMap =
      saveIds.length > 0 ? await getConnectedSavesMap(saveIds) : new Map();

    const books = rows.map((r) => {
      const view = toLibraryBookView(r.save, r.entity);
      view.card.connections = connectionsMap.get(r.save.id) ?? [];
      return view;
    });

    const stats = computeLibraryStats(books);
    const duplicateGroups = findDuplicateBookGroups(rows);
    const duplicateCount = duplicateGroups.reduce((acc, g) => acc + g.length - 1, 0);

    const [freshUser] = await db
      .select()
      .from(users)
      .where(eq(users.id, user.id))
      .limit(1);
    const tokens = (freshUser?.googleSyncTokens as Record<string, any>) || {};
    const authRec = getGoodreadsAuthRecord(user.id);
    const hasCookie = Boolean(authRec?.cookie);
    const goodreadsUserId =
      authRec?.goodreadsUserId || tokens.goodreadsUserId || null;

    return NextResponse.json({
      success: true,
      books,
      stats,
      duplicateCount,
      goodreadsStatus: {
        configured: Boolean(goodreadsUserId && hasCookie),
        goodreadsUserId,
        hasCookie,
        authStatus:
          tokens.goodreadsAuthStatus || (hasCookie ? "ok" : "unconfigured"),
        lastError: tokens.goodreadsLastError || null,
        lastSyncedAt:
          tokens.goodreadsLastSyncedAt || tokens.lastFeedSyncAt || null,
      },
    });
  } catch (err: any) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.statusCode });
    }
    return NextResponse.json(
      { error: err?.message || "Failed to load library" },
      { status: 500 }
    );
  }
}
