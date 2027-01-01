import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import Database from "better-sqlite3";
import { applyV2Schema } from "@/db/v2/ddl";
import { seedV2Defaults } from "@/db/v2/seeds";
import { isHardSealed, type V2ItemRow } from "@/db/v2/visibility";
import { resolveExperienceDeepLink } from "@/lib/commerce/utilityDeepLinks";
import {
  getRecentMcpAudit,
  getUserMcpScopes,
  setUserMcpScopes,
} from "@/lib/mcp/scopes";
import { handleV2AspectTile } from "@/lib/v2/api/aspectTile";
import { handleV2OmniboxCapture } from "@/lib/v2/api/capture";
import { handleV2ReorderCollections } from "@/lib/v2/api/collections";
import {
  handleV2GraphClusters,
  handleV2GraphNodesEdges,
  handleV2GraphSuggestions,
} from "@/lib/v2/api/graphExport";
import { handleV2OrganizeInstagramTopics } from "@/lib/v2/api/instagramTopics";
import {
  handleV2InternalCurioGetItem,
  handleV2InternalCurioListItems,
  handleV2InternalCurioSaveItem,
} from "@/lib/v2/api/internalCurio";
import { handleV2InternalMcpDispatch } from "@/lib/v2/api/internalMcp";
import { handleV2PlacesGeocodePost } from "@/lib/v2/api/placesGeocode";
import { handleV2CaptureQuote } from "@/lib/v2/api/quotes";
import { executeV2SearchApi } from "@/lib/v2/api/search";
import {
  handleV2InternalShareProject,
  handleV2MintCurioShare,
  verifyInternalShareAuth,
} from "@/lib/v2/api/shareProjection";
import { ensureV2DefaultCollections } from "@/lib/v2/collections/defaults";
import {
  addItemToCollection,
  computeOwnerCollectionCounts,
  createCollection,
  updateCollection,
} from "@/lib/v2/collections/service";
import { toSameOriginMediaUrl } from "@/components/share/CurioShareModal";
import { computePortalCountsFromVault } from "@/components/navigation/ExperiencesDock";
import { createItem } from "@/lib/v2/items/service";
import { drainPendingV2Jobs } from "@/lib/v2/jobs/drainer";
import { V2_EMBEDDING_MODEL } from "@/lib/search/v2-constants";
import { renderSemanticDoc, semanticDocHash } from "@/lib/search/v2-semantic-doc";
import type { OllamaEmbedClient } from "@/lib/v2/search/ollama";
import { getV2UserListsAsLegacy } from "@/lib/v2/projection/legacyViews";
import { callCurioInternalMcp } from "@/mcp/server";

function setupMemoryDb(): {
  db: Database.Database;
  ownerId: string;
  otherUserId: string;
} {
  const db = new Database(":memory:");
  applyV2Schema(db, { isMemory: true });
  seedV2Defaults(db);

  const ownerId = "owner-v88";
  const otherUserId = "other-v88";

  db.prepare(
    `INSERT INTO users (id, email, username, display_name) VALUES (?, ?, ?, ?)`
  ).run(ownerId, "carlos@curio.local", "carlos", "Carlos");
  db.prepare(
    `INSERT INTO users (id, email, username, display_name) VALUES (?, ?, ?, ?)`
  ).run(otherUserId, "guest@curio.local", "guest", "Guest");

  return { db, ownerId, otherUserId };
}

function makeUnitVec(dim: number, primaryIdx: number, secondaryIdx?: number): Float32Array {
  const vec = new Float32Array(dim);
  if (secondaryIdx !== undefined) {
    vec[primaryIdx] = 0.8;
    vec[secondaryIdx] = 0.6;
  } else {
    vec[primaryIdx] = 1.0;
  }
  return vec;
}

describe("Curio Aspect v8.8 Navigation, Zero-CLS Search, Sharing & Service Boundaries", () => {
  let db: Database.Database;
  let ownerId: string;
  let otherUserId: string;

  beforeEach(() => {
    const s = setupMemoryDb();
    db = s.db;
    ownerId = s.ownerId;
    otherUserId = s.otherUserId;
  });

  afterEach(() => {
    db.close();
  });

  test("reorderCollections persists positionIndex + isPinned, blocks cross-user IDs, and computes rolled-up counts", () => {
    const root = createCollection(db, ownerId, {
      title: "Design Archive",
      slug: "design-archive",
    });
    const childA = createCollection(db, ownerId, {
      title: "Chairs",
      slug: "design-chairs",
      parentId: root.id,
    });
    const childB = createCollection(db, ownerId, {
      title: "Lamps",
      slug: "design-lamps",
      parentId: root.id,
      querySpec: { kinds: ["artwork"] },
    });
    const foreign = createCollection(db, otherUserId, {
      title: "Foreign Board",
      slug: "foreign-board",
    });

    const chair = createItem(db, {
      ownerId,
      kind: "product",
      title: "Vitsoe 606 Shelving",
      stance: "owned",
    });
    addItemToCollection(db, childA.id, chair.item.id);

    createItem(db, {
      ownerId,
      kind: "artwork",
      title: "Akari 1A Light Sculpture",
      stance: "saved_ref",
    });

    // Empty reorder payload succeeds cleanly
    const emptyRes = handleV2ReorderCollections(db, ownerId, { orderedIds: [] });
    expect(emptyRes.status).toBe(200);
    expect(emptyRes.body.updated).toBe(0);

    // Invalid payload returns 400
    const badRes = handleV2ReorderCollections(db, ownerId, { orderedIds: [123] });
    expect(badRes.status).toBe(400);

    // Cross-user board ID returns 403
    const forbidden = handleV2ReorderCollections(db, ownerId, {
      orderedIds: [root.id, foreign.id],
    });
    expect(forbidden.status).toBe(403);

    // Valid reorder + pin update
    const okRes = handleV2ReorderCollections(db, ownerId, {
      parentId: root.id,
      orderedIds: [childB.id, childA.id],
      pinnedIds: [childB.id],
    });
    expect(okRes.status).toBe(200);

    const counts = computeOwnerCollectionCounts(db, ownerId);
    expect(counts.get(root.id)?.directItemCount).toBe(0);
    expect(counts.get(childA.id)?.directItemCount).toBe(1);
    expect(counts.get(childB.id)?.directItemCount).toBe(1);
    // Parent rolled-up count unions both children (2 distinct items)
    expect(counts.get(root.id)?.rolledUpItemCount).toBe(2);

    const legacyLists = getV2UserListsAsLegacy(db, ownerId);
    const projectedRoot = legacyLists.find((l) => l.id === root.id);
    const projectedChildB = legacyLists.find((l) => l.id === childB.id);
    expect(projectedRoot?.itemCount).toBe(2);
    expect((projectedChildB as unknown as { isPinned?: boolean })?.isPinned).toBe(true);
  });

  test("executeV2SearchApi supports includeCards=1, empty-query browse, missingPhoto, memosOnly, and 90s keepAlive", async () => {
    createItem(db, {
      ownerId,
      kind: "wine",
      title: "Vina Tondonia Reserva",
      year: 2012,
      heroImageUrl: "/curio/api/v1/media/wines/tondonia.webp",
      facets: { winery: "Lopez de Heredia" },
      privateState: { bottleQty: 3 },
    });
    createItem(db, {
      ownerId,
      kind: "wine",
      title: "Drunk Empty Bottle",
      year: 2015,
      heroImageUrl: "/curio/api/v1/media/wines/empty.webp",
      facets: { winery: "Empty Cellar" },
      privateState: { bottleQty: 0 },
    });
    const unphotographedBook = createItem(db, {
      ownerId,
      kind: "book",
      title: "Invisible Cities",
      brandOrCreator: "Italo Calvino",
      heroImageUrl: null,
      consumptionState: "consumed",
      rating: 10,
    });
    // Seed 1 stored embedding so hybrid semantic search exercises embedTexts(..., { keepAlive: "90s" })
    db.prepare(
      `INSERT INTO item_embeddings (item_id, model, dims, content_hash, vector)
       VALUES (?, ?, 1024, 'h1', ?)`
    ).run(
      unphotographedBook.item.id,
      V2_EMBEDDING_MODEL,
      Buffer.from(makeUnitVec(1024, 0).buffer)
    );
    createItem(db, {
      ownerId,
      kind: "note",
      subtype: "memo",
      title: "Passport renewal vault PIN reminder",
      isEncrypted: true,
    });

    const keepAlivesSeen: Array<string | number | undefined> = [];
    const mockClient: OllamaEmbedClient = {
      embedTexts: async (texts, opts) => {
        keepAlivesSeen.push(opts?.keepAlive);
        return texts.map(() => makeUnitVec(1024, 0));
      },
      releaseModel: async () => {},
      generateConceptBlurb: async () => null,
    };

    // 1. Empty-query faceted browse with includeCards=1 + missingPhoto=1
    const browseRes = await executeV2SearchApi(
      db,
      ownerId,
      new URLSearchParams("includeCards=1&missingPhoto=1"),
      { client: mockClient }
    );
    expect(browseRes.cards?.length).toBe(1);
    expect(browseRes.cards?.[0]?.save.id).toBe(unphotographedBook.item.id);
    expect(browseRes.facetCounts.total).toBe(3); // excludes encrypted memo from public vault count
    expect(browseRes.facetCounts.memos).toBe(1);
    expect(browseRes.facetCounts.missingPhoto).toBe(1);
    expect(browseRes.facetCounts.booksFiveStar).toBe(1);
    expect(browseRes.facetCounts.winesInStock).toBe(1); // bottleQty=0 wine excluded!

    // 2. Query search uses keepAlive: "90s"
    await executeV2SearchApi(
      db,
      ownerId,
      new URLSearchParams("q=Tondonia&includeCards=1"),
      { client: mockClient }
    );
    expect(keepAlivesSeen).toContain("90s");

    // 3. Owner-only Memos chip uses pure SQLite lexical search and never calls embedQuery
    const callsBeforeMemo = keepAlivesSeen.length;
    const memoRes = await executeV2SearchApi(
      db,
      ownerId,
      new URLSearchParams("q=Passport&memos=1&includeCards=1"),
      { client: mockClient }
    );
    expect(keepAlivesSeen.length).toBe(callsBeforeMemo);
    expect(memoRes.directMatches.length).toBe(1);
    expect(memoRes.directMatches[0]?.isEncrypted).toBe(true);
    expect(memoRes.cards?.[0]?.save.isPrivateMemo).toBe(true);
  });

  test("resolveExperienceDeepLink routes rooms and sibling mini-apps deterministically", () => {
    expect(
      resolveExperienceDeepLink(
        { coreType: "PRODUCT", typePath: "/food/wine", title: "Barolo" },
        { saveId: "wine-123" }
      )
    ).toMatchObject({
      roomId: "cellar",
      href: "/cellar?wine=wine-123",
      fullHref: "/curio/cellar?wine=wine-123",
      external: false,
    });

    expect(
      resolveExperienceDeepLink(
        { coreType: "BOOK", typePath: "/book", title: "Dune" },
        { saveId: "book-9" }
      )
    ).toMatchObject({
      roomId: "library",
      href: "/library?book=book-9",
      external: false,
    });

    expect(
      resolveExperienceDeepLink(
        { coreType: "MEDIA", typePath: "/media/movie", title: "Stalker" },
        { saveId: "film-4" }
      )
    ).toMatchObject({
      roomId: "cinema",
      href: "/cinema?film=film-4",
      external: false,
    });

    expect(
      resolveExperienceDeepLink(
        { coreType: "PLACE", typePath: "/place/restaurant", title: "Kronenhalle" },
        { saveId: "place-7" }
      )
    ).toMatchObject({
      roomId: "places",
      href: "/?board=places&view=map&item=place-7",
      external: false,
    });

    expect(
      resolveExperienceDeepLink({
        coreType: "PRODUCT",
        typePath: "/fashion/outerwear",
        coreStructuredData: { source: "closet" },
      })
    ).toMatchObject({
      roomId: "closet",
      fullHref: "/closet/",
      external: true,
    });

    expect(
      resolveExperienceDeepLink({
        coreType: "PRODUCT",
        typePath: "/product/electronics",
        coreStructuredData: { source: "purchase-hub", purchaseHubProductId: "ph-42" },
      })
    ).toMatchObject({
      roomId: "my-stuff",
      fullHref: "/my-stuff/item/ph-42",
      external: true,
    });

    expect(
      resolveExperienceDeepLink({
        coreType: "RECIPE",
        typePath: "/food/recipe",
        coreStructuredData: { source: "chef" },
      })
    ).toMatchObject({
      roomId: "chef",
      fullHref: "/chef/",
      external: true,
    });
  });

  test("handleV2GraphSuggestions uses real 1024-dim stored anchor vectors and excludes hard-sealed items", () => {
    const anchorBook = createItem(db, {
      ownerId,
      kind: "book",
      title: "The Architecture of Happiness",
    });
    const closeFilm = createItem(db, {
      ownerId,
      kind: "film",
      title: "Columbus",
    });
    const unrelatedItem = createItem(db, {
      ownerId,
      kind: "game",
      subtype: "videogame",
      title: "Doom Eternal",
    });
    const sealedChildQuote = createItem(db, {
      ownerId,
      kind: "note",
      subtype: "child_quote",
      title: "The moon is following our tram",
    });

    const insertVec = db.prepare(
      `INSERT INTO item_embeddings (item_id, model, dims, content_hash, vector)
       VALUES (?, 'bge-m3', 1024, 'hash', ?)`
    );
    insertVec.run(anchorBook.item.id, Buffer.from(makeUnitVec(1024, 3, 4).buffer));
    insertVec.run(closeFilm.item.id, Buffer.from(makeUnitVec(1024, 3, 4).buffer));
    insertVec.run(unrelatedItem.item.id, Buffer.from(makeUnitVec(1024, 99).buffer));
    // Even if a vector existed on a child_quote, suggestions must never return it
    insertVec.run(sealedChildQuote.item.id, Buffer.from(makeUnitVec(1024, 3, 4).buffer));

    const res = handleV2GraphSuggestions(db, ownerId, anchorBook.item.id);
    const ids = res.suggestions.map((s) => s.targetSaveId);
    expect(ids).toContain(closeFilm.item.id);
    expect(ids).not.toContain(unrelatedItem.item.id);
    expect(ids).not.toContain(sealedChildQuote.item.id);
  });

  test("ensureV2DefaultCollections heals places.query_spec_json and handleV2PlacesGeocodePost resolves Timeline then Nominatim", async () => {
    const placesCol = createCollection(db, ownerId, {
      title: "Places",
      slug: "places",
      querySpec: null,
    });
    db.prepare(`UPDATE collections SET query_spec_json = NULL WHERE id = ?`).run(
      placesCol.id
    );

    ensureV2DefaultCollections(db, ownerId);
    const healed = db
      .prepare(`SELECT query_spec_json FROM collections WHERE id = ?`)
      .get(placesCol.id) as { query_spec_json: string | null };
    expect(healed.query_spec_json).toBe(JSON.stringify({ kinds: ["place"] }));

    const placeTimeline = createItem(db, {
      ownerId,
      kind: "place",
      title: "Cafe Odeon",
      facets: { city: "Zurich" },
    });
    const placeNominatim = createItem(db, {
      ownerId,
      kind: "place",
      title: "Alhambra Mirador",
      facets: { city: "Granada" },
    });

    const mockFetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes(":8730/api/places")) {
        if (url.includes("Odeon")) {
          return new Response(
            JSON.stringify([
              {
                name: "Cafe Odeon",
                lat: 47.3673,
                lng: 8.5451,
                city: "Zurich",
                country: "Switzerland",
                score: 94,
              },
            ]),
            { status: 200 }
          );
        }
        return new Response(JSON.stringify([]), { status: 200 });
      }
      if (url.includes("nominatim.openstreetmap.org")) {
        return new Response(
          JSON.stringify([
            {
              lat: "37.1811",
              lon: "-3.5926",
              address: { city: "Granada", country: "Spain" },
            },
          ]),
          { status: 200 }
        );
      }
      return new Response("not found", { status: 404 });
    }) as typeof fetch;

    const geoRes = await handleV2PlacesGeocodePost(db, ownerId, {
      fetchFn: mockFetch,
      timelineApiUrl: "http://127.0.0.1:8730",
      delayMs: 0,
    });
    expect(geoRes.geocoded).toBe(2);
    expect(geoRes.timelineResolved).toBe(1);
    expect(geoRes.nominatimResolved).toBe(1);

    const updatedOdeon = db
      .prepare(`SELECT facets_json FROM items WHERE id = ?`)
      .get(placeTimeline.item.id) as { facets_json: string };
    expect(JSON.parse(updatedOdeon.facets_json)).toMatchObject({
      lat: 47.3673,
      lng: 8.5451,
      country: "Switzerland",
    });

    const updatedGranada = db
      .prepare(`SELECT facets_json FROM items WHERE id = ?`)
      .get(placeNominatim.item.id) as { facets_json: string };
    expect(JSON.parse(updatedGranada.facets_json)).toMatchObject({
      lat: 37.1811,
      lng: -3.5926,
    });
  });

  test("handleV2OrganizeInstagramTopics sends think: false and always releases model with keep_alive: 0", async () => {
    const detWatch = createItem(db, {
      ownerId,
      kind: "product",
      subtype: "watch",
      title: "Omega Speedmaster Reduced",
      tags: ["instagram"],
    });
    const ambigClip = createItem(db, {
      ownerId,
      kind: "media_clip",
      subtype: "reel",
      title: "Sunday morning estudio",
      summary: "Minimalist studio shelf composition",
      tags: ["instagram"],
    });
    expect(detWatch.item.id).toBeTruthy();

    const ollamaCalls: Array<Record<string, unknown>> = [];
    const mockFetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
      ollamaCalls.push(body);
      if (body.keep_alive === 0) {
        return new Response(JSON.stringify({ done: true }), { status: 200 });
      }
      return new Response(
        JSON.stringify({
          message: {
            content: JSON.stringify({
              assignments: [{ id: ambigClip.item.id, topic: "instagram-art" }],
            }),
          },
        }),
        { status: 200 }
      );
    }) as typeof fetch;

    const orgRes = await handleV2OrganizeInstagramTopics(db, ownerId, {
      fetchFn: mockFetch,
      ollamaBaseUrl: "http://127.0.0.1:11434",
      model: "gemma4:12b-it-qat",
    });

    expect(orgRes.classifiedWithLlm).toBe(1);
    expect(orgRes.topics.map((t) => t.slug)).toEqual([
      "instagram-watches",
      "instagram-art",
    ]);
    expect(ollamaCalls.length).toBe(2);
    expect(ollamaCalls[0]?.think).toBe(false);
    expect(ollamaCalls[1]?.keep_alive).toBe(0);
  });

  test("drainPendingV2Jobs reconciles already-current embed jobs, batches remaining vectors, skips child_quote, and releases model once", async () => {
    const alreadyEmbedded = createItem(db, {
      ownerId,
      kind: "book",
      title: "A Pattern Language",
      brandOrCreator: "Christopher Alexander",
    });
    const needsEmbedA = createItem(db, {
      ownerId,
      kind: "film",
      title: "In the Mood for Love",
      brandOrCreator: "Wong Kar-wai",
    });
    const needsEmbedB = createItem(db, {
      ownerId,
      kind: "wine",
      title: "Chateau Musar",
      year: 2016,
    });
    const childQuote = handleV2CaptureQuote(db, ownerId, {
      quoteText: "Daddy, clouds are just sky pillows",
    });
    expect(childQuote.status).toBe(201);

    // Pre-populate current hash embedding for alreadyEmbedded, then enqueue stale job
    const text = renderSemanticDoc({
      title: alreadyEmbedded.item.title,
      kind: alreadyEmbedded.item.kind,
      subtype: alreadyEmbedded.item.subtype,
      brandOrCreator: alreadyEmbedded.item.brand_or_creator,
    });
    const hash = semanticDocHash(text, V2_EMBEDDING_MODEL);
    db.prepare(
      `INSERT INTO item_embeddings (item_id, model, dims, content_hash, vector)
       VALUES (?, ?, 1024, ?, ?)`
    ).run(
      alreadyEmbedded.item.id,
      V2_EMBEDDING_MODEL,
      hash,
      Buffer.from(makeUnitVec(1024, 1).buffer)
    );

    let batchCalls = 0;
    let releaseCalls = 0;
    const mockEmbedClient: OllamaEmbedClient = {
      embedTexts: async (texts) => {
        batchCalls++;
        return texts.map((_, idx) => makeUnitVec(1024, idx + 2));
      },
      releaseModel: async () => {
        releaseCalls++;
      },
      generateConceptBlurb: async () => null,
    };

    const drainRes = await drainPendingV2Jobs(db, {
      queues: ["embed"],
      drainAll: true,
      embedClient: mockEmbedClient,
    });

    expect(drainRes.reconciledEmbedJobs).toBe(1);
    expect(batchCalls).toBe(1); // 2 unembedded items embedded in 1 vectorized batch call
    expect(releaseCalls).toBe(1); // released once in finally
    expect(drainRes.remainingQueued).toBe(0);

    const embCount = (
      db.prepare(`SELECT count(*) AS c FROM item_embeddings`).get() as { c: number }
    ).c;
    expect(embCount).toBe(3); // alreadyEmbedded + needsEmbedA + needsEmbedB (never child_quote)
  });

  test("handleV2AspectTile, isHardSealed, and shareProjection enforce nested media confinement, redaction, and CoS gates", async () => {
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "curio-share-v88-"));
    try {
      const winesDir = path.join(tmpRoot, "wines");
      const quotesDir = path.join(tmpRoot, "quotes");
      fs.mkdirSync(winesDir, { recursive: true });
      fs.mkdirSync(quotesDir, { recursive: true });
      fs.writeFileSync(path.join(winesDir, "bottle-62.webp"), "RIFFWEBPVP8 ");
      fs.writeFileSync(path.join(quotesDir, "voice.webm"), "WEBM");

      const wine = createItem(db, {
        ownerId,
        kind: "wine",
        title: "Pingus 2018 https://secret-merchant.example/order/999",
        year: 2018,
        heroImageUrl: "/curio/api/v1/media/wines/bottle-62.webp",
        personalNotes: "Paid 650 CHF, hidden in bottom rack B4",
        pricePaidCents: 65000,
        pricePaidCurrency: "CHF",
        locationLabel: "Cellar Rack B4",
        facets: {
          winery: "Dominio de Pingus",
          region: "Ribera del Duero",
          country: "Spain",
          varietals: ["Tempranillo"],
          tastingNotes: ["Blackberry", "Graphite"],
        },
        privateState: {
          bottleQty: 2,
        },
      });

      const igQuote = createItem(db, {
        ownerId,
        kind: "note",
        subtype: "quote",
        title: "Design is how it works",
        facets: { quoteText: "Design is how it works" },
      });
      const matildaRes = handleV2CaptureQuote(db, ownerId, {
        quoteText: "Bees wear yellow pajamas",
      });
      const matildaId = (matildaRes.body.save as { id: string }).id;
      const matildaRow = db
        .prepare(`SELECT * FROM items WHERE id = ?`)
        .get(matildaId) as V2ItemRow;
      const igQuoteRow = db
        .prepare(`SELECT * FROM items WHERE id = ?`)
        .get(igQuote.item.id) as V2ItemRow;

      expect(isHardSealed(matildaRow)).toBe(true);
      expect(isHardSealed(igQuoteRow)).toBe(false);

      // Aspect tile includes wine + igQuote, excludes hard-sealed child_quote
      const tile = handleV2AspectTile(db);
      expect(tile.aspect.seedHex).toBe("#C88E3E");
      expect(tile.widget.compactMetric).toBe("2");
      expect(tile.widget.media?.paths).toEqual([
        "/curio/api/v1/media/wines/bottle-62.webp",
      ]);

      // Internal share auth check
      expect(
        verifyInternalShareAuth("wrong-tok", { token: "correct-secret-token" }).ok
      ).toBe(false);
      expect(
        verifyInternalShareAuth("correct-secret-token", {
          token: "correct-secret-token",
        }).ok
      ).toBe(true);

      // Wine share projection resolves nested wines/bottle-62.webp and strips prices/notes/locations/URLs
      const wineProj = handleV2InternalShareProject(db, {
        app: "cellar",
        ref: wine.item.id,
        ownerId,
        mediaRoot: tmpRoot,
      });
      expect(wineProj.status).toBe(200);
      const proj = (wineProj.body as { projection: { images: Record<string, string>; data: Record<string, unknown> } }).projection;
      expect(proj.images.bottle).toBe("wines/bottle-62.webp");
      expect(proj.data.title).toBe("Pingus 2018");
      expect(JSON.stringify(proj)).not.toContain("650");
      expect(JSON.stringify(proj)).not.toContain("Rack B4");
      expect(JSON.stringify(proj)).not.toContain("secret-merchant");

      // Hard-sealed child_quote and m-said board are strictly blocked (404)
      expect(
        handleV2InternalShareProject(db, {
          app: "curio_item",
          ref: matildaId,
          ownerId,
          mediaRoot: tmpRoot,
        }).status
      ).toBe(404);
      expect(
        handleV2InternalShareProject(db, {
          app: "curio_board",
          ref: "m-said",
          ownerId,
          mediaRoot: tmpRoot,
        }).status
      ).toBe(404);

      // Public/gated tiers require CoS approval (403 home_tier_only)
      const publicAttempt = await handleV2MintCurioShare(
        db,
        ownerId,
        { app: "cellar", ref: wine.item.id, tier: "public" },
        { token: "mint-tok", mediaRoot: tmpRoot }
      );
      expect(publicAttempt.status).toBe(403);
      expect(publicAttempt.body.error).toBe("home_tier_only");

      // Home tier mints via internal share service
      const homeMint = await handleV2MintCurioShare(
        db,
        ownerId,
        { app: "cellar", ref: wine.item.id, tier: "home", ttl_days: 30 },
        {
          token: "mint-tok",
          mediaRoot: tmpRoot,
          mintUrl: "http://127.0.0.1:8768/internal/shares/mint-home",
          fetchFn: (async () =>
            new Response(
              JSON.stringify({
                ok: true,
                share_id: "sh_home_1",
                url: "https://data.carlosgmt.com/s/sh_home_1",
              }),
              { status: 200 }
            )) as unknown as typeof fetch,
        }
      );
      expect(homeMint.status).toBe(200);
      expect(homeMint.body.url).toBe("https://data.carlosgmt.com/s/sh_home_1");
    } finally {
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
  });

  test("handleV2InternalMcpDispatch enforces default-deny cellar/instagramSaves, blocks child_quote, runs all 6 tools, and writes audit rows", async () => {
    const book = createItem(db, {
      ownerId,
      kind: "book",
      title: "The Timeless Way of Building",
    });
    const wine = createItem(db, {
      ownerId,
      kind: "wine",
      title: "Ridge Monte Bello",
    });
    const igClip = createItem(db, {
      ownerId,
      kind: "artwork",
      title: "Instagram brutalist facade",
      observation: {
        sourceSystem: "instagram",
        externalId: "sc_123",
        ingestionChannel: "sync",
        sourceRole: "reference_clip",
      },
    });
    const matilda = handleV2CaptureQuote(db, ownerId, {
      quoteText: "My shadow is sleeping under my shoes",
    });
    expect(matilda.status).toBe(201);

    // Default scopes: cellar & instagramSaves are false
    const initialScopes = getUserMcpScopes(ownerId, db);
    expect(initialScopes.scopes.cellar).toBe(false);
    expect(initialScopes.scopes.instagramSaves).toBe(false);

    const searchLocked = await handleV2InternalMcpDispatch(
      db,
      { tool: "curio_search_taste", arguments: { query: "", limit: 20 } },
      { ownerId }
    );
    expect(searchLocked.status).toBe(200);
    const lockedTitles = (
      (searchLocked.body.result as { results: Array<{ title: string }> }).results
    ).map((r) => r.title);
    expect(lockedTitles).toContain(book.item.id ? "The Timeless Way of Building" : "");
    expect(lockedTitles).not.toContain("Ridge Monte Bello");
    expect(lockedTitles).not.toContain("Instagram brutalist facade");
    expect(lockedTitles).not.toContain("My shadow is sleeping under my shoes");

    // Unlock cellar & instagramSaves; child_quote MUST still remain excluded
    setUserMcpScopes(ownerId, { cellar: true, instagramSaves: true }, db);
    const searchUnlocked = await handleV2InternalMcpDispatch(
      db,
      { tool: "curio_search_taste", arguments: { query: "", limit: 20 } },
      { ownerId }
    );
    const unlockedTitles = (
      (searchUnlocked.body.result as { results: Array<{ title: string }> }).results
    ).map((r) => r.title);
    expect(unlockedTitles).toContain("Ridge Monte Bello");
    expect(unlockedTitles).toContain("Instagram brutalist facade");
    expect(unlockedTitles).not.toContain("My shadow is sleeping under my shoes");

    // Exercise remaining 5 MCP tools (capture, telemetry, list_boards, taste_graph, music_digest)
    const capRes = await handleV2InternalMcpDispatch(
      db,
      {
        tool: "curio_capture_item",
        arguments: { content: "Solaris by Andrei Tarkovsky", typePath: "/media/movie" },
      },
      { ownerId }
    );
    expect(capRes.status).toBe(200);

    const telRes = await handleV2InternalMcpDispatch(
      db,
      { tool: "curio_get_telemetry", arguments: { detailed: true } },
      { ownerId }
    );
    expect(telRes.status).toBe(200);
    expect((telRes.body.result as { counts: { items: number } }).counts.items).toBeGreaterThanOrEqual(4);

    const boardsRes = await handleV2InternalMcpDispatch(
      db,
      { tool: "curio_list_boards", arguments: { visibility: "ALL" } },
      { ownerId }
    );
    expect(boardsRes.status).toBe(200);

    const graphRes = await handleV2InternalMcpDispatch(
      db,
      { tool: "get_user_taste_graph", arguments: { limit: 25, includeClusters: true } },
      { ownerId }
    );
    expect(graphRes.status).toBe(200);

    const digestRes = await handleV2InternalMcpDispatch(
      db,
      { tool: "curio_get_music_digest", arguments: { period: "4w" } },
      { ownerId }
    );
    expect(digestRes.status).toBe(200);

    // Every MCP tool invocation (+ scope.update) recorded an audit event
    const recentAudit = getRecentMcpAudit(ownerId, 20, db);
    expect(recentAudit.length).toBe(8);

    // Also exercise callCurioInternalMcp HTTP proxy transport with X-Curio-Sync-Secret
    let seenSecret = "";
    const proxiedTelemetry = (await callCurioInternalMcp(
      "curio_get_telemetry",
      { detailed: false },
      {
        endpointUrl: "http://127.0.0.1:3000/curio/api/v1/internal/mcp",
        syncSecret: "test-sync-secret-v88",
        fetchFn: (async (_url: RequestInfo | URL, init?: RequestInit) => {
          const hdrs = new Headers(init?.headers);
          seenSecret = hdrs.get("X-Curio-Sync-Secret") ?? "";
          const body = JSON.parse(String(init?.body ?? "{}"));
          const dispatched = await handleV2InternalMcpDispatch(db, body, {
            ownerId,
          });
          return new Response(JSON.stringify(dispatched.body), {
            status: dispatched.status,
            headers: { "Content-Type": "application/json" },
          });
        }) as unknown as typeof fetch,
      }
    )) as { counts: { items: number } };
    expect(seenSecret).toBe("test-sync-secret-v88");
    expect(proxiedTelemetry.counts.items).toBeGreaterThanOrEqual(4);
    expect(wine.item.id).toBeTruthy();
  });

  test("handleV2InternalCurio* enforces Gateway allowlist, wishlist-only products, and place GPS stripping", async () => {
    // Owned product (Purchase Hub) must NOT be exposed via Agent Gateway curio:read
    const ownedProduct = createItem(db, {
      ownerId,
      kind: "product",
      title: "Mac Mini M4",
      stance: "owned",
    });
    const placeWithGps = createItem(db, {
      ownerId,
      kind: "place",
      title: "Kronenhalle",
      facets: {
        city: "Zurich",
        country: "Switzerland",
        address: "Ramistrasse 4",
        lat: 47.3667,
        lng: 8.5446,
      },
    });

    // Disallowed kind returns 422 with allowed_values
    const badKind = await handleV2InternalCurioSaveItem(
      db,
      ownerId,
      { kind: "wine", title: "Forbidden Wine" },
      "openclaw"
    );
    expect(badKind.status).toBe(422);
    expect(badKind.body.allowed_values).toBeDefined();

    // Product with saved_ref is rejected (must be wishlist)
    const badProductStance = await handleV2InternalCurioSaveItem(
      db,
      ownerId,
      { kind: "product", title: "Teenage Engineering TP-7", stance: "saved_ref" },
      "openclaw"
    );
    expect(badProductStance.status).toBe(422);

    // Valid wishlist product save succeeds
    const okProduct = await handleV2InternalCurioSaveItem(
      db,
      ownerId,
      { kind: "product", title: "Teenage Engineering TP-7", stance: "wishlist" },
      "openclaw"
    );
    expect(okProduct.status).toBe(201);

    const listRes = handleV2InternalCurioListItems(db, ownerId, {});
    expect(listRes.status).toBe(200);
    const items = listRes.body.items as Array<{ id: string; meta: Record<string, unknown> }>;
    const ids = items.map((i) => i.id);
    expect(ids).toContain(placeWithGps.item.id);
    expect(ids).not.toContain(ownedProduct.item.id);

    // Place projection strips street address and raw lat/lng
    const getPlace = handleV2InternalCurioGetItem(db, ownerId, placeWithGps.item.id);
    expect(getPlace.status).toBe(200);
    const placeJson = JSON.stringify(getPlace.body.item);
    expect(placeJson).toContain("Zurich");
    expect(placeJson).not.toContain("Ramistrasse");
    expect(placeJson).not.toContain("47.3667");

    // Owned product returns 404 on direct get
    expect(handleV2InternalCurioGetItem(db, ownerId, ownedProduct.item.id).status).toBe(
      404
    );

    // Artwork save via Gateway uses canonical null subtype -> /product/art
    const okArtwork = await handleV2InternalCurioSaveItem(
      db,
      ownerId,
      { kind: "artwork", title: "Nighthawks", creator: "Edward Hopper" },
      "openclaw"
    );
    expect(okArtwork.status).toBe(201);
    const artRow = db
      .prepare(`SELECT subtype FROM items WHERE id = ?`)
      .get((okArtwork.body.item as { id: string }).id) as { subtype: string | null };
    expect(artRow.subtype).toBeNull();
  });

  test("regression guards: MCP privateMemos + includePrivate, child_quote graph & m-said locks, capture stance/image/extension, and HTTPS poster proxy", async () => {
    // 1. MCP privateMemos scope + includePrivate flag
    const capSecret = await handleV2InternalMcpDispatch(
      db,
      {
        tool: "curio_capture_item",
        arguments: {
          content: "Swiss tax dossier PIN backup note",
          title: "Swiss Tax Memo",
          isPrivateMemo: true,
        },
      },
      { ownerId }
    );
    expect(capSecret.status).toBe(200);

    // Locked by default even if caller requests includePrivate: true
    const lockedMemoSearch = await handleV2InternalMcpDispatch(
      db,
      {
        tool: "curio_search_taste",
        arguments: { query: "Swiss Tax", includePrivate: true },
      },
      { ownerId }
    );
    expect(
      (lockedMemoSearch.body.result as { items: Array<{ title: string }> }).items.map(
        (i) => i.title
      )
    ).not.toContain("Swiss Tax Memo");

    // Unlock privateMemos: still excluded when includePrivate is false (default), included when includePrivate is true
    setUserMcpScopes(ownerId, { privateMemos: true }, db);
    const defaultNoPrivate = await handleV2InternalMcpDispatch(
      db,
      {
        tool: "curio_search_taste",
        arguments: { query: "Swiss Tax", includePrivate: false },
      },
      { ownerId }
    );
    expect(
      (defaultNoPrivate.body.result as { items: Array<{ title: string }> }).items.map(
        (i) => i.title
      )
    ).not.toContain("Swiss Tax Memo");

    let embedCalledOnMemo = false;
    const explicitPrivate = await handleV2InternalMcpDispatch(
      db,
      {
        tool: "curio_search_taste",
        arguments: { query: "Swiss Tax", includePrivate: true },
      },
      {
        ownerId,
        embedClient: {
          embedTexts: async () => {
            embedCalledOnMemo = true;
            return [];
          },
          releaseModel: async () => {},
          generateConceptBlurb: async () => null,
        },
      }
    );
    expect(embedCalledOnMemo).toBe(false);
    const foundMemos = (
      explicitPrivate.body.result as {
        items: Array<{ title: string; isPrivateMemo: boolean }>;
      }
    ).items;
    expect(foundMemos.some((i) => i.title === "Swiss Tax Memo" && i.isPrivateMemo)).toBe(
      true
    );

    // 2. Hard-sealed child_quote excluded from handleV2GraphNodesEdges & handleV2GraphClusters, and m-said locked to PRIVATE
    const matildaQuote = handleV2CaptureQuote(db, ownerId, {
      quoteText: "Stars are little night lamps",
    });
    const matildaId = (matildaQuote.body.save as { id: string }).id;
    const nodesEdges = handleV2GraphNodesEdges(db, ownerId);
    expect(nodesEdges.nodes.map((n) => n.id)).not.toContain(matildaId);
    const clusters = handleV2GraphClusters(db, ownerId);
    expect(clusters.clusters.flatMap((c) => c.saveIds)).not.toContain(matildaId);

    const mSaidCol = db
      .prepare(`SELECT id FROM collections WHERE owner_id = ? AND slug = 'm-said'`)
      .get(ownerId) as { id: string };
    expect(() =>
      updateCollection(db, mSaidCol.id, ownerId, { visibility: "PUBLIC" })
    ).toThrow("FORBIDDEN");

    // 3. handleV2OmniboxCapture preserves QuickAddRail stance (wishlist/owned), Chrome Extension title/notes, and pasted heroImageUrl
    const wishCapture = await handleV2OmniboxCapture(
      db,
      ownerId,
      {
        input: "https://shop.example.com/lamp",
        title: "Akari 1AD Table Lamp",
        notes: "Check dimensions for Madrid study",
        stance: "wishlist",
        wishlist: true,
        channel: "chrome_extension",
      },
      { skipNetwork: true }
    );
    expect(wishCapture.status).toBe(201);
    const wishId = String(wishCapture.body.entity_id);
    const wishRow = db
      .prepare(`SELECT title, stance, personal_notes FROM items WHERE id = ?`)
      .get(wishId) as { title: string; stance: string; personal_notes: string | null };
    expect(wishRow).toEqual({
      title: "Akari 1AD Table Lamp",
      stance: "wishlist",
      personal_notes: "Check dimensions for Madrid study",
    });

    const pastedImg = await handleV2OmniboxCapture(
      db,
      ownerId,
      {
        input: "Pasted Image",
        heroImageUrl: "/curio/uploads/pasted-sketch.png",
        forcedTypePath: "/media/image",
        stance: "saved_ref",
      },
      { skipNetwork: true }
    );
    expect(pastedImg.status).toBe(201);
    expect(pastedImg.body.is_private_memo).toBe(false);
    const pastedRow = db
      .prepare(`SELECT kind, subtype, hero_image_url, is_encrypted FROM items WHERE id = ?`)
      .get(String(pastedImg.body.entity_id)) as {
      kind: string;
      subtype: string | null;
      hero_image_url: string | null;
      is_encrypted: number;
    };
    expect(pastedRow).toEqual({
      kind: "media_clip",
      subtype: "image",
      hero_image_url: "/curio/uploads/pasted-sketch.png",
      is_encrypted: 0,
    });

    // 4. toSameOriginMediaUrl wraps remote HTTPS book covers & film posters via Curio's SSRF-safe media proxy
    expect(toSameOriginMediaUrl("https://image.tmdb.org/t/p/w500/poster.jpg")).toBe(
      "/curio/api/v1/media/proxy?url=https%3A%2F%2Fimage.tmdb.org%2Ft%2Fp%2Fw500%2Fposter.jpg"
    );
    expect(toSameOriginMediaUrl("/api/v1/media/wines/bottle.webp")).toBe(
      "/curio/api/v1/media/wines/bottle.webp"
    );
    expect(toSameOriginMediaUrl("http://insecure.example.com/a.jpg")).toBeNull();

    // 5. computePortalCountsFromVault keeps dock counts consistent across / and standalone rooms
    const countsFromFacets = computePortalCountsFromVault(
      [
        { slug: "cellar", itemCount: 48 },
        { slug: "books", itemCount: 104 },
        { slug: "m-said", itemCount: 5 },
      ],
      {
        total: 1795,
        memos: 0,
        missingPhoto: 12,
        closet: 210,
        wearLogs: 90,
        myStuff: 560,
        byStance: { owned: 900, wishlist: 40, saved_ref: 855 },
        byKind: { wine: 62, book: 97, film: 93, music: 171, place: 133 },
        booksReading: 3,
        booksFinished: 60,
        booksFiveStar: 18,
        filmsWatched: 80,
        filmsWatchlist: 13,
        placesMapped: 120,
        placesUnmapped: 13,
        winesInStock: 48,
        artPieces: 4,
        artOwned: 3,
        artWishlist: 1,
        artLiked: 0,
      }
    );
    expect(countsFromFacets).toEqual({
      cellar: 62,
      library: 97,
      cinema: 93,
      music: 171,
      art: 4,
      places: 133,
      "m-said": 5,
    });
  });
});
