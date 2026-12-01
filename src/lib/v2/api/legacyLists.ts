import type Database from "better-sqlite3";
import { isHardSealed, projectItemForPublic } from "@/db/v2/visibility";
import type { HandlerResponse } from "@/lib/v2/api/items";
import {
  addItemToCollection,
  getCollectionBySlugWithItems,
  getItemCollectionMemberships,
  getUserCollections,
  refreshCollectionItemCount,
  removeItemFromCollection,
  reorderCollections,
} from "@/lib/v2/collections/service";
import { createEdge, deleteEdge, getConnectedItems } from "@/lib/v2/edges/service";
import { createItem } from "@/lib/v2/items/service";
import { mapV2EdgeToLegacyConnectedItem } from "@/lib/v2/projection/legacyCard";
import { toLegacySmartList } from "@/lib/v2/projection/legacyViews";

export function mapLegacyConnectionTypeToV2(legacyType: string): string {
  switch (legacyType) {
    case "WORN_ON":
      return "WORN_IN";
    case "PAIRED_WITH":
      return "PAIRS_WITH";
    case "COMPLEMENTARY_TO":
      return "USED_WITH";
    case "MATERIAL_VARIANT":
      return "VARIANT_OF";
    case "EVOLUTION_OF":
      return "REPLACED_BY";
    case "DERIVATION_OF":
      return "ABOUT";
    case "SOUNDTRACK_TO":
    case "CONSUMED_AT":
    case "COUNTERPOINT_TO":
    case "INSPIRED_BY":
      return legacyType;
    default:
      return "PAIRS_WITH";
  }
}

export function handleV2LegacyConnectionsGet(
  db: Database.Database,
  userId: string,
  saveId: string
): HandlerResponse {
  const row = db
    .prepare(`SELECT id, owner_id FROM items WHERE id = ? AND archived_at IS NULL`)
    .get(saveId) as { id: string; owner_id: string } | undefined;
  if (!row) {
    return { status: 404, body: { error: "Save not found" } };
  }
  if (row.owner_id !== userId) {
    return { status: 403, body: { error: "Forbidden: Not your save" } };
  }
  const edges = getConnectedItems(db, saveId, { includeInferred: false });
  return {
    status: 200,
    body: {
      connections: edges.map(mapV2EdgeToLegacyConnectedItem),
    },
  };
}

export function handleV2LegacyConnectionsPost(
  db: Database.Database,
  userId: string,
  input: {
    sourceSaveId: string;
    targetSaveId: string;
    connectionType: string;
    contextNote?: string;
  }
): HandlerResponse {
  try {
    const edge = createEdge(db, {
      ownerId: userId,
      fromItemId: input.sourceSaveId,
      toItemId: input.targetSaveId,
      relationType: mapLegacyConnectionTypeToV2(input.connectionType),
      origin: "manual",
      note: input.contextNote ?? null,
    });
    return {
      status: 201,
      body: {
        success: true,
        connection: {
          id: edge.id,
          userId: edge.owner_id,
          sourceSaveId: edge.from_item_id,
          targetSaveId: edge.to_item_id,
          connectionType: input.connectionType,
          relationType: edge.relation_type,
          contextNote: edge.note,
          confidence: edge.confidence,
          weight: edge.weight,
          createdAt: edge.created_at,
        },
      },
    };
  } catch (error: unknown) {
    const msg = error instanceof Error ? error.message : String(error);
    if (msg.startsWith("NOT_FOUND:")) return { status: 404, body: { error: msg } };
    if (msg.startsWith("FORBIDDEN:")) return { status: 403, body: { error: msg } };
    if (msg.includes("Cannot connect") || msg.includes("different")) {
      return { status: 400, body: { error: msg } };
    }
    return { status: 500, body: { error: msg } };
  }
}

export function handleV2LegacyConnectionsDelete(
  db: Database.Database,
  userId: string,
  connectionId: string
): HandlerResponse {
  const deleted = deleteEdge(db, connectionId, userId);
  return { status: 200, body: { success: true, deleted } };
}

function findCollectionBySlugOrId(
  db: Database.Database,
  slugOrId: string,
  ownerId?: string
): { id: string; owner_id: string; slug: string } | undefined {
  if (ownerId) {
    return db
      .prepare(
        `SELECT id, owner_id, slug FROM collections
         WHERE owner_id = ? AND (slug = ? OR id = ?)
         LIMIT 1`
      )
      .get(ownerId, slugOrId, slugOrId) as
      | { id: string; owner_id: string; slug: string }
      | undefined;
  }
  return db
    .prepare(`SELECT id, owner_id, slug FROM collections WHERE slug = ? OR id = ? LIMIT 1`)
    .get(slugOrId, slugOrId) as { id: string; owner_id: string; slug: string } | undefined;
}

export function handleV2ListItemsPost(
  db: Database.Database,
  userId: string,
  slug: string,
  input: {
    saveId: string;
    sectionHeader?: string | null;
    curatorNote?: string | null;
    isPinned?: boolean;
    positionIndex?: number;
  }
): HandlerResponse {
  const col = findCollectionBySlugOrId(db, slug);
  if (!col) return { status: 404, body: { error: "List not found" } };
  if (col.owner_id !== userId) {
    return { status: 403, body: { error: "Unauthorized to edit this list" } };
  }
  const itemExists = db
    .prepare(`SELECT 1 FROM items WHERE id = ? AND owner_id = ? AND archived_at IS NULL LIMIT 1`)
    .get(input.saveId, userId);
  if (!itemExists) {
    return { status: 404, body: { error: "Save not found" } };
  }

  addItemToCollection(db, col.id, input.saveId, {
    sectionHeader: input.sectionHeader,
    curatorNote: input.curatorNote,
    isPinned: input.isPinned,
  });

  if (typeof input.positionIndex === "number") {
    db.prepare(
      `UPDATE collection_items SET position_index = ? WHERE collection_id = ? AND item_id = ?`
    ).run(input.positionIndex, col.id, input.saveId);
  }

  const row = db
    .prepare(`SELECT * FROM collection_items WHERE collection_id = ? AND item_id = ? LIMIT 1`)
    .get(col.id, input.saveId) as Record<string, unknown> | undefined;

  return { status: 201, body: { success: true, item: row ?? null } };
}

export function handleV2ListItemsDelete(
  db: Database.Database,
  userId: string,
  slug: string,
  saveId: string
): HandlerResponse {
  const col = findCollectionBySlugOrId(db, slug);
  if (!col) return { status: 404, body: { error: "List not found" } };
  if (col.owner_id !== userId) {
    return { status: 403, body: { error: "Unauthorized to edit this list" } };
  }
  const removed = removeItemFromCollection(db, col.id, saveId);
  return { status: 200, body: { success: true, removed } };
}

export function handleV2ListItemsReorderPut(
  db: Database.Database,
  userId: string,
  slug: string,
  itemsOrder: Array<{
    saveId: string;
    positionIndex: number;
    sectionHeader?: string | null;
  }>
): HandlerResponse {
  const col = findCollectionBySlugOrId(db, slug);
  if (!col) return { status: 404, body: { error: "List not found" } };
  if (col.owner_id !== userId) {
    return { status: 403, body: { error: "Unauthorized to reorder this list" } };
  }

  const withSectionStmt = db.prepare(
    `UPDATE collection_items SET position_index = ?, section_header = ? WHERE collection_id = ? AND item_id = ?`
  );
  const posOnlyStmt = db.prepare(
    `UPDATE collection_items SET position_index = ? WHERE collection_id = ? AND item_id = ?`
  );

  db.transaction(() => {
    for (const row of itemsOrder) {
      if (row.sectionHeader !== undefined) {
        withSectionStmt.run(row.positionIndex, row.sectionHeader, col.id, row.saveId);
      } else {
        posOnlyStmt.run(row.positionIndex, col.id, row.saveId);
      }
    }
    refreshCollectionItemCount(db, col.id);
  })();

  return { status: 200, body: { success: true } };
}

export function handleV2ListClonePost(
  db: Database.Database,
  visitorUserId: string,
  slug: string
): HandlerResponse {
  const data = getCollectionBySlugWithItems(db, slug, visitorUserId);
  if (!data) {
    return { status: 404, body: { success: false, error: "List not found" } };
  }

  const col = data.collection;
  if (col.visibility === "PRIVATE" && col.owner_id !== visitorUserId) {
    return {
      status: 403,
      body: { success: false, error: "Access denied: List is private" },
    };
  }

  if (col.is_paywalled === 1 && col.owner_id !== visitorUserId) {
    const paid = db
      .prepare(
        `SELECT id FROM checkout_sessions
         WHERE board_id = ? AND buyer_user_id = ? AND status = 'COMPLETED'
         LIMIT 1`
      )
      .get(col.id, visitorUserId);
    if (!paid) {
      return {
        status: 402,
        body: {
          success: false,
          error: "Payment required before cloning paywalled list",
        },
      };
    }
  }

  const clonedSaveIds: string[] = [];
  for (const section of data.sections) {
    for (const entry of section.items) {
      if (entry.item && isHardSealed(entry.item)) continue;
      const pub =
        entry.publicItem ??
        (entry.item ? projectItemForPublic(db, entry.item, entry.membership?.curatorNote ?? null) : null);
      if (!pub) continue;

      const created = createItem(db, {
        ownerId: visitorUserId,
        kind: pub.kind,
        subtype: pub.subtype,
        silhouette: pub.silhouette,
        title: pub.title,
        subtitle: pub.subtitle,
        summary: pub.summary,
        brandOrCreator: pub.brandOrCreator,
        model: pub.model,
        year: pub.year,
        primaryDomain: pub.primaryDomain,
        heroImageUrl: pub.heroImageUrl,
        canonicalUrl: pub.canonicalUrl,
        stance: "saved_ref",
        visibility: "PRIVATE",
        isEncrypted: false,
        personalNotes: `Cloned from @${col.slug} on ${new Date().toLocaleDateString()}`,
        facets: pub.facets,
        offers: pub.offers.map((o) => ({
          merchantSlug: o.merchantSlug,
          merchantName: o.merchantName,
          offerUrl: o.offerUrl,
          priceCents: o.priceCents,
          currency: o.currency,
          inStock: o.inStock,
          isPreferred: o.isPreferred,
        })),
      });
      clonedSaveIds.push(created.item.id);
    }
  }

  return {
    status: 200,
    body: {
      success: true,
      clonedCount: clonedSaveIds.length,
      boardTitle: col.title,
      clonedSaveIds,
    },
  };
}

export function handleV2ListMembershipsGet(
  db: Database.Database,
  userId: string,
  saveId: string | null
): HandlerResponse {
  if (saveId) {
    const boards = getItemCollectionMemberships(db, userId, saveId).map((m) => ({
      ...m,
      boardId: m.id,
    }));
    return { status: 200, body: { boards, memberships: boards } };
  }
  const cols = getUserCollections(db, userId);
  const boards = cols.map((c) => ({
    ...toLegacySmartList(c),
    id: c.id,
    boardId: c.id,
    title: c.title,
    slug: c.slug,
    parentId: c.parent_id,
    positionIndex: c.position_index,
    visibility: c.visibility,
    itemCount: c.cached_item_count,
    hasQuerySpec: Boolean(c.query_spec_json),
    isMember: false,
    isManualMember: false,
    isDynamicMatched: false,
    isExcluded: false,
  }));
  return { status: 200, body: { boards, memberships: boards } };
}

export function handleV2ListsReorderPost(
  db: Database.Database,
  userId: string,
  parentId: string | null,
  orderedIds: string[]
): HandlerResponse {
  if (orderedIds.length === 0) {
    return { status: 200, body: { success: true } };
  }
  const placeholders = orderedIds.map(() => "?").join(",");
  const owned = db
    .prepare(`SELECT id FROM collections WHERE owner_id = ? AND id IN (${placeholders})`)
    .all(userId, ...orderedIds) as Array<{ id: string }>;
  if (owned.length !== orderedIds.length) {
    return {
      status: 403,
      body: { error: "FORBIDDEN: One or more boards are not owned by user" },
    };
  }
  reorderCollections(
    db,
    userId,
    orderedIds.map((id, idx) => ({
      id,
      parentId: parentId || null,
      positionIndex: idx,
    }))
  );
  return { status: 200, body: { success: true } };
}

export function handleV2PublicListsGet(db: Database.Database): HandlerResponse {
  const lists = db
    .prepare(
      `SELECT
        c.id,
        c.title,
        c.slug,
        c.description,
        c.created_at AS createdAt,
        u.username AS ownerUsername,
        u.display_name AS ownerDisplayName,
        c.cached_item_count AS itemCount
       FROM collections c
       LEFT JOIN users u ON u.id = c.owner_id
       WHERE c.visibility = 'PUBLIC'
       ORDER BY c.created_at DESC
       LIMIT 6`
    )
    .all() as Array<Record<string, unknown>>;

  return { status: 200, body: { success: true, lists } };
}
