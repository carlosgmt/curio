import type Database from "better-sqlite3";
import crypto from "crypto";
import {
  EDGE_ORIGINS,
  type EdgeOrigin,
  type EdgeStatus,
  type ItemKind,
  type RelationCategory,
} from "@/db/v2/facets";
import { canViewPublicly, isHardSealed, type V2ItemRow } from "@/db/v2/visibility";

export interface V2EdgeItem {
  edgeId: string;
  relationType: string;
  category: RelationCategory;
  origin: EdgeOrigin;
  sourceSystem: string | null;
  status: EdgeStatus;
  confidence: number;
  weight: number;
  isSymmetric: boolean;
  direction: "outgoing" | "incoming";
  note: string | null;
  metadata: Record<string, unknown>;
  item: {
    id: string;
    kind: ItemKind;
    subtype: string | null;
    title: string;
    heroImageUrl: string | null;
    primaryDomain: string | null;
    stance: string;
  };
}

export interface PartitionedV2Edges {
  structural: V2EdgeItem[];
  wearLinks: V2EdgeItem[];
  autoCoWearPairs: V2EdgeItem[];
  curatedPairs: V2EdgeItem[];
  inferredSuggestions: V2EdgeItem[];
}

export interface CreateEdgeInput {
  ownerId: string;
  fromItemId: string;
  toItemId: string;
  relationType: string;
  origin?: EdgeOrigin;
  sourceSystem?: string | null;
  confidence?: number;
  weight?: number;
  note?: string | null;
  metadata?: Record<string, unknown>;
}

export interface V2EdgeRow {
  id: string;
  owner_id: string;
  from_item_id: string;
  to_item_id: string;
  relation_type: string;
  origin: EdgeOrigin;
  source_system: string | null;
  confidence: number;
  weight: number;
  is_symmetric: number;
  status: EdgeStatus;
  note: string | null;
  metadata_json: string;
  created_at: string;
  updated_at: string;
}

function safeParseJson<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function createEdge(db: Database.Database, input: CreateEdgeInput): V2EdgeRow {
  const {
    ownerId,
    fromItemId,
    toItemId,
    relationType,
    origin = "manual",
    sourceSystem = null,
    confidence = 1.0,
    weight = 1.0,
    note = null,
    metadata = {},
  } = input;

  if (!EDGE_ORIGINS.includes(origin)) {
    throw new Error(`Invalid edge origin: ${origin}`);
  }
  if (fromItemId === toItemId) {
    throw new Error("Cannot connect an item to itself.");
  }

  const relType = db
    .prepare(`SELECT code, category, is_symmetric FROM relation_types WHERE code = ?`)
    .get(relationType) as { code: string; category: RelationCategory; is_symmetric: number } | undefined;
  if (!relType) {
    throw new Error(`UNKNOWN_RELATION_TYPE: ${relationType}`);
  }

  const endpoints = db
    .prepare(`SELECT id, owner_id, kind FROM items WHERE id IN (?, ?)`)
    .all(fromItemId, toItemId) as Array<{ id: string; owner_id: string; kind: ItemKind }>;

  if (endpoints.length < 2) {
    throw new Error("NOT_FOUND: Source or target item does not exist.");
  }
  if (endpoints.some((e) => e.owner_id !== ownerId)) {
    throw new Error("FORBIDDEN: Cannot connect items owned by another user.");
  }

  const endpointMap = new Map(endpoints.map((e) => [e.id, e]));
  let canonicalFrom = fromItemId;
  let canonicalTo = toItemId;

  if (relType.is_symmetric === 1) {
    if (canonicalFrom > canonicalTo) {
      [canonicalFrom, canonicalTo] = [canonicalTo, canonicalFrom];
    }
  } else if (relationType === "WORN_IN") {
    const fromKind = endpointMap.get(canonicalFrom)!.kind;
    const toKind = endpointMap.get(canonicalTo)!.kind;
    if (fromKind === "outfit" && toKind === "garment") {
      [canonicalFrom, canonicalTo] = [canonicalTo, canonicalFrom];
    }
  }

  const existing = db
    .prepare(
      `SELECT * FROM item_edges
       WHERE from_item_id = ? AND to_item_id = ? AND relation_type = ?`
    )
    .get(canonicalFrom, canonicalTo, relationType) as V2EdgeRow | undefined;

  if (existing) {
    // Do not resurrect user-dismissed inferred edges
    if (existing.status === "dismissed" && origin === "inferred") {
      return existing;
    }
    if (origin === "manual") {
      db.prepare(
        `UPDATE item_edges
         SET status = 'active', origin = 'manual', confidence = 1.0,
             weight = ?, note = COALESCE(?, note), metadata_json = ?, updated_at = datetime('now')
         WHERE id = ?`
      ).run(weight, note, JSON.stringify(metadata), existing.id);
      return db.prepare(`SELECT * FROM item_edges WHERE id = ?`).get(existing.id) as V2EdgeRow;
    }
    return existing;
  }

  const id = crypto.randomUUID();
  db.prepare(
    `INSERT INTO item_edges (
      id, owner_id, from_item_id, to_item_id, relation_type,
      origin, source_system, confidence, weight, is_symmetric,
      status, note, metadata_json
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?)`
  ).run(
    id,
    ownerId,
    canonicalFrom,
    canonicalTo,
    relationType,
    origin,
    sourceSystem,
    confidence,
    weight,
    relType.is_symmetric,
    note,
    JSON.stringify(metadata)
  );

  return db.prepare(`SELECT * FROM item_edges WHERE id = ?`).get(id) as V2EdgeRow;
}

export function confirmInferredEdge(
  db: Database.Database,
  edgeId: string,
  ownerId: string
): V2EdgeRow | null {
  const res = db
    .prepare(
      `UPDATE item_edges
       SET origin = 'manual', confidence = 1.0, status = 'active', updated_at = datetime('now')
       WHERE id = ? AND owner_id = ?`
    )
    .run(edgeId, ownerId);
  if (res.changes === 0) return null;
  return db.prepare(`SELECT * FROM item_edges WHERE id = ?`).get(edgeId) as V2EdgeRow;
}

export function dismissEdge(
  db: Database.Database,
  edgeId: string,
  ownerId: string
): V2EdgeRow | null {
  const res = db
    .prepare(
      `UPDATE item_edges
       SET status = 'dismissed', updated_at = datetime('now')
       WHERE id = ? AND owner_id = ?`
    )
    .run(edgeId, ownerId);
  if (res.changes === 0) return null;
  return db.prepare(`SELECT * FROM item_edges WHERE id = ?`).get(edgeId) as V2EdgeRow;
}

export function deleteEdge(db: Database.Database, edgeId: string, ownerId: string): boolean {
  const res = db
    .prepare(`DELETE FROM item_edges WHERE id = ? AND owner_id = ?`)
    .run(edgeId, ownerId);
  return res.changes > 0;
}

export function suspendSyncedEdgesForItem(db: Database.Database, itemId: string): number {
  const res = db
    .prepare(
      `UPDATE item_edges
       SET status = 'suspended', updated_at = datetime('now')
       WHERE origin = 'synced' AND (from_item_id = ? OR to_item_id = ?)`
    )
    .run(itemId, itemId);
  return res.changes;
}

export interface GetConnectedItemsOptions {
  sanitizeForPublic?: boolean;
  includeAutoCoWear?: boolean;
  includeInferred?: boolean;
}

export function getConnectedItemsMap(
  db: Database.Database,
  itemIds: string[],
  options?: GetConnectedItemsOptions
): Map<string, V2EdgeItem[]> {
  const uniqueIds = Array.from(new Set(itemIds.filter(Boolean)));
  const resultMap = new Map<string, V2EdgeItem[]>();
  for (const id of uniqueIds) resultMap.set(id, []);
  if (uniqueIds.length === 0) return resultMap;

  const sanitize = Boolean(options?.sanitizeForPublic);
  const includeAutoCoWear = sanitize ? false : (options?.includeAutoCoWear ?? true);
  const includeInferred = sanitize ? false : (options?.includeInferred ?? true);

  const CHUNK_SIZE = 400;
  const edgeById = new Map<string, V2EdgeRow & { category: RelationCategory }>();

  for (let i = 0; i < uniqueIds.length; i += CHUNK_SIZE) {
    const chunk = uniqueIds.slice(i, i + CHUNK_SIZE);
    const placeholders = chunk.map(() => "?").join(",");
    const rows = db
      .prepare(
        `SELECT e.*, rt.category
         FROM item_edges e
         JOIN relation_types rt ON rt.code = e.relation_type
         WHERE e.status = 'active'
           AND (e.from_item_id IN (${placeholders}) OR e.to_item_id IN (${placeholders}))`
      )
      .all(...chunk, ...chunk) as Array<V2EdgeRow & { category: RelationCategory }>;

    for (const r of rows) {
      if (!includeInferred && r.origin === "inferred") continue;
      if (!includeAutoCoWear && r.relation_type === "CO_WORN_WITH") continue;
      edgeById.set(r.id, r);
    }
  }

  if (edgeById.size === 0) return resultMap;

  const neededItemIds = new Set<string>();
  for (const e of edgeById.values()) {
    if (resultMap.has(e.from_item_id)) neededItemIds.add(e.to_item_id);
    if (resultMap.has(e.to_item_id)) neededItemIds.add(e.from_item_id);
  }

  const itemById = new Map<string, V2ItemRow>();
  const neededList = Array.from(neededItemIds);
  for (let i = 0; i < neededList.length; i += CHUNK_SIZE) {
    const chunk = neededList.slice(i, i + CHUNK_SIZE);
    const placeholders = chunk.map(() => "?").join(",");
    const rows = db
      .prepare(`SELECT * FROM items WHERE id IN (${placeholders}) AND archived_at IS NULL`)
      .all(...chunk) as V2ItemRow[];
    for (const r of rows) itemById.set(r.id, r);
  }

  const publicCheckCache = new Map<string, boolean>();
  const isCounterpartPublic = (item: V2ItemRow): boolean => {
    const cached = publicCheckCache.get(item.id);
    if (cached !== undefined) return cached;
    const allowed = !isHardSealed(item) && canViewPublicly(db, item, null);
    publicCheckCache.set(item.id, allowed);
    return allowed;
  };

  const pushSide = (
    edge: V2EdgeRow & { category: RelationCategory },
    anchorId: string,
    otherId: string,
    direction: "outgoing" | "incoming"
  ) => {
    const other = itemById.get(otherId);
    if (!other) return;
    if (sanitize && !isCounterpartPublic(other)) return;

    resultMap.get(anchorId)!.push({
      edgeId: edge.id,
      relationType: edge.relation_type,
      category: edge.category,
      origin: edge.origin,
      sourceSystem: edge.source_system,
      status: edge.status,
      confidence: edge.confidence,
      weight: edge.weight,
      isSymmetric: edge.is_symmetric === 1,
      direction,
      note: sanitize ? null : edge.note,
      metadata: sanitize ? {} : safeParseJson<Record<string, unknown>>(edge.metadata_json, {}),
      item: {
        id: other.id,
        kind: other.kind,
        subtype: other.subtype,
        title: other.title,
        heroImageUrl: other.hero_image_url,
        primaryDomain: other.primary_domain,
        stance: other.stance,
      },
    });
  };

  for (const edge of edgeById.values()) {
    if (resultMap.has(edge.from_item_id)) {
      pushSide(edge, edge.from_item_id, edge.to_item_id, "outgoing");
    }
    if (resultMap.has(edge.to_item_id)) {
      pushSide(edge, edge.to_item_id, edge.from_item_id, "incoming");
    }
  }

  return resultMap;
}

export function getConnectedItems(
  db: Database.Database,
  itemId: string,
  options?: GetConnectedItemsOptions
): V2EdgeItem[] {
  return getConnectedItemsMap(db, [itemId], options).get(itemId) ?? [];
}

/**
 * Pure schema-driven edge partitioning (zero English context_note regex heuristics).
 */
export function partitionV2Edges(edges: readonly V2EdgeItem[] = []): PartitionedV2Edges {
  const structural: V2EdgeItem[] = [];
  const wearLinks: V2EdgeItem[] = [];
  const autoCoWearPairs: V2EdgeItem[] = [];
  const curatedPairs: V2EdgeItem[] = [];
  const inferredSuggestions: V2EdgeItem[] = [];

  for (const edge of edges) {
    if (edge.origin === "inferred") {
      inferredSuggestions.push(edge);
    } else if (edge.relationType === "WORN_IN") {
      wearLinks.push(edge);
    } else if (edge.relationType === "CO_WORN_WITH" && edge.origin === "synced") {
      autoCoWearPairs.push(edge);
    } else if (edge.category === "structural") {
      structural.push(edge);
    } else {
      curatedPairs.push(edge);
    }
  }

  return { structural, wearLinks, autoCoWearPairs, curatedPairs, inferredSuggestions };
}
