import { describe, expect, test } from "bun:test";
import Database from "better-sqlite3";
import { applyV2Schema } from "@/db/v2/ddl";
import { seedV2Defaults } from "@/db/v2/seeds";
import { createItem, getItemDetails } from "@/lib/v2/items/service";
import {
  handleCreateCellarWine,
  handleDeleteCellarEvent,
  handleDeleteCellarWine,
  handleGetCellarWine,
  handleListCellarWines,
  handleLogCellarEvent,
  handleSuggestCellarPairings,
  handleUpdateCellarWine,
  projectSafeInternalWine,
  type CellarWineView,
} from "../cellar";
import { mapPurchaseHubItemToV2Record } from "@/lib/v2/sync/purchaseHub";
import { runV2SyncBatch } from "@/lib/v2/sync/engine";

function setupMemoryDb(): { db: Database.Database; userId: string } {
  const db = new Database(":memory:");
  applyV2Schema(db, { isMemory: true });
  seedV2Defaults(db);
  const userId = "user-cellar-test";
  db.prepare(
    `INSERT INTO users (id, email, username, display_name, is_admin) VALUES (?, ?, ?, ?, ?)`
  ).run(userId, "carlos@test.local", "carlos", "Carlos", 1);
  return { db, userId };
}

describe("Curio v2 Cellar API Handlers", () => {
  test("creates wines, filters/searches, excludes saved_ref reels, and updates bottle qty", () => {
    const { db, userId } = setupMemoryDb();
    try {
      // Unrelated Instagram clip with kind='wine' and stance='saved_ref' should be excluded
      createItem(db, {
        ownerId: userId,
        kind: "wine",
        title: "Random Instagram Wine Reel",
        stance: "saved_ref",
        observation: { sourceSystem: "instagram", externalId: "reel-1", sourceRole: "reference_clip" },
      });

      const r1 = handleCreateCellarWine(db, userId, {
        title: "Chablis 1er Cru Les Fourneaux",
        winery: "Samuel Billaud",
        vintage: 2019,
        country: "France",
        region: "Burgundy",
        appellation: "Chablis 1er Cru",
        varietals: ["Chardonnay"],
        colorStyle: "white",
        qualityTier: "Prestige",
        agingClass: "improve",
        peakWindow: "2027–2034",
        agingNote: "Premier Cru mineral core gains honeyed depth through 2034",
        servingTempLabel: "10–12°C",
        bottleQty: 1,
        cellarPairings: ["oysters", "seafood", "roast chicken"],
        imageUrl: "/curio/api/v1/media/wines/samuel-billaud.webp",
      });
      expect(r1.status).toBe(201);
      const w1 = r1.body.wine as CellarWineView;
      expect(w1.bottleQty).toBe(1);
      expect(w1.agingClass).toBe("improve");

      const r2 = handleCreateCellarWine(db, userId, {
        title: "Rioja Reserva",
        winery: "Marqués de Riscal",
        vintage: 2021,
        country: "Spain",
        region: "Rioja",
        varietals: ["Tempranillo"],
        colorStyle: "red",
        qualityTier: "Premium",
        agingClass: "improve",
        peakWindow: "2028–2034",
        bottleQty: 2,
        cellarPairings: ["lamb", "roast beef", "stew"],
      });
      expect(r2.status).toBe(201);

      const listAll = handleListCellarWines(db, userId, {});
      expect(listAll.status).toBe(200);
      expect((listAll.body.wines as CellarWineView[]).length).toBe(2);
      expect((listAll.body.stats as any).totalBottles).toBe(3);
      expect((listAll.body.stats as any).improveCount).toBe(2);

      // Search + style filter
      const whiteList = handleListCellarWines(db, userId, { style: "white", q: "billaud" });
      expect((whiteList.body.wines as CellarWineView[]).map((w) => w.id)).toEqual([w1.id]);

      // Adjust bottle count with delta
      const decRes = handleUpdateCellarWine(db, userId, w1.id, { bottleDelta: -1 });
      expect(decRes.status).toBe(200);
      expect((decRes.body.wine as CellarWineView).bottleQty).toBe(0);
      expect((decRes.body.wine as CellarWineView).consumptionState).toBe("consumed");

      const incRes = handleUpdateCellarWine(db, userId, w1.id, { bottleDelta: 2 });
      expect(incRes.status).toBe(200);
      expect((incRes.body.wine as CellarWineView).bottleQty).toBe(2);
      expect((incRes.body.wine as CellarWineView).consumptionState).toBe("queued");

      const emptyStock = handleListCellarWines(db, userId, { stock: "empty" });
      expect((emptyStock.body.wines as CellarWineView[]).length).toBe(0);
    } finally {
      db.close();
    }
  });

  test("logs drank/gifted events, links Chef recipe PAIRS_WITH, and undoes cleanly", () => {
    const { db, userId } = setupMemoryDb();
    try {
      // Seed matching Chef recipe in Curio
      const recipe = createItem(db, {
        ownerId: userId,
        kind: "recipe",
        title: "Salmón al horno con limón",
        stance: "owned",
        identifiers: [{ namespace: "chef_slug", value: "salmon-al-horno" }],
      });

      const created = handleCreateCellarWine(db, userId, {
        title: "Pecorino Biologico",
        winery: "Jasci & Marchesani",
        country: "Italy",
        colorStyle: "white",
        agingClass: "fresh",
        bottleQty: 2,
      });
      const wineId = (created.body.wine as CellarWineView).id;

      // Drank event with recipeSlug
      const drankRes = handleLogCellarEvent(db, userId, wineId, {
        type: "drank",
        date: "2026-12-07",
        note: "Crisp citrus pairing for dinner",
        score: 8.5,
        recipeSlug: "salmon-al-horno",
        recipeTitle: "Salmón al horno con limón",
        actor: "carlos",
      });
      expect(drankRes.status).toBe(201);
      const afterDrank = drankRes.body.wine as CellarWineView;
      const eventId = (drankRes.body.event as any).id;
      expect(afterDrank.bottleQty).toBe(1);
      expect(afterDrank.cellarEvents).toHaveLength(1);
      expect(afterDrank.cellarEvents[0].score).toBe(8.5);
      expect(afterDrank.tastingLogs).toHaveLength(1);

      const details = getItemDetails(db, wineId)!;
      expect(details.edges.some((e) => e.relationType === "PAIRS_WITH" && e.item.id === recipe.item.id)).toBe(true);

      // Gifted event depletes remaining bottle
      const giftRes = handleLogCellarEvent(db, userId, wineId, {
        type: "gifted",
        date: "2026-12-08",
        recipient: "Nacho",
        note: "Dinner host gift",
      });
      expect(giftRes.status).toBe(201);
      expect((giftRes.body.wine as CellarWineView).bottleQty).toBe(0);
      expect((giftRes.body.wine as CellarWineView).consumptionState).toBe("consumed");

      // Undo drank event -> restores +1 bottle
      const undoRes = handleDeleteCellarEvent(db, userId, wineId, eventId, { restoreQty: true });
      expect(undoRes.status).toBe(200);
      const afterUndo = undoRes.body.wine as CellarWineView;
      expect(afterUndo.bottleQty).toBe(1);
      expect(afterUndo.cellarEvents).toHaveLength(1);
      expect(afterUndo.cellarEvents[0].type).toBe("gifted");
    } finally {
      db.close();
    }
  });

  test("suggests relevant in-stock food pairings and strips sensitive fields for internal callers", () => {
    const { db, userId } = setupMemoryDb();
    try {
      const chablis = handleCreateCellarWine(db, userId, {
        title: "Chablis 1er Cru Les Fourneaux",
        winery: "Samuel Billaud",
        colorStyle: "white",
        agingClass: "improve",
        peakWindow: "2027–2034",
        bottleQty: 1,
        cellarPairings: ["oysters", "seafood", "roast chicken"],
      }).body.wine as CellarWineView;

      const sauvBlanc = handleCreateCellarWine(db, userId, {
        title: "Loire Sauvignon Blanc",
        winery: "360",
        colorStyle: "white",
        agingClass: "fresh",
        bottleQty: 1,
        cellarPairings: ["grilled fish", "goat cheese", "green salad"],
      }).body.wine as CellarWineView;

      const brachetto = handleCreateCellarWine(db, userId, {
        title: "Piemonte Brachetto",
        winery: "Piero Gatti",
        colorStyle: "dessert",
        agingClass: "fresh",
        bottleQty: 1,
        cellarPairings: ["strawberry tart", "berries", "dark chocolate"],
      }).body.wine as CellarWineView;

      const fishPair = handleSuggestCellarPairings(db, userId, {
        recipeTitle: "Lubina al horno con ensalada verde",
        protein: "fish",
        limit: 2,
      });
      const fishIds = (fishPair.body.pairings as any[]).map((p) => p.wine.id);
      expect(fishIds).toContain(sauvBlanc.id);
      expect(fishIds).not.toContain(brachetto.id);

      const dessertPair = handleSuggestCellarPairings(db, userId, {
        dish: "Tarta de fresas y chocolate negro",
        limit: 1,
      });
      expect((dessertPair.body.pairings as any[])[0].wine.id).toBe(brachetto.id);

      // Check internal projection omits price / source / owner fields
      db.prepare(`UPDATE items SET price_paid_cents = 4900, personal_notes = 'secret price 49 CHF' WHERE id = ?`).run(
        chablis.id
      );
      const safe = projectSafeInternalWine(
        (handleGetCellarWine(db, userId, chablis.id).body.wine as CellarWineView)
      ) as unknown as Record<string, unknown>;
      expect(safe.pricePaidCents).toBeUndefined();
      expect(safe.personalNotes).toBeUndefined();
      expect(safe.ownerId).toBeUndefined();
      expect(safe.title).toBe("Chablis 1er Cru Les Fourneaux");

      // requireCreatedBy guard on archive/delete
      const denied = handleDeleteCellarWine(db, userId, chablis.id, {
        requireCreatedBy: "instinct",
      });
      expect(denied.status).toBe(403);

      const instinctWine = handleCreateCellarWine(db, userId, {
        title: "Temp Instinct Bottle",
        createdBy: "instinct",
      }).body.wine as CellarWineView;
      const allowed = handleDeleteCellarWine(db, userId, instinctWine.id, {
        requireCreatedBy: "instinct",
      });
      expect(allowed.status).toBe(200);
    } finally {
      db.close();
    }
  });

  test("Purchase Hub wine sync tracks delta quantities safely without resetting drank bottles", () => {
    const { db, userId } = setupMemoryDb();
    try {
      const rec1 = mapPurchaseHubItemToV2Record({
        product_id: "ph-wine-1",
        canonical_name: "Marqués de Riscal Reserva 2021",
        brand: "Marqués de Riscal",
        category: "Wine",
        item_kind: "consumable",
        retailers: "Provini",
        total_spent: 28,
        native_currency: "CHF",
        total_qty: 2,
      });
      expect(rec1.kind).toBe("wine");
      expect(rec1.privateState?.bottleQty).toBe(2);
      expect(rec1.privateState?.purchaseHubSyncedQty).toBe(2);

      const sync1 = runV2SyncBatch(db, userId, {
        sourceSystem: "purchase_hub",
        supportsFullSnapshotPrune: false,
        records: [rec1],
      });
      expect(sync1.created).toBe(1);

      const winesAfter1 = handleListCellarWines(db, userId, {}).body.wines as CellarWineView[];
      expect(winesAfter1).toHaveLength(1);
      const wineId = winesAfter1[0].id;
      expect(winesAfter1[0].bottleQty).toBe(2);

      // Manually set aging metadata and drink 1 bottle
      handleUpdateCellarWine(db, userId, wineId, {
        agingClass: "improve",
        peakWindow: "2028–2034",
      });
      handleLogCellarEvent(db, userId, wineId, {
        type: "drank",
        note: "Opened first bottle with roast lamb",
      });

      const afterDrink = handleGetCellarWine(db, userId, wineId).body.wine as CellarWineView;
      expect(afterDrink.bottleQty).toBe(1);

      // Re-sync with same total_qty=2 -> must stay bottleQty=1 and preserve aging metadata!
      runV2SyncBatch(db, userId, {
        sourceSystem: "purchase_hub",
        supportsFullSnapshotPrune: false,
        records: [rec1],
      });
      const afterResyncSame = handleGetCellarWine(db, userId, wineId).body.wine as CellarWineView;
      expect(afterResyncSame.bottleQty).toBe(1);
      expect(afterResyncSame.agingClass).toBe("improve");
      expect(afterResyncSame.peakWindow).toBe("2028–2034");

      // Re-buy 2 more bottles -> Purchase Hub total_qty becomes 4 -> delta +2 -> bottleQty=3
      const rec2 = mapPurchaseHubItemToV2Record({
        product_id: "ph-wine-1",
        canonical_name: "Marqués de Riscal Reserva 2021",
        brand: "Marqués de Riscal",
        category: "Wine",
        item_kind: "consumable",
        retailers: "Provini",
        total_spent: 56,
        native_currency: "CHF",
        total_qty: 4,
      });
      runV2SyncBatch(db, userId, {
        sourceSystem: "purchase_hub",
        supportsFullSnapshotPrune: false,
        records: [rec2],
      });
      const afterRebuy = handleGetCellarWine(db, userId, wineId).body.wine as CellarWineView;
      expect(afterRebuy.bottleQty).toBe(3);
    } finally {
      db.close();
    }
  });
});
