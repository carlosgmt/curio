import type Database from "better-sqlite3";
import { createItem, getItemDetails } from "@/lib/v2/items/service";
import { createEdge, deleteEdge, getConnectedItems } from "@/lib/v2/edges/service";

export interface KitSummary {
  id: string;
  title: string;
  summary: string | null;
  primaryDomain: string | null;
  memberCount: number;
  members: Array<{ id: string; title: string; kind: string; heroImageUrl: string | null }>;
}

export function handleListV2Kits(
  db: Database.Database,
  ownerId: string
): { kits: KitSummary[] } {
  const rows = db
    .prepare(
      `SELECT id, title, summary, primary_domain
       FROM items
       WHERE owner_id = ? AND kind = 'kit' AND archived_at IS NULL
       ORDER BY updated_at DESC, created_at DESC`
    )
    .all(ownerId) as Array<{
      id: string;
      title: string;
      summary: string | null;
      primary_domain: string | null;
    }>;

  const kits: KitSummary[] = rows.map((row) => {
    const edges = getConnectedItems(db, row.id).filter(
      (e) => e.relationType === "PART_OF" && e.direction === "incoming"
    );
    return {
      id: row.id,
      title: row.title,
      summary: row.summary,
      primaryDomain: row.primary_domain,
      memberCount: edges.length,
      members: edges.map((e) => ({
        id: e.item.id,
        title: e.item.title,
        kind: e.item.kind,
        heroImageUrl: e.item.heroImageUrl,
      })),
    };
  });

  return { kits };
}

export function handleCreateV2Kit(
  db: Database.Database,
  ownerId: string,
  input: {
    title: string;
    summary?: string | null;
    primaryDomain?: string | null;
    memberItemIds?: string[];
  }
): { kit: KitSummary } {
  const title = input.title.trim();
  if (!title) {
    throw new Error("INVALID_INPUT: Kit title is required.");
  }

  const created = createItem(db, {
    ownerId,
    kind: "kit",
    subtype: "kit",
    silhouette: "product_card",
    title,
    summary: input.summary?.trim() || null,
    primaryDomain: input.primaryDomain?.trim() || null,
    domains: input.primaryDomain?.trim() ? [input.primaryDomain.trim()] : [],
    stance: "owned",
  });

  const memberIds = Array.from(new Set((input.memberItemIds ?? []).map((s) => s.trim()).filter(Boolean)));
  for (const memberId of memberIds) {
    if (memberId === created.item.id) continue;
    const member = getItemDetails(db, memberId);
    if (!member || member.item.owner_id !== ownerId) continue;
    createEdge(db, {
      ownerId,
      fromItemId: memberId,
      toItemId: created.item.id,
      relationType: "PART_OF",
      origin: "manual",
      sourceSystem: "kits",
    });
  }

  const listed = handleListV2Kits(db, ownerId).kits.find((k) => k.id === created.item.id);
  return {
    kit: listed ?? {
      id: created.item.id,
      title: created.item.title,
      summary: created.item.summary,
      primaryDomain: created.item.primary_domain,
      memberCount: 0,
      members: [],
    },
  };
}

export function handleAddKitMember(
  db: Database.Database,
  ownerId: string,
  kitId: string,
  memberItemId: string
): { kit: KitSummary } {
  const kit = getItemDetails(db, kitId);
  if (!kit || kit.item.owner_id !== ownerId || kit.item.kind !== "kit") {
    throw new Error("NOT_FOUND: Kit not found.");
  }
  const member = getItemDetails(db, memberItemId);
  if (!member || member.item.owner_id !== ownerId) {
    throw new Error("NOT_FOUND: Member item not found.");
  }
  if (kitId !== memberItemId) {
    createEdge(db, {
      ownerId,
      fromItemId: memberItemId,
      toItemId: kitId,
      relationType: "PART_OF",
      origin: "manual",
      sourceSystem: "kits",
    });
  }
  const updated = handleListV2Kits(db, ownerId).kits.find((k) => k.id === kitId)!;
  return { kit: updated };
}

export function handleRemoveKitMember(
  db: Database.Database,
  ownerId: string,
  kitId: string,
  memberItemId: string
): { removed: boolean } {
  const edge = db
    .prepare(
      `SELECT id FROM item_edges
       WHERE owner_id = ? AND from_item_id = ? AND to_item_id = ? AND relation_type = 'PART_OF'
       LIMIT 1`
    )
    .get(ownerId, memberItemId, kitId) as { id: string } | undefined;

  if (!edge) return { removed: false };
  deleteEdge(db, edge.id, ownerId);
  return { removed: true };
}
