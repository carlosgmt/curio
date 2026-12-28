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

  test("canonical wine matching and baseline-date order reconciliation prevent double counting", () => {
    const { db, userId } = setupMemoryDb();
    try {
      // 1. Existing manually verified bottle ("Marqués de Riscal Reserva" 2021, qty=2)
      const manualCreated = createItem(db, {
        ownerId: userId,
        kind: "wine",
        subtype: "wine",
        silhouette: "tall_portrait",
        title: "Marqués de Riscal Reserva",
        brandOrCreator: "Marqués de Riscal",
        year: 2021,
        stance: "owned",
        consumptionState: "queued",
        privateState: {
          bottleQty: 2,
          inventoryVerifiedAt: "2026-12-08",
        },
        facets: {
          winery: "Marqués de Riscal",
          colorStyle: "red",
        },
      });

      // Historical Purchase Hub order from before baseline ("2026-11-15" <= "2026-12-08")
      // Accent-stripped + "75cl" suffix in title must match via canonical wine matching.
      const preBaselineRec = mapPurchaseHubItemToV2Record({
        product_id: "ph-riscal-old",
        canonical_name: "Marques de Riscal Reserva 2021 75cl",
        brand: "Marques de Riscal",
        category: "Wine",
        item_kind: "consumable",
        retailers: "Coop Mondovino",
        total_qty: 3,
        first_bought: "2026-11-15",
        last_bought: "2026-11-15",
      });
      const res1 = runV2SyncBatch(db, userId, {
        sourceSystem: "purchase_hub",
        supportsFullSnapshotPrune: false,
        records: [preBaselineRec],
      });
      expect(res1.created).toBe(0);
      expect(res1.updated).toBe(1);

      const afterPreBaseline = handleGetCellarWine(db, userId, manualCreated.item.id).body
        .wine as CellarWineView;
      // Must NOT double-count historical order already counted in manual qty=2
      expect(afterPreBaseline.bottleQty).toBe(2);

      // Subsequent re-buy (total_qty 3 -> 5, date "2026-12-20") adds +2 -> bottleQty=4
      const rebuyRec = mapPurchaseHubItemToV2Record({
        product_id: "ph-riscal-old",
        canonical_name: "Marques de Riscal Reserva 2021 75cl",
        brand: "Marques de Riscal",
        category: "Wine",
        item_kind: "consumable",
        retailers: "Coop Mondovino",
        total_qty: 5,
        first_bought: "2026-11-15",
        last_bought: "2026-12-20",
      });
      runV2SyncBatch(db, userId, {
        sourceSystem: "purchase_hub",
        supportsFullSnapshotPrune: false,
        records: [rebuyRec],
      });
      const afterRebuy = handleGetCellarWine(db, userId, manualCreated.item.id).body
        .wine as CellarWineView;
      expect(afterRebuy.bottleQty).toBe(4);

      // 2. Manual wine verified on 2026-12-01 (qty=1) receives new order dated 2026-12-10 (> baseline) -> adds +2 -> qty=3
      const earlierManual = createItem(db, {
        ownerId: userId,
        kind: "wine",
        subtype: "wine",
        silhouette: "tall_portrait",
        title: "Villa Antinori Bianco",
        brandOrCreator: "Antinori",
        year: 2025,
        stance: "owned",
        consumptionState: "queued",
        privateState: {
          bottleQty: 1,
          inventoryVerifiedAt: "2026-12-01",
        },
        facets: {
          winery: "Antinori",
          colorStyle: "white",
        },
      });

      const postBaselineRec = mapPurchaseHubItemToV2Record({
        product_id: "ph-antinori-new",
        canonical_name: "Antinori Villa Antinori Bianco 2025",
        brand: "Antinori",
        category: "Wine",
        item_kind: "consumable",
        retailers: "Coop",
        total_qty: 2,
        first_bought: "2026-12-10",
        last_bought: "2026-12-10",
      });
      const resPost = runV2SyncBatch(db, userId, {
        sourceSystem: "purchase_hub",
        supportsFullSnapshotPrune: false,
        records: [postBaselineRec],
      });
      expect(resPost.created).toBe(0);
      expect(resPost.updated).toBe(1);

      const afterPost = handleGetCellarWine(db, userId, earlierManual.item.id).body
        .wine as CellarWineView;
      expect(afterPost.bottleQty).toBe(3);
    } finally {
      db.close();
    }
  });

  test("sorts drunk wines by date, filters by region/varietal/normalized country, and ranks global quality", () => {
    const { db, userId } = setupMemoryDb();
    try {
      const mk = (opts: {
        title: string;
        country?: string;
        region?: string;
        style?: "red" | "white" | "sparkling";
        varietals?: string[];
        qualityTier?: string;
        globalScore?: number;
        vivinoRating?: number;
        bottleQty?: number;
        drankDate?: string;
      }) =>
        createItem(db, {
          ownerId: userId,
          kind: "wine",
          subtype: "wine",
          silhouette: "wine_label",
          title: opts.title,
          stance: "owned",
          consumptionState: (opts.bottleQty ?? 0) > 0 ? "queued" : "consumed",
          facets: {
            ...(opts.country ? { country: opts.country } : {}),
            ...(opts.region ? { region: opts.region } : {}),
            ...(opts.style ? { colorStyle: opts.style } : {}),
            ...(opts.varietals ? { varietals: opts.varietals } : {}),
            ...(opts.qualityTier ? { qualityTier: opts.qualityTier } : {}),
            ...(opts.globalScore !== undefined ? { globalScore: opts.globalScore } : {}),
            ...(opts.vivinoRating !== undefined ? { vivinoRating: opts.vivinoRating } : {}),
          },
          privateState: {
            bottleQty: opts.bottleQty ?? 0,
            ...(opts.drankDate
              ? {
                  cellarEvents: [
                    { id: `ev-${opts.title}`, type: "drank", date: opts.drankDate },
                  ],
                }
              : {}),
          },
        });

      mk({
        title: "Oldest Rioja",
        country: "España",
        region: "Rioja DOCa",
        style: "red",
        varietals: ["Tempranillo"],
        qualityTier: "Good",
        drankDate: "2020-05-01",
      });
      mk({
        title: "Newest Bierzo",
        country: "Spain",
        region: "Bierzo DO",
        style: "red",
        varietals: ["Mencía"],
        qualityTier: "Outstanding",
        drankDate: "2025-11-20",
      });
      mk({
        title: "Mid Burgundy",
        country: "France",
        region: "Chablis 1er Cru",
        style: "white",
        varietals: ["Chardonnay"],
        qualityTier: "Very Good",
        drankDate: "2023-02-10",
      });
      mk({
        title: "No Date Champagne",
        country: "France",
        region: "Champagne AOC",
        style: "sparkling",
        qualityTier: "Collector",
      });
      mk({
        title: "Critic Top Barolo",
        country: "Italy",
        region: "Barolo DOCG",
        style: "red",
        qualityTier: "Prestige",
        globalScore: 99,
      });
      mk({
        title: "Everyday Vino",
        country: "Italy",
        region: "Puglia",
        style: "red",
        qualityTier: "Everyday",
      });
      mk({
        title: "Good to VG White",
        country: "Spain",
        region: "Rías Baixas DO",
        style: "white",
        varietals: ["Albariño"],
        qualityTier: "Good to Very Good",
      });
      mk({
        title: "Premium Vivino",
        country: "Italy",
        region: "Tuscany",
        style: "red",
        qualityTier: "Premium",
        vivinoRating: 4.5, // 60 + 4.5*8 = 96.0 -> ties Collector (96), beats Prestige tier fallback
      });
      mk({
        title: "Unrated Bottle",
        country: "Switzerland",
        region: "Valais",
        style: "white",
      });

      const desc = handleListCellarWines(db, userId, { stock: "empty", sort: "drank_desc" });
      const descTitles = (desc.body.wines as CellarWineView[]).map((w) => w.title);
      expect(descTitles.slice(0, 3)).toEqual(["Newest Bierzo", "Mid Burgundy", "Oldest Rioja"]);
      expect(descTitles.indexOf("No Date Champagne")).toBeGreaterThan(2);

      const asc = handleListCellarWines(db, userId, { stock: "empty", sort: "drank_asc" });
      const ascTitles = (asc.body.wines as CellarWineView[]).map((w) => w.title);
      expect(ascTitles.slice(0, 3)).toEqual(["Oldest Rioja", "Mid Burgundy", "Newest Bierzo"]);
      expect(ascTitles.indexOf("No Date Champagne")).toBeGreaterThan(2);

      // Country normalization ("España" merged into "Spain") + facetsOptions
      const facetOpts = desc.body.facetsOptions as {
        countries: string[];
        regions: string[];
        varietals: string[];
      };
      expect(facetOpts.countries).toContain("Spain");
      expect(facetOpts.countries).not.toContain("España");
      expect(facetOpts.regions).toContain("Bierzo DO");
      expect(facetOpts.varietals).toContain("Mencía");

      const spainOnly = handleListCellarWines(db, userId, { country: "Spain" });
      expect((spainOnly.body.wines as CellarWineView[]).map((w) => w.title).sort()).toEqual([
        "Good to VG White",
        "Newest Bierzo",
        "Oldest Rioja",
      ]);

      const bierzoOnly = handleListCellarWines(db, userId, { region: "Bierzo" });
      expect((bierzoOnly.body.wines as CellarWineView[]).map((w) => w.title)).toEqual([
        "Newest Bierzo",
      ]);

      const menciaOnly = handleListCellarWines(db, userId, { varietal: "Mencía" });
      expect((menciaOnly.body.wines as CellarWineView[]).map((w) => w.title)).toEqual([
        "Newest Bierzo",
      ]);

      // Global quality ranking order
      const ranked = handleListCellarWines(db, userId, { sort: "quality" });
      const rankedTitles = (ranked.body.wines as CellarWineView[]).map((w) => w.title);
      expect(rankedTitles).toEqual([
        "Critic Top Barolo",   // globalScore 99
        "No Date Champagne",   // Collector (96, rank 1)
        "Premium Vivino",      // vivino 4.5 -> 96 (rank 4)
        "Newest Bierzo",       // Outstanding (92)
        "Mid Burgundy",        // Very Good (88)
        "Good to VG White",    // Good to Very Good (86)
        "Oldest Rioja",        // Good (84)
        "Everyday Vino",       // Everyday (81)
        "Unrated Bottle",      // null last
      ]);
    } finally {
      db.close();
    }
  });

  test("handleV2EnrichCellarPost downloads label image locally and extracts honest ratings", async () => {
    const fs = await import("fs");
    const os = await import("os");
    const path = await import("path");
    const { handleV2EnrichCellarPost } = await import("../cellarEnrich");

    const { db, userId } = setupMemoryDb();
    const tmpMedia = fs.mkdtempSync(path.join(os.tmpdir(), "curio-cellar-enrich-"));
    try {
      const created = createItem(db, {
        ownerId: userId,
        kind: "wine",
        subtype: "wine",
        silhouette: "wine_label",
        title: "Viña Tondonia Reserva",
        brandOrCreator: "López de Heredia",
        year: 2012,
        stance: "owned",
        facets: { winery: "López de Heredia", country: "Spain", region: "Rioja" },
        privateState: { bottleQty: 2 },
      });

      const fakeWebp = Buffer.alloc(6000, 0x42);
      const mockFetch = async (input: string | URL | Request) => {
        const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
        if (url === "https://api.tavily.com/search") {
          return new Response(
            JSON.stringify({
              results: [
                {
                  url: "https://www.vivino.com/US/en/vina-tondonia-reserva/w/1162",
                  title: "Viña Tondonia Reserva 2012 - Vivino",
                  content: "Rated 4.4 / 5 stars from 12,000 ratings. Critics score 95 pts.",
                },
              ],
              images: [
                "https://images.vivino.com/thumbs/vina-tondonia-2012_pb_x600.png",
              ],
            }),
            { status: 200, headers: { "Content-Type": "application/json" } }
          );
        }
        return new Response(fakeWebp, {
          status: 200,
          headers: { "Content-Type": "image/png" },
        });
      };

      const res = await handleV2EnrichCellarPost(db, userId, {
        limit: 5,
        mediaDir: tmpMedia,
        tavilyApiKey: "tvly-test-key",
        fetchFn: mockFetch as typeof fetch,
        delayMs: 0,
      });

      expect(res.success).toBe(true);
      expect(res.labelsFetched).toBe(1);
      expect(res.scoresFetched).toBe(1);
      expect(res.enrichedCount).toBe(1);

      const wine = handleGetCellarWine(db, userId, created.item.id).body.wine as CellarWineView;
      expect(wine.imageUrl).toMatch(/^\/curio\/api\/v1\/media\/wines\/.*-label\.png$/);
      expect(wine.labelImageUrl).toBe(wine.imageUrl);
      expect(wine.vivinoRating).toBe(4.4);
      expect(wine.globalScore).toBe(95);
      expect(wine.qualitySource).toBe("Vivino · Critics");

      const filename = path.basename(wine.imageUrl!);
      expect(fs.existsSync(path.join(tmpMedia, "wines", filename))).toBe(true);
    } finally {
      fs.rmSync(tmpMedia, { recursive: true, force: true });
      db.close();
    }
  });

  test("handleSuggestCellarPairings filters by style/readyOnly, pairs pastries properly, and trims unrelated pairing reasons", () => {
    const { db, userId } = setupMemoryDb();
    try {
      handleCreateCellarWine(db, userId, {
        title: "Rioja Reserva",
        winery: "Marqués de Riscal",
        colorStyle: "red",
        agingClass: "improve",
        peakWindow: "2028–2034",
        bottleQty: 2,
        cellarPairings: ["roast lamb", "grilled steak"],
      });
      handleCreateCellarWine(db, userId, {
        title: "Capoalago Gewürztraminer",
        winery: "Madonna delle Vittorie",
        colorStyle: "white",
        agingClass: "fresh",
        bottleQty: 1,
        tastingNotes: ["lychee", "citrus"],
        cellarPairings: ["Spicy Thai curries", "smoked salmon", "foie gras"],
      });
      const brachetto = handleCreateCellarWine(db, userId, {
        title: "Piemonte Brachetto",
        winery: "Piero Gatti",
        colorStyle: "dessert",
        agingClass: "fresh",
        bottleQty: 1,
        cellarPairings: ["strawberry tart", "sweet pastries", "chocolate"],
      }).body.wine as CellarWineView;

      // Style + readyOnly + availableStyles
      const readyReds = handleSuggestCellarPairings(db, userId, {
        dish: "Roast lamb",
        style: "red",
        readyOnly: true,
        limit: 5,
      });
      expect(readyReds.body.availableStyles).toEqual(["dessert", "red", "white"]);
      expect(readyReds.body.inStockCount).toBe(3);
      expect(readyReds.body.pairings).toHaveLength(0);

      // Sweet cinnamon buns must pick dessert wine over dry white
      const buns = handleSuggestCellarPairings(db, userId, {
        dish: "Swedish cinnamon buns (kanelboller)",
        limit: 2,
      });
      expect((buns.body.pairings as any[])[0].wine.id).toBe(brachetto.id);

      // Reason text on lemon chicken must NOT include unrelated "Spicy Thai curries"
      const chicken = handleSuggestCellarPairings(db, userId, {
        dish: "Pollo al limón y ajo",
        protein: "chicken",
        style: "white",
        limit: 2,
      });
      const topReason = (chicken.body.pairings as any[])[0].reason as string;
      expect(topReason.toLowerCase()).not.toContain("spicy thai");
    } finally {
      db.close();
    }
  });
});
