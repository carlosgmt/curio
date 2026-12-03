import type Database from "better-sqlite3";
import { captureV2Item } from "@/lib/v2/ingest/capture";

export interface DiscogsSyncOptions {
  username?: string;
  token?: string;
  maxPages?: number;
  fetchFn?: typeof fetch;
}

export interface DiscogsSyncResult {
  syncedCount: number;
  createdCount: number;
  updatedCount: number;
  username: string;
}

export async function handleSyncDiscogsCollection(
  db: Database.Database,
  userId: string,
  opts?: DiscogsSyncOptions
): Promise<DiscogsSyncResult> {
  const username = (opts?.username || process.env.DISCOGS_USERNAME || "").trim();
  const token = (opts?.token || process.env.DISCOGS_TOKEN || "").trim();
  if (!username) {
    throw new Error("DISCOGS_CONFIG_MISSING: Dispatches require username or DISCOGS_USERNAME.");
  }

  const fetchFn = opts?.fetchFn ?? fetch;
  const maxPages = opts?.maxPages ?? 3;
  let createdCount = 0;
  let updatedCount = 0;

  const headers: Record<string, string> = {
    "User-Agent": "Curio/3.2 (https://curio.local; discogs-sync)",
    Accept: "application/json",
  };
  if (token) {
    headers.Authorization = `Discogs token=${token}`;
  }

  for (let page = 1; page <= maxPages; page++) {
    const url = `https://api.discogs.com/users/${encodeURIComponent(
      username
    )}/collection/folders/0/releases?per_page=50&page=${page}`;
    const res = await fetchFn(url, { headers });
    if (!res.ok) {
      throw new Error(`DISCOGS_API_ERROR: status ${res.status}`);
    }
    const json = (await res.json()) as {
      pagination?: { pages?: number };
      releases?: any[];
    };
    const releases = Array.isArray(json?.releases) ? json.releases : [];
    for (const rel of releases) {
      const basic = rel?.basic_information ?? rel ?? {};
      const releaseId = String(basic.id ?? rel.id ?? "").trim();
      const title = String(basic.title ?? "").trim();
      if (!releaseId || !title) continue;

      const artists = Array.isArray(basic.artists)
        ? basic.artists.map((a: any) => String(a?.name || "").replace(/\s*\(\d+\)$/, "").trim()).filter(Boolean)
        : [];
      const brandOrCreator = artists[0] || null;
      const year = typeof basic.year === "number" && basic.year > 1900 ? basic.year : null;
      const genres = [
        ...(Array.isArray(basic.genres) ? basic.genres.map(String) : []),
        ...(Array.isArray(basic.styles) ? basic.styles.map(String) : []),
      ].filter(Boolean);
      const firstLabel = Array.isArray(basic.labels) ? basic.labels[0] : null;
      const firstFormat = Array.isArray(basic.formats) ? basic.formats[0] : null;
      const formatStr = firstFormat
        ? [firstFormat.name, ...(Array.isArray(firstFormat.descriptions) ? firstFormat.descriptions : [])]
            .filter(Boolean)
            .join(" · ")
        : "Vinyl";

      const result = await captureV2Item(db, {
        ownerId: userId,
        channel: "sync",
        sourceSystem: "discogs",
        externalId: `discogs:${releaseId}`,
        kind: "music",
        subtype: "album",
        silhouette: "vinyl",
        title,
        brandOrCreator,
        year,
        primaryDomain: "music",
        heroImageUrl: basic.cover_image || basic.thumb || null,
        canonicalUrl: `https://www.discogs.com/release/${releaseId}`,
        stance: "owned",
        acquiredAt: typeof rel?.date_added === "string" ? rel.date_added.slice(0, 10) : null,
        facets: {
          musicType: "album",
          ...(genres.length > 0 ? { genres } : {}),
          ...(firstLabel?.name ? { label: String(firstLabel.name) } : {}),
          ...(firstLabel?.catno ? { catalogNo: String(firstLabel.catno) } : {}),
          format: formatStr,
        },
        tags: ["music", "vinyl", "discogs", ...genres.slice(0, 3).map((g) => g.toLowerCase())],
        identifiers: [{ namespace: "discogs_release_id", value: releaseId, confidence: 0.99 }],
      });
      if (result.action === "created") createdCount++;
      else updatedCount++;
    }

    const totalPages = json?.pagination?.pages ?? 1;
    if (page >= totalPages) break;
  }

  return {
    syncedCount: createdCount + updatedCount,
    createdCount,
    updatedCount,
    username,
  };
}
