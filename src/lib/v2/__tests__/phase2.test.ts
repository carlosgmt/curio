import { describe, expect, test, beforeEach } from "bun:test";
import Database from "better-sqlite3";
import { existsSync } from "fs";
import { applyV2Schema, buildSafeFtsQuery } from "@/db/v2/ddl";
import { seedV2Defaults } from "@/db/v2/seeds";
import { canViewPublicly, type V2ItemRow } from "@/db/v2/visibility";
import {
  archiveItem,
  createItem,
  deleteItem,
  getItemDetails,
  getItemDetailsForViewer,
  updateItem,
} from "@/lib/v2/items/service";
import {
  confirmInferredEdge,
  createEdge,
  dismissEdge,
  getConnectedItems,
  partitionV2Edges,
} from "@/lib/v2/edges/service";
import {
  addItemToCollection,
  createCollection,
  excludeItemFromCollection,
  getCollectionBySlugWithItems,
  getItemCollectionMemberships,
  toggleItemInCollections,
  updateCollection,
} from "@/lib/v2/collections/service";
import {
  toLegacyCardProjectionFromDetails,
  toLegacyCardProjectionFromPublic,
} from "@/lib/v2/projection/legacyCard";
import { migrateV1ToV2 } from "../../../../scripts/migrate_v1_to_v2";

function setupMemoryDb(): { db: Database.Database; ownerId: string; otherUserId: string } {
  const db = new Database(":memory:");
  applyV2Schema(db, { isMemory: true });
  seedV2Defaults(db);

  const ownerId = "user-owner-1";
  const otherUserId = "user-other-2";
  db.prepare(
    `INSERT INTO users (id, email, username, display_name) VALUES (?, ?, ?, ?)`
  ).run(ownerId, "owner@example.com", "owner", "Owner");
  db.prepare(
    `INSERT INTO users (id, email, username, display_name) VALUES (?, ?, ?, ?)`
  ).run(otherUserId, "other@example.com", "other", "Other");

  return { db, ownerId, otherUserId };
}

describe("Curio v2 Core Domain Services (In-Memory)", () => {
  let db: Database.Database;
  let ownerId: string;
  let otherUserId: string;

  beforeEach(() => {
    const setup = setupMemoryDb();
    db = setup.db;
    ownerId = setup.ownerId;
    otherUserId = setup.otherUserId;
  });

  test("createItem, updateItem 3-way overrides, FTS5 sync, embed dedupe, and encrypted memo isolation", () => {
    const bike = createItem(db, {
      ownerId,
      kind: "product",
      subtype: "bicycle",
      title: "Cannondale Topstone Neo SL 1",
      brandOrCreator: "Cannondale",
      model: "BSB-141",
      primaryDomain: "cycling",
      stance: "owned",
      pricePaidCents: 285630,
      pricePaidCurrency: "EUR",
      tags: ["e-bike", "gravel"],
      facets: { features: ["lightweight"] },
      privateState: { serialNumber: "SN-XYZ-99", retailerPurchasedFrom: "biketech24" },
    });

    expect(bike.item.kind).toBe("product");
    expect(bike.domains.map((d) => d.domainSlug)).toEqual(["cycling"]);
    expect(bike.tags.map((t) => t.tag)).toEqual(["e-bike", "gravel"]);
    expect(bike.observations).toHaveLength(1);

    // FTS5 populated cleanly (including hyphenated model)
    const ftsBike = db
      .prepare(`SELECT item_id FROM item_search_fts WHERE item_search_fts MATCH ?`)
      .all(buildSafeFtsQuery("BSB-141")!) as Array<{ item_id: string }>;
    expect(ftsBike.map((r) => r.item_id)).toContain(bike.item.id);

    // Deduplicated background embed job
    const jobs1 = db
      .prepare(`SELECT * FROM background_jobs WHERE queue_name = 'embed' AND dedupe_key = ?`)
      .all(`embed:${bike.item.id}`);
    expect(jobs1).toHaveLength(1);

    // Update records 3-way user_overrides_json without creating duplicate embed jobs
    const updated = updateItem(
      db,
      bike.item.id,
      ownerId,
      { title: "Cannondale Topstone Neo SL 1 Custom", personalNotes: "Gravel commuter" },
      { source: "manual", sourceSystem: "purchase_hub" }
    );
    const overrides = JSON.parse(updated.item.user_overrides_json);
    expect(overrides.title.lastSyncedValue).toBe("Cannondale Topstone Neo SL 1");
    expect(overrides.title.sourceSystem).toBe("purchase_hub");
    expect(overrides.personalNotes.lastSyncedValue).toBeNull();

    const jobs2 = db
      .prepare(`SELECT * FROM background_jobs WHERE queue_name = 'embed' AND dedupe_key = ?`)
      .all(`embed:${bike.item.id}`);
    expect(jobs2).toHaveLength(1);

    // Encrypted memo skips FTS5, skips embed queue, and forces visibility=PRIVATE
    const memo = createItem(db, {
      ownerId,
      kind: "note",
      subtype: "memo",
      title: "SecretSafePhrase777",
      personalNotes: "enc:v1:abc123",
      visibility: "PUBLIC",
      isEncrypted: true,
    });
    expect(memo.item.visibility).toBe("PRIVATE");
    expect(memo.item.is_encrypted).toBe(1);

    const ftsMemo = db
      .prepare(`SELECT item_id FROM item_search_fts WHERE item_search_fts MATCH ?`)
      .all(buildSafeFtsQuery("SecretSafePhrase777")!);
    expect(ftsMemo).toHaveLength(0);

    const memoJobs = db
      .prepare(`SELECT * FROM background_jobs WHERE dedupe_key = ?`)
      .all(`embed:${memo.item.id}`);
    expect(memoJobs).toHaveLength(0);
  });

  test("edges: multi-edge per pair, WORN_IN canonical flip, symmetric ordering, dismiss guard, and archive suspend", () => {
    const bike = createItem(db, { ownerId, kind: "product", subtype: "bicycle", title: "Bike", stance: "owned" });
    const bag = createItem(db, { ownerId, kind: "product", subtype: "cycling_accessory", title: "Frame Bag", stance: "owned" });
    const jacket = createItem(db, { ownerId, kind: "garment", title: "Rain Shell", stance: "owned" });
    const outfit = createItem(db, { ownerId, kind: "outfit", title: "Rain Ride", stance: "owned" });

    // Multi-edge between same pair (MOUNTED_ON + PAIRS_WITH)
    const e1 = createEdge(db, {
      ownerId,
      fromItemId: bag.item.id,
      toItemId: bike.item.id,
      relationType: "MOUNTED_ON",
      origin: "manual",
    });
    const e2 = createEdge(db, {
      ownerId,
      fromItemId: bag.item.id,
      toItemId: bike.item.id,
      relationType: "PAIRS_WITH",
      origin: "manual",
    });
    expect(e1.id).not.toBe(e2.id);
    expect(e2.from_item_id < e2.to_item_id).toBe(true);

    // WORN_IN auto-flips outfit -> garment to canonical garment -> outfit
    const wearEdge = createEdge(db, {
      ownerId,
      fromItemId: outfit.item.id,
      toItemId: jacket.item.id,
      relationType: "WORN_IN",
      origin: "synced",
      sourceSystem: "closet",
    });
    expect(wearEdge.from_item_id).toBe(jacket.item.id);
    expect(wearEdge.to_item_id).toBe(outfit.item.id);

    // Inferred edge dismiss guard vs manual reactivation
    const inferred = createEdge(db, {
      ownerId,
      fromItemId: jacket.item.id,
      toItemId: bike.item.id,
      relationType: "USED_WITH",
      origin: "inferred",
      confidence: 0.85,
    });
    const dismissed = dismissEdge(db, inferred.id, ownerId)!;
    expect(dismissed.status).toBe("dismissed");

    // Re-running inference does NOT resurrect dismissed edge
    const retryInferred = createEdge(db, {
      ownerId,
      fromItemId: jacket.item.id,
      toItemId: bike.item.id,
      relationType: "USED_WITH",
      origin: "inferred",
      confidence: 0.95,
    });
    expect(retryInferred.status).toBe("dismissed");

    // Manual creation reactivates & confirms
    const reactivated = createEdge(db, {
      ownerId,
      fromItemId: jacket.item.id,
      toItemId: bike.item.id,
      relationType: "USED_WITH",
      origin: "manual",
    });
    expect(reactivated.status).toBe("active");
    expect(reactivated.origin).toBe("manual");

    // Inferred confirmation
    const inf2 = createEdge(db, {
      ownerId,
      fromItemId: bag.item.id,
      toItemId: jacket.item.id,
      relationType: "COMPATIBLE_WITH",
      origin: "inferred",
      confidence: 0.8,
    });
    const confirmed = confirmInferredEdge(db, inf2.id, ownerId)!;
    expect(confirmed.origin).toBe("manual");
    expect(confirmed.confidence).toBe(1.0);

    // Partitioning works cleanly without regex
    const bikeEdges = getConnectedItems(db, bike.item.id);
    const partitioned = partitionV2Edges(bikeEdges);
    expect(partitioned.structural).toHaveLength(2); // MOUNTED_ON + USED_WITH
    expect(partitioned.curatedPairs).toHaveLength(1); // PAIRS_WITH

    // Archiving outfit suspends synced WORN_IN edge and removes from FTS
    expect(archiveItem(db, outfit.item.id, ownerId)).toBe(true);
    const wearAfterArchive = db
      .prepare(`SELECT status FROM item_edges WHERE id = ?`)
      .get(wearEdge.id) as { status: string };
    expect(wearAfterArchive.status).toBe("suspended");

    const ftsOutfit = db
      .prepare(`SELECT item_id FROM item_search_fts WHERE item_search_fts MATCH ?`)
      .all(buildSafeFtsQuery("Rain Ride")!);
    expect(ftsOutfit).toHaveLength(0);
    expect(deleteItem(db, outfit.item.id, ownerId)).toBe(true);
  });

  test("collections: dynamic query_spec_json, exclude override, cached_item_count, cycle check, paywall/visibility", () => {
    const bike = createItem(db, {
      ownerId,
      kind: "product",
      subtype: "bicycle",
      title: "Cannondale Topstone",
      primaryDomain: "cycling",
      stance: "owned",
      visibility: "PRIVATE",
    });
    const garmin = createItem(db, {
      ownerId,
      kind: "product",
      subtype: "electronics",
      title: "Garmin Edge 530",
      primaryDomain: "cycling",
      stance: "owned",
      visibility: "PRIVATE",
    });
    const secretMemo = createItem(db, {
      ownerId,
      kind: "note",
      subtype: "memo",
      title: "Secret Note",
      personalNotes: "enc:v1:xyz",
      isEncrypted: true,
    });

    const parentPrivate = createCollection(db, ownerId, {
      title: "Private Gear",
      slug: "private-gear",
      visibility: "PRIVATE",
    });
    const cyclingPublic = createCollection(db, ownerId, {
      title: "Cycling Setup",
      slug: "cycling-setup",
      parentId: parentPrivate.id,
      visibility: "PUBLIC",
      querySpec: { domains: ["cycling"] },
    });

    expect(cyclingPublic.cached_item_count).toBe(2);

    // Exclude Garmin from dynamic Cycling collection
    excludeItemFromCollection(db, cyclingPublic.id, garmin.item.id);
    const memberships = getItemCollectionMemberships(db, ownerId, garmin.item.id);
    const cycMem = memberships.find((m) => m.id === cyclingPublic.id)!;
    expect(cycMem.isExcluded).toBe(true);
    expect(cycMem.isMember).toBe(false);

    // Non-owner views public child board: PRIVATE parent omitted from ancestors, Garmin excluded, Bike included & sanitized
    const view = getCollectionBySlugWithItems(db, "cycling-setup", otherUserId)!;
    expect(view.isOwner).toBe(false);
    expect(view.ancestors).toHaveLength(0);
    expect(view.itemCount).toBe(1);
    expect(view.sections[0].items[0].publicItem!.id).toBe(bike.item.id);

    // Cycle rejection
    expect(() =>
      updateCollection(db, parentPrivate.id, ownerId, { parentId: cyclingPublic.id })
    ).toThrow(/Cycle detected/);

    // Paywall gating
    const paidBoard = createCollection(db, ownerId, {
      title: "Pro Routes",
      slug: "pro-routes",
      visibility: "PUBLIC",
      isPaywalled: true,
      accessPriceCents: 999,
    });
    addItemToCollection(db, paidBoard.id, bike.item.id);
    expect(() => getCollectionBySlugWithItems(db, "pro-routes", otherUserId)).toThrow(
      /PAYWALL_REQUIRED/
    );

    // Grant paid checkout session -> now accessible
    db.prepare(
      `INSERT INTO checkout_sessions (id, board_id, curator_id, buyer_user_id, total_cents, status, ucp_line_items, affiliate_items, expires_at)
       VALUES ('ses_1', ?, ?, ?, 999, 'COMPLETED', '[]', '[]', '2099-01-01')`
    ).run(paidBoard.id, ownerId, otherUserId);
    const paidView = getCollectionBySlugWithItems(db, "pro-routes", otherUserId)!;
    expect(paidView.itemCount).toBe(1);

    // Toggle manual membership
    toggleItemInCollections(db, ownerId, garmin.item.id, [parentPrivate.id]);
    const refreshedParent = db
      .prepare(`SELECT cached_item_count FROM collections WHERE id = ?`)
      .get(parentPrivate.id) as { cached_item_count: number };
    expect(refreshedParent.cached_item_count).toBe(1);

    // Hard-sealed memo cannot be viewed publicly even if manually added
    addItemToCollection(db, cyclingPublic.id, secretMemo.item.id);
    const memoRow = db.prepare(`SELECT * FROM items WHERE id = ?`).get(secretMemo.item.id) as V2ItemRow;
    expect(canViewPublicly(db, memoRow, otherUserId)).toBe(false);
  });

  test("toLegacyCardProjection: separates owner telemetry from public projection cleanly", () => {
    const jacket = createItem(db, {
      ownerId,
      kind: "garment",
      title: "Brava Chore Jacket",
      brandOrCreator: "Brava",
      primaryDomain: "wardrobe",
      stance: "owned",
      pricePaidCents: 18000,
      pricePaidCurrency: "EUR",
      personalNotes: "Bought in Madrid",
      facets: { garmentType: "jacket", size: "M" },
      privateState: { inLaundry: true, serialNumber: "SECRET-001" },
      offers: [
        {
          merchantSlug: "brava",
          merchantName: "Brava Fabrics",
          offerUrl: "https://bravafabrics.com/products/chore-jacket",
          priceCents: 18000,
          currency: "EUR",
          isPreferred: true,
        },
      ],
    });
    const shirt = createItem(db, {
      ownerId,
      kind: "garment",
      title: "Uniqlo Tee",
      stance: "owned",
      visibility: "PUBLIC",
    });
    createEdge(db, {
      ownerId,
      fromItemId: jacket.item.id,
      toItemId: shirt.item.id,
      relationType: "CO_WORN_WITH",
      origin: "synced",
      sourceSystem: "closet",
    });

    const board = createCollection(db, ownerId, {
      title: "Public Wardrobe",
      slug: "pub-wardrobe",
      visibility: "PUBLIC",
    });
    addItemToCollection(db, board.id, jacket.item.id);

    const ownerDetails = getItemDetails(db, jacket.item.id)!;
    const ownerCard = toLegacyCardProjectionFromDetails(ownerDetails);
    expect(ownerCard.save.personalNotes).toBe("Bought in Madrid");
    expect(ownerCard.save.userCustomValues.inLaundry).toBe(true);
    expect(ownerCard.connections).toHaveLength(1);
    expect(ownerCard.connections![0].isAutoCoWear).toBe(true);

    const viewerRes = getItemDetailsForViewer(db, jacket.item.id, otherUserId);
    expect(viewerRes.status).toBe("ok");
    if (viewerRes.status === "ok" && !viewerRes.isOwner) {
      const publicCard = toLegacyCardProjectionFromPublic(viewerRes.publicItem, {
        edges: [],
      });
      const json = JSON.stringify(publicCard);
      expect(json).not.toContain("Bought in Madrid");
      expect(json).not.toContain("inLaundry");
      expect(json).not.toContain("SECRET-001");
      expect(publicCard.entity?.title).toBe("Brava Chore Jacket");
    }
  });
});

describe("Curio v2 Services on Live 1,198-Item Snapshot", () => {
  const SNAPSHOT_V1 = "/tmp/curio-v1-snapshot.db";
  const SNAPSHOT_V2 = "/tmp/curio-v2-verify.db";

  function openSnapshotV2(): Database.Database | null {
    if (!existsSync(SNAPSHOT_V2)) {
      if (!existsSync(SNAPSHOT_V1)) return null;
      migrateV1ToV2(SNAPSHOT_V1, SNAPSHOT_V2);
    }
    return new Database(SNAPSHOT_V2, { readonly: true });
  }

  test("serves all 6 PUBLIC boards without regressions or private leaks, and projects all kinds", () => {
    const v2 = openSnapshotV2();
    if (!v2) return;

    try {
      for (const slug of ["granada", "m-said", "music", "recipes", "wardrobe", "outfits"]) {
        const res = getCollectionBySlugWithItems(v2, slug, undefined);
        expect(res).not.toBeNull();
        expect(res!.isOwner).toBe(false);
        expect(res!.itemCount).toBeGreaterThan(0);

        if (slug === "wardrobe" || slug === "outfits") {
          expect(res!.ancestors).toHaveLength(0); // PRIVATE 'closet' parent omitted
        }
        if (slug === "recipes") {
          const allStates = res!.sections
            .flatMap((s) => s.items)
            .map((e) => e.publicItem?.consumptionState);
          expect(allStates.includes("idea")).toBe(false);
        }

        const firstEntry = res!.sections[0].items[0];
        const card = toLegacyCardProjectionFromPublic(firstEntry.publicItem!, {
          edges: firstEntry.edges,
          creatorAffiliateTags: res!.owner?.affiliateTags ?? null,
        });
        expect(card.save.id).toBeTruthy();
        expect(card.entity?.title).toBeTruthy();

        const serialized = JSON.stringify(res);
        expect(serialized).not.toContain("mail.google.com");
        expect(serialized).not.toContain("inLaundry");
        expect(serialized).not.toContain("pricePaidCents");
      }

      // Cannondale bike access gating
      const bikeRow = v2
        .prepare(`SELECT id, owner_id FROM items WHERE title LIKE '%Cannondale%' LIMIT 1`)
        .get() as { id: string; owner_id: string };
      const ownerView = getItemDetailsForViewer(v2, bikeRow.id, bikeRow.owner_id);
      expect(ownerView.status).toBe("ok");
      if (ownerView.status === "ok" && ownerView.isOwner) {
        expect(ownerView.details.item.price_paid_cents).toBe(285630);
        expect(ownerView.details.observations.some((o) => o.source_system === "purchase_hub")).toBe(
          true
        );
      }
      const anonView = getItemDetailsForViewer(v2, bikeRow.id, null);
      expect(anonView.status).toBe("forbidden");

      // Legacy card projection works for one item of every distinct kind in live snapshot
      const distinctKinds = v2
        .prepare(`SELECT kind, min(id) AS sample_id FROM items GROUP BY kind`)
        .all() as Array<{ kind: string; sample_id: string }>;
      expect(distinctKinds.length).toBeGreaterThanOrEqual(10);

      for (const { sample_id } of distinctKinds) {
        const details = getItemDetails(v2, sample_id)!;
        const card = toLegacyCardProjectionFromDetails(details);
        expect(card.save.id).toBe(sample_id);
        expect(card.entity?.title).toBeTruthy();
        expect(card.entity?.coreType).toBeTruthy();
        expect(card.entity?.typePath).toBeTruthy();
      }
    } finally {
      v2.close();
    }
  });
});
