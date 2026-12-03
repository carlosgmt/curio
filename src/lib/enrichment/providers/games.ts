import type { UniversalClipPayload } from "@/lib/clip/protocol";

export interface ResolvedGame {
  title: string;
  developer?: string;
  publisher?: string;
  releaseYear?: number;
  platforms?: string[];
  genres?: string[];
  multiplayer?: boolean;
  estimatedHoursMain?: number;
  metacriticScore?: number;
  series?: string;
  heroImageUrl?: string | null;
  summary?: string;
  typePath: "/media/videogame";
  coreType: "VIDEOGAME";
  canonicalExternalId: string;
  canonicalUrl: string;
  steamAppId?: string;
  rawgId?: string;
  wikidataQid?: string;
}

const GAME_HOSTS_RE =
  /(?:^|\.)(?:store\.steampowered\.com|steamcommunity\.com|backloggd\.com|howlongtobeat\.com|igdb\.com|rawg\.io|gog\.com|dekudeals\.com)$/i;

export function isGameHost(url: string): boolean {
  try {
    const hostname = new URL(url).hostname.toLowerCase();
    return GAME_HOSTS_RE.test(hostname);
  } catch {
    return false;
  }
}

export function extractSteamAppId(url: string): string | undefined {
  const m = url.match(/store\.steampowered\.com\/app\/(\d+)/i);
  return m?.[1];
}

export function extractGameFromClip(clip: UniversalClipPayload): {
  title?: string;
  steamAppId?: string;
  platforms?: string[];
  developer?: string;
  releaseYear?: number;
} {
  const steamAppId = extractSteamAppId(clip.url);
  const text = `${clip.name || ""} ${clip.description || ""}`;
  const yearMatch = text.match(/\b(19[89]\d|20[0-2]\d)\b/);
  const platforms: string[] = [];
  if (steamAppId || /\bsteam\b|\bpc\b|\bwindows\b/i.test(text)) platforms.push("PC");
  if (/\bnintendo\s+switch\b|\bswitch\b/i.test(text)) platforms.push("Nintendo Switch");
  if (/\bps5\b|\bplaystation\b/i.test(text)) platforms.push("PlayStation");
  if (/\bxbox\b/i.test(text)) platforms.push("Xbox");
  if (/\bmac(?:os)?\b/i.test(text)) platforms.push("macOS");

  return {
    title: clip.name?.replace(/\s+on\s+Steam$/i, "").trim() || undefined,
    steamAppId,
    platforms: platforms.length > 0 ? Array.from(new Set(platforms)) : undefined,
    developer: clip.brand?.trim() || undefined,
    releaseYear: yearMatch ? parseInt(yearMatch[1], 10) : undefined,
  };
}

async function resolveFromSteam(
  query: string,
  opts: { appIdHint?: string; fetchFn: typeof fetch; signal: AbortSignal }
): Promise<ResolvedGame | null> {
  let appId = opts.appIdHint;
  if (!appId) {
    const searchUrl = `https://store.steampowered.com/api/storesearch/?term=${encodeURIComponent(
      query
    )}&l=english&cc=US`;
    const searchRes = await opts.fetchFn(searchUrl, { signal: opts.signal });
    if (searchRes.ok) {
      const searchJson = await searchRes.json();
      const first = Array.isArray(searchJson?.items) ? searchJson.items[0] : null;
      if (first?.id) appId = String(first.id);
    }
  }
  if (!appId) return null;

  const detailsUrl = `https://store.steampowered.com/api/appdetails?appids=${encodeURIComponent(
    appId
  )}&l=english`;
  const detailsRes = await opts.fetchFn(detailsUrl, { signal: opts.signal });
  if (!detailsRes.ok) return null;
  const detailsJson = await detailsRes.json();
  const entry = detailsJson?.[appId];
  if (!entry?.success || !entry?.data?.name) return null;

  const d = entry.data;
  const platforms: string[] = [];
  if (d.platforms?.windows) platforms.push("PC");
  if (d.platforms?.mac) platforms.push("macOS");
  if (d.platforms?.linux) platforms.push("Linux");

  const genres = Array.isArray(d.genres)
    ? d.genres.map((g: any) => String(g?.description || "")).filter(Boolean)
    : undefined;
  const categories = Array.isArray(d.categories)
    ? d.categories.map((c: any) => String(c?.description || "").toLowerCase())
    : [];
  const multiplayer = categories.some(
    (c: string) => c.includes("multi-player") || c.includes("co-op") || c.includes("pvp")
  );
  const yearMatch = String(d.release_date?.date || "").match(/\b(19[89]\d|20[0-2]\d)\b/);
  const releaseYear = yearMatch ? parseInt(yearMatch[1], 10) : undefined;
  const developer = Array.isArray(d.developers) && d.developers[0] ? String(d.developers[0]) : undefined;
  const publisher = Array.isArray(d.publishers) && d.publishers[0] ? String(d.publishers[0]) : undefined;
  const metacriticScore =
    typeof d.metacritic?.score === "number" ? Math.round(d.metacritic.score) : undefined;

  return {
    title: String(d.name),
    developer,
    publisher,
    releaseYear,
    platforms: platforms.length > 0 ? platforms : undefined,
    genres: genres && genres.length > 0 ? genres : undefined,
    multiplayer: categories.length > 0 ? multiplayer : undefined,
    metacriticScore,
    heroImageUrl: d.header_image || null,
    summary: d.short_description ? String(d.short_description) : undefined,
    typePath: "/media/videogame",
    coreType: "VIDEOGAME",
    canonicalExternalId: `steam:${appId}`,
    canonicalUrl: `https://store.steampowered.com/app/${appId}/`,
    steamAppId: appId,
  };
}

async function resolveFromRawg(
  query: string,
  opts: { apiKey?: string; fetchFn: typeof fetch; signal: AbortSignal }
): Promise<ResolvedGame | null> {
  const apiKey = opts.apiKey || process.env.RAWG_API_KEY;
  if (!apiKey) return null;

  const url = `https://api.rawg.io/api/games?key=${encodeURIComponent(
    apiKey
  )}&search=${encodeURIComponent(query)}&page_size=3`;
  const res = await opts.fetchFn(url, { signal: opts.signal });
  if (!res.ok) return null;
  const data = await res.json();
  const hit = Array.isArray(data?.results) ? data.results[0] : null;
  if (!hit?.name) return null;

  const platforms = Array.isArray(hit.platforms)
    ? hit.platforms
        .map((p: any) => String(p?.platform?.name || ""))
        .filter(Boolean)
    : undefined;
  const genres = Array.isArray(hit.genres)
    ? hit.genres.map((g: any) => String(g?.name || "")).filter(Boolean)
    : undefined;
  const yearMatch = String(hit.released || "").match(/\b(19[89]\d|20[0-2]\d)\b/);

  return {
    title: String(hit.name),
    releaseYear: yearMatch ? parseInt(yearMatch[1], 10) : undefined,
    platforms: platforms && platforms.length > 0 ? platforms : undefined,
    genres: genres && genres.length > 0 ? genres : undefined,
    estimatedHoursMain: typeof hit.playtime === "number" && hit.playtime > 0 ? hit.playtime : undefined,
    metacriticScore: typeof hit.metacritic === "number" ? hit.metacritic : undefined,
    heroImageUrl: hit.background_image || null,
    typePath: "/media/videogame",
    coreType: "VIDEOGAME",
    canonicalExternalId: `rawg:${hit.id}`,
    canonicalUrl: hit.slug ? `https://rawg.io/games/${hit.slug}` : "",
    rawgId: String(hit.id),
  };
}

/**
 * Resolves a video game via keyless Steam Store API, optional RAWG API key, or Wikipedia/Wikidata.
 */
export async function resolveGame(
  queryOrUrl: string,
  options?: {
    fetchFn?: typeof fetch;
    timeoutMs?: number;
    rawgApiKey?: string;
    steamAppIdHint?: string;
  }
): Promise<ResolvedGame | null> {
  const fetchFn = options?.fetchFn ?? fetch;
  const timeoutMs = options?.timeoutMs ?? 6000;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const appIdHint = options?.steamAppIdHint || extractSteamAppId(queryOrUrl);
  const cleanTitle = queryOrUrl.startsWith("http")
    ? queryOrUrl.replace(/https?:\/\/[^/]+\//i, "").replace(/[-_/]+/g, " ").trim()
    : queryOrUrl.trim();

  try {
    const steam = await resolveFromSteam(cleanTitle, {
      appIdHint,
      fetchFn,
      signal: controller.signal,
    }).catch(() => null);
    if (steam) return steam;

    const rawg = await resolveFromRawg(cleanTitle, {
      apiKey: options?.rawgApiKey,
      fetchFn,
      signal: controller.signal,
    }).catch(() => null);
    if (rawg) return rawg;

    const wikiRes = await fetchFn(
      `https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(
        cleanTitle.replace(/\s+/g, "_")
      )}`,
      { signal: controller.signal, headers: { Accept: "application/json" } }
    ).catch(() => null);
    if (wikiRes && wikiRes.ok) {
      const w = await wikiRes.json();
      if (w?.title && w?.type !== "disambiguation") {
        const qid = typeof w.wikibase_item === "string" ? w.wikibase_item : undefined;
        const yearMatch = String(w.extract || w.description || "").match(/\b(19[89]\d|20[0-2]\d)\b/);
        return {
          title: String(w.title),
          releaseYear: yearMatch ? parseInt(yearMatch[1], 10) : undefined,
          heroImageUrl: w.originalimage?.source || w.thumbnail?.source || null,
          summary: w.extract ? String(w.extract) : undefined,
          typePath: "/media/videogame",
          coreType: "VIDEOGAME",
          canonicalExternalId: qid ? `wikidata:${qid}` : `wiki:${cleanTitle}`,
          canonicalUrl: w.content_urls?.desktop?.page || "",
          wikidataQid: qid,
        };
      }
    }
  } finally {
    clearTimeout(timer);
  }
  return null;
}
