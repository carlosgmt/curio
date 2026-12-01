import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import Database from "better-sqlite3";
import { existsSync, unlinkSync } from "fs";
import { applyV2Schema } from "@/db/v2/ddl";
import { seedV2Defaults } from "@/db/v2/seeds";
import { validateFacetsForKind } from "@/db/v2/facets";
import { projectItemForPublic } from "@/db/v2/visibility";
import { createItem } from "@/lib/v2/items/service";
import { captureV2Item } from "@/lib/v2/ingest/capture";
import { createEdge } from "@/lib/v2/edges/service";
import { generateV2ItemJsonLd } from "@/lib/federation/v2";
import {
  mapLegacyTypePathToV2Kind,
  mapV2KindToLegacy,
  resolveArchetypeFromV2,
} from "@/lib/v2/projection/archetypeMap";
import { toLegacyCardProjectionFromPublic } from "@/lib/v2/projection/legacyCard";
import { renderSemanticDoc } from "@/lib/search/v2-semantic-doc";
import { migrateV1ToV2 } from "../../../../scripts/migrate_v1_to_v2";

const TEMP_V1_FIXTURE = "/tmp/curio-p5c1-v1.db";
const TEMP_V2_TARGET = "/tmp/curio-p5c1-v2.db";

function cleanupTempDbs() {
  for (const base of [TEMP_V1_FIXTURE, TEMP_V2_TARGET]) {
    for (const suffix of ["", "-wal", "-shm"]) {
      if (existsSync(base + suffix)) unlinkSync(base + suffix);
    }
  }
}

function setupMemoryDb(): { db: Database.Database; ownerId: string } {
  const db = new Database(":memory:");
  applyV2Schema(db, { isMemory: true });
  seedV2Defaults(db);
  const ownerId = "owner-p5c1";
  db.prepare(`INSERT INTO users (id, email, username, display_name) VALUES (?, ?, ?, ?)`).run(
    ownerId,
    "p5c1@test.local",
    "carlos",
    "Carlos"
  );
  return { db, ownerId };
}

describe("Curio v2 Sub-Phase 5C-1: Schema v2.1, ArchetypeMap, Resolver & Migrator Hardening", () => {
  let db: Database.Database;
  let ownerId: string;

  beforeEach(() => {
    const setup = setupMemoryDb();
    db = setup.db;
    ownerId = setup.ownerId;
  });

  afterAll(() => {
    cleanupTempDbs();
  });

  test("Schema v2.1 supports creator, wine, artwork, music track/playlist, design facets & JSON-LD with zero private leaks", () => {
    const creator = createItem(db, {
      ownerId,
      kind: "creator",
      subtype: "architect",
      silhouette: "creator",
      title: "Alvar Aalto",
      visibility: "PUBLIC",
      facets: {
        role: "Architect & Designer",
        birthYear: 1898,
        deathYear: 1976,
        nationality: "Finnish",
        movements: ["Modernism", "Nordic Functionalism"],
        disciplines: ["Architecture", "Furniture Design"],
        websiteUrl: "https://www.alvaraalto.fi",
        notableWorks: ["Villa Mairea", "Paimio Chair"],
      },
    });

    const wine = createItem(db, {
      ownerId,
      kind: "wine",
      subtype: "wine",
      silhouette: "tall_portrait",
      title: "Viña Tondonia Reserva",
      brandOrCreator: "López de Heredia",
      year: 2012,
      stance: "owned",
      rating: 9.2,
      visibility: "PUBLIC",
      pricePaidCents: 4200,
      pricePaidCurrency: "EUR",
      facets: {
        winery: "Bodegas R. López de Heredia",
        country: "Spain",
        region: "La Rioja",
        appellation: "DOCa Rioja",
        varietals: ["Tempranillo", "Garnacha"],
        colorStyle: "red",
        abv: 13.0,
        drinkingWindowFrom: 2022,
        drinkingWindowTo: 2036,
        servingTempC: 16,
        tastingNotes: ["dried cherry", "vanilla oak", "leather"],
      },
      privateState: {
        bottleQty: 3,
        bottleFormatMl: 750,
        cellarLocation: "Rack A2",
        tastingLogs: [{ date: "2026-10-12", note: "Decant 45 min", score: 9.2 }],
      },
      offers: [
        {
          merchantSlug: "bodeboca",
          merchantName: "Bodeboca",
          offerUrl: "https://www.bodeboca.com/vino/vina-tondonia-reserva",
          priceCents: 4850,
          currency: "EUR",
          inStock: true,
          isPreferred: true,
        },
      ],
    });

    const artwork = createItem(db, {
      ownerId,
      kind: "artwork",
      subtype: "painting",
      silhouette: "art_frame",
      title: "Guernica",
      brandOrCreator: "Pablo Picasso",
      year: 1937,
      rating: 9.8,
      visibility: "PUBLIC",
      facets: {
        yearCreated: "1937",
        medium: "Oil on canvas",
        dimensionsCm: "349 × 776 cm",
        movement: "Cubism",
        collectionOrMuseum: "Museo Reina Sofía",
        accessionNumber: "DE00050",
      },
    });

    const track = createItem(db, {
      ownerId,
      kind: "music",
      subtype: "track",
      silhouette: "art_frame",
      title: "Veridis Quo",
      brandOrCreator: "Daft Punk",
      year: 2001,
      visibility: "PUBLIC",
      facets: {
        musicType: "track",
        durationSec: 345,
        bpm: 112,
        isrc: "GBDUW0000067",
      },
    });

    const playlist = createItem(db, {
      ownerId,
      kind: "music",
      subtype: "playlist",
      silhouette: "art_frame",
      title: "Late Night Architecture",
      visibility: "PUBLIC",
      facets: {
        musicType: "playlist",
        trackCount: 2,
        platform: "Spotify",
        externalPlaylistUrl: "https://open.spotify.com/playlist/37i9dQZF1DX0",
        tracklist: [
          { title: "Veridis Quo", durationSec: 345, position: 1 },
          "Dayvan Cowboy",
        ],
      },
    });

    const chair = createItem(db, {
      ownerId,
      kind: "product",
      subtype: "furniture",
      title: "Armchair 41 Paimio",
      brandOrCreator: "Artek",
      stance: "wishlist",
      facets: {
        design: {
          designer: "Alvar Aalto",
          manufacturer: "Artek",
          designYear: 1932,
          dimensionsCm: "60 × 80 × 64 cm",
          materials: ["bent birch", "laminated wood"],
          finish: "White lacquer seat",
          room: "Living Room",
        },
      },
    });

    expect(chair.item.kind).toBe("product");

    // Strict facet schemas must reject unknown keys
    expect(() => validateFacetsForKind("wine", { winery: "Test", bogusField: 123 })).toThrow();
    expect(() => validateFacetsForKind("artwork", { medium: "Oil", secretKey: "x" })).toThrow();
    expect(() => validateFacetsForKind("creator", { role: "Artist", extraKey: true })).toThrow();

    // Public projection preserves wine/artwork ratings while stripping price_paid and private_state
    const pubWine = projectItemForPublic(db, wine.item);
    const pubArt = projectItemForPublic(db, artwork.item);
    const pubCreator = projectItemForPublic(db, creator.item);
    const pubTrack = projectItemForPublic(db, track.item);
    const pubPlaylist = projectItemForPublic(db, playlist.item);

    expect(pubWine?.rating).toBe(9.2);
    expect(pubArt?.rating).toBe(9.8);
    expect(JSON.stringify(pubWine)).not.toContain("Rack A2");
    expect(JSON.stringify(pubWine)).not.toContain("bottleQty");
    expect(JSON.stringify(pubWine)).not.toContain("4200");

    // JSON-LD outputs canonical Schema.org types
    const ldCreator = generateV2ItemJsonLd(pubCreator);
    const ldArt = generateV2ItemJsonLd(pubArt);
    const ldWine = generateV2ItemJsonLd(pubWine);
    const ldTrack = generateV2ItemJsonLd(pubTrack);
    const ldPlaylist = generateV2ItemJsonLd(pubPlaylist);

    expect(ldCreator?.["@type"]).toBe("Person");
    expect(ldArt?.["@type"]).toBe("VisualArtwork");
    expect(ldWine?.["@type"]).toBe("Product");
    expect(ldWine?.category).toBe("Wine");
    expect(JSON.stringify(ldWine)).toContain("Bodeboca");
    expect(JSON.stringify(ldWine)).not.toContain("4200");
    expect(ldTrack?.["@type"]).toBe("MusicRecording");
    expect(ldPlaylist?.["@type"]).toBe("MusicPlaylist");

    // Shared archetypeMap consistency
    expect(mapV2KindToLegacy("creator", "architect")).toEqual({
      coreType: "CREATOR",
      typePath: "/person/architect",
    });
    expect(mapV2KindToLegacy("artwork", "painting")).toEqual({
      coreType: "ART",
      typePath: "/art/painting",
    });
    expect(mapV2KindToLegacy("music", "track")).toEqual({
      coreType: "MEDIA",
      typePath: "/media/music/song",
    });
    expect(mapLegacyTypePathToV2Kind("/product/beverage/wine")).toEqual({
      kind: "wine",
      subtype: "wine",
    });
    expect(mapLegacyTypePathToV2Kind("/person/designer")).toEqual({
      kind: "creator",
      subtype: "designer",
    });
    expect(resolveArchetypeFromV2("wine", "wine")).toBe("wine");
    expect(resolveArchetypeFromV2("creator", "artist")).toBe("creator");
    expect(resolveArchetypeFromV2("artwork", "painting")).toBe("art");

    const cardProj = toLegacyCardProjectionFromPublic(pubWine!);
    expect(cardProj.v2?.kind).toBe("wine");
    expect(cardProj.entity?.coreStructuredData?.winery).toBe("Bodegas R. López de Heredia");
    expect(cardProj.entity?.coreStructuredData?.vintage).toBe(2012);
  });

  test("resolver separates wine vintages, music album vs track, tracks without artist, and artwork vs owned print", async () => {
    // 1. Multi-vintage wine non-collision
    const wine2018 = await captureV2Item(db, {
      ownerId,
      channel: "manual_form",
      kind: "wine",
      subtype: "wine",
      title: "Viña Tondonia Reserva",
      brandOrCreator: "López de Heredia",
      year: 2018,
      stance: "owned",
    });
    const wine2021 = await captureV2Item(db, {
      ownerId,
      channel: "manual_form",
      kind: "wine",
      subtype: "wine",
      title: "Viña Tondonia Reserva",
      brandOrCreator: "López de Heredia",
      year: 2021,
      stance: "wishlist",
    });
    const wine2018Again = await captureV2Item(db, {
      ownerId,
      channel: "chrome_extension",
      sourceSystem: "wine_clip",
      kind: "wine",
      subtype: "wine",
      title: "Viña Tondonia Reserva",
      brandOrCreator: "López de Heredia",
      year: 2018,
      stance: "saved_ref",
    });

    expect(wine2018.action).toBe("created");
    expect(wine2021.action).toBe("created");
    expect(wine2021.details.item.id).not.toBe(wine2018.details.item.id);
    expect(wine2018Again.action).toBe("attached_observation");
    expect(wine2018Again.details.item.id).toBe(wine2018.details.item.id);

    // 2. Music album vs track non-collision + track without artist guard
    const album = await captureV2Item(db, {
      ownerId,
      channel: "omnibox",
      kind: "music",
      subtype: "album",
      title: "Homework",
      brandOrCreator: "Daft Punk",
    });
    const track = await captureV2Item(db, {
      ownerId,
      channel: "omnibox",
      kind: "music",
      subtype: "track",
      title: "Homework",
      brandOrCreator: "Daft Punk",
    });
    expect(track.details.item.id).not.toBe(album.details.item.id);

    const genericTrack1 = await captureV2Item(db, {
      ownerId,
      channel: "omnibox",
      kind: "music",
      subtype: "track",
      title: "Intro",
      brandOrCreator: null,
    });
    const genericTrack2 = await captureV2Item(db, {
      ownerId,
      channel: "omnibox",
      kind: "music",
      subtype: "track",
      title: "Intro",
      brandOrCreator: null,
    });
    expect(genericTrack2.action).toBe("created");
    expect(genericTrack2.details.item.id).not.toBe(genericTrack1.details.item.id);

    // 3. Artwork vs owned print sharing wikidata_qid stay separate & link via VARIANT_OF + CREATED_BY
    const artist = createItem(db, {
      ownerId,
      kind: "creator",
      subtype: "artist",
      title: "Katsushika Hokusai",
    });
    const museumArtwork = await captureV2Item(db, {
      ownerId,
      channel: "omnibox",
      kind: "artwork",
      subtype: "painting",
      title: "The Great Wave off Kanagawa",
      brandOrCreator: "Katsushika Hokusai",
      identifiers: [
        { namespace: "wikidata_qid", value: "Q45005" },
        { namespace: "met_object_id", value: "45434" },
      ],
    });
    const ownedPrint = await captureV2Item(db, {
      ownerId,
      channel: "manual_form",
      kind: "product",
      subtype: "art_print",
      title: "Great Wave Framed Museum Print",
      brandOrCreator: "The Met Store",
      stance: "owned",
      identifiers: [{ namespace: "wikidata_qid", value: "Q45005" }],
    });

    expect(ownedPrint.action).toBe("created");
    expect(ownedPrint.details.item.id).not.toBe(museumArtwork.details.item.id);

    const variantEdge = createEdge(db, {
      ownerId,
      fromItemId: ownedPrint.details.item.id,
      toItemId: museumArtwork.details.item.id,
      relationType: "VARIANT_OF",
    });
    const creatorEdge = createEdge(db, {
      ownerId,
      fromItemId: museumArtwork.details.item.id,
      toItemId: artist.item.id,
      relationType: "CREATED_BY",
    });
    expect(variantEdge.relation_type).toBe("VARIANT_OF");
    expect(creatorEdge.relation_type).toBe("CREATED_BY");
  });

  test("migrator handles 3-level nested lists, all legacy edge types, and v2.1 artwork/wine/creator kinds", () => {
    cleanupTempDbs();
    const v1 = new Database(TEMP_V1_FIXTURE);
    v1.exec(`
      CREATE TABLE users (
        id TEXT PRIMARY KEY, email TEXT NOT NULL, username TEXT NOT NULL,
        display_name TEXT, avatar_url TEXT, password_hash TEXT,
        onboarding_completed INTEGER, is_pro INTEGER, is_admin INTEGER,
        ai_credits_remaining INTEGER, ai_credits_reset_at TEXT,
        custom_domain TEXT, affiliate_tags TEXT, taste_vector BLOB,
        google_sync_tokens TEXT, created_at TEXT NOT NULL
      );
      CREATE TABLE user_sessions (
        id TEXT PRIMARY KEY, user_id TEXT, token TEXT, expires_at TEXT,
        ip_address TEXT, user_agent TEXT, created_at TEXT
      );
      CREATE TABLE user_accounts (
        id TEXT PRIMARY KEY, user_id TEXT, provider TEXT,
        provider_account_id TEXT, created_at TEXT
      );
      CREATE TABLE global_entities (
        id TEXT PRIMARY KEY, entity_key TEXT, canonical_external_id TEXT,
        identity_fingerprint TEXT, brand_or_creator TEXT, type_path TEXT,
        canonical_url TEXT, core_type TEXT, title TEXT, summary TEXT,
        hero_image_url TEXT, core_structured_data TEXT, extended_attributes TEXT,
        price_cents INTEGER, currency TEXT, created_at TEXT, updated_at TEXT
      );
      CREATE TABLE user_saves (
        id TEXT PRIMARY KEY, user_id TEXT, entity_id TEXT,
        type_path TEXT, core_type TEXT, title TEXT, summary TEXT,
        wishlist INTEGER DEFAULT 0, has_converted_purchase INTEGER DEFAULT 0,
        is_private_memo INTEGER DEFAULT 0, private_title TEXT,
        personal_notes TEXT, user_custom_values TEXT, auto_tags TEXT,
        visibility TEXT DEFAULT 'PRIVATE', created_at TEXT
      );
      CREATE TABLE entity_sources (
        id TEXT PRIMARY KEY, entity_id TEXT, seller_name TEXT,
        source_url TEXT, price_cents INTEGER, currency TEXT, in_stock INTEGER
      );
      CREATE TABLE smart_lists (
        id TEXT PRIMARY KEY, user_id TEXT, parent_id TEXT,
        position_index INTEGER, title TEXT, slug TEXT, description TEXT,
        default_layout TEXT, visibility TEXT, is_paywalled INTEGER,
        access_price_cents INTEGER, external_sync_target TEXT,
        auto_rules TEXT, created_at TEXT
      );
      CREATE TABLE list_items (
        id TEXT PRIMARY KEY, list_id TEXT, save_id TEXT,
        position_index INTEGER, section_header TEXT, curator_note TEXT,
        is_pinned INTEGER, added_at TEXT
      );
      CREATE TABLE entry_connections (
        id TEXT PRIMARY KEY, user_id TEXT, source_save_id TEXT,
        target_save_id TEXT, connection_type TEXT, context_note TEXT,
        confidence REAL, weight REAL, metadata TEXT, created_at TEXT
      );
    `);

    const now = "2026-12-01T10:00:00Z";
    v1.prepare(
      `INSERT INTO users (id, email, username, created_at) VALUES ('u1', 'u1@local', 'u1', ?)`
    ).run(now);

    const addSave = (opts: {
      id: string;
      key: string;
      typePath: string;
      coreType: string;
      title: string;
      csd?: Record<string, unknown>;
      converted?: number;
    }) => {
      const eid = `ent-${opts.id}`;
      v1.prepare(
        `INSERT INTO global_entities (id, entity_key, type_path, core_type, title, core_structured_data, extended_attributes, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, '{}', ?, ?)`
      ).run(eid, opts.key, opts.typePath, opts.coreType, opts.title, JSON.stringify(opts.csd ?? {}), now, now);
      v1.prepare(
        `INSERT INTO user_saves (id, user_id, entity_id, type_path, core_type, title, has_converted_purchase, created_at)
         VALUES (?, 'u1', ?, ?, ?, ?, ?, ?)`
      ).run(opts.id, eid, opts.typePath, opts.coreType, opts.title, opts.converted ?? 0, now);
    };

    addSave({
      id: "s-wine",
      key: "wine:tondonia",
      typePath: "/product/beverage/wine",
      coreType: "PRODUCT",
      title: "Viña Tondonia 2014",
      csd: { winery: "López de Heredia", region: "Rioja", releaseYear: 2014 },
    });
    addSave({
      id: "s-art-ref",
      key: "art:guernica",
      typePath: "/product/art",
      coreType: "PRODUCT",
      title: "Guernica",
      csd: { medium: "Oil on canvas" },
      converted: 0,
    });
    addSave({
      id: "s-art-print",
      key: "purchase-hub:print-1",
      typePath: "/product/art",
      coreType: "PRODUCT",
      title: "Guernica Exhibition Print",
      converted: 1,
    });
    addSave({
      id: "s-creator",
      key: "creator:picasso",
      typePath: "/person/artist",
      coreType: "CREATOR",
      title: "Pablo Picasso",
      csd: { role: "Painter" },
    });

    // Insert 3-level nested lists intentionally in reverse order (Grandchild first, Root last!)
    v1.prepare(
      `INSERT INTO smart_lists (id, user_id, parent_id, position_index, title, slug, visibility, created_at)
       VALUES (?, 'u1', ?, ?, ?, ?, 'PRIVATE', ?)`
    ).run("list-3", "list-2", 0, "Cubism Room", "cubism-room", now);
    v1.prepare(
      `INSERT INTO smart_lists (id, user_id, parent_id, position_index, title, slug, visibility, created_at)
       VALUES (?, 'u1', ?, ?, ?, ?, 'PRIVATE', ?)`
    ).run("list-2", "list-1", 0, "Madrid Museums", "madrid-museums", now);
    v1.prepare(
      `INSERT INTO smart_lists (id, user_id, parent_id, position_index, title, slug, visibility, created_at)
       VALUES (?, 'u1', NULL, 0, 'Culture', 'culture', 'PRIVATE', ?)`
    ).run("list-1", now);

    // All legacy connection types + an unrecognized type
    const addConn = (id: string, fromId: string, toId: string, type: string) => {
      v1.prepare(
        `INSERT INTO entry_connections (id, user_id, source_save_id, target_save_id, connection_type, created_at)
         VALUES (?, 'u1', ?, ?, ?, ?)`
      ).run(id, fromId, toId, type, now);
    };
    addConn("c1", "s-art-print", "s-art-ref", "MATERIAL_VARIANT");
    addConn("c2", "s-wine", "s-art-ref", "COMPLEMENTARY_TO");
    addConn("c3", "s-art-ref", "s-art-print", "EVOLUTION_OF");
    addConn("c4", "s-art-ref", "s-creator", "DERIVATION_OF");
    addConn("c5", "s-wine", "s-creator", "COUNTERPOINT_TO");
    addConn("c6", "s-art-print", "s-creator", "LEGACY_MYSTERY_TYPE");
    v1.close();

    const stats = migrateV1ToV2(TEMP_V1_FIXTURE, TEMP_V2_TARGET);
    expect(stats.items).toBe(4);
    expect(stats.collections).toBe(3);
    expect(stats.edges).toBe(6);

    const v2 = new Database(TEMP_V2_TARGET, { readonly: true });
    expect(v2.pragma("foreign_key_check")).toHaveLength(0);

    const byId = (id: string) =>
      v2.prepare(`SELECT kind, subtype FROM items WHERE id = ?`).get(id) as {
        kind: string;
        subtype: string | null;
      };
    expect(byId("s-wine")).toEqual({ kind: "wine", subtype: "wine" });
    expect(byId("s-art-ref")).toEqual({ kind: "artwork", subtype: null });
    expect(byId("s-art-print")).toEqual({ kind: "product", subtype: "art_print" });
    expect(byId("s-creator")).toEqual({ kind: "creator", subtype: "artist" });

    const grandchild = v2
      .prepare(`SELECT parent_id FROM collections WHERE id = 'list-3'`)
      .get() as { parent_id: string };
    expect(grandchild.parent_id).toBe("list-2");

    const edgeTypes = (
      v2.prepare(`SELECT relation_type FROM item_edges ORDER BY relation_type`).all() as Array<{
        relation_type: string;
      }>
    ).map((e) => e.relation_type);
    expect(edgeTypes).toContain("VARIANT_OF");
    expect(edgeTypes).toContain("USED_WITH");
    expect(edgeTypes).toContain("REPLACED_BY");
    expect(edgeTypes).toContain("ABOUT");
    expect(edgeTypes).toContain("COUNTERPOINT_TO");
    expect(edgeTypes).toContain("PAIRS_WITH");

    v2.close();
  });

  test("renderSemanticDoc formats natural language text for wine, artwork, creator, music, and design facets", () => {
    const wineDoc = renderSemanticDoc({
      title: "Viña Tondonia Reserva",
      kind: "wine",
      subtype: "wine",
      brandOrCreator: "López de Heredia",
      facets: {
        appellation: "DOCa Rioja",
        varietals: ["Tempranillo", "Garnacha"],
        tastingNotes: ["dried cherry", "cedar"],
      },
    });
    expect(wineDoc).toContain("DOCa Rioja");
    expect(wineDoc).toContain("Tempranillo, Garnacha");
    expect(wineDoc).toContain("dried cherry, cedar");

    const artDoc = renderSemanticDoc({
      title: "Guernica",
      kind: "artwork",
      subtype: "painting",
      brandOrCreator: "Pablo Picasso",
      facets: {
        medium: "Oil on canvas",
        collectionOrMuseum: "Museo Reina Sofía",
        movement: "Cubism",
      },
    });
    expect(artDoc).toContain("Oil on canvas");
    expect(artDoc).toContain("Museo Reina Sofía");
    expect(artDoc).toContain("Cubism");

    const creatorDoc = renderSemanticDoc({
      title: "Alvar Aalto",
      kind: "creator",
      subtype: "architect",
      facets: {
        role: "Architect",
        movements: ["Nordic Functionalism"],
        notableWorks: ["Villa Mairea"],
      },
    });
    expect(creatorDoc).toContain("Nordic Functionalism");
    expect(creatorDoc).toContain("Villa Mairea");

    const designDoc = renderSemanticDoc({
      title: "PH 5 Pendant",
      kind: "product",
      subtype: "lighting",
      facets: {
        design: {
          designer: "Poul Henningsen",
          materials: ["spun aluminum"],
          designYear: 1958,
          room: "Dining Room",
        },
      },
    });
    expect(designDoc).toContain("Poul Henningsen");
    expect(designDoc).toContain("spun aluminum");
    expect(designDoc).toContain("Dining Room");

    const trackDoc = renderSemanticDoc({
      title: "Late Night Architecture",
      kind: "music",
      subtype: "playlist",
      facets: {
        musicType: "playlist",
        tracklist: [{ title: "Veridis Quo" }, "Dayvan Cowboy"],
      },
    });
    expect(trackDoc).toContain("Veridis Quo");
    expect(trackDoc).toContain("Dayvan Cowboy");
  });
});
