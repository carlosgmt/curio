import type Database from "better-sqlite3";
import type { HandlerResponse } from "@/lib/v2/api/items";
import { addItemToCollection } from "@/lib/v2/collections/service";
import { deleteItem, updateItem } from "@/lib/v2/items/service";

export type V2BulkSavePayload =
  | {
      action: "add_to_board";
      saveIds: string[];
      boardId: string;
    }
  | {
      action: "wishlist";
      saveIds: string[];
      wishlist: boolean;
    }
  | {
      action: "add_tag";
      saveIds: string[];
      tag: string;
    }
  | {
      action: "delete";
      saveIds: string[];
    };

export function handleV2BulkSaves(
  db: Database.Database,
  ownerId: string,
  payload: V2BulkSavePayload
): HandlerResponse {
  if (payload.saveIds.length === 0) {
    return { status: 404, body: { error: "No matching owned saves found" } };
  }

  const placeholders = payload.saveIds.map(() => "?").join(",");
  const ownedRows = db
    .prepare(
      `SELECT id, stance FROM items
       WHERE owner_id = ? AND archived_at IS NULL AND id IN (${placeholders})`
    )
    .all(ownerId, ...payload.saveIds) as Array<{ id: string; stance: string }>;

  if (ownedRows.length === 0) {
    return { status: 404, body: { error: "No matching owned saves found" } };
  }

  const ownedIds = ownedRows.map((r) => r.id);

  switch (payload.action) {
    case "add_to_board": {
      const targetBoard = db
        .prepare(`SELECT id FROM collections WHERE id = ? AND owner_id = ? LIMIT 1`)
        .get(payload.boardId, ownerId) as { id: string } | undefined;

      if (!targetBoard) {
        return { status: 404, body: { error: "Target board not found" } };
      }

      const existingRows = db
        .prepare(
          `SELECT item_id FROM collection_items
           WHERE collection_id = ? AND membership_mode = 'include'`
        )
        .all(targetBoard.id) as Array<{ item_id: string }>;

      const existingSet = new Set(existingRows.map((r) => r.item_id));
      let added = 0;

      for (const itemId of ownedIds) {
        if (existingSet.has(itemId)) continue;
        addItemToCollection(db, targetBoard.id, itemId);
        existingSet.add(itemId);
        added++;
      }

      return { status: 200, body: { success: true, affected: added } };
    }

    case "wishlist": {
      let updatedCount = 0;
      for (const row of ownedRows) {
        if (payload.wishlist) {
          if (row.stance !== "wishlist") {
            updateItem(db, row.id, ownerId, { stance: "wishlist" });
            updatedCount++;
          }
        } else if (row.stance === "wishlist") {
          updateItem(db, row.id, ownerId, { stance: "saved_ref" });
          updatedCount++;
        }
      }

      return { status: 200, body: { success: true, affected: updatedCount } };
    }

    case "add_tag": {
      const cleanTag = payload.tag.replace(/^#+/, "").trim();
      const selectTags = db.prepare(`SELECT tag FROM item_tags WHERE item_id = ?`);
      let updatedCount = 0;

      for (const row of ownedRows) {
        const tagRows = selectTags.all(row.id) as Array<{ tag: string }>;
        const existingTags = tagRows.map((t) => t.tag);
        const hasTag = existingTags.some(
          (t) => t.toLowerCase() === cleanTag.toLowerCase()
        );
        if (hasTag) continue;
        updateItem(db, row.id, ownerId, { tags: [...existingTags, cleanTag] });
        updatedCount++;
      }

      return { status: 200, body: { success: true, affected: updatedCount } };
    }

    case "delete": {
      let deleted = 0;
      for (const itemId of ownedIds) {
        if (deleteItem(db, itemId, ownerId)) {
          deleted++;
        }
      }
      return { status: 200, body: { success: true, affected: deleted } };
    }
  }
}
