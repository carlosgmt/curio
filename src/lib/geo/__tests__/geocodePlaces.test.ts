import { afterEach, describe, expect, it } from "bun:test";
import Database from "better-sqlite3";
import { applyV2Schema } from "@/db/v2/ddl";
import { seedV2Defaults } from "@/db/v2/seeds";
import { createItem, getItemDetails } from "@/lib/v2/items/service";
import {
  buildPlaceGeocodeQuery,
  geocodeMissingPlacesV2,
  getArchiveHygieneSummaryV2,
} from "@/lib/geo/geocodePlaces";

const openDbs: Database.Database[] = [];

afterEach(() => {
  while (openDbs.length > 0) {
    const db = openDbs.pop();
    try {
      db?.close();
    } catch {
      // ignore
    }
  }
});

describe("buildPlaceGeocodeQuery", () => {
  it("builds deduplicated location query from structured place fields", () => {
    const query = buildPlaceGeocodeQuery(
      { privateTitle: "Bar Los Diamantes" },
      {
        title: "Bar Los Diamantes",
        coreStructuredData: {
          address: "Calle Navas 28",
          city: "Granada",
          country: "Spain",
        },
      }
    );
    expect(query).toBe("Bar Los Diamantes, Calle Navas 28, Granada, Spain");
  });

  it("falls back to Instagram location metadata when structured fields are empty", () => {
    const query = buildPlaceGeocodeQuery(
      { privateTitle: null },
      {
        title: "Saved reel",
        extendedAttributes: {
          instagram: {
            location: {
              name: "Bodega Castañeda",
              city: "Granada",
            },
          },
        },
      }
    );
    expect(query).toBe("Bodega Castañeda, Granada");
  });

  it("returns null when no location metadata or title exists", () => {
    expect(buildPlaceGeocodeQuery({ privateTitle: null }, { title: "" })).toBeNull();
  });
});

describe("v2 place hygiene & geocoding", () => {
  it("summarizes missing images and geocodes missing place coordinates against :memory: v2.1 db", async () => {
    const db = new Database(":memory:");
    openDbs.push(db);
    applyV2Schema(db, { isMemory: true });
    seedV2Defaults(db);

    const ownerId = "owner-geo";
    db.prepare(`INSERT INTO users (id, email, username) VALUES (?, ?, ?)`).run(
      ownerId,
      "geo@test.local",
      "geouser"
    );

    const missingCoordPlace = createItem(db, {
      ownerId,
      kind: "place",
      title: "Mirador de San Nicolás",
      locationLabel: "Albaicín",
      facets: { address: "Plaza Mirador de San Nicolás" },
    });

    createItem(db, {
      ownerId,
      kind: "place",
      title: "Alhambra",
      heroImageUrl: "https://example.com/alhambra.jpg",
      facets: { lat: 37.176, lng: -3.5881, city: "Granada", country: "Spain" },
    });

    createItem(db, {
      ownerId,
      kind: "book",
      title: "Ficciones",
    });

    const summaryBefore = getArchiveHygieneSummaryV2(db, ownerId);
    expect(summaryBefore).toEqual({
      totalSaves: 3,
      missingImages: 2,
      placesTotal: 2,
      placesMissingCoords: 1,
    });

    let requestedUrl = "";
    const mockFetch = (async (input: string | URL | Request) => {
      requestedUrl = String(input);
      return new Response(
        JSON.stringify([
          {
            lat: "37.1773",
            lon: "-3.5986",
            address: { city: "Granada", country: "Spain" },
          },
        ]),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }) as typeof fetch;

    const geoRes = await geocodeMissingPlacesV2(db, ownerId, {
      limit: 15,
      fetchFn: mockFetch,
      delayMs: 0,
    });

    expect(requestedUrl).toContain("nominatim.openstreetmap.org/search");
    expect(geoRes).toEqual({
      checked: 1,
      geocoded: 1,
      remaining: 0,
      updatedIds: [missingCoordPlace.item.id],
    });

    const updated = getItemDetails(db, missingCoordPlace.item.id);
    const updatedFacets = JSON.parse(updated!.item.facets_json || "{}");
    expect(updatedFacets).toMatchObject({
      lat: 37.1773,
      lng: -3.5986,
      city: "Granada",
      country: "Spain",
    });

    const summaryAfter = getArchiveHygieneSummaryV2(db, ownerId);
    expect(summaryAfter.placesMissingCoords).toBe(0);
  });
});
