import { beforeEach, describe, expect, test } from "bun:test";
import Database from "better-sqlite3";
import { existsSync } from "fs";
import { applyV2Schema } from "@/db/v2/ddl";
import { seedV2Defaults } from "@/db/v2/seeds";
import { createItem } from "@/lib/v2/items/service";
import { getConnectedItems } from "@/lib/v2/edges/service";
import {
  syncChefV2,
  syncClosetV2,
  syncLetterboxdV2,
  syncPurchaseHubV2,
} from "@/lib/v2/sync/runners";
import {
  getV2BoardTreeAsLegacy,
  getV2HomeFeedPayload,
  getV2UserListsAsLegacy,
} from "@/lib/v2/projection/legacyViews";

const GOLDEN_SNAPSHOT = "/tmp/curio-v2-golden.db";

function setupMemoryDb(): { db: Database.Database; ownerId: string } {
  const db = new Database(":memory:");
  applyV2Schema(db, { isMemory: true });
  seedV2Defaults(db);
  const ownerId = "owner-p5b2";
  db.prepare(`INSERT INTO users (id, email, username) VALUES (?, ?, ?)`).run(
    ownerId,
    "p5b2@test.local",
    "p5b2user"
  );
  return { db, ownerId };
}

describe("Curio v2 Sub-Phase 5B-2: v2 Sync Runners, Home Feed & Lists Projections", () => {
  let db: Database.Database;
  let ownerId: string;

  beforeEach(() => {
    const setup = setupMemoryDb();
    db = setup.db;
    ownerId = setup.ownerId;
  });

  test("syncClosetV2 syncs garments and outfits with canonical WORN_IN and CO_WORN_WITH edges", async () => {
    const mockFetch = (async (url: string | URL) => {
      const s = String(url);
      if (s.includes("/api/garments")) {
        return new Response(
          JSON.stringify({
            items: [
              {
                id: 101,
                name: "Olive Linen Overshirt",
                brand: "A Kind of Guise",
                color: "olive",
                material: "linen",
                times_worn: 6,
                last_worn: "2026-04-02",
                photo_path: "/img/overshirt.jpg",
              },
              {
                id: 102,
                name: "Ecru Pleated Chinos",
                brand: "Beams Plus",
                color: "ecru",
                material: "cotton",
                times_worn: 4,
              },
            ],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      return new Response(
        JSON.stringify({
          items: [
            {
              id: 501,
              date: "2026-04-02",
              name: "Spring Walk Look",
              occasion: "casual",
              items: [{ id: 101 }, { id: 102 }],
            },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }) as typeof fetch;

    const res = await syncClosetV2(db, ownerId, {
      closetApiUrl: "http://closet.mock",
      fetchFn: mockFetch,
    });
    expect(res.synced).toBe(true);
    expect(res.garmentsSynced).toBe(2);
    expect(res.outfitsSynced).toBe(1);
    expect(res.edgesSynced).toBeGreaterThanOrEqual(3);

    const g1 = db
      .prepare(`SELECT id FROM items WHERE title = 'Olive Linen Overshirt'`)
      .get() as { id: string };
    const edges = getConnectedItems(db, g1.id);
    expect(edges.some((e) => e.relationType === "WORN_IN" && e.direction === "outgoing")).toBe(true);
    expect(edges.some((e) => e.relationType === "CO_WORN_WITH")).toBe(true);
  });

  test("syncPurchaseHubV2 syncs owned gear, attaches apparel without duplicate, and prunes deletions", async () => {
    // Pre-existing Closet garment
    createItem(db, {
      ownerId,
      kind: "garment",
      subtype: "garment",
      title: "Patagonia Torrentshell 3L Jacket",
      brandOrCreator: "Patagonia",
      primaryDomain: "wardrobe",
      stance: "owned",
    });

    let snapshotMode: "initial" | "pruned" = "initial";
    const mockFetch = (async (url: string | URL) => {
      if (String(url).includes("/api/sync/curio")) {
        const items =
          snapshotMode === "initial"
            ? [
                {
                  product_id: "ph-bike",
                  canonical_name: "Cannondale Topstone Neo SL 1",
                  brand: "Cannondale",
                  category: "Sports & Outdoors",
                  owner_scope: "personal",
                  total_spent: 2899,
                  native_currency: "EUR",
                },
                {
                  product_id: "ph-bag",
                  canonical_name: "Topeak BackLoader (Saddle bag, 15 l)",
                  brand: "Topeak",
                  category: "Sports & Outdoors",
                  owner_scope: "personal",
                  total_spent: 59.9,
                  native_currency: "EUR",
                },
                {
                  product_id: "ph-jacket",
                  canonical_name: "Patagonia Torrentshell 3L Jacket",
                  brand: "Patagonia",
                  category: "Apparel",
                  closet_exported: true,
                  owner_scope: "personal",
                },
              ]
            : [
                {
                  product_id: "ph-bike",
                  canonical_name: "Cannondale Topstone Neo SL 1",
                  brand: "Cannondale",
                  category: "Sports & Outdoors",
                  owner_scope: "personal",
                  total_spent: 2899,
                  native_currency: "EUR",
                },
              ];
        return new Response(JSON.stringify({ digest: snapshotMode, items }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      return new Response("{}", { status: 404 });
    }) as typeof fetch;

    const first = await syncPurchaseHubV2(db, ownerId, {
      purchaseHubApiUrl: "http://ph.mock",
      fetchFn: mockFetch,
    });
    expect(first.synced).toBe(true);
    expect(first.created).toBe(2);
    expect(first.attached).toBe(1);

    // Enqueued infer_edges job
    const inferJob = db
      .prepare(`SELECT count(*) c FROM background_jobs WHERE queue_name = 'infer_edges'`)
      .get() as { c: number };
    expect(inferJob.c).toBe(1);

    // No duplicate garment created
    const garments = db
      .prepare(`SELECT count(*) c FROM items WHERE kind = 'garment'`)
      .get() as { c: number };
    expect(garments.c).toBe(1);

    // Second snapshot drops ph-bag -> archived cleanly
    snapshotMode = "pruned";
    const second = await syncPurchaseHubV2(db, ownerId, {
      purchaseHubApiUrl: "http://ph.mock",
      fetchFn: mockFetch,
    });
    expect(second.tombstoned).toBeGreaterThanOrEqual(1);
    const bagRow = db
      .prepare(`SELECT archived_at FROM items WHERE title LIKE '%Topeak BackLoader%'`)
      .get() as { archived_at: string | null };
    expect(bagRow.archived_at).not.toBeNull();
  });

  test("syncChefV2 and syncLetterboxdV2 ingest recipes and RSS films with accurate states", async () => {
    const chefFetch = (async () =>
      new Response(
        JSON.stringify({
          digest: "chef-v2-1",
          recipes: [
            {
              id: 1,
              slug: "salmorejo-cordobes",
              title: "Salmorejo Cordobés",
              status: "complete",
              cuisine: "spanish",
              servings: 4,
              times_cooked: 3,
              ingredients: [{ raw_text: "1kg tomatoes", name: "Tomatoes", amount_min: 1, unit: "kg" }],
              steps: ["Blend tomatoes with bread and EVOO."],
            },
            {
              id: 2,
              slug: "ramen-idea",
              title: "Tantanmen Ramen Idea",
              status: "stub",
              source_type: "keep",
            },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      )) as unknown as typeof fetch;

    const chefRes = await syncChefV2(db, ownerId, {
      chefApiUrl: "http://chef.mock",
      fetchFn: chefFetch,
    });
    expect(chefRes.created).toBe(2);
    const complete = db
      .prepare(`SELECT consumption_state, consumed_count FROM items WHERE title = 'Salmorejo Cordobés'`)
      .get() as { consumption_state: string; consumed_count: number };
    expect(complete.consumption_state).toBe("consumed");
    expect(complete.consumed_count).toBe(3);

    const stub = db
      .prepare(`SELECT consumption_state FROM items WHERE title = 'Tantanmen Ramen Idea'`)
      .get() as { consumption_state: string };
    expect(stub.consumption_state).toBe("idea");

    const lbXml = `<?xml version="1.0" encoding="UTF-8"?>
      <rss version="2.0" xmlns:letterboxd="https://letterboxd.com" xmlns:tmdb="https://themoviedb.org">
        <channel>
          <item>
            <title>Anatomy of a Fall, 2023 - ★★★★½</title>
            <link>https://letterboxd.com/carlos/film/anatomy-of-a-fall/</link>
            <letterboxd:filmTitle>Anatomy of a Fall</letterboxd:filmTitle>
            <letterboxd:filmYear>2023</letterboxd:filmYear>
            <letterboxd:memberRating>4.5</letterboxd:memberRating>
            <letterboxd:watchedDate>2026-01-12</letterboxd:watchedDate>
            <tmdb:movieId>915935</tmdb:movieId>
          </item>
          <item>
            <title>No Other Land, 2024</title>
            <link>https://letterboxd.com/carlos/film/no-other-land/</link>
            <letterboxd:filmTitle>No Other Land</letterboxd:filmTitle>
            <letterboxd:filmYear>2024</letterboxd:filmYear>
            <letterboxd:watchlist>Yes</letterboxd:watchlist>
          </item>
        </channel>
      </rss>`;

    const lbRes = await syncLetterboxdV2(db, ownerId, "carlos", {
      fetchFn: (async () => new Response(lbXml, { status: 200 })) as unknown as typeof fetch,
    });
    expect(lbRes.fetchedCount).toBe(2);
    expect(lbRes.watchedCount).toBe(1);
    expect(lbRes.watchlistCount).toBe(1);
  });

  test("getV2HomeFeedPayload filters closet/myStuff/wearLogs/wishlist and paginates by cursor", () => {
    createItem(db, { ownerId, kind: "garment", title: "Waxed Jacket", stance: "owned" });
    createItem(db, { ownerId, kind: "outfit", title: "Tuesday Outfit", stance: "owned" });
    createItem(db, { ownerId, kind: "product", title: "Cannondale Bike", stance: "owned" });
    createItem(db, { ownerId, kind: "product", title: "Wishlist Bag", stance: "wishlist" });
    createItem(db, { ownerId, kind: "recipe", title: "Gazpacho", stance: "saved_ref" });
    createItem(db, { ownerId, kind: "note", subtype: "memo", title: "Encrypted Note", isEncrypted: true });

    const allDefault = getV2HomeFeedPayload(db, ownerId, new URLSearchParams());
    expect(allDefault.vaultTotalCount).toBe(5);
    expect(allDefault.closetCount).toBe(2);
    expect(allDefault.myStuffCount).toBe(1);
    expect(allDefault.wishlistCount).toBe(1);
    expect(allDefault.wearLogCount).toBe(1);
    expect(allDefault.saves.some((s) => s.entity?.title === "Encrypted Note")).toBe(false);

    const filtered = getV2HomeFeedPayload(
      db,
      ownerId,
      new URLSearchParams("excludeCloset=true&excludeMyStuff=true")
    );
    expect(filtered.saves.map((s) => s.entity?.title).sort()).toEqual(["Gazpacho", "Wishlist Bag"]);

    const page1 = getV2HomeFeedPayload(db, ownerId, new URLSearchParams("includeWearLogs=true&limit=2"));
    expect(page1.saves).toHaveLength(2);
    expect(page1.nextCursor).not.toBeNull();
    const page2 = getV2HomeFeedPayload(
      db,
      ownerId,
      new URLSearchParams(`includeWearLogs=true&limit=2&cursor=${page1.nextCursor}`)
    );
    expect(page2.saves).toHaveLength(2);
    const seenIds = new Set([...page1.saves, ...page2.saves].map((s) => s.save.id));
    expect(seenIds.size).toBe(4);
  });

  test("golden snapshot: home feed counts, cursor pagination, and board tree match v2 data", () => {
    if (!existsSync(GOLDEN_SNAPSHOT)) return;
    const golden = new Database(GOLDEN_SNAPSHOT, { readonly: true });
    try {
      const owner = golden.prepare(`SELECT id FROM users LIMIT 1`).get() as { id: string };
      const page1 = getV2HomeFeedPayload(golden, owner.id, new URLSearchParams("limit=50"));
      expect(page1.vaultTotalCount).toBe(1198);
      expect(page1.closetCount).toBeGreaterThan(150);
      expect(page1.myStuffCount).toBeGreaterThan(400);
      expect(page1.saves).toHaveLength(50);
      expect(page1.nextCursor).not.toBeNull();

      const page2 = getV2HomeFeedPayload(
        golden,
        owner.id,
        new URLSearchParams(`limit=50&cursor=${page1.nextCursor}`)
      );
      expect(page2.saves).toHaveLength(50);
      const overlap = page2.saves.filter((s) =>
        page1.saves.some((p1) => p1.save.id === s.save.id)
      );
      expect(overlap).toHaveLength(0);

      const lists = getV2UserListsAsLegacy(golden, owner.id);
      const tree = getV2BoardTreeAsLegacy(golden, owner.id);
      expect(lists.length).toBeGreaterThanOrEqual(6);
      expect(tree.length).toBeGreaterThan(0);
    } finally {
      golden.close();
    }
  });
});
