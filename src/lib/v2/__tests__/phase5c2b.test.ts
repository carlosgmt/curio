import { beforeEach, describe, expect, test } from "bun:test";
import Database from "better-sqlite3";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { applyV2Schema } from "@/db/v2/ddl";
import { seedV2Defaults } from "@/db/v2/seeds";
import { createItem } from "@/lib/v2/items/service";
import { createCollection, addItemToCollection } from "@/lib/v2/collections/service";
import {
  handleV2DeduplicateBooksPost,
  handleV2FilmAffinitySync,
  handleV2GoodreadsSync,
  handleV2InstagramAuthPost,
  handleV2InstagramDelete,
  handleV2InstagramGet,
  handleV2LogBookPost,
  handleV2LogFilmPost,
  handleV2SyncListStatuses,
} from "@/lib/v2/api/verticals";
import {
  handleV2ExportData,
  handleV2ExportMyMaps,
  handleV2ExportYtMusic,
  handleV2GraphClusters,
  handleV2GraphNodesEdges,
  handleV2GraphShortestPath,
  handleV2GraphSuggestions,
  handleV2ListPurchase,
  handleV2OnboardingPost,
  handleV2SystemTelemetry,
  handleV2TypesGet,
  handleV2UcpCheckout,
} from "@/lib/v2/api/graphExport";
import { PolymorphicCard, type CardData } from "@/components/cards/PolymorphicCard";
import { WineSommelierMode } from "@/components/lightbox/modes/WineSommelierMode";
import { VinylCulturalMode } from "@/components/lightbox/modes/VinylCulturalMode";
import { resolveWineQuery } from "@/lib/enrichment/providers/products";

function setupMemoryDb(): { db: Database.Database; ownerId: string; guestId: string } {
  const db = new Database(":memory:");
  applyV2Schema(db, { isMemory: true });
  seedV2Defaults(db);
  const ownerId = "owner-p5c2b";
  const guestId = "guest-p5c2b";
  db.prepare(`INSERT INTO users (id, email, username, display_name, affiliate_tags) VALUES (?, ?, ?, ?, ?)`).run(
    ownerId,
    "p5c2b@test.local",
    "carlos",
    "Carlos",
    JSON.stringify({ amazon: "curio-20" })
  );
  db.prepare(`INSERT INTO users (id, email, username, display_name) VALUES (?, ?, ?, ?)`).run(
    guestId,
    "guest@test.local",
    "visitor",
    "Visitor"
  );
  return { db, ownerId, guestId };
}

function encodeFloat32Vector(nums: number[]): Buffer {
  const f32 = new Float32Array(nums);
  return Buffer.from(f32.buffer);
}

describe("Curio v2 Sub-Phase 5C-2B: Verticals, Graph/Export & Honest UI", () => {
  let db: Database.Database;
  let ownerId: string;
  let guestId: string;

  beforeEach(() => {
    const s = setupMemoryDb();
    db = s.db;
    ownerId = s.ownerId;
    guestId = s.guestId;
  });

  test("handleV2SyncListStatuses and Instagram auth lifecycle work on v2", () => {
    const statuses = handleV2SyncListStatuses(db, ownerId);
    expect(statuses.success).toBe(true);
    expect(statuses.sources.map((s) => s.sourceId)).toEqual([
      "purchase_hub",
      "closet",
      "chef",
      "letterboxd",
      "instagram",
      "music_digest",
    ]);

    try {
      const saved = handleV2InstagramAuthPost(db, ownerId, {
        cookie: "sessionid=test-ig-cookie; ds_user_id=99",
        igUsername: "curio_tester",
      });
      expect(saved.success).toBe(true);
      expect(saved.configured).toBe(true);

      const getRes = handleV2InstagramGet(db, ownerId);
      expect(getRes.configured).toBe(true);
      expect(getRes.instagramUsername).toBe("curio_tester");
      expect(getRes.authStatus).toBe("ok");

      const delRes = handleV2InstagramDelete(db, ownerId);
      expect(delRes.success).toBe(true);

      const after = handleV2InstagramGet(db, ownerId);
      expect(after.configured).toBe(false);
      expect(after.authStatus).toBe("unconfigured");
    } finally {
      handleV2InstagramDelete(db, ownerId);
    }
  });

  test("handleV2LogBookPost and handleV2DeduplicateBooksPost merge duplicates accurately", async () => {
    const logged = await handleV2LogBookPost(
      db,
      ownerId,
      {
        title: "The Waves",
        author: "Virginia Woolf",
        readingStatus: "FINISHED",
        bookSource: "OWNED",
        rating: 5,
      },
      { skipNetwork: true }
    );
    expect(logged.status).toBe(201);
    expect(logged.body.success).toBe(true);

    // Create a raw duplicate book item directly in items to test deduplication
    const dup = createItem(db, {
      ownerId,
      kind: "book",
      subtype: "book",
      title: "The Waves",
      brandOrCreator: "Virginia Woolf",
      stance: "saved_ref",
    });
    expect(dup.item.id).toBeTruthy();

    const dryRun = handleV2DeduplicateBooksPost(db, ownerId, true);
    expect(dryRun.dryRun).toBe(true);
    expect(dryRun.mergedGroups).toBe(1);
    expect(dryRun.mergedSavesRemoved).toBe(1);

    const live = handleV2DeduplicateBooksPost(db, ownerId, false);
    expect(live.dryRun).toBe(false);
    expect(live.mergedGroups).toBe(1);
    expect(live.mergedSavesRemoved).toBe(1);

    const activeCount = (
      db
        .prepare(
          `SELECT COUNT(*) AS cnt FROM items WHERE owner_id = ? AND kind = 'book' AND archived_at IS NULL`
        )
        .get(ownerId) as { cnt: number }
    ).cnt;
    expect(activeCount).toBe(1);
  });

  test("handleV2GoodreadsSync supports CSV import and rejects retired RSS mode", async () => {
    const rssAttempt = await handleV2GoodreadsSync(db, ownerId, "POST", {
      goodreadsUserId: "12345",
    });
    expect(rssAttempt.status).toBe(400);
    expect(rssAttempt.body.code).toBe("GOODREADS_CSV_REQUIRED");

    const csvText = [
      "Book Id,Title,Author,Additional Authors,ISBN,ISBN13,My Rating,Average Rating,Publisher,Binding,Number of Pages,Year Published,Original Publication Year,Date Read,Date Added,Bookshelves,Exclusive Shelf,My Review",
      '991,"Invisible Cities","Italo Calvino","","0156453800","9780156453806",5,4.2,"Harcourt","Paperback",165,1974,1972,2026/05/01,2026/05/01,favorites,read,"Beautiful prose."',
    ].join("\n");

    const okRes = await handleV2GoodreadsSync(db, ownerId, "POST", { csvText });
    expect(okRes.status).toBe(200);
    expect(okRes.body.success).toBe(true);
    expect(okRes.body.mode).toBe("csv");
    expect(okRes.body.recordsProcessed).toBe(1);
  });

  test("handleV2LogFilmPost and handleV2FilmAffinitySync import and persist films on v2", async () => {
    const logged = await handleV2LogFilmPost(
      db,
      ownerId,
      {
        title: "Stalker",
        director: "Andrei Tarkovsky",
        releaseYear: 1979,
        watchStatus: "WATCHED",
        rating: 5,
      },
      { skipNetwork: true }
    );
    expect(logged.status).toBe(201);
    expect(logged.body.success).toBe(true);

    const csvText = [
      "Title,Year,Director,Rating,WatchedDate",
      '"Chungking Express",1994,"Wong Kar-wai",9,2026-06-01',
    ].join("\n");

    const faRes = await handleV2FilmAffinitySync(db, ownerId, "POST", { csvText });
    expect(faRes.status).toBe(200);
    expect(faRes.body.success).toBe(true);
    expect(faRes.body.mode).toBe("csv");
    expect(faRes.body.recordsProcessed).toBe(1);
  });

  test("graph handlers compute nodes, shortest paths, clusters, and suggestions without leaking encrypted memos", () => {
    const a = createItem(db, {
      ownerId,
      kind: "book",
      subtype: "book",
      title: "The Poetics of Space",
      primaryDomain: "architecture",
    }).item;
    const b = createItem(db, {
      ownerId,
      kind: "artwork",
      subtype: "architecture",
      title: "Therme Vals",
      primaryDomain: "architecture",
    }).item;
    const c = createItem(db, {
      ownerId,
      kind: "place",
      subtype: "spot",
      title: "Vals Thermal Baths",
      primaryDomain: "architecture",
    }).item;
    const memo = createItem(db, {
      ownerId,
      kind: "note",
      subtype: "memo",
      title: "Private Secret PIN",
      isEncrypted: true,
    }).item;

    db.prepare(
      `INSERT INTO item_edges (id, owner_id, from_item_id, to_item_id, relation_type, origin, status)
       VALUES (?, ?, ?, ?, 'INSPIRED_BY', 'manual', 'active')`
    ).run("edge-ab", ownerId, a.id, b.id);
    db.prepare(
      `INSERT INTO item_edges (id, owner_id, from_item_id, to_item_id, relation_type, origin, status)
       VALUES (?, ?, ?, ?, 'EXHIBITED_AT', 'manual', 'active')`
    ).run("edge-bc", ownerId, b.id, c.id);

    // Seed near-identical embeddings on A & C and also on memo (to verify memo exclusion)
    const vec = encodeFloat32Vector([0.9, 0.1, 0.0]);
    const insertEmb = db.prepare(
      `INSERT INTO item_embeddings (item_id, model, dims, content_hash, vector) VALUES (?, 'test-vec', 3, ?, ?)`
    );
    insertEmb.run(a.id, "hash-a", vec);
    insertEmb.run(c.id, "hash-c", encodeFloat32Vector([0.89, 0.11, 0.0]));
    insertEmb.run(memo.id, "hash-m", vec);

    const graph = handleV2GraphNodesEdges(db, ownerId);
    expect(graph.success).toBe(true);
    expect(graph.nodeCount).toBe(4);
    expect(graph.edgeCount).toBe(2);

    const shortest = handleV2GraphShortestPath(db, ownerId, a.id, c.id);
    expect(shortest.status).toBe(200);
    expect(shortest.body.found).toBe(true);
    expect(shortest.body.hops).toBe(2);
    expect(shortest.body.path).toEqual([a.id, b.id, c.id]);

    const suggestions = handleV2GraphSuggestions(db, ownerId, null, 0.9, 10);
    expect(suggestions.success).toBe(true);
    expect(suggestions.suggestions.length).toBeGreaterThanOrEqual(1);
    const serialized = JSON.stringify(suggestions.suggestions);
    expect(serialized).not.toContain(memo.id);
    expect(serialized).not.toContain("Private Secret PIN");

    const clusters = handleV2GraphClusters(db, ownerId);
    expect(clusters.success).toBe(true);
    expect(clusters.clusters.some((cl) => cl.label === "architecture")).toBe(true);
  });

  test("export handlers build full backup, MyMaps KML places, and YT Music tracklist respecting privacy", () => {
    const place = createItem(db, {
      ownerId,
      kind: "place",
      subtype: "spot",
      title: "Café Central",
      summary: "Historic coffeehouse",
      facets: { lat: 48.2102, lng: 16.3654, address: "Herrengasse 14, Vienna" },
    }).item;
    const track = createItem(db, {
      ownerId,
      kind: "music",
      subtype: "track",
      title: "Blue in Green",
      brandOrCreator: "Miles Davis",
      canonicalUrl: "https://www.youtube.com/watch?v=test",
    }).item;
    const secretPlace = createItem(db, {
      ownerId,
      kind: "place",
      subtype: "spot",
      title: "Hidden Safe House",
      isEncrypted: true,
      facets: { lat: 40.0, lng: -3.0 },
    }).item;

    const board = createCollection(db, ownerId, {
      title: "Vienna & Jazz",
      slug: "vienna-jazz",
      visibility: "PUBLIC",
    });
    addItemToCollection(db, board.id, place.id);
    addItemToCollection(db, board.id, track.id);
    addItemToCollection(db, board.id, secretPlace.id);

    const exported = handleV2ExportData(db, ownerId, board.slug);
    expect(exported.saves.length).toBe(3);
    expect(exported.lists.length).toBeGreaterThanOrEqual(1);
    expect(exported.boardJsonLd?.slug).toBe("vienna-jazz");
    expect(exported.boardJsonLd?.jsonLd).toBeTruthy();

    const mapsPublic = handleV2ExportMyMaps(db, board.slug, null, false);
    expect(mapsPublic.status).toBe(200);
    const places = mapsPublic.body.places as Array<Record<string, any>>;
    expect(places.length).toBe(1);
    expect(places[0].title).toBe("Café Central");
    expect(places[0].lat).toBeCloseTo(48.2102, 4);

    const ytRes = handleV2ExportYtMusic(db, board.slug, guestId, true, "Curated Jazz");
    expect(ytRes.status).toBe(200);
    expect(ytRes.body.trackCount).toBe(1);
    expect(ytRes.body.playlistTitle).toBe("Curated Jazz");
    const tracks = ytRes.body.tracks as Array<Record<string, any>>;
    expect(tracks[0].searchQuery).toBe("Miles Davis - Blue in Green");
  });

  test("commerce checkout, list purchase, onboarding, types, and telemetry work cleanly on v2", () => {
    const product = createItem(db, {
      ownerId,
      kind: "product",
      title: "Braun ET66 Calculator",
      brandOrCreator: "Braun",
      pricePaidCents: 12000,
      pricePaidCurrency: "EUR",
    }).item;
    db.prepare(
      `INSERT INTO commerce_offers (id, item_id, merchant_slug, merchant_name, offer_url, offer_url_hash, price_cents, currency, is_preferred)
       VALUES (?, ?, 'moma', 'MoMA Design Store', 'https://store.moma.org/et66', 'hash-moma-et66', 11500, 'USD', 1)`
    ).run("offer-et66", product.id);

    const ucp = handleV2UcpCheckout(db, product.id, guestId);
    expect(ucp.status).toBe(200);
    expect(ucp.body.success).toBe(true);
    expect(ucp.body.checkoutUrl).toContain("store.moma.org");

    const paywalled = createCollection(db, ownerId, {
      title: "Pro Design Vault",
      slug: "pro-design",
      visibility: "PUBLIC",
      isPaywalled: true,
      accessPriceCents: 999,
    });
    const guestPurchase = handleV2ListPurchase(db, paywalled.slug, guestId, {
      simulateSuccess: true,
    });
    expect(guestPurchase.status).toBe(200);
    expect(guestPurchase.body.accessGranted).toBe(true);

    const onboard = handleV2OnboardingPost(db, guestId, {
      displayName: "Curator Visitor",
      username: "curator_visitor",
      archetypes: ["cinema", "wine"],
      seedClassics: true,
    });
    expect(onboard.status).toBe(200);
    expect(onboard.body.success).toBe(true);
    expect((onboard.body.createdLists as unknown[]).length).toBe(2);

    const duplicateHandle = handleV2OnboardingPost(db, guestId, {
      username: "carlos",
      archetypes: [],
    });
    expect(duplicateHandle.status).toBe(409);

    const typesRes = handleV2TypesGet(db);
    expect(typesRes.types.some((t) => t.kind === "wine")).toBe(true);
    expect(typesRes.types.some((t) => t.kind === "creator")).toBe(true);
    expect(typesRes.types.some((t) => t.kind === "artwork")).toBe(true);

    const telemetry = handleV2SystemTelemetry(db);
    expect(telemetry.schemaVersion).toBe(2);
    expect(telemetry.status).toBe("ok");
    expect(telemetry.counts.items).toBeGreaterThanOrEqual(3);
  });

  test("PolymorphicCard uses v2 silhouette deterministically without title/tag hijacking", () => {
    const bookCard: CardData = {
      save: {
        id: "save-book-hijack",
        isPrivateMemo: false,
        wishlist: false,
        privateTitle: null,
        autoTags: ["artist", "author", "japan"],
        typePath: "/product/book",
        personalNotes: null,
        createdAt: "2026-12-01T00:00:00.000Z",
      },
      entity: {
        id: "item-book-hijack",
        title: "Steam Print LP Coffee",
        brandOrCreator: "Test Author",
        coreType: "BOOK",
        typePath: "/product/book",
        canonicalUrl: "https://example.org/book",
        summary: "An architectural essay",
        heroImageUrl: null,
        coreStructuredData: {},
        extendedAttributes: {},
      },
      v2: {
        kind: "book",
        subtype: "book",
        silhouette: "book_jacket",
      },
    };

    const html = renderToStaticMarkup(React.createElement(PolymorphicCard, { item: bookCard }));
    expect(html).toContain('data-testid="book-jacket-card"');
    expect(html).not.toContain('data-testid="vinyl-disc-card"');
    expect(html).not.toContain('data-testid="video-game-card"');
    expect(html).not.toContain('data-testid="art-frame-card"');
    expect(html).not.toContain('data-testid="creator-profile-card"');
    expect(html).not.toContain('data-testid="place-spot-card"');
  });

  test("WineSommelierMode, VinylCulturalMode, and resolveWineQuery omit fabricated placeholder defaults", () => {
    const wineHtml = renderToStaticMarkup(
      React.createElement(WineSommelierMode, {
        save: { id: "wine-min-1", createdAt: "2026-12-01T00:00:00.000Z" },
        entity: {
          id: "wine-min-1",
          title: "Tondonia",
          coreType: "PRODUCT",
          canonicalUrl: "",
          coreStructuredData: {},
        },
      })
    );
    expect(wineHtml).toContain("Tondonia");
    expect(wineHtml).not.toContain("Domaine Grand Cru");
    expect(wineHtml).not.toContain("Burgundy");
    expect(wineHtml).not.toContain("Pinot Noir");
    expect(wineHtml).not.toContain("Kimmeridgian");
    expect(wineHtml).not.toContain("Comté");
    expect(wineHtml).not.toContain("2018");
    expect(wineHtml).not.toContain('data-testid="tasting-radar-grid"');

    const vinylHtml = renderToStaticMarkup(
      React.createElement(VinylCulturalMode, {
        save: { id: "vinyl-min-1", createdAt: "2026-12-01T00:00:00.000Z" },
        entity: {
          id: "vinyl-min-1",
          title: "Kind of Blue",
          brandOrCreator: "Miles Davis",
          coreType: "MEDIA",
          canonicalUrl: "",
          coreStructuredData: {},
        },
      })
    );
    expect(vinylHtml).toContain("Miles Davis");
    expect(vinylHtml).not.toContain("Curio Pressed Recordings");
    expect(vinylHtml).not.toContain("CR-1049");
    expect(vinylHtml).not.toContain("Full studio recording release");

    const wineResolved = resolveWineQuery("Tondonia Reserva");
    expect(wineResolved.title).toBe("Tondonia Reserva");
    expect(wineResolved.priceCents).toBeUndefined();
    expect(wineResolved.coreStructuredData.appellation).toBeUndefined();
    expect(wineResolved.coreStructuredData.farming).toBeUndefined();
    expect(wineResolved.coreStructuredData.varietal).toBeUndefined();
    expect(wineResolved.coreStructuredData.abv).toBeUndefined();
  });
});
