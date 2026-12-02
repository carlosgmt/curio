import { afterEach, describe, expect, it } from "bun:test";
import Database from "better-sqlite3";
import { applyV2Schema } from "@/db/v2/ddl";
import { seedV2Defaults } from "@/db/v2/seeds";
import { handleV2BulkSaves } from "@/lib/v2/api/bulk";
import {
  createCollection,
  getCollectionBySlugWithItems,
} from "@/lib/v2/collections/service";
import { createItem, getItemDetails } from "@/lib/v2/items/service";

const openDbs: Database.Database[] = [];

function setupTestDb() {
  const db = new Database(":memory:");
  openDbs.push(db);
  applyV2Schema(db, { isMemory: true });
  seedV2Defaults(db);

  const ownerId = "owner-bulk";
  const otherId = "other-bulk";
  db.prepare(`INSERT INTO users (id, email, username) VALUES (?, ?, ?)`).run(
    ownerId,
    "bulk@test.local",
    "bulkuser"
  );
  db.prepare(`INSERT INTO users (id, email, username) VALUES (?, ?, ?)`).run(
    otherId,
    "other@test.local",
    "otherbulk"
  );

  return { db, ownerId, otherId };
}

afterEach(() => {
  while (openDbs.length > 0) {
    const db = openDbs.pop();
    try {
      db?.close();
    } catch {
      // ignore
    }
  }
});

describe("handleV2BulkSaves", () => {
  it("adds items to a board idempotently without duplicating existing memberships", () => {
    const { db, ownerId } = setupTestDb();
    const itemA = createItem(db, {
      ownerId,
      kind: "book",
      title: "The Timeless Way of Building",
      stance: "saved_ref",
    });
    const itemB = createItem(db, {
      ownerId,
      kind: "book",
      title: "A Pattern Language",
      stance: "owned",
    });
    const board = createCollection(db, ownerId, {
      title: "Architecture",
      visibility: "PRIVATE",
    });

    const first = handleV2BulkSaves(db, ownerId, {
      action: "add_to_board",
      saveIds: [itemA.item.id, itemB.item.id],
      boardId: board.id,
    });
    expect(first.status).toBe(200);
    expect(first.body).toEqual({ success: true, affected: 2 });

    const second = handleV2BulkSaves(db, ownerId, {
      action: "add_to_board",
      saveIds: [itemA.item.id, itemB.item.id],
      boardId: board.id,
    });
    expect(second.status).toBe(200);
    expect(second.body).toEqual({ success: true, affected: 0 });
  });

  it("toggles wishlist stance while preserving owned stance when clearing wishlist", () => {
    const { db, ownerId } = setupTestDb();
    const savedRef = createItem(db, {
      ownerId,
      kind: "product",
      title: "Braun ET66",
      stance: "saved_ref",
    });
    const ownedItem = createItem(db, {
      ownerId,
      kind: "product",
      title: "Braun AB1",
      stance: "owned",
    });

    const markWish = handleV2BulkSaves(db, ownerId, {
      action: "wishlist",
      saveIds: [savedRef.item.id],
      wishlist: true,
    });
    expect(markWish.status).toBe(200);
    expect(markWish.body.affected).toBe(1);
    expect(getItemDetails(db, savedRef.item.id)?.item.stance).toBe("wishlist");

    const clearWish = handleV2BulkSaves(db, ownerId, {
      action: "wishlist",
      saveIds: [savedRef.item.id, ownedItem.item.id],
      wishlist: false,
    });
    expect(clearWish.status).toBe(200);
    expect(clearWish.body.affected).toBe(1);
    expect(getItemDetails(db, savedRef.item.id)?.item.stance).toBe("saved_ref");
    expect(getItemDetails(db, ownedItem.item.id)?.item.stance).toBe("owned");
  });

  it("adds normalized tags case-insensitively without duplicates", () => {
    const { db, ownerId } = setupTestDb();
    const item = createItem(db, {
      ownerId,
      kind: "place",
      title: "Bar Los Diamantes",
      tags: ["Granada"],
    });
    const item2 = createItem(db, {
      ownerId,
      kind: "place",
      title: "Bodegas Castañeda",
    });

    const res = handleV2BulkSaves(db, ownerId, {
      action: "add_tag",
      saveIds: [item.item.id, item2.item.id],
      tag: "#granada",
    });
    expect(res.status).toBe(200);
    expect(res.body.affected).toBe(1);
    expect(getItemDetails(db, item.item.id)?.tags.map((t) => t.tag)).toEqual(["Granada"]);
    expect(getItemDetails(db, item2.item.id)?.tags.map((t) => t.tag)).toEqual(["granada"]);
  });

  it("deletes items, refreshes collection counts, and enforces cross-user ownership", () => {
    const { db, ownerId, otherId } = setupTestDb();
    const otherItem = createItem(db, {
      ownerId: otherId,
      kind: "book",
      title: "Private Other Item",
    });

    const forbiddenRes = handleV2BulkSaves(db, ownerId, {
      action: "delete",
      saveIds: [otherItem.item.id],
    });
    expect(forbiddenRes.status).toBe(404);
    expect(getItemDetails(db, otherItem.item.id)).not.toBeNull();

    const ownedItem = createItem(db, {
      ownerId,
      kind: "book",
      title: "Owned Book",
    });
    const board = createCollection(db, ownerId, {
      title: "Reads",
      visibility: "PRIVATE",
    });
    handleV2BulkSaves(db, ownerId, {
      action: "add_to_board",
      saveIds: [ownedItem.item.id],
      boardId: board.id,
    });

    const deletedRes = handleV2BulkSaves(db, ownerId, {
      action: "delete",
      saveIds: [ownedItem.item.id, otherItem.item.id],
    });
    expect(deletedRes.status).toBe(200);
    expect(deletedRes.body).toEqual({ success: true, affected: 1 });
    expect(getItemDetails(db, ownedItem.item.id)).toBeNull();
    expect(getItemDetails(db, otherItem.item.id)).not.toBeNull();

    const colRow = db
      .prepare(`SELECT cached_item_count FROM collections WHERE id = ?`)
      .get(board.id) as { cached_item_count: number };
    expect(colRow.cached_item_count).toBe(0);
  });

  it("supports remove_from_board (manual and smart exclusion), move_to_board, set_stance, remove_tag, and archive", () => {
    const { db, ownerId } = setupTestDb();
    const book = createItem(db, {
      ownerId,
      kind: "book",
      title: "The Eyes of the Skin",
      stance: "saved_ref",
      tags: ["architecture", "Design"],
    });
    const manualA = createCollection(db, ownerId, {
      title: "Reading Queue",
      visibility: "PRIVATE",
    });
    const manualB = createCollection(db, ownerId, {
      title: "Studio Picks",
      visibility: "PRIVATE",
    });
    const smartBooks = createCollection(db, ownerId, {
      title: "Smart Books",
      visibility: "PRIVATE",
      querySpec: { kinds: ["book"] },
    });

    handleV2BulkSaves(db, ownerId, {
      action: "add_to_board",
      saveIds: [book.item.id],
      boardId: manualA.id,
    });

    const moveRes = handleV2BulkSaves(db, ownerId, {
      action: "move_to_board",
      saveIds: [book.item.id],
      fromBoardId: manualA.id,
      toBoardId: manualB.id,
    });
    expect(moveRes.status).toBe(200);
    expect(moveRes.body.affected).toBe(1);
    expect(
      getCollectionBySlugWithItems(db, manualA.slug, ownerId)?.itemCount
    ).toBe(0);
    expect(
      getCollectionBySlugWithItems(db, manualB.slug, ownerId)?.itemCount
    ).toBe(1);

    const excludeSmart = handleV2BulkSaves(db, ownerId, {
      action: "remove_from_board",
      saveIds: [book.item.id],
      boardId: smartBooks.id,
    });
    expect(excludeSmart.status).toBe(200);
    expect(excludeSmart.body.affected).toBe(1);
    expect(
      getCollectionBySlugWithItems(db, smartBooks.slug, ownerId)?.itemCount
    ).toBe(0);

    const stanceRes = handleV2BulkSaves(db, ownerId, {
      action: "set_stance",
      saveIds: [book.item.id],
      stance: "owned",
    });
    expect(stanceRes.status).toBe(200);
    expect(getItemDetails(db, book.item.id)?.item.stance).toBe("owned");

    const rmTagRes = handleV2BulkSaves(db, ownerId, {
      action: "remove_tag",
      saveIds: [book.item.id],
      tag: "#design",
    });
    expect(rmTagRes.status).toBe(200);
    expect(getItemDetails(db, book.item.id)?.tags.map((t) => t.tag)).toEqual([
      "architecture",
    ]);

    const archiveRes = handleV2BulkSaves(db, ownerId, {
      action: "archive",
      saveIds: [book.item.id],
    });
    expect(archiveRes.status).toBe(200);
    expect(archiveRes.body.affected).toBe(1);
    expect(getItemDetails(db, book.item.id)?.item.archived_at).not.toBeNull();
  });
});
