import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { updateSaveCustomAttributes } from "@/lib/curio-learns/attributes";
import { db, userSaves, globalEntities, sqlite } from "@/db";
import { shouldUseV2 } from "@/db/v2/runtime";
import { eq } from "drizzle-orm";
import { requireAuth, AuthError } from "@/lib/auth/service";
import {
  handleLegacyCustomFieldsGet,
  handleLegacyCustomFieldsPost,
} from "@/lib/v2/api/saves";

const updateCustomFieldsSchema = z.object({
  customValues: z.record(z.string(), z.unknown()),
});

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { user } = await requireAuth(req);
    const { id: saveId } = await params;

    if (shouldUseV2(sqlite, user.id)) {
      const body = await req.json();
      const parsed = updateCustomFieldsSchema.safeParse(body);
      if (!parsed.success) {
        return NextResponse.json(
          { error: "Invalid payload", details: parsed.error },
          { status: 400 }
        );
      }
      const res = await handleLegacyCustomFieldsPost(
        sqlite,
        saveId,
        user.id,
        parsed.data.customValues
      );
      return NextResponse.json(res.body, { status: res.status });
    }

    const [save] = await db
      .select()
      .from(userSaves)
      .where(eq(userSaves.id, saveId))
      .limit(1);

    if (!save) {
      return NextResponse.json({ error: "Save not found" }, { status: 404 });
    }

    if (save.userId !== user.id) {
      return NextResponse.json({ error: "Forbidden: Not your save" }, { status: 403 });
    }

    const body = await req.json();
    const parsed = updateCustomFieldsSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid payload", details: parsed.error },
        { status: 400 }
      );
    }

    const result = await updateSaveCustomAttributes(saveId, parsed.data.customValues);

    return NextResponse.json({
      success: true,
      save: result.save,
      promotedAttributes: result.promotedAttributes,
    });
  } catch (error: any) {
    if (error instanceof AuthError) {
      return NextResponse.json({ error: error.message }, { status: error.statusCode });
    }
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { user } = await requireAuth(req);
    const { id: saveId } = await params;
    if (shouldUseV2(sqlite, user.id)) {
      const res = handleLegacyCustomFieldsGet(sqlite, saveId, user.id);
      return NextResponse.json(res.body, { status: res.status });
    }
    const [save] = await db
      .select({
        save: userSaves,
        entity: globalEntities,
      })
      .from(userSaves)
      .leftJoin(globalEntities, eq(userSaves.entityId, globalEntities.id))
      .where(eq(userSaves.id, saveId))
      .limit(1);

    if (!save) {
      return NextResponse.json({ error: "Save not found" }, { status: 404 });
    }

    if (save.save.userId !== user.id) {
      return NextResponse.json({ error: "Forbidden: Not your save" }, { status: 403 });
    }

    return NextResponse.json({
      userCustomValues: save.save.userCustomValues || {},
      extendedAttributes: save.entity?.extendedAttributes || {},
    });
  } catch (error: any) {
    if (error instanceof AuthError) {
      return NextResponse.json({ error: error.message }, { status: error.statusCode });
    }
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
