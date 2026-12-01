import { describe, expect, it } from "bun:test";
import { extractPlaceCoordinates } from "@/components/layout/PlacesMapLayout";
import type { CardData } from "@/components/cards/PolymorphicCard";

function makeCard(opts: {
  custom?: Record<string, unknown>;
  structured?: Record<string, unknown>;
  ext?: Record<string, unknown>;
}): CardData {
  return {
    save: {
      id: "s-1",
      isPrivateMemo: false,
      wishlist: false,
      privateTitle: null,
      personalNotes: null,
      userCustomValues: opts.custom ?? {},
      typePath: "/place",
      autoTags: [],
      createdAt: "2026-12-01T00:00:00Z",
    },
    entity: {
      id: "e-1",
      title: "Bar Los Diamantes",
      summary: null,
      heroImageUrl: null,
      coreType: "PLACE",
      typePath: "/place",
      brandOrCreator: null,
      canonicalUrl: "https://example.com",
      coreStructuredData: opts.structured ?? {},
      extendedAttributes: opts.ext ?? {},
    },
  };
}

describe("extractPlaceCoordinates", () => {
  it("extracts lat/lng from coreStructuredData and instagram location", () => {
    expect(
      extractPlaceCoordinates(makeCard({ structured: { lat: 37.175, lng: -3.597 } }))
    ).toEqual({ lat: 37.175, lng: -3.597 });

    expect(
      extractPlaceCoordinates(
        makeCard({ ext: { instagram: { location: { lat: 40.4168, lng: -3.7038 } } } })
      )
    ).toEqual({ lat: 40.4168, lng: -3.7038 });
  });

  it("rejects out-of-range or null-island coordinates", () => {
    expect(extractPlaceCoordinates(makeCard({ structured: { lat: 0, lng: 0 } }))).toBeNull();
    expect(extractPlaceCoordinates(makeCard({ structured: { lat: 95, lng: 10 } }))).toBeNull();
    expect(extractPlaceCoordinates(makeCard({}))).toBeNull();
  });
});
