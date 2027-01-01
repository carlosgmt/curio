import type Database from "better-sqlite3";
import { canViewPublicly, type V2ItemRow } from "@/db/v2/visibility";

function normalizeCandidatePath(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (/^https?:\/\//i.test(trimmed)) {
    try {
      return new URL(trimmed).pathname;
    } catch {
      return null;
    }
  }
  const noHash = trimmed.split("#")[0] || "";
  const noQuery = noHash.split("?")[0] || "";
  return noQuery || null;
}

function valueContainsMediaUrl(
  val: unknown,
  candidatePaths: Set<string>,
  depth = 0
): boolean {
  if (depth > 6 || val === null || val === undefined) return false;
  if (typeof val === "string") {
    const norm = normalizeCandidatePath(val);
    if (!norm) return false;
    if (candidatePaths.has(norm)) return true;
    try {
      if (candidatePaths.has(decodeURIComponent(norm))) return true;
    } catch {
      // Ignore malformed URI sequences
    }
    return false;
  }
  if (Array.isArray(val)) {
    return val.some((entry) => valueContainsMediaUrl(entry, candidatePaths, depth + 1));
  }
  if (typeof val === "object") {
    return Object.values(val as Record<string, unknown>).some((v) =>
      valueContainsMediaUrl(v, candidatePaths, depth + 1)
    );
  }
  return false;
}

export function isV2PublicBoardMediaAllowed(
  db: Database.Database,
  sanitizedSlug: string[]
): boolean {
  if (sanitizedSlug.length === 0) return false;

  const rawRel = sanitizedSlug.join("/");
  const encodedRel = sanitizedSlug.map((s) => encodeURIComponent(s)).join("/");
  const candidatePaths = new Set<string>([
    `/curio/api/v1/media/${rawRel}`,
    `/api/v1/media/${rawRel}`,
    `/curio/api/v1/media/${encodedRel}`,
    `/api/v1/media/${encodedRel}`,
    ...(sanitizedSlug.length === 1
      ? [
          `/uploads/${rawRel}`,
          `/curio/uploads/${rawRel}`,
          `/uploads/${encodedRel}`,
          `/curio/uploads/${encodedRel}`,
        ]
      : []),
  ]);

  const leafName = sanitizedSlug[sanitizedSlug.length - 1];
  const encodedLeaf = encodeURIComponent(leafName);
  const rawPattern = `%${leafName}%`;
  const encodedPattern = `%${encodedLeaf}%`;

  // 0. Public curator avatar on a non-paywalled PUBLIC/UNLISTED collection or item
  const candidateUsers = db
    .prepare(
      `SELECT id, avatar_url FROM users
       WHERE coalesce(avatar_url, '') LIKE ? OR coalesce(avatar_url, '') LIKE ?`
    )
    .all(rawPattern, encodedPattern) as Array<{ id: string; avatar_url: string | null }>;

  const matchedUserIds = candidateUsers
    .filter((u) => u.avatar_url && valueContainsMediaUrl(u.avatar_url, candidatePaths))
    .map((u) => u.id);

  if (matchedUserIds.length > 0) {
    const placeholders = matchedUserIds.map(() => "?").join(",");
    const publicCol = db
      .prepare(
        `SELECT id FROM collections
         WHERE owner_id IN (${placeholders})
           AND visibility IN ('PUBLIC','UNLISTED')
           AND is_paywalled = 0
         LIMIT 1`
      )
      .get(...matchedUserIds);
    if (publicCol) return true;

    const publicItem = db
      .prepare(
        `SELECT id FROM items
         WHERE owner_id IN (${placeholders})
           AND archived_at IS NULL
           AND is_encrypted = 0
           AND visibility IN ('PUBLIC','UNLISTED')
         LIMIT 1`
      )
      .get(...matchedUserIds);
    if (publicItem) return true;
  }

  // 1. Item heroImageUrl or facets_json referencing this media path
  const candidateItems = db
    .prepare(
      `SELECT * FROM items
       WHERE archived_at IS NULL
         AND is_encrypted = 0
         AND NOT (kind = 'note' AND subtype IN ('memo', 'child_quote'))
         AND (
           coalesce(hero_image_url, '') LIKE ?
           OR coalesce(hero_image_url, '') LIKE ?
           OR coalesce(facets_json, '') LIKE ?
           OR coalesce(facets_json, '') LIKE ?
         )`
    )
    .all(rawPattern, encodedPattern, rawPattern, encodedPattern) as V2ItemRow[];

  for (const item of candidateItems) {
    let parsedFacets: unknown = null;
    try {
      parsedFacets = JSON.parse(item.facets_json || "{}");
    } catch {
      parsedFacets = null;
    }
    const matches =
      (item.hero_image_url && valueContainsMediaUrl(item.hero_image_url, candidatePaths)) ||
      (parsedFacets && valueContainsMediaUrl(parsedFacets, candidatePaths));
    if (!matches) continue;

    if (canViewPublicly(db, item, null)) {
      return true;
    }
  }

  return false;
}

export function isV2PublicEntityImageUrl(
  db: Database.Database,
  targetUrl: string
): boolean {
  const rows = db
    .prepare(
      `SELECT * FROM items
       WHERE hero_image_url = ?
         AND archived_at IS NULL
         AND is_encrypted = 0`
    )
    .all(targetUrl) as V2ItemRow[];

  return rows.some((row) => canViewPublicly(db, row, null));
}
