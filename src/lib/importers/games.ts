import type { ConsumptionState } from "@/db/v2/facets";
import { parseCSV } from "./csvParser";

export interface ImportedGame {
  source: "backloggd" | "hltb";
  coreType: "VIDEOGAME";
  typePath: "/media/videogame";
  title: string;
  platforms?: string[];
  ownedPlatform?: string;
  genres?: string[];
  releaseYear?: number;
  consumptionState?: ConsumptionState;
  rating10?: number;
  hoursPlayed?: number;
  estimatedHoursMain?: number;
  review?: string;
  canonicalUrl?: string;
  canonicalExternalId: string;
  tags: string[];
}

function mapGameStatus(raw?: string): ConsumptionState | undefined {
  const s = (raw || "").toLowerCase().trim();
  if (!s) return undefined;
  if (/(completed|beaten|finished|played|100%)/.test(s)) return "consumed";
  if (/(playing|current|in progress)/.test(s)) return "in_progress";
  if (/(backlog|wishlist|queued|to play|want|dropped|retired|abandoned)/.test(s)) return "queued";
  return undefined;
}

function parseHours(raw?: string): number | undefined {
  if (!raw || !raw.trim()) return undefined;
  const cleaned = raw.trim().toLowerCase();
  const minsMatch = cleaned.match(/^(\d+(?:\.\d+)?)\s*m/);
  if (minsMatch) return Math.round((parseFloat(minsMatch[1]) / 60) * 10) / 10;
  const n = parseFloat(cleaned.replace(/[^0-9.]/g, ""));
  return Number.isFinite(n) && n > 0 ? Math.round(n * 10) / 10 : undefined;
}

/**
 * Parses Backloggd CSV exports (`Title`, `Platforms`, `Status`, `Rating`, `Review`, `Hours Played`).
 */
export function parseBackloggdCSV(csvText: string): ImportedGame[] {
  const rows = parseCSV(csvText);
  if (rows.length === 0) return [];

  const games: ImportedGame[] = [];
  for (const row of rows) {
    const title = (row["Title"] || row["Game"] || row["Name"] || "").trim();
    if (!title) continue;

    const platformsRaw = (row["Platforms"] || row["Platform"] || "").trim();
    const platforms = platformsRaw
      ? platformsRaw
          .split(/[,;/]+/)
          .map((p) => p.trim())
          .filter(Boolean)
      : undefined;
    const ownedPlatform = (row["Played Platform"] || row["Owned Platform"] || platforms?.[0] || "").trim() || undefined;
    const genresRaw = (row["Genres"] || row["Genre"] || "").trim();
    const genres = genresRaw
      ? genresRaw
          .split(/[,;/]+/)
          .map((g) => g.trim())
          .filter(Boolean)
      : undefined;

    const rawRating = parseFloat(row["Rating"] || row["My Rating"] || "");
    const rating10 =
      Number.isFinite(rawRating) && rawRating > 0
        ? rawRating <= 5
          ? Math.round(rawRating * 2 * 10) / 10
          : Math.round(Math.min(10, rawRating) * 10) / 10
        : undefined;

    const yearMatch = (row["Release Date"] || row["Year"] || "").match(/\b(19[89]\d|20[0-2]\d)\b/);
    const releaseYear = yearMatch ? parseInt(yearMatch[1], 10) : undefined;
    const slug = title.toLowerCase().replace(/[^a-z0-9]+/g, "-");

    games.push({
      source: "backloggd",
      coreType: "VIDEOGAME",
      typePath: "/media/videogame",
      title,
      platforms,
      ownedPlatform,
      genres,
      releaseYear,
      consumptionState: mapGameStatus(row["Status"] || row["List"] || row["Play Status"]),
      rating10,
      hoursPlayed: parseHours(row["Hours Played"] || row["Time Played"]),
      review: (row["Review"] || row["Notes"] || "").trim() || undefined,
      canonicalUrl: (row["URL"] || row["Backloggd URI"] || "").trim() || undefined,
      canonicalExternalId: `backloggd:${slug}`,
      tags: ["game", "backloggd", ...(platforms?.slice(0, 2).map((p) => p.toLowerCase()) || [])],
    });
  }
  return games;
}

/**
 * Parses HowLongToBeat CSV exports (`Game`, `Platform`, `Main Story`, `Completionist`, `Status`, `Playtime`).
 */
export function parseHltbCSV(csvText: string): ImportedGame[] {
  const rows = parseCSV(csvText);
  if (rows.length === 0) return [];

  const games: ImportedGame[] = [];
  for (const row of rows) {
    const title = (row["Game"] || row["Title"] || "").trim();
    if (!title) continue;

    const platform = (row["Platform"] || "").trim() || undefined;
    const rawScore = parseFloat(row["Review"] || row["Score"] || "");
    const rating10 =
      Number.isFinite(rawScore) && rawScore > 0
        ? rawScore > 10
          ? Math.round((rawScore / 10) * 10) / 10
          : Math.round(rawScore * 10) / 10
        : undefined;
    const slug = title.toLowerCase().replace(/[^a-z0-9]+/g, "-");

    games.push({
      source: "hltb",
      coreType: "VIDEOGAME",
      typePath: "/media/videogame",
      title,
      platforms: platform ? [platform] : undefined,
      ownedPlatform: platform,
      consumptionState: mapGameStatus(row["Status"] || row["Lists"]),
      rating10,
      hoursPlayed: parseHours(row["Playtime"] || row["Your Time"]),
      estimatedHoursMain: parseHours(row["Main Story"] || row["Main"]),
      canonicalExternalId: `hltb:${slug}`,
      tags: ["game", "hltb"],
    });
  }
  return games;
}
