import { describe, expect, it } from "bun:test";
import Database from "better-sqlite3";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { applyV2Schema } from "@/db/v2/ddl";
import { seedV2Defaults } from "@/db/v2/seeds";
import { createItem } from "@/lib/v2/items/service";
import { enrichImportedPlaces } from "@/lib/v2/ingest/placeEnrich";
import {
  handleAddKitMember,
  handleCreateV2Kit,
  handleListV2Kits,
  handleRemoveKitMember,
} from "@/lib/v2/api/kits";
import { inferEdgesForOwner } from "@/lib/v2/edges/infer";
import { mapLegacyTypePathToV2Kind, mapV2KindToLegacy } from "@/lib/v2/projection/archetypeMap";
import { ProductCard } from "@/components/cards/silhouettes/ProductCard";

const NOW = "2026-12-03T12:00:00.000Z";

function asFetch(fn: (input: RequestInfo | URL) => Promise<Response>): typeof fetch {
  return fn as unknown as typeof fetch;
}

function setupMemoryDb(): { db: Database.Database; userId: string } {
  const db = new Database(":memory:");
  applyV2Schema(db, { isMemory: true });
  seedV2Defaults(db);
  const userId = "u-phase9";
  db.prepare(`INSERT INTO users (id, email, username, display_name) VALUES (?, ?, ?, ?)`).run(
    userId,
    "p9@curio.local",
    "p9collector",
    "Phase 9 Collector"
  );
  return { db, userId };
}

describe("Phase 9: Place Geo-Enrichment, Anchorless Kits & Extended Edge Inference", () => {
  it("9A Place Geo-Enrichment: backfills coordinates, city, country, address, and osm_id on imported places missing lat/lng", async () => {
    const { db, userId } = setupMemoryDb();
    try {
      const p1 = createItem(db, {
        ownerId: userId,
        kind: "place",
        subtype: "place",
        silhouette: "map_pass",
        title: "Café Central Zürich",
        primaryDomain: "travel",
        facets: {},
      });
      createItem(db, {
        ownerId: userId,
        kind: "place",
        subtype: "place",
        silhouette: "map_pass",
        title: "Already Geo Place",
        primaryDomain: "travel",
        facets: { lat: 47.37, lng: 8.54 },
      });

      const nominatimFetch = asFetch(async (input) => {
        const url = String(input);
        if (url.includes("nominatim.openstreetmap.org")) {
          return new Response(
            JSON.stringify([
              {
                osm_type: "node",
                osm_id: 909012,
                name: "Café Central",
                display_name: "Café Central, Limmatquai 10, 8001 Zürich, Switzerland",
                lat: "47.3719",
                lon: "8.5441",
                type: "cafe",
                address: {
                  city: "Zürich",
                  country: "Switzerland",
                  road: "Limmatquai",
                  house_number: "10",
                },
              },
            ]),
            { status: 200 }
          );
        }
        return new Response("[]", { status: 200 });
      });

      const res = await enrichImportedPlaces(db, userId, {
        maxItems: 10,
        fetchFn: nominatimFetch,
      });
      expect(res.scannedCount).toBe(1);
      expect(res.enrichedCount).toBe(1);

      const updated = db
        .prepare(`SELECT facets_json, location_label FROM items WHERE id = ?`)
        .get(p1.item.id) as { facets_json: string; location_label: string | null };
      const f = JSON.parse(updated.facets_json);
      expect(f.lat).toBeCloseTo(47.3719, 3);
      expect(f.lng).toBeCloseTo(8.5441, 3);
      expect(f.city).toBe("Zürich");
      expect(f.country).toBe("Switzerland");
      expect(updated.location_label).toContain("Limmatquai");

      const idents = db
        .prepare(`SELECT namespace, value FROM item_identifiers WHERE item_id = ?`)
        .all(p1.item.id) as Array<{ namespace: string; value: string }>;
      expect(idents.some((i) => i.namespace === "osm_id" && i.value.includes("909012"))).toBe(true);
    } finally {
      db.close();
    }
  });

  it("9B Anchorless Kits: maps /product/kit, creates kits, manages PART_OF members, and renders kit summary on ProductCard", () => {
    expect(mapLegacyTypePathToV2Kind("/product/kit")).toEqual({ kind: "kit", subtype: "kit" });
    expect(mapV2KindToLegacy("kit")).toEqual({ coreType: "PRODUCT", typePath: "/product/kit" });

    const { db, userId } = setupMemoryDb();
    try {
      const camera = createItem(db, {
        ownerId: userId,
        kind: "product",
        subtype: "electronics",
        title: "Fujifilm X-T5",
        stance: "owned",
      });
      const lens = createItem(db, {
        ownerId: userId,
        kind: "product",
        subtype: "electronics",
        title: "XF 35mm f/1.4 Lens",
        stance: "owned",
      });

      const { kit } = handleCreateV2Kit(db, userId, {
        title: "Kyoto Travel Photography Kit",
        primaryDomain: "photography",
        memberItemIds: [camera.item.id],
      });
      expect(kit.memberCount).toBe(1);

      const afterAdd = handleAddKitMember(db, userId, kit.id, lens.item.id);
      expect(afterAdd.kit.memberCount).toBe(2);

      const listed = handleListV2Kits(db, userId);
      expect(listed.kits).toHaveLength(1);
      expect(listed.kits[0].members.map((m) => m.title)).toContain("XF 35mm f/1.4 Lens");

      const removed = handleRemoveKitMember(db, userId, kit.id, lens.item.id);
      expect(removed.removed).toBe(true);
      expect(handleListV2Kits(db, userId).kits[0].memberCount).toBe(1);
    } finally {
      db.close();
    }

    const kitHtml = renderToStaticMarkup(
      React.createElement(ProductCard, {
        save: { id: "kit-1", createdAt: NOW },
        entity: {
          id: "kit-1",
          title: "Kyoto Travel Photography Kit",
          coreType: "PRODUCT",
          typePath: "/product/kit",
          canonicalUrl: "",
          coreStructuredData: { memberCount: 3 },
          extendedAttributes: { v2Kind: "kit" },
        },
      })
    );
    expect(kitHtml).toContain('data-testid="product-kit-summary"');
    expect(kitHtml).toContain("Kit · 3 items");
  });

  it("9C Extended infer_edges: infers Photography, Coffee/Espresso, Home Office setups, and Creator<->Works links", () => {
    const { db, userId } = setupMemoryDb();
    try {
      // Photography setup
      createItem(db, { ownerId: userId, kind: "product", subtype: "electronics", title: "Sony A7 IV Camera", stance: "owned" });
      createItem(db, { ownerId: userId, kind: "product", subtype: "electronics", title: "Sony 35mm GM Lens", stance: "owned" });
      createItem(db, { ownerId: userId, kind: "product", subtype: "accessory", title: "Peak Design Leash Camera Strap", stance: "owned" });

      // Coffee setup
      createItem(db, { ownerId: userId, kind: "product", subtype: "appliance", title: "La Marzocco Linea Micra", stance: "owned" });
      createItem(db, { ownerId: userId, kind: "product", subtype: "appliance", title: "Niche Zero Coffee Grinder", stance: "owned" });
      createItem(db, { ownerId: userId, kind: "product", subtype: "tool", title: "58mm Calibrated Tamper", stance: "owned" });

      // Home Office setup
      createItem(db, { ownerId: userId, kind: "product", subtype: "electronics", title: "MacBook Pro 14", stance: "owned" });
      createItem(db, { ownerId: userId, kind: "product", subtype: "electronics", title: "Ergotron HX Monitor Arm", stance: "owned" });
      createItem(db, { ownerId: userId, kind: "product", subtype: "electronics", title: "CalDigit TS4 Thunderbolt Dock", stance: "owned" });

      // Creator <-> Works
      createItem(db, { ownerId: userId, kind: "creator", subtype: "designer", title: "Charles and Ray Eames", stance: "saved_ref" });
      createItem(db, {
        ownerId: userId,
        kind: "product",
        subtype: "furniture",
        title: "Eames Lounge Chair",
        brandOrCreator: "Vitra",
        facets: { design: { designer: "Charles and Ray Eames", designYear: 1956 } },
        stance: "wishlist",
      });
      createItem(db, { ownerId: userId, kind: "creator", subtype: "winery", title: "Ridge Vineyards", stance: "saved_ref" });
      createItem(db, {
        ownerId: userId,
        kind: "wine",
        subtype: "wine",
        title: "Ridge Monte Bello 2018",
        brandOrCreator: "Ridge Vineyards",
        facets: { winery: "Ridge Vineyards" },
        stance: "owned",
      });

      const res = inferEdgesForOwner(db, userId, { includeVectorPairing: false });
      expect(res.byRule.heroKit).toBeGreaterThanOrEqual(6);
      expect(res.byRule.creatorWork).toBe(2);

      const relRows = db
        .prepare(`SELECT relation_type FROM item_edges WHERE owner_id = ? AND origin = 'inferred'`)
        .all(userId) as Array<{ relation_type: string }>;
      const types = new Set(relRows.map((r) => r.relation_type));
      expect(types.has("MOUNTED_ON")).toBe(true);
      expect(types.has("ACCESSORY_FOR")).toBe(true);
      expect(types.has("USED_WITH")).toBe(true);
      expect(types.has("DESIGNED_BY")).toBe(true);
      expect(types.has("PRODUCED_BY")).toBe(true);
    } finally {
      db.close();
    }
  });
});
