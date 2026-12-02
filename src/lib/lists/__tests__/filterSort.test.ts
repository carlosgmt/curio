import { describe, expect, it } from "bun:test";
import {
  countActiveFilters,
  countMissingImages,
  extractFilterFacets,
  filterAndSortBoardItems,
} from "@/lib/lists/filterSort";

const sampleItems = [
  {
    save: {
      id: "s1",
      privateTitle: null,
      wishlist: false,
      personalNotes: "Best tapas in Centro",
      autoTags: ["granada", "tapas"],
      userCustomValues: { rating: 4.5 },
      typePath: "/place",
      createdAt: "2026-01-01T10:00:00Z",
    },
    entity: {
      title: "Bar Los Diamantes",
      brandOrCreator: "Centro",
      summary: "Fried fish",
      heroImageUrl: "/a.jpg",
      coreType: "PLACE",
      typePath: "/place",
      priceCents: 2200,
      coreStructuredData: { city: "Granada" },
      extendedAttributes: { stance: "saved_ref", source: "instagram" },
    },
  },
  {
    save: {
      id: "s2",
      privateTitle: "Morning Espresso",
      wishlist: true,
      personalNotes: null,
      autoTags: ["coffee"],
      userCustomValues: { rating: 5 },
      typePath: "/product",
      createdAt: "2026-02-15T10:00:00Z",
    },
    entity: {
      title: "Hola Coffee",
      brandOrCreator: "Lavapiés",
      summary: "Specialty beans",
      heroImageUrl: null,
      coreType: "PRODUCT",
      typePath: "/product",
      priceCents: 1500,
      coreStructuredData: { city: "Madrid" },
      extendedAttributes: { stance: "wishlist", source: "manual" },
    },
  },
  {
    save: {
      id: "s3",
      privateTitle: null,
      wishlist: false,
      personalNotes: "Sunday walk",
      autoTags: ["park", "granada"],
      userCustomValues: { owned: true },
      typePath: "/product/garment",
      createdAt: "2026-01-20T10:00:00Z",
    },
    entity: {
      title: "Merino Overshirt",
      brandOrCreator: "Norse",
      summary: "Overshirt",
      heroImageUrl: "",
      coreType: "GARMENT",
      typePath: "/product/garment",
      priceCents: null,
      coreStructuredData: { city: "Granada" },
      extendedAttributes: {
        stance: "owned",
        observations: [{ sourceSystem: "closet", sourceRole: "authoritative_wardrobe" }],
      },
    },
  },
];

describe("filterAndSortBoardItems", () => {
  it("counts and filters items missing hero images", () => {
    expect(countMissingImages(sampleItems)).toBe(2);
    const missing = filterAndSortBoardItems(sampleItems, { missingImageOnly: true });
    expect(missing.map((m) => m.save.id)).toEqual(["s2", "s3"]);
  });

  it("filters by query across title, city, creator, tags, and notes", () => {
    expect(
      filterAndSortBoardItems(sampleItems, { query: "granada" }).map((m) => m.save.id)
    ).toEqual(["s1", "s3"]);
    expect(
      filterAndSortBoardItems(sampleItems, { query: "espresso" }).map((m) => m.save.id)
    ).toEqual(["s2"]);
  });

  it("extracts facet buckets and filters by stance, kind, source, and tag", () => {
    const facets = extractFilterFacets(sampleItems);
    expect(facets.stanceCounts).toEqual({ owned: 1, wishlist: 1, saved: 1 });
    expect(facets.kinds.map((k) => k.id)).toContain("place");
    expect(facets.sources.map((s) => s.id)).toContain("closet");
    expect(facets.tags[0]).toEqual({ tag: "granada", count: 2 });

    expect(
      filterAndSortBoardItems(sampleItems, { stance: "owned" }).map((m) => m.save.id)
    ).toEqual(["s3"]);
    expect(
      filterAndSortBoardItems(sampleItems, { kind: "place" }).map((m) => m.save.id)
    ).toEqual(["s1"]);
    expect(
      filterAndSortBoardItems(sampleItems, { source: "instagram" }).map((m) => m.save.id)
    ).toEqual(["s1"]);
    expect(
      filterAndSortBoardItems(sampleItems, { tag: "granada" }).map((m) => m.save.id)
    ).toEqual(["s1", "s3"]);
    expect(
      countActiveFilters({
        query: "a",
        sortBy: "rating_desc",
        missingImageOnly: true,
        stance: "owned",
        kind: "garment",
        tag: "granada",
        source: "closet",
      })
    ).toBe(7);
  });

  it("sorts cleanly by newest, oldest, title, price, and rating", () => {
    expect(
      filterAndSortBoardItems(sampleItems, { sortBy: "newest" }).map((m) => m.save.id)
    ).toEqual(["s2", "s3", "s1"]);

    expect(
      filterAndSortBoardItems(sampleItems, { sortBy: "oldest" }).map((m) => m.save.id)
    ).toEqual(["s1", "s3", "s2"]);

    expect(
      filterAndSortBoardItems(sampleItems, { sortBy: "title" }).map((m) => m.save.id)
    ).toEqual(["s1", "s3", "s2"]);

    expect(
      filterAndSortBoardItems(sampleItems, { sortBy: "price_asc" }).map((m) => m.save.id)
    ).toEqual(["s2", "s1", "s3"]);

    expect(
      filterAndSortBoardItems(sampleItems, { sortBy: "price_desc" }).map((m) => m.save.id)
    ).toEqual(["s1", "s2", "s3"]);

    expect(
      filterAndSortBoardItems(sampleItems, { sortBy: "rating_desc" }).map((m) => m.save.id)
    ).toEqual(["s2", "s1", "s3"]);
  });
});
