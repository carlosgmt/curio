import type Database from "better-sqlite3";
import { z } from "zod";
import { addItemToCollection, createCollection, type CollectionRow } from "@/lib/v2/collections/service";
import { createEdge } from "@/lib/v2/edges/service";
import { captureV2Item } from "@/lib/v2/ingest/capture";
import { scheduleDebouncedV2Drain } from "@/lib/v2/jobs/drainer";
import { getV2SyncConnectorStatus } from "@/lib/v2/sync/runners";
import { getV2ConnectorRow, upsertV2ConnectorState } from "@/lib/v2/api/verticals";

export const MUSIC_DIGEST_BOARD_SLUG = "music-digest";
export const MUSIC_DIGEST_SOURCE_SYSTEM = "music_digest";

const KIDS_HARD_REJECT_PATTERNS = [
  "cocomelon",
  "cantajuego",
  "luli pampin",
  "luli pampín",
  "super simple songs",
  "peppa pig",
  "pinkfong",
  "baby shark",
] as const;

export class MusicDigestValidationError extends Error {
  statusCode: number;
  constructor(message: string, statusCode = 400) {
    super(message);
    this.name = "MusicDigestValidationError";
    this.statusCode = statusCode;
  }
}

const artistEntrySchema = z
  .object({
    name: z.string().min(1).max(240),
    genres: z.array(z.string()).optional(),
    tier: z.string().optional(),
    sources: z.array(z.string()).optional(),
    weight: z.number().optional(),
    spotify_id: z.string().nullable().optional(),
    mbid: z.string().nullable().optional(),
    image_url: z.string().nullable().optional(),
    is_kids: z.boolean().optional(),
    isKids: z.boolean().optional(),
    manual_override: z.string().optional(),
  })
  .passthrough();

const albumEntrySchema = z
  .object({
    title: z.string().min(1).max(260),
    artist: z.string().min(1).max(240),
    year: z.number().int().nullable().optional(),
    genres: z.array(z.string()).optional(),
    weight: z.number().optional(),
    spotify_id: z.string().nullable().optional(),
    mbid: z.string().nullable().optional(),
    image_url: z.string().nullable().optional(),
    is_kids: z.boolean().optional(),
    isKids: z.boolean().optional(),
    manual_override: z.string().optional(),
  })
  .passthrough();

const trackEntrySchema = z
  .object({
    title: z.string().min(1).max(260),
    artist: z.string().min(1).max(240),
    album: z.string().nullable().optional(),
    year: z.number().int().nullable().optional(),
    genres: z.array(z.string()).optional(),
    weight: z.number().optional(),
    isrc: z.string().nullable().optional(),
    spotify_id: z.string().nullable().optional(),
    ytmusic_video_id: z.string().nullable().optional(),
    image_url: z.string().nullable().optional(),
    is_kids: z.boolean().optional(),
    isKids: z.boolean().optional(),
    manual_override: z.string().optional(),
  })
  .passthrough();

const playlistEntrySchema = z
  .object({
    name: z.string().min(1).max(260),
    platform: z.string().optional(),
    track_count: z.number().int().nonnegative().optional(),
    sample_artists: z.array(z.string()).optional(),
    is_kids: z.boolean().optional(),
    isKids: z.boolean().optional(),
    manual_override: z.string().optional(),
  })
  .passthrough();

const genreEntrySchema = z
  .object({
    genre: z.string().min(1),
    weight: z.number().nonnegative().default(0),
  })
  .passthrough();

const periodBucketSchema = z
  .object({
    top_genres: z.array(genreEntrySchema).optional().default([]),
    top_artists: z.array(artistEntrySchema).optional().default([]),
    top_albums: z.array(albumEntrySchema).optional().default([]),
    top_tracks: z.array(trackEntrySchema).optional().default([]),
    top_playlists: z.array(playlistEntrySchema).optional().default([]),
  })
  .passthrough();

const discoveryEntrySchema = z
  .object({
    id: z.string().optional(),
    kind: z.string().default("similar_artist"),
    artist_name: z.string().optional(),
    artist: z.string().optional(),
    title: z.string().min(1),
    release_date: z.string().nullable().optional(),
    genres: z.array(z.string()).optional().default([]),
    reason: z.string().optional().default(""),
    source: z.string().optional().default(""),
    url: z.string().nullable().optional(),
    external_url: z.string().nullable().optional(),
    status: z
      .enum(["new", "saved", "dismissed", "active"])
      .optional()
      .default("new")
      .transform((s) => (s === "active" ? "new" : s)),
    curioItemId: z.string().nullable().optional(),
    is_kids: z.boolean().optional(),
    isKids: z.boolean().optional(),
  })
  .passthrough();

const concertEntrySchema = z
  .object({
    id: z.string().optional(),
    artist_name: z.string().optional(),
    artist: z.string().optional(),
    title: z.string().optional(),
    event_name: z.string().optional(),
    venue: z.string().optional(),
    venue_name: z.string().nullable().optional(),
    city: z.string().nullable().optional(),
    country: z.string().optional().default("CH"),
    event_date: z.string().optional().default(""),
    url: z.string().nullable().optional(),
    ticket_url: z.string().nullable().optional(),
    source: z.string().optional().default(""),
    status: z
      .enum(["new", "interested", "going", "dismissed", "active"])
      .optional()
      .default("new")
      .transform((s) => (s === "active" ? "new" : s)),
  })
  .passthrough();

const musicDigestPostSchema = z
  .object({
    updated_at: z.string().optional(),
    periods: z.record(z.string(), periodBucketSchema).optional().default({}),
    top_artists: z.array(artistEntrySchema).optional().default([]),
    top_albums: z.array(albumEntrySchema).optional().default([]),
    top_tracks: z.array(trackEntrySchema).optional().default([]),
    discovery_picks: z.array(discoveryEntrySchema).optional().default([]),
    concerts: z.array(concertEntrySchema).optional().default([]),
    sources_status: z.record(z.string(), z.unknown()).optional().default({}),
  })
  .passthrough();

const musicDigestPatchSchema = z.discriminatedUnion("action", [
  z
    .object({
      action: z.literal("discovery_status"),
      id: z.string().min(1),
      status: z.enum(["new", "saved", "dismissed"]),
    })
    .strict(),
  z
    .object({
      action: z.literal("concert_status"),
      id: z.string().min(1),
      status: z.enum(["new", "interested", "going", "dismissed"]),
    })
    .strict(),
]);

export interface MusicDigestCursorState {
  updatedAt: string | null;
  periods: Record<string, z.infer<typeof periodBucketSchema>>;
  discoveryPicks: Array<z.infer<typeof discoveryEntrySchema> & { id: string; artist_name: string }>;
  concerts: Array<z.infer<typeof concertEntrySchema> & { id: string; artist_name: string }>;
  sourcesStatus: Record<string, unknown>;
  boardId: string | null;
  boardSlug: string;
}

function normKey(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, " ");
}

function hasKidsHardBlock(...fields: Array<string | null | undefined>): boolean {
  const joined = fields
    .filter((f): f is string => typeof f === "string" && f.length > 0)
    .join(" ")
    .toLowerCase();
  if (!joined) return false;
  return KIDS_HARD_REJECT_PATTERNS.some((pat) => joined.includes(pat));
}

function assertNoKidsEntries(payload: z.infer<typeof musicDigestPostSchema>): void {
  const checkEntry = (
    label: string,
    item: { is_kids?: boolean; isKids?: boolean; manual_override?: string },
    fields: Array<string | null | undefined>
  ) => {
    if (item.is_kids === true || item.isKids === true) {
      throw new MusicDigestValidationError(`Quarantined kids entry rejected in ${label}`);
    }
    if (item.manual_override !== "allow" && hasKidsHardBlock(...fields)) {
      throw new MusicDigestValidationError(`Quarantined kids entry rejected in ${label}`);
    }
  };

  for (const a of payload.top_artists) {
    checkEntry("top_artists", a, [a.name]);
  }
  for (const alb of payload.top_albums) {
    checkEntry("top_albums", alb, [alb.artist, alb.title]);
  }
  for (const t of payload.top_tracks) {
    checkEntry("top_tracks", t, [t.artist, t.title, t.album]);
  }
  for (const d of payload.discovery_picks) {
    checkEntry("discovery_picks", d, [d.artist_name ?? d.artist, d.title]);
  }
  for (const [periodKey, bucket] of Object.entries(payload.periods ?? {})) {
    for (const a of bucket.top_artists ?? []) {
      checkEntry(`periods.${periodKey}.top_artists`, a, [a.name]);
    }
    for (const alb of bucket.top_albums ?? []) {
      checkEntry(`periods.${periodKey}.top_albums`, alb, [alb.artist, alb.title]);
    }
    for (const t of bucket.top_tracks ?? []) {
      checkEntry(`periods.${periodKey}.top_tracks`, t, [t.artist, t.title, t.album]);
    }
    for (const pl of bucket.top_playlists ?? []) {
      checkEntry(`periods.${periodKey}.top_playlists`, pl, [pl.name]);
    }
  }
}

export function ensurePrivateMusicDigestBoard(
  db: Database.Database,
  ownerId: string
): CollectionRow {
  const existing = db
    .prepare(`SELECT * FROM collections WHERE owner_id = ? AND slug = ? LIMIT 1`)
    .get(ownerId, MUSIC_DIGEST_BOARD_SLUG) as CollectionRow | undefined;

  if (existing) {
    if (existing.visibility !== "PRIVATE") {
      db.prepare(
        `UPDATE collections SET visibility = 'PRIVATE', updated_at = datetime('now') WHERE id = ?`
      ).run(existing.id);
      return { ...existing, visibility: "PRIVATE" };
    }
    return existing;
  }

  return createCollection(db, ownerId, {
    title: "Music Digest",
    slug: MUSIC_DIGEST_BOARD_SLUG,
    description:
      "Private clean listening digest across Spotify & YouTube Music (kids audio quarantined).",
    defaultLayout: "grid",
    visibility: "PRIVATE",
  });
}

function readCursorState(
  db: Database.Database,
  ownerId: string
): MusicDigestCursorState {
  const row = getV2ConnectorRow(db, ownerId, MUSIC_DIGEST_SOURCE_SYSTEM);
  if (!row?.cursor_json) {
    return {
      updatedAt: null,
      periods: {},
      discoveryPicks: [],
      concerts: [],
      sourcesStatus: {},
      boardId: null,
      boardSlug: MUSIC_DIGEST_BOARD_SLUG,
    };
  }
  try {
    const parsed = JSON.parse(row.cursor_json) as Partial<MusicDigestCursorState>;
    return {
      updatedAt: parsed.updatedAt ?? null,
      periods: parsed.periods ?? {},
      discoveryPicks: Array.isArray(parsed.discoveryPicks) ? parsed.discoveryPicks : [],
      concerts: Array.isArray(parsed.concerts) ? parsed.concerts : [],
      sourcesStatus: parsed.sourcesStatus ?? {},
      boardId: parsed.boardId ?? null,
      boardSlug: parsed.boardSlug ?? MUSIC_DIGEST_BOARD_SLUG,
    };
  } catch {
    return {
      updatedAt: null,
      periods: {},
      discoveryPicks: [],
      concerts: [],
      sourcesStatus: {},
      boardId: null,
      boardSlug: MUSIC_DIGEST_BOARD_SLUG,
    };
  }
}

function stableEntryId(prefix: string, ...parts: Array<string | null | undefined>): string {
  const norm = parts
    .map((p) => (p ?? "").trim().toLowerCase())
    .filter(Boolean)
    .join("::");
  return `${prefix}:${norm}`;
}

function deriveConnectorHealth(sourcesStatus: Record<string, unknown>): "ok" | "expired" | "error" {
  const statuses: string[] = [];
  for (const val of Object.values(sourcesStatus)) {
    if (val && typeof val === "object" && "status" in val) {
      statuses.push(String((val as { status?: unknown }).status ?? ""));
    }
  }
  if (statuses.includes("expired")) return "expired";
  if (statuses.includes("error")) return "error";
  return "ok";
}

export async function handleV2MusicDigestPost(
  db: Database.Database,
  ownerId: string,
  rawBody: unknown
) {
  const parsedResult = musicDigestPostSchema.safeParse(rawBody);
  if (!parsedResult.success) {
    throw new MusicDigestValidationError(
      `Invalid music digest payload: ${parsedResult.error.issues[0]?.message ?? "validation failed"}`
    );
  }
  const payload = parsedResult.data;
  assertNoKidsEntries(payload);

  const board = ensurePrivateMusicDigestBoard(db, ownerId);
  const previousCursor = readCursorState(db, ownerId);

  const prevDiscoveryById = new Map(
    previousCursor.discoveryPicks.map((d) => [d.id, d])
  );
  const prevConcertsById = new Map(
    previousCursor.concerts.map((c) => [c.id, c])
  );

  const artistItemIds = new Map<string, string>();
  let artistsUpserted = 0;
  let worksUpserted = 0;
  let edgesLinked = 0;

  for (const artist of payload.top_artists.slice(0, 45)) {
    const artistKey = normKey(artist.name);
    if (!artistKey) continue;
    const genres = (artist.genres ?? []).slice(0, 8);
    const identifiers: Array<{ namespace: string; value: string; confidence?: number }> = [];
    if (artist.spotify_id) {
      identifiers.push({ namespace: "spotify_artist", value: artist.spotify_id, confidence: 1.0 });
    }
    if (artist.mbid) {
      identifiers.push({ namespace: "mbid_artist", value: artist.mbid, confidence: 1.0 });
    }

    const res = await captureV2Item(db, {
      ownerId,
      channel: "sync",
      sourceSystem: MUSIC_DIGEST_SOURCE_SYSTEM,
      externalId: artist.spotify_id ? `spotify:artist:${artist.spotify_id}` : `artist:${artistKey}`,
      kind: "creator",
      subtype: "musician",
      title: artist.name.trim(),
      brandOrCreator: artist.name.trim(),
      primaryDomain: "music",
      domains: ["music"],
      heroImageUrl: artist.image_url ?? null,
      stance: "saved_ref",
      consumptionState: "consumed",
      facets: {
        role: "musician",
        ...(genres.length > 0 ? { movements: genres } : {}),
      },
      identifiers,
      sourceState: {
        tier: artist.tier ?? "rotation",
        sources: artist.sources ?? [],
        weight: artist.weight ?? 0,
      },
    });
    addItemToCollection(db, board.id, res.details.item.id);
    artistItemIds.set(artistKey, res.details.item.id);
    artistsUpserted += 1;
  }

  for (const album of payload.top_albums.slice(0, 25)) {
    const artistKey = normKey(album.artist);
    const titleKey = normKey(album.title);
    if (!artistKey || !titleKey) continue;
    const genres = (album.genres ?? []).slice(0, 6);
    const identifiers: Array<{ namespace: string; value: string; confidence?: number }> = [];
    if (album.spotify_id) {
      identifiers.push({ namespace: "spotify_album", value: album.spotify_id, confidence: 1.0 });
    }
    if (album.mbid) {
      identifiers.push({ namespace: "mbid_release_group", value: album.mbid, confidence: 1.0 });
    }

    const res = await captureV2Item(db, {
      ownerId,
      channel: "sync",
      sourceSystem: MUSIC_DIGEST_SOURCE_SYSTEM,
      externalId: album.spotify_id
        ? `spotify:album:${album.spotify_id}`
        : `album:${artistKey}::${titleKey}`,
      kind: "music",
      subtype: "album",
      silhouette: "vinyl_disc",
      title: album.title.trim(),
      brandOrCreator: album.artist.trim(),
      year: typeof album.year === "number" ? album.year : null,
      primaryDomain: "music",
      domains: ["music"],
      heroImageUrl: album.image_url ?? null,
      stance: "saved_ref",
      consumptionState: "consumed",
      facets: {
        musicType: "album",
        ...(genres.length > 0 ? { genres } : {}),
      },
      identifiers,
      sourceState: {
        weight: album.weight ?? 0,
      },
    });
    addItemToCollection(db, board.id, res.details.item.id);
    worksUpserted += 1;

    const creatorId = artistItemIds.get(artistKey);
    if (creatorId && creatorId !== res.details.item.id) {
      createEdge(db, {
        ownerId,
        fromItemId: res.details.item.id,
        toItemId: creatorId,
        relationType: "CREATED_BY",
        origin: "synced",
        sourceSystem: MUSIC_DIGEST_SOURCE_SYSTEM,
      });
      edgesLinked += 1;
    }
  }

  for (const track of payload.top_tracks.slice(0, 35)) {
    const artistKey = normKey(track.artist);
    const titleKey = normKey(track.title);
    if (!artistKey || !titleKey) continue;
    const genres = (track.genres ?? []).slice(0, 6);
    const identifiers: Array<{ namespace: string; value: string; confidence?: number }> = [];
    if (track.isrc) {
      identifiers.push({ namespace: "isrc", value: track.isrc, confidence: 1.0 });
    }
    if (track.spotify_id) {
      identifiers.push({ namespace: "spotify_track", value: track.spotify_id, confidence: 1.0 });
    }
    if (track.ytmusic_video_id) {
      identifiers.push({
        namespace: "ytmusic_video",
        value: track.ytmusic_video_id,
        confidence: 1.0,
      });
    }

    const res = await captureV2Item(db, {
      ownerId,
      channel: "sync",
      sourceSystem: MUSIC_DIGEST_SOURCE_SYSTEM,
      externalId: track.isrc
        ? `isrc:${track.isrc}`
        : track.spotify_id
        ? `spotify:track:${track.spotify_id}`
        : `track:${artistKey}::${titleKey}`,
      kind: "music",
      subtype: "track",
      silhouette: "vinyl_disc",
      title: track.title.trim(),
      subtitle: track.album ?? null,
      brandOrCreator: track.artist.trim(),
      year: typeof track.year === "number" ? track.year : null,
      primaryDomain: "music",
      domains: ["music"],
      heroImageUrl: track.image_url ?? null,
      stance: "saved_ref",
      consumptionState: "consumed",
      facets: {
        musicType: "track",
        ...(track.isrc ? { isrc: track.isrc } : {}),
        ...(genres.length > 0 ? { genres } : {}),
      },
      identifiers,
      sourceState: {
        weight: track.weight ?? 0,
      },
    });
    addItemToCollection(db, board.id, res.details.item.id);
    worksUpserted += 1;

    const creatorId = artistItemIds.get(artistKey);
    if (creatorId && creatorId !== res.details.item.id) {
      createEdge(db, {
        ownerId,
        fromItemId: res.details.item.id,
        toItemId: creatorId,
        relationType: "CREATED_BY",
        origin: "synced",
        sourceSystem: MUSIC_DIGEST_SOURCE_SYSTEM,
      });
      edgesLinked += 1;
    }
  }

  const discoveryPicks = payload.discovery_picks.slice(0, 40).map((pick) => {
    const artistName = (pick.artist_name ?? pick.artist ?? "").trim();
    const id =
      pick.id?.trim() ||
      stableEntryId("disc", pick.kind, artistName, pick.title);
    const prev = prevDiscoveryById.get(id);
    const preservedStatus =
      prev && prev.status !== "new" ? prev.status : pick.status ?? "new";
    return {
      ...pick,
      id,
      artist_name: artistName,
      url: pick.url ?? pick.external_url ?? null,
      status: preservedStatus,
      curioItemId: prev?.curioItemId ?? pick.curioItemId ?? null,
    };
  });

  const concerts = payload.concerts.slice(0, 60).map((c) => {
    const artistName = (c.artist_name ?? c.artist ?? "").trim();
    const venue = (c.venue ?? c.venue_name ?? "").trim();
    const city = (c.city ?? "").trim();
    const title = (c.title ?? c.event_name ?? artistName).trim() || "Live Show";
    const id =
      c.id?.trim() ||
      stableEntryId("conc", artistName, c.event_date, venue, city);
    const prev = prevConcertsById.get(id);
    const preservedStatus =
      prev && prev.status !== "new" ? prev.status : c.status ?? "new";
    return {
      ...c,
      id,
      artist_name: artistName,
      title,
      venue,
      city,
      url: c.url ?? c.ticket_url ?? null,
      status: preservedStatus,
    };
  });

  const updatedAt = payload.updated_at ?? new Date().toISOString();
  const nextCursor: MusicDigestCursorState = {
    updatedAt,
    periods: payload.periods ?? {},
    discoveryPicks,
    concerts,
    sourcesStatus: payload.sources_status ?? {},
    boardId: board.id,
    boardSlug: board.slug,
  };

  const health = deriveConnectorHealth(payload.sources_status ?? {});
  upsertV2ConnectorState(db, ownerId, MUSIC_DIGEST_SOURCE_SYSTEM, {
    status: health,
    accountHandle: "Spotify + YT Music",
    lastSyncedAt: new Date().toISOString(),
    lastError: health === "expired" ? "Source auth expired — run music_auth.py" : null,
    cursor: nextCursor as unknown as Record<string, unknown>,
  });

  scheduleDebouncedV2Drain(db);

  return {
    success: true,
    status: 200,
    boardId: board.id,
    boardSlug: board.slug,
    artistsUpserted,
    worksUpserted,
    edgesLinked,
    connectorStatus: health,
  };
}

export function handleV2MusicDigestGet(
  db: Database.Database,
  ownerId: string
) {
  const cursor = readCursorState(db, ownerId);
  const connector = getV2SyncConnectorStatus(
    db,
    ownerId,
    MUSIC_DIGEST_SOURCE_SYSTEM,
    "Spotify + YT Music"
  );
  return {
    success: true,
    status: 200,
    connectorStatus: connector,
    updatedAt: cursor.updatedAt,
    lastSyncedAt: connector.lastSyncedAt,
    boardId: cursor.boardId,
    boardSlug: cursor.boardSlug,
    periods: cursor.periods,
    discoveryPicks: cursor.discoveryPicks,
    concerts: cursor.concerts,
    sourcesStatus: cursor.sourcesStatus,
  };
}

export async function handleV2MusicDigestPatch(
  db: Database.Database,
  ownerId: string,
  rawBody: unknown
) {
  const parsed = musicDigestPatchSchema.safeParse(rawBody);
  if (!parsed.success) {
    throw new MusicDigestValidationError(
      `Invalid music digest patch: ${parsed.error.issues[0]?.message ?? "validation failed"}`
    );
  }
  const cursor = readCursorState(db, ownerId);

  if (parsed.data.action === "discovery_status") {
    const idx = cursor.discoveryPicks.findIndex((d) => d.id === parsed.data.id);
    if (idx === -1) {
      throw new MusicDigestValidationError("Discovery pick not found", 404);
    }
    const target = cursor.discoveryPicks[idx];
    let curioItemId = target.curioItemId ?? null;

    if (parsed.data.status === "saved") {
      const board = ensurePrivateMusicDigestBoard(db, ownerId);
      const isArtistOnly = target.kind === "similar_artist";
      const artistName = target.artist_name || target.artist || target.title;
      const captured = await captureV2Item(db, {
        ownerId,
        channel: "sync",
        sourceSystem: MUSIC_DIGEST_SOURCE_SYSTEM,
        externalId: `discovery:${target.id}`,
        kind: isArtistOnly ? "creator" : "music",
        subtype: isArtistOnly ? "musician" : "album",
        silhouette: isArtistOnly ? undefined : "vinyl_disc",
        title: target.title,
        brandOrCreator: artistName,
        primaryDomain: "music",
        domains: ["music"],
        sourceUrl: target.url ?? null,
        stance: "saved_ref",
        consumptionState: "queued",
        personalNotes: target.reason || undefined,
        facets: isArtistOnly
          ? { role: "musician", ...(target.genres?.length ? { movements: target.genres.slice(0, 6) } : {}) }
          : { musicType: "album", ...(target.genres?.length ? { genres: target.genres.slice(0, 6) } : {}) },
      });
      addItemToCollection(db, board.id, captured.details.item.id);
      curioItemId = captured.details.item.id;
    }

    cursor.discoveryPicks[idx] = {
      ...target,
      status: parsed.data.status,
      curioItemId,
    };
  } else {
    const idx = cursor.concerts.findIndex((c) => c.id === parsed.data.id);
    if (idx === -1) {
      throw new MusicDigestValidationError("Concert entry not found", 404);
    }
    cursor.concerts[idx] = {
      ...cursor.concerts[idx],
      status: parsed.data.status,
    };
  }

  upsertV2ConnectorState(db, ownerId, MUSIC_DIGEST_SOURCE_SYSTEM, {
    cursor: cursor as unknown as Record<string, unknown>,
  });

  return {
    success: true,
    status: 200,
    discoveryPicks: cursor.discoveryPicks,
    concerts: cursor.concerts,
  };
}
