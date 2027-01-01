import type Database from "better-sqlite3";
import crypto from "crypto";
import { syncItemToFts } from "@/db/v2/ddl";
import {
  isWorkUniqueNamespace,
  privateStateSchema,
  userOverridesSchema,
  validateFacetsForKind,
  type ConsumptionState,
  type IngestionChannel,
  type ItemKind,
  type ItemStance,
  type ObservationRole,
  type OwnerScope,
  type PrivateState,
  type UserOverrides,
  type Visibility,
} from "@/db/v2/facets";
import {
  canViewPublicly,
  isHardSealed,
  projectItemForPublic,
  type PublicItemProjection,
  type V2ItemRow,
} from "@/db/v2/visibility";
import { getConnectedItems, suspendSyncedEdgesForItem, type V2EdgeItem } from "@/lib/v2/edges/service";
import {
  getItemCollectionMemberships,
  refreshOwnerCollectionCounts,
  type CollectionMembershipSummary,
} from "@/lib/v2/collections/service";

export interface ItemObservationRow {
  id: string;
  owner_id: string;
  item_id: string;
  source_system: string;
  ingestion_channel: string;
  source_role: string;
  external_id: string | null;
  source_url: string | null;
  source_url_hash: string | null;
  is_private_url: number;
  source_state_json: string;
  raw_payload_json: string;
  payload_hash: string | null;
  upstream_updated_at: string | null;
  first_seen_at: string;
  last_synced_at: string;
  deleted_upstream_at: string | null;
}

export interface ItemIdentifierRow {
  id: string;
  namespace: string;
  value: string;
  is_work_unique: number;
  confidence: number;
  observation_id: string | null;
}

export interface CommerceOfferRow {
  id: string;
  item_id: string;
  merchant_slug: string;
  merchant_name: string;
  offer_url: string;
  offer_url_hash: string;
  price_cents: number | null;
  currency: string;
  in_stock: number;
  affiliate_template: string | null;
  is_preferred: number;
  verified_at: string | null;
}

export interface V2ItemDetails {
  item: V2ItemRow;
  domains: Array<{ domainSlug: string; isPrimary: boolean; origin: string; confidence: number }>;
  tags: Array<{ tag: string; origin: string }>;
  observations: ItemObservationRow[];
  identifiers: ItemIdentifierRow[];
  offers: CommerceOfferRow[];
  edges: V2EdgeItem[];
  collections: CollectionMembershipSummary[];
  owner: {
    id: string;
    username: string;
    displayName: string | null;
    affiliateTags: Record<string, string> | null;
  } | null;
}

export type V2ItemViewerResult =
  | { status: "not_found" }
  | { status: "forbidden" }
  | { status: "ok"; isOwner: true; details: V2ItemDetails }
  | {
      status: "ok";
      isOwner: false;
      publicItem: PublicItemProjection;
      publicCollections: CollectionMembershipSummary[];
      owner: {
        id: string;
        username: string;
        displayName: string | null;
        affiliateTags: Record<string, string> | null;
      } | null;
    };

export interface CreateV2ItemInput {
  id?: string;
  ownerId: string;
  kind: ItemKind;
  subtype?: string | null;
  silhouette?: string;
  title: string;
  subtitle?: string | null;
  summary?: string | null;
  brandOrCreator?: string | null;
  model?: string | null;
  year?: number | null;
  primaryDomain?: string | null;
  domains?: string[];
  heroImageUrl?: string | null;
  canonicalUrl?: string | null;
  aliases?: string[];
  stance?: ItemStance;
  consumptionState?: ConsumptionState | null;
  consumedAt?: string | null;
  consumedCount?: number;
  ownerScope?: OwnerScope;
  rating?: number | null;
  visibility?: Visibility;
  isEncrypted?: boolean;
  color?: string | null;
  material?: string | null;
  locationLabel?: string | null;
  pricePaidCents?: number | null;
  pricePaidCurrency?: string | null;
  acquiredAt?: string | null;
  warrantyUntil?: string | null;
  personalNotes?: string | null;
  facets?: Record<string, unknown>;
  privateState?: PrivateState;
  tags?: string[];
  observation?: {
    sourceSystem?: string;
    ingestionChannel?: IngestionChannel;
    sourceRole?: ObservationRole;
    externalId?: string | null;
    sourceUrl?: string | null;
    isPrivateUrl?: boolean;
    sourceState?: Record<string, unknown>;
    rawPayload?: Record<string, unknown>;
  };
  identifiers?: Array<{ namespace: string; value: string; confidence?: number }>;
  offers?: Array<{
    merchantSlug: string;
    merchantName: string;
    offerUrl: string;
    priceCents?: number | null;
    currency?: string;
    inStock?: boolean;
    isPreferred?: boolean;
  }>;
}

export interface UpdateV2ItemInput {
  kind?: ItemKind;
  subtype?: string | null;
  silhouette?: string;
  title?: string;
  subtitle?: string | null;
  summary?: string | null;
  brandOrCreator?: string | null;
  model?: string | null;
  year?: number | null;
  primaryDomain?: string | null;
  domains?: string[];
  heroImageUrl?: string | null;
  canonicalUrl?: string | null;
  aliases?: string[];
  stance?: ItemStance;
  consumptionState?: ConsumptionState | null;
  consumedAt?: string | null;
  consumedCount?: number;
  ownerScope?: OwnerScope;
  rating?: number | null;
  visibility?: Visibility;
  isEncrypted?: boolean;
  color?: string | null;
  material?: string | null;
  locationLabel?: string | null;
  pricePaidCents?: number | null;
  pricePaidCurrency?: string | null;
  acquiredAt?: string | null;
  warrantyUntil?: string | null;
  personalNotes?: string | null;
  facetsPatch?: Record<string, unknown>;
  privateStatePatch?: Partial<PrivateState>;
  tags?: string[];
}

function sha256(input: string): string {
  return crypto.createHash("sha256").update(input).digest("hex");
}

function safeJsonParse<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function enqueueItemEmbedJob(db: Database.Database, itemId: string): void {
  db.prepare(
    `INSERT INTO background_jobs (id, queue_name, dedupe_key, payload_json, status)
     VALUES (?, 'embed', ?, ?, 'QUEUED')
     ON CONFLICT(queue_name, dedupe_key) WHERE dedupe_key IS NOT NULL AND status IN ('QUEUED','PROCESSING')
     DO NOTHING`
  ).run(crypto.randomUUID(), `embed:${itemId}`, JSON.stringify({ itemId }));
}

export function createItem(db: Database.Database, input: CreateV2ItemInput): V2ItemDetails {
  const itemId = input.id ?? crypto.randomUUID();
  const isEncrypted = Boolean(input.isEncrypted);
  const visibility: Visibility = isEncrypted ? "PRIVATE" : (input.visibility ?? "PRIVATE");

  const validatedFacets = validateFacetsForKind(input.kind, input.facets ?? {});
  const validatedPrivate = privateStateSchema.parse(input.privateState ?? {});

  db.transaction(() => {
    db.prepare(
      `INSERT INTO items (
        id, owner_id, kind, subtype, silhouette, title, subtitle, summary,
        brand_or_creator, model, year, primary_domain, hero_image_url, canonical_url,
        aliases_json, stance, consumption_state, consumed_at, consumed_count,
        owner_scope, rating, visibility, is_encrypted, color, material, location_label,
        price_paid_cents, price_paid_currency, acquired_at, warranty_until, personal_notes,
        facets_json, private_state_json, user_overrides_json
      ) VALUES (
        ?, ?, ?, ?, ?, ?, ?, ?,
        ?, ?, ?, ?, ?, ?,
        ?, ?, ?, ?, ?,
        ?, ?, ?, ?, ?, ?, ?,
        ?, ?, ?, ?, ?,
        ?, ?, '{}'
      )`
    ).run(
      itemId,
      input.ownerId,
      input.kind,
      input.subtype ?? null,
      input.silhouette ?? "product_card",
      input.title.trim(),
      input.subtitle ?? null,
      input.summary ?? null,
      input.brandOrCreator ?? null,
      input.model ?? null,
      input.year ?? null,
      input.primaryDomain ?? null,
      input.heroImageUrl ?? null,
      input.canonicalUrl ?? null,
      JSON.stringify(input.aliases ?? []),
      input.stance ?? "saved_ref",
      input.consumptionState ?? null,
      input.consumedAt ?? null,
      input.consumedCount ?? 0,
      input.ownerScope ?? "personal",
      input.rating ?? null,
      visibility,
      isEncrypted ? 1 : 0,
      input.color ?? null,
      input.material ?? null,
      input.locationLabel ?? null,
      input.pricePaidCents ?? null,
      input.pricePaidCurrency ?? null,
      input.acquiredAt ?? null,
      input.warrantyUntil ?? null,
      input.personalNotes ?? null,
      JSON.stringify(validatedFacets),
      JSON.stringify(validatedPrivate)
    );

    const domainList = Array.from(
      new Set([input.primaryDomain, ...(input.domains ?? [])].filter((d): d is string => Boolean(d)))
    );
    const insertDom = db.prepare(
      `INSERT INTO item_domains (item_id, domain_slug, is_primary, origin, confidence)
       VALUES (?, ?, ?, 'manual', 1.0)`
    );
    domainList.forEach((dom, idx) => {
      insertDom.run(itemId, dom, dom === input.primaryDomain || idx === 0 ? 1 : 0);
    });

    const insertTag = db.prepare(
      `INSERT INTO item_tags (item_id, tag, origin) VALUES (?, ?, 'manual') ON CONFLICT DO NOTHING`
    );
    for (const t of input.tags ?? []) {
      const clean = t.trim();
      if (clean) insertTag.run(itemId, clean);
    }

    const obsId = crypto.randomUUID();
    const obs = input.observation ?? {};
    const srcUrl = obs.sourceUrl ?? null;
    db.prepare(
      `INSERT INTO item_observations (
        id, owner_id, item_id, source_system, ingestion_channel, source_role,
        external_id, source_url, source_url_hash, is_private_url,
        source_state_json, raw_payload_json, payload_hash
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      obsId,
      input.ownerId,
      itemId,
      obs.sourceSystem ?? "manual",
      obs.ingestionChannel ?? "manual_form",
      obs.sourceRole ?? "manual_record",
      obs.externalId ?? itemId,
      srcUrl,
      srcUrl ? sha256(srcUrl) : null,
      obs.isPrivateUrl ? 1 : 0,
      JSON.stringify(obs.sourceState ?? {}),
      JSON.stringify(obs.rawPayload ?? {}),
      sha256(JSON.stringify(obs.rawPayload ?? { itemId }))
    );

    const insertIdent = db.prepare(
      `INSERT INTO item_identifiers (
        id, owner_id, item_id, namespace, value, is_work_unique, confidence, observation_id
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT DO NOTHING`
    );
    for (const ident of input.identifiers ?? []) {
      insertIdent.run(
        crypto.randomUUID(),
        input.ownerId,
        itemId,
        ident.namespace,
        ident.value,
        isWorkUniqueNamespace(ident.namespace) ? 1 : 0,
        ident.confidence ?? 1.0,
        obsId
      );
    }

    const insertOffer = db.prepare(
      `INSERT INTO commerce_offers (
        id, item_id, merchant_slug, merchant_name, offer_url, offer_url_hash,
        price_cents, currency, in_stock, is_preferred
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    (input.offers ?? []).forEach((off, idx) => {
      insertOffer.run(
        crypto.randomUUID(),
        itemId,
        off.merchantSlug,
        off.merchantName,
        off.offerUrl,
        sha256(off.offerUrl),
        off.priceCents ?? null,
        off.currency ?? "EUR",
        off.inStock === false ? 0 : 1,
        off.isPreferred || idx === 0 ? 1 : 0
      );
    });

    syncItemToFts(db, itemId);
    if (
      !isEncrypted &&
      !(input.kind === "note" && (input.subtype === "memo" || input.subtype === "child_quote"))
    ) {
      enqueueItemEmbedJob(db, itemId);
    }
    refreshOwnerCollectionCounts(db, input.ownerId);
  })();

  return getItemDetails(db, itemId)!;
}

export function getItemDetails(db: Database.Database, itemId: string): V2ItemDetails | null {
  const item = db.prepare(`SELECT * FROM items WHERE id = ?`).get(itemId) as V2ItemRow | undefined;
  if (!item) return null;

  const domains = (
    db
      .prepare(
        `SELECT domain_slug, is_primary, origin, confidence FROM item_domains WHERE item_id = ? ORDER BY is_primary DESC`
      )
      .all(itemId) as Array<{ domain_slug: string; is_primary: number; origin: string; confidence: number }>
  ).map((d) => ({
    domainSlug: d.domain_slug,
    isPrimary: d.is_primary === 1,
    origin: d.origin,
    confidence: d.confidence,
  }));

  const tags = db
    .prepare(`SELECT tag, origin FROM item_tags WHERE item_id = ?`)
    .all(itemId) as Array<{ tag: string; origin: string }>;

  const observations = db
    .prepare(`SELECT * FROM item_observations WHERE item_id = ? ORDER BY first_seen_at ASC`)
    .all(itemId) as ItemObservationRow[];

  const identifiers = db
    .prepare(`SELECT id, namespace, value, is_work_unique, confidence, observation_id FROM item_identifiers WHERE item_id = ?`)
    .all(itemId) as ItemIdentifierRow[];

  const offers = db
    .prepare(`SELECT * FROM commerce_offers WHERE item_id = ? ORDER BY is_preferred DESC, created_at ASC`)
    .all(itemId) as CommerceOfferRow[];

  const edges = getConnectedItems(db, itemId);
  const collections = getItemCollectionMemberships(db, item.owner_id, itemId).filter((c) => c.isMember);

  const ownerRow = db
    .prepare(`SELECT id, username, display_name, affiliate_tags FROM users WHERE id = ? LIMIT 1`)
    .get(item.owner_id) as
    | { id: string; username: string; display_name: string | null; affiliate_tags: string | null }
    | undefined;

  return {
    item,
    domains,
    tags,
    observations,
    identifiers,
    offers,
    edges,
    collections,
    owner: ownerRow
      ? {
          id: ownerRow.id,
          username: ownerRow.username,
          displayName: ownerRow.display_name,
          affiliateTags: safeJsonParse<Record<string, string> | null>(ownerRow.affiliate_tags, null),
        }
      : null,
  };
}

export function getItemDetailsForViewer(
  db: Database.Database,
  itemId: string,
  viewerUserId?: string | null
): V2ItemViewerResult {
  const details = getItemDetails(db, itemId);
  if (!details) return { status: "not_found" };

  if (viewerUserId && viewerUserId === details.item.owner_id) {
    return { status: "ok", isOwner: true, details };
  }

  if (isHardSealed(details.item) || !canViewPublicly(db, details.item, null)) {
    return { status: "forbidden" };
  }

  const publicItem = projectItemForPublic(db, details.item, null);
  if (!publicItem) return { status: "forbidden" };

  const publicCollections = details.collections.filter((c) => c.visibility !== "PRIVATE");

  return {
    status: "ok",
    isOwner: false,
    publicItem,
    publicCollections,
    owner: details.owner,
  };
}

const OVERRIDE_TRACKED_FIELDS = [
  "title",
  "subtitle",
  "summary",
  "brandOrCreator",
  "model",
  "year",
  "stance",
  "consumptionState",
  "personalNotes",
  "rating",
  "locationLabel",
  "warrantyUntil",
] as const;

export function updateItem(
  db: Database.Database,
  itemId: string,
  ownerId: string,
  patch: UpdateV2ItemInput,
  options?: { source?: "manual" | "sync"; sourceSystem?: string }
): V2ItemDetails {
  const existing = db.prepare(`SELECT * FROM items WHERE id = ?`).get(itemId) as V2ItemRow | undefined;
  if (!existing) throw new Error(`NOT_FOUND: Item ${itemId} not found`);
  if (existing.owner_id !== ownerId) throw new Error(`FORBIDDEN: Item ${itemId} not owned by user`);

  const nextKind = patch.kind ?? existing.kind;
  const currentFacets = safeJsonParse<Record<string, unknown>>(existing.facets_json, {});
  const baseFacets = patch.kind && patch.kind !== existing.kind ? {} : currentFacets;
  const nextFacets =
    patch.facetsPatch !== undefined
      ? validateFacetsForKind(nextKind, { ...baseFacets, ...patch.facetsPatch })
      : validateFacetsForKind(nextKind, baseFacets);

  const currentPrivate = safeJsonParse<Record<string, unknown>>(existing.private_state_json, {});
  const nextPrivate =
    patch.privateStatePatch !== undefined
      ? privateStateSchema.parse({ ...currentPrivate, ...patch.privateStatePatch })
      : privateStateSchema.parse(currentPrivate);

  const nextIsEncrypted = patch.isEncrypted !== undefined ? patch.isEncrypted : existing.is_encrypted === 1;
  const nextVisibility: Visibility = nextIsEncrypted
    ? "PRIVATE"
    : ((patch.visibility ?? existing.visibility) as Visibility);

  const overrides: UserOverrides = userOverridesSchema.parse(
    safeJsonParse<Record<string, unknown>>(existing.user_overrides_json, {})
  );
  if ((options?.source ?? "manual") === "manual") {
    const now = new Date().toISOString();
    const existingLookup: Record<string, unknown> = {
      title: existing.title,
      subtitle: existing.subtitle,
      summary: existing.summary,
      brandOrCreator: existing.brand_or_creator,
      model: existing.model,
      year: existing.year,
      stance: existing.stance,
      consumptionState: existing.consumption_state,
      personalNotes: existing.personal_notes,
      rating: existing.rating,
      locationLabel: existing.location_label,
      warrantyUntil: existing.warranty_until,
    };
    const patchLookup = patch as Record<string, unknown>;
    for (const field of OVERRIDE_TRACKED_FIELDS) {
      if (patchLookup[field] !== undefined && patchLookup[field] !== existingLookup[field]) {
        const priorSyncVal =
          overrides[field]?.lastSyncedValue !== undefined
            ? overrides[field].lastSyncedValue
            : existingLookup[field];
        overrides[field] = {
          editedAt: now,
          lastSyncedValue: priorSyncVal,
          ...(options?.sourceSystem ? { sourceSystem: options.sourceSystem } : {}),
        };
      }
    }
  }

  db.transaction(() => {
    db.prepare(
      `UPDATE items SET
        kind = ?,
        subtype = ?,
        silhouette = ?,
        title = ?,
        subtitle = ?,
        summary = ?,
        brand_or_creator = ?,
        model = ?,
        year = ?,
        primary_domain = ?,
        hero_image_url = ?,
        canonical_url = ?,
        aliases_json = ?,
        stance = ?,
        consumption_state = ?,
        consumed_at = ?,
        consumed_count = ?,
        owner_scope = ?,
        rating = ?,
        visibility = ?,
        is_encrypted = ?,
        color = ?,
        material = ?,
        location_label = ?,
        price_paid_cents = ?,
        price_paid_currency = ?,
        acquired_at = ?,
        warranty_until = ?,
        personal_notes = ?,
        facets_json = ?,
        private_state_json = ?,
        user_overrides_json = ?,
        updated_at = datetime('now')
      WHERE id = ? AND owner_id = ?`
    ).run(
      nextKind,
      patch.subtype !== undefined ? patch.subtype : existing.subtype,
      patch.silhouette !== undefined ? patch.silhouette : existing.silhouette,
      patch.title !== undefined ? patch.title.trim() : existing.title,
      patch.subtitle !== undefined ? patch.subtitle : existing.subtitle,
      patch.summary !== undefined ? patch.summary : existing.summary,
      patch.brandOrCreator !== undefined ? patch.brandOrCreator : existing.brand_or_creator,
      patch.model !== undefined ? patch.model : existing.model,
      patch.year !== undefined ? patch.year : existing.year,
      patch.primaryDomain !== undefined ? patch.primaryDomain : existing.primary_domain,
      patch.heroImageUrl !== undefined ? patch.heroImageUrl : existing.hero_image_url,
      patch.canonicalUrl !== undefined ? patch.canonicalUrl : existing.canonical_url,
      patch.aliases !== undefined ? JSON.stringify(patch.aliases) : existing.aliases_json,
      patch.stance !== undefined ? patch.stance : existing.stance,
      patch.consumptionState !== undefined ? patch.consumptionState : existing.consumption_state,
      patch.consumedAt !== undefined ? patch.consumedAt : existing.consumed_at,
      patch.consumedCount !== undefined ? patch.consumedCount : existing.consumed_count,
      patch.ownerScope !== undefined ? patch.ownerScope : existing.owner_scope,
      patch.rating !== undefined ? patch.rating : existing.rating,
      nextVisibility,
      nextIsEncrypted ? 1 : 0,
      patch.color !== undefined ? patch.color : existing.color,
      patch.material !== undefined ? patch.material : existing.material,
      patch.locationLabel !== undefined ? patch.locationLabel : existing.location_label,
      patch.pricePaidCents !== undefined ? patch.pricePaidCents : existing.price_paid_cents,
      patch.pricePaidCurrency !== undefined ? patch.pricePaidCurrency : existing.price_paid_currency,
      patch.acquiredAt !== undefined ? patch.acquiredAt : existing.acquired_at,
      patch.warrantyUntil !== undefined ? patch.warrantyUntil : existing.warranty_until,
      patch.personalNotes !== undefined ? patch.personalNotes : existing.personal_notes,
      JSON.stringify(nextFacets),
      JSON.stringify(nextPrivate),
      JSON.stringify(overrides),
      itemId,
      ownerId
    );

    if (patch.domains !== undefined || patch.primaryDomain !== undefined) {
      const nextPrimary = patch.primaryDomain !== undefined ? patch.primaryDomain : existing.primary_domain;
      if (patch.domains !== undefined) {
        db.prepare(`DELETE FROM item_domains WHERE item_id = ?`).run(itemId);
        const list = Array.from(new Set([nextPrimary, ...patch.domains].filter((d): d is string => Boolean(d))));
        const ins = db.prepare(
          `INSERT INTO item_domains (item_id, domain_slug, is_primary, origin, confidence) VALUES (?, ?, ?, 'manual', 1.0)`
        );
        list.forEach((d, idx) => ins.run(itemId, d, d === nextPrimary || idx === 0 ? 1 : 0));
      } else if (nextPrimary) {
        db.prepare(`UPDATE item_domains SET is_primary = 0 WHERE item_id = ?`).run(itemId);
        db.prepare(
          `INSERT INTO item_domains (item_id, domain_slug, is_primary, origin, confidence)
           VALUES (?, ?, 1, 'manual', 1.0)
           ON CONFLICT(item_id, domain_slug) DO UPDATE SET is_primary = 1`
        ).run(itemId, nextPrimary);
      }
    }

    if (patch.tags !== undefined) {
      db.prepare(`DELETE FROM item_tags WHERE item_id = ?`).run(itemId);
      const insTag = db.prepare(
        `INSERT INTO item_tags (item_id, tag, origin) VALUES (?, ?, 'manual') ON CONFLICT DO NOTHING`
      );
      for (const t of patch.tags) {
        const clean = t.trim();
        if (clean) insTag.run(itemId, clean);
      }
    }

    syncItemToFts(db, itemId);
    if (!nextIsEncrypted && existing.archived_at === null) {
      enqueueItemEmbedJob(db, itemId);
    }

    if (
      patch.kind !== undefined ||
      patch.subtype !== undefined ||
      patch.stance !== undefined ||
      patch.consumptionState !== undefined ||
      patch.primaryDomain !== undefined ||
      patch.domains !== undefined ||
      patch.tags !== undefined
    ) {
      refreshOwnerCollectionCounts(db, ownerId);
    }
  })();

  return getItemDetails(db, itemId)!;
}

export function archiveItem(db: Database.Database, itemId: string, ownerId: string): boolean {
  return db.transaction(() => {
    const res = db
      .prepare(
        `UPDATE items SET archived_at = datetime('now'), stance = 'archived', updated_at = datetime('now')
         WHERE id = ? AND owner_id = ? AND archived_at IS NULL`
      )
      .run(itemId, ownerId);
    if (res.changes === 0) return false;
    suspendSyncedEdgesForItem(db, itemId);
    syncItemToFts(db, itemId);
    refreshOwnerCollectionCounts(db, ownerId);
    return true;
  })();
}

export function deleteItem(db: Database.Database, itemId: string, ownerId: string): boolean {
  return db.transaction(() => {
    db.prepare(`DELETE FROM item_search_fts WHERE item_id = ?`).run(itemId);
    const res = db
      .prepare(`DELETE FROM items WHERE id = ? AND owner_id = ?`)
      .run(itemId, ownerId);
    if (res.changes === 0) return false;
    refreshOwnerCollectionCounts(db, ownerId);
    return true;
  })();
}
