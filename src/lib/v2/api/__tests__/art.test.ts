import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import Database from "better-sqlite3";
import crypto from "crypto";
import fs from "fs";
import os from "os";
import path from "path";
import { applyV2Schema } from "@/db/v2/ddl";
import { validateFacetsForKind } from "@/db/v2/facets";
import { seedV2Defaults } from "@/db/v2/seeds";
import {
  ensureArtCollection,
  handleCreateArtPiece,
  handleDeleteArtPiece,
  handleGetArtPiece,
  handleListArtPieces,
  handleUpdateArtPiece,
  isSafeRemoteImageUrl,
} from "@/lib/v2/api/art";
import { computeV2VaultFacetCounts } from "@/lib/v2/api/search";
import { resolveConfinedShareMediaRelPath } from "@/lib/v2/api/shareProjection";
import { resolveCollectionItemIds } from "@/db/v2/visibility";
import { createItem } from "@/lib/v2/items/service";
import {
  mapPurchaseHubItemToV2Record,
  shouldPushOwnedItemToPurchaseHub,
} from "@/lib/v2/sync/purchaseHub";
import { searchArtworks } from "@/lib/enrichment/providers/artworks";

function createTestDb() {
  const db = new Database(":memory:");
  applyV2Schema(db, { isMemory: true });
  seedV2Defaults(db);
  const ownerId = crypto.randomUUID();
  db.prepare(
    `INSERT INTO users (id, email, username, display_name, is_admin) VALUES (?, ?, ?, ?, ?)`
  ).run(ownerId, "art@test.local", "arttest", "Art Test", 1);
  return { db, ownerId };
}

describe("Art Pieces v2 Vertical", () => {
  let db: Database.Database;
  let ownerId: string;

  beforeEach(() => {
    ({ db, ownerId } = createTestDb());
  });

  afterEach(() => {
    db.close();
  });

  it("validates strict artwork collector facets and rejects unknown keys", () => {
    const valid = validateFacetsForKind("artwork", {
      yearCreated: "2022",
      artFormat: "engraving",
      medium: "Bespoke paper embossing",
      dimensionsCm: "70 × 100 cm",
      edition: "Unique",
      editionSize: 1,
      signed: true,
      framed: true,
      frameDetails: "Oak frame 70×100 cm",
      provenance: "PROJECT.ROOTS",
      certificateOfAuthenticity: true,
    });
    expect(valid.artFormat).toBe("engraving");
    expect(valid.framed).toBe(true);

    expect(() =>
      validateFacetsForKind("artwork", { bogusKey: "nope" })
    ).toThrow();
  });

  it("excludes subtype='architecture' from Art Pieces smart collection and facet counts", () => {
    const colId = ensureArtCollection(db, ownerId);
    const artItem = createItem(db, {
      ownerId,
      kind: "artwork",
      subtype: "painting",
      title: "Es inevitable",
      brandOrCreator: "Violeta Maya",
      stance: "saved_ref",
    });
    const archItem = createItem(db, {
      ownerId,
      kind: "artwork",
      subtype: "architecture",
      title: "Villa Valls Architecture",
      brandOrCreator: "iwanbaan",
      stance: "saved_ref",
    });

    const ids = resolveCollectionItemIds(db, colId).map((x) => x.itemId);
    expect(ids).toContain(artItem.item.id);
    expect(ids).not.toContain(archItem.item.id);

    const counts = computeV2VaultFacetCounts(db, ownerId);
    expect(counts.artPieces).toBe(1);
    expect(counts.artLiked).toBe(1);

    const defaultList = handleListArtPieces(db, ownerId, {});
    expect((defaultList.body.pieces as unknown[]).length).toBe(1);

    const withArchList = handleListArtPieces(db, ownerId, { includeArchitecture: true });
    expect((withArchList.body.pieces as unknown[]).length).toBe(2);
  });

  it("supports full CRUD, Purchase Hub push gating, and stance transitions", async () => {
    const pushedPayloads: Array<Record<string, unknown>> = [];
    const mockFetch = (async (url: string | URL | Request, init?: RequestInit) => {
      if (String(url).endsWith("/api/products") && init?.method === "POST") {
        pushedPayloads.push(JSON.parse(String(init.body || "{}")));
        return new Response(JSON.stringify({ product_id: "prd_art_test_1", order_id: "ord_1" }), {
          status: 201,
          headers: { "Content-Type": "application/json" },
        });
      }
      if (String(url).includes("/api/products/") && init?.method === "PATCH") {
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      }
      return new Response("not found", { status: 404 });
    }) as typeof fetch;

    const created = await handleCreateArtPiece(
      db,
      ownerId,
      {
        title: "Bespoke Framed Embossing",
        artist: "Camille Deniau",
        stance: "owned",
        artFormat: "engraving",
        medium: "Bespoke paper embossing",
        framed: true,
        provenance: "PROJECT.ROOTS (UK)",
        acquiredAt: "2022-01-28",
        pricePaidCents: 30573,
        pricePaidCurrency: "CHF",
        privateState: {
          orderRef: "PROJECT.ROOTS #200432",
        },
      },
      { baseUrl: "http://mock-ph.local", fetchFn: mockFetch }
    );
    expect(created.status).toBe(201);
    const piece = created.body.piece as Record<string, any>;
    expect(piece.artist).toBe("Camille Deniau");
    expect(piece.purchaseHubProductId).toBe("prd_art_test_1");
    expect(pushedPayloads.length).toBe(1);
    expect(pushedPayloads[0].category).toBe("Art");

    // Wishlist piece must NOT push to Purchase Hub
    const wish = await handleCreateArtPiece(
      db,
      ownerId,
      {
        title: "Esperando lo inevitable",
        artist: "Alex Llovet",
        stance: "wishlist",
        artFormat: "photography",
        edition: "Edition of 7",
        editionSize: 7,
        framed: false,
        provenance: "Fifty Dots Gallery, Barcelona",
      },
      { baseUrl: "http://mock-ph.local", fetchFn: mockFetch }
    );
    expect(wish.status).toBe(201);
    expect(pushedPayloads.length).toBe(1);

    // Get + Update + Filter
    const got = handleGetArtPiece(db, ownerId, piece.id);
    expect(got.status).toBe(200);

    const updated = await handleUpdateArtPiece(
      db,
      ownerId,
      piece.id,
      { locationLabel: "Living Room", framed: true, frameDetails: "Custom oak" },
      { baseUrl: "http://mock-ph.local", fetchFn: mockFetch }
    );
    expect(updated.status).toBe(200);
    expect((updated.body.piece as any).locationLabel).toBe("Living Room");
    expect((updated.body.piece as any).frameDetails).toBe("Custom oak");

    const ownedList = handleListArtPieces(db, ownerId, { stance: "owned", framed: "framed" });
    expect((ownedList.body.pieces as unknown[]).length).toBe(1);

    // Archive
    const del = handleDeleteArtPiece(db, ownerId, piece.id);
    expect(del.status).toBe(200);
    expect(handleGetArtPiece(db, ownerId, piece.id).status).toBe(404);
  });

  it("maps Purchase Hub Art items to artwork while excluding empty picture frames", () => {
    const artRec = mapPurchaseHubItemToV2Record({
      product_id: "prd_camille",
      canonical_name: "Bespoke Framed Embossing",
      brand: "Camille Deniau",
      category: "Art",
      retailers: "PROJECT.ROOTS",
      latest_unit_price: 305.73,
      native_currency: "CHF",
      ownership_status: "owned",
    });
    expect(artRec.kind).toBe("artwork");
    expect(artRec.subtype).toBe("engraving");
    expect(artRec.silhouette).toBe("art_frame");
    expect(artRec.facets?.artFormat).toBe("engraving");
    expect(artRec.facets?.framed).toBe(true);

    const frameRec = mapPurchaseHubItemToV2Record({
      product_id: "prd_frame",
      canonical_name: "Bilderrahmen Holz Buonarotti eiche 70x100 cm",
      category: "Tools & DIY",
      retailers: "hornbach",
      ownership_status: "owned",
    });
    expect(frameRec.kind).toBe("product");

    expect(shouldPushOwnedItemToPurchaseHub({ kind: "artwork", stance: "owned" })).toBe(true);
    expect(shouldPushOwnedItemToPurchaseHub({ kind: "artwork", stance: "wishlist" })).toBe(false);
  });

  it("allows artworks/ media paths in shareProjection and blocks unsafe SSRF image URLs", () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "curio-art-media-"));
    try {
      const artDir = path.join(tmpDir, "artworks");
      fs.mkdirSync(artDir, { recursive: true });
      fs.writeFileSync(path.join(artDir, "piece-1.webp"), "RIFFWEBPVP8 ");
      expect(
        resolveConfinedShareMediaRelPath("/curio/api/v1/media/artworks/piece-1.webp", tmpDir)
      ).toBe("artworks/piece-1.webp");
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }

    expect(isSafeRemoteImageUrl("https://www.artic.edu/iiif/2/abc/full/843,/0/default.jpg")).toBe(true);
    expect(isSafeRemoteImageUrl("http://127.0.0.1:8760/secret.png")).toBe(false);
    expect(isSafeRemoteImageUrl("http://localhost:3000/a.png")).toBe(false);
    expect(isSafeRemoteImageUrl("http://192.168.1.5/a.png")).toBe(false);
    expect(isSafeRemoteImageUrl("file:///etc/passwd")).toBe(false);
  });

  it("deduplicates museum searchArtworks candidates across Met and AIC", async () => {
    const mockFetch = (async (url: string | URL | Request) => {
      const u = String(url);
      if (u.includes("collectionapi.metmuseum.org/public/collection/v1/search")) {
        return new Response(JSON.stringify({ objectIDs: [101] }), { status: 200 });
      }
      if (u.includes("collectionapi.metmuseum.org/public/collection/v1/objects/101")) {
        return new Response(
          JSON.stringify({
            title: "The Great Wave",
            artistDisplayName: "Katsushika Hokusai",
            objectDate: "1831",
            medium: "Polychrome woodblock print",
            primaryImageSmall: "https://images.metmuseum.org/wave.jpg",
          }),
          { status: 200 }
        );
      }
      if (u.includes("api.artic.edu/api/v1/artworks/search")) {
        return new Response(
          JSON.stringify({
            data: [
              {
                id: 24645,
                title: "The Great Wave",
                artist_title: "Katsushika Hokusai",
                date_display: "1831",
                medium_display: "Color woodblock print",
                image_id: "img-wave",
              },
              {
                id: 27992,
                title: "A Sunday on La Grande Jatte",
                artist_title: "Georges Seurat",
                date_display: "1884–86",
                medium_display: "Oil on canvas",
                image_id: "img-jatte",
              },
            ],
          }),
          { status: 200 }
        );
      }
      return new Response("not found", { status: 404 });
    }) as typeof fetch;

    const results = await searchArtworks("Great Wave", { fetchFn: mockFetch, limit: 6 });
    expect(results.length).toBe(2);
    expect(results[0].metObjectId).toBe("101");
    expect(results[1].aicId).toBe("27992");
  });
});
