import type Database from "better-sqlite3";
import { captureV2Item } from "@/lib/v2/ingest/capture";

export interface SteamSyncOptions {
  steamId?: string;
  apiKey?: string;
  fetchFn?: typeof fetch;
}

export interface SteamSyncResult {
  syncedCount: number;
  createdCount: number;
  updatedCount: number;
  steamId: string;
}

export async function handleSyncSteamLibrary(
  db: Database.Database,
  userId: string,
  opts?: SteamSyncOptions
): Promise<SteamSyncResult> {
  const steamId = (opts?.steamId || process.env.STEAM_ID || "").trim();
  const apiKey = (opts?.apiKey || process.env.STEAM_API_KEY || "").trim();
  if (!steamId || !apiKey) {
    throw new Error("STEAM_CONFIG_MISSING: Steam sync requires STEAM_ID and STEAM_API_KEY.");
  }

  const fetchFn = opts?.fetchFn ?? fetch;
  const url = `https://api.steampowered.com/IPlayerService/GetOwnedGames/v0001/?key=${encodeURIComponent(
    apiKey
  )}&steamid=${encodeURIComponent(steamId)}&include_appinfo=1&include_played_free_games=1&format=json`;
  const res = await fetchFn(url, { headers: { Accept: "application/json" } });
  if (!res.ok) {
    throw new Error(`STEAM_API_ERROR: status ${res.status}`);
  }
  const json = (await res.json()) as { response?: { games?: any[] } };
  const games = Array.isArray(json?.response?.games) ? json.response.games : [];

  let createdCount = 0;
  let updatedCount = 0;

  for (const g of games) {
    const appId = String(g?.appid ?? "").trim();
    const name = String(g?.name ?? "").trim();
    if (!appId || !name) continue;

    const hoursPlayed =
      typeof g?.playtime_forever === "number" && g.playtime_forever > 0
        ? Math.round((g.playtime_forever / 60) * 10) / 10
        : 0;
    const consumptionState = hoursPlayed > 0 ? "in_progress" : "queued";
    const heroImageUrl = `https://shared.cloudflare.steamstatic.com/store_item_assets/steam/apps/${appId}/header.jpg`;

    const captured = await captureV2Item(db, {
      ownerId: userId,
      channel: "sync",
      sourceSystem: "steam",
      externalId: `steam:${appId}`,
      kind: "game",
      subtype: "videogame",
      silhouette: "videogame",
      title: name,
      primaryDomain: "gaming",
      heroImageUrl,
      canonicalUrl: `https://store.steampowered.com/app/${appId}/`,
      stance: "owned",
      consumptionState,
      facets: {
        platforms: ["PC"],
      },
      privateState: {
        ownedPlatform: "Steam",
        hoursPlayed,
      },
      tags: ["game", "steam"],
      identifiers: [{ namespace: "steam_appid", value: appId, confidence: 0.99 }],
    });
    if (captured.action === "created") createdCount++;
    else updatedCount++;
  }

  return {
    syncedCount: createdCount + updatedCount,
    createdCount,
    updatedCount,
    steamId,
  };
}
