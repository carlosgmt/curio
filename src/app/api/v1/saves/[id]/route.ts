import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { sqlite } from "@/db";
import { shouldUseV2 } from "@/db/v2/runtime";
import { getSaveDetails, updateSaveDetails, deleteSave } from "@/lib/saves/service";
import { requireAuth, AuthError } from "@/lib/auth/service";
import { syncCurioSaveEditToCloset } from "@/lib/sync/closet";
import { syncCurioSaveEditToPurchaseHub } from "@/lib/sync/purchaseHub";
import { syncCurioSaveEditToChef } from "@/lib/sync/chef";
import { handleDeleteV2Item } from "@/lib/v2/api/items";
import { getItemDetailsForViewer } from "@/lib/v2/items/service";
import { handleLegacyPatchV2Save } from "@/lib/v2/api/saves";
import { toLegacySaveDetailsFromViewer } from "@/lib/v2/projection/legacyViews";

const updateSaveSchema = z.object({
  privateTitle: z.string().optional().nullable(),
  personalNotes: z.string().optional().nullable(),
  typePath: z.string().optional().nullable(),
  userCustomValues: z.record(z.string(), z.unknown()).optional(),
  autoTags: z.array(z.string()).optional(),
  isPrivateMemo: z.boolean().optional(),
  wishlist: z.boolean().optional(),
  title: z.string().optional().nullable(),
  brandOrCreator: z.string().optional().nullable(),
  summary: z.string().optional().nullable(),
  heroImageUrl: z.string().optional().nullable(),
});

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { user } = await requireAuth(req);
    const { id: saveId } = await params;

    if (shouldUseV2(sqlite, user.id)) {
      const view = getItemDetailsForViewer(sqlite, saveId, user.id);
      if (view.status === "not_found") {
        return NextResponse.json({ error: "Save not found" }, { status: 404 });
      }
      if (view.status === "forbidden") {
        return NextResponse.json({ error: "Forbidden: Not your save" }, { status: 403 });
      }
      const legacy = toLegacySaveDetailsFromViewer(sqlite, view);
      return NextResponse.json({ success: true, ...legacy.details });
    }

    const details = await getSaveDetails(saveId);

    if (!details) {
      return NextResponse.json({ error: "Save not found" }, { status: 404 });
    }

    if (details.save.userId !== user.id) {
      return NextResponse.json({ error: "Forbidden: Not your save" }, { status: 403 });
    }

    return NextResponse.json({ success: true, ...details });
  } catch (error: any) {
    if (error instanceof AuthError) {
      return NextResponse.json({ error: error.message }, { status: error.statusCode });
    }
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { user } = await requireAuth(req);
    const { id: saveId } = await params;

    if (shouldUseV2(sqlite, user.id)) {
      const body = await req.json();
      const parsed = updateSaveSchema.safeParse(body);
      if (!parsed.success) {
        return NextResponse.json({ error: "Invalid payload", details: parsed.error }, { status: 400 });
      }
      const res = await handleLegacyPatchV2Save(sqlite, saveId, user.id, parsed.data);
      return NextResponse.json(res.body, { status: res.status });
    }

    const details = await getSaveDetails(saveId);
    if (!details) {
      return NextResponse.json({ error: "Save not found" }, { status: 404 });
    }

    if (details.save.userId !== user.id) {
      return NextResponse.json({ error: "Forbidden: Not your save" }, { status: 403 });
    }

    const body = await req.json();
    const parsed = updateSaveSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid payload", details: parsed.error }, { status: 400 });
    }

    const updated = await updateSaveDetails(saveId, parsed.data);
    if (!updated) {
      return NextResponse.json({ error: "Save not found" }, { status: 404 });
    }

    // Best-effort write-through to closet-ui if this save maps to a Closet garment or outfit
    const entityKey = updated.entity?.entityKey ?? details.entity?.entityKey;
    if (entityKey && /^(?:closet:)?(?:garment|outfit):\d+$/.test(entityKey)) {
      const customVals = parsed.data.userCustomValues;
      await syncCurioSaveEditToCloset(entityKey, {
        title: parsed.data.title ?? parsed.data.privateTitle,
        brandOrCreator: parsed.data.brandOrCreator,
        personalNotes:
          parsed.data.personalNotes !== undefined
            ? parsed.data.personalNotes ?? ""
            : undefined,
        size:
          customVals && typeof customVals.size === "string"
            ? customVals.size
            : undefined,
        inLaundry:
          customVals && typeof customVals.inLaundry === "boolean"
            ? customVals.inLaundry
            : undefined,
      }).catch(() => {});
    }

    // Best-effort write-through to Purchase Hub if linked to a purchase-hub product
    const extAttrs =
      (updated.entity?.extendedAttributes as Record<string, unknown> | undefined) ??
      (details.entity?.extendedAttributes as Record<string, unknown> | undefined) ??
      null;
    await syncCurioSaveEditToPurchaseHub(
      {
        entityKey: entityKey ?? null,
        canonicalExternalId: updated.entity?.canonicalExternalId ?? details.entity?.canonicalExternalId ?? null,
        extendedAttributes: extAttrs,
      },
      {
        title: parsed.data.title ?? parsed.data.privateTitle,
        brandOrCreator: parsed.data.brandOrCreator,
        personalNotes:
          parsed.data.personalNotes !== undefined
            ? parsed.data.personalNotes ?? ""
            : undefined,
      }
    ).catch(() => {});

    // Best-effort write-through to Chef UI if linked to a synced recipe
    if (entityKey && entityKey.startsWith("recipe:")) {
      await syncCurioSaveEditToChef(entityKey, {
        title: parsed.data.title ?? parsed.data.privateTitle,
        summary: parsed.data.summary,
        personalNotes:
          parsed.data.personalNotes !== undefined
            ? parsed.data.personalNotes ?? ""
            : undefined,
        autoTags: parsed.data.autoTags,
      }).catch(() => {});
    }

    return NextResponse.json({ success: true, ...updated });
  } catch (error: any) {
    if (error instanceof AuthError) {
      return NextResponse.json({ error: error.message }, { status: error.statusCode });
    }
    if (error.message?.includes("not found")) {
      return NextResponse.json({ error: error.message }, { status: 404 });
    }
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}

export async function DELETE(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { user } = await requireAuth(req);
    const { id: saveId } = await params;

    if (shouldUseV2(sqlite, user.id)) {
      const res = handleDeleteV2Item(sqlite, saveId, user.id, true);
      return NextResponse.json(res.body, { status: res.status });
    }

    const details = await getSaveDetails(saveId);
    if (!details) {
      return NextResponse.json({ error: "Save not found" }, { status: 404 });
    }

    if (details.save.userId !== user.id) {
      return NextResponse.json({ error: "Forbidden: Not your save" }, { status: 403 });
    }

    const deleted = await deleteSave(saveId);
    if (!deleted) {
      return NextResponse.json({ error: "Save not found" }, { status: 404 });
    }

    return NextResponse.json({ success: true });
  } catch (error: any) {
    if (error instanceof AuthError) {
      return NextResponse.json({ error: error.message }, { status: error.statusCode });
    }
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
