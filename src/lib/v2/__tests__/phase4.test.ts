import { beforeEach, describe, expect, test } from "bun:test";
import Database from "better-sqlite3";
import { applyV2Schema, buildSafeFtsQuery } from "@/db/v2/ddl";
import { seedV2Defaults } from "@/db/v2/seeds";
import { getItemDetails, updateItem } from "@/lib/v2/items/service";
import { captureV2Item } from "@/lib/v2/ingest/capture";
import { runV2SyncBatch } from "@/lib/v2/sync/engine";
import {
  mapChefToV2Record,
  mapClosetToV2Batch,
  mapFilmAffinityToV2Record,
  mapGoodreadsToV2Record,
  mapInstagramToV2Record,
  mapLetterboxdToV2Record,
} from "@/lib/v2/sync/adapters";
import {
  createOrPromoteOwnedItemWithPurchaseHub,
  drainPurchaseHubPushJobs,
  mapPurchaseHubItemToV2Record,
  pushItemEditToPurchaseHub,
} from "@/lib/v2/sync/purchaseHub";

function setupMemoryDb(): { db: Database.Database; ownerId: string } {
  const db = new Database(":memory:");
  applyV2Schema(db, { isMemory: true });
  seedV2Defaults(db);
  const ownerId = "owner-p4";
  db.prepare(`INSERT INTO users (id, email, username) VALUES (?, ?, ?)`).run(
    ownerId,
    "p4@test.local",
    "p4user"
  );
  return { db, ownerId };
}

describe("Curio v2 Sync, Provenance & Purchase Hub Manual Flow (Phase 4)", () => {
  let db: Database.Database;
  let ownerId: string;

  beforeEach(() => {
    const setup = setupMemoryDb();
    db = setup.db;
    ownerId = setup.ownerId;
  });

  test("manual owned item pushes idempotently to Purchase Hub and deduplicates on next sync", async () => {
    const requests: Array<{ url: string; body: any }> = [];
    const mockFetch = (async (url: string | URL, init?: RequestInit) => {
      const body = init?.body ? JSON.parse(String(init.body)) : null;
      requests.push({ url: String(url), body });
      return new Response(
        JSON.stringify({ status: "inserted", order_id: "ord_1", product_id: "prd_cann_001" }),
        { status: 201, headers: { "Content-Type": "application/json" } }
      );
    }) as typeof fetch;

    const pushed = await createOrPromoteOwnedItemWithPurchaseHub(
      db,
      {
        ownerId,
        kind: "product",
        subtype: "bicycle",
        title: "Cannondale Topstone Carbon 4",
        brandOrCreator: "Cannondale",
        model: "C15402U",
        primaryDomain: "cycling",
        pricePaidCents: 249900,
        pricePaidCurrency: "EUR",
        acquiredAt: "2024-05-10",
        warrantyUntil: "2026-05-10",
        tags: ["gravel", "bicycle"],
      },
      { baseUrl: "http://ph.local", fetchFn: mockFetch }
    );

    expect(pushed.purchaseHubProductId).toBe("prd_cann_001");
    expect(pushed.queuedRetry).toBe(false);
    expect(requests).toHaveLength(1);
    expect(requests[0].body.idempotency_key).toBe(`curio:${pushed.details.item.id}`);
    expect(requests[0].body.category).toBe("Sports & Outdoors");

    // Searchable immediately via FTS5
    const fts = db
      .prepare(`SELECT item_id FROM item_search_fts WHERE item_search_fts MATCH ?`)
      .all(buildSafeFtsQuery("Cannondale")!) as Array<{ item_id: string }>;
    expect(fts.map((r) => r.item_id)).toEqual([pushed.details.item.id]);

    // Subsequent Purchase Hub sync returns the same product_id -> 0 duplicates!
    const syncRes = runV2SyncBatch(db, ownerId, {
      sourceSystem: "purchase_hub",
      supportsFullSnapshotPrune: true,
      records: [
        mapPurchaseHubItemToV2Record({
          product_id: "prd_cann_001",
          canonical_name: "Cannondale Topstone Carbon 4",
          brand: "Cannondale",
          model_number: "C15402U",
          category: "Sports & Outdoors",
          owner_scope: "personal",
          ownership_status: "owned",
          total_spent: 2499,
          native_currency: "EUR",
          first_bought: "2024-05-10",
          warranty_until: "2026-05-10",
          source_url: "https://mail.google.com/mail/#all/thread-1",
        }),
      ],
    });

    expect(syncRes.created).toBe(0);
    expect(syncRes.updated).toBe(1);
    const totalItems = (db.prepare(`SELECT count(*) c FROM items`).get() as { c: number }).c;
    expect(totalItems).toBe(1);

    // Gmail URL stays strictly in item_observations(is_private_url=1), never items.canonical_url
    const details = getItemDetails(db, pushed.details.item.id)!;
    expect(details.item.canonical_url).toBeNull();
    const phObs = details.observations.find((o) => o.source_system === "purchase_hub")!;
    expect(phObs.is_private_url).toBe(1);
    expect(phObs.source_url).toContain("mail.google.com");

    // Edit push to Purchase Hub updates lastSyncedValue
    const editOk = await pushItemEditToPurchaseHub(
      db,
      pushed.details.item.id,
      { notes: "Tubeless setup done" },
      { baseUrl: "http://ph.local", fetchFn: mockFetch }
    );
    expect(editOk).toBe(true);
    expect(requests).toHaveLength(2);
    expect(requests[1].url).toContain("/api/products/prd_cann_001");
  });

  test("offline Purchase Hub push queues background retry and drains idempotently when recovered", async () => {
    const offlineFetch = (async () => {
      throw new Error("ECONNREFUSED");
    }) as unknown as typeof fetch;

    const res = await createOrPromoteOwnedItemWithPurchaseHub(
      db,
      {
        ownerId,
        kind: "product",
        subtype: "bicycle",
        title: "Offline Bike",
        brandOrCreator: "Cannondale",
      },
      { baseUrl: "http://ph.local", fetchFn: offlineFetch }
    );

    expect(res.purchaseHubProductId).toBeNull();
    expect(res.queuedRetry).toBe(true);
    expect(res.details.item.stance).toBe("owned");

    const queued = db
      .prepare(`SELECT * FROM background_jobs WHERE queue_name = 'purchase_hub_push' AND status = 'QUEUED'`)
      .all();
    expect(queued).toHaveLength(1);

    // Recover Purchase Hub -> drain job attaches purchase_hub observation idempotently
    const onlineFetch = (async () =>
      new Response(JSON.stringify({ status: "duplicate", product_id: "prd_recovered_1" }), {
        status: 200,
      })) as unknown as typeof fetch;

    const drain = await drainPurchaseHubPushJobs(db, {
      baseUrl: "http://ph.local",
      fetchFn: onlineFetch,
    });
    expect(drain.pushed).toBe(1);
    expect(drain.failed).toBe(0);

    const after = getItemDetails(db, res.details.item.id)!;
    expect(after.observations.some((o) => o.source_system === "purchase_hub" && o.external_id === "prd_recovered_1")).toBe(
      true
    );
  });

  test("Purchase Hub apparel runs in attach-only mode without flooding wardrobe", () => {
    // Seed Closet garment with variant URL and another garment without URL
    const closetBatch = mapClosetToV2Batch(
      [
        {
          id: 42,
          name: "Soft Brushed Crew Tee Sand",
          brand: "Uniqlo",
          source_url: "https://www.uniqlo.com/uk/en/products/E450179-000/00?colorDisplayCode=34&sizeDisplayCode=005&utm_source=email",
          wear_count: 8,
        },
        {
          id: 43,
          name: "Wool Chore Overshirt",
          brand: "Acne Studios",
          wear_count: 3,
        },
      ],
      []
    );
    runV2SyncBatch(db, ownerId, {
      sourceSystem: "closet",
      supportsFullSnapshotPrune: true,
      records: closetBatch.records,
      isAuthoritativeEditor: true,
    });

    // Purchase Hub syncs: 1 exact variant URL match, 1 fuzzy match, 1 unmatched historical socks order
    const phRes = runV2SyncBatch(db, ownerId, {
      sourceSystem: "purchase_hub",
      supportsFullSnapshotPrune: true,
      records: [
        mapPurchaseHubItemToV2Record({
          product_id: "prd_uniqlo_34",
          canonical_name: "Uniqlo Long Sleeve Tee",
          brand: "Uniqlo",
          category: "Apparel",
          closet_exported: true,
          total_spent: 25,
          native_currency: "CHF",
          first_bought: "2025-10-01",
          source_url: "https://www.uniqlo.com/uk/en/products/E450179-000/00?colorDisplayCode=34&sizeDisplayCode=005",
        }),
        mapPurchaseHubItemToV2Record({
          product_id: "prd_acne_fuzzy",
          canonical_name: "Wool Chore Overshirt Navy",
          brand: "Acne Studios",
          category: "Apparel",
        }),
        mapPurchaseHubItemToV2Record({
          product_id: "prd_socks_noise",
          canonical_name: "Multipack Ankle Socks 6x",
          brand: "H&M",
          category: "Apparel",
        }),
      ],
    });

    expect(phRes.created).toBe(0); // NEVER creates standalone garments from PH apparel
    expect(phRes.attached).toBe(1); // Uniqlo exact variant URL attached!
    expect(phRes.queuedMerges).toBe(1); // Acne fuzzy queued for 1-click confirmation!

    const garmentCount = (db.prepare(`SELECT count(*) c FROM items WHERE kind = 'garment'`).get() as { c: number }).c;
    expect(garmentCount).toBe(2);

    const pendingMerges = db.prepare(`SELECT * FROM merge_candidates WHERE status = 'pending'`).all();
    expect(pendingMerges).toHaveLength(1);
  });

  test("3-way merge respects manual Curio overrides on unchanged sync but adopts newer upstream Closet edits", () => {
    const initial = mapClosetToV2Batch(
      [{ id: 10, name: "Denim Shirt", brand: "Asket", notes: "Original note", updated_at: "2026-01-01T10:00:00Z" }],
      []
    );
    runV2SyncBatch(db, ownerId, {
      sourceSystem: "closet",
      supportsFullSnapshotPrune: true,
      records: initial.records,
      isAuthoritativeEditor: true,
    });

    const garment = db.prepare(`SELECT id FROM items WHERE title = 'Denim Shirt'`).get() as { id: string };
    updateItem(
      db,
      garment.id,
      ownerId,
      { personalNotes: "Curio edited note" },
      { source: "manual", sourceSystem: "closet" }
    );

    // 1. Re-sync with unchanged upstream value -> Curio override MUST win
    const unchanged = mapClosetToV2Batch(
      [{ id: 10, name: "Denim Shirt", brand: "Asket", notes: "Original note", updated_at: "2026-01-01T10:00:00Z" }],
      []
    );
    runV2SyncBatch(db, ownerId, {
      sourceSystem: "closet",
      supportsFullSnapshotPrune: true,
      records: unchanged.records,
      isAuthoritativeEditor: true,
    });
    expect(getItemDetails(db, garment.id)!.item.personal_notes).toBe("Curio edited note");

    // 2. Newer upstream Closet edit (upstreamUpdatedAt > editedAt) -> adopts Closet edit cleanly
    const newerCloset = mapClosetToV2Batch(
      [{ id: 10, name: "Denim Shirt", brand: "Asket", notes: "Updated directly in Closet UI", updated_at: "2099-01-01T10:00:00Z" }],
      []
    );
    runV2SyncBatch(db, ownerId, {
      sourceSystem: "closet",
      supportsFullSnapshotPrune: true,
      records: newerCloset.records,
      isAuthoritativeEditor: true,
    });
    expect(getItemDetails(db, garment.id)!.item.personal_notes).toBe("Updated directly in Closet UI");
  });

  test("multi-source unification: Purchase Hub + Goodreads book, Letterboxd + FilmAffinity film, Instagram dual mode", () => {
    // 1. Book: Purchase Hub + Goodreads merge cleanly, preserving real paid price and Goodreads shelves
    runV2SyncBatch(db, ownerId, {
      sourceSystem: "purchase_hub",
      supportsFullSnapshotPrune: true,
      records: [
        mapPurchaseHubItemToV2Record({
          product_id: "prd_babel",
          canonical_name: "Babel",
          brand: "R.F. Kuang",
          category: "Books & Media",
          total_spent: 22.5,
          native_currency: "EUR",
          first_bought: "2026-04-24",
        }),
      ],
    });
    runV2SyncBatch(db, ownerId, {
      sourceSystem: "goodreads",
      supportsFullSnapshotPrune: false,
      records: [
        mapGoodreadsToV2Record({
          bookId: "57945316",
          title: "Babel",
          author: "R.F. Kuang",
          isbn13: "9780063021426",
          userRating: 4.5,
          shelf: "read",
          customShelves: ["2026"],
          bookUrl: "https://www.goodreads.com/book/show/57945316",
        }),
      ],
    });
    const books = db.prepare(`SELECT * FROM items WHERE kind = 'book'`).all() as Array<any>;
    expect(books).toHaveLength(1);
    expect(books[0].stance).toBe("owned");
    expect(books[0].price_paid_cents).toBe(2250);
    expect(books[0].rating).toBe(9); // 4.5 * 2
    expect(getItemDetails(db, books[0].id)!.observations).toHaveLength(2);

    // 2. Film: Letterboxd (5-star) + FilmAffinity (10-pt) unify via tmdb_movie, preserving native ratings independently, zero $3.99 fakes
    runV2SyncBatch(db, ownerId, {
      sourceSystem: "letterboxd",
      supportsFullSnapshotPrune: false,
      records: [
        mapLetterboxdToV2Record({
          slug: "dune-2021",
          filmTitle: "Dune",
          filmYear: 2021,
          director: "Denis Villeneuve",
          memberRating: 4.0,
          tmdbId: "438631",
          letterboxdUrl: "https://letterboxd.com/film/dune-2021/",
        }),
      ],
    });
    runV2SyncBatch(db, ownerId, {
      sourceSystem: "filmaffinity",
      supportsFullSnapshotPrune: false,
      records: [
        mapFilmAffinityToV2Record({
          filmaffinityId: "991234",
          title: "Dune",
          releaseYear: 2021,
          director: "Denis Villeneuve",
          filmaffinityRating10: 8.5,
          tmdbId: "438631",
          canonicalUrl: "https://www.filmaffinity.com/es/film991234.html",
        }),
      ],
    });
    const films = db.prepare(`SELECT * FROM items WHERE kind = 'film'`).all() as Array<any>;
    expect(films).toHaveLength(1);
    expect(films[0].price_paid_cents).toBeNull();
    const filmDetails = getItemDetails(db, films[0].id)!;
    expect(filmDetails.observations).toHaveLength(2);
    const lbState = JSON.parse(filmDetails.observations.find((o) => o.source_system === "letterboxd")!.source_state_json);
    const faState = JSON.parse(filmDetails.observations.find((o) => o.source_system === "filmaffinity")!.source_state_json);
    expect(lbState.nativeRating5).toBe(4.0);
    expect(faState.filmaffinityRating10).toBe(8.5);

    // 3. Instagram dual-mode: reference_clip vs primary_subject place (no blind wishlist!)
    runV2SyncBatch(db, ownerId, {
      sourceSystem: "instagram",
      supportsFullSnapshotPrune: false,
      records: [
        mapInstagramToV2Record(
          { shortcode: "IG_CLIP_1", permalink: "https://instagram.com/reel/IG_CLIP_1/", caption: "Bike tubeless guide" },
          { mode: "reference_clip", title: "Tubeless Setup Guide", primaryDomain: "cycling" }
        ),
        mapInstagramToV2Record(
          {
            shortcode: "IG_PLACE_1",
            permalink: "https://instagram.com/p/IG_PLACE_1/",
            location: { name: "Monkee Koffee", city: "Madrid", lat: 40.4, lng: -3.7 },
          },
          { mode: "primary_subject", kind: "place", title: "Monkee Koffee", primaryDomain: "coffee" }
        ),
      ],
    });
    const igClip = db.prepare(`SELECT kind, stance FROM items WHERE title = 'Tubeless Setup Guide'`).get() as any;
    const igPlace = db.prepare(`SELECT kind, stance FROM items WHERE title = 'Monkee Koffee'`).get() as any;
    expect(igClip).toEqual({ kind: "media_clip", stance: "saved_ref" });
    expect(igPlace).toEqual({ kind: "place", stance: "saved_ref" });
  });

  test("soft-tombstone pruning suspends synced edges, protects manually edited items, and resurrects cleanly", () => {
    const batch1 = mapClosetToV2Batch(
      [
        { id: 1, name: "Jacket A" },
        { id: 2, name: "Pants B" },
      ],
      [{ id: 100, date: "2026-11-01", name: "Outfit 1", items: [{ id: 1 }, { id: 2 }] }]
    );
    runV2SyncBatch(db, ownerId, {
      sourceSystem: "closet",
      supportsFullSnapshotPrune: true,
      records: batch1.records,
      edges: batch1.edges,
    });

    // Manually annotate Jacket A so it is protected from archiving when omitted upstream
    const jacketA = db.prepare(`SELECT id FROM items WHERE title = 'Jacket A'`).get() as { id: string };
    updateItem(db, jacketA.id, ownerId, { personalNotes: "Keep memory" }, { source: "manual" });

    // Second sync drops Outfit 1 and Jacket A, keeps only Pants B
    const batch2 = mapClosetToV2Batch([{ id: 2, name: "Pants B" }], []);
    const res2 = runV2SyncBatch(db, ownerId, {
      sourceSystem: "closet",
      supportsFullSnapshotPrune: true,
      records: batch2.records,
    });
    expect(res2.tombstoned).toBe(2); // Jacket A + Outfit 1 observations tombstoned
    expect(res2.archived).toBe(1); // Only Outfit 1 archived (Jacket A protected by manual note!)

    const suspendedEdges = (
      db.prepare(`SELECT count(*) c FROM item_edges WHERE status = 'suspended'`).get() as { c: number }
    ).c;
    expect(suspendedEdges).toBeGreaterThan(0);

    // Resurrection: Outfit 1 reappears upstream -> archived_at cleared
    runV2SyncBatch(db, ownerId, {
      sourceSystem: "closet",
      supportsFullSnapshotPrune: true,
      records: batch1.records,
    });
    const outfit1 = db.prepare(`SELECT archived_at FROM items WHERE title = 'Outfit 1'`).get() as {
      archived_at: string | null;
    };
    expect(outfit1.archived_at).toBeNull();
  });

  test("captureV2Item deduplicates across channels, rejects synthetic search URLs, and isolates encrypted Keep memos", async () => {
    // 1. Omnibox captures a book with a public URL + UTM params
    const c1 = await captureV2Item(db, {
      ownerId,
      channel: "omnibox",
      kind: "book",
      title: "The Timeless Way of Building",
      brandOrCreator: "Christopher Alexander",
      sourceUrl: "https://example.org/books/timeless-way?utm_source=omnibox",
      identifiers: [{ namespace: "isbn13", value: "9780195024029" }],
    });
    expect(c1.action).toBe("created");
    expect(c1.details.item.canonical_url).toBe("https://example.org/books/timeless-way");

    // 2. Chrome extension re-captures same ISBN -> attaches second observation, 0 duplicate items!
    const c2 = await captureV2Item(db, {
      ownerId,
      channel: "chrome_extension",
      kind: "book",
      title: "The Timeless Way of Building",
      identifiers: [{ namespace: "isbn13", value: "9780195024029" }],
    });
    expect(c2.action).toBe("attached_observation");
    expect(c2.details.item.id).toBe(c1.details.item.id);
    expect(c2.details.observations).toHaveLength(2);

    // 3. Quote with synthetic DuckDuckGo search URL -> canonical_url stays null
    const qRes = await captureV2Item(db, {
      ownerId,
      channel: "bookmarklet",
      kind: "note",
      subtype: "quote",
      title: "Simplicity is prerequisite for reliability",
      sourceUrl: "https://duckduckgo.com/?q=simplicity+dijkstra",
    });
    expect(qRes.details.item.canonical_url).toBeNull();

    // 4. Encrypted Keep memo -> isolated from FTS5 and keeps isPinned in sourceState
    const memoRes = await captureV2Item(db, {
      ownerId,
      channel: "import",
      sourceSystem: "import_keep",
      kind: "note",
      subtype: "memo",
      title: "KeepEncryptedVaultSecret88",
      personalNotes: "enc:v1:ciphertext",
      isEncrypted: true,
      sourceState: { isPinned: true, createdAt: "2025-02-01T12:00:00Z" },
    });
    expect(memoRes.details.item.is_encrypted).toBe(1);
    const ftsHits = db
      .prepare(`SELECT item_id FROM item_search_fts WHERE item_search_fts MATCH ?`)
      .all(buildSafeFtsQuery("KeepEncryptedVaultSecret88")!);
    expect(ftsHits).toHaveLength(0);

    // 5. Chef stub helper check
    const chefStub = mapChefToV2Record({
      slug: "tortilla-patatas",
      title: "Tortilla de Patatas",
      status: "stub",
      source_type: "keep",
      source_ref: "https://mini.orca-banjo.ts.net/chef/?recipe=tortilla-patatas",
    });
    expect(chefStub.stance).toBe("none");
    expect(chefStub.consumptionState).toBe("idea");
    expect(chefStub.isPrivateUrl).toBe(true);
    expect(chefStub.canonicalUrl).toBeNull();
  });

  test("Purchase Hub sync prefers local media proxy, unit price, extended statuses, and stance write-back", async () => {
    // 1. Seed item with an external http hero image URL
    const initial = mapPurchaseHubItemToV2Record({
      product_id: "prd_sync_gap_1",
      canonical_name: "Stoll Kaffee Honduras",
      category: "Electronics",
      ownership_status: "owned",
      total_spent: 496.46,
      native_currency: "CHF",
      image_url: "https://cdn.example.com/coffee-old.jpg",
    });
    expect(initial.heroImageUrl).toBe("https://cdn.example.com/coffee-old.jpg");
    expect(initial.pricePaidCents).toBe(49646);
    runV2SyncBatch(db, ownerId, {
      sourceSystem: "purchase_hub",
      supportsFullSnapshotPrune: true,
      records: [initial],
    });

    // 2. Re-sync with image_filename + latest_unit_price -> upgrades external URL to local proxy & uses unit price
    const upgraded = mapPurchaseHubItemToV2Record({
      product_id: "prd_sync_gap_1",
      canonical_name: "Stoll Kaffee Honduras",
      category: "Electronics",
      ownership_status: "owned",
      latest_unit_price: 17.0,
      total_spent: 496.46,
      native_currency: "CHF",
      image_filename: "prd_sync_gap_1.jpg",
      image_url: "https://cdn.example.com/coffee-old.jpg",
    });
    expect(upgraded.heroImageUrl).toBe("/curio/api/v1/media/purchase-hub/prd_sync_gap_1.jpg");
    expect(upgraded.pricePaidCents).toBe(1700);
    runV2SyncBatch(db, ownerId, {
      sourceSystem: "purchase_hub",
      supportsFullSnapshotPrune: true,
      records: [upgraded],
    });

    const row = db
      .prepare(`SELECT id, hero_image_url, price_paid_cents FROM items WHERE title = ?`)
      .get("Stoll Kaffee Honduras") as { id: string; hero_image_url: string; price_paid_cents: number };
    expect(row.hero_image_url).toBe("/curio/api/v1/media/purchase-hub/prd_sync_gap_1.jpg");
    expect(row.price_paid_cents).toBe(1700);

    // 3. Extended ownership_status mappings
    expect(
      mapPurchaseHubItemToV2Record({
        product_id: "prd_lost_1",
        canonical_name: "Lost Umbrella",
        ownership_status: "lost",
      }).stance
    ).toBe("retired");
    expect(
      mapPurchaseHubItemToV2Record({
        product_id: "prd_broken_1",
        canonical_name: "Broken Cable",
        ownership_status: "broken",
      }).stance
    ).toBe("retired");
    expect(
      mapPurchaseHubItemToV2Record({
        product_id: "prd_other_1",
        canonical_name: "Other Item",
        ownership_status: "other",
      }).stance
    ).toBe("archived");

    // 4. Stance write-back forwards ownership_status to Purchase Hub PATCH
    const captured: Array<{ url: string; body: Record<string, unknown> }> = [];
    const mockFetch = (async (url: string | URL, init?: RequestInit) => {
      captured.push({ url: String(url), body: JSON.parse(String(init?.body ?? "{}")) });
      return new Response(JSON.stringify({ product_id: "prd_sync_gap_1" }), { status: 200 });
    }) as unknown as typeof fetch;

    const ok = await pushItemEditToPurchaseHub(
      db,
      row.id,
      { stance: "sold" },
      { baseUrl: "http://ph.local", fetchFn: mockFetch }
    );
    expect(ok).toBe(true);
    expect(captured).toHaveLength(1);
    expect(captured[0].body).toEqual({ ownership_status: "sold" });
  });
});
