import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import Database from "better-sqlite3";
import { copyFileSync, existsSync, unlinkSync } from "fs";
import { applyV2Schema } from "@/db/v2/ddl";
import { seedV2Defaults } from "@/db/v2/seeds";
import { hasV2Tables, shouldUseV2 } from "@/db/v2/runtime";
import { createItem } from "@/lib/v2/items/service";
import { dismissEdge, getConnectedItems, partitionV2Edges } from "@/lib/v2/edges/service";
import {
  drainInferEdgesJobs,
  enqueueInferEdgesJob,
  inferEdgesForItem,
  inferEdgesForOwner,
} from "@/lib/v2/edges/infer";
import { executeV2SearchApi } from "@/lib/v2/api/search";
import {
  handleCreateV2Item,
  handleDeleteV2Item,
  handleGetV2Item,
  handleListV2Items,
  handlePatchV2Item,
} from "@/lib/v2/api/items";
import {
  handleCreateV2Edge,
  handleDeleteV2Edge,
  handleGetV2Edges,
  handleInferV2Edges,
  handlePatchV2Edge,
} from "@/lib/v2/api/edges";
import {
  handleV2McpCapture,
  handleV2McpListBoards,
  handleV2McpSearch,
  handleV2McpTasteGraph,
} from "@/lib/v2/mcp/handlers";
import { createCollection, addItemToCollection } from "@/lib/v2/collections/service";
import type { OllamaEmbedClient } from "@/lib/v2/search/ollama";
import { GET as itemsGet, POST as itemsPost } from "@/app/api/v1/items/route";
import { GET as edgesGet, POST as edgesPost } from "@/app/api/v1/edges/route";

const GOLDEN_SNAPSHOT = "/tmp/curio-v2-golden.db";
const TEMP_INFER_COPY = "/tmp/curio-v2-phase5a-infer.db";

function setupMemoryDb(): { db: Database.Database; ownerId: string } {
  const db = new Database(":memory:");
  applyV2Schema(db, { isMemory: true });
  seedV2Defaults(db);
  const ownerId = "owner-p5a";
  db.prepare(`INSERT INTO users (id, email, username) VALUES (?, ?, ?)`).run(
    ownerId,
    "p5a@test.local",
    "p5auser"
  );
  return { db, ownerId };
}

function makeMockEmbedClient(): OllamaEmbedClient {
  return {
    async embedTexts(texts: string[]) {
      return texts.map(() => new Float32Array(4));
    },
    async releaseModel() {},
    async generateConceptBlurb() {
      return null;
    },
  };
}

describe("Curio v2 Sub-Phase 5A: infer_edges, API handlers, Omnibox v2 contract & MCP", () => {
  let db: Database.Database;
  let ownerId: string;

  beforeEach(() => {
    const setup = setupMemoryDb();
    db = setup.db;
    ownerId = setup.ownerId;
  });

  afterAll(() => {
    for (const suffix of ["", "-wal", "-shm"]) {
      if (existsSync(TEMP_INFER_COPY + suffix)) unlinkSync(TEMP_INFER_COPY + suffix);
    }
  });

  test("inferEdgesForOwner builds cycling hero kit, brand compat, and media ABOUT edges without noise", () => {
    const bike = createItem(db, {
      ownerId,
      kind: "product",
      subtype: "bicycle",
      title: 'Cannondale Topstone Neo SL 1 250 Wh E-Bike 28" agave XL',
      brandOrCreator: "Cannondale",
      model: "Topstone Neo SL 1",
      primaryDomain: "cycling",
      stance: "owned",
      ownerScope: "personal",
    });

    const bag = createItem(db, {
      ownerId,
      kind: "product",
      subtype: "cycling_accessory",
      title: "Topeak BackLoader (Saddle bag, 15 l)",
      brandOrCreator: "Topeak",
      primaryDomain: "cycling",
      stance: "owned",
      ownerScope: "personal",
    });

    const pedal = createItem(db, {
      ownerId,
      kind: "product",
      subtype: "cycling_accessory",
      title: "Crankbrothers Mallet 2 Pedal",
      brandOrCreator: "Crankbrothers",
      primaryDomain: "cycling",
      stance: "owned",
      ownerScope: "personal",
    });

    const cleats = createItem(db, {
      ownerId,
      kind: "product",
      subtype: "cycling_accessory",
      title: "Crankbrothers Premium Easy Cleats +/- 6",
      brandOrCreator: "Crankbrothers",
      primaryDomain: "cycling",
      stance: "owned",
      ownerScope: "personal",
    });

    const garmin = createItem(db, {
      ownerId,
      kind: "product",
      subtype: "electronics",
      title: 'Garmin Edge 530 - GPS-Fahrradcomputer mit 2,6" Farbdisplay',
      brandOrCreator: "Garmin",
      model: "Edge 530",
      primaryDomain: "cycling",
      stance: "owned",
      ownerScope: "personal",
    });

    const tacx = createItem(db, {
      ownerId,
      kind: "product",
      subtype: "cycling_accessory",
      title: "Tacx Flow Smart",
      brandOrCreator: "Tacx",
      primaryDomain: "cycling",
      stance: "owned",
      ownerScope: "personal",
    });

    const komoot = createItem(db, {
      ownerId,
      kind: "software",
      subtype: "app",
      title: "World Pack (Komoot: Bike Trails & Routes)",
      primaryDomain: "cycling",
      stance: "owned",
      ownerScope: "personal",
    });

    const routePlace = createItem(db, {
      ownerId,
      kind: "place",
      subtype: "place",
      title: "Schwagalp Pass Cycling Route",
      primaryDomain: "cycling",
      stance: "saved_ref",
    });

    const coffeeGrinder = createItem(db, {
      ownerId,
      kind: "product",
      subtype: "home",
      title: "Niche Zero Coffee Grinder",
      brandOrCreator: "Niche",
      primaryDomain: "coffee",
      stance: "owned",
    });

    const reel = createItem(db, {
      ownerId,
      kind: "media_clip",
      subtype: "social_post",
      title: "Bikepacking setup on my Cannondale Topstone",
      summary: "Tested Topeak bags with Edge 530 on gravel climbs.",
      primaryDomain: "cycling",
      stance: "saved_ref",
    });

    const encryptedMemo = createItem(db, {
      ownerId,
      kind: "note",
      subtype: "memo",
      title: "Private note about Cannondale Topstone insurance PIN",
      isEncrypted: true,
      stance: "saved_ref",
    });

    const res = inferEdgesForOwner(db, ownerId, { includeVectorPairing: false });
    expect(res.createdCount).toBeGreaterThanOrEqual(8);
    expect(res.byRule.heroKit).toBe(6);
    expect(res.byRule.brandCompat).toBe(1);
    expect(res.byRule.mediaReference).toBeGreaterThanOrEqual(1);

    const bikeEdges = getConnectedItems(db, bike.item.id, { includeInferred: true });
    const bikeTargetTypes = new Map(bikeEdges.map((e) => [e.item.id, e.relationType]));

    expect(bikeTargetTypes.get(bag.item.id)).toBe("MOUNTED_ON");
    expect(bikeTargetTypes.get(pedal.item.id)).toBe("MOUNTED_ON");
    expect(bikeTargetTypes.get(garmin.item.id)).toBe("MOUNTED_ON");
    expect(bikeTargetTypes.get(tacx.item.id)).toBe("ACCESSORY_FOR");
    expect(bikeTargetTypes.get(komoot.item.id)).toBe("USED_WITH");
    expect(bikeTargetTypes.get(reel.item.id)).toBe("ABOUT");
    expect(bikeTargetTypes.has(routePlace.item.id)).toBe(false);
    expect(bikeTargetTypes.has(coffeeGrinder.item.id)).toBe(false);
    expect(bikeTargetTypes.has(encryptedMemo.item.id)).toBe(false);

    const pedalEdges = getConnectedItems(db, pedal.item.id, { includeInferred: true });
    expect(
      pedalEdges.some((e) => e.item.id === cleats.item.id && e.relationType === "COMPATIBLE_WITH")
    ).toBe(true);

    // Dismiss one inferred edge and verify re-running inferEdgesForOwner NEVER resurrects it
    const bagEdge = bikeEdges.find((e) => e.item.id === bag.item.id)!;
    const dismissed = dismissEdge(db, bagEdge.edgeId, ownerId);
    expect(dismissed?.status).toBe("dismissed");

    const rerun = inferEdgesForOwner(db, ownerId, { includeVectorPairing: false });
    expect(rerun.createdCount).toBe(0);
    const bagEdgeAfter = db
      .prepare(`SELECT status FROM item_edges WHERE id = ?`)
      .get(bagEdge.edgeId) as { status: string };
    expect(bagEdgeAfter.status).toBe("dismissed");
  });

  test("enqueueInferEdgesJob and drainInferEdgesJobs process item inference queued jobs", () => {
    const bike = createItem(db, {
      ownerId,
      kind: "product",
      subtype: "bicycle",
      title: "Cannondale Topstone Neo SL 1",
      primaryDomain: "cycling",
      stance: "owned",
    });
    const bag = createItem(db, {
      ownerId,
      kind: "product",
      subtype: "cycling_accessory",
      title: "Topeak MidLoader Bikepacking (Frame bag, 4.50 l)",
      primaryDomain: "cycling",
      stance: "owned",
    });

    const jobId1 = enqueueInferEdgesJob(db, ownerId, bag.item.id);
    const jobId2 = enqueueInferEdgesJob(db, ownerId, bag.item.id);
    expect(jobId1).toBe(jobId2);

    const drained = drainInferEdgesJobs(db, { includeVectorPairing: false });
    expect(drained.processed).toBe(1);
    expect(drained.failed).toBe(0);
    expect(drained.createdEdges).toBe(1);

    const jobRow = db
      .prepare(`SELECT status FROM background_jobs WHERE id = ?`)
      .get(jobId1) as { status: string };
    expect(jobRow.status).toBe("COMPLETED");

    const single = inferEdgesForItem(db, ownerId, bike.item.id, { includeVectorPairing: false });
    expect(single.createdCount).toBe(0);
  });

  test("live snapshot inferEdgesForOwner anchors cycling gear cleanly onto Cannondale bike", () => {
    if (!existsSync(GOLDEN_SNAPSHOT)) {
      return;
    }
    copyFileSync(GOLDEN_SNAPSHOT, TEMP_INFER_COPY);
    const copyDb = new Database(TEMP_INFER_COPY);
    try {
      const bike = copyDb
        .prepare(`SELECT * FROM items WHERE title LIKE '%Cannondale%' AND archived_at IS NULL LIMIT 1`)
        .get() as { id: string; owner_id: string } | undefined;
      expect(bike).toBeDefined();

      const res = inferEdgesForOwner(copyDb, bike!.owner_id);
      expect(res.byRule.heroKit).toBeGreaterThanOrEqual(8);

      const bikeEdges = getConnectedItems(copyDb, bike!.id, { includeInferred: true });
      const connectedTitles = bikeEdges.map((e) => e.item.title);
      expect(connectedTitles.some((t) => /Topeak BackLoader/i.test(t))).toBe(true);
      expect(connectedTitles.some((t) => /Topeak MidLoader/i.test(t))).toBe(true);
      expect(connectedTitles.some((t) => /BBB Front Fellow/i.test(t))).toBe(true);
      expect(connectedTitles.some((t) => /Garmin Edge 530/i.test(t))).toBe(true);
      expect(connectedTitles.some((t) => /Tacx Flow Smart/i.test(t))).toBe(true);

      // Home-scoped Gotour bike anchors the home-scoped cycling gear including Komoot
      const gotour = copyDb
        .prepare(`SELECT id FROM items WHERE title LIKE '%Gotour%' AND archived_at IS NULL LIMIT 1`)
        .get() as { id: string } | undefined;
      expect(gotour).toBeDefined();
      const gotourEdges = getConnectedItems(copyDb, gotour!.id, { includeInferred: true });
      const allBicycleEdgeTitles = [...connectedTitles, ...gotourEdges.map((e) => e.item.title)];
      expect(allBicycleEdgeTitles.some((t) => /Komoot/i.test(t))).toBe(true);
      expect(allBicycleEdgeTitles.some((t) => /Mudhugger/i.test(t))).toBe(true);

      for (const edge of [...bikeEdges, ...gotourEdges]) {
        if (edge.origin === "inferred" && edge.relationType !== "ABOUT") {
          expect(edge.item.primaryDomain).toBe("cycling");
        }
      }
    } finally {
      copyDb.close();
    }
  });

  test("v2 search, items & edges REST handlers support Purchase Hub push and edge lifecycle", async () => {
    const pushRequests: Array<Record<string, unknown>> = [];
    let nextPhId = 1;
    const mockFetch = (async (_url: string | URL, init?: RequestInit) => {
      if (init?.body) {
        pushRequests.push(JSON.parse(String(init.body)));
      }
      const productId = `prd_p5a_${nextPhId++}`;
      return new Response(
        JSON.stringify({ status: "inserted", order_id: "ord_p5a", product_id: productId }),
        { status: 201, headers: { "Content-Type": "application/json" } }
      );
    }) as typeof fetch;

    const createBikeRes = await handleCreateV2Item(
      db,
      ownerId,
      {
        kind: "product",
        subtype: "bicycle",
        title: "Cannondale Topstone Neo SL 1",
        brandOrCreator: "Cannondale",
        primaryDomain: "cycling",
        stance: "owned",
        pricePaidCents: 289900,
        pricePaidCurrency: "EUR",
      },
      { purchaseHubOptions: { baseUrl: "http://ph.mock", fetchFn: mockFetch } }
    );
    expect(createBikeRes.status).toBe(201);
    expect(createBikeRes.body.purchaseHubProductId).toBe("prd_p5a_1");
    expect(pushRequests.length).toBe(1);

    const bikeId = (createBikeRes.body.item as { item: { id: string } }).item.id;

    const createBagRes = await handleCreateV2Item(
      db,
      ownerId,
      {
        kind: "product",
        subtype: "cycling_accessory",
        title: "Topeak BackLoader Saddle Bag",
        brandOrCreator: "Topeak",
        primaryDomain: "cycling",
        stance: "owned",
      },
      { purchaseHubOptions: { baseUrl: "http://ph.mock", fetchFn: mockFetch } }
    );
    expect(createBagRes.status).toBe(201);
    const bagId = (createBagRes.body.item as { item: { id: string } }).item.id;

    // Create encrypted memo and verify default list excludes it
    await handleCreateV2Item(db, ownerId, {
      kind: "note",
      subtype: "memo",
      title: "Secret PIN memo",
      personalNotes: "1234",
      isEncrypted: true,
    });

    const listRes = handleListV2Items(db, ownerId, new URLSearchParams("domain=cycling"));
    expect(listRes.status).toBe(200);
    expect(listRes.body.count).toBe(2);

    // Search v2 API returns directMatches + legacy-compatible results
    const searchPayload = await executeV2SearchApi(
      db,
      ownerId,
      new URLSearchParams("q=cannondale&semantic=false"),
      { client: makeMockEmbedClient() }
    );
    expect(searchPayload.schemaVersion).toBe(2);
    expect(searchPayload.directMatches[0].itemId).toBe(bikeId);
    expect(searchPayload.results[0].saveId).toBe(bikeId);

    // Run edge inference via API handler, then confirm via PATCH /edges/[id]
    const inferRes = handleInferV2Edges(db, ownerId, { includeVectorPairing: false });
    expect(inferRes.status).toBe(200);
    expect(inferRes.body.createdCount).toBe(1);

    const edgesRes = handleGetV2Edges(db, ownerId, bikeId);
    expect(edgesRes.status).toBe(200);
    const partitioned = edgesRes.body.partitioned as ReturnType<typeof partitionV2Edges>;
    expect(partitioned.inferredSuggestions).toHaveLength(1);

    const edgeId = partitioned.inferredSuggestions[0].edgeId;
    const confirmRes = handlePatchV2Edge(db, edgeId, ownerId, { action: "confirm" });
    expect(confirmRes.status).toBe(200);
    expect((confirmRes.body.edge as { origin: string }).origin).toBe("manual");

    // Manual edge create + delete
    const manualEdge = handleCreateV2Edge(db, ownerId, {
      fromItemId: bikeId,
      toItemId: bagId,
      relationType: "PAIRS_WITH",
    });
    expect(manualEdge.status).toBe(201);
    const manualId = (manualEdge.body.edge as { id: string }).id;
    const delEdge = handleDeleteV2Edge(db, manualId, ownerId);
    expect(delEdge.status).toBe(200);

    // Patch item propagates to Purchase Hub
    const patchRes = await handlePatchV2Item(
      db,
      bikeId,
      ownerId,
      { locationLabel: "Garage Rack" },
      { purchaseHubOptions: { baseUrl: "http://ph.mock", fetchFn: mockFetch } }
    );
    expect(patchRes.status).toBe(200);
    expect(patchRes.body.purchaseHubSync).toBe(true);

    // Get details + Archive item
    const getRes = handleGetV2Item(db, bikeId, ownerId);
    expect(getRes.status).toBe(200);
    expect(getRes.body.isOwner).toBe(true);

    const delItem = handleDeleteV2Item(db, bagId, ownerId, false);
    expect(delItem.status).toBe(200);
    expect(delItem.body.archived).toBe(true);
  });

  test("MCP v2 handlers isolate encrypted memos and expose v2 search/boards/graph", async () => {
    const captureNormal = await handleV2McpCapture(db, ownerId, {
      content: "https://example.com/gravel-book",
      title: "Gravel Cycling Almanac",
      typePath: "/product/book",
      tags: ["cycling", "books"],
    });
    expect(captureNormal.success).toBe(true);
    expect(captureNormal.isPrivateMemo).toBe(false);

    const captureSecret = await handleV2McpCapture(db, ownerId, {
      content: "Confidential bank gravel cycling code 9999",
      title: "Private Secret",
      isPrivateMemo: true,
    });
    expect(captureSecret.status).toBe("LOCAL_ONLY");
    expect(captureSecret.isPrivateMemo).toBe(true);

    const searchRes = await handleV2McpSearch(
      db,
      ownerId,
      { query: "gravel", includePrivate: false },
      { client: makeMockEmbedClient() }
    );
    expect(searchRes.items.some((i) => i.title === "Gravel Cycling Almanac")).toBe(true);
    expect(searchRes.items.some((i) => i.title === "Private Secret")).toBe(false);

    const board = createCollection(db, ownerId, {
      title: "Books",
      slug: "books",
      visibility: "PUBLIC",
    });
    addItemToCollection(db, board.id, captureNormal.itemId);

    const boardsRes = handleV2McpListBoards(db, ownerId, { visibility: "PUBLIC" });
    expect(boardsRes.count).toBe(1);

    const graphRes = handleV2McpTasteGraph(db, ownerId, { limit: 20 });
    expect(graphRes.nodeCount).toBe(1);
    expect(graphRes.nodes[0].title).toBe("Gravel Cycling Almanac");
  });

  test("runtime detection and strict-auth 401 checks behave safely", async () => {
    expect(hasV2Tables(db)).toBe(true);
    expect(shouldUseV2(db, ownerId)).toBe(true);

    const unauthItems = await itemsGet(
      new Request("http://localhost:3000/api/v1/items", {
        headers: { Authorization: "Bearer bad-token", "x-strict-auth": "true" },
      }) as any
    );
    expect(unauthItems.status).toBe(401);

    const unauthItemsPost = await itemsPost(
      new Request("http://localhost:3000/api/v1/items", {
        method: "POST",
        headers: { Authorization: "Bearer bad-token", "x-strict-auth": "true" },
        body: "{}",
      }) as any
    );
    expect(unauthItemsPost.status).toBe(401);

    const unauthEdgesGet = await edgesGet(
      new Request("http://localhost:3000/api/v1/edges?itemId=x", {
        headers: { Authorization: "Bearer bad-token", "x-strict-auth": "true" },
      }) as any
    );
    expect(unauthEdgesGet.status).toBe(401);

    const unauthEdgesPost = await edgesPost(
      new Request("http://localhost:3000/api/v1/edges", {
        method: "POST",
        headers: { Authorization: "Bearer bad-token", "x-strict-auth": "true" },
        body: "{}",
      }) as any
    );
    expect(unauthEdgesPost.status).toBe(401);
  });
});
