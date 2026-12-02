import { describe, expect, it } from "bun:test";
import {
  isLikelyCutoutMedia,
  shouldProbeImageTransparency,
} from "@/lib/cards/mediaStage";

describe("mediaStage helpers", () => {
  it("detects explicit cutout metadata and transparent path/extension patterns", () => {
    expect(isLikelyCutoutMedia("/api/v1/media/closet/cutouts/42.webp")).toBe(true);
    expect(isLikelyCutoutMedia("https://cdn.example.com/item.png?w=600")).toBe(true);
    expect(isLikelyCutoutMedia("https://cdn.example.com/product-nobg.webp")).toBe(true);
    expect(isLikelyCutoutMedia("https://cdn.example.com/shoe.jpg", { hasCutout: true })).toBe(
      true
    );
    expect(isLikelyCutoutMedia("https://cdn.example.com/shoe.jpg", { cutoutUrl: "/c.webp" })).toBe(
      true
    );
    expect(isLikelyCutoutMedia("https://cdn.example.com/photo.jpg")).toBe(false);
    expect(isLikelyCutoutMedia(null)).toBe(false);
  });

  it("gates canvas alpha probing only for non-JPEG images", () => {
    expect(shouldProbeImageTransparency("https://cdn.example.com/product.webp")).toBe(true);
    expect(shouldProbeImageTransparency("/api/v1/media/proxy?url=https://x.com/img")).toBe(
      true
    );
    expect(shouldProbeImageTransparency("https://cdn.example.com/photo.jpg")).toBe(false);
    expect(shouldProbeImageTransparency("https://cdn.example.com/photo.JPEG?v=1")).toBe(
      false
    );
    expect(shouldProbeImageTransparency("")).toBe(false);
  });
});
