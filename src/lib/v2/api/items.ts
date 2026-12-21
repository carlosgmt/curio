import type Database from "better-sqlite3";
import { z } from "zod";
import {
  CONSUMPTION_STATES,
  INGESTION_CHANNELS,
  ITEM_KINDS,
  ITEM_STANCES,
  OWNER_SCOPES,
  VISIBILITIES,
} from "@/db/v2/facets";
import { resolveCollectionItemIds, type V2ItemRow } from "@/db/v2/visibility";
import { captureV2Item } from "@/lib/v2/ingest/capture";
import {
  archiveItem,
  deleteItem,
  getItemDetailsForViewer,
  updateItem,
} from "@/lib/v2/items/service";
import {
  promoteExistingOwnedItemToPurchaseHub,
  pushItemEditToPurchaseHub,
  shouldPushOwnedItemToPurchaseHub,
  type PurchaseHubPushOptions,
} from "@/lib/v2/sync/purchaseHub";

export interface HandlerResponse {
  status: number;
  body: Record<string, unknown>;
}

const createV2ItemSchema = z.object({
  channel: z.enum(INGESTION_CHANNELS).optional(),
  sourceSystem: z.string().optional(),
  externalId: z.string().optional().nullable(),
  kind: z.enum(ITEM_KINDS),
  subtype: z.string().optional().nullable(),
  silhouette: z.string().optional(),
  title: z.string().min(1),
  subtitle: z.string().optional().nullable(),
  summary: z.string().optional().nullable(),
  brandOrCreator: z.string().optional().nullable(),
  model: z.string().optional().nullable(),
  year: z.number().int().optional().nullable(),
  primaryDomain: z.string().optional().nullable(),
  domains: z.array(z.string()).optional(),
  heroImageUrl: z.string().optional().nullable(),
  sourceUrl: z.string().optional().nullable(),
  canonicalUrl: z.string().optional().nullable(),
  stance: z.enum(ITEM_STANCES).optional(),
  consumptionState: z.enum(CONSUMPTION_STATES).optional().nullable(),
  ownerScope: z.enum(OWNER_SCOPES).optional(),
  pricePaidCents: z.number().int().nonnegative().optional().nullable(),
  pricePaidCurrency: z.string().optional().nullable(),
  acquiredAt: z.string().optional().nullable(),
  warrantyUntil: z.string().optional().nullable(),
  locationLabel: z.string().optional().nullable(),
  personalNotes: z.string().optional().nullable(),
  isEncrypted: z.boolean().optional(),
  facets: z.record(z.string(), z.unknown()).optional(),
  tags: z.array(z.string()).optional(),
  identifiers: z
    .array(
      z.object({
        namespace: z.string().min(1),
        value: z.string().min(1),
        confidence: z.number().optional(),
      })
    )
    .optional(),
});

const patchV2ItemSchema = z.object({
  kind: z.enum(ITEM_KINDS).optional(),
  subtype: z.string().optional().nullable(),
  silhouette: z.string().optional(),
  title: z.string().min(1).optional(),
  subtitle: z.string().optional().nullable(),
  summary: z.string().optional().nullable(),
  brandOrCreator: z.string().optional().nullable(),
  model: z.string().optional().nullable(),
  year: z.number().int().optional().nullable(),
  primaryDomain: z.string().optional().nullable(),
  domains: z.array(z.string()).optional(),
  heroImageUrl: z.string().optional().nullable(),
  canonicalUrl: z.string().optional().nullable(),
  aliases: z.array(z.string()).optional(),
  stance: z.enum(ITEM_STANCES).optional(),
  consumptionState: z.enum(CONSUMPTION_STATES).optional().nullable(),
  consumedAt: z.string().optional().nullable(),
  consumedCount: z.number().int().nonnegative().optional(),
  ownerScope: z.enum(OWNER_SCOPES).optional(),
  rating: z.number().min(0).max(10).optional().nullable(),
  visibility: z.enum(VISIBILITIES).optional(),
  isEncrypted: z.boolean().optional(),
  color: z.string().optional().nullable(),
  material: z.string().optional().nullable(),
  locationLabel: z.string().optional().nullable(),
  pricePaidCents: z.number().int().nonnegative().optional().nullable(),
  pricePaidCurrency: z.string().optional().nullable(),
  acquiredAt: z.string().optional().nullable(),
  warrantyUntil: z.string().optional().nullable(),
  personalNotes: z.string().optional().nullable(),
  facetsPatch: z.record(z.string(), z.unknown()).optional(),
  privateStatePatch: z.record(z.string(), z.unknown()).optional(),
  tags: z.array(z.string()).optional(),
});

export function handleListV2Items(
  db: Database.Database,
  ownerId: string,
  searchParams: URLSearchParams
): HandlerResponse {
  const limitRaw = parseInt(searchParams.get("limit") || "50", 10);
  const limit = Number.isNaN(limitRaw) ? 50 : Math.min(200, Math.max(1, limitRaw));
  const offsetRaw = parseInt(searchParams.get("offset") || "0", 10);
  const offset = Number.isNaN(offsetRaw) ? 0 : Math.max(0, offsetRaw);
  const includeEncrypted = searchParams.get("includeEncrypted") === "true";

  const clauses = ["owner_id = ?", "archived_at IS NULL"];
  const args: unknown[] = [ownerId];

  if (!includeEncrypted) {
    clauses.push("is_encrypted = 0");
  }

  const kindParam = searchParams.get("kind")?.trim();
  if (kindParam) {
    const kinds = kindParam.split(",").map((s) => s.trim()).filter(Boolean);
    if (kinds.length > 0) {
      clauses.push(`kind IN (${kinds.map(() => "?").join(",")})`);
      args.push(...kinds);
    }
  }

  const stanceParam = searchParams.get("stance")?.trim();
  if (stanceParam) {
    const stances = stanceParam.split(",").map((s) => s.trim()).filter(Boolean);
    if (stances.length > 0) {
      clauses.push(`stance IN (${stances.map(() => "?").join(",")})`);
      args.push(...stances);
    }
  }

  const domainParam = searchParams.get("domain")?.trim();
  if (domainParam) {
    const domains = domainParam.split(",").map((s) => s.trim()).filter(Boolean);
    if (domains.length > 0) {
      clauses.push(
        `EXISTS (SELECT 1 FROM item_domains d WHERE d.item_id = items.id AND d.domain_slug IN (${domains.map(() => "?").join(",")}))`
      );
      args.push(...domains);
    }
  }

  const collectionId = searchParams.get("collectionId")?.trim();
  if (collectionId) {
    const memberIds = resolveCollectionItemIds(db, collectionId);
    if (memberIds.length === 0) {
      return { status: 200, body: { success: true, count: 0, items: [] } };
    }
    clauses.push(`id IN (${memberIds.map(() => "?").join(",")})`);
    args.push(...memberIds);
  }

  const rows = db
    .prepare(
      `SELECT * FROM items
       WHERE ${clauses.join(" AND ")}
       ORDER BY created_at DESC
       LIMIT ? OFFSET ?`
    )
    .all(...args, limit, offset) as V2ItemRow[];

  return {
    status: 200,
    body: {
      success: true,
      count: rows.length,
      items: rows,
    },
  };
}

export async function handleCreateV2Item(
  db: Database.Database,
  ownerId: string,
  body: unknown,
  opts?: { purchaseHubOptions?: PurchaseHubPushOptions }
): Promise<HandlerResponse> {
  const parsed = createV2ItemSchema.safeParse(body);
  if (!parsed.success) {
    return {
      status: 400,
      body: { error: "Invalid item payload", details: parsed.error.flatten() },
    };
  }

  const data = parsed.data;
  const result = await captureV2Item(db, {
    ownerId,
    channel: data.channel ?? "manual_form",
    sourceSystem: data.sourceSystem,
    externalId: data.externalId,
    kind: data.kind,
    subtype: data.subtype,
    silhouette: data.silhouette,
    title: data.title,
    subtitle: data.subtitle,
    summary: data.summary,
    brandOrCreator: data.brandOrCreator,
    model: data.model,
    year: data.year,
    primaryDomain: data.primaryDomain,
    domains: data.domains,
    heroImageUrl: data.heroImageUrl,
    sourceUrl: data.sourceUrl,
    canonicalUrl: data.canonicalUrl,
    stance: data.stance,
    consumptionState: data.consumptionState,
    ownerScope: data.ownerScope,
    pricePaidCents: data.pricePaidCents,
    pricePaidCurrency: data.pricePaidCurrency,
    acquiredAt: data.acquiredAt,
    warrantyUntil: data.warrantyUntil,
    locationLabel: data.locationLabel,
    personalNotes: data.personalNotes,
    isEncrypted: data.isEncrypted,
    facets: data.facets,
    tags: data.tags,
    identifiers: data.identifiers,
    purchaseHubOptions: opts?.purchaseHubOptions,
  });

  return {
    status: result.action === "created" ? 201 : 200,
    body: {
      success: true,
      action: result.action,
      item: result.details,
      purchaseHubProductId: result.purchaseHubProductId,
      queuedPurchaseHubPush: result.queuedPurchaseHubPush,
    },
  };
}

export function handleGetV2Item(
  db: Database.Database,
  itemId: string,
  viewerUserId?: string | null
): HandlerResponse {
  const view = getItemDetailsForViewer(db, itemId, viewerUserId);
  if (view.status === "not_found") {
    return { status: 404, body: { error: "Item not found" } };
  }
  if (view.status === "forbidden") {
    return { status: 403, body: { error: "Forbidden" } };
  }
  if (view.isOwner) {
    return {
      status: 200,
      body: {
        success: true,
        isOwner: true,
        ...view.details,
      },
    };
  }
  return {
    status: 200,
    body: {
      success: true,
      isOwner: false,
      item: view.publicItem,
      collections: view.publicCollections,
      owner: view.owner,
    },
  };
}

export async function handlePatchV2Item(
  db: Database.Database,
  itemId: string,
  ownerId: string,
  body: unknown,
  opts?: { purchaseHubOptions?: PurchaseHubPushOptions }
): Promise<HandlerResponse> {
  const parsed = patchV2ItemSchema.safeParse(body);
  if (!parsed.success) {
    return {
      status: 400,
      body: { error: "Invalid update payload", details: parsed.error.flatten() },
    };
  }

  try {
    const data = parsed.data;
    const updated = updateItem(
      db,
      itemId,
      ownerId,
      {
        ...data,
        privateStatePatch: data.privateStatePatch as Record<string, never> | undefined,
      },
      { source: "manual" }
    );

    let purchaseHubSynced = false;
    let purchaseHubProductId: string | null = null;
    let queuedPurchaseHubPush = false;
    const hasPhObs = updated.observations.some(
      (o) => o.source_system === "purchase_hub" && o.deleted_upstream_at === null
    );
    if (updated.item.is_encrypted === 0) {
      if (hasPhObs) {
        purchaseHubSynced = await pushItemEditToPurchaseHub(
          db,
          itemId,
          {
            title: data.title,
            brandOrCreator: data.brandOrCreator,
            model: data.model,
            locationLabel: data.locationLabel,
            warrantyUntil: data.warrantyUntil,
            notes: data.personalNotes,
            stance: data.stance,
          },
          opts?.purchaseHubOptions
        );
      } else if (
        updated.item.stance === "owned" &&
        shouldPushOwnedItemToPurchaseHub(updated.item)
      ) {
        const promoted = await promoteExistingOwnedItemToPurchaseHub(
          db,
          itemId,
          opts?.purchaseHubOptions
        );
        purchaseHubProductId = promoted.purchaseHubProductId;
        purchaseHubSynced = Boolean(promoted.purchaseHubProductId);
        queuedPurchaseHubPush = promoted.queuedRetry;
      }
    }

    return {
      status: 200,
      body: {
        success: true,
        ...updated,
        purchaseHubSync: purchaseHubSynced,
        purchaseHubProductId,
        queuedPurchaseHubPush,
      },
    };
  } catch (error: unknown) {
    const msg = error instanceof Error ? error.message : String(error);
    if (msg.startsWith("NOT_FOUND:")) return { status: 404, body: { error: msg } };
    if (msg.startsWith("FORBIDDEN:")) return { status: 403, body: { error: msg } };
    return { status: 400, body: { error: msg } };
  }
}

export function handleDeleteV2Item(
  db: Database.Database,
  itemId: string,
  ownerId: string,
  hard: boolean
): HandlerResponse {
  const existing = db
    .prepare(`SELECT id, owner_id FROM items WHERE id = ?`)
    .get(itemId) as { id: string; owner_id: string } | undefined;

  if (!existing) {
    return { status: 404, body: { error: "Item not found" } };
  }
  if (existing.owner_id !== ownerId) {
    return { status: 403, body: { error: "Forbidden" } };
  }

  const ok = hard ? deleteItem(db, itemId, ownerId) : archiveItem(db, itemId, ownerId);
  if (!ok) {
    return { status: 404, body: { error: "Item already removed or archived" } };
  }
  return {
    status: 200,
    body: {
      success: true,
      archived: !hard,
      deleted: hard,
    },
  };
}
