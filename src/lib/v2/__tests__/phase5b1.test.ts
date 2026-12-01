import { beforeEach, describe, expect, test } from "bun:test";
import Database from "better-sqlite3";
import { existsSync } from "fs";
import { applyV2Schema } from "@/db/v2/ddl";
import { seedV2Defaults } from "@/db/v2/seeds";
import { createItem, getItemDetailsForViewer } from "@/lib/v2/items/service";
import { addItemToCollection, createCollection, getCollectionBySlugWithItems } from "@/lib/v2/collections/service";
import { createEdge } from "@/lib/v2/edges/service";
import { projectItemForPublic } from "@/db/v2/visibility";
import {
  generateV2ActivityPubCollection,
  generateV2CollectionJsonLd,
  generateV2ItemJsonLd,
  generateV2RssFeed,
} from "@/lib/federation/v2";
import {
  getV2CinemaFilmsPayload,
  getV2LibraryBooksPayload,
  toLegacyListWithSections,
  toLegacySaveDetailsFromViewer,
} from "@/lib/v2/projection/legacyViews";

const GOLDEN_SNAPSHOT = "/tmp/curio-v2-golden.db";

function setupMemoryDb(): { db: Database.Database; ownerId: string } {
  const db = new Database(":memory:");
  applyV2Schema(db, { isMemory: true });
  seedV2Defaults(db);
  const ownerId = "owner-p5b1";
  db.prepare(`INSERT INTO users (id, email, username, display_name) VALUES (?, ?, ?, ?)`).run(
    ownerId,
    "p5b1@test.local",
    "carlos",
    "Carlos"
  );
  return { db, ownerId };
}

describe("Curio v2 Sub-Phase 5B-1: Federation Allowlist, SSR Views, Library & Cinema", () => {
  let db: Database.Database;
  let ownerId: string;

  beforeEach(() => {
    const setup = setupMemoryDb();
    db = setup.db;
    ownerId = setup.ownerId;
  });

  test("federation serializers emit allowlisted public fields only and include retail commerce_offers", () => {
    const bike = createItem(db, {
      ownerId,
      kind: "product",
      subtype: "bicycle",
      title: "Cannondale Topstone Neo SL 1",
      brandOrCreator: "Cannondale",
      model: "Topstone-Neo-SL-1",
      summary: "Lightweight gravel e-bike with Mahle X35 drive.",
      canonicalUrl: "https://www.cannondale.com/en/bikes/electric/topstone-neo",
      heroImageUrl: "https://cdn.example.com/topstone.jpg",
      stance: "owned",
      visibility: "PUBLIC",
      pricePaidCents: 289900,
      pricePaidCurrency: "EUR",
      warrantyUntil: "2028-04-01",
      locationLabel: "Secret Basement Closet B",
      personalNotes: "CONFIDENTIAL-PERSONAL-NOTE-DO-NOT-LEAK",
      observation: {
        sourceSystem: "purchase_hub",
        ingestionChannel: "sync",
        sourceRole: "authoritative_ownership",
        externalId: "ph-bike-1",
        sourceUrl: "https://mail.google.com/mail/u/0/#inbox/secret123",
        isPrivateUrl: true,
      },
      offers: [
        {
          merchantSlug: "bike24",
          merchantName: "Bike24",
          offerUrl: "https://www.bike24.com/p23456.html",
          priceCents: 319900,
          currency: "EUR",
          inStock: true,
          isPreferred: true,
        },
      ],
    });

    const memo = createItem(db, {
      ownerId,
      kind: "note",
      subtype: "memo",
      title: "Private Bike Lock PIN",
      personalNotes: "9481",
      isEncrypted: true,
      visibility: "PRIVATE",
    });

    const board = createCollection(db, ownerId, {
      title: "Cycling Kit",
      slug: "cycling-kit",
      description: "Public cycling setup",
      visibility: "PUBLIC",
    });
    addItemToCollection(db, board.id, bike.item.id, { curatorNote: "Main commuter and gravel bike" });
    // Even if someone forcibly linked an encrypted memo, public projection must strip it
    db.prepare(
      `INSERT INTO collection_items (id, collection_id, item_id, membership_mode, position_index)
       VALUES ('ci-secret', ?, ?, 'include', 1)`
    ).run(board.id, memo.item.id);

    const publicProj = projectItemForPublic(db, bike.item, "Main commuter and gravel bike");
    expect(publicProj).not.toBeNull();
    const itemJsonLd = generateV2ItemJsonLd(publicProj, { username: "carlos", displayName: "Carlos" });
    const itemJsonStr = JSON.stringify(itemJsonLd);
    expect(itemJsonStr).toContain("Bike24");
    expect(itemJsonStr).toContain("3199.00");
    expect(itemJsonStr).not.toContain("2899");
    expect(itemJsonStr).not.toContain("CONFIDENTIAL-PERSONAL-NOTE-DO-NOT-LEAK");
    expect(itemJsonStr).not.toContain("Secret Basement Closet B");
    expect(itemJsonStr).not.toContain("2028-04-01");
    expect(itemJsonStr).not.toContain("mail.google.com");

    const publicBoard = getCollectionBySlugWithItems(db, "cycling-kit", null);
    expect(publicBoard).not.toBeNull();
    expect(publicBoard!.itemCount).toBe(1);

    const boardJsonLd = JSON.stringify(generateV2CollectionJsonLd(db, publicBoard, "https://curio.app"));
    const rssXml = generateV2RssFeed(db, publicBoard!, "https://curio.app");
    const apJson = JSON.stringify(generateV2ActivityPubCollection(db, publicBoard!, "https://curio.app"));

    for (const serialized of [boardJsonLd, rssXml, apJson]) {
      expect(serialized).toContain("Cannondale Topstone Neo SL 1");
      expect(serialized).not.toContain("Private Bike Lock PIN");
      expect(serialized).not.toContain("CONFIDENTIAL-PERSONAL-NOTE-DO-NOT-LEAK");
      expect(serialized).not.toContain("mail.google.com");
      expect(serialized).not.toContain("2899");
    }
  });

  test("legacyView adapters separate owner vs public viewer boundaries", () => {
    const prod = createItem(db, {
      ownerId,
      kind: "product",
      title: "Kettler Barista Kettle",
      brandOrCreator: "Fellow",
      stance: "owned",
      visibility: "PUBLIC",
      pricePaidCents: 14500,
      personalNotes: "Bought with voucher CODE-555",
      offers: [
        {
          merchantSlug: "fellow",
          merchantName: "Fellow",
          offerUrl: "https://fellowproducts.com/kettle",
          priceCents: 19500,
          currency: "USD",
          inStock: true,
          isPreferred: true,
        },
      ],
    });
    const col = createCollection(db, ownerId, {
      title: "Coffee Gear",
      slug: "coffee-gear",
      visibility: "PUBLIC",
    });
    addItemToCollection(db, col.id, prod.item.id);

    const anonView = getItemDetailsForViewer(db, prod.item.id, null);
    const anonLegacy = toLegacySaveDetailsFromViewer(db, anonView);
    expect(anonLegacy.isOwner).toBe(false);
    expect(anonLegacy.details?.save.personalNotes).toBeNull();
    expect(anonLegacy.details?.entity?.priceCents).toBe(19500);

    const ownerView = getItemDetailsForViewer(db, prod.item.id, ownerId);
    const ownerLegacy = toLegacySaveDetailsFromViewer(db, ownerView);
    expect(ownerLegacy.isOwner).toBe(true);
    expect(ownerLegacy.details?.save.personalNotes).toBe("Bought with voucher CODE-555");
    expect(ownerLegacy.details?.entity?.priceCents).toBe(14500);

    const anonBoard = toLegacyListWithSections(
      db,
      getCollectionBySlugWithItems(db, "coffee-gear", null)!
    );
    expect(anonBoard.sections[0].items[0].save.personalNotes).toBeNull();
    expect(anonBoard.sections[0].items[0].entity?.priceCents).toBe(19500);
  });

  test("getV2LibraryBooksPayload and getV2CinemaFilmsPayload compute accurate views and stats", () => {
    const book = createItem(db, {
      ownerId,
      kind: "book",
      subtype: "book",
      title: "The Timeless Way of Building",
      brandOrCreator: "Christopher Alexander",
      year: 1979,
      stance: "owned",
      consumptionState: "consumed",
      consumedAt: "2026-03-10",
      rating: 10,
      facets: {
        pageCount: 552,
        format: "PHYSICAL",
      },
      observation: {
        sourceSystem: "goodreads",
        ingestionChannel: "sync",
        sourceRole: "consumption_log",
        externalId: "gr-1067",
      },
      identifiers: [{ namespace: "isbn13", value: "9780195024029" }],
    });

    const film = createItem(db, {
      ownerId,
      kind: "film",
      subtype: "film",
      title: "Past Lives",
      brandOrCreator: "Celine Song",
      year: 2023,
      stance: "saved_ref",
      consumptionState: "consumed",
      consumedAt: "2026-02-14",
      rating: 9,
      facets: {
        genres: ["Drama", "Romance"],
        runtimeMin: 106,
      },
      observation: {
        sourceSystem: "letterboxd",
        ingestionChannel: "sync",
        sourceRole: "consumption_log",
        externalId: "lb-past-lives",
      },
    });

    createEdge(db, {
      ownerId,
      fromItemId: film.item.id,
      toItemId: book.item.id,
      relationType: "INSPIRED_BY",
      origin: "manual",
    });

    const lib = getV2LibraryBooksPayload(db, ownerId);
    expect(lib.schemaVersion).toBe(2);
    expect(lib.books).toHaveLength(1);
    expect(lib.books[0].author).toBe("Christopher Alexander");
    expect(lib.books[0].isOwned).toBe(true);
    expect(lib.books[0].readingStatus).toBe("FINISHED");
    expect(lib.books[0].sources).toEqual(["MY_STUFF", "GOODREADS"]);
    expect(lib.books[0].card.connections).toHaveLength(1);
    expect(lib.stats.finishedCount).toBe(1);
    expect(lib.stats.totalPagesRead).toBe(552);

    const cinema = getV2CinemaFilmsPayload(db, ownerId);
    expect(cinema.schemaVersion).toBe(2);
    expect(cinema.films).toHaveLength(1);
    expect(cinema.films[0].director).toBe("Celine Song");
    expect(cinema.films[0].watchStatus).toBe("WATCHED");
    expect(cinema.films[0].sources).toEqual(["LETTERBOXD"]);
    expect(cinema.films[0].card.connections).toHaveLength(1);
    expect(cinema.stats.watchedCount).toBe(1);
    expect(cinema.stats.totalHoursWatched).toBe(1.8);
  });

  test("golden snapshot: all 6 PUBLIC boards, Library, and Cinema project safely with zero leaks", () => {
    if (!existsSync(GOLDEN_SNAPSHOT)) return;
    const golden = new Database(GOLDEN_SNAPSHOT, { readonly: true });
    try {
      const publicSlugs = ["granada", "m-said", "music", "recipes", "wardrobe", "outfits"];
      for (const slug of publicSlugs) {
        const colData = getCollectionBySlugWithItems(golden, slug, null);
        expect(colData).not.toBeNull();
        expect(colData!.itemCount).toBeGreaterThan(0);

        const legacyBoard = toLegacyListWithSections(golden, colData!);
        expect(legacyBoard.itemCount).toBe(colData!.itemCount);

        const jsonLdStr = JSON.stringify(generateV2CollectionJsonLd(golden, colData!));
        const rss = generateV2RssFeed(golden, colData!);
        const apStr = JSON.stringify(generateV2ActivityPubCollection(golden, colData!));

        for (const out of [jsonLdStr, rss, apStr]) {
          expect(out).not.toContain("mail.google.com");
          expect(out).not.toContain("mini.orca-banjo");
          expect(out).not.toContain("price_paid_cents");
        }
      }

      const ownerRow = golden.prepare(`SELECT id FROM users LIMIT 1`).get() as { id: string };
      const lib = getV2LibraryBooksPayload(golden, ownerRow.id);
      expect(lib.books.length).toBeGreaterThanOrEqual(80);
      expect(lib.stats.total).toBe(lib.books.length);

      const cinema = getV2CinemaFilmsPayload(golden, ownerRow.id);
      expect(cinema.films.length).toBeGreaterThanOrEqual(85);
      expect(cinema.stats.total).toBe(cinema.films.length);
    } finally {
      golden.close();
    }
  });
});
