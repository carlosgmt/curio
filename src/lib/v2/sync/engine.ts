import type Database from "better-sqlite3";
import crypto from "crypto";
import { syncItemToFts } from "@/db/v2/ddl";
import {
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
import type { V2ItemRow } from "@/db/v2/visibility";
import {
  addItemToCollection,
  createCollection,
  refreshOwnerCollectionCounts,
} from "@/lib/v2/collections/service";
import {
  checkpointWalAfterSync,
  ensureV2DefaultCollections,
} from "@/lib/v2/collections/defaults";
import { createEdge } from "@/lib/v2/edges/service";
import { archiveItem, createItem, enqueueItemEmbedJob } from "@/lib/v2/items/service";
import {
  applyThreeWayFieldMerge,
  normalizePublicUrl,
  queueMergeCandidate,
  resolveExistingItem,
  upsertCommerceOffer,
  upsertIdentifiers,
  upsertObservation,
} from "@/lib/v2/ingest/resolver";
import { computeCanonicalWineKey } from "./purchaseHub";

export interface V2SyncCollectionTarget {
  slug: string;
  title: string;
  parentSlug?: string;
  parentTitle?: string;
  visibility?: Visibility;
  sectionHeader?: string | null;
}

export interface V2SyncRecord {
  sourceSystem: string;
  externalId: string;
  ingestionChannel?: IngestionChannel;
  sourceRole: ObservationRole;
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
  stance: ItemStance;
  consumptionState?: ConsumptionState | null;
  consumedAt?: string | null;
  consumedCount?: number;
  ownerScope?: OwnerScope;
  rating?: number | null;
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
  identifiers?: Array<{ namespace: string; value: string; confidence?: number }>;
  offers?: Array<{
    merchantName: string;
    offerUrl: string;
    priceCents?: number | null;
    currency?: string;
    inStock?: boolean;
    isPreferred?: boolean;
  }>;
  sourceUrl?: string | null;
  isPrivateUrl?: boolean;
  sourceState?: Record<string, unknown>;
  rawPayload?: Record<string, unknown>;
  upstreamUpdatedAt?: string | null;
  attachOnly?: boolean;
  collectionTargets?: V2SyncCollectionTarget[];
}

export interface V2SyncEdgeInput {
  fromSourceSystem: string;
  fromExternalId: string;
  toSourceSystem: string;
  toExternalId: string;
  relationType: string;
  note?: string | null;
  metadata?: Record<string, unknown>;
}

export interface V2SyncRunResult {
  sourceSystem: string;
  processed: number;
  created: number;
  updated: number;
  attached: number;
  queuedMerges: number;
  tombstoned: number;
  archived: number;
  edgesSynced: number;
}

export function updateSyncConnector(
  db: Database.Database,
  ownerId: string,
  sourceSystem: string,
  patch: {
    status: "ok" | "expired" | "challenge" | "error" | "unconfigured";
    accountHandle?: string | null;
    supportsFullSnapshotPrune?: boolean;
    cursor?: Record<string, unknown>;
    lastError?: string | null;
  }
): void {
  db.prepare(
    `INSERT INTO sync_connectors (
      id, owner_id, source_system, status, account_handle,
      supports_full_snapshot_prune, cursor_json, last_synced_at, last_error, updated_at
    ) VALUES (
      ?, ?, ?, ?, ?, ?, ?,
      CASE WHEN ? = 'ok' THEN datetime('now') ELSE NULL END,
      ?, datetime('now')
    )
    ON CONFLICT(owner_id, source_system) DO UPDATE SET
      status = excluded.status,
      account_handle = COALESCE(excluded.account_handle, sync_connectors.account_handle),
      supports_full_snapshot_prune = COALESCE(?, sync_connectors.supports_full_snapshot_prune),
      cursor_json = COALESCE(?, sync_connectors.cursor_json),
      last_synced_at = CASE WHEN excluded.status = 'ok' THEN datetime('now') ELSE sync_connectors.last_synced_at END,
      last_error = excluded.last_error,
      updated_at = datetime('now')`
  ).run(
    crypto.randomUUID(),
    ownerId,
    sourceSystem,
    patch.status,
    patch.accountHandle ?? null,
    patch.supportsFullSnapshotPrune ? 1 : 0,
    JSON.stringify(patch.cursor ?? {}),
    patch.status,
    patch.lastError ?? null,
    patch.supportsFullSnapshotPrune !== undefined ? (patch.supportsFullSnapshotPrune ? 1 : 0) : null,
    patch.cursor ? JSON.stringify(patch.cursor) : null
  );
}

function safeJsonParse<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function findFuzzyGarmentMatch(
  db: Database.Database,
  ownerId: string,
  title: string,
  brandOrCreator?: string | null
): string | null {
  const brand = (brandOrCreator ?? "").trim().toLowerCase();
  if (!brand) return null;
  const rows = db
    .prepare(
      `SELECT id, title FROM items
       WHERE owner_id = ? AND kind = 'garment' AND archived_at IS NULL
         AND lower(coalesce(brand_or_creator, '')) = ?`
    )
    .all(ownerId, brand) as Array<{ id: string; title: string }>;
  const words = new Set(title.toLowerCase().split(/\W+/).filter((w) => w.length >= 3));
  for (const r of rows) {
    const rWords = r.title.toLowerCase().split(/\W+/).filter((w) => w.length >= 3);
    const overlap = rWords.filter((w) => words.has(w)).length;
    if (overlap >= 2) return r.id;
  }
  return null;
}

function findCanonicalWineMatch(
  db: Database.Database,
  ownerId: string,
  title: string,
  brandOrCreator: string | null | undefined,
  year: number | null | undefined
): V2ItemRow | null {
  const norm = (s: string | null | undefined) =>
    (s ?? "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, " ")
      .trim();

  const targetKey = computeCanonicalWineKey(brandOrCreator, title, year);
  const rows = (
    typeof year === "number"
      ? db
          .prepare(
            `SELECT * FROM items
             WHERE owner_id = ? AND kind = 'wine' AND archived_at IS NULL
               AND (year = ? OR year IS NULL)`
          )
          .all(ownerId, year)
      : db
          .prepare(
            `SELECT * FROM items
             WHERE owner_id = ? AND kind = 'wine' AND archived_at IS NULL
               AND year IS NULL`
          )
          .all(ownerId)
  ) as V2ItemRow[];

  const targetWinery = norm(brandOrCreator);
  const targetTokens = new Set(
    norm(`${brandOrCreator ?? ""} ${title}`)
      .split(/\s+/)
      .filter((w) => w.length >= 4)
  );
  const targetComposite = norm(`${brandOrCreator ?? ""} ${title}`);

  for (const row of rows) {
    if (typeof year === "number" && typeof row.year === "number" && row.year !== year) {
      continue;
    }
    const rowKey = computeCanonicalWineKey(row.brand_or_creator, row.title, row.year);
    if (rowKey === targetKey) {
      return row;
    }
    if ((year ?? null) !== (row.year ?? null)) continue;

    const rowWinery = norm(row.brand_or_creator);
    const rowComposite = norm(`${row.brand_or_creator ?? ""} ${row.title}`);
    const wineryMatches =
      Boolean(targetWinery && rowWinery) &&
      (targetWinery === rowWinery ||
        rowComposite.includes(targetWinery) ||
        targetComposite.includes(rowWinery));
    if (!wineryMatches) continue;

    const rowTokens = norm(`${row.brand_or_creator ?? ""} ${row.title}`)
      .split(/\s+/)
      .filter((w) => w.length >= 4);
    const overlap = rowTokens.filter((w) => targetTokens.has(w)).length;
    if (overlap >= 2) {
      return row;
    }
  }
  return null;
}

function ensureCollectionTarget(
  db: Database.Database,
  ownerId: string,
  itemId: string,
  target: V2SyncCollectionTarget
): void {
  let parentId: string | null = null;
  if (target.parentSlug) {
    const existingParent = db
      .prepare(`SELECT id FROM collections WHERE owner_id = ? AND slug = ? LIMIT 1`)
      .get(ownerId, target.parentSlug) as { id: string } | undefined;
    if (existingParent) {
      parentId = existingParent.id;
    } else {
      const createdParent = createCollection(db, ownerId, {
        title: target.parentTitle ?? target.parentSlug,
        slug: target.parentSlug,
        visibility: "PRIVATE",
      });
      parentId = createdParent.id;
    }
  }

  let col = db
    .prepare(`SELECT id FROM collections WHERE owner_id = ? AND slug = ? LIMIT 1`)
    .get(ownerId, target.slug) as { id: string } | undefined;
  if (!col) {
    const created = createCollection(db, ownerId, {
      title: target.title,
      slug: target.slug,
      parentId,
      visibility: target.visibility ?? "PRIVATE",
    });
    col = { id: created.id };
  }

  addItemToCollection(db, col.id, itemId, {
    sectionHeader: target.sectionHeader ?? undefined,
  });
}

export function runV2SyncBatch(
  db: Database.Database,
  ownerId: string,
  opts: {
    sourceSystem: string;
    supportsFullSnapshotPrune: boolean;
    records: V2SyncRecord[];
    edges?: V2SyncEdgeInput[];
    accountHandle?: string | null;
    isAuthoritativeEditor?: boolean;
  }
): V2SyncRunResult {
  const result: V2SyncRunResult = {
    sourceSystem: opts.sourceSystem,
    processed: opts.records.length,
    created: 0,
    updated: 0,
    attached: 0,
    queuedMerges: 0,
    tombstoned: 0,
    archived: 0,
    edgesSynced: 0,
  };

  const seenExternalIds = new Set<string>();
  const itemByExtId = new Map<string, string>();

  db.transaction(() => {
    for (const rec of opts.records) {
      seenExternalIds.add(rec.externalId);
      const cleanCanonical = normalizePublicUrl(rec.canonicalUrl);

      let existing = resolveExistingItem(db, ownerId, {
        sourceSystem: rec.sourceSystem,
        externalId: rec.externalId,
        kind: rec.kind,
        subtype: rec.subtype,
        year: rec.year,
        title: rec.title,
        brandOrCreator: rec.brandOrCreator,
        canonicalUrl: cleanCanonical,
        sourceUrl: rec.sourceUrl,
        isPrivateUrl: rec.isPrivateUrl,
        identifiers: rec.identifiers,
      });

      if (!existing && rec.kind === "wine") {
        existing = findCanonicalWineMatch(
          db,
          ownerId,
          rec.title,
          rec.brandOrCreator,
          rec.year
        );
      }

      // Attach-only mode (e.g., Purchase Hub historical apparel -> Closet garments ONLY)
      if (rec.attachOnly) {
        if (existing) {
          const obsId = upsertObservation(db, {
            ownerId,
            itemId: existing.id,
            sourceSystem: rec.sourceSystem,
            ingestionChannel: rec.ingestionChannel ?? "sync",
            sourceRole: rec.sourceRole,
            externalId: rec.externalId,
            sourceUrl: rec.sourceUrl,
            isPrivateUrl: rec.isPrivateUrl,
            sourceState: rec.sourceState,
            rawPayload: rec.rawPayload,
            upstreamUpdatedAt: rec.upstreamUpdatedAt,
          });
          if (rec.identifiers?.length) {
            upsertIdentifiers(db, {
              ownerId,
              itemId: existing.id,
              observationId: obsId,
              identifiers: rec.identifiers,
            });
          }
          // Fill missing purchase telemetry without overwriting Closet garment facets
          db.prepare(
            `UPDATE items SET
              price_paid_cents = COALESCE(price_paid_cents, ?),
              price_paid_currency = COALESCE(price_paid_currency, ?),
              acquired_at = COALESCE(acquired_at, ?),
              warranty_until = COALESCE(warranty_until, ?),
              updated_at = datetime('now')
             WHERE id = ?`
          ).run(
            rec.pricePaidCents ?? null,
            rec.pricePaidCurrency ?? null,
            rec.acquiredAt ?? null,
            rec.warrantyUntil ?? null,
            existing.id
          );
          itemByExtId.set(rec.externalId, existing.id);
          result.attached++;
        } else {
          const fuzzyId = findFuzzyGarmentMatch(db, ownerId, rec.title, rec.brandOrCreator);
          if (fuzzyId) {
            queueMergeCandidate(db, {
              ownerId,
              itemAId: fuzzyId,
              incomingSourceSystem: rec.sourceSystem,
              incomingExternalId: rec.externalId,
              incomingPayload: rec.rawPayload ?? { title: rec.title },
              matchReason: "title_fuzzy",
              confidence: 0.78,
            });
            result.queuedMerges++;
          }
        }
        continue;
      }

      if (!existing) {
        const created = createItem(db, {
          ownerId,
          kind: rec.kind,
          subtype: rec.subtype,
          silhouette: rec.silhouette,
          title: rec.title,
          subtitle: rec.subtitle,
          summary: rec.summary,
          brandOrCreator: rec.brandOrCreator,
          model: rec.model,
          year: rec.year,
          primaryDomain: rec.primaryDomain,
          domains: rec.domains,
          heroImageUrl: rec.heroImageUrl,
          canonicalUrl: cleanCanonical,
          aliases: rec.aliases,
          stance: rec.stance,
          consumptionState: rec.consumptionState,
          consumedAt: rec.consumedAt,
          consumedCount: rec.consumedCount,
          ownerScope: rec.ownerScope,
          rating: rec.rating,
          color: rec.color,
          material: rec.material,
          locationLabel: rec.locationLabel,
          pricePaidCents: rec.pricePaidCents,
          pricePaidCurrency: rec.pricePaidCurrency,
          acquiredAt: rec.acquiredAt,
          warrantyUntil: rec.warrantyUntil,
          personalNotes: rec.personalNotes,
          facets: rec.facets,
          privateState: rec.privateState,
          tags: rec.tags,
          observation: {
            sourceSystem: rec.sourceSystem,
            ingestionChannel: rec.ingestionChannel ?? "sync",
            sourceRole: rec.sourceRole,
            externalId: rec.externalId,
            sourceUrl: rec.sourceUrl,
            isPrivateUrl: rec.isPrivateUrl,
            sourceState: rec.sourceState,
            rawPayload: rec.rawPayload,
          },
          identifiers: rec.identifiers,
          offers: rec.offers?.map((o) => ({
            merchantSlug: o.merchantName.toLowerCase().replace(/[^a-z0-9]+/g, "_"),
            merchantName: o.merchantName,
            offerUrl: o.offerUrl,
            priceCents: o.priceCents,
            currency: o.currency,
            inStock: o.inStock,
            isPreferred: o.isPreferred,
          })),
        });
        for (const colTarget of rec.collectionTargets ?? []) {
          ensureCollectionTarget(db, ownerId, created.item.id, colTarget);
        }
        itemByExtId.set(rec.externalId, created.item.id);
        result.created++;
        continue;
      }

      // Existing item: 3-way merge & provenance attachment
      const existingRow = db.prepare(`SELECT * FROM items WHERE id = ?`).get(existing.id) as V2ItemRow;
      const overrides: UserOverrides = userOverridesSchema.parse(
        safeJsonParse<Record<string, unknown>>(existingRow.user_overrides_json, {})
      );
      const authEditor = Boolean(opts.isAuthoritativeEditor);
      const nextOverrides: UserOverrides = { ...overrides };

      const mergeField = <T>(field: string, currentVal: T, incomingVal: T): T => {
        const res = applyThreeWayFieldMerge({
          currentValue: currentVal,
          incomingValue: incomingVal,
          override: overrides[field],
          upstreamUpdatedAt: rec.upstreamUpdatedAt,
          isAuthoritativeEditor: authEditor,
        });
        if (!res.keepOverride) delete nextOverrides[field];
        return res.value;
      };

      const isReferenceOnly = rec.sourceRole === "reference_clip";
      const nextTitle = isReferenceOnly
        ? existingRow.title
        : mergeField("title", existingRow.title, rec.title.trim());
      const nextSummary = isReferenceOnly
        ? existingRow.summary
        : mergeField("summary", existingRow.summary, rec.summary ?? existingRow.summary);
      const nextBrand = isReferenceOnly
        ? existingRow.brand_or_creator
        : mergeField("brandOrCreator", existingRow.brand_or_creator, rec.brandOrCreator ?? existingRow.brand_or_creator);
      const nextNotes = isReferenceOnly
        ? existingRow.personal_notes
        : mergeField(
            "personalNotes",
            existingRow.personal_notes,
            rec.personalNotes ?? existingRow.personal_notes
          );

      // Authoritative ownership wins over saved_ref/wishlist
      let nextStance = existingRow.stance;
      if (rec.stance === "owned" || rec.stance === "retired" || rec.stance === "sold") {
        nextStance = rec.stance;
      } else if (existingRow.stance !== "owned" && rec.stance === "wishlist" && existingRow.stance === "saved_ref") {
        nextStance = "wishlist";
      }

      const nextConsumption = rec.consumptionState ?? existingRow.consumption_state;
      const nextConsumedAt = rec.consumedAt ?? existingRow.consumed_at;
      const nextConsumedCount = Math.max(existingRow.consumed_count, rec.consumedCount ?? 0);
      const nextRating = rec.rating !== undefined && rec.rating !== null ? rec.rating : existingRow.rating;

      const promoteProductKind =
        !isReferenceOnly &&
        existingRow.kind === "product" &&
        rec.kind !== "product" &&
        !overrides.kind;
      const effectiveKind: ItemKind = promoteProductKind ? rec.kind : existingRow.kind;

      const curFacets = safeJsonParse<Record<string, unknown>>(existingRow.facets_json, {});
      const mergedFacets = isReferenceOnly
        ? curFacets
        : promoteProductKind
          ? validateFacetsForKind(effectiveKind, rec.facets ?? {})
          : rec.kind !== existingRow.kind
            ? curFacets
            : existingRow.kind === "wine"
              ? validateFacetsForKind(existingRow.kind, { ...(rec.facets ?? {}), ...curFacets })
              : validateFacetsForKind(existingRow.kind, { ...curFacets, ...(rec.facets ?? {}) });

      const curPrivate = safeJsonParse<Record<string, unknown>>(existingRow.private_state_json, {});
      const incomingPrivate: Record<string, unknown> = { ...(rec.privateState ?? {}) };
      let overrideWineConsumption = nextConsumption;
      if (
        effectiveKind === "wine" &&
        typeof incomingPrivate.purchaseHubSyncedQty === "number"
      ) {
        const extractDate = (v: unknown): string | null =>
          typeof v === "string" && /^\d{4}-\d{2}-\d{2}/.test(v.trim())
            ? v.trim().slice(0, 10)
            : null;
        const incomingLastBought =
          extractDate(rec.sourceState?.lastBought) ?? extractDate(rec.acquiredAt);
        const baselineDate =
          extractDate(curPrivate.inventoryVerifiedAt) ?? extractDate(existingRow.created_at);

        const prevQty = typeof curPrivate.bottleQty === "number" ? curPrivate.bottleQty : 0;
        const incomingSynced = incomingPrivate.purchaseHubSyncedQty;
        let nextQty = prevQty;

        if (typeof curPrivate.purchaseHubSyncedQty === "number") {
          const delta = Math.max(0, incomingSynced - curPrivate.purchaseHubSyncedQty);
          nextQty = prevQty + delta;
          incomingPrivate.bottleQty = nextQty;
          incomingPrivate.purchaseHubSyncedQty = Math.max(
            curPrivate.purchaseHubSyncedQty,
            incomingSynced
          );
          if (incomingLastBought) {
            incomingPrivate.lastOrderReconciledAt = incomingLastBought;
          }
        } else if (incomingLastBought && baselineDate && incomingLastBought <= baselineDate) {
          nextQty = prevQty;
          incomingPrivate.bottleQty = nextQty;
          incomingPrivate.purchaseHubSyncedQty = incomingSynced;
          incomingPrivate.inventoryVerifiedAt = baselineDate;
          incomingPrivate.lastOrderReconciledAt = incomingLastBought;
        } else if (incomingLastBought && baselineDate && incomingLastBought > baselineDate) {
          nextQty = prevQty + incomingSynced;
          incomingPrivate.bottleQty = nextQty;
          incomingPrivate.purchaseHubSyncedQty = incomingSynced;
          incomingPrivate.inventoryVerifiedAt = baselineDate;
          incomingPrivate.lastOrderReconciledAt = incomingLastBought;
        } else {
          const prevSynced =
            typeof curPrivate.bottleQty === "number" ? curPrivate.bottleQty : 0;
          const delta = Math.max(0, incomingSynced - prevSynced);
          nextQty = prevQty + delta;
          incomingPrivate.bottleQty = nextQty;
          incomingPrivate.purchaseHubSyncedQty = Math.max(prevSynced, incomingSynced);
        }

        overrideWineConsumption = nextQty > 0 ? "queued" : "consumed";
        if (typeof curPrivate.bottleFormatMl === "number") {
          incomingPrivate.bottleFormatMl = curPrivate.bottleFormatMl;
        }
        if (typeof curPrivate.cellarLocation === "string" && curPrivate.cellarLocation) {
          incomingPrivate.cellarLocation = curPrivate.cellarLocation;
        }
      }
      const mergedPrivate = privateStateSchema.parse({ ...curPrivate, ...incomingPrivate });

      db.prepare(
        `UPDATE items SET
          kind = ?,
          subtype = ?,
          silhouette = ?,
          primary_domain = ?,
          title = ?,
          summary = ?,
          brand_or_creator = ?,
          model = COALESCE(?, model),
          year = COALESCE(?, year),
          hero_image_url = CASE
            WHEN ? IS NOT NULL AND trim(?) != '' AND (
              hero_image_url IS NULL
              OR trim(hero_image_url) = ''
              OR (hero_image_url NOT LIKE '/%' AND hero_image_url NOT LIKE 'http%')
              OR (? LIKE '/curio/api/v1/media/purchase-hub/%' AND hero_image_url LIKE 'http%')
              OR (? LIKE '/curio/api/v1/media/closet/%' AND hero_image_url LIKE '/curio/api/v1/media/closet/%')
            ) THEN ?
            ELSE hero_image_url
          END,
          canonical_url = COALESCE(canonical_url, ?),
          stance = ?,
          consumption_state = ?,
          consumed_at = ?,
          consumed_count = ?,
          rating = ?,
          price_paid_cents = COALESCE(?, price_paid_cents),
          price_paid_currency = COALESCE(?, price_paid_currency),
          acquired_at = COALESCE(?, acquired_at),
          warranty_until = COALESCE(?, warranty_until),
          location_label = COALESCE(?, location_label),
          personal_notes = ?,
          facets_json = ?,
          private_state_json = ?,
          user_overrides_json = ?,
          archived_at = NULL,
          updated_at = datetime('now')
         WHERE id = ?`
      ).run(
        effectiveKind,
        promoteProductKind ? (rec.subtype ?? existingRow.subtype) : existingRow.subtype,
        promoteProductKind ? (rec.silhouette ?? existingRow.silhouette) : existingRow.silhouette,
        promoteProductKind ? (rec.primaryDomain ?? existingRow.primary_domain) : existingRow.primary_domain,
        nextTitle,
        nextSummary,
        nextBrand,
        rec.model ?? null,
        rec.year ?? null,
        rec.heroImageUrl ?? null,
        rec.heroImageUrl ?? null,
        rec.heroImageUrl ?? null,
        rec.heroImageUrl ?? null,
        rec.heroImageUrl ?? null,
        cleanCanonical,
        nextStance,
        overrideWineConsumption,
        nextConsumedAt,
        nextConsumedCount,
        nextRating,
        rec.pricePaidCents ?? null,
        rec.pricePaidCurrency ?? null,
        rec.acquiredAt ?? null,
        rec.warrantyUntil ?? null,
        rec.locationLabel ?? null,
        nextNotes,
        JSON.stringify(mergedFacets),
        JSON.stringify(mergedPrivate),
        JSON.stringify(nextOverrides),
        existingRow.id
      );

      const obsId = upsertObservation(db, {
        ownerId,
        itemId: existingRow.id,
        sourceSystem: rec.sourceSystem,
        ingestionChannel: rec.ingestionChannel ?? "sync",
        sourceRole: rec.sourceRole,
        externalId: rec.externalId,
        sourceUrl: rec.sourceUrl,
        isPrivateUrl: rec.isPrivateUrl,
        sourceState: rec.sourceState,
        rawPayload: rec.rawPayload,
        upstreamUpdatedAt: rec.upstreamUpdatedAt,
      });

      if (rec.identifiers?.length) {
        upsertIdentifiers(db, {
          ownerId,
          itemId: existingRow.id,
          observationId: obsId,
          identifiers: rec.identifiers,
        });
      }

      for (const off of rec.offers ?? []) {
        upsertCommerceOffer(db, {
          itemId: existingRow.id,
          merchantName: off.merchantName,
          offerUrl: off.offerUrl,
          priceCents: off.priceCents,
          currency: off.currency,
          inStock: off.inStock,
          isPreferred: off.isPreferred,
        });
      }

      for (const t of rec.tags ?? []) {
        const clean = t.trim();
        if (clean) {
          db.prepare(
            `INSERT INTO item_tags (item_id, tag, origin) VALUES (?, ?, 'synced') ON CONFLICT DO NOTHING`
          ).run(existingRow.id, clean);
        }
      }

      for (const colTarget of rec.collectionTargets ?? []) {
        ensureCollectionTarget(db, ownerId, existingRow.id, colTarget);
      }

      syncItemToFts(db, existingRow.id);
      if (existingRow.is_encrypted === 0) {
        enqueueItemEmbedJob(db, existingRow.id);
      }

      itemByExtId.set(rec.externalId, existingRow.id);
      result.updated++;
    }

    // Sync adapter edges (e.g. Closet WORN_IN + CO_WORN_WITH)
    for (const edge of opts.edges ?? []) {
      const fromId = itemByExtId.get(edge.fromExternalId);
      const toId = itemByExtId.get(edge.toExternalId);
      if (!fromId || !toId || fromId === toId) continue;
      createEdge(db, {
        ownerId,
        fromItemId: fromId,
        toItemId: toId,
        relationType: edge.relationType,
        origin: "synced",
        sourceSystem: opts.sourceSystem,
        note: edge.note ?? null,
        metadata: edge.metadata ?? {},
      });
      result.edgesSynced++;
    }

    // Soft-tombstone pruning (ONLY for connectors supporting full snapshot)
    if (opts.supportsFullSnapshotPrune) {
      const activeObs = db
        .prepare(
          `SELECT id, item_id, external_id FROM item_observations
           WHERE owner_id = ? AND source_system = ? AND external_id IS NOT NULL AND deleted_upstream_at IS NULL`
        )
        .all(ownerId, opts.sourceSystem) as Array<{ id: string; item_id: string; external_id: string }>;

      for (const obs of activeObs) {
        if (seenExternalIds.has(obs.external_id)) continue;
        db.prepare(`UPDATE item_observations SET deleted_upstream_at = datetime('now') WHERE id = ?`).run(
          obs.id
        );
        result.tombstoned++;

        const remainingActiveObs = (
          db
            .prepare(
              `SELECT count(*) c FROM item_observations WHERE item_id = ? AND deleted_upstream_at IS NULL`
            )
            .get(obs.item_id) as { c: number }
        ).c;

        if (remainingActiveObs === 0) {
          const item = db
            .prepare(`SELECT user_overrides_json, personal_notes FROM items WHERE id = ? AND archived_at IS NULL`)
            .get(obs.item_id) as { user_overrides_json: string; personal_notes: string | null } | undefined;
          const manualEdges = (
            db
              .prepare(
                `SELECT count(*) c FROM item_edges
                 WHERE origin = 'manual' AND status = 'active' AND (from_item_id = ? OR to_item_id = ?)`
              )
              .get(obs.item_id, obs.item_id) as { c: number }
          ).c;

          const hasOverrides = item && item.user_overrides_json !== "{}";
          const hasNotes = Boolean(item?.personal_notes && item.personal_notes.trim());

          if (item && !hasOverrides && !hasNotes && manualEdges === 0) {
            if (archiveItem(db, obs.item_id, ownerId)) {
              result.archived++;
            }
          }
        }
      }
    }

    updateSyncConnector(db, ownerId, opts.sourceSystem, {
      status: "ok",
      accountHandle: opts.accountHandle,
      supportsFullSnapshotPrune: opts.supportsFullSnapshotPrune,
    });
    ensureV2DefaultCollections(db, ownerId);
    refreshOwnerCollectionCounts(db, ownerId);
  })();

  checkpointWalAfterSync(db);
  return result;
}
