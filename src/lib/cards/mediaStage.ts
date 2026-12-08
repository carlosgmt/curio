const transparencyCache = new Map<string, boolean>();

/**
 * Returns true when URL/metadata strongly indicate an isolated cutout or transparent asset.
 */
export function isLikelyCutoutMedia(
  url?: string | null,
  structured?: Record<string, unknown> | null
): boolean {
  if (structured) {
    if (Boolean(structured.hasCutout) || Boolean(structured.cutoutUrl)) {
      return true;
    }
  }
  if (!url || typeof url !== "string") return false;
  const lower = url.trim().toLowerCase();
  if (!lower) return false;
  if (
    /\/cutouts\//i.test(lower) ||
    /\/covers\//i.test(lower) ||
    /\/media\/wines\//i.test(lower) ||
    /\.png(\?|#|$)/i.test(lower) ||
    /(nobg|transparent|cutout)/i.test(lower)
  ) {
    return true;
  }
  return false;
}

/**
 * Returns true when an image URL should be perimeter-probed for alpha transparency on load.
 */
export function shouldProbeImageTransparency(url?: string | null): boolean {
  if (!url || typeof url !== "string") return false;
  const trimmed = url.trim();
  if (!trimmed) return false;
  return !/\.(jpe?g)(\?|#|$)/i.test(trimmed);
}

const PERIMETER_POINTS: ReadonlyArray<readonly [number, number]> = [
  [0, 0],
  [15, 0],
  [0, 15],
  [15, 15],
  [8, 0],
  [8, 15],
  [0, 8],
  [15, 8],
];

/**
 * Samples a 16x16 offscreen canvas along perimeter points to detect transparent-background images.
 */
export function probeImageTransparency(img: HTMLImageElement): boolean {
  const cacheKey = img.currentSrc || img.src;
  if (!cacheKey) return false;
  if (transparencyCache.has(cacheKey)) {
    return transparencyCache.get(cacheKey)!;
  }
  if (typeof document === "undefined") return false;
  if (!img.complete || img.naturalWidth <= 0 || img.naturalHeight <= 0) {
    return false;
  }

  try {
    const canvas = document.createElement("canvas");
    canvas.width = 16;
    canvas.height = 16;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) return false;
    ctx.drawImage(img, 0, 0, 16, 16);
    const data = ctx.getImageData(0, 0, 16, 16).data;
    let transparentCount = 0;
    for (const [x, y] of PERIMETER_POINTS) {
      const alpha = data[(y * 16 + x) * 4 + 3];
      if (alpha < 245) {
        transparentCount++;
      }
    }
    const result = transparentCount >= 2;
    transparencyCache.set(cacheKey, result);
    return result;
  } catch {
    // Tainted cross-origin canvas or unsupported environment
    return false;
  }
}
