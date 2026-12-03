import { parseCSV } from "./csvParser";

export interface ImportedMusic {
  source: "exportify" | "spotify" | "youtube_music";
  coreType: "MEDIA";
  typePath: "/media/music/album" | "/media/music/song" | "/media/music/playlist";
  subtype: "album" | "track" | "playlist";
  title: string;
  artist?: string;
  album?: string;
  releaseYear?: number;
  genres?: string[];
  durationSec?: number;
  trackCount?: number;
  isrc?: string;
  spotifyId?: string;
  platform: "spotify" | "youtube_music";
  externalPlaylistUrl?: string;
  canonicalUrl?: string;
  canonicalExternalId: string;
  tracks?: Array<{ title: string; artist?: string; durationSec?: number }>;
  tags: string[];
}

function parseYear(raw?: string): number | undefined {
  if (!raw) return undefined;
  const m = raw.match(/\b(19\d\d|20\d\d)\b/);
  return m ? parseInt(m[1], 10) : undefined;
}

function parseDurationSeconds(raw?: string): number | undefined {
  if (!raw || !raw.trim()) return undefined;
  const n = Number(raw.trim());
  if (Number.isFinite(n) && n > 0) {
    return n > 10000 ? Math.round(n / 1000) : Math.round(n);
  }
  const mmss = raw.trim().match(/^(\d+):(\d{2})$/);
  if (mmss) {
    return parseInt(mmss[1], 10) * 60 + parseInt(mmss[2], 10);
  }
  return undefined;
}

/**
 * Parses Exportify CSV exports (Track URI, Track Name, Artist Name(s), Album Name,
 * Album Release Date, Duration (ms), Genres, ISRC).
 */
export function parseExportifyCSV(csvText: string): ImportedMusic[] {
  const rows = parseCSV(csvText);
  if (rows.length === 0) return [];

  const out: ImportedMusic[] = [];
  for (const row of rows) {
    const title = (row["Track Name"] || row["Title"] || "").trim();
    const artist = (row["Artist Name(s)"] || row["Artist"] || "").trim() || undefined;
    if (!title) continue;

    const album = (row["Album Name"] || row["Album"] || "").trim() || undefined;
    const rawUri = (row["Track URI"] || row["Spotify URI"] || "").trim();
    const spotifyId = rawUri.includes(":") ? rawUri.split(":").pop() : rawUri || undefined;
    const releaseYear = parseYear(row["Album Release Date"] || row["Release Date"]);
    const durationSec = parseDurationSeconds(
      row["Duration (ms)"] || row["Track Duration (ms)"] || row["Duration"]
    );
    const genresRaw = (row["Genres"] || row["Artist Genres"] || "").trim();
    const genres = genresRaw
      ? genresRaw
          .split(/[,;]+/)
          .map((g) => g.trim())
          .filter(Boolean)
      : undefined;
    const isrc = (row["ISRC"] || "").trim() || undefined;
    const slug = `${artist || ""}-${title}`.toLowerCase().replace(/[^a-z0-9]+/g, "-");

    out.push({
      source: "exportify",
      coreType: "MEDIA",
      typePath: "/media/music/song",
      subtype: "track",
      title,
      artist,
      album,
      releaseYear,
      genres,
      durationSec,
      isrc,
      spotifyId,
      platform: "spotify",
      canonicalUrl: spotifyId ? `https://open.spotify.com/track/${spotifyId}` : undefined,
      canonicalExternalId: spotifyId
        ? `spotify:track:${spotifyId}`
        : isrc
        ? `isrc:${isrc}`
        : `exportify:${slug}`,
      tags: ["music", "track", "spotify", ...(genres ? genres.slice(0, 3).map((g) => g.toLowerCase()) : [])],
    });
  }
  return out;
}

/**
 * Parses YouTube Music Google Takeout CSV (Video ID, Playlist ID, Song Title, Artist Name, Album Title, Duration).
 */
export function parseYouTubeMusicCSV(csvText: string): ImportedMusic[] {
  const rows = parseCSV(csvText);
  if (rows.length === 0) return [];

  const out: ImportedMusic[] = [];
  for (const row of rows) {
    const title = (row["Song Title"] || row["Title"] || row["Video Title"] || "").trim();
    const playlistTitle = (row["Playlist Title"] || row["Playlist Name"] || "").trim();
    const playlistId = (row["Playlist ID"] || row["Playlist Id"] || "").trim();

    if (!title && playlistTitle) {
      out.push({
        source: "youtube_music",
        coreType: "MEDIA",
        typePath: "/media/music/playlist",
        subtype: "playlist",
        title: playlistTitle,
        platform: "youtube_music",
        externalPlaylistUrl: playlistId
          ? `https://music.youtube.com/playlist?list=${playlistId}`
          : undefined,
        canonicalUrl: playlistId
          ? `https://music.youtube.com/playlist?list=${playlistId}`
          : undefined,
        canonicalExternalId: playlistId
          ? `ytmusic:playlist:${playlistId}`
          : `ytmusic:playlist:${playlistTitle.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`,
        tags: ["music", "playlist", "youtube-music"],
      });
      continue;
    }
    if (!title) continue;

    const artist = (row["Artist Name"] || row["Artist"] || "").trim() || undefined;
    const album = (row["Album Title"] || row["Album"] || "").trim() || undefined;
    const videoId = (row["Video ID"] || row["Video Id"] || "").trim();
    const durationSec = parseDurationSeconds(row["Duration"] || row["Duration (s)"]);
    const slug = `${artist || ""}-${title}`.toLowerCase().replace(/[^a-z0-9]+/g, "-");

    out.push({
      source: "youtube_music",
      coreType: "MEDIA",
      typePath: "/media/music/song",
      subtype: "track",
      title,
      artist,
      album,
      durationSec,
      platform: "youtube_music",
      canonicalUrl: videoId ? `https://music.youtube.com/watch?v=${videoId}` : undefined,
      canonicalExternalId: videoId ? `ytmusic:track:${videoId}` : `ytmusic:track:${slug}`,
      tags: ["music", "track", "youtube-music"],
    });
  }
  return out;
}

/**
 * Parses Spotify GDPR account export JSON (`YourLibrary.json` `{ tracks, albums }` or `Playlist*.json`).
 */
export function parseSpotifyLibrary(rawContent: string): ImportedMusic[] {
  const trimmed = rawContent.trim();
  if (!trimmed) return [];

  if (!trimmed.startsWith("{") && !trimmed.startsWith("[")) {
    return parseExportifyCSV(rawContent);
  }

  let parsed: any;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    return [];
  }

  const out: ImportedMusic[] = [];
  const tracksArr: any[] = Array.isArray(parsed?.tracks) ? parsed.tracks : [];
  const albumsArr: any[] = Array.isArray(parsed?.albums) ? parsed.albums : [];
  const playlistsArr: any[] = Array.isArray(parsed?.playlists) ? parsed.playlists : [];

  for (const t of tracksArr) {
    const title = String(t?.track || t?.name || "").trim();
    if (!title) continue;
    const artist = String(t?.artist || "").trim() || undefined;
    const album = String(t?.album || "").trim() || undefined;
    const uri = String(t?.uri || "").trim();
    const spotifyId = uri.includes(":") ? uri.split(":").pop() : undefined;
    const slug = `${artist || ""}-${title}`.toLowerCase().replace(/[^a-z0-9]+/g, "-");

    out.push({
      source: "spotify",
      coreType: "MEDIA",
      typePath: "/media/music/song",
      subtype: "track",
      title,
      artist,
      album,
      spotifyId,
      platform: "spotify",
      canonicalUrl: spotifyId ? `https://open.spotify.com/track/${spotifyId}` : undefined,
      canonicalExternalId: spotifyId ? `spotify:track:${spotifyId}` : `spotify:track:${slug}`,
      tags: ["music", "track", "spotify"],
    });
  }

  for (const a of albumsArr) {
    const title = String(a?.album || a?.name || "").trim();
    if (!title) continue;
    const artist = String(a?.artist || "").trim() || undefined;
    const uri = String(a?.uri || "").trim();
    const spotifyId = uri.includes(":") ? uri.split(":").pop() : undefined;
    const slug = `${artist || ""}-${title}`.toLowerCase().replace(/[^a-z0-9]+/g, "-");

    out.push({
      source: "spotify",
      coreType: "MEDIA",
      typePath: "/media/music/album",
      subtype: "album",
      title,
      artist,
      album: title,
      spotifyId,
      platform: "spotify",
      canonicalUrl: spotifyId ? `https://open.spotify.com/album/${spotifyId}` : undefined,
      canonicalExternalId: spotifyId ? `spotify:album:${spotifyId}` : `spotify:album:${slug}`,
      tags: ["music", "album", "spotify"],
    });
  }

  for (const pl of playlistsArr) {
    const name = String(pl?.name || "").trim();
    if (!name) continue;
    const items: any[] = Array.isArray(pl?.items) ? pl.items : [];
    const plTracks: Array<{ title: string; artist?: string }> = [];
    for (const item of items) {
      const trackName = String(item?.track?.trackName || item?.trackName || "").trim();
      const artistName = String(item?.track?.artistName || item?.artistName || "").trim() || undefined;
      if (trackName) {
        plTracks.push({ title: trackName, ...(artistName ? { artist: artistName } : {}) });
      }
    }

    out.push({
      source: "spotify",
      coreType: "MEDIA",
      typePath: "/media/music/playlist",
      subtype: "playlist",
      title: name,
      trackCount: plTracks.length || undefined,
      tracks: plTracks.length > 0 ? plTracks : undefined,
      platform: "spotify",
      canonicalExternalId: `spotify:playlist:${name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`,
      tags: ["music", "playlist", "spotify"],
    });
  }

  return out;
}
