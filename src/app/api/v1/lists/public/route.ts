import { NextRequest, NextResponse } from "next/server";
import { db, smartLists, listItems, users, sqlite } from "@/db";
import { shouldUseV2 } from "@/db/v2/runtime";
import { eq, desc, sql } from "drizzle-orm";
import { handleV2PublicListsGet } from "@/lib/v2/api/legacyLists";

export async function GET(req: NextRequest) {
  try {
    if (shouldUseV2(sqlite)) {
      const res = handleV2PublicListsGet(sqlite);
      return NextResponse.json(res.body, { status: res.status });
    }
    const lists = await db
      .select({
        id: smartLists.id,
        title: smartLists.title,
        slug: smartLists.slug,
        description: smartLists.description,
        createdAt: smartLists.createdAt,
        ownerUsername: users.username,
        ownerDisplayName: users.displayName,
        itemCount: sql<number>`(SELECT COUNT(*) FROM ${listItems} WHERE ${listItems.listId} = ${smartLists.id})`,
      })
      .from(smartLists)
      .leftJoin(users, eq(smartLists.userId, users.id))
      .where(eq(smartLists.visibility, "PUBLIC"))
      .orderBy(desc(smartLists.createdAt))
      .limit(6);

    return NextResponse.json({ success: true, lists });
  } catch (error: any) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
