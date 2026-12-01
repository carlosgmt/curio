import type Database from "better-sqlite3";
import crypto from "crypto";
import {
  isWorkUniqueNamespace,
  type IngestionChannel,
  type ItemKind,
  type ObservationRole,
} from "@/db/v2/facets";
import type { V2ItemRow } from "@/db/v2/visibility";

export function sha256(input: string): string {
  return crypto.createHash("sha256").update(input).digest("hex");
}

export function isPrivateUrl(url: string | null | undefined): boolean {
  if (!url) return false;
  const u = url.trim().toLowerCase();
  return (
    u.includes("mail.google.com") ||
    u.includes("mini.orca-banjo.ts.net") ||
    u.startsWith("curio://") ||
    u.startsWith("http://localhost") ||
    u.startsWith("http://127.0.0.1") ||
    u.startsWith("http://host.docker.internal")
  );
}

export function isSyntheticSearchUrl(url: string | null | undefined): boolean {
  if (!url) return false;
  const u = url.trim().toLowerCase();
  return (
    u.includes("duckduckgo.com/?q=") ||
    u.includes("google.com/search") ||
    u.includes("google.com/maps/search") ||
    u.includes("bookshop.org/search") ||
    u.includes("mubi.com/search") ||
    u.includes("discogs.com/search") ||
    u.includes("example.com")
  );
}

const TRACKING_QUERY_PARAMS = new Set([
  "utm_source",
  "utm_medium",
  "utm_campaign",
  "utm_term",
  "utm_content",
  "fbclid",
  "gclid",
  "igsh",
  "mc_cid",
  "mc_eid",
]);

/**
 * Normalizes a public URL by stripping tracking params while preserving
 * product variant params (colorDisplayCode, sizeDisplayCode, variant, sku).
 * Returns null for private URLs (Gmail, Tailnet, curio://) and synthetic search stubs.
 */
export function normalizePublicUrl(rawUrl: string | null | undefined): string | null {
  if (!rawUrl) return null;
  if (isPrivateUrl(rawUrl) || isSyntheticSearchUrl(rawUrl)) return null;
  try {
    const u = new URL(rawUrl.trim());
    if (u.protocol !== "http:" && u.protocol !== "https:") return null;
    for (const key of Array.from(u.searchParams.keys())) {
      if (TRACKING_QUERY_PARAMS.has(key.toLowerCase())) {
        u.searchParams.delete(key);
      }
    }
    return u.toString();
  } catch {
    return null;
  }
}

export function normalizeMerchantSlug(sellerName: string): string {
  const s = sellerName
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_|_$/g, "");
  if (s === "zarahome") return "zara_home";
  return s || "unknown";
}

export interface ThreeWayOverrideEntry {
  editedAt: string;
  lastSyncedValue: unknown;
  sourceSystem?: string;
}

export function applyThreeWayFieldMerge<T>(opts: {
  currentValue: T;
  incomingValue: T;
  override?: ThreeWayOverrideEntry;
  upstreamUpdatedAt?: string | null;
  isAuthoritativeEditor?: boolean;
}): { value: T; keepOverride: boolean } {
  const { currentValue, incomingValue, override, upstreamUpdatedAt, isAuthoritativeEditor } = opts;
  if (!override) {
    return { value: incomingValue, keepOverride: false };
  }
  const sameAsLastSynced = JSON.stringify(incomingValue) === JSON.stringify(override.lastSyncedValue);
  if (sameAsLastSynced) {
    return { value: currentValue, keepOverride: true };
  }
  if (isAuthoritativeEditor && upstreamUpdatedAt && upstreamUpdatedAt > override.editedAt) {
    return { value: incomingValue, keepOverride: false };
  }
  return { value: currentValue, keepOverride: true };
}

export interface IdentityLookupCandidate {
  sourceSystem: string;
  externalId?: string | null;
  kind?: ItemKind;
  subtype?: string | null;
  year?: number | null;
  title?: string;
  brandOrCreator?: string | null;
  canonicalUrl?: string | null;
  sourceUrl?: string | null;
  isPrivateUrl?: boolean;
  identifiers?: Array<{ namespace: string; value: string }>;
}

export function resolveExistingItem(
  db: Database.Database,
  ownerId: string,
  candidate: IdentityLookupCandidate
): V2ItemRow | null {
  // 1. Exact observation match (source_system, external_id)
  if (candidate.externalId) {
    const row = db
      .prepare(
        `SELECT i.* FROM item_observations o
         JOIN items i ON i.id = o.item_id
         WHERE o.owner_id = ? AND o.source_system = ? AND o.external_id = ?
         LIMIT 1`
      )
      .get(ownerId, candidate.sourceSystem, candidate.externalId) as V2ItemRow | undefined;
    if (row) return row;
  }

  // 2. Exact work-unique identifier match (isbn13, tmdb_movie, goodreads, letterboxd, etc.)
  for (const ident of candidate.identifiers ?? []) {
    if (!ident.value) continue;
    const row = db
      .prepare(
        `SELECT i.* FROM item_identifiers idt
         JOIN items i ON i.id = idt.item_id
         WHERE idt.owner_id = ? AND idt.namespace = ? AND idt.value = ? AND idt.is_work_unique = 1
         LIMIT 1`
      )
      .get(ownerId, ident.namespace, ident.value) as V2ItemRow | undefined;
    if (row) return row;
  }

  // 3. Exact non-private normalized URL / url_canonical match (preserves variant params!)
  const candidatePublicUrl =
    normalizePublicUrl(candidate.canonicalUrl) ??
    (!candidate.isPrivateUrl ? normalizePublicUrl(candidate.sourceUrl) : null);

  if (candidatePublicUrl) {
    const urlHash = sha256(candidatePublicUrl);
    const byObsUrl = db
      .prepare(
        `SELECT i.* FROM item_observations o
         JOIN items i ON i.id = o.item_id
         WHERE o.owner_id = ? AND o.is_private_url = 0 AND o.source_url_hash = ?
         LIMIT 1`
      )
      .get(ownerId, urlHash) as V2ItemRow | undefined;
    if (byObsUrl) return byObsUrl;

    const byUrlIdent = db
      .prepare(
        `SELECT i.* FROM item_identifiers idt
         JOIN items i ON i.id = idt.item_id
         WHERE idt.owner_id = ? AND idt.namespace = 'url_canonical' AND idt.value = ?
         LIMIT 1`
      )
      .get(ownerId, candidatePublicUrl) as V2ItemRow | undefined;
    if (byUrlIdent) return byUrlIdent;

    const byItemCanonical = db
      .prepare(`SELECT * FROM items WHERE owner_id = ? AND canonical_url = ? LIMIT 1`)
      .get(ownerId, candidatePublicUrl) as V2ItemRow | undefined;
    if (byItemCanonical) return byItemCanonical;
  }

  // 4. Exact normalized (kind, brand_or_creator, title) match for cross-source unification,
  // scoped by subtype for music (track != album) and vintage year for wine.
  if (candidate.title && candidate.kind) {
    const cleanTitle = candidate.title.trim().toLowerCase();
    const cleanBrand = candidate.brandOrCreator?.trim().toLowerCase() ?? "";
    const normalizedSubtype = candidate.subtype?.trim().toLowerCase() ?? null;

    if (candidate.kind === "music" && normalizedSubtype === "track" && !cleanBrand) {
      return null;
    }

    if (cleanTitle.length >= 3) {
      const extraClauses: string[] = [];
      const extraParams: unknown[] = [];

      if (candidate.kind === "music" && normalizedSubtype) {
        extraClauses.push(`AND coalesce(lower(subtype), 'album') = ?`);
        extraParams.push(normalizedSubtype);
      }
      if (candidate.kind === "wine") {
        if (typeof candidate.year === "number") {
          extraClauses.push(`AND year = ?`);
          extraParams.push(candidate.year);
        } else {
          extraClauses.push(`AND year IS NULL`);
        }
      }

      const extraSql = extraClauses.join(" ");

      if (cleanBrand) {
        const byBrandTitle = db
          .prepare(
            `SELECT * FROM items
             WHERE owner_id = ? AND kind = ?
               AND lower(trim(title)) = ?
               AND lower(trim(coalesce(brand_or_creator, ''))) = ?
               ${extraSql}
             LIMIT 1`
          )
          .get(ownerId, candidate.kind, cleanTitle, cleanBrand, ...extraParams) as V2ItemRow | undefined;
        if (byBrandTitle) return byBrandTitle;
      } else if (["book", "film", "music", "game", "creator"].includes(candidate.kind)) {
        const byWorkTitle = db
          .prepare(
            `SELECT * FROM items
             WHERE owner_id = ? AND kind = ? AND lower(trim(title)) = ?
               ${extraSql}
             LIMIT 1`
          )
          .get(ownerId, candidate.kind, cleanTitle, ...extraParams) as V2ItemRow | undefined;
        if (byWorkTitle) return byWorkTitle;
      }
    }
  }

  return null;
}

export function upsertObservation(
  db: Database.Database,
  params: {
    ownerId: string;
    itemId: string;
    sourceSystem: string;
    ingestionChannel: IngestionChannel;
    sourceRole: ObservationRole;
    externalId?: string | null;
    sourceUrl?: string | null;
    isPrivateUrl?: boolean;
    sourceState?: Record<string, unknown>;
    rawPayload?: Record<string, unknown>;
    upstreamUpdatedAt?: string | null;
  }
): string {
  const {
    ownerId,
    itemId,
    sourceSystem,
    ingestionChannel,
    sourceRole,
    externalId = null,
    sourceUrl = null,
    isPrivateUrl: privFlag,
    sourceState = {},
    rawPayload = {},
    upstreamUpdatedAt = null,
  } = params;

  const isPriv = privFlag ?? isPrivateUrl(sourceUrl);
  const normalizedUrl = isPriv ? sourceUrl : normalizePublicUrl(sourceUrl) ?? sourceUrl;
  const urlHash = normalizedUrl ? sha256(normalizedUrl) : null;
  const payloadStr = JSON.stringify(rawPayload);
  const payloadHash = sha256(payloadStr);

  if (externalId) {
    const existing = db
      .prepare(
        `SELECT id FROM item_observations
         WHERE owner_id = ? AND source_system = ? AND external_id = ? LIMIT 1`
      )
      .get(ownerId, sourceSystem, externalId) as { id: string } | undefined;

    if (existing) {
      db.prepare(
        `UPDATE item_observations SET
          item_id = ?,
          ingestion_channel = ?,
          source_role = ?,
          source_url = COALESCE(?, source_url),
          source_url_hash = COALESCE(?, source_url_hash),
          is_private_url = ?,
          source_state_json = ?,
          raw_payload_json = ?,
          payload_hash = ?,
          upstream_updated_at = COALESCE(?, upstream_updated_at),
          last_synced_at = datetime('now'),
          deleted_upstream_at = NULL
         WHERE id = ?`
      ).run(
        itemId,
        ingestionChannel,
        sourceRole,
        normalizedUrl,
        urlHash,
        isPriv ? 1 : 0,
        JSON.stringify(sourceState),
        payloadStr,
        payloadHash,
        upstreamUpdatedAt,
        existing.id
      );
      return existing.id;
    }
  } else if (!isPriv && urlHash) {
    const existing = db
      .prepare(
        `SELECT id FROM item_observations
         WHERE owner_id = ? AND source_system = ? AND external_id IS NULL
           AND source_url_hash = ? AND is_private_url = 0
         LIMIT 1`
      )
      .get(ownerId, sourceSystem, urlHash) as { id: string } | undefined;

    if (existing) {
      db.prepare(
        `UPDATE item_observations SET
          item_id = ?,
          ingestion_channel = ?,
          source_state_json = ?,
          raw_payload_json = ?,
          payload_hash = ?,
          last_synced_at = datetime('now'),
          deleted_upstream_at = NULL
         WHERE id = ?`
      ).run(
        itemId,
        ingestionChannel,
        JSON.stringify(sourceState),
        payloadStr,
        payloadHash,
        existing.id
      );
      return existing.id;
    }
  }

  const id = crypto.randomUUID();
  db.prepare(
    `INSERT INTO item_observations (
      id, owner_id, item_id, source_system, ingestion_channel, source_role,
      external_id, source_url, source_url_hash, is_private_url,
      source_state_json, raw_payload_json, payload_hash, upstream_updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    id,
    ownerId,
    itemId,
    sourceSystem,
    ingestionChannel,
    sourceRole,
    externalId,
    normalizedUrl,
    urlHash,
    isPriv ? 1 : 0,
    JSON.stringify(sourceState),
    payloadStr,
    payloadHash,
    upstreamUpdatedAt
  );
  return id;
}

export function upsertIdentifiers(
  db: Database.Database,
  params: {
    ownerId: string;
    itemId: string;
    observationId?: string | null;
    identifiers: Array<{ namespace: string; value: string; confidence?: number }>;
  }
): void {
  const checkExisting = db.prepare(
    `SELECT id FROM item_identifiers WHERE owner_id = ? AND item_id = ? AND namespace = ? AND value = ? LIMIT 1`
  );
  const insertStmt = db.prepare(
    `INSERT INTO item_identifiers (
      id, owner_id, item_id, namespace, value, is_work_unique, confidence, observation_id
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT DO NOTHING`
  );

  for (const ident of params.identifiers) {
    const val = ident.value.trim();
    if (!val) continue;
    if (checkExisting.get(params.ownerId, params.itemId, ident.namespace, val)) continue;
    insertStmt.run(
      crypto.randomUUID(),
      params.ownerId,
      params.itemId,
      ident.namespace,
      val,
      isWorkUniqueNamespace(ident.namespace) ? 1 : 0,
      ident.confidence ?? 1.0,
      params.observationId ?? null
    );
  }
}

export function upsertCommerceOffer(
  db: Database.Database,
  params: {
    itemId: string;
    merchantName: string;
    offerUrl: string;
    priceCents?: number | null;
    currency?: string;
    inStock?: boolean;
    isPreferred?: boolean;
  }
): boolean {
  const cleanUrl = normalizePublicUrl(params.offerUrl);
  if (!cleanUrl) return false;
  const urlHash = sha256(cleanUrl);
  const slug = normalizeMerchantSlug(params.merchantName);

  db.prepare(
    `INSERT INTO commerce_offers (
      id, item_id, merchant_slug, merchant_name, offer_url, offer_url_hash,
      price_cents, currency, in_stock, is_preferred, verified_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
    ON CONFLICT(item_id, offer_url_hash) DO UPDATE SET
      merchant_slug = excluded.merchant_slug,
      merchant_name = excluded.merchant_name,
      price_cents = COALESCE(excluded.price_cents, commerce_offers.price_cents),
      currency = excluded.currency,
      in_stock = excluded.in_stock,
      is_preferred = MAX(commerce_offers.is_preferred, excluded.is_preferred),
      updated_at = datetime('now')`
  ).run(
    crypto.randomUUID(),
    params.itemId,
    slug,
    params.merchantName.trim() || "Retailer",
    cleanUrl,
    urlHash,
    params.priceCents ?? null,
    params.currency ?? "EUR",
    params.inStock === false ? 0 : 1,
    params.isPreferred ? 1 : 0
  );
  return true;
}

export function queueMergeCandidate(
  db: Database.Database,
  params: {
    ownerId: string;
    itemAId: string;
    incomingSourceSystem: string;
    incomingExternalId: string;
    incomingPayload: Record<string, unknown>;
    matchReason: "brand_model" | "url_variant" | "title_fuzzy";
    confidence: number;
  }
): string {
  const existing = db
    .prepare(
      `SELECT id FROM merge_candidates
       WHERE owner_id = ? AND item_a_id = ? AND incoming_source_system = ? AND incoming_external_id = ? AND status = 'pending'
       LIMIT 1`
    )
    .get(
      params.ownerId,
      params.itemAId,
      params.incomingSourceSystem,
      params.incomingExternalId
    ) as { id: string } | undefined;
  if (existing) return existing.id;

  const id = crypto.randomUUID();
  db.prepare(
    `INSERT INTO merge_candidates (
      id, owner_id, item_a_id, incoming_source_system, incoming_external_id,
      incoming_payload_json, match_reason, confidence, status
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending')`
  ).run(
    id,
    params.ownerId,
    params.itemAId,
    params.incomingSourceSystem,
    params.incomingExternalId,
    JSON.stringify(params.incomingPayload),
    params.matchReason,
    params.confidence
  );
  return id;
}
