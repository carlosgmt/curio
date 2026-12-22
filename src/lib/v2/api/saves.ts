import type Database from "better-sqlite3";
import type { ConsumptionState, OwnerScope } from "@/db/v2/facets";
import type { V2ItemRow } from "@/db/v2/visibility";
import { handlePatchV2Item, type HandlerResponse } from "@/lib/v2/api/items";
import {
  addItemToCollection,
  createCollection,
  refreshOwnerCollectionCounts,
} from "@/lib/v2/collections/service";
import { getItemDetails, getItemDetailsForViewer, updateItem } from "@/lib/v2/items/service";
import { mapLegacyTypePathToV2Kind } from "@/lib/v2/projection/archetypeMap";
import { toLegacySaveDetailsFromViewer } from "@/lib/v2/projection/legacyViews";
import {
  promoteExistingOwnedItemToPurchaseHub,
  type PurchaseHubPushOptions,
} from "@/lib/v2/sync/purchaseHub";
import { computeChildAge, isMatildaSpeaker } from "@/lib/v2/api/quotes";
import { syncCurioSaveEditToChef } from "@/lib/sync/chef";
import { syncCurioSaveEditToCloset } from "@/lib/sync/closet";
import { classifyPurchaseHubItem } from "@/lib/sync/purchaseHub";

const STANDARD_CUSTOM_KEYS = new Set([
  "rating",
  "watchStatus",
  "dateWatched",
  "readingStatus",
  "shelf",
  "dateRead",
  "owned",
  "timesWorn",
  "inLaundry",
  "lastWorn",
  "size",
  "text",
  "quoteText",
  "quote_text",
  "author",
  "speaker",
  "date",
  "spokenAt",
  "location",
  "locationLabel",
  "context",
  "work",
  "sourceWork",
  "ageLabel",
  "audioUrl",
  "audioDurationSec",
  "capturedBy",
  "captureChannel",
]);

function safeJsonParse<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function mapLegacyCustomValuesToV2Patch(
  existingItem: V2ItemRow,
  customValues: Record<string, unknown>,
  targetKind?: string
): {
  rating?: number | null;
  consumptionState?: ConsumptionState | null;
  consumedAt?: string | null;
  consumedCount?: number;
  stance?: "owned" | "wishlist" | "saved_ref";
  brandOrCreator?: string | null;
  locationLabel?: string | null;
  personalNotes?: string | null;
  summary?: string | null;
  facetsPatch?: Record<string, unknown>;
  privateStatePatch?: Record<string, unknown>;
} {
  const kind = targetKind ?? existingItem.kind;
  const patch: ReturnType<typeof mapLegacyCustomValuesToV2Patch> = {};
  const facetsPatch: Record<string, unknown> = {};
  const privateStatePatch: Record<string, unknown> = {};

  if (typeof customValues.rating === "number" && Number.isFinite(customValues.rating)) {
    const raw = customValues.rating;
    patch.rating =
      (kind === "book" || kind === "film") && raw <= 5
        ? Math.min(10, Math.max(0, raw * 2))
        : Math.min(10, Math.max(0, raw));
  } else if (customValues.rating === null) {
    patch.rating = null;
  }

  if (typeof customValues.watchStatus === "string") {
    const ws = customValues.watchStatus.toUpperCase();
    if (ws === "WATCHED") patch.consumptionState = "consumed";
    else if (ws === "WATCHLIST") {
      patch.consumptionState = "queued";
      patch.stance = "wishlist";
    }
  }
  if (typeof customValues.dateWatched === "string") {
    patch.consumedAt = customValues.dateWatched;
  }

  const rs =
    typeof customValues.readingStatus === "string"
      ? customValues.readingStatus.toUpperCase()
      : null;
  const shelf =
    typeof customValues.shelf === "string" ? customValues.shelf.toLowerCase() : null;
  if (rs === "FINISHED" || shelf === "read") {
    patch.consumptionState = "consumed";
  } else if (rs === "READING" || shelf === "currently-reading") {
    patch.consumptionState = "in_progress";
  } else if (rs === "WANT_TO_READ" || shelf === "to-read") {
    patch.consumptionState = "queued";
  }
  if (typeof customValues.dateRead === "string") {
    patch.consumedAt = customValues.dateRead;
  }

  if (customValues.owned === true) {
    patch.stance = "owned";
  }

  if (typeof customValues.timesWorn === "number" && customValues.timesWorn >= 0) {
    patch.consumedCount = Math.round(customValues.timesWorn);
  }
  if (typeof customValues.inLaundry === "boolean") {
    privateStatePatch.inLaundry = customValues.inLaundry;
  }
  if (typeof customValues.lastWorn === "string") {
    privateStatePatch.lastWornAt = customValues.lastWorn;
  }
  if (kind === "garment" && typeof customValues.size === "string") {
    facetsPatch.size = customValues.size;
  }
  if (kind === "note") {
    const qText =
      typeof customValues.text === "string"
        ? customValues.text.trim()
        : typeof customValues.quoteText === "string"
        ? customValues.quoteText.trim()
        : typeof customValues.quote_text === "string"
        ? customValues.quote_text.trim()
        : undefined;
    if (qText !== undefined) {
      facetsPatch.quoteText = qText;
      patch.summary = qText;
    }
    const speaker =
      typeof customValues.author === "string"
        ? customValues.author.trim()
        : typeof customValues.speaker === "string"
        ? customValues.speaker.trim()
        : undefined;
    if (speaker !== undefined) {
      facetsPatch.speaker = speaker;
      patch.brandOrCreator = speaker || null;
    }
    const spokenAt =
      typeof customValues.date === "string"
        ? customValues.date.trim()
        : typeof customValues.spokenAt === "string"
        ? customValues.spokenAt.trim()
        : undefined;
    if (spokenAt !== undefined) {
      facetsPatch.spokenAt = spokenAt;
      const effectiveSpeaker = speaker !== undefined ? speaker : existingItem.brand_or_creator;
      if (isMatildaSpeaker(effectiveSpeaker) && /^\d{4}-\d{2}-\d{2}$/.test(spokenAt)) {
        const age = computeChildAge(spokenAt);
        if (age) {
          facetsPatch.ageLabel = age.ageLabel;
          facetsPatch.ageMonths = age.ageMonths;
        }
      }
    }
    const location =
      typeof customValues.location === "string"
        ? customValues.location.trim()
        : typeof customValues.locationLabel === "string"
        ? customValues.locationLabel.trim()
        : undefined;
    if (location !== undefined) {
      facetsPatch.locationLabel = location;
      patch.locationLabel = location || null;
    }
    if (typeof customValues.context === "string") {
      const ctx = customValues.context.trim();
      facetsPatch.context = ctx;
      patch.personalNotes = ctx || null;
    }
    const work =
      typeof customValues.work === "string"
        ? customValues.work.trim()
        : typeof customValues.sourceWork === "string"
        ? customValues.sourceWork.trim()
        : undefined;
    if (work !== undefined) {
      facetsPatch.sourceWork = work;
    }
  }

  const extraEntries: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(customValues)) {
    if (!STANDARD_CUSTOM_KEYS.has(k)) {
      extraEntries[k] = v;
    }
  }
  if (Object.keys(extraEntries).length > 0) {
    const existingPrivate = safeJsonParse<Record<string, unknown>>(
      existingItem.private_state_json,
      {}
    );
    const existingExtra =
      existingPrivate.extra && typeof existingPrivate.extra === "object"
        ? (existingPrivate.extra as Record<string, unknown>)
        : {};
    privateStatePatch.extra = { ...existingExtra, ...extraEntries };
  }

  if (Object.keys(facetsPatch).length > 0) patch.facetsPatch = facetsPatch;
  if (Object.keys(privateStatePatch).length > 0) patch.privateStatePatch = privateStatePatch;
  return patch;
}

export async function handleLegacyPatchV2Save(
  db: Database.Database,
  saveId: string,
  ownerId: string,
  payload: {
    title?: string | null;
    privateTitle?: string | null;
    brandOrCreator?: string | null;
    summary?: string | null;
    heroImageUrl?: string | null;
    personalNotes?: string | null;
    autoTags?: string[];
    wishlist?: boolean;
    isPrivateMemo?: boolean;
    typePath?: string | null;
    userCustomValues?: Record<string, unknown>;
  },
  opts?: {
    purchaseHubOptions?: PurchaseHubPushOptions;
    skipExternalWriteThrough?: boolean;
  }
): Promise<HandlerResponse> {
  const existing = getItemDetails(db, saveId);
  if (!existing) {
    return { status: 404, body: { error: "Save not found" } };
  }
  if (existing.item.owner_id !== ownerId) {
    return { status: 403, body: { error: "Forbidden: Not your save" } };
  }

  const nextTitle =
    payload.title !== undefined && payload.title !== null
      ? payload.title
      : payload.privateTitle !== undefined && payload.privateTitle !== null
      ? payload.privateTitle
      : undefined;

  let kindPatch: { kind?: V2ItemRow["kind"]; subtype?: string | null } = {};
  if (payload.typePath) {
    kindPatch = mapLegacyTypePathToV2Kind(
      payload.typePath,
      undefined,
      payload.isPrivateMemo
    );
  } else if (payload.isPrivateMemo === true) {
    kindPatch = { kind: "note", subtype: "memo" };
  }

  const customPatch = payload.userCustomValues
    ? mapLegacyCustomValuesToV2Patch(
        existing.item,
        payload.userCustomValues,
        kindPatch.kind ?? existing.item.kind
      )
    : {};

  // Only clear wishlist -> saved_ref when exiting wishlist state; preserve owned/retired/sold
  let stancePatch = customPatch.stance;
  if (payload.wishlist !== undefined && !stancePatch) {
    if (payload.wishlist) {
      stancePatch = "wishlist";
    } else if (existing.item.stance === "wishlist") {
      stancePatch = "saved_ref";
    }
  }

  const patchRes = await handlePatchV2Item(
    db,
    saveId,
    ownerId,
    {
      ...kindPatch,
      ...(nextTitle !== undefined ? { title: nextTitle } : {}),
      ...(payload.brandOrCreator !== undefined
        ? { brandOrCreator: payload.brandOrCreator }
        : customPatch.brandOrCreator !== undefined
        ? { brandOrCreator: customPatch.brandOrCreator }
        : {}),
      ...(payload.summary !== undefined
        ? { summary: payload.summary }
        : customPatch.summary !== undefined
        ? { summary: customPatch.summary }
        : {}),
      ...(payload.heroImageUrl !== undefined
        ? { heroImageUrl: payload.heroImageUrl }
        : {}),
      ...(payload.personalNotes !== undefined
        ? { personalNotes: payload.personalNotes }
        : customPatch.personalNotes !== undefined
        ? { personalNotes: customPatch.personalNotes }
        : {}),
      ...(customPatch.locationLabel !== undefined
        ? { locationLabel: customPatch.locationLabel }
        : {}),
      ...(payload.autoTags !== undefined ? { tags: payload.autoTags } : {}),
      ...(payload.isPrivateMemo !== undefined
        ? { isEncrypted: payload.isPrivateMemo }
        : {}),
      ...(customPatch.rating !== undefined ? { rating: customPatch.rating } : {}),
      ...(customPatch.consumptionState !== undefined
        ? { consumptionState: customPatch.consumptionState }
        : {}),
      ...(customPatch.consumedAt !== undefined
        ? { consumedAt: customPatch.consumedAt }
        : {}),
      ...(customPatch.consumedCount !== undefined
        ? { consumedCount: customPatch.consumedCount }
        : {}),
      ...(stancePatch !== undefined ? { stance: stancePatch } : {}),
      ...(customPatch.facetsPatch !== undefined
        ? { facetsPatch: customPatch.facetsPatch }
        : {}),
      ...(customPatch.privateStatePatch !== undefined
        ? { privateStatePatch: customPatch.privateStatePatch }
        : {}),
    },
    { purchaseHubOptions: opts?.purchaseHubOptions }
  );

  if (patchRes.status !== 200) {
    return patchRes;
  }

  if (!opts?.skipExternalWriteThrough) {
    const closetObs = existing.observations.find(
      (o) => o.source_system === "closet" && o.external_id && o.deleted_upstream_at === null
    );
    if (closetObs?.external_id) {
      const cv = payload.userCustomValues;
      await syncCurioSaveEditToCloset(closetObs.external_id, {
        title: nextTitle,
        brandOrCreator: payload.brandOrCreator,
        personalNotes:
          payload.personalNotes !== undefined ? payload.personalNotes ?? "" : undefined,
        size: cv && typeof cv.size === "string" ? cv.size : undefined,
        inLaundry: cv && typeof cv.inLaundry === "boolean" ? cv.inLaundry : undefined,
      }).catch(() => {});
    }

    const chefObs = existing.observations.find(
      (o) => o.source_system === "chef" && o.external_id && o.deleted_upstream_at === null
    );
    if (chefObs?.external_id) {
      const chefKey = chefObs.external_id.startsWith("recipe:")
        ? chefObs.external_id
        : `recipe:${chefObs.external_id}`;
      await syncCurioSaveEditToChef(chefKey, {
        title: nextTitle,
        summary: payload.summary,
        personalNotes:
          payload.personalNotes !== undefined ? payload.personalNotes ?? "" : undefined,
        autoTags: payload.autoTags,
      }).catch(() => {});
    }
  }

  const refreshed = getItemDetailsForViewer(db, saveId, ownerId);
  const legacy = toLegacySaveDetailsFromViewer(db, refreshed);
  return {
    status: 200,
    body: {
      success: true,
      ...legacy.details,
      purchaseHubSync: patchRes.body.purchaseHubSync,
      purchaseHubProductId: patchRes.body.purchaseHubProductId ?? null,
      queuedPurchaseHubPush: patchRes.body.queuedPurchaseHubPush ?? false,
    },
  };
}

export async function handleLegacyMarkBoughtV2(
  db: Database.Database,
  saveId: string,
  ownerId: string,
  input: {
    price?: number | null;
    currency?: string;
    orderDate?: string;
    retailer?: string;
    category?: string;
    ownerScope?: "home" | "personal";
    collections?: string[];
    location?: string;
    notes?: string;
    logToPurchaseHub?: boolean;
  },
  opts?: PurchaseHubPushOptions
): Promise<HandlerResponse> {
  const existing = getItemDetails(db, saveId);
  if (!existing) {
    return { status: 404, body: { error: "Save not found" } };
  }
  if (existing.item.owner_id !== ownerId) {
    return { status: 403, body: { error: "Forbidden: Not your save" } };
  }

  const item = existing.item;
  const isBookSave = item.kind === "book";
  const rawCategory = input.category?.trim();
  const category =
    rawCategory && rawCategory !== "Other"
      ? rawCategory
      : isBookSave
      ? "Books & Media"
      : rawCategory || "Other";
  const ownerScope: OwnerScope = input.ownerScope ?? "home";
  const currency = (input.currency || item.price_paid_currency || "CHF").toUpperCase();
  const orderDate = input.orderDate?.trim() || new Date().toISOString().slice(0, 10);
  const retailer = input.retailer?.trim() || "Manual";
  const collectionsList = (input.collections || []).map((c) => c.trim()).filter(Boolean);
  const effectivePriceCents =
    input.price !== undefined && input.price !== null
      ? Math.round(input.price * 100)
      : item.price_paid_cents;
  const effectiveNotes =
    input.notes !== undefined ? input.notes.trim() || null : item.personal_notes;

  const cls = classifyPurchaseHubItem({
    product_id: item.id,
    canonical_name: item.title,
    brand: item.brand_or_creator ?? null,
    category: category.toLowerCase() === "apparel" ? "Other" : category,
    collections: collectionsList,
    closet_exported: false,
  });

  const targetBoard =
    cls.boards[0] || {
      rootSlug: "my-stuff",
      rootTitle: "My Stuff",
      rootDefaultLayout: "shelf" as const,
      subSlug: "my-stuff-other",
      subTitle: "Other",
      subDefaultLayout: "shelf" as const,
      sectionHeader: collectionsList[0] || null,
    };

  updateItem(
    db,
    saveId,
    ownerId,
    {
      stance: "owned",
      ownerScope,
      pricePaidCents: effectivePriceCents ?? null,
      pricePaidCurrency: currency,
      acquiredAt: orderDate,
      locationLabel: input.location ?? item.location_label,
      personalNotes: effectiveNotes,
      privateStatePatch: {
        retailerPurchasedFrom: retailer,
      },
    },
    { source: "manual" }
  );

  // Ensure hierarchical target board in v2 collections
  const existingRoot = db
    .prepare(`SELECT id FROM collections WHERE owner_id = ? AND slug = ? LIMIT 1`)
    .get(ownerId, targetBoard.rootSlug) as { id: string } | undefined;
  const rootId = existingRoot
    ? existingRoot.id
    : createCollection(db, ownerId, {
        title: targetBoard.rootTitle,
        slug: targetBoard.rootSlug,
        defaultLayout: targetBoard.rootDefaultLayout as any,
        visibility: "PRIVATE",
      }).id;

  let targetBoardId = rootId;
  let targetBoardSlug = targetBoard.rootSlug;
  if (targetBoard.subSlug && targetBoard.subTitle) {
    const existingSub = db
      .prepare(`SELECT id FROM collections WHERE owner_id = ? AND slug = ? LIMIT 1`)
      .get(ownerId, targetBoard.subSlug) as { id: string } | undefined;
    targetBoardId = existingSub
      ? existingSub.id
      : createCollection(db, ownerId, {
          title: targetBoard.subTitle,
          slug: targetBoard.subSlug,
          parentId: rootId,
          defaultLayout: targetBoard.subDefaultLayout as any,
          visibility: "PRIVATE",
        }).id;
    targetBoardSlug = targetBoard.subSlug;
  }

  addItemToCollection(db, targetBoardId, saveId, {
    sectionHeader: collectionsList[0] || targetBoard.sectionHeader || null,
  });
  refreshOwnerCollectionCounts(db, ownerId);

  let purchaseHubSynced = false;
  let purchaseHubProductId: string | null = null;
  let queuedPurchaseHubPush = false;

  if (input.logToPurchaseHub !== false) {
    const promoted = await promoteExistingOwnedItemToPurchaseHub(db, saveId, opts);
    purchaseHubProductId = promoted.purchaseHubProductId;
    purchaseHubSynced = Boolean(promoted.purchaseHubProductId);
    queuedPurchaseHubPush = promoted.queuedRetry;
  }

  const refreshed = getItemDetailsForViewer(db, saveId, ownerId);
  const legacy = toLegacySaveDetailsFromViewer(db, refreshed);

  return {
    status: 200,
    body: {
      success: true,
      save: legacy.details?.save,
      entity: legacy.details?.entity,
      targetBoardSlug,
      targetBoardId,
      purchaseHubSynced,
      purchaseHubProductId,
      queuedPurchaseHubPush,
    },
  };
}

export function handleLegacyCustomFieldsGet(
  db: Database.Database,
  saveId: string,
  ownerId: string
): HandlerResponse {
  const existing = getItemDetails(db, saveId);
  if (!existing) return { status: 404, body: { error: "Save not found" } };
  if (existing.item.owner_id !== ownerId) {
    return { status: 403, body: { error: "Forbidden: Not your save" } };
  }
  const view = getItemDetailsForViewer(db, saveId, ownerId);
  const legacy = toLegacySaveDetailsFromViewer(db, view);
  const priv = safeJsonParse<Record<string, unknown>>(existing.item.private_state_json, {});
  const extra =
    priv.extra && typeof priv.extra === "object"
      ? (priv.extra as Record<string, unknown>)
      : {};
  return {
    status: 200,
    body: {
      userCustomValues: {
        ...extra,
        ...(legacy.details?.save.userCustomValues ?? {}),
      },
      extendedAttributes: legacy.details?.entity?.extendedAttributes ?? {},
    },
  };
}

export async function handleLegacyCustomFieldsPost(
  db: Database.Database,
  saveId: string,
  ownerId: string,
  customValues: Record<string, unknown>
): Promise<HandlerResponse> {
  const res = await handleLegacyPatchV2Save(
    db,
    saveId,
    ownerId,
    { userCustomValues: customValues },
    { skipExternalWriteThrough: true }
  );
  if (res.status !== 200) return res;
  return {
    status: 200,
    body: {
      success: true,
      save: res.body.save,
      promotedAttributes: Object.keys(customValues),
    },
  };
}
