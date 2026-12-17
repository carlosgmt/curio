import { describe, expect, it } from "bun:test";
import { normalizeItemHeroImageUrl, toCurioClosetMediaUrl } from "./mediaUrl";

describe("mediaUrl normalization", () => {
  it("normalizes bare Closet filenames to read-through proxy URLs", () => {
    expect(toCurioClosetMediaUrl("cutouts", "298-5634ebbf.png")).toBe(
      "/curio/api/v1/media/closet/cutouts/298-5634ebbf.png"
    );
    expect(toCurioClosetMediaUrl("covers", "816ca00e-2d70-4cb9-9a6c-5f40688837b5.png")).toBe(
      "/curio/api/v1/media/closet/covers/816ca00e-2d70-4cb9-9a6c-5f40688837b5.png"
    );
    expect(toCurioClosetMediaUrl("cutouts", "   ")).toBeNull();
    expect(toCurioClosetMediaUrl("garments", null)).toBeNull();
  });

  it("preserves already-normalized proxy URLs and rewrites upstream Closet URLs", () => {
    expect(
      toCurioClosetMediaUrl("cutouts", "/curio/api/v1/media/closet/cutouts/298.png")
    ).toBe("/curio/api/v1/media/closet/cutouts/298.png");
    expect(
      toCurioClosetMediaUrl("cutouts", "/api/v1/media/closet/cutouts/jacket.png")
    ).toBe("/api/v1/media/closet/cutouts/jacket.png");
    expect(
      toCurioClosetMediaUrl("cutouts", "http://127.0.0.1:8710/api/media/garments/shirt.jpg")
    ).toBe("/curio/api/v1/media/closet/garments/shirt.jpg");
    expect(
      toCurioClosetMediaUrl("covers", "outfits/look%201.png")
    ).toBe("/curio/api/v1/media/closet/outfits/look%201.png");
  });

  it("maps garment and outfit hero_image_url values on v2 projection read", () => {
    expect(normalizeItemHeroImageUrl("garment", "298-5634ebbf.png")).toBe(
      "/curio/api/v1/media/closet/cutouts/298-5634ebbf.png"
    );
    expect(normalizeItemHeroImageUrl("outfit", "816ca00e.png")).toBe(
      "/curio/api/v1/media/closet/covers/816ca00e.png"
    );
    expect(normalizeItemHeroImageUrl("book", "https://cdn.example.com/cover.jpg")).toBe(
      "https://cdn.example.com/cover.jpg"
    );
    expect(normalizeItemHeroImageUrl("wine", "/curio/api/v1/media/wines/barolo.webp")).toBe(
      "/curio/api/v1/media/wines/barolo.webp"
    );
  });
});
