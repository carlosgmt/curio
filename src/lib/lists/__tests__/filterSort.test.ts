import { describe, expect, it } from "bun:test";
import { countMissingImages, filterAndSortBoardItems } from "@/lib/lists/filterSort";

const sampleItems = [
  {
    save: { id: "s1", privateTitle: null, personalNotes: "Best tapas in Centro", autoTags: ["granada"], createdAt: "2026-01-01T10:00:00Z" },
    entity: { title: "Bar Los Diamantes", brandOrCreator: "Centro", summary: "Fried fish", heroImageUrl: "/a.jpg", priceCents: 2200, coreStructuredData: { city: "Granada" } },
  },
  {
    save: { id: "s2", privateTitle: "Morning Espresso", personalNotes: null, autoTags: ["coffee"], createdAt: "2026-02-15T10:00:00Z" },
    entity: { title: "Hola Coffee", brandOrCreator: "Lavapiés", summary: "Specialty beans", heroImageUrl: null, priceCents: 1500, coreStructuredData: { city: "Madrid" } },
  },
  {
    save: { id: "s3", privateTitle: null, personalNotes: "Sunday walk", autoTags: ["park"], createdAt: "2026-01-20T10:00:00Z" },
    entity: { title: "Alhambra Mirador", brandOrCreator: null, summary: "Sunset spot", heroImageUrl: "", priceCents: null, coreStructuredData: { city: "Granada" } },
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

  it("sorts cleanly by newest, title, and price ascending/descending", () => {
    expect(
      filterAndSortBoardItems(sampleItems, { sortBy: "newest" }).map((m) => m.save.id)
    ).toEqual(["s2", "s3", "s1"]);

    expect(
      filterAndSortBoardItems(sampleItems, { sortBy: "title" }).map((m) => m.save.id)
    ).toEqual(["s3", "s1", "s2"]);

    expect(
      filterAndSortBoardItems(sampleItems, { sortBy: "price_asc" }).map((m) => m.save.id)
    ).toEqual(["s2", "s1", "s3"]);

    expect(
      filterAndSortBoardItems(sampleItems, { sortBy: "price_desc" }).map((m) => m.save.id)
    ).toEqual(["s1", "s2", "s3"]);
  });
});
