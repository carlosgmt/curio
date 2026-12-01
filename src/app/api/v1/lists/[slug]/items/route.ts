import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { addItemToList, removeItemFromList } from "@/lib/lists/service";
import { requireAuth, AuthError } from "@/lib/auth/service";
import { db, smartLists, sqlite } from "@/db";
import { shouldUseV2 } from "@/db/v2/runtime";
import { eq } from "drizzle-orm";
import {
  handleV2ListItemsDelete,
  handleV2ListItemsPost,
} from "@/lib/v2/api/legacyLists";

const addItemSchema = z.object({
  saveId: z.string().min(1),
  sectionHeader: z.string().optional().nullable(),
  curatorNote: z.string().optional().nullable(),
  isPinned: z.boolean().optional(),
  positionIndex: z.number().optional(),
});

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ slug: string }> }
) {
  try {
    const { user } = await requireAuth(req);
    const { slug } = await params;

    if (shouldUseV2(sqlite, user.id)) {
      const body = await req.json();
      const parsed = addItemSchema.safeParse(body);
      if (!parsed.success) {
        return NextResponse.json({ error: "Invalid payload", details: parsed.error }, { status: 400 });
      }
      const res = handleV2ListItemsPost(sqlite, user.id, slug, parsed.data);
      return NextResponse.json(res.body, { status: res.status });
    }

    const [list] = await db
      .select()
      .from(smartLists)
      .where(eq(smartLists.slug, slug))
      .limit(1);

    if (!list) {
      return NextResponse.json({ error: "List not found" }, { status: 404 });
    }

    if (list.userId !== user.id) {
      return NextResponse.json({ error: "Unauthorized to edit this list" }, { status: 403 });
    }

    const body = await req.json();
    const parsed = addItemSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid payload", details: parsed.error }, { status: 400 });
    }

    const item = await addItemToList(list.id, parsed.data.saveId, {
      sectionHeader: parsed.data.sectionHeader,
      curatorNote: parsed.data.curatorNote,
      isPinned: parsed.data.isPinned,
      positionIndex: parsed.data.positionIndex,
    });

    return NextResponse.json({ success: true, item }, { status: 201 });
  } catch (error: any) {
    if (error instanceof AuthError) {
      return NextResponse.json({ error: error.message }, { status: error.statusCode });
    }
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}

export async function DELETE(
  req: NextRequest,
  { params }: { params: Promise<{ slug: string }> }
) {
  try {
    const { user } = await requireAuth(req);
    const { slug } = await params;

    if (shouldUseV2(sqlite, user.id)) {
      const saveId = new URL(req.url).searchParams.get("saveId");
      if (!saveId) {
        return NextResponse.json({ error: "saveId query parameter is required" }, { status: 400 });
      }
      const res = handleV2ListItemsDelete(sqlite, user.id, slug, saveId);
      return NextResponse.json(res.body, { status: res.status });
    }

    const [list] = await db
      .select()
      .from(smartLists)
      .where(eq(smartLists.slug, slug))
      .limit(1);

    if (!list) {
      return NextResponse.json({ error: "List not found" }, { status: 404 });
    }

    if (list.userId !== user.id) {
      return NextResponse.json({ error: "Unauthorized to edit this list" }, { status: 403 });
    }

    const { searchParams } = new URL(req.url);
    const saveId = searchParams.get("saveId");

    if (!saveId) {
      return NextResponse.json({ error: "saveId query parameter is required" }, { status: 400 });
    }

    const removed = await removeItemFromList(list.id, saveId);
    return NextResponse.json({ success: true, removed });
  } catch (error: any) {
    if (error instanceof AuthError) {
      return NextResponse.json({ error: error.message }, { status: error.statusCode });
    }
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
