import type Database from "better-sqlite3";
import { resolveMusicBrainz } from "@/lib/enrichment/providers/music";
import { updateItem } from "@/lib/v2/items/service";

interface MusicDbRow {
  id: string;
  title: string;
  subtype: string | null;
  brand_or_creator: string | null;
  year: number | null;
  hero_image_url: string | null;
  canonical_url: string | null;
  summary: string | null;
  facets_json: string | null;
}

function safeParseJson(raw: string | null | undefined): Record<string, unknown> {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

function parseDurationSec(raw: unknown): number | undefined {
  if (typeof raw === "number" && Number.isFinite(raw) && raw > 0) {
    return Math.round(raw);
  }
  if (typeof raw !== "string") return undefined;
  const parts = raw.trim().split(":").map((p) => Number(p));
  if (parts.some((n) => !Number.isFinite(n) || n < 0)) return undefined;
  if (parts.length === 2) {
    const total = Math.round(parts[0] * 60 + parts[1]);
    return total > 0 ? total : undefined;
  }
  if (parts.length === 3) {
    const total = Math.round(parts[0] * 3600 + parts[1] * 60 + parts[2]);
    return total > 0 ? total : undefined;
  }
  return undefined;
}

function sanitizeStrictTracklist(
  rawList: unknown
): Array<{ title: string; durationSec?: number; position?: number }> {
  if (!Array.isArray(rawList)) return [];
  const out: Array<{ title: string; durationSec?: number; position?: number }> = [];
  for (let i = 0; i < rawList.length; i++) {
    const entry = rawList[i] as Record<string, unknown> | string | null;
    if (typeof entry === "string") {
      const t = entry.trim();
      if (t) out.push({ title: t, position: i + 1 });
      continue;
    }
    if (!entry || typeof entry !== "object") continue;
    const title = typeof entry.title === "string" ? entry.title.trim() : "";
    if (!title) continue;
    const rawPos = entry.number ?? entry.position;
    const posNum = typeof rawPos === "number" ? rawPos : Number(String(rawPos || ""));
    const durationSec = parseDurationSec(entry.durationSec ?? entry.duration);
    out.push({
      title,
      ...(Number.isFinite(posNum) && posNum > 0 ? { position: Math.round(posNum) } : {}),
      ...(durationSec ? { durationSec } : {}),
    });
  }
  return out;
}

function isMissingFacetArray(val: unknown): boolean {
  return !Array.isArray(val) || val.length === 0;
}

export async function handleV2EnrichMusicPost(
  db: Database.Database,
  ownerId: string,
  opts?: { limit?: number; fetchFn?: typeof fetch; delayMs?: number }
): Promise<{
  success: boolean;
  totalChecked: number;
  enrichedCount: number;
  remaining: number;
  updatedIds: string[];
}> {
  const limit = Math.max(1, Math.min(40, opts?.limit ?? 25));
  const delayMs = opts?.delayMs ?? 200;

  const rows = db
    .prepare(
      `SELECT id, title, subtype, brand_or_creator, year, hero_image_url, canonical_url, summary, facets_json
       FROM items
       WHERE owner_id = ? AND kind = 'music' AND archived_at IS NULL AND is_encrypted = 0
       ORDER BY created_at DESC`
    )
    .all(ownerId) as MusicDbRow[];

  const candidates = rows.filter((row) => {
    const facets = safeParseJson(row.facets_json);
    const missingCover = typeof row.hero_image_url !== "string" || row.hero_image_url.trim() === "";
    const isTrack = row.subtype === "track" || facets.musicType === "track";
    const missingAlbumDetails =
      !isTrack &&
      isMissingFacetArray(facets.genres) &&
      isMissingFacetArray(facets.tracklist) &&
      !facets.label;
    return missingCover || missingAlbumDetails;
  });

  const batch = candidates.slice(0, limit);
  const updatedIds: string[] = [];

  for (let i = 0; i < batch.length; i++) {
    const row = batch[i];
    const facets = safeParseJson(row.facets_json);
    const isPlaylist = row.subtype === "playlist" || facets.musicType === "playlist";
    if (isPlaylist) continue;
    const isTrack = row.subtype === "track" || facets.musicType === "track";

    const resolved = await resolveMusicBrainz(row.title, {
      subType: isTrack ? "song" : "album",
      creatorHint: row.brand_or_creator || undefined,
      fetchFn: opts?.fetchFn,
      timeoutMs: 5000,
    }).catch(() => null);

    if (!resolved) continue;

    const csd = resolved.coreStructuredData;
    const resolvedGenres = Array.isArray(csd.genres)
      ? csd.genres.map((g) => String(g || "").trim()).filter(Boolean)
      : [];
    const resolvedTracks = sanitizeStrictTracklist(csd.tracklist);
    const resolvedLabel =
      typeof (resolved.recordLabel || csd.recordLabel) === "string"
        ? String(resolved.recordLabel || csd.recordLabel).trim()
        : "";
    const resolvedDurationSec =
      typeof csd.durationSec === "number" && Number.isFinite(csd.durationSec) && csd.durationSec > 0
        ? Math.round(csd.durationSec)
        : undefined;
    const resolvedTrackCount =
      typeof csd.trackCount === "number" && Number.isFinite(csd.trackCount) && csd.trackCount > 0
        ? Math.round(csd.trackCount)
        : resolvedTracks.length > 0
          ? resolvedTracks.length
          : undefined;
    const resolvedIsrc =
      typeof csd.isrc === "string" && csd.isrc.trim() ? csd.isrc.trim() : undefined;

    const facetsPatch: Record<string, unknown> = {};
    if (!facets.musicType) {
      facetsPatch.musicType = isTrack ? "track" : "album";
    }
    if (isMissingFacetArray(facets.genres) && resolvedGenres.length > 0) {
      facetsPatch.genres = resolvedGenres;
    }
    if (!facets.label && resolvedLabel) {
      facetsPatch.label = resolvedLabel;
    }
    if (!facets.format && typeof csd.format === "string" && csd.format.trim()) {
      facetsPatch.format = csd.format.trim();
    }
    if (!facets.durationSec && resolvedDurationSec) {
      facetsPatch.durationSec = resolvedDurationSec;
    }
    if (!facets.trackCount && resolvedTrackCount) {
      facetsPatch.trackCount = resolvedTrackCount;
    }
    if (!facets.isrc && resolvedIsrc) {
      facetsPatch.isrc = resolvedIsrc;
    }
    if (!isTrack && isMissingFacetArray(facets.tracklist) && resolvedTracks.length > 0) {
      facetsPatch.tracklist = resolvedTracks;
    }

    const nextHero =
      (!row.hero_image_url || !row.hero_image_url.trim()) && resolved.coverUrl
        ? resolved.coverUrl
        : undefined;
    const nextYear =
      !row.year && typeof resolved.releaseYear === "number" && Number.isFinite(resolved.releaseYear)
        ? Math.round(resolved.releaseYear)
        : undefined;
    const nextCanonical =
      (!row.canonical_url || !row.canonical_url.trim()) && resolved.canonicalUrl
        ? resolved.canonicalUrl
        : undefined;

    const hasMeaningfulFacetUpdate =
      Boolean(facetsPatch.genres) ||
      Boolean(facetsPatch.label) ||
      Boolean(facetsPatch.tracklist) ||
      Boolean(facetsPatch.durationSec) ||
      Boolean(facetsPatch.isrc);

    if (!nextHero && !nextYear && !nextCanonical && !hasMeaningfulFacetUpdate) {
      continue;
    }

    updateItem(
      db,
      row.id,
      ownerId,
      {
        ...(nextHero ? { heroImageUrl: nextHero } : {}),
        ...(nextYear ? { year: nextYear } : {}),
        ...(nextCanonical ? { canonicalUrl: nextCanonical } : {}),
        ...(Object.keys(facetsPatch).length > 0 ? { facetsPatch } : {}),
      },
      { source: "sync", sourceSystem: "musicbrainz" }
    );
    updatedIds.push(row.id);

    if (delayMs > 0 && i < batch.length - 1) {
      await new Promise((r) => setTimeout(r, delayMs));
    }
  }

  if (updatedIds.length > 0) {
    try {
      db.pragma("wal_checkpoint(TRUNCATE)");
    } catch {
      // ignore on in-memory DBs
    }
  }

  return {
    success: true,
    totalChecked: batch.length,
    enrichedCount: updatedIds.length,
    remaining: Math.max(0, candidates.length - updatedIds.length),
    updatedIds,
  };
}
