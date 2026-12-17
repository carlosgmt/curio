import path from "path";

export type ClosetMediaBucket = "garments" | "cutouts" | "outfits" | "covers";

/**
 * Normalizes a Closet Manager media filename, path, or upstream URL into Curio's
 * read-through proxy URL (`/curio/api/v1/media/closet/<bucket>/<file>`).
 * Returns null for empty inputs and preserves already-rooted media or external URLs.
 */
export function toCurioClosetMediaUrl(
  bucket: ClosetMediaBucket,
  rawFile: unknown
): string | null {
  if (typeof rawFile !== "string") return null;
  const trimmed = rawFile.trim();
  if (!trimmed) return null;

  if (/^\/(?:curio\/)?api\/v1\/media\//i.test(trimmed)) {
    return trimmed;
  }

  if (/^https?:\/\//i.test(trimmed)) {
    try {
      const parsed = new URL(trimmed);
      const closetMatch = parsed.pathname.match(
        /\/(?:api\/)?media\/(garments|cutouts|outfits|covers)\/([^/?#]+)$/i
      );
      if (closetMatch) {
        const matchedBucket = closetMatch[1].toLowerCase() as ClosetMediaBucket;
        const cleanFile = path.basename(decodeURIComponent(closetMatch[2]));
        if (!cleanFile || cleanFile === "." || cleanFile === "..") return null;
        return `/curio/api/v1/media/closet/${matchedBucket}/${encodeURIComponent(cleanFile)}`;
      }
    } catch {
      return trimmed;
    }
    return trimmed;
  }

  const relClosetMatch = trimmed.match(
    /^\/?(?:api\/)?media\/(garments|cutouts|outfits|covers)\/([^/?#]+)/i
  );
  if (relClosetMatch) {
    const matchedBucket = relClosetMatch[1].toLowerCase() as ClosetMediaBucket;
    const cleanFile = path.basename(decodeURIComponent(relClosetMatch[2]));
    if (!cleanFile || cleanFile === "." || cleanFile === "..") return null;
    return `/curio/api/v1/media/closet/${matchedBucket}/${encodeURIComponent(cleanFile)}`;
  }

  const bucketSubMatch = trimmed.match(
    /^(garments|cutouts|outfits|covers)\/([^/?#]+)$/i
  );
  if (bucketSubMatch) {
    const matchedBucket = bucketSubMatch[1].toLowerCase() as ClosetMediaBucket;
    let decoded = bucketSubMatch[2];
    try {
      decoded = decodeURIComponent(decoded);
    } catch {
      // keep raw
    }
    const cleanFile = path.basename(decoded);
    if (!cleanFile || cleanFile === "." || cleanFile === "..") return null;
    return `/curio/api/v1/media/closet/${matchedBucket}/${encodeURIComponent(cleanFile)}`;
  }

  if (trimmed.startsWith("/")) {
    return trimmed;
  }

  let cleanRaw = trimmed.split(/[?#]/)[0] || "";
  try {
    cleanRaw = decodeURIComponent(cleanRaw);
  } catch {
    // keep raw
  }
  const clean = path.basename(cleanRaw);
  if (!clean || clean === "." || clean === "..") return null;
  return `/curio/api/v1/media/closet/${bucket}/${encodeURIComponent(clean)}`;
}

/**
 * Normalizes stored `hero_image_url` values at read/projection time so legacy rows
 * holding bare Closet filenames resolve cleanly on the main stream and detail cards.
 */
export function normalizeItemHeroImageUrl(
  kind: string | null | undefined,
  rawUrl: unknown
): string | null {
  if (typeof rawUrl !== "string") return null;
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;

  const lowerKind = (kind || "").trim().toLowerCase();
  if (lowerKind === "garment") {
    return toCurioClosetMediaUrl("cutouts", trimmed);
  }
  if (lowerKind === "outfit") {
    return toCurioClosetMediaUrl("covers", trimmed);
  }
  return trimmed;
}
