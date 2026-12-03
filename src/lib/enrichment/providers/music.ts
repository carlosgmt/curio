import { normalizeEntityString } from "../universalDiscovery";

export interface MusicTrack {
  number?: string | number;
  title: string;
  duration?: string;
  previewUrl?: string;
}

export interface ResolvedMusic {
  title: string;
  artist: string;
  releaseYear?: number;
  coverUrl?: string;
  recordLabel?: string;
  summary?: string;
  typePath: "/media/music/album" | "/media/music/song" | "/media/music/vinyl" | "/media/music/playlist";
  coreType: "MEDIA";
  canonicalExternalId: string;
  canonicalUrl: string;
  priceCents: number | null;
  coreStructuredData: {
    artist: string;
    album?: string;
    musicType?: "album" | "track" | "playlist";
    releaseYear?: number;
    recordLabel?: string;
    format?: string;
    tracklist?: MusicTrack[];
    trackCount?: number;
    durationSec?: number;
    isrc?: string;
    genres?: string[];
  };
}

const EDITION_KEYWORD_RE =
  /(?<![\p{L}\p{N}])(?:edici[oó]n|edition|remaster(?:ed|izado)?|deluxe|anniversary|aniversario|expanded|bonus\s+tracks?|special\s+edition|collector'?s)(?![\p{L}\p{N}])/iu;

/**
 * Strips noisy streaming/reissue edition parentheticals like "(Edición 20º Aniversario)"
 * or "[Remastered 2024]" unless the user explicitly queried for that edition.
 */
export function stripMusicEditionNoise(rawTitle: string, query: string = ""): string {
  if (!rawTitle) return rawTitle;
  if (EDITION_KEYWORD_RE.test(query)) {
    return rawTitle.trim();
  }
  let current = rawTitle.trim();
  while (true) {
    const match = current.match(/^(.*?)\s*(?:\(([^()]+)\)|\[([^\[\]]+)\])\s*$/);
    if (!match) break;
    const base = match[1].trim();
    const inner = (match[2] ?? match[3] ?? "").trim();
    if (!base || !EDITION_KEYWORD_RE.test(inner)) break;
    current = base;
  }
  return current || rawTitle.trim();
}

/**
 * Scores a candidate music item (from iTunes or MusicBrainz) against the query and artistHint.
 */
function scoreMusicCandidate(
  candidateTitle: string,
  candidateArtist: string,
  query: string,
  artistHint?: string
): number {
  const normTitle = normalizeEntityString(candidateTitle);
  const normArtist = normalizeEntityString(candidateArtist);
  const normQuery = normalizeEntityString(query);
  const normHint = artistHint ? normalizeEntityString(artistHint) : "";

  let score = 0;

  if (normTitle === normQuery) {
    score += 75;
  } else if (normQuery.includes(normTitle) && normTitle.length >= 2) {
    score += 55;
  } else if (normTitle.includes(normQuery) && normQuery.length >= 2) {
    score += 40;
  }

  // Check token overlap across title + artist against full query + artistHint
  const targetTokens = normalizeEntityString(`${query} ${artistHint || ""}`)
    .split(/\s+/)
    .filter((t) => t.length >= 2);
  const candidateTokens = `${normTitle} ${normArtist}`.split(/\s+/).filter(Boolean);

  for (const tok of targetTokens) {
    if (candidateTokens.some((ct) => ct === tok || ct.includes(tok) || tok.includes(ct))) {
      score += 20;
    }
  }

  if (normHint) {
    const hintTokens = normHint.split(/\s+/).filter((t) => t.length >= 2);
    const matchesHint =
      normArtist.includes(normHint) ||
      normHint.includes(normArtist) ||
      hintTokens.some((ht) => normArtist.includes(ht));
    if (matchesHint) {
      score += 80;
    } else {
      score -= 60;
    }
  }

  return score;
}

/**
 * Fetches high-resolution 600x600 album/song cover artwork and metadata from the free iTunes Search API,
 * including real tracklist resolution for albums and regional ES catalog fallback.
 */
export async function fetchItunesMusicMetadata(
  query: string,
  options?: {
    artistHint?: string;
    subType?: "album" | "song";
    fetchFn?: typeof fetch;
    timeoutMs?: number;
  }
): Promise<{
  title?: string;
  artist?: string;
  album?: string;
  releaseYear?: number;
  coverUrl?: string;
  tracklist?: MusicTrack[];
  trackCount?: number;
  durationSec?: number;
  genres?: string[];
  canonicalUrl?: string;
  score?: number;
} | null> {
  const fetchFn = options?.fetchFn ?? fetch;
  const timeoutMs = options?.timeoutMs ?? 4500;
  const entity = options?.subType === "song" ? "song" : "album";
  const searchTerm = [query, options?.artistHint].filter(Boolean).join(" ").trim();
  if (!searchTerm) return null;

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const itunesUrl = `https://itunes.apple.com/search?term=${encodeURIComponent(
      searchTerm
    )}&entity=${entity}&limit=5`;

    const pickBestFromResults = (results: any[]): { item: any; score: number } | null => {
      if (!Array.isArray(results) || results.length === 0) return null;
      let best: any = null;
      let bestScore = -Infinity;
      for (let i = 0; i < results.length; i++) {
        const r = results[i];
        const rTitle = entity === "song" ? r.trackName || r.collectionName || "" : r.collectionName || r.trackName || "";
        const rArtist = r.artistName || "";
        const s = scoreMusicCandidate(rTitle, rArtist, query, options?.artistHint) + (results.length - i) * 3;
        if (s > bestScore) {
          bestScore = s;
          best = r;
        }
      }
      return best ? { item: best, score: bestScore } : null;
    };

    const res = await fetchFn(itunesUrl, { signal: controller.signal });
    let bestPick: { item: any; score: number } | null = null;
    let matchedCountry = "us";

    if (res.ok) {
      const data = await res.json();
      bestPick = pickBestFromResults(data?.results || []);
    }

    // Trigger regional ES fallback when US returned no results OR failed artistHint/token match
    const needsRegionalFallback =
      !bestPick ||
      (options?.artistHint && bestPick.score < 60) ||
      bestPick.score < 35;

    if (needsRegionalFallback) {
      try {
        const esRes = await fetchFn(`${itunesUrl}&country=ES`, { signal: controller.signal });
        if (esRes.ok) {
          const esData = await esRes.json();
          const esPick = pickBestFromResults(esData?.results || []);
          if (esPick && (!bestPick || esPick.score > bestPick.score)) {
            bestPick = esPick;
            matchedCountry = "es";
          }
        }
      } catch {
        // Non-fatal
      }
    }

    const item = bestPick?.item;
    if (item) {
      const rawArt: string | undefined = item.artworkUrl100 || item.artworkUrl60;
      const coverUrl = rawArt
        ? rawArt.replace(/\d+x\d+bb/, "600x600bb")
        : undefined;
      const dateStr: string | undefined = item.releaseDate;
      const yearMatch = dateStr?.match(/\b(19\d\d|20\d\d)\b/);
      const releaseYear = yearMatch ? parseInt(yearMatch[1], 10) : undefined;

      let tracklist: MusicTrack[] | undefined;
      let trackCount: number | undefined = item.trackCount;

      // Hydrate real tracklist if collectionId is present
      if (item.collectionId && entity === "album") {
        try {
          const countryCode = item.country
            ? item.country.slice(0, 2).toLowerCase()
            : matchedCountry;
          const countryParam = countryCode ? `&country=${countryCode}` : "";
          const lookupUrl = `https://itunes.apple.com/lookup?id=${item.collectionId}&entity=song${countryParam}`;
          const lookupRes = await fetchFn(lookupUrl, { signal: controller.signal });
          if (lookupRes.ok) {
            const lookupData = await lookupRes.json();
            const songItems = (lookupData?.results || []).filter(
              (r: any) => r.wrapperType === "track" && r.kind === "song"
            );
            if (songItems.length > 0) {
              tracklist = songItems.map((s: any, idx: number) => {
                const ms = s.trackTimeMillis;
                const duration = ms
                  ? `${Math.floor(ms / 60000)}:${String(Math.floor((ms % 60000) / 1000)).padStart(2, "0")}`
                  : undefined;
                return {
                  number: s.trackNumber ?? idx + 1,
                  title: s.trackName,
                  duration,
                  previewUrl: s.previewUrl,
                };
              });
              trackCount = songItems.length;
            }
          }
        } catch {
          // Non-fatal
        }
      }

      clearTimeout(timer);
      const rawTitle = entity === "song" ? item.trackName || item.collectionName : item.collectionName;
      const cleanItunesTitle = rawTitle ? stripMusicEditionNoise(rawTitle, query) : rawTitle;
      return {
        title: cleanItunesTitle,
        artist: item.artistName,
        album: entity === "song" ? item.collectionName || cleanItunesTitle : cleanItunesTitle || item.collectionName,
        releaseYear,
        coverUrl,
        tracklist,
        trackCount,
        durationSec:
          typeof item.trackTimeMillis === "number" && item.trackTimeMillis > 0
            ? Math.round(item.trackTimeMillis / 1000)
            : undefined,
        genres: item.primaryGenreName ? [String(item.primaryGenreName)] : undefined,
        canonicalUrl: item.trackViewUrl || item.collectionViewUrl || undefined,
        score: bestPick?.score ?? 50,
      };
    }
    clearTimeout(timer);
  } catch {
    // Non-fatal
  }
  return null;
}

/**
 * Resolves Spotify oEmbed links (zero authentication required) and chains into iTunes for tracklist & year
 */
export async function resolveSpotifyUrl(
  url: string,
  options?: { fetchFn?: typeof fetch; timeoutMs?: number }
): Promise<ResolvedMusic | null> {
  const fetchFn = options?.fetchFn ?? fetch;
  const timeoutMs = options?.timeoutMs ?? 5000;
  const isPlaylist = /spotify\.com\/(?:intl-[a-z]+\/)?playlist\//i.test(url);
  const isTrack = /spotify\.com\/(?:intl-[a-z]+\/)?track\//i.test(url);
  const targetTypePath: ResolvedMusic["typePath"] = isPlaylist
    ? "/media/music/playlist"
    : isTrack
    ? "/media/music/song"
    : "/media/music/album";

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    const oembedUrl = `https://open.spotify.com/oembed?url=${encodeURIComponent(url)}`;
    const res = await fetchFn(oembedUrl, { signal: controller.signal });
    clearTimeout(timer);

    if (res.ok) {
      const data = await res.json();
      const rawTitle = String(data.title || "Unknown Album");
      // Parse "Album - Artist" or "Song - song and lyrics by Artist | Spotify"
      let title = rawTitle;
      let artist = String(data.author_name || "").trim();

      const byMatch = rawTitle.match(/^(.+?)\s*[-–—]\s*(?:song and lyrics by|album by|single by)\s+([^|]+)/i);
      if (byMatch) {
        title = byMatch[1].trim();
        if (!artist) artist = byMatch[2].trim();
      } else if (rawTitle.includes(" - ")) {
        const parts = rawTitle.split(/\s*[-–—]\s*/);
        title = parts[0].trim() || rawTitle;
        if (!artist && parts[1]) {
          artist = parts[1].replace(/\s*\|\s*Spotify.*$/i, "").trim();
        }
      }
      if (!artist) artist = "Unknown Artist";

      const itunesMeta = await fetchItunesMusicMetadata(title, {
        artistHint: artist !== "Unknown Artist" ? artist : undefined,
        subType: isTrack ? "song" : "album",
        fetchFn,
        timeoutMs: 3500,
      }).catch(() => null);

      const finalArtist =
        artist !== "Unknown Artist" ? artist : itunesMeta?.artist || "Unknown Artist";
      const coverUrl = itunesMeta?.coverUrl || data.thumbnail_url;
      const releaseYear = itunesMeta?.releaseYear;
      const spotifyId = url.split("?")[0].split("/").filter(Boolean).pop() || title;

      return {
        title: itunesMeta?.title || title,
        artist: finalArtist,
        releaseYear,
        coverUrl,
        summary: `${isPlaylist ? "Playlist" : isTrack ? "Track" : "Album"} by ${finalArtist}${releaseYear ? ` (${releaseYear})` : ""}`,
        typePath: targetTypePath,
        coreType: "MEDIA",
        canonicalExternalId: `spotify:${isPlaylist ? "playlist" : isTrack ? "track" : "album"}:${spotifyId}`,
        canonicalUrl: url,
        priceCents: null,
        coreStructuredData: {
          artist: finalArtist,
          album: itunesMeta?.album || (isTrack ? undefined : title),
          musicType: isPlaylist ? "playlist" : isTrack ? "track" : "album",
          ...(releaseYear ? { releaseYear } : {}),
          format: isPlaylist ? "playlist" : isTrack ? "track" : "album",
          ...(itunesMeta?.durationSec ? { durationSec: itunesMeta.durationSec } : {}),
          ...(itunesMeta?.genres ? { genres: itunesMeta.genres } : {}),
          ...(itunesMeta?.tracklist ? { tracklist: itunesMeta.tracklist } : {}),
          ...(itunesMeta?.trackCount ? { trackCount: itunesMeta.trackCount } : {}),
        },
      };
    }
  } catch {
    // Fall through
  }
  return null;
}

/**
 * Resolves music albums & songs from iTunes Search API (600x600 cover art) + MusicBrainz,
 * scoring both candidates to prevent cross-entity cover/tracklist stitching.
 */
export async function resolveMusicBrainz(
  query: string,
  options?: {
    fetchFn?: typeof fetch;
    timeoutMs?: number;
    subType?: "album" | "song";
    creatorHint?: string;
  }
): Promise<ResolvedMusic | null> {
  const fetchFn = options?.fetchFn ?? fetch;
  const timeoutMs = options?.timeoutMs ?? 6000;
  const isExplicitSong =
    options?.subType === "song" || /\b(?:song|track|single)\b/i.test(query);
  const isExplicitVinyl = /\b(?:vinyl|lp)\b/i.test(query);
  const targetTypePath: ResolvedMusic["typePath"] = isExplicitSong
    ? "/media/music/song"
    : isExplicitVinyl && !options?.subType
    ? "/media/music/vinyl"
    : "/media/music/album";

  const cleanQuery =
    query.replace(/\b(?:vinyl|album|record|lp|cd|song|track)\b/gi, "").trim() ||
    query.trim();

  // Fetch iTunes high-res cover art & MusicBrainz candidates (recording for tracks, release for albums)
  const [itunesMeta, mbCandidate] = await Promise.all([
    fetchItunesMusicMetadata(cleanQuery, {
      artistHint: options?.creatorHint,
      subType: isExplicitSong ? "song" : "album",
      fetchFn,
      timeoutMs: Math.min(timeoutMs, 4500),
    }),
    (async () => {
      try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), timeoutMs);
        const mbSearchQuery = options?.creatorHint
          ? `${cleanQuery} AND artist:${options.creatorHint}`
          : cleanQuery;
        const mbEndpoint = isExplicitSong ? "recording" : "release";
        const mbUrl = `https://musicbrainz.org/ws/2/${mbEndpoint}/?query=${encodeURIComponent(
          mbSearchQuery
        )}&fmt=json&limit=5`;
        const res = await fetchFn(mbUrl, {
          signal: controller.signal,
          headers: { "User-Agent": "Curio/1.0 (https://curio.local; hello@curio.local)" },
        });
        clearTimeout(timer);
        if (res.ok) {
          const data = await res.json();
          const list: any[] = isExplicitSong
            ? Array.isArray(data?.recordings)
              ? data.recordings
              : []
            : Array.isArray(data?.releases)
            ? data.releases
            : [];
          if (list.length === 0) return null;

          let bestItem: any = null;
          let bestScore = -Infinity;
          for (let i = 0; i < list.length; i++) {
            const item = list[i];
            const itemTitle = item.title || "";
            const itemArtist = item["artist-credit"]?.[0]?.artist?.name || "";
            const s =
              scoreMusicCandidate(itemTitle, itemArtist, cleanQuery, options?.creatorHint) +
              (list.length - i) * 2;
            if (s > bestScore) {
              bestScore = s;
              bestItem = { ...item, _score: s, _isRecording: isExplicitSong };
            }
          }
          return bestItem;
        }
      } catch {
        // Ignore MusicBrainz network error
      }
      return null;
    })(),
  ]);

  const mbScore = mbCandidate?._score ?? -Infinity;
  const itunesScore = itunesMeta?.score ?? -Infinity;

  // Check whether iTunes and MusicBrainz resolved the SAME artist/title before merging
  const canMergeItunesAndMb = (() => {
    if (!mbCandidate?.title || !itunesMeta?.title) return false;
    const mbArtist = normalizeEntityString(
      mbCandidate["artist-credit"]?.[0]?.artist?.name || ""
    );
    const itArtist = normalizeEntityString(itunesMeta.artist || "");
    const mbTitle = normalizeEntityString(mbCandidate.title);
    const itTitle = normalizeEntityString(itunesMeta.title);
    const titleMatches =
      mbTitle === itTitle || mbTitle.includes(itTitle) || itTitle.includes(mbTitle);
    const artistMatches =
      !mbArtist ||
      !itArtist ||
      mbArtist === itArtist ||
      mbArtist.includes(itArtist) ||
      itArtist.includes(mbArtist) ||
      mbArtist
        .split(/\s+/)
        .some((t) => t.length > 2 && itArtist.includes(t));
    return titleMatches && artistMatches;
  })();

  if (mbCandidate && mbCandidate.title && (mbScore >= itunesScore || canMergeItunesAndMb)) {
    const title = stripMusicEditionNoise(mbCandidate.title, cleanQuery);
    const artist =
      mbCandidate["artist-credit"]?.[0]?.artist?.name ||
      (canMergeItunesAndMb ? itunesMeta?.artist : undefined) ||
      options?.creatorHint ||
      "Unknown Artist";
    const firstRecRelease = mbCandidate._isRecording ? mbCandidate.releases?.[0] : undefined;
    const dateStr = mbCandidate.date || mbCandidate["first-release-date"] || firstRecRelease?.date;
    const yearMatch = typeof dateStr === "string" ? dateStr.match(/\b(19\d\d|20\d\d)\b/) : null;
    const releaseYear = yearMatch
      ? parseInt(yearMatch[1], 10)
      : canMergeItunesAndMb
      ? itunesMeta?.releaseYear
      : undefined;
    const label = mbCandidate["label-info"]?.[0]?.label?.name || undefined;
    const mbid = mbCandidate.id;
    const isrc = Array.isArray(mbCandidate.isrcs) && mbCandidate.isrcs[0] ? String(mbCandidate.isrcs[0]) : undefined;
    const durationSec =
      typeof mbCandidate.length === "number" && mbCandidate.length > 0
        ? Math.round(mbCandidate.length / 1000)
        : canMergeItunesAndMb
        ? itunesMeta?.durationSec
        : undefined;
    const albumName =
      (mbCandidate._isRecording ? firstRecRelease?.title : undefined) ||
      (canMergeItunesAndMb ? itunesMeta?.album : undefined) ||
      (mbCandidate._isRecording ? undefined : title);

    const coverReleaseId = mbCandidate._isRecording ? firstRecRelease?.id : mbid;
    const coverUrl =
      (canMergeItunesAndMb ? itunesMeta?.coverUrl : undefined) ||
      (coverReleaseId ? `https://coverartarchive.org/release/${coverReleaseId}/front-500` : undefined);

    return {
      title,
      artist,
      releaseYear,
      coverUrl,
      ...(label ? { recordLabel: label } : {}),
      summary: `${isExplicitSong ? "Track" : "Album"} by ${artist}${
        releaseYear ? ` (${releaseYear})` : ""
      }`,
      typePath: targetTypePath,
      coreType: "MEDIA",
      canonicalExternalId: `musicbrainz:${mbid}`,
      canonicalUrl: `https://musicbrainz.org/${mbCandidate._isRecording ? "recording" : "release"}/${mbid}`,
      priceCents: null,
      coreStructuredData: {
        artist,
        ...(albumName ? { album: albumName } : {}),
        musicType: isExplicitSong ? "track" : "album",
        ...(releaseYear ? { releaseYear } : {}),
        ...(label ? { recordLabel: label } : {}),
        format: isExplicitSong ? "track" : "album",
        ...(durationSec ? { durationSec } : {}),
        ...(isrc ? { isrc } : {}),
        ...(canMergeItunesAndMb && itunesMeta?.genres ? { genres: itunesMeta.genres } : {}),
        ...(canMergeItunesAndMb && itunesMeta?.tracklist ? { tracklist: itunesMeta.tracklist } : {}),
        ...(canMergeItunesAndMb && itunesMeta?.trackCount ? { trackCount: itunesMeta.trackCount } : {}),
      },
    };
  }

  if (itunesMeta && (itunesMeta.title || itunesMeta.coverUrl)) {
    const rawItunesTitle = itunesMeta.title || cleanQuery;
    const title = stripMusicEditionNoise(rawItunesTitle, cleanQuery);
    const artist = itunesMeta.artist || options?.creatorHint || "Unknown Artist";
    const releaseYear = itunesMeta.releaseYear;
    return {
      title,
      artist,
      releaseYear,
      coverUrl: itunesMeta.coverUrl,
      summary: `${isExplicitSong ? "Track" : "Album"} by ${artist}${
        releaseYear ? ` (${releaseYear})` : ""
      }`,
      typePath: targetTypePath,
      coreType: "MEDIA",
      canonicalExternalId: `itunes:${normalizeEntityString(`${artist} ${title}`).replace(/\s+/g, "-")}`,
      canonicalUrl: itunesMeta.canonicalUrl || "",
      priceCents: null,
      coreStructuredData: {
        artist,
        ...(itunesMeta.album ? { album: itunesMeta.album } : isExplicitSong ? {} : { album: title }),
        musicType: isExplicitSong ? "track" : "album",
        ...(releaseYear ? { releaseYear } : {}),
        format: isExplicitSong ? "track" : "album",
        ...(itunesMeta.durationSec ? { durationSec: itunesMeta.durationSec } : {}),
        ...(itunesMeta.genres ? { genres: itunesMeta.genres } : {}),
        ...(itunesMeta.tracklist ? { tracklist: itunesMeta.tracklist } : {}),
        ...(itunesMeta.trackCount ? { trackCount: itunesMeta.trackCount } : {}),
      },
    };
  }

  // Graceful fallback for music queries (zero fabricated label/RPM/price/search-URL stubs)
  const fallbackArtist = options?.creatorHint || "";
  return {
    title: cleanQuery,
    artist: fallbackArtist,
    summary: `${isExplicitSong ? "Track" : "Album"}: ${cleanQuery}`,
    typePath: targetTypePath,
    coreType: "MEDIA",
    canonicalExternalId: `music:${cleanQuery.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`,
    canonicalUrl: "",
    priceCents: null,
    coreStructuredData: {
      artist: fallbackArtist,
      ...(isExplicitSong ? {} : { album: cleanQuery }),
      musicType: isExplicitSong ? "track" : "album",
      format: isExplicitSong ? "track" : "album",
    },
  };
}
