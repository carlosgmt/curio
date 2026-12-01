import type Database from "better-sqlite3";
import crypto from "crypto";
import {
  collectionQuerySpecSchema,
  type CollectionQuerySpec,
  type Visibility,
} from "@/db/v2/facets";
import {
  buildCollectionQuerySql,
  isHardSealed,
  projectItemForPublic,
  resolveCollectionItemIds,
  type PublicItemProjection,
  type V2ItemRow,
} from "@/db/v2/visibility";
import { getConnectedItemsMap, type V2EdgeItem } from "@/lib/v2/edges/service";

export type CollectionLayoutMode = "masonry" | "grid" | "timeline" | "shelf" | "posters";

export interface CollectionRow {
  id: string;
  owner_id: string;
  parent_id: string | null;
  position_index: number;
  title: string;
  slug: string;
  description: string | null;
  default_layout: string | null;
  visibility: Visibility;
  is_paywalled: number;
  access_price_cents: number | null;
  external_sync_target: string;
  query_spec_json: string | null;
  cached_item_count: number;
  created_at: string;
  updated_at: string;
}

export interface CreateCollectionInput {
  title: string;
  slug?: string;
  description?: string | null;
  parentId?: string | null;
  positionIndex?: number;
  defaultLayout?: CollectionLayoutMode | null;
  visibility?: Visibility;
  isPaywalled?: boolean;
  accessPriceCents?: number | null;
  externalSyncTarget?: string;
  querySpec?: CollectionQuerySpec | null;
}

export interface UpdateCollectionInput {
  title?: string;
  slug?: string;
  description?: string | null;
  parentId?: string | null;
  positionIndex?: number;
  defaultLayout?: CollectionLayoutMode | null;
  visibility?: Visibility;
  isPaywalled?: boolean;
  accessPriceCents?: number | null;
  querySpec?: CollectionQuerySpec | null;
}

export interface CollectionTreeNode extends CollectionRow {
  children: CollectionTreeNode[];
}

export interface CollectionMembershipSummary {
  id: string;
  title: string;
  slug: string;
  parentId: string | null;
  positionIndex: number;
  visibility: Visibility;
  itemCount: number;
  hasQuerySpec: boolean;
  isMember: boolean;
  isManualMember: boolean;
  isDynamicMatched: boolean;
  isExcluded: boolean;
}

export interface CollectionItemEntry {
  membership: {
    id: string;
    positionIndex: number;
    sectionHeader: string | null;
    curatorNote: string | null;
    isPinned: boolean;
    addedAt: string;
  } | null;
  item: V2ItemRow | null;
  publicItem: PublicItemProjection | null;
  edges: V2EdgeItem[];
}

export interface CollectionSectionGroup {
  name: string | null;
  items: CollectionItemEntry[];
}

export interface CollectionChildSummary extends CollectionRow {
  sections?: CollectionSectionGroup[];
}

export interface CollectionWithSections {
  collection: CollectionRow;
  owner: {
    id: string;
    username: string;
    displayName: string | null;
    avatarUrl: string | null;
    affiliateTags: Record<string, string> | null;
  } | null;
  isOwner: boolean;
  itemCount: number;
  sections: CollectionSectionGroup[];
  ancestors: Array<{ id: string; title: string; slug: string }>;
  children: CollectionChildSummary[];
}

export function generateUniqueCollectionSlug(
  db: Database.Database,
  ownerId: string,
  title: string
): string {
  const base =
    title
      .toLowerCase()
      .trim()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "") || "collection";

  let candidate = base;
  let counter = 1;
  const check = db.prepare(`SELECT 1 FROM collections WHERE owner_id = ? AND slug = ? LIMIT 1`);
  while (check.get(ownerId, candidate)) {
    counter++;
    candidate = `${base}-${counter}`;
  }
  return candidate;
}

export function refreshCollectionItemCount(db: Database.Database, collectionId: string): number {
  const members = resolveCollectionItemIds(db, collectionId);
  db.prepare(`UPDATE collections SET cached_item_count = ? WHERE id = ?`).run(
    members.length,
    collectionId
  );
  return members.length;
}

export function refreshOwnerCollectionCounts(db: Database.Database, ownerId: string): void {
  const cols = db
    .prepare(`SELECT id FROM collections WHERE owner_id = ?`)
    .all(ownerId) as Array<{ id: string }>;
  for (const col of cols) {
    refreshCollectionItemCount(db, col.id);
  }
}

export function createCollection(
  db: Database.Database,
  ownerId: string,
  input: CreateCollectionInput
): CollectionRow {
  const slug = input.slug?.trim()
    ? input.slug.trim()
    : generateUniqueCollectionSlug(db, ownerId, input.title);

  if (input.parentId) {
    const parent = db
      .prepare(`SELECT id, owner_id FROM collections WHERE id = ?`)
      .get(input.parentId) as { id: string; owner_id: string } | undefined;
    if (!parent || parent.owner_id !== ownerId) {
      throw new Error("FORBIDDEN: Invalid parent collection.");
    }
  }

  const querySpecJson = input.querySpec
    ? JSON.stringify(collectionQuerySpecSchema.parse(input.querySpec))
    : null;

  const id = crypto.randomUUID();
  db.prepare(
    `INSERT INTO collections (
      id, owner_id, parent_id, position_index, title, slug, description,
      default_layout, visibility, is_paywalled, access_price_cents,
      external_sync_target, query_spec_json, cached_item_count
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)`
  ).run(
    id,
    ownerId,
    input.parentId ?? null,
    input.positionIndex ?? 0,
    input.title.trim(),
    slug,
    input.description ?? null,
    input.defaultLayout ?? null,
    input.visibility ?? "PRIVATE",
    input.isPaywalled ? 1 : 0,
    input.accessPriceCents ?? null,
    input.externalSyncTarget ?? "NONE",
    querySpecJson
  );

  refreshCollectionItemCount(db, id);
  return db.prepare(`SELECT * FROM collections WHERE id = ?`).get(id) as CollectionRow;
}

export function updateCollection(
  db: Database.Database,
  collectionId: string,
  ownerId: string,
  patch: UpdateCollectionInput
): CollectionRow | null {
  const existing = db
    .prepare(`SELECT * FROM collections WHERE id = ? AND owner_id = ?`)
    .get(collectionId, ownerId) as CollectionRow | undefined;
  if (!existing) return null;

  if (patch.parentId !== undefined && patch.parentId !== null) {
    if (patch.parentId === collectionId) {
      throw new Error("INVALID_PARENT: Collection cannot be its own parent.");
    }
    // Check ancestor chain to reject cycles
    let cursor: string | null = patch.parentId;
    const seen = new Set<string>([collectionId]);
    while (cursor) {
      if (seen.has(cursor)) {
        throw new Error("INVALID_PARENT: Cycle detected in collection hierarchy.");
      }
      seen.add(cursor);
      const row = db
        .prepare(`SELECT parent_id, owner_id FROM collections WHERE id = ?`)
        .get(cursor) as { parent_id: string | null; owner_id: string } | undefined;
      if (!row || row.owner_id !== ownerId) {
        throw new Error("FORBIDDEN: Parent collection not owned by user.");
      }
      cursor = row.parent_id;
    }
  }

  const nextQuerySpec =
    patch.querySpec === undefined
      ? existing.query_spec_json
      : patch.querySpec === null
      ? null
      : JSON.stringify(collectionQuerySpecSchema.parse(patch.querySpec));

  db.prepare(
    `UPDATE collections SET
      title = ?,
      slug = ?,
      description = ?,
      parent_id = ?,
      position_index = ?,
      default_layout = ?,
      visibility = ?,
      is_paywalled = ?,
      access_price_cents = ?,
      query_spec_json = ?,
      updated_at = datetime('now')
    WHERE id = ? AND owner_id = ?`
  ).run(
    patch.title !== undefined ? patch.title.trim() : existing.title,
    patch.slug !== undefined ? patch.slug.trim() : existing.slug,
    patch.description !== undefined ? patch.description : existing.description,
    patch.parentId !== undefined ? patch.parentId : existing.parent_id,
    patch.positionIndex !== undefined ? patch.positionIndex : existing.position_index,
    patch.defaultLayout !== undefined ? patch.defaultLayout : existing.default_layout,
    patch.visibility !== undefined ? patch.visibility : existing.visibility,
    patch.isPaywalled !== undefined ? (patch.isPaywalled ? 1 : 0) : existing.is_paywalled,
    patch.accessPriceCents !== undefined ? patch.accessPriceCents : existing.access_price_cents,
    nextQuerySpec,
    collectionId,
    ownerId
  );

  refreshCollectionItemCount(db, collectionId);
  return db.prepare(`SELECT * FROM collections WHERE id = ?`).get(collectionId) as CollectionRow;
}

export function deleteCollection(
  db: Database.Database,
  collectionId: string,
  ownerId: string
): boolean {
  const res = db
    .prepare(`DELETE FROM collections WHERE id = ? AND owner_id = ?`)
    .run(collectionId, ownerId);
  return res.changes > 0;
}

export function getUserCollections(db: Database.Database, ownerId: string): CollectionRow[] {
  return db
    .prepare(
      `SELECT * FROM collections WHERE owner_id = ? ORDER BY position_index ASC, created_at ASC`
    )
    .all(ownerId) as CollectionRow[];
}

export function getCollectionTree(db: Database.Database, ownerId: string): CollectionTreeNode[] {
  const rows = getUserCollections(db, ownerId);
  const byId = new Map<string, CollectionTreeNode>();
  for (const r of rows) {
    byId.set(r.id, { ...r, children: [] });
  }
  const roots: CollectionTreeNode[] = [];
  for (const node of byId.values()) {
    if (node.parent_id && byId.has(node.parent_id)) {
      byId.get(node.parent_id)!.children.push(node);
    } else {
      roots.push(node);
    }
  }
  return roots;
}

export function reorderCollections(
  db: Database.Database,
  ownerId: string,
  updates: Array<{ id: string; parentId: string | null; positionIndex: number }>
): void {
  const stmt = db.prepare(
    `UPDATE collections SET parent_id = ?, position_index = ?, updated_at = datetime('now')
     WHERE id = ? AND owner_id = ?`
  );
  db.transaction(() => {
    for (const u of updates) {
      stmt.run(u.parentId, u.positionIndex, u.id, ownerId);
    }
  })();
}

export function addItemToCollection(
  db: Database.Database,
  collectionId: string,
  itemId: string,
  opts?: { sectionHeader?: string | null; curatorNote?: string | null; isPinned?: boolean }
): void {
  const maxPos = db
    .prepare(`SELECT coalesce(max(position_index), -1) AS m FROM collection_items WHERE collection_id = ?`)
    .get(collectionId) as { m: number };

  db.transaction(() => {
    db.prepare(
      `INSERT INTO collection_items (
        id, collection_id, item_id, membership_mode, position_index,
        section_header, curator_note, is_pinned
      ) VALUES (?, ?, ?, 'include', ?, ?, ?, ?)
      ON CONFLICT(collection_id, item_id) DO UPDATE SET
        membership_mode = 'include',
        section_header = COALESCE(excluded.section_header, collection_items.section_header),
        curator_note = COALESCE(excluded.curator_note, collection_items.curator_note),
        is_pinned = excluded.is_pinned`
    ).run(
      crypto.randomUUID(),
      collectionId,
      itemId,
      maxPos.m + 1,
      opts?.sectionHeader ?? null,
      opts?.curatorNote ?? null,
      opts?.isPinned ? 1 : 0
    );
    refreshCollectionItemCount(db, collectionId);
  })();
}

export function excludeItemFromCollection(
  db: Database.Database,
  collectionId: string,
  itemId: string
): void {
  db.transaction(() => {
    db.prepare(
      `INSERT INTO collection_items (
        id, collection_id, item_id, membership_mode, position_index
      ) VALUES (?, ?, ?, 'exclude', 0)
      ON CONFLICT(collection_id, item_id) DO UPDATE SET
        membership_mode = 'exclude'`
    ).run(crypto.randomUUID(), collectionId, itemId);
    refreshCollectionItemCount(db, collectionId);
  })();
}

export function removeItemFromCollection(
  db: Database.Database,
  collectionId: string,
  itemId: string
): boolean {
  return db.transaction(() => {
    const res = db
      .prepare(`DELETE FROM collection_items WHERE collection_id = ? AND item_id = ?`)
      .run(collectionId, itemId);
    if (res.changes > 0) {
      refreshCollectionItemCount(db, collectionId);
    }
    return res.changes > 0;
  })();
}

export function toggleItemInCollections(
  db: Database.Database,
  ownerId: string,
  itemId: string,
  targetCollectionIds: string[]
): void {
  const ownerCols = new Set(
    (
      db.prepare(`SELECT id FROM collections WHERE owner_id = ?`).all(ownerId) as Array<{
        id: string;
      }>
    ).map((c) => c.id)
  );
  const validTargets = new Set(targetCollectionIds.filter((id) => ownerCols.has(id)));

  db.transaction(() => {
    const existingRows = db
      .prepare(
        `SELECT ci.collection_id, ci.membership_mode
         FROM collection_items ci
         JOIN collections c ON c.id = ci.collection_id
         WHERE ci.item_id = ? AND c.owner_id = ?`
      )
      .all(itemId, ownerId) as Array<{ collection_id: string; membership_mode: string }>;

    const affected = new Set<string>();
    for (const row of existingRows) {
      if (row.membership_mode === "include" && !validTargets.has(row.collection_id)) {
        db.prepare(`DELETE FROM collection_items WHERE collection_id = ? AND item_id = ?`).run(
          row.collection_id,
          itemId
        );
        affected.add(row.collection_id);
      }
    }
    for (const targetId of validTargets) {
      const existing = existingRows.find((r) => r.collection_id === targetId);
      if (!existing || existing.membership_mode !== "include") {
        addItemToCollection(db, targetId, itemId);
        affected.add(targetId);
      }
    }
    for (const colId of affected) {
      refreshCollectionItemCount(db, colId);
    }
  })();
}

export function reorderCollectionItems(
  db: Database.Database,
  collectionId: string,
  orderedItemIds: string[]
): void {
  const stmt = db.prepare(
    `UPDATE collection_items SET position_index = ? WHERE collection_id = ? AND item_id = ?`
  );
  db.transaction(() => {
    orderedItemIds.forEach((itemId, idx) => {
      stmt.run(idx, collectionId, itemId);
    });
  })();
}

export function getItemCollectionMemberships(
  db: Database.Database,
  ownerId: string,
  itemId: string
): CollectionMembershipSummary[] {
  const cols = getUserCollections(db, ownerId);
  const ciRows = db
    .prepare(`SELECT collection_id, membership_mode FROM collection_items WHERE item_id = ?`)
    .all(itemId) as Array<{ collection_id: string; membership_mode: string }>;
  const ciMap = new Map(ciRows.map((r) => [r.collection_id, r.membership_mode]));

  return cols.map((col) => {
    const mode = ciMap.get(col.id);
    const isManualMember = mode === "include";
    const isExcluded = mode === "exclude";
    let isDynamicMatched = false;

    if (col.query_spec_json && !isExcluded) {
      const spec = collectionQuerySpecSchema.parse(JSON.parse(col.query_spec_json));
      const { whereSql, params } = buildCollectionQuerySql(ownerId, spec);
      const hit = db
        .prepare(`SELECT 1 FROM items i WHERE i.id = ? AND (${whereSql}) LIMIT 1`)
        .get(itemId, ...params);
      isDynamicMatched = Boolean(hit);
    }

    return {
      id: col.id,
      title: col.title,
      slug: col.slug,
      parentId: col.parent_id,
      positionIndex: col.position_index,
      visibility: col.visibility,
      itemCount: col.cached_item_count,
      hasQuerySpec: Boolean(col.query_spec_json),
      isMember: isManualMember || (isDynamicMatched && !isExcluded),
      isManualMember,
      isDynamicMatched,
      isExcluded,
    };
  });
}

function getCollectionAncestors(
  db: Database.Database,
  collection: CollectionRow,
  isOwner: boolean
): Array<{ id: string; title: string; slug: string }> {
  const ancestors: Array<{ id: string; title: string; slug: string }> = [];
  let cursor = collection.parent_id;
  const seen = new Set<string>([collection.id]);

  while (cursor && !seen.has(cursor)) {
    seen.add(cursor);
    const parent = db.prepare(`SELECT id, title, slug, parent_id, visibility FROM collections WHERE id = ?`).get(cursor) as
      | { id: string; title: string; slug: string; parent_id: string | null; visibility: Visibility }
      | undefined;
    if (!parent) break;
    if (isOwner || parent.visibility !== "PRIVATE") {
      ancestors.unshift({ id: parent.id, title: parent.title, slug: parent.slug });
    }
    cursor = parent.parent_id;
  }

  return ancestors;
}

function buildCollectionSections(
  db: Database.Database,
  collection: CollectionRow,
  isOwner: boolean
): CollectionSectionGroup[] {
  const manualRows = db
    .prepare(
      `SELECT ci.id, ci.item_id, ci.membership_mode, ci.position_index,
              ci.section_header, ci.curator_note, ci.is_pinned, ci.added_at
       FROM collection_items ci
       JOIN items i ON i.id = ci.item_id
       WHERE ci.collection_id = ? AND i.archived_at IS NULL
       ORDER BY ci.is_pinned DESC, ci.position_index ASC, ci.added_at DESC`
    )
    .all(collection.id) as Array<{
    id: string;
    item_id: string;
    membership_mode: string;
    position_index: number;
    section_header: string | null;
    curator_note: string | null;
    is_pinned: number;
    added_at: string;
  }>;

  const manualMetaByItemId = new Map<string, typeof manualRows[number]>();
  for (const r of manualRows) {
    if (r.membership_mode === "include") manualMetaByItemId.set(r.item_id, r);
  }

  const orderedMembers = resolveCollectionItemIds(db, collection.id);
  if (orderedMembers.length === 0) return [];

  const itemIds = orderedMembers.map((m) => m.itemId);
  const itemById = new Map<string, V2ItemRow>();
  const CHUNK_SIZE = 400;
  for (let i = 0; i < itemIds.length; i += CHUNK_SIZE) {
    const chunk = itemIds.slice(i, i + CHUNK_SIZE);
    const placeholders = chunk.map(() => "?").join(",");
    const rows = db
      .prepare(`SELECT * FROM items WHERE id IN (${placeholders}) AND archived_at IS NULL`)
      .all(...chunk) as V2ItemRow[];
    for (const r of rows) itemById.set(r.id, r);
  }

  const edgesMap = getConnectedItemsMap(db, itemIds, {
    sanitizeForPublic: !isOwner,
  });

  const sectionsMap = new Map<string, CollectionItemEntry[]>();
  for (const member of orderedMembers) {
    const item = itemById.get(member.itemId);
    if (!item) continue;
    if (!isOwner && isHardSealed(item)) continue;

    const meta = manualMetaByItemId.get(item.id);
    const sectionKey = meta?.section_header ?? "__unsectioned__";
    const bucket = sectionsMap.get(sectionKey) ?? [];

    const publicItem = !isOwner ? projectItemForPublic(db, item, meta?.curator_note ?? null) : null;
    if (!isOwner && !publicItem) continue;

    bucket.push({
      membership: meta
        ? {
            id: meta.id,
            positionIndex: meta.position_index,
            sectionHeader: meta.section_header,
            curatorNote: meta.curator_note,
            isPinned: meta.is_pinned === 1,
            addedAt: meta.added_at,
          }
        : null,
      item: isOwner ? item : null,
      publicItem,
      edges: edgesMap.get(item.id) ?? [],
    });
    sectionsMap.set(sectionKey, bucket);
  }

  const sections: CollectionSectionGroup[] = [];
  if (sectionsMap.has("__unsectioned__")) {
    sections.push({ name: null, items: sectionsMap.get("__unsectioned__")! });
    sectionsMap.delete("__unsectioned__");
  }
  for (const [name, items] of sectionsMap.entries()) {
    sections.push({ name, items });
  }
  return sections;
}

export function getCollectionBySlugWithItems(
  db: Database.Database,
  slug: string,
  viewerUserId?: string | null,
  includeNestedChildren = true
): CollectionWithSections | null {
  const collection = db
    .prepare(`SELECT * FROM collections WHERE slug = ? LIMIT 1`)
    .get(slug) as CollectionRow | undefined;
  if (!collection) return null;

  const isOwner = Boolean(viewerUserId && viewerUserId === collection.owner_id);
  if (collection.visibility === "PRIVATE" && !isOwner) {
    throw new Error("FORBIDDEN: Private collection");
  }

  if (collection.is_paywalled === 1 && !isOwner) {
    let hasAccess = false;
    if (viewerUserId) {
      const paid = db
        .prepare(
          `SELECT 1 FROM checkout_sessions
           WHERE board_id = ? AND buyer_user_id = ? AND status = 'COMPLETED'
           LIMIT 1`
        )
        .get(collection.id, viewerUserId);
      hasAccess = Boolean(paid);
    }
    if (!hasAccess) {
      throw new Error("PAYWALL_REQUIRED: Collection access requires purchase");
    }
  }

  const ownerRow = db
    .prepare(
      `SELECT id, username, display_name, avatar_url, affiliate_tags
       FROM users WHERE id = ? LIMIT 1`
    )
    .get(collection.owner_id) as
    | {
        id: string;
        username: string;
        display_name: string | null;
        avatar_url: string | null;
        affiliate_tags: string | null;
      }
    | undefined;

  let affiliateTags: Record<string, string> | null = null;
  if (ownerRow?.affiliate_tags) {
    try {
      affiliateTags = JSON.parse(ownerRow.affiliate_tags);
    } catch {
      affiliateTags = null;
    }
  }

  const sections = buildCollectionSections(db, collection, isOwner);
  const itemCount = sections.reduce((acc, s) => acc + s.items.length, 0);
  const ancestors = getCollectionAncestors(db, collection, isOwner);

  const children: CollectionChildSummary[] = [];
  if (includeNestedChildren) {
    const childRows = db
      .prepare(
        `SELECT * FROM collections
         WHERE parent_id = ?
         ORDER BY position_index ASC, created_at ASC`
      )
      .all(collection.id) as CollectionRow[];
    for (const child of childRows) {
      if (!isOwner && child.visibility === "PRIVATE") continue;
      if (!isOwner && child.is_paywalled === 1) continue;
      children.push({
        ...child,
        sections: buildCollectionSections(db, child, isOwner),
      });
    }
  }

  return {
    collection,
    owner: ownerRow
      ? {
          id: ownerRow.id,
          username: ownerRow.username,
          displayName: ownerRow.display_name,
          avatarUrl: ownerRow.avatar_url,
          affiliateTags,
        }
      : null,
    isOwner,
    itemCount,
    sections,
    ancestors,
    children,
  };
}
