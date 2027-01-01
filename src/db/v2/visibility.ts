import type Database from "better-sqlite3";
import {
  collectionQuerySpecSchema,
  FACET_SCHEMAS_BY_KIND,
  RATING_ALLOWED_PUBLIC_KINDS,
  type CollectionQuerySpec,
  type ItemKind,
} from "./facets";

export interface V2ItemRow {
  id: string;
  owner_id: string;
  kind: ItemKind;
  subtype: string | null;
  silhouette: string;
  title: string;
  subtitle: string | null;
  summary: string | null;
  brand_or_creator: string | null;
  model: string | null;
  year: number | null;
  primary_domain: string | null;
  hero_image_url: string | null;
  canonical_url: string | null;
  aliases_json: string;
  stance: string;
  consumption_state: string | null;
  consumed_at: string | null;
  consumed_count: number;
  owner_scope: string;
  rating: number | null;
  visibility: string;
  is_encrypted: number;
  color: string | null;
  material: string | null;
  location_label: string | null;
  price_paid_cents: number | null;
  price_paid_currency: string | null;
  acquired_at: string | null;
  warranty_until: string | null;
  personal_notes: string | null;
  facets_json: string;
  private_state_json: string;
  user_overrides_json: string;
  created_at: string;
  updated_at: string;
  archived_at: string | null;
}

export interface PublicOfferView {
  id: string;
  merchantSlug: string;
  merchantName: string;
  offerUrl: string;
  priceCents: number | null;
  currency: string;
  inStock: boolean;
  isPreferred: boolean;
}

export interface PublicEdgeView {
  id: string;
  fromItemId: string;
  toItemId: string;
  relationType: string;
}

export interface PublicItemProjection {
  id: string;
  kind: ItemKind;
  subtype: string | null;
  silhouette: string;
  title: string;
  subtitle: string | null;
  summary: string | null;
  brandOrCreator: string | null;
  model: string | null;
  year: number | null;
  primaryDomain: string | null;
  heroImageUrl: string | null;
  canonicalUrl: string | null;
  facets: Record<string, unknown>;
  consumptionState: string | null;
  rating: number | null;
  curatorNote: string | null;
  offers: PublicOfferView[];
  edges: PublicEdgeView[];
}

export function isHardSealed(
  item: Pick<V2ItemRow, "is_encrypted" | "kind" | "subtype"> & {
    archived_at?: string | null;
  }
): boolean {
  if (item.archived_at !== null && item.archived_at !== undefined) return true;
  if (item.is_encrypted === 1) return true;
  if (item.kind === "note" && item.subtype === "memo") return true;
  if (item.kind === "note" && item.subtype === "child_quote") return true;
  return false;
}

/**
 * Compile SQL WHERE + params for a collection's query_spec_json.
 */
export function buildCollectionQuerySql(
  ownerId: string,
  spec: CollectionQuerySpec
): { whereSql: string; orderSql: string; params: unknown[] } {
  const clauses: string[] = ["i.owner_id = ?", "i.archived_at IS NULL"];
  const params: unknown[] = [ownerId];

  if (spec.kinds && spec.kinds.length > 0) {
    clauses.push(`i.kind IN (${spec.kinds.map(() => "?").join(",")})`);
    params.push(...spec.kinds);
  }
  if (spec.subtypes && spec.subtypes.length > 0) {
    clauses.push(`i.subtype IN (${spec.subtypes.map(() => "?").join(",")})`);
    params.push(...spec.subtypes);
  }
  if (spec.excludeSubtypes && spec.excludeSubtypes.length > 0) {
    clauses.push(
      `(i.subtype IS NULL OR i.subtype NOT IN (${spec.excludeSubtypes.map(() => "?").join(",")}))`
    );
    params.push(...spec.excludeSubtypes);
  }
  if (spec.domains && spec.domains.length > 0) {
    clauses.push(
      `EXISTS (SELECT 1 FROM item_domains d WHERE d.item_id = i.id AND d.domain_slug IN (${spec.domains.map(() => "?").join(",")}))`
    );
    params.push(...spec.domains);
  }
  if (spec.stances && spec.stances.length > 0) {
    clauses.push(`i.stance IN (${spec.stances.map(() => "?").join(",")})`);
    params.push(...spec.stances);
  }
  if (spec.consumptionStates && spec.consumptionStates.length > 0) {
    clauses.push(`i.consumption_state IN (${spec.consumptionStates.map(() => "?").join(",")})`);
    params.push(...spec.consumptionStates);
  }
  if (spec.excludeConsumptionStates && spec.excludeConsumptionStates.length > 0) {
    clauses.push(
      `(i.consumption_state IS NULL OR i.consumption_state NOT IN (${spec.excludeConsumptionStates.map(() => "?").join(",")}))`
    );
    params.push(...spec.excludeConsumptionStates);
  }
  if (spec.ownerScopes && spec.ownerScopes.length > 0) {
    clauses.push(`i.owner_scope IN (${spec.ownerScopes.map(() => "?").join(",")})`);
    params.push(...spec.ownerScopes);
  }
  if (spec.tagsAny && spec.tagsAny.length > 0) {
    clauses.push(
      `EXISTS (SELECT 1 FROM item_tags t WHERE t.item_id = i.id AND lower(t.tag) IN (${spec.tagsAny.map(() => "lower(?)").join(",")}))`
    );
    params.push(...spec.tagsAny);
  }
  if (spec.sources && spec.sources.length > 0) {
    clauses.push(
      `EXISTS (SELECT 1 FROM item_observations o WHERE o.item_id = i.id AND o.deleted_upstream_at IS NULL AND o.source_system IN (${spec.sources.map(() => "?").join(",")}))`
    );
    params.push(...spec.sources);
  }
  if (spec.brand) {
    clauses.push(`lower(i.brand_or_creator) = lower(?)`);
    params.push(spec.brand);
  }
  if (spec.connectedToItemId) {
    clauses.push(
      `EXISTS (SELECT 1 FROM item_edges e WHERE e.status = 'active' AND ((e.from_item_id = i.id AND e.to_item_id = ?) OR (e.to_item_id = i.id AND e.from_item_id = ?)))`
    );
    params.push(spec.connectedToItemId, spec.connectedToItemId);
  }
  if (typeof spec.maxPriceCents === "number") {
    clauses.push(`i.price_paid_cents IS NOT NULL AND i.price_paid_cents <= ?`);
    params.push(spec.maxPriceCents);
  }

  let orderSql = "i.created_at DESC";
  if (spec.sortBy === "updated_desc") orderSql = "i.updated_at DESC";
  else if (spec.sortBy === "consumed_desc") orderSql = "coalesce(i.consumed_at, i.created_at) DESC";
  else if (spec.sortBy === "title_asc") orderSql = "i.title COLLATE NOCASE ASC";
  else if (spec.sortBy === "rating_desc") orderSql = "coalesce(i.rating, -1) DESC, i.created_at DESC";

  return { whereSql: clauses.join(" AND "), orderSql, params };
}

/**
 * Resolve item IDs belonging to a collection (manual includes + query_spec_json - manual excludes).
 */
export function resolveCollectionItemIds(
  db: Database.Database,
  collectionId: string
): Array<{ itemId: string; curatorNote: string | null }> {
  const col = db
    .prepare(`SELECT id, owner_id, query_spec_json FROM collections WHERE id = ?`)
    .get(collectionId) as { id: string; owner_id: string; query_spec_json: string | null } | undefined;
  if (!col) return [];

  const manualRows = db
    .prepare(
      `SELECT ci.item_id, ci.membership_mode, ci.curator_note
       FROM collection_items ci
       JOIN items i ON i.id = ci.item_id
       WHERE ci.collection_id = ? AND i.archived_at IS NULL
       ORDER BY ci.is_pinned DESC, ci.position_index ASC, ci.added_at DESC`
    )
    .all(collectionId) as Array<{ item_id: string; membership_mode: string; curator_note: string | null }>;

  const excludedIds = new Set(manualRows.filter((r) => r.membership_mode === "exclude").map((r) => r.item_id));
  const includedMap = new Map<string, string | null>();
  for (const r of manualRows) {
    if (r.membership_mode === "include") {
      includedMap.set(r.item_id, r.curator_note ?? null);
    }
  }

  if (col.query_spec_json) {
    const spec = collectionQuerySpecSchema.parse(JSON.parse(col.query_spec_json));
    const { whereSql, orderSql, params } = buildCollectionQuerySql(col.owner_id, spec);
    const dynamicRows = db
      .prepare(`SELECT i.id FROM items i WHERE ${whereSql} ORDER BY ${orderSql}`)
      .all(...params) as Array<{ id: string }>;
    for (const r of dynamicRows) {
      if (!excludedIds.has(r.id) && !includedMap.has(r.id)) {
        includedMap.set(r.id, null);
      }
    }
  }

  return Array.from(includedMap.entries()).map(([itemId, curatorNote]) => ({ itemId, curatorNote }));
}

export function canViewPublicly(db: Database.Database, item: V2ItemRow, viewerId?: string | null): boolean {
  if (viewerId && viewerId === item.owner_id) return true;
  if (isHardSealed(item)) return false;
  if (item.visibility === "PUBLIC" || item.visibility === "UNLISTED") return true;

  const publicCols = db
    .prepare(
      `SELECT id FROM collections
       WHERE owner_id = ? AND visibility IN ('PUBLIC','UNLISTED') AND is_paywalled = 0`
    )
    .all(item.owner_id) as Array<{ id: string }>;

  for (const col of publicCols) {
    const members = resolveCollectionItemIds(db, col.id);
    if (members.some((m) => m.itemId === item.id)) {
      return true;
    }
  }
  return false;
}

export function projectItemForPublic(
  db: Database.Database,
  item: V2ItemRow,
  curatorNote: string | null = null
): PublicItemProjection | null {
  if (isHardSealed(item)) return null;

  let parsedFacets: Record<string, unknown> = {};
  try {
    const raw = JSON.parse(item.facets_json || "{}") as Record<string, unknown>;
    parsedFacets = FACET_SCHEMAS_BY_KIND[item.kind].parse(raw);
  } catch {
    parsedFacets = {};
  }

  const offersRows = db
    .prepare(
      `SELECT id, merchant_slug, merchant_name, offer_url, price_cents, currency, in_stock, is_preferred
       FROM commerce_offers WHERE item_id = ?
       ORDER BY is_preferred DESC, created_at ASC`
    )
    .all(item.id) as Array<{
    id: string;
    merchant_slug: string;
    merchant_name: string;
    offer_url: string;
    price_cents: number | null;
    currency: string;
    in_stock: number;
    is_preferred: number;
  }>;

  // Public edges: active, not inferred, not CO_WORN_WITH, counterpart must not be hard-sealed and must be publicly viewable
  const edgeRows = db
    .prepare(
      `SELECT e.id, e.from_item_id, e.to_item_id, e.relation_type,
              CASE WHEN e.from_item_id = ? THEN e.to_item_id ELSE e.from_item_id END AS other_id
       FROM item_edges e
       WHERE (e.from_item_id = ? OR e.to_item_id = ?)
         AND e.status = 'active'
         AND e.origin != 'inferred'
         AND e.relation_type != 'CO_WORN_WITH'`
    )
    .all(item.id, item.id, item.id) as Array<{
    id: string;
    from_item_id: string;
    to_item_id: string;
    relation_type: string;
    other_id: string;
  }>;

  const publicEdges: PublicEdgeView[] = [];
  for (const e of edgeRows) {
    const other = db.prepare(`SELECT * FROM items WHERE id = ?`).get(e.other_id) as V2ItemRow | undefined;
    if (other && canViewPublicly(db, other, null)) {
      publicEdges.push({
        id: e.id,
        fromItemId: e.from_item_id,
        toItemId: e.to_item_id,
        relationType: e.relation_type,
      });
    }
  }

  return {
    id: item.id,
    kind: item.kind,
    subtype: item.subtype,
    silhouette: item.silhouette,
    title: item.title,
    subtitle: item.subtitle,
    summary: item.summary,
    brandOrCreator: item.brand_or_creator,
    model: item.model,
    year: item.year,
    primaryDomain: item.primary_domain,
    heroImageUrl: item.hero_image_url,
    canonicalUrl: item.canonical_url,
    facets: parsedFacets,
    consumptionState: item.consumption_state,
    rating: RATING_ALLOWED_PUBLIC_KINDS.has(item.kind) ? item.rating : null,
    curatorNote,
    offers: offersRows.map((o) => ({
      id: o.id,
      merchantSlug: o.merchant_slug,
      merchantName: o.merchant_name,
      offerUrl: o.offer_url,
      priceCents: o.price_cents,
      currency: o.currency,
      inStock: o.in_stock === 1,
      isPreferred: o.is_preferred === 1,
    })),
    edges: publicEdges,
  };
}
