import { describe, expect, it } from "bun:test";
import { resolveAutomaticBoardLayout, supportsMapToggle } from "@/lib/layout/boardViews";

describe("boardViews map support", () => {
  it("enables map toggle on places, granada, instagram-places, and places descendants", () => {
    expect(supportsMapToggle("places")).toBe(true);
    expect(supportsMapToggle("granada")).toBe(true);
    expect(supportsMapToggle("instagram-places")).toBe(true);
    expect(supportsMapToggle("places-tokyo")).toBe(true);
    expect(supportsMapToggle("custom-city", true)).toBe(true);
    expect(supportsMapToggle("books")).toBe(false);
    expect(supportsMapToggle(null)).toBe(false);
  });

  it("resolves map layout only when preferredMapView is map on supported boards", () => {
    expect(
      resolveAutomaticBoardLayout({
        slug: "places",
        preferredMapView: "map",
      })
    ).toBe("map");

    expect(
      resolveAutomaticBoardLayout({
        slug: "granada",
        isPlacesDescendant: true,
        preferredMapView: "map",
      })
    ).toBe("map");

    expect(
      resolveAutomaticBoardLayout({
        slug: "places",
        preferredMapView: "cards",
      })
    ).toBe("masonry");

    expect(
      resolveAutomaticBoardLayout({
        slug: "places",
      })
    ).toBe("masonry");
  });
});
