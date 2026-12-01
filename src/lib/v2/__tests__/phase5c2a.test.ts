import { beforeEach, describe, expect, test } from "bun:test";
import Database from "better-sqlite3";
import { applyV2Schema } from "@/db/v2/ddl";
import { seedV2Defaults } from "@/db/v2/seeds";
import { projectItemForPublic, type V2ItemRow } from "@/db/v2/visibility";
import { createItem, getItemDetails } from "@/lib/v2/items/service";
import { createCollection, addItemToCollection } from "@/lib/v2/collections/service";
import { handlePatchV2Item } from "@/lib/v2/api/items";
import {
  handleLegacyCustomFieldsGet,
  handleLegacyCustomFieldsPost,
  handleLegacyMarkBoughtV2,
  handleLegacyPatchV2Save,
} from "@/lib/v2/api/saves";
import { drainPendingV2Jobs } from "@/lib/v2/jobs/drainer";
import { embedItemsById } from "@/lib/v2/search/embedder";
import type { OllamaEmbedClient } from "@/lib/v2/search/ollama";
import {
  isV2PublicBoardMediaAllowed,
  isV2PublicEntityImageUrl,
} from "@/lib/v2/api/media";
import {
  handleV2LegacyConnectionsDelete,
  handleV2LegacyConnectionsGet,
  handleV2LegacyConnectionsPost,
  handleV2ListClonePost,
  handleV2ListItemsDelete,
  handleV2ListItemsPost,
  handleV2ListItemsReorderPut,
  handleV2ListMembershipsGet,
  handleV2ListsReorderPost,
  handleV2PublicListsGet,
} from "@/lib/v2/api/legacyLists";
import {
  handleV2BatchImport,
  handleV2ClipCapture,
  handleV2Disambiguate,
  handleV2InstagramImport,
  handleV2OmniboxCapture,
  handleV2SuggestExistingItems,
} from "@/lib/v2/api/capture";
import { sanitizeUniversalClipPayload } from "@/lib/clip/protocol";
import { parseGoodreadsCSV } from "@/lib/importers/goodreads";
import { parseLetterboxdCSV } from "@/lib/importers/letterboxd";
import { parseGoogleMapsSavedPlaces } from "@/lib/importers/takeout";

function setupMemoryDb(): { db: Database.Database; ownerId: string; guestId: string } {
  const db = new Database(":memory:");
  applyV2Schema(db, { isMemory: true });
  seedV2Defaults(db);
  const ownerId = "owner-p5c2a";
  const guestId = "guest-p5c2a";
  db.prepare(`INSERT INTO users (id, email, username, display_name) VALUES (?, ?, ?, ?)`).run(
    ownerId,
    "p5c2a@test.local",
    "carlos",
    "Carlos"
  );
  db.prepare(`INSERT INTO users (id, email, username, display_name) VALUES (?, ?, ?, ?)`).run(
    guestId,
    "guest@test.local",
    "visitor",
    "Visitor"
  );
  return { db, ownerId, guestId };
}

describe("Curio v2 Sub-Phase 5C-2A: Write Fixes, Drainer, Public Media, Lists & Capture", () => {
  let db: Database.Database;
  let ownerId: string;
  let guestId: string;

  beforeEach(() => {
    const s = setupMemoryDb();
    db = s.db;
    ownerId = s.ownerId;
    guestId = s.guestId;
  });

  test("handleLegacyPatchV2Save preserves stance='owned', switches typePath cleanly, and maps userCustomValues", async () => {
    const bike = createItem(db, {
      ownerId,
      kind: "product",
      subtype: "bicycle",
      title: "Cannondale Topstone",
      stance: "owned",
      pricePaidCents: 289900,
    });

    // Clearing wishlist: false on an owned item MUST NOT overwrite stance='owned' with saved_ref
    const res1 = await handleLegacyPatchV2Save(
      db,
      bike.item.id,
      ownerId,
      {
        wishlist: false,
        userCustomValues: { customSeatNote: "Brooks C17", rating: 9 },
      },
      { skipExternalWriteThrough: true }
    );
    expect(res1.status).toBe(200);
    const updated1 = getItemDetails(db, bike.item.id)!;
    expect(updated1.item.stance).toBe("owned");
    expect(updated1.item.rating).toBe(9);
    const priv = JSON.parse(updated1.item.private_state_json);
    expect(priv.extra?.customSeatNote).toBe("Brooks C17");

    // Switching typePath across kinds must drop incompatible old facets cleanly
    const artItem = createItem(db, {
      ownerId,
      kind: "product",
      subtype: "art",
      title: "Sunflowers",
      facets: { specs: { legacy: true } },
    });
    const res2 = await handleLegacyPatchV2Save(
      db,
      artItem.item.id,
      ownerId,
      { typePath: "/art/painting" },
      { skipExternalWriteThrough: true }
    );
    expect(res2.status).toBe(200);
    expect(getItemDetails(db, artItem.item.id)!.item.kind).toBe("artwork");

    // Custom fields POST/GET preserve values
    const cfPost = await handleLegacyCustomFieldsPost(db, bike.item.id, ownerId, {
      tireWidth: "40mm",
    });
    expect(cfPost.status).toBe(200);
    const cfGet = handleLegacyCustomFieldsGet(db, bike.item.id, ownerId);
    expect((cfGet.body.userCustomValues as any).tireWidth).toBe("40mm");

    // Private extra never leaks into public projection
    const pub = projectItemForPublic(db, updated1.item);
    expect(JSON.stringify(pub)).not.toContain("Brooks C17");
  });

  test("handlePatchV2Item & mark-bought promote owned product and wine to Purchase Hub with offline retry via drainPendingV2Jobs", async () => {
    let nextId = 500;
    let phCalls = 0;
    const okFetch = (async () => {
      phCalls++;
      return new Response(JSON.stringify({ product_id: `ph-${nextId++}` }), {
        status: 201,
        headers: { "Content-Type": "application/json" },
      });
    }) as unknown as typeof fetch;

    const wishlistRack = createItem(db, {
      ownerId,
      kind: "product",
      subtype: "cycling_accessory",
      title: "Tailfin AeroPack",
      stance: "wishlist",
    });

    // Promote via PATCH stance='owned' -> calls Purchase Hub directly & attaches observation
    const patchRes = await handlePatchV2Item(
      db,
      wishlistRack.item.id,
      ownerId,
      { stance: "owned" },
      { purchaseHubOptions: { fetchFn: okFetch } }
    );
    expect(patchRes.status).toBe(200);
    expect(patchRes.body.purchaseHubSync).toBe(true);
    expect(patchRes.body.purchaseHubProductId).toBe("ph-500");
    expect(phCalls).toBe(1);

    // Offline Purchase Hub -> queues purchase_hub_push job -> drainPendingV2Jobs succeeds cleanly
    const wine = createItem(db, {
      ownerId,
      kind: "wine",
      subtype: "wine",
      title: "Viña Tondonia Reserva",
      year: 2014,
      stance: "wishlist",
    });
    const offlineFetch = (async () => {
      throw new Error("ECONNREFUSED");
    }) as unknown as typeof fetch;

    const markRes = await handleLegacyMarkBoughtV2(
      db,
      wine.item.id,
      ownerId,
      { price: 44, currency: "EUR", retailer: "Provini" },
      { fetchFn: offlineFetch }
    );
    expect(markRes.status).toBe(200);
    expect(markRes.body.purchaseHubSynced).toBe(false);
    expect(markRes.body.queuedPurchaseHubPush).toBe(true);

    const drainRes = await drainPendingV2Jobs(db, {
      queues: ["purchase_hub_push"],
      purchaseHubOptions: { fetchFn: okFetch },
    });
    expect(drainRes.claimed).toBe(1);
    expect(drainRes.completed).toBe(1);
    expect(drainRes.failed).toBe(0);
    const wineAfter = getItemDetails(db, wine.item.id)!;
    expect(wineAfter.observations.some((o) => o.source_system === "purchase_hub")).toBe(true);
  });

  test("drainPendingV2Jobs runs embed & infer_edges jobs and embedItemsById releases gemma4 after enrichCryptic", async () => {
    const releasedModels: string[] = [];
    const mockClient: OllamaEmbedClient = {
      async embedTexts(texts) {
        return texts.map(() => new Float32Array([1, 0, 0, 0]));
      },
      async releaseModel(model = "qwen3-embedding:0.6b") {
        releasedModels.push(model);
      },
      async generateConceptBlurb() {
        return "Gravel bike GPS cycling computer.";
      },
    };

    const bike = createItem(db, {
      ownerId,
      kind: "product",
      subtype: "bicycle",
      title: "Cannondale Topstone Neo SL 1",
      brandOrCreator: "Cannondale",
      primaryDomain: "cycling",
      stance: "owned",
      ownerScope: "personal",
    });
    const mount = createItem(db, {
      ownerId,
      kind: "product",
      subtype: "cycling_accessory",
      title: "Garmin Edge 530 - GPS-Fahrradcomputer",
      brandOrCreator: "Garmin",
      primaryDomain: "cycling",
      stance: "owned",
      ownerScope: "personal",
    });

    await embedItemsById(db, [mount.item.id], {
      client: mockClient,
      enrichCryptic: true,
    });
    expect(releasedModels).toContain("gemma4:12b-it-qat");

    db.prepare(
      `INSERT INTO background_jobs (id, queue_name, dedupe_key, payload_json, status)
       VALUES ('job-infer-1', 'infer_edges', ?, ?, 'QUEUED')`
    ).run(`infer:owner:${ownerId}`, JSON.stringify({ ownerId }));

    const drained = await drainPendingV2Jobs(db, {
      embedClient: mockClient,
      maxJobs: 10,
    });
    expect(drained.claimed).toBeGreaterThanOrEqual(2);
    expect(drained.failed).toBe(0);
    expect(releasedModels).toContain("qwen3-embedding:0.6b");
    expect(getItemDetails(db, bike.item.id)?.edges.length).toBeGreaterThanOrEqual(1);
  });

  test("public media anonymity gates allow PUBLIC board/item images and block private, paywalled, and encrypted items", () => {
    const publicCol = createCollection(db, ownerId, {
      title: "Public Wardrobe",
      slug: "public-wardrobe",
      visibility: "PUBLIC",
      querySpec: { kinds: ["garment"] },
    });
    const paywalledCol = createCollection(db, ownerId, {
      title: "Paid Guide",
      slug: "paid-guide",
      visibility: "PUBLIC",
      isPaywalled: true,
      accessPriceCents: 990,
    });

    const garment = createItem(db, {
      ownerId,
      kind: "garment",
      subtype: "garment",
      title: "Jacket",
      heroImageUrl: "/api/v1/media/closet/cutouts/jacket.png",
      visibility: "PRIVATE",
      facets: { cutoutUrl: "/api/v1/media/closet/cutouts/jacket-alt.png" },
    });
    const privatePaidItem = createItem(db, {
      ownerId,
      kind: "product",
      title: "Paid Only Lamp",
      heroImageUrl: "/api/v1/media/paid-lamp.jpg",
      visibility: "PRIVATE",
    });
    addItemToCollection(db, paywalledCol.id, privatePaidItem.item.id);

    const encryptedMemo = createItem(db, {
      ownerId,
      kind: "note",
      subtype: "memo",
      title: "Secret Scan",
      heroImageUrl: "/api/v1/media/secret-scan.jpg",
      isEncrypted: true,
      visibility: "PRIVATE",
    });

    const publicExternal = createItem(db, {
      ownerId,
      kind: "artwork",
      subtype: "painting",
      title: "Water Lilies",
      heroImageUrl: "https://cdn.museum.org/water-lilies.jpg",
      visibility: "PUBLIC",
    });

    expect(
      isV2PublicBoardMediaAllowed(db, ["closet", "cutouts", "jacket.png"])
    ).toBe(true);
    expect(
      isV2PublicBoardMediaAllowed(db, ["closet", "cutouts", "jacket-alt.png"])
    ).toBe(true);
    expect(isV2PublicBoardMediaAllowed(db, ["paid-lamp.jpg"])).toBe(false);
    expect(isV2PublicBoardMediaAllowed(db, ["secret-scan.jpg"])).toBe(false);
    expect(
      isV2PublicEntityImageUrl(db, "https://cdn.museum.org/water-lilies.jpg")
    ).toBe(true);
    expect(
      isV2PublicEntityImageUrl(db, "https://cdn.museum.org/missing.jpg")
    ).toBe(false);
    void publicCol;
    void encryptedMemo;
    void publicExternal;
  });

  test("connections & lists sub-routes handle legacy types, reordering, memberships, public boards, and cloning without leaks", () => {
    const itemA = createItem(db, {
      ownerId,
      kind: "product",
      title: "Espresso Machine",
      visibility: "PUBLIC",
      pricePaidCents: 149900,
    });
    const itemB = createItem(db, {
      ownerId,
      kind: "product",
      title: "Coffee Grinder",
      visibility: "PUBLIC",
    });
    const secretMemo = createItem(db, {
      ownerId,
      kind: "note",
      subtype: "memo",
      title: "Private Pin",
      personalNotes: "1234",
      isEncrypted: true,
    });

    // Connections
    const connPost = handleV2LegacyConnectionsPost(db, ownerId, {
      sourceSaveId: itemA.item.id,
      targetSaveId: itemB.item.id,
      connectionType: "COMPLEMENTARY_TO",
      contextNote: "Morning setup",
    });
    expect(connPost.status).toBe(201);
    const connGet = handleV2LegacyConnectionsGet(db, ownerId, itemA.item.id);
    expect((connGet.body.connections as any[])).toHaveLength(1);
    const connId = (connPost.body.connection as any).id;
    expect(handleV2LegacyConnectionsDelete(db, ownerId, connId).status).toBe(200);

    // Lists
    const col1 = createCollection(db, ownerId, {
      title: "Coffee Gear",
      slug: "coffee-gear",
      visibility: "PUBLIC",
    });
    const col2 = createCollection(db, ownerId, {
      title: "Travel Kit",
      slug: "travel-kit",
      visibility: "PRIVATE",
    });

    expect(
      handleV2ListItemsPost(db, ownerId, "coffee-gear", { saveId: itemA.item.id }).status
    ).toBe(201);
    expect(
      handleV2ListItemsPost(db, ownerId, "coffee-gear", { saveId: itemB.item.id }).status
    ).toBe(201);
    // Forcibly include secret memo to verify clone strictly strips it
    db.prepare(
      `INSERT INTO collection_items (id, collection_id, item_id, membership_mode)
       VALUES ('ci-enc', ?, ?, 'include')`
    ).run(col1.id, secretMemo.item.id);

    expect(
      handleV2ListItemsReorderPut(db, ownerId, "coffee-gear", [
        { saveId: itemB.item.id, positionIndex: 0, sectionHeader: "Grinders" },
        { saveId: itemA.item.id, positionIndex: 1, sectionHeader: "Machines" },
      ]).status
    ).toBe(200);

    expect(
      handleV2ListsReorderPost(db, ownerId, null, [col2.id, col1.id]).status
    ).toBe(200);
    const mem = handleV2ListMembershipsGet(db, ownerId, itemA.item.id);
    expect((mem.body.boards as any[]).some((b) => b.slug === "coffee-gear" && b.isMember)).toBe(true);

    const pubLists = handleV2PublicListsGet(db);
    expect((pubLists.body.lists as any[])).toHaveLength(1);

    // Clone public board as guest -> excludes encrypted memo & strips owner price_paid_cents
    const cloneRes = handleV2ListClonePost(db, guestId, "coffee-gear");
    expect(cloneRes.status).toBe(200);
    expect(cloneRes.body.clonedCount).toBe(2);
    const clonedId = (cloneRes.body.clonedSaveIds as string[])[0];
    const clonedRow = db
      .prepare(`SELECT * FROM items WHERE id = ?`)
      .get(clonedId) as V2ItemRow;
    expect(clonedRow.owner_id).toBe(guestId);
    expect(clonedRow.price_paid_cents).toBeNull();

    expect(
      handleV2ListItemsDelete(db, ownerId, "coffee-gear", itemB.item.id).status
    ).toBe(200);
  });

  test("omnibox capture, clip capture, disambiguate, suggest, and batch/instagram importers run end-to-end on v2", async () => {
    // 1. Omnibox candidate capture + private memo isolation
    const capCandidate = await handleV2OmniboxCapture(
      db,
      ownerId,
      {
        input: "Dune",
        targetCandidate: {
          title: "Dune",
          creator: "Frank Herbert",
          year: 1965,
          typePath: "/product/book",
          canonicalUrl: "https://openlibrary.org/works/OL893415W",
        },
      },
      { skipNetwork: true }
    );
    expect(capCandidate.status).toBe(201);
    expect((capCandidate.body.save as any).typePath).toBe("/product/book");

    const suggestHits = handleV2SuggestExistingItems(db, ownerId, "Dune");
    expect(suggestHits).toHaveLength(1);

    const disambig = handleV2Disambiguate(db, ownerId, {
      saveId: (capCandidate.body.save as any).id,
      targetUrl: "https://openlibrary.org/works/OL893415W-revised",
      targetCandidate: {
        title: "Dune (Illustrated)",
        creator: "Frank Herbert",
        year: 1965,
        typePath: "/product/book",
      },
    });
    expect(disambig.status).toBe(200);
    expect((disambig.body.entity as any).title).toBe("Dune (Illustrated)");

    const privMemo = await handleV2OmniboxCapture(
      db,
      ownerId,
      { input: "door code 4491 do not share", isPrivateMemo: true },
      { skipNetwork: true }
    );
    expect(privMemo.status).toBe(201);
    expect(privMemo.body.is_private_memo).toBe(true);
    expect(handleV2SuggestExistingItems(db, ownerId, "4491")).toHaveLength(0);

    // 2. Bookmarklet clip capture + deduplication
    const clip = sanitizeUniversalClipPayload({
      url: "https://www.garmin.com/en-US/p/621224",
      name: "Garmin Edge 530",
      brand: "Garmin",
      price: "299.99",
      currency: "EUR",
      selection: "Compact GPS bike computer",
    })!;
    const clip1 = await handleV2ClipCapture(db, ownerId, clip);
    expect(clip1.status).toBe(201);
    const clip2 = await handleV2ClipCapture(db, ownerId, {
      ...clip,
      selection: "Great battery life",
    });
    expect(clip2.status).toBe(200);
    expect(clip2.body.status).toBe("existing");
    expect(
      getItemDetails(db, (clip1.body.save as any).id)!.item.personal_notes
    ).toContain("Great battery life");

    // 3. Batch importers (Letterboxd, Goodreads, Maps, Instagram)
    const lbItems = parseLetterboxdCSV(
      `Name,Year,Letterboxd URI,Rating\nIn the Mood for Love,2000,https://letterboxd.com/film/in-the-mood-for-love/,5\n`
    );
    const grItems = parseGoodreadsCSV(
      `Book Id,Title,Author,ISBN13,My Rating,Exclusive Shelf\n123,Invisible Cities,Italo Calvino,="9780156453806",5,read\n`
    );
    const mapItems = parseGoogleMapsSavedPlaces(
      `Title,Note,URL\nCafé Central,Classic coffeehouse,https://maps.google.com/?cid=999\n`,
      "csv"
    );
    const batchRes = await handleV2BatchImport(db, ownerId, [
      ...lbItems,
      ...grItems,
      ...mapItems,
    ]);
    expect(batchRes.insertedCount).toBe(3);
    expect(batchRes.errors).toHaveLength(0);

    const igRes = await handleV2InstagramImport(db, ownerId, {
      saved_collections: [
        {
          name: "Interiors",
          media_list: [
            {
              title: "dieter_rams",
              string_map_data: {
                "Saved on": { href: "https://www.instagram.com/p/C9xABC123/", timestamp: 1720000000 },
                Author: { value: "dieter_rams" },
              },
            },
          ],
        },
      ],
    });
    expect(igRes.parsedCount).toBe(1);
    expect(igRes.createdSaves).toBe(1);
    expect(igRes.boardsCreated).toBe(1);
  });
});
