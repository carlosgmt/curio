import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { and, eq, inArray } from "drizzle-orm";
import { db, listItems, smartLists, sqlite, userSaves } from "@/db";
import { shouldUseV2 } from "@/db/v2/runtime";
import { AuthError, requireAuth } from "@/lib/auth/service";
import { deleteSave } from "@/lib/saves/service";
import { handleV2BulkSaves } from "@/lib/v2/api/bulk";

const bulkSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("add_to_board"),
    saveIds: z.array(z.string().min(1)).min(1).max(200),
    boardId: z.string().min(1),
  }),
  z.object({
    action: z.literal("remove_from_board"),
    saveIds: z.array(z.string().min(1)).min(1).max(200),
    boardId: z.string().min(1),
  }),
  z.object({
    action: z.literal("move_to_board"),
    saveIds: z.array(z.string().min(1)).min(1).max(200),
    fromBoardId: z.string().min(1),
    toBoardId: z.string().min(1),
  }),
  z.object({
    action: z.literal("wishlist"),
    saveIds: z.array(z.string().min(1)).min(1).max(200),
    wishlist: z.boolean(),
  }),
  z.object({
    action: z.literal("set_stance"),
    saveIds: z.array(z.string().min(1)).min(1).max(200),
    stance: z.enum(["owned", "wishlist", "saved_ref"]),
  }),
  z.object({
    action: z.literal("add_tag"),
    saveIds: z.array(z.string().min(1)).min(1).max(200),
    tag: z.string().trim().min(1).max(48),
  }),
  z.object({
    action: z.literal("remove_tag"),
    saveIds: z.array(z.string().min(1)).min(1).max(200),
    tag: z.string().trim().min(1).max(48),
  }),
  z.object({
    action: z.literal("archive"),
    saveIds: z.array(z.string().min(1)).min(1).max(200),
  }),
  z.object({
    action: z.literal("delete"),
    saveIds: z.array(z.string().min(1)).min(1).max(200),
  }),
]);

export async function POST(req: NextRequest) {
  try {
    const { user } = await requireAuth(req);
    const body = await req.json().catch(() => ({}));
    const parsed = bulkSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid bulk operation payload", details: parsed.error },
        { status: 400 }
      );
    }

    if (shouldUseV2(sqlite, user.id)) {
      const res = handleV2BulkSaves(sqlite, user.id, parsed.data);
      return NextResponse.json(res.body, { status: res.status });
    }

    const ownedRows = await db
      .select({
        id: userSaves.id,
        autoTags: userSaves.autoTags,
      })
      .from(userSaves)
      .where(
        and(
          inArray(userSaves.id, parsed.data.saveIds),
          eq(userSaves.userId, user.id)
        )
      );

    if (ownedRows.length === 0) {
      return NextResponse.json(
        { error: "No matching owned saves found" },
        { status: 404 }
      );
    }

    const ownedIds = ownedRows.map((r) => r.id);

    switch (parsed.data.action) {
      case "add_to_board": {
        const [targetBoard] = await db
          .select()
          .from(smartLists)
          .where(
            and(
              eq(smartLists.id, parsed.data.boardId),
              eq(smartLists.userId, user.id)
            )
          )
          .limit(1);

        if (!targetBoard) {
          return NextResponse.json({ error: "Target board not found" }, { status: 404 });
        }

        const existingRows = await db
          .select({ saveId: listItems.saveId, positionIndex: listItems.positionIndex })
          .from(listItems)
          .where(eq(listItems.listId, targetBoard.id));

        const existingSet = new Set(existingRows.map((r) => r.saveId));
        let nextPos =
          existingRows.length > 0
            ? Math.max(...existingRows.map((r) => r.positionIndex ?? 0)) + 1
            : 0;

        let added = 0;
        for (const saveId of ownedIds) {
          if (existingSet.has(saveId)) continue;
          await db.insert(listItems).values({
            listId: targetBoard.id,
            saveId,
            positionIndex: nextPos++,
          });
          added++;
        }

        return NextResponse.json({ success: true, affected: added });
      }

      case "wishlist": {
        await db
          .update(userSaves)
          .set({ wishlist: parsed.data.wishlist })
          .where(
            and(inArray(userSaves.id, ownedIds), eq(userSaves.userId, user.id))
          );

        return NextResponse.json({ success: true, affected: ownedIds.length });
      }

      case "add_tag": {
        const cleanTag = parsed.data.tag.replace(/^#+/, "").trim();
        let updatedCount = 0;

        for (const row of ownedRows) {
          const currentTags = Array.isArray(row.autoTags) ? row.autoTags : [];
          const hasTag = currentTags.some(
            (t) => t.toLowerCase() === cleanTag.toLowerCase()
          );
          if (hasTag) continue;
          await db
            .update(userSaves)
            .set({ autoTags: [...currentTags, cleanTag] })
            .where(and(eq(userSaves.id, row.id), eq(userSaves.userId, user.id)));
          updatedCount++;
        }

        return NextResponse.json({ success: true, affected: updatedCount });
      }

      case "delete": {
        let deleted = 0;
        for (const saveId of ownedIds) {
          if (await deleteSave(saveId)) {
            deleted++;
          }
        }
        return NextResponse.json({ success: true, affected: deleted });
      }
    }
  } catch (error: any) {
    if (error instanceof AuthError) {
      return NextResponse.json({ error: error.message }, { status: error.statusCode });
    }
    return NextResponse.json(
      { error: error?.message || "Bulk operation failed" },
      { status: 500 }
    );
  }
}
