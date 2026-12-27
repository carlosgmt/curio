export type CellarSortMode =
  | "aging"
  | "drank_desc"
  | "drank_asc"
  | "quality"
  | "vintage"
  | "stock"
  | "title"
  | "recent";

const COUNTRY_ALIASES: Record<string, string> = {
  "españa": "Spain",
  espana: "Spain",
  suiza: "Switzerland",
  schweiz: "Switzerland",
  suisse: "Switzerland",
  francia: "France",
  italia: "Italy",
};

const ISO_DATE_PREFIX_RE = /^\d{4}-\d{2}-\d{2}/;

export function normalizeCountryLabel(country?: string | null): string | null {
  const trimmed = (country ?? "").trim();
  if (!trimmed) return null;
  const alias = COUNTRY_ALIASES[trimmed.toLowerCase()];
  return alias ?? trimmed;
}

export function getLatestDrankDate(
  events: Array<{ type: string; date: string }> | null | undefined
): string | null {
  if (!Array.isArray(events) || events.length === 0) return null;
  let latestDrank: string | null = null;
  let latestAny: string | null = null;

  for (const ev of events) {
    if (!ev || typeof ev.date !== "string") continue;
    const raw = ev.date.trim();
    if (!ISO_DATE_PREFIX_RE.test(raw)) continue;
    const iso = raw.slice(0, 10);
    if (ev.type === "drank") {
      if (!latestDrank || iso > latestDrank) latestDrank = iso;
    }
    if (!latestAny || iso > latestAny) latestAny = iso;
  }

  return latestDrank ?? latestAny;
}

export function getCanonicalQualityRank(tier?: string | null): number {
  const s = (tier ?? "").trim().toLowerCase();
  if (!s) return 9;
  if (s.includes("collector")) return 1;
  if (s.includes("prestige")) return 2;
  if (s.includes("outstanding")) return 3;
  if (s.includes("premium")) return 4;
  if (s.includes("good to very good")) return 6;
  if (s.includes("very good")) return 5;
  if (s === "good" || s.startsWith("good ")) return 7;
  if (s.includes("everyday")) return 8;
  return 9;
}

const TIER_EQUIVALENT_SCORES = [0, 96, 94, 92, 90, 88, 86, 84, 81] as const;

export function computeGlobalQualityScore(wine: {
  globalScore?: number | null;
  vivinoRating?: number | null;
  qualityTier?: string | null;
}): number | null {
  if (
    typeof wine.globalScore === "number" &&
    Number.isFinite(wine.globalScore) &&
    wine.globalScore > 0
  ) {
    return wine.globalScore;
  }
  if (
    typeof wine.vivinoRating === "number" &&
    Number.isFinite(wine.vivinoRating) &&
    wine.vivinoRating > 0
  ) {
    return Math.round((60 + wine.vivinoRating * 8) * 10) / 10;
  }
  const rank = getCanonicalQualityRank(wine.qualityTier);
  if (rank >= 1 && rank <= 8) {
    return TIER_EQUIVALENT_SCORES[rank];
  }
  return null;
}

export interface SortableCellarWine {
  title: string;
  vintage: number | null;
  bottleQty: number;
  agingClass: string | null;
  qualityTier: string | null;
  globalScore?: number | null;
  vivinoRating?: number | null;
  lastDrankDate?: string | null;
  cellarEvents?: Array<{ type: string; date: string }>;
  createdAt: string;
}

const AGING_SORT_RANK: Record<string, number> = {
  improve: 0,
  peak: 1,
  fresh: 2,
};

export function compareCellarWines(
  a: SortableCellarWine,
  b: SortableCellarWine,
  sortBy: CellarSortMode
): number {
  if (sortBy === "drank_desc" || sortBy === "drank_asc") {
    const aDate = a.lastDrankDate ?? getLatestDrankDate(a.cellarEvents);
    const bDate = b.lastDrankDate ?? getLatestDrankDate(b.cellarEvents);
    if (aDate && bDate) {
      const cmp =
        sortBy === "drank_desc"
          ? bDate.localeCompare(aDate)
          : aDate.localeCompare(bDate);
      if (cmp !== 0) return cmp;
    } else if (aDate && !bDate) {
      return -1;
    } else if (!aDate && bDate) {
      return 1;
    }
    return a.title.localeCompare(b.title);
  }

  if (sortBy === "quality") {
    const aScore = computeGlobalQualityScore(a);
    const bScore = computeGlobalQualityScore(b);
    if (aScore !== null && bScore !== null) {
      if (bScore !== aScore) return bScore - aScore;
    } else if (aScore !== null && bScore === null) {
      return -1;
    } else if (aScore === null && bScore !== null) {
      return 1;
    }
    const rankDiff =
      getCanonicalQualityRank(a.qualityTier) - getCanonicalQualityRank(b.qualityTier);
    if (rankDiff !== 0) return rankDiff;
    const vivDiff = (b.vivinoRating ?? -1) - (a.vivinoRating ?? -1);
    if (vivDiff !== 0) return vivDiff;
    return a.title.localeCompare(b.title);
  }

  if (sortBy === "stock") {
    return b.bottleQty - a.bottleQty || a.title.localeCompare(b.title);
  }
  if (sortBy === "vintage") {
    return (a.vintage ?? 9999) - (b.vintage ?? 9999) || a.title.localeCompare(b.title);
  }
  if (sortBy === "title") {
    return a.title.localeCompare(b.title);
  }
  if (sortBy === "recent") {
    return b.createdAt.localeCompare(a.createdAt);
  }

  const stockDiff = (b.bottleQty > 0 ? 1 : 0) - (a.bottleQty > 0 ? 1 : 0);
  if (stockDiff !== 0) return stockDiff;
  return (
    (AGING_SORT_RANK[a.agingClass ?? "fresh"] ?? 9) -
      (AGING_SORT_RANK[b.agingClass ?? "fresh"] ?? 9) ||
    a.title.localeCompare(b.title)
  );
}
