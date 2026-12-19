import { describe, expect, it } from "bun:test";
import Database from "better-sqlite3";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { applyV2Schema } from "@/db/v2/ddl";
import { seedV2Defaults } from "@/db/v2/seeds";
import { handleV2BatchImport, handleV2ClipCapture, handleV2OmniboxCapture } from "@/lib/v2/api/capture";
import { mapPurchaseHubItemToV2Record } from "@/lib/v2/sync/purchaseHub";
import { runV2SyncBatch } from "@/lib/v2/sync/engine";
import { createItem } from "@/lib/v2/items/service";
import { extractWineFromClip, isWineHost } from "@/lib/enrichment/providers/wines";
import { parseCellarTrackerCSV, parseVivinoCSV } from "@/lib/importers/wines";
import { extractDesignFromClip, isDesignHost, resolveDesignObject } from "@/lib/enrichment/providers/design";
import { resolveArtwork } from "@/lib/enrichment/providers/artworks";
import { resolveCreator } from "@/lib/enrichment/providers/creators";
import { WineLabelCard } from "@/components/cards/silhouettes/WineLabelCard";
import { ProductCard } from "@/components/cards/silhouettes/ProductCard";
import { ArtFrameCard } from "@/components/cards/silhouettes/ArtFrameCard";
import { CreatorProfileCard } from "@/components/cards/silhouettes/CreatorProfileCard";
import { WineSommelierMode } from "@/components/lightbox/modes/WineSommelierMode";
import { GalleryPlateMode } from "@/components/lightbox/modes/GalleryPlateMode";

const NOW = "2026-12-03T12:00:00.000Z";

function asFetch(fn: (input: RequestInfo | URL) => Promise<Response>): typeof fetch {
  return fn as unknown as typeof fetch;
}

function setupMemoryDb(): { db: Database.Database; userId: string } {
  const db = new Database(":memory:");
  applyV2Schema(db, { isMemory: true });
  seedV2Defaults(db);
  const userId = "u-phase7";
  db.prepare(`INSERT INTO users (id, email, username, display_name) VALUES (?, ?, ?, ?)`).run(
    userId,
    "p7@curio.local",
    "p7collector",
    "Phase 7 Collector"
  );
  return { db, userId };
}

describe("Phase 7 Wave 1 Verticals (Wines, Design/Furniture, Art & Creators)", () => {
  it("7A Wines: detects wine hosts, extracts clip facets, distinguishes multi-vintage items, and imports Vivino & CellarTracker CSVs", async () => {
    expect(isWineHost("https://www.vivino.com/CH/en/domaines-de-la-coterie/w/12345")).toBe(true);
    expect(isWineHost("https://www.provini.ch/en/barolo-2019")).toBe(true);
    expect(isWineHost("https://github.com/torvalds/linux")).toBe(false);

    const clipData = extractWineFromClip({
      url: "https://www.vivino.com/wines/vina-tondonia-reserva-2012",
      name: "López de Heredia Viña Tondonia Reserva Rioja 2012 · Tempranillo 13.5% · 750ml",
      description: "Fine red fruit, cedar spice, and bright acidity from Rioja Alta, Spain.",
    });
    expect(clipData.vintage).toBe(2012);
    expect(clipData.region).toBe("Rioja");
    expect(clipData.country).toBe("Spain");
    expect(clipData.varietals).toContain("Tempranillo");
    expect(clipData.colorStyle).toBe("red");
    expect(clipData.abv).toBe(13.5);

    const { db, userId } = setupMemoryDb();
    try {
      const clip2018 = await handleV2ClipCapture(db, userId, {
        url: "https://www.vivino.com/US/en/ridge-monte-bello/w/991?year=2018",
        name: "Ridge Monte Bello 2018 Cabernet Sauvignon",
        brand: "Ridge Vineyards",
        retailer: "Vivino",
      });
      const clip2020 = await handleV2ClipCapture(db, userId, {
        url: "https://www.vivino.com/US/en/ridge-monte-bello/w/991?year=2020",
        name: "Ridge Monte Bello 2020 Cabernet Sauvignon",
        brand: "Ridge Vineyards",
        retailer: "Vivino",
      });

      expect(clip2018.status).toBe(201);
      expect(clip2020.status).toBe(201);
      expect((clip2018.body.save as any)?.id).toBeDefined();
      expect((clip2020.body.save as any)?.id).toBeDefined();
      expect((clip2018.body.save as any).id).not.toBe((clip2020.body.save as any).id);

      const vivinoCsv = [
        "Winery,Wine Name,Vintage,Country,Region,Regional wine style,Grape(s),Your rating,Review,Drinking window",
        "López de Heredia,Viña Tondonia Reserva,2012,Spain,Rioja,Spanish Rioja Red,Tempranillo;Garnacha,4.5,Silky terracotta fruit,2024-2038",
      ].join("\n");
      const vivinoParsed = parseVivinoCSV(vivinoCsv);
      expect(vivinoParsed).toHaveLength(1);
      expect(vivinoParsed[0].rating10).toBe(9);
      expect(vivinoParsed[0].drinkingWindowFrom).toBe(2024);

      const ctCsv = [
        "Wine,Producer,Vintage,Country,Region,Appellation,Varietal,Quantity,Bin,BeginConsume,EndConsume,Valuation,PersonalNote",
        "Barolo Monfortino,Giacomo Conterno,2015,Italy,Piedmont,Barolo,Nebbiolo,3,Rack-A2,2027,2045,950,Needs a long decant",
      ].join("\n");
      const ctParsed = parseCellarTrackerCSV(ctCsv);
      expect(ctParsed).toHaveLength(1);
      expect(ctParsed[0].bottleQty).toBe(3);
      expect(ctParsed[0].cellarLocation).toBe("Rack-A2");

      const imported = await handleV2BatchImport(db, userId, [...vivinoParsed, ...ctParsed]);
      expect(imported.insertedCount).toBe(2);

      const wineRows = db
        .prepare(`SELECT kind, title, year, rating, facets_json, private_state_json FROM items WHERE owner_id = ? AND kind = 'wine'`)
        .all(userId) as Array<{
          kind: string;
          title: string;
          year: number | null;
          rating: number | null;
          facets_json: string;
          private_state_json: string;
        }>;
      expect(wineRows.length).toBeGreaterThanOrEqual(4);

      const baroloRow = wineRows.find((r) => r.title.includes("Barolo Monfortino"));
      expect(baroloRow).toBeDefined();
      expect(baroloRow!.year).toBe(2015);
      expect(JSON.parse(baroloRow!.facets_json).appellation).toBe("Barolo");
      const baroloPrivate = JSON.parse(baroloRow!.private_state_json);
      expect(baroloPrivate.bottleQty).toBe(3);
      expect(baroloPrivate.cellarLocation).toBe("Rack-A2");
      expect(baroloPrivate.tastingLogs).toHaveLength(1);

      const phWine = mapPurchaseHubItemToV2Record({
        product_id: "ph-wine-1",
        canonical_name: "Domaine Tempier Bandol Rosé 2023",
        brand: "Domaine Tempier",
        category: "Wine & Spirits",
        retailers: JSON.stringify(["Provini"]),
        total_spent: 38,
        native_currency: "CHF",
      });
      expect(phWine.kind).toBe("wine");
      expect(phWine.year).toBe(2023);
      expect(phWine.facets?.winery).toBe("Domaine Tempier");
    } finally {
      db.close();
    }
  });

  it("7A Wines UI: renders WineLabelCard & WineSommelierMode honestly without fabricated placeholders", () => {
    const emptyCardHtml = renderToStaticMarkup(
      React.createElement(WineLabelCard, {
        save: { id: "w-1", createdAt: NOW, userCustomValues: {} },
        entity: {
          id: "w-1",
          title: "Mystery Cuvée",
          coreType: "PRODUCT",
          canonicalUrl: "https://provini.ch/cuvee",
          coreStructuredData: {},
        },
      })
    );
    expect(emptyCardHtml).not.toContain("Domaine Privé");
    expect(emptyCardHtml).not.toContain("NV");
    expect(emptyCardHtml).not.toContain("Find on Vivino");

    const cellarCardHtml = renderToStaticMarkup(
      React.createElement(WineLabelCard, {
        save: { id: "w-2", createdAt: NOW, userCustomValues: { bottleQty: 4 } },
        entity: {
          id: "w-2",
          title: "Krug Grande Cuvée",
          coreType: "PRODUCT",
          canonicalUrl: "https://www.vivino.com/wines/123",
          coreStructuredData: { winery: "Krug", vintage: 2016, appellation: "Champagne" },
        },
      })
    );
    expect(cellarCardHtml).toContain("4 btl");
    expect(cellarCardHtml).toContain("Champagne");

    const modeHtml = renderToStaticMarkup(
      React.createElement(WineSommelierMode, {
        save: { id: "w-3", userCustomValues: { bottleQty: 2, cellarLocation: "Vault B" } },
        entity: {
          id: "w-3",
          title: "Unicorn Riesling",
          coreStructuredData: { winery: "Egon Müller", vintage: 2021 },
        },
        readOnly: false,
      })
    );
    expect(modeHtml).toContain('data-testid="wine-sommelier-mode"');
    expect(modeHtml).toContain("Egon Müller");
    expect(modeHtml).toContain("Vault B");
    expect(modeHtml).toContain('data-testid="wine-bottle-decrement"');
    expect(modeHtml).toContain('data-testid="wine-log-tasting-toggle"');
    expect(modeHtml).not.toContain("tasting-radar-grid");
  });

  it("7B Design & Furniture: detects design hosts, resolves Wikidata design objects, maps PH furniture, and renders ProductCard specs", async () => {
    expect(isDesignHost("https://www.vitra.com/en-ch/product/eames-lounge-chair")).toBe(true);
    expect(isDesignHost("https://hay.dk/en-gb/p/rey-chair")).toBe(true);
    expect(isDesignHost("https://amazon.com/dp/B001")).toBe(false);

    const extracted = extractDesignFromClip({
      url: "https://www.flos.com/en/lighting/arco-floor-lamp",
      name: "Flos Arco Floor Lamp · 1962 · Achille Castiglioni · Carrara Marble & Stainless Steel",
      description: "Iconic 240 x 220 cm floor lamp designed by Achille Castiglioni.",
      brand: "Flos",
    });
    expect(extracted.subtype).toBe("lighting");
    expect(extracted.design.designYear).toBe(1962);
    expect(extracted.design.materials).toContain("Stone");
    expect(extracted.design.dimensionsCm).toBe("240 x 220 cm");

    const mockFetch = asFetch(async (input) => {
      const url = String(input);
      if (url.includes("wbsearchentities")) {
        return new Response(
          JSON.stringify({
            search: [{ id: "Q1276762", label: "Lounge Chair", description: "1956 chair by Charles and Ray Eames" }],
          }),
          { status: 200 }
        );
      }
      if (url.includes("wbgetentities")) {
        return new Response(
          JSON.stringify({
            entities: {
              Q1276762: {
                labels: { en: { value: "Eames Lounge Chair" } },
                descriptions: { en: { value: "Molded plywood and leather lounge chair" } },
                claims: {
                  P571: [{ mainsnak: { datavalue: { value: { time: "+1956-00-00T00:00:00Z" } } } }],
                  P170: [{ mainsnak: { datavalue: { value: { id: "Q462939" } } } }],
                },
              },
              Q462939: {
                labels: { en: { value: "Charles and Ray Eames" } },
              },
            },
          }),
          { status: 200 }
        );
      }
      if (url.includes("rest_v1/page/summary")) {
        return new Response(JSON.stringify({ extract: "A classic lounge chair." }), { status: 200 });
      }
      return new Response("{}", { status: 404 });
    });

    const resolved = await resolveDesignObject("Eames Lounge Chair", { fetchFn: mockFetch });
    expect(resolved).not.toBeNull();
    expect(resolved!.designFacets.designer).toBe("Charles and Ray Eames");
    expect(resolved!.designFacets.designYear).toBe(1956);

    const phDesign = mapPurchaseHubItemToV2Record({
      product_id: "ph-design-1",
      canonical_name: "Louis Poulsen PH 5 Pendant Lamp",
      brand: "Louis Poulsen",
      category: "Lighting",
      retailers: JSON.stringify(["Vitra Circle"]),
      notes: "Dimensions 50 x 50 x 26.7 cm",
    });
    expect(phDesign.kind).toBe("product");
    expect(phDesign.subtype).toBe("lighting");
    expect((phDesign.facets?.design as any)?.manufacturer).toBe("Louis Poulsen");

    const cardHtml = renderToStaticMarkup(
      React.createElement(ProductCard, {
        save: { id: "d-1", createdAt: NOW, wishlist: false },
        entity: {
          id: "d-1",
          title: "Eames Lounge Chair",
          coreType: "PRODUCT",
          typePath: "/product/furniture",
          brandOrCreator: "Vitra",
          canonicalUrl: "https://vitra.com/eames",
          coreStructuredData: {
            design: {
              designer: "Charles & Ray Eames",
              designYear: 1956,
              materials: ["Walnut", "Leather"],
            },
          },
        },
      })
    );
    expect(cardHtml).toContain('data-testid="product-design-specs"');
    expect(cardHtml).toContain("Charles &amp; Ray Eames");
    expect(cardHtml).toContain("1956");
  });

  it("7C Art & Creators: resolves Met/AIC artworks, expands creator roles via Wikidata, captures v2 facets, and renders GalleryPlateMode", async () => {
    const metFetch = asFetch(async (input) => {
      const url = String(input);
      if (url.includes("metmuseum.org/public/collection/v1/search")) {
        return new Response(JSON.stringify({ objectIDs: [436535] }), { status: 200 });
      }
      if (url.includes("metmuseum.org/public/collection/v1/objects/436535")) {
        return new Response(
          JSON.stringify({
            objectID: 436535,
            title: "Wheat Field with Cypresses",
            artistDisplayName: "Vincent van Gogh",
            objectDate: "1889",
            medium: "Oil on canvas",
            dimensions: "28 7/8 x 36 3/4 in. (73.2 x 93.4 cm)",
            classification: "Paintings",
            accessionNumber: "1993.132",
            primaryImageSmall: "https://images.metmuseum.org/vango/small.jpg",
            objectURL: "https://www.metmuseum.org/art/collection/search/436535",
          }),
          { status: 200 }
        );
      }
      return new Response("{}", { status: 404 });
    });

    const metArt = await resolveArtwork("Wheat Field with Cypresses", { fetchFn: metFetch });
    expect(metArt?.collectionOrMuseum).toBe("The Metropolitan Museum of Art");
    expect(metArt?.accessionNumber).toBe("1993.132");
    expect(metArt?.metObjectId).toBe("436535");

    const aicFetch = asFetch(async (input) => {
      const url = String(input);
      if (url.includes("metmuseum.org")) return new Response("{}", { status: 404 });
      if (url.includes("api.artic.edu/api/v1/artworks/search")) {
        return new Response(
          JSON.stringify({
            data: [
              {
                id: 27992,
                title: "A Sunday on La Grande Jatte",
                artist_title: "Georges Seurat",
                date_display: "1884",
                medium_display: "Oil on canvas",
                dimensions: "207.5 x 308.1 cm",
                image_id: "img-27992",
              },
            ],
            config: { iiif_url: "https://www.artic.edu/iiif/2" },
          }),
          { status: 200 }
        );
      }
      return new Response("{}", { status: 404 });
    });

    const aicArt = await resolveArtwork("A Sunday on La Grande Jatte", { fetchFn: aicFetch });
    expect(aicArt?.collectionOrMuseum).toBe("Art Institute of Chicago");
    expect(aicArt?.iiifImageUrl).toBe("https://www.artic.edu/iiif/2/img-27992/full/843,/0/default.jpg");
    expect(aicArt?.aicId).toBe("27992");

    const creatorFetch = asFetch(async (input) => {
      const url = String(input);
      if (url.includes("en.wikipedia.org/api/rest_v1/page/summary")) {
        return new Response(
          JSON.stringify({
            title: "Dieter Rams",
            description: "German industrial designer and retired academic",
            extract: "Dieter Rams is a German industrial designer associated with Braun and Vitsœ.",
            wikibase_item: "Q76450",
            content_urls: { desktop: { page: "https://en.wikipedia.org/wiki/Dieter_Rams" } },
          }),
          { status: 200 }
        );
      }
      if (url.includes("wbgetentities")) {
        return new Response(
          JSON.stringify({
            entities: {
              Q76450: {
                claims: {
                  P569: [{ mainsnak: { datavalue: { value: { time: "+1932-05-20T00:00:00Z" } } } }],
                  P27: [{ mainsnak: { datavalue: { value: { id: "Q183" } } } }],
                },
              },
              Q183: { labels: { en: { value: "Germany" } } },
            },
          }),
          { status: 200 }
        );
      }
      return new Response("{}", { status: 404 });
    });

    const creator = await resolveCreator("Dieter Rams", { fetchFn: creatorFetch });
    expect(creator?.role).toBe("DESIGNER");
    expect(creator?.birthYear).toBe(1932);
    expect(["Germany", "German"]).toContain(creator?.nationality ?? "");

    const { db, userId } = setupMemoryDb();
    try {
      const omArt = await handleV2OmniboxCapture(
        db,
        userId,
        {
          input: "Wheat Field with Cypresses",
          forcedTypePath: "/product/art",
          targetCandidate: {
            title: "Wheat Field with Cypresses",
            typePath: "/product/art",
            creator: "Vincent van Gogh",
          },
        },
        { fetchFn: metFetch }
      );
      expect(omArt.status).toBe(201);
      const artId = omArt.body.entity_id as string;
      const artRow = db.prepare(`SELECT kind, facets_json FROM items WHERE id = ?`).get(artId) as {
        kind: string;
        facets_json: string;
      };
      expect(artRow.kind).toBe("artwork");
      expect(JSON.parse(artRow.facets_json).collectionOrMuseum).toBe("The Metropolitan Museum of Art");
      const ident = db
        .prepare(`SELECT namespace, value FROM item_identifiers WHERE item_id = ?`)
        .all(artId) as Array<{ namespace: string; value: string }>;
      expect(ident.some((i) => i.namespace === "met_object_id" && i.value === "436535")).toBe(true);
    } finally {
      db.close();
    }

    const plateHtml = renderToStaticMarkup(
      React.createElement(GalleryPlateMode, {
        save: { id: "art-1", userCustomValues: { seenInPerson: true } },
        entity: {
          title: "A Sunday on La Grande Jatte",
          brandOrCreator: "Georges Seurat",
          heroImageUrl: "https://example.local/thumb.jpg",
          coreStructuredData: {
            yearCreated: "1884",
            medium: "Oil on canvas",
            collectionOrMuseum: "Art Institute of Chicago",
            iiifImageUrl: "https://www.artic.edu/iiif/2/img-27992/full/1200,/0/default.jpg",
          },
        },
      })
    );
    expect(plateHtml).toContain('data-testid="gallery-plate-mode"');
    expect(plateHtml).toContain('data-testid="iiif-toggle-btn"');
    expect(plateHtml).toContain("Seen in Person");
    expect(plateHtml).toContain('data-testid="link-artist-profile-btn"');

    const artCardHtml = renderToStaticMarkup(
      React.createElement(ArtFrameCard, {
        save: { id: "art-2", createdAt: NOW },
        entity: {
          id: "art-2",
          title: "The Starry Night",
          coreType: "ART",
          brandOrCreator: "Vincent van Gogh",
          canonicalUrl: "https://www.moma.org/collection/works/79802",
          coreStructuredData: {
            yearCreated: "1889",
            medium: "Oil on canvas",
            collectionOrMuseum: "MoMA",
          },
        },
      })
    );
    expect(artCardHtml).toContain("MoMA");

    const creatorCardHtml = renderToStaticMarkup(
      React.createElement(CreatorProfileCard, {
        save: { id: "cr-1", createdAt: NOW },
        entity: {
          id: "cr-1",
          title: "Dieter Rams",
          coreType: "CREATOR",
          canonicalUrl: "https://en.wikipedia.org/wiki/Dieter_Rams",
          coreStructuredData: { role: "DESIGNER", nationality: "Germany" },
        },
      })
    );
    expect(creatorCardHtml).toContain("designer · Germany");
  });

  it("7D Sync regression: keeps explicit Books & Media items out of wine heuristic, promotes product→wine, and guards cross-kind facet merges", () => {
    const bookRec = mapPurchaseHubItemToV2Record({
      product_id: "prd_book_provini",
      canonical_name: "Bösch, Robert: Engiadina - Deutsch / Englisch",
      category: "Books & Media",
      retailers: "provini",
    });
    expect(bookRec.kind).toBe("book");

    const { db, userId } = setupMemoryDb();
    try {
      const prod = createItem(db, {
        ownerId: userId,
        kind: "product",
        title: "Viña Tondonia Reserva",
        stance: "owned",
      });
      db.prepare(
        `INSERT INTO item_observations (id, owner_id, item_id, source_system, ingestion_channel, source_role, external_id)
         VALUES ('obs-prod-wine', ?, ?, 'purchase_hub', 'sync', 'authoritative_ownership', 'prd_wine_promo')`
      ).run(userId, prod.item.id);

      const promoRes = runV2SyncBatch(db, userId, {
        sourceSystem: "purchase_hub",
        supportsFullSnapshotPrune: false,
        records: [
          {
            sourceSystem: "purchase_hub",
            externalId: "prd_wine_promo",
            sourceRole: "authoritative_ownership",
            kind: "wine",
            subtype: "wine",
            silhouette: "tall_portrait",
            primaryDomain: "cooking",
            title: "Viña Tondonia Reserva",
            stance: "owned",
            facets: { winery: "R. López de Heredia", country: "Spain", region: "Rioja" },
            privateState: { purchaseHubSyncedQty: 2 },
          },
        ],
      });
      expect(promoRes.updated).toBe(1);
      const promoted = db
        .prepare(`SELECT kind, subtype, silhouette, primary_domain, facets_json, private_state_json FROM items WHERE id = ?`)
        .get(prod.item.id) as {
          kind: string;
          subtype: string;
          silhouette: string;
          primary_domain: string;
          facets_json: string;
          private_state_json: string;
        };
      expect(promoted.kind).toBe("wine");
      expect(promoted.subtype).toBe("wine");
      expect(promoted.silhouette).toBe("tall_portrait");
      expect(promoted.primary_domain).toBe("cooking");
      expect(JSON.parse(promoted.facets_json)).toEqual({
        winery: "R. López de Heredia",
        country: "Spain",
        region: "Rioja",
      });
      expect(JSON.parse(promoted.private_state_json).bottleQty).toBe(2);

      const bookItem = createItem(db, {
        ownerId: userId,
        kind: "book",
        title: "Engiadina",
        stance: "owned",
        facets: { pageCount: 240 },
      });
      db.prepare(
        `INSERT INTO item_observations (id, owner_id, item_id, source_system, ingestion_channel, source_role, external_id)
         VALUES ('obs-book-mismatch', ?, ?, 'purchase_hub', 'sync', 'authoritative_ownership', 'prd_book_mismatch')`
      ).run(userId, bookItem.item.id);

      const mismatchRes = runV2SyncBatch(db, userId, {
        sourceSystem: "purchase_hub",
        supportsFullSnapshotPrune: false,
        records: [
          {
            sourceSystem: "purchase_hub",
            externalId: "prd_book_mismatch",
            sourceRole: "authoritative_ownership",
            kind: "wine",
            title: "Engiadina",
            stance: "owned",
            facets: { winery: "Provini", country: "Switzerland", region: "Graubünden" },
          },
        ],
      });
      expect(mismatchRes.updated).toBe(1);
      const bookAfter = db
        .prepare(`SELECT kind, facets_json FROM items WHERE id = ?`)
        .get(bookItem.item.id) as { kind: string; facets_json: string };
      expect(bookAfter.kind).toBe("book");
      expect(JSON.parse(bookAfter.facets_json)).toEqual({ pageCount: 240 });
    } finally {
      db.close();
    }
  });
});
