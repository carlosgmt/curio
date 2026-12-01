import { describe, expect, it } from "bun:test";
import {
  clusterProjectedMarkers,
  computeCityBuckets,
  extractPlaceCity,
} from "@/lib/geo/mapClusters";
import type { CardData } from "@/components/cards/PolymorphicCard";

function makePlace(id: string, city: string | null, lat: number, lng: number, dx: number, dy: number) {
  const card: CardData = {
    save: {
      id,
      isPrivateMemo: false,
      wishlist: false,
      privateTitle: null,
      personalNotes: null,
      userCustomValues: {},
      typePath: "/place",
      autoTags: [],
      createdAt: "2026-12-01T00:00:00Z",
    },
    entity: {
      id: `ent-${id}`,
      title: `Place ${id}`,
      coreType: "PLACE",
      typePath: "/place",
      canonicalUrl: "https://example.com",
      coreStructuredData: city ? { city, lat, lng } : { lat, lng },
      extendedAttributes: {},
    },
  };
  return { card, coords: { lat, lng }, dx, dy };
}

describe("mapClusters", () => {
  it("extracts cities case-insensitively and computes top sorted buckets", () => {
    const items = [
      makePlace("1", "Granada", 37.17, -3.59, 0, 0),
      makePlace("2", "granada", 37.18, -3.6, 5, 5),
      makePlace("3", "Madrid", 40.41, -3.7, 100, -100),
      makePlace("4", null, 41.38, 2.17, 200, 0),
    ];

    expect(extractPlaceCity(items[0].card)).toBe("Granada");
    expect(extractPlaceCity(items[3].card)).toBeNull();

    const buckets = computeCityBuckets(items);
    expect(buckets.map((b) => [b.city, b.count])).toEqual([
      ["Granada", 2],
      ["Madrid", 1],
    ]);
  });

  it("clusters nearby pins below zoom 15 and unclusters high zoom", () => {
    const items = [
      makePlace("1", "Granada", 37.17, -3.59, 10, 10),
      makePlace("2", "Granada", 37.175, -3.595, 22, 18),
      makePlace("3", "Madrid", 40.41, -3.7, 160, -140),
    ];

    const lowZoom = clusterProjectedMarkers(items, 8);
    expect(lowZoom.length).toBe(2);
    expect(lowZoom[0].kind).toBe("cluster");
    if (lowZoom[0].kind === "cluster") {
      expect(lowZoom[0].count).toBe(2);
    }
    expect(lowZoom[1].kind).toBe("single");

    const highZoom = clusterProjectedMarkers(items, 15);
    expect(highZoom.length).toBe(3);
    expect(highZoom.every((n) => n.kind === "single")).toBe(true);
  });
});
