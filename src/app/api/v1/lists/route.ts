import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { sqlite } from "@/db";
import { shouldUseV2 } from "@/db/v2/runtime";
import { getUserLists, getBoardTree, createList, toggleSaveInLists } from "@/lib/lists/service";
import { ensureDefaultDomainBoards } from "@/lib/lists/places";
import {
  createCollection,
  toggleItemInCollections,
} from "@/lib/v2/collections/service";
import { ensureV2DefaultCollections } from "@/lib/v2/collections/defaults";
import {
  getV2BoardTreeAsLegacy,
  getV2UserListsAsLegacy,
  legacyAutoRulesToQuerySpec,
  toLegacySmartList,
} from "@/lib/v2/projection/legacyViews";
import { requireAuth, AuthError } from "@/lib/auth/service";

const createListSchema = z.object({
  title: z.string().min(1, "List title cannot be empty"),
  slug: z.string().optional(),
  description: z.string().optional(),
  parentId: z.string().nullable().optional(),
  positionIndex: z.number().int().optional(),
  visibility: z.enum(["PRIVATE", "UNLISTED", "PUBLIC"]).optional(),
  defaultLayout: z.enum(["masonry", "grid", "timeline", "shelf", "posters", "map"]).nullable().optional(),
  autoRules: z
    .object({
      coreType: z.string().optional(),
      typePathPrefix: z.string().optional(),
      typePathPrefixes: z.array(z.string()).optional(),
      excludeTypePathPrefixes: z.array(z.string()).optional(),
      tagsInclude: z.array(z.string()).optional(),
      maxPriceCents: z.number().optional(),
    })
    .optional(),
});

const syncListsSchema = z.object({
  saveId: z.string().min(1),
  listIds: z.array(z.string()),
});

export async function GET(req: NextRequest) {
  try {
    const { user } = await requireAuth(req);
    const { searchParams } = new URL(req.url);
    const rootOnly = searchParams.get("rootOnly") === "true";
    const parentIdParam = searchParams.get("parentId");
    const asTree = searchParams.get("tree") === "true";
    const syncDefaults = searchParams.get("syncDefaults") === "1";

    if (shouldUseV2(sqlite, user.id)) {
      if (syncDefaults) {
        ensureV2DefaultCollections(sqlite, user.id);
      }
      if (asTree) {
        const tree = getV2BoardTreeAsLegacy(sqlite, user.id);
        return NextResponse.json({ tree });
      }
      const lists = getV2UserListsAsLegacy(sqlite, user.id, {
        rootOnly,
        parentId: parentIdParam !== null ? (parentIdParam === "null" ? null : parentIdParam) : undefined,
      });
      return NextResponse.json({ lists });
    }

    if (syncDefaults) {
      await ensureDefaultDomainBoards(user.id);
    }

    if (asTree) {
      const tree = await getBoardTree(user.id);
      return NextResponse.json({ tree });
    }

    const lists = await getUserLists(user.id, {
      rootOnly,
      parentId: parentIdParam !== null ? (parentIdParam === "null" ? null : parentIdParam) : undefined,
    });

    return NextResponse.json({ lists });
  } catch (error: any) {
    if (error instanceof AuthError) {
      return NextResponse.json({ error: error.message }, { status: error.statusCode });
    }
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const { user } = await requireAuth(req);
    const body = await req.json();
    const parsed = createListSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid payload", details: parsed.error },
        { status: 400 }
      );
    }

    if (shouldUseV2(sqlite, user.id)) {
      const col = createCollection(sqlite, user.id, {
        title: parsed.data.title,
        slug: parsed.data.slug,
        description: parsed.data.description,
        parentId: parsed.data.parentId ? parsed.data.parentId : null,
        positionIndex: parsed.data.positionIndex,
        visibility: parsed.data.visibility,
        defaultLayout: parsed.data.defaultLayout as any,
        querySpec: legacyAutoRulesToQuerySpec(parsed.data.autoRules),
      });
      return NextResponse.json({ success: true, list: toLegacySmartList(col) }, { status: 201 });
    }

    const list = await createList(user.id, {
      ...parsed.data,
      parentId: parsed.data.parentId ? parsed.data.parentId : null,
    });

    return NextResponse.json({ success: true, list }, { status: 201 });
  } catch (error: any) {
    if (error instanceof AuthError) {
      return NextResponse.json({ error: error.message }, { status: error.statusCode });
    }
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}

export async function PUT(req: NextRequest) {
  try {
    const { user } = await requireAuth(req);
    const body = await req.json();
    const parsed = syncListsSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid payload", details: parsed.error },
        { status: 400 }
      );
    }

    if (shouldUseV2(sqlite, user.id)) {
      toggleItemInCollections(sqlite, user.id, parsed.data.saveId, parsed.data.listIds);
      return NextResponse.json({ success: true });
    }

    const result = await toggleSaveInLists(parsed.data.saveId, parsed.data.listIds, user.id);

    return NextResponse.json({ success: true, ...result });
  } catch (error: any) {
    if (error instanceof AuthError) {
      return NextResponse.json({ error: error.message }, { status: error.statusCode });
    }
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
