import crypto from "crypto";
import type Database from "better-sqlite3";
import { z } from "zod";
import { validateFacetsForKind } from "@/db/v2/facets";
import type { V2ItemRow } from "@/db/v2/visibility";
import {
  addItemToCollection,
  createCollection,
  refreshOwnerCollectionCounts,
} from "@/lib/v2/collections/service";
import { createEdge } from "@/lib/v2/edges/service";
import { upsertIdentifiers } from "@/lib/v2/ingest/resolver";
import {
  archiveItem,
  createItem,
  getItemDetails,
  updateItem,
  type V2ItemDetails,
} from "@/lib/v2/items/service";
import { toLegacyCardProjectionFromDetails } from "@/lib/v2/projection/legacyCard";
import type { CardData } from "@/components/cards/PolymorphicCard";
import {
  compareCellarWines,
  getLatestDrankDate,
  normalizeCountryLabel,
  type CellarSortMode,
} from "@/lib/cellar/cellarUtils";
import type { HandlerResponse } from "./items";

export type WineAgingClass = "improve" | "peak" | "fresh";

export interface CellarEvent {
  id: string;
  type: "drank" | "gifted";
  date: string;
  note?: string;
  score?: number;
  recipient?: string;
  recipeSlug?: string;
  recipeTitle?: string;
  actor?: string;
  createdAt?: string;
}

export interface CellarWineView {
  id: string;
  title: string;
  winery: string | null;
  vintage: number | null;
  country: string | null;
  region: string | null;
  appellation: string | null;
  varietals: string[];
  colorStyle: string | null;
  qualityTier: string | null;
  globalScore: number | null;
  vivinoRating: number | null;
  qualitySource: string | null;
  labelImageUrl: string | null;
  lastDrankDate: string | null;
  agingClass: WineAgingClass | null;
  peakWindow: string | null;
  agingNote: string | null;
  drinkingWindowNote: string | null;
  servingTempLabel: string | null;
  servingTempC: number | null;
  decantingMinutes: number | null;
  tastingNotes: string[];
  cellarPairings: string[];
  bottleQty: number;
  bottleFormatMl: number;
  cellarLocation: string | null;
  stance: string;
  consumptionState: string | null;
  imageUrl: string | null;
  tags: string[];
  cellarEvents: CellarEvent[];
  tastingLogs: Array<{ date: string; note: string; score?: number }>;
  createdAt: string;
  updatedAt: string;
  card: CardData;
}

export interface SafeInternalWine {
  id: string;
  title: string;
  winery: string | null;
  vintage: number | null;
  country: string | null;
  region: string | null;
  appellation: string | null;
  varietals: string[];
  colorStyle: string | null;
  qualityTier: string | null;
  globalScore: number | null;
  vivinoRating: number | null;
  qualitySource: string | null;
  lastDrankDate: string | null;
  agingClass: WineAgingClass | null;
  peakWindow: string | null;
  agingNote: string | null;
  drinkingWindowNote: string | null;
  servingTempLabel: string | null;
  decantingMinutes: number | null;
  tastingNotes: string[];
  cellarPairings: string[];
  bottleQty: number;
  bottleFormatMl: number;
  cellarLocation: string | null;
  stance: string;
  imageUrl: string | null;
  cellarEvents: CellarEvent[];
  tags: string[];
  createdAt: string;
  updatedAt: string;
}

export interface CellarStats {
  totalLabels: number;
  totalBottles: number;
  inStockLabels: number;
  emptyLabels: number;
  improveCount: number;
  peakCount: number;
  freshCount: number;
  drankCount: number;
  giftedCount: number;
  countriesCount: number;
}

const VALID_COLOR_STYLES = new Set([
  "red",
  "white",
  "rose",
  "sparkling",
  "orange",
  "fortified",
  "dessert",
]);

function safeJsonParse<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function normalizeColorStyle(raw?: string | null):
  | "red"
  | "white"
  | "rose"
  | "sparkling"
  | "orange"
  | "fortified"
  | "dessert"
  | undefined {
  if (!raw) return undefined;
  const s = raw.trim().toLowerCase();
  if (VALID_COLOR_STYLES.has(s)) {
    return s as "red" | "white" | "rose" | "sparkling" | "orange" | "fortified" | "dessert";
  }
  if (s.includes("spark") || s.includes("champ") || s.includes("prosec") || s.includes("cava")) {
    return "sparkling";
  }
  if (s.includes("sweet") || s.includes("dulce") || s.includes("dessert")) return "dessert";
  if (s.includes("ros")) return "rose";
  if (s.includes("white") || s.includes("blanc") || s.includes("blanco")) return "white";
  if (s.includes("red") || s.includes("tinto") || s.includes("rouge")) return "red";
  if (s.includes("fortif")) return "fortified";
  if (s.includes("orange")) return "orange";
  return undefined;
}

export function slugifyWineKey(input: string): string {
  return input
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 96);
}

function isIncludedInCellar(
  row: V2ItemRow,
  facets: Record<string, unknown>,
  privateState: Record<string, unknown>,
  tags: string[]
): boolean {
  if (row.kind !== "wine" || row.archived_at !== null) return false;
  if (row.stance === "owned") return true;
  if (typeof privateState.bottleQty === "number" && privateState.bottleQty > 0) return true;
  if (Array.isArray(privateState.cellarEvents) && privateState.cellarEvents.length > 0) return true;
  if (facets.agingClass || facets.winery || facets.peakWindow) return true;
  if (tags.some((t) => t === "cellar" || t === "wine-cellar")) return true;
  return false;
}

export function buildCellarWineView(details: V2ItemDetails): CellarWineView {
  const { item } = details;
  const facets = safeJsonParse<Record<string, unknown>>(item.facets_json, {});
  const privateState = safeJsonParse<Record<string, unknown>>(item.private_state_json, {});
  const card = toLegacyCardProjectionFromDetails(details);

  const bottleQty =
    typeof privateState.bottleQty === "number" && Number.isFinite(privateState.bottleQty)
      ? Math.max(0, Math.round(privateState.bottleQty))
      : 0;
  const bottleFormatMl =
    typeof privateState.bottleFormatMl === "number" && privateState.bottleFormatMl > 0
      ? Math.round(privateState.bottleFormatMl)
      : 750;

  const agingClass =
    facets.agingClass === "improve" ||
    facets.agingClass === "peak" ||
    facets.agingClass === "fresh"
      ? facets.agingClass
      : null;

  const cellarEvents: CellarEvent[] = Array.isArray(privateState.cellarEvents)
    ? privateState.cellarEvents.filter(
        (e: any): e is CellarEvent =>
          Boolean(e && typeof e.id === "string" && (e.type === "drank" || e.type === "gifted") && typeof e.date === "string")
      )
    : [];

  const tastingLogs = Array.isArray(privateState.tastingLogs)
    ? privateState.tastingLogs.filter(
        (l: any): l is { date: string; note: string; score?: number } =>
          Boolean(l && typeof l.date === "string" && typeof l.note === "string")
      )
    : [];

  const servingTempC =
    typeof facets.servingTempC === "number" && Number.isFinite(facets.servingTempC)
      ? facets.servingTempC
      : null;
  const servingTempLabel =
    typeof facets.servingTempLabel === "string" && facets.servingTempLabel.trim()
      ? facets.servingTempLabel.trim()
      : servingTempC !== null
        ? `${servingTempC}°C`
        : null;

  const peakWindow =
    typeof facets.peakWindow === "string" && facets.peakWindow.trim()
      ? facets.peakWindow.trim()
      : facets.drinkingWindowFrom || facets.drinkingWindowTo
        ? [facets.drinkingWindowFrom, facets.drinkingWindowTo].filter(Boolean).join("–")
        : null;

  return {
    id: item.id,
    title: item.title,
    winery:
      typeof facets.winery === "string" && facets.winery.trim()
        ? facets.winery.trim()
        : item.brand_or_creator ?? null,
    vintage: item.year ?? null,
    country: normalizeCountryLabel(typeof facets.country === "string" ? facets.country : null),
    region: typeof facets.region === "string" ? facets.region : null,
    appellation: typeof facets.appellation === "string" ? facets.appellation : null,
    varietals: Array.isArray(facets.varietals)
      ? facets.varietals.filter((v): v is string => typeof v === "string" && v.trim().length > 0)
      : [],
    colorStyle: typeof facets.colorStyle === "string" ? facets.colorStyle : null,
    qualityTier: typeof facets.qualityTier === "string" ? facets.qualityTier : null,
    globalScore:
      typeof facets.globalScore === "number" && Number.isFinite(facets.globalScore)
        ? facets.globalScore
        : null,
    vivinoRating:
      typeof facets.vivinoRating === "number" && Number.isFinite(facets.vivinoRating)
        ? facets.vivinoRating
        : null,
    qualitySource: typeof facets.qualitySource === "string" ? facets.qualitySource : null,
    labelImageUrl: typeof facets.labelImageUrl === "string" ? facets.labelImageUrl : null,
    lastDrankDate: getLatestDrankDate(cellarEvents),
    agingClass,
    peakWindow,
    agingNote: typeof facets.agingNote === "string" ? facets.agingNote : null,
    drinkingWindowNote:
      typeof facets.drinkingWindowNote === "string" ? facets.drinkingWindowNote : null,
    servingTempLabel,
    servingTempC,
    decantingMinutes:
      typeof facets.decantingMinutes === "number" ? facets.decantingMinutes : null,
    tastingNotes: Array.isArray(facets.tastingNotes)
      ? facets.tastingNotes.filter((n): n is string => typeof n === "string" && n.trim().length > 0)
      : [],
    cellarPairings: Array.isArray(facets.cellarPairings)
      ? facets.cellarPairings.filter((p): p is string => typeof p === "string" && p.trim().length > 0)
      : [],
    bottleQty,
    bottleFormatMl,
    cellarLocation:
      typeof privateState.cellarLocation === "string" && privateState.cellarLocation.trim()
        ? privateState.cellarLocation.trim()
        : null,
    stance: item.stance,
    consumptionState: item.consumption_state,
    imageUrl: item.hero_image_url,
    tags: details.tags.map((t) => t.tag),
    cellarEvents,
    tastingLogs,
    createdAt: item.created_at,
    updatedAt: item.updated_at,
    card,
  };
}

export function projectSafeInternalWine(wine: CellarWineView): SafeInternalWine {
  return {
    id: wine.id,
    title: wine.title,
    winery: wine.winery,
    vintage: wine.vintage,
    country: wine.country,
    region: wine.region,
    appellation: wine.appellation,
    varietals: [...wine.varietals],
    colorStyle: wine.colorStyle,
    qualityTier: wine.qualityTier,
    globalScore: wine.globalScore,
    vivinoRating: wine.vivinoRating,
    qualitySource: wine.qualitySource,
    lastDrankDate: wine.lastDrankDate,
    agingClass: wine.agingClass,
    peakWindow: wine.peakWindow,
    agingNote: wine.agingNote,
    drinkingWindowNote: wine.drinkingWindowNote,
    servingTempLabel: wine.servingTempLabel,
    decantingMinutes: wine.decantingMinutes,
    tastingNotes: [...wine.tastingNotes],
    cellarPairings: [...wine.cellarPairings],
    bottleQty: wine.bottleQty,
    bottleFormatMl: wine.bottleFormatMl,
    cellarLocation: wine.cellarLocation,
    stance: wine.stance,
    imageUrl: wine.imageUrl,
    cellarEvents: wine.cellarEvents.map((e) => ({
      id: e.id,
      type: e.type,
      date: e.date,
      ...(e.note ? { note: e.note } : {}),
      ...(e.score !== undefined ? { score: e.score } : {}),
      ...(e.recipient ? { recipient: e.recipient } : {}),
      ...(e.recipeSlug ? { recipeSlug: e.recipeSlug } : {}),
      ...(e.recipeTitle ? { recipeTitle: e.recipeTitle } : {}),
      ...(e.actor ? { actor: e.actor } : {}),
    })),
    tags: [...wine.tags],
    createdAt: wine.createdAt,
    updatedAt: wine.updatedAt,
  };
}

export function ensureCellarCollection(db: Database.Database, ownerId: string): { id: string; slug: string } {
  const existing = db
    .prepare(
      `SELECT id, slug FROM collections
       WHERE owner_id = ? AND lower(slug) IN ('cellar', 'wine-cellar')
       LIMIT 1`
    )
    .get(ownerId) as { id: string; slug: string } | undefined;
  if (existing) return existing;

  const created = createCollection(db, ownerId, {
    title: "Wine Cellar",
    slug: "cellar",
    description: "Curated household bottles, aging windows, pairings, and tasting logs.",
    defaultLayout: "grid",
    visibility: "PRIVATE",
    querySpec: {
      kinds: ["wine"],
      stances: ["owned"],
      sortBy: "created_desc",
    },
  });
  return { id: created.id, slug: created.slug };
}

export function computeCellarStats(wines: CellarWineView[]): CellarStats {
  const countries = new Set<string>();
  let totalBottles = 0;
  let inStockLabels = 0;
  let emptyLabels = 0;
  let improveCount = 0;
  let peakCount = 0;
  let freshCount = 0;
  let drankCount = 0;
  let giftedCount = 0;

  for (const w of wines) {
    totalBottles += w.bottleQty;
    if (w.bottleQty > 0) {
      inStockLabels += 1;
      if (w.agingClass === "improve") improveCount += 1;
      else if (w.agingClass === "peak") peakCount += 1;
      else if (w.agingClass === "fresh") freshCount += 1;
    } else {
      emptyLabels += 1;
    }

    for (const ev of w.cellarEvents) {
      if (ev.type === "drank") drankCount += 1;
      else if (ev.type === "gifted") giftedCount += 1;
    }

    if (w.country?.trim()) countries.add(w.country.trim());
  }

  return {
    totalLabels: wines.length,
    totalBottles,
    inStockLabels,
    emptyLabels,
    improveCount,
    peakCount,
    freshCount,
    drankCount,
    giftedCount,
    countriesCount: countries.size,
  };
}

function loadAllCellarWines(db: Database.Database, userId: string): CellarWineView[] {
  const rows = db
    .prepare(
      `SELECT id FROM items
       WHERE owner_id = ? AND kind = 'wine' AND archived_at IS NULL
       ORDER BY created_at DESC`
    )
    .all(userId) as Array<{ id: string }>;

  const result: CellarWineView[] = [];
  for (const r of rows) {
    const details = getItemDetails(db, r.id);
    if (!details) continue;
    const facets = safeJsonParse<Record<string, unknown>>(details.item.facets_json, {});
    const privateState = safeJsonParse<Record<string, unknown>>(details.item.private_state_json, {});
    const tagList = details.tags.map((t) => t.tag);
    if (!isIncludedInCellar(details.item, facets, privateState, tagList)) continue;
    result.push(buildCellarWineView(details));
  }
  return result;
}

export interface ListCellarQuery {
  q?: string | null;
  style?: string | null;
  aging?: string | null;
  country?: string | null;
  region?: string | null;
  varietal?: string | null;
  tier?: string | null;
  stock?: string | null;
  sort?: string | null;
  limit?: number | null;
}

const AGING_SORT_ORDER: Record<string, number> = {
  fresh: 0,
  peak: 1,
  improve: 2,
};

const QUALITY_SORT_ORDER: Record<string, number> = {
  collector: 0,
  prestige: 1,
  premium: 2,
  everyday: 3,
};

export function handleListCellarWines(
  db: Database.Database,
  userId: string,
  query: ListCellarQuery = {}
): HandlerResponse {
  const allWines = loadAllCellarWines(db, userId);
  const stats = computeCellarStats(allWines);

  const facetsOptions = {
    styles: Array.from(new Set(allWines.map((w) => w.colorStyle).filter(Boolean))).sort(),
    countries: Array.from(new Set(allWines.map((w) => w.country).filter(Boolean))).sort(),
    regions: Array.from(
      new Set(allWines.map((w) => (w.region ?? "").trim()).filter(Boolean))
    ).sort(),
    varietals: Array.from(
      new Set(allWines.flatMap((w) => w.varietals.map((v) => v.trim())).filter(Boolean))
    ).sort(),
    tiers: Array.from(new Set(allWines.map((w) => w.qualityTier).filter(Boolean))).sort(),
  };

  let filtered = allWines;
  const q = query.q?.trim().toLowerCase() ?? "";
  if (q) {
    const terms = q.split(/\s+/).filter(Boolean);
    filtered = filtered.filter((w) => {
      const haystack = [
        w.title,
        w.winery,
        w.vintage ? String(w.vintage) : "",
        w.country,
        w.region,
        w.appellation,
        w.colorStyle,
        w.qualityTier,
        w.agingClass,
        w.peakWindow,
        w.agingNote,
        w.drinkingWindowNote,
        w.cellarLocation,
        ...w.varietals,
        ...w.tastingNotes,
        ...w.cellarPairings,
        ...w.tags,
        ...w.cellarEvents.flatMap((e) => [e.note ?? "", e.recipient ?? "", e.recipeTitle ?? ""]),
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return terms.every((term) => haystack.includes(term));
    });
  }

  const style = normalizeColorStyle(query.style);
  if (style) {
    filtered = filtered.filter((w) => w.colorStyle?.toLowerCase() === style);
  }

  if (query.aging && query.aging !== "all") {
    const aging = query.aging.trim().toLowerCase();
    filtered = filtered.filter((w) => w.agingClass === aging);
  }

  if (query.country && query.country !== "all") {
    const country = (normalizeCountryLabel(query.country) ?? query.country.trim()).toLowerCase();
    filtered = filtered.filter((w) => (w.country ?? "").toLowerCase() === country);
  }

  if (query.region && query.region !== "all") {
    const region = query.region.trim().toLowerCase();
    filtered = filtered.filter(
      (w) =>
        (w.region ?? "").toLowerCase() === region ||
        (w.region ?? "").toLowerCase().includes(region) ||
        (w.appellation ?? "").toLowerCase().includes(region)
    );
  }

  if (query.varietal && query.varietal !== "all") {
    const varietal = query.varietal.trim().toLowerCase();
    filtered = filtered.filter((w) =>
      w.varietals.some((v) => v.toLowerCase() === varietal || v.toLowerCase().includes(varietal))
    );
  }

  if (query.tier && query.tier !== "all") {
    const tier = query.tier.trim().toLowerCase();
    filtered = filtered.filter((w) => (w.qualityTier ?? "").toLowerCase() === tier);
  }

  const stock = (query.stock ?? "all").trim().toLowerCase();
  if (stock === "in_stock") {
    filtered = filtered.filter((w) => w.bottleQty > 0);
  } else if (stock === "empty") {
    filtered = filtered.filter((w) => w.bottleQty === 0);
  }

  const sort = (query.sort ?? "aging").trim().toLowerCase() as CellarSortMode;
  filtered = [...filtered].sort((a, b) => compareCellarWines(a, b, sort));

  if (typeof query.limit === "number" && query.limit > 0) {
    filtered = filtered.slice(0, query.limit);
  }

  return {
    status: 200,
    body: {
      success: true,
      wines: filtered,
      stats,
      facetsOptions,
    },
  };
}

export function handleGetCellarWine(
  db: Database.Database,
  userId: string,
  itemId: string
): HandlerResponse {
  const details = getItemDetails(db, itemId);
  if (!details || details.item.owner_id !== userId || details.item.kind !== "wine" || details.item.archived_at !== null) {
    return { status: 404, body: { error: "Wine not found" } };
  }
  return {
    status: 200,
    body: {
      success: true,
      wine: buildCellarWineView(details),
    },
  };
}

const createCellarWineSchema = z.object({
  title: z.string().trim().min(1).max(200),
  winery: z.string().trim().max(160).optional().nullable(),
  vintage: z.number().int().min(1900).max(2050).optional().nullable(),
  country: z.string().trim().max(80).optional().nullable(),
  region: z.string().trim().max(120).optional().nullable(),
  appellation: z.string().trim().max(120).optional().nullable(),
  varietals: z.array(z.string().trim().min(1)).optional(),
  colorStyle: z.string().trim().optional().nullable(),
  qualityTier: z.string().trim().max(60).optional().nullable(),
  agingClass: z.enum(["improve", "peak", "fresh"]).optional().nullable(),
  peakWindow: z.string().trim().max(80).optional().nullable(),
  agingNote: z.string().trim().max(500).optional().nullable(),
  drinkingWindowNote: z.string().trim().max(500).optional().nullable(),
  servingTempLabel: z.string().trim().max(40).optional().nullable(),
  servingTempC: z.number().optional().nullable(),
  decantingMinutes: z.number().int().nonnegative().max(480).optional().nullable(),
  tastingNotes: z.array(z.string().trim().min(1)).optional(),
  cellarPairings: z.array(z.string().trim().min(1)).optional(),
  bottleQty: z.number().int().nonnegative().max(999).optional(),
  bottleFormatMl: z.number().int().positive().max(18000).optional(),
  cellarLocation: z.string().trim().max(120).optional().nullable(),
  imageUrl: z.string().trim().max(500).optional().nullable(),
  slug: z.string().trim().max(120).optional().nullable(),
  tags: z.array(z.string().trim().min(1)).optional(),
  createdBy: z.string().trim().max(60).optional(),
});

export function handleCreateCellarWine(
  db: Database.Database,
  userId: string,
  rawBody: unknown
): HandlerResponse {
  const parsed = createCellarWineSchema.safeParse(rawBody);
  if (!parsed.success) {
    return { status: 400, body: { error: "Invalid wine payload", issues: parsed.error.issues } };
  }
  const b = parsed.data;
  const normalizedSlug = b.slug?.trim()
    ? slugifyWineKey(b.slug.trim())
    : slugifyWineKey([b.winery, b.title, b.vintage].filter(Boolean).join("-"));

  // Idempotency: if an active wine already has the same cellar_slug identifier, return it or update carefully
  if (normalizedSlug) {
    const existingIdent = db
      .prepare(
        `SELECT ii.item_id
         FROM item_identifiers ii
         JOIN items i ON i.id = ii.item_id
         WHERE ii.owner_id = ? AND ii.namespace = 'cellar_slug' AND ii.value = ? AND i.archived_at IS NULL
         LIMIT 1`
      )
      .get(userId, normalizedSlug) as { item_id: string } | undefined;
    if (existingIdent) {
      const existingDetails = getItemDetails(db, existingIdent.item_id);
      if (existingDetails) {
        return {
          status: 200,
          body: {
            success: true,
            deduped: true,
            wine: buildCellarWineView(existingDetails),
          },
        };
      }
    }
  }

  const bottleQty = b.bottleQty ?? 1;
  const colorStyle = normalizeColorStyle(b.colorStyle);
  const facets: Record<string, unknown> = validateFacetsForKind("wine", {
    ...(b.winery ? { winery: b.winery } : {}),
    ...(b.country ? { country: b.country } : {}),
    ...(b.region ? { region: b.region } : {}),
    ...(b.appellation ? { appellation: b.appellation } : {}),
    ...(b.varietals && b.varietals.length > 0 ? { varietals: b.varietals } : {}),
    ...(colorStyle ? { colorStyle } : {}),
    ...(b.qualityTier ? { qualityTier: b.qualityTier } : {}),
    ...(b.agingClass ? { agingClass: b.agingClass } : {}),
    ...(b.peakWindow ? { peakWindow: b.peakWindow } : {}),
    ...(b.agingNote ? { agingNote: b.agingNote } : {}),
    ...(b.drinkingWindowNote ? { drinkingWindowNote: b.drinkingWindowNote } : {}),
    ...(b.servingTempLabel ? { servingTempLabel: b.servingTempLabel } : {}),
    ...(typeof b.servingTempC === "number" ? { servingTempC: b.servingTempC } : {}),
    ...(typeof b.decantingMinutes === "number" ? { decantingMinutes: b.decantingMinutes } : {}),
    ...(b.tastingNotes && b.tastingNotes.length > 0 ? { tastingNotes: b.tastingNotes } : {}),
    ...(b.cellarPairings && b.cellarPairings.length > 0 ? { cellarPairings: b.cellarPairings } : {}),
  });

  const tags = Array.from(new Set([...(b.tags ?? []), "cellar"]));
  const details = createItem(db, {
    ownerId: userId,
    kind: "wine",
    subtype: "wine",
    silhouette: "wine_label",
    title: b.title,
    brandOrCreator: b.winery ?? null,
    year: b.vintage ?? null,
    primaryDomain: "wine",
    domains: ["wine", "cooking"],
    heroImageUrl: b.imageUrl ?? null,
    stance: "owned",
    consumptionState: bottleQty > 0 ? "queued" : "consumed",
    facets,
    privateState: {
      bottleQty,
      bottleFormatMl: b.bottleFormatMl ?? 750,
      ...(b.cellarLocation ? { cellarLocation: b.cellarLocation } : {}),
      ...(b.createdBy ? { createdBy: b.createdBy } : {}),
      cellarEvents: [],
    },
    tags,
    identifiers: normalizedSlug ? [{ namespace: "cellar_slug", value: normalizedSlug }] : [],
    observation: {
      sourceSystem: b.createdBy === "instinct" ? "instinct" : "cellar_form",
      ingestionChannel: "manual_form",
      sourceRole: "authoritative_ownership",
    },
  });

  const col = ensureCellarCollection(db, userId);
  addItemToCollection(db, col.id, details.item.id);
  refreshOwnerCollectionCounts(db, userId);

  return {
    status: 201,
    body: {
      success: true,
      wine: buildCellarWineView(getItemDetails(db, details.item.id)!),
    },
  };
}

const updateCellarWineSchema = z.object({
  title: z.string().trim().min(1).max(200).optional(),
  winery: z.string().trim().max(160).optional().nullable(),
  vintage: z.number().int().min(1900).max(2050).optional().nullable(),
  country: z.string().trim().max(80).optional().nullable(),
  region: z.string().trim().max(120).optional().nullable(),
  appellation: z.string().trim().max(120).optional().nullable(),
  varietals: z.array(z.string().trim().min(1)).optional(),
  colorStyle: z.string().trim().optional().nullable(),
  qualityTier: z.string().trim().max(60).optional().nullable(),
  agingClass: z.enum(["improve", "peak", "fresh"]).optional().nullable(),
  peakWindow: z.string().trim().max(80).optional().nullable(),
  agingNote: z.string().trim().max(500).optional().nullable(),
  drinkingWindowNote: z.string().trim().max(500).optional().nullable(),
  servingTempLabel: z.string().trim().max(40).optional().nullable(),
  servingTempC: z.number().optional().nullable(),
  decantingMinutes: z.number().int().nonnegative().max(480).optional().nullable(),
  tastingNotes: z.array(z.string().trim().min(1)).optional(),
  cellarPairings: z.array(z.string().trim().min(1)).optional(),
  bottleQty: z.number().int().nonnegative().max(999).optional(),
  bottleDelta: z.number().int().min(-50).max(50).optional(),
  bottleFormatMl: z.number().int().positive().max(18000).optional(),
  cellarLocation: z.string().trim().max(120).optional().nullable(),
  imageUrl: z.string().trim().max(500).optional().nullable(),
  tags: z.array(z.string().trim().min(1)).optional(),
});

export function handleUpdateCellarWine(
  db: Database.Database,
  userId: string,
  itemId: string,
  rawBody: unknown
): HandlerResponse {
  const existing = getItemDetails(db, itemId);
  if (!existing || existing.item.owner_id !== userId || existing.item.kind !== "wine" || existing.item.archived_at !== null) {
    return { status: 404, body: { error: "Wine not found" } };
  }

  const parsed = updateCellarWineSchema.safeParse(rawBody);
  if (!parsed.success) {
    return { status: 400, body: { error: "Invalid update payload", issues: parsed.error.issues } };
  }
  const b = parsed.data;
  const beforeWine = buildCellarWineView(existing);
  const currentFacets = safeJsonParse<Record<string, unknown>>(existing.item.facets_json, {});
  const nextFacets: Record<string, unknown> = { ...currentFacets };

  if (b.winery !== undefined) {
    if (b.winery) nextFacets.winery = b.winery;
    else delete nextFacets.winery;
  }
  if (b.country !== undefined) {
    if (b.country) nextFacets.country = b.country;
    else delete nextFacets.country;
  }
  if (b.region !== undefined) {
    if (b.region) nextFacets.region = b.region;
    else delete nextFacets.region;
  }
  if (b.appellation !== undefined) {
    if (b.appellation) nextFacets.appellation = b.appellation;
    else delete nextFacets.appellation;
  }
  if (b.varietals !== undefined) nextFacets.varietals = b.varietals;
  if (b.colorStyle !== undefined) {
    const cs = normalizeColorStyle(b.colorStyle);
    if (cs) nextFacets.colorStyle = cs;
    else delete nextFacets.colorStyle;
  }
  if (b.qualityTier !== undefined) {
    if (b.qualityTier) nextFacets.qualityTier = b.qualityTier;
    else delete nextFacets.qualityTier;
  }
  if (b.agingClass !== undefined) {
    if (b.agingClass) nextFacets.agingClass = b.agingClass;
    else delete nextFacets.agingClass;
  }
  if (b.peakWindow !== undefined) {
    if (b.peakWindow) nextFacets.peakWindow = b.peakWindow;
    else delete nextFacets.peakWindow;
  }
  if (b.agingNote !== undefined) {
    if (b.agingNote) nextFacets.agingNote = b.agingNote;
    else delete nextFacets.agingNote;
  }
  if (b.drinkingWindowNote !== undefined) {
    if (b.drinkingWindowNote) nextFacets.drinkingWindowNote = b.drinkingWindowNote;
    else delete nextFacets.drinkingWindowNote;
  }
  if (b.servingTempLabel !== undefined) {
    if (b.servingTempLabel) nextFacets.servingTempLabel = b.servingTempLabel;
    else delete nextFacets.servingTempLabel;
  }
  if (b.servingTempC !== undefined) {
    if (b.servingTempC !== null) nextFacets.servingTempC = b.servingTempC;
    else delete nextFacets.servingTempC;
  }
  if (b.decantingMinutes !== undefined) {
    if (b.decantingMinutes !== null) nextFacets.decantingMinutes = b.decantingMinutes;
    else delete nextFacets.decantingMinutes;
  }
  if (b.tastingNotes !== undefined) nextFacets.tastingNotes = b.tastingNotes;
  if (b.cellarPairings !== undefined) nextFacets.cellarPairings = b.cellarPairings;

  let nextBottleQty = beforeWine.bottleQty;
  if (typeof b.bottleQty === "number") {
    nextBottleQty = Math.max(0, b.bottleQty);
  } else if (typeof b.bottleDelta === "number") {
    nextBottleQty = Math.max(0, beforeWine.bottleQty + b.bottleDelta);
  }

  const privatePatch: Record<string, unknown> = {};
  if (nextBottleQty !== beforeWine.bottleQty || b.bottleQty !== undefined || b.bottleDelta !== undefined) {
    privatePatch.bottleQty = nextBottleQty;
  }
  if (b.bottleFormatMl !== undefined) privatePatch.bottleFormatMl = b.bottleFormatMl;
  if (b.cellarLocation !== undefined) {
    privatePatch.cellarLocation = b.cellarLocation ?? "";
  }

  // Write sanitized facets directly by passing full replacement patch vs existing
  const updatedDetails = updateItem(db, itemId, userId, {
    ...(b.title !== undefined ? { title: b.title } : {}),
    ...(b.winery !== undefined ? { brandOrCreator: b.winery } : {}),
    ...(b.vintage !== undefined ? { year: b.vintage } : {}),
    ...(b.imageUrl !== undefined ? { heroImageUrl: b.imageUrl } : {}),
    ...(b.tags !== undefined ? { tags: b.tags } : {}),
    stance: "owned",
    consumptionState: nextBottleQty > 0 ? "queued" : "consumed",
    facetsPatch: nextFacets,
    ...(Object.keys(privatePatch).length > 0 ? { privateStatePatch: privatePatch } : {}),
  });

  // Note: updateItem merges facetsPatch with currentFacets, so remove keys explicitly deleted
  if (Object.keys(currentFacets).some((k) => !(k in nextFacets))) {
    const validated = validateFacetsForKind("wine", nextFacets);
    db.prepare(`UPDATE items SET facets_json = ? WHERE id = ? AND owner_id = ?`).run(
      JSON.stringify(validated),
      itemId,
      userId
    );
  }

  const finalDetails = getItemDetails(db, updatedDetails.item.id)!;
  return {
    status: 200,
    body: {
      success: true,
      wine: buildCellarWineView(finalDetails),
      before: projectSafeInternalWine(beforeWine),
    },
  };
}

export function handleDeleteCellarWine(
  db: Database.Database,
  userId: string,
  itemId: string,
  opts?: { requireCreatedBy?: string }
): HandlerResponse {
  const existing = getItemDetails(db, itemId);
  if (!existing || existing.item.owner_id !== userId || existing.item.kind !== "wine" || existing.item.archived_at !== null) {
    return { status: 404, body: { error: "Wine not found" } };
  }
  if (opts?.requireCreatedBy) {
    const priv = safeJsonParse<Record<string, unknown>>(existing.item.private_state_json, {});
    if (priv.createdBy !== opts.requireCreatedBy) {
      return { status: 403, body: { error: "Forbidden: wine was not created by this caller" } };
    }
  }
  const ok = archiveItem(db, itemId, userId);
  return ok
    ? { status: 200, body: { success: true, archived: true, id: itemId } }
    : { status: 404, body: { error: "Wine not found" } };
}

const logCellarEventSchema = z.object({
  type: z.enum(["drank", "gifted"]),
  date: z
    .string()
    .trim()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
  note: z.string().trim().max(600).optional(),
  score: z.number().min(0).max(10).optional().nullable(),
  recipient: z.string().trim().max(120).optional(),
  recipeSlug: z.string().trim().max(160).optional(),
  recipeTitle: z.string().trim().max(200).optional(),
  decrementQty: z.boolean().optional(),
  actor: z.string().trim().max(60).optional(),
});

function findMatchingCurioRecipeId(db: Database.Database, userId: string, recipeSlug: string): string | null {
  const cleanSlug = recipeSlug.trim();
  if (!cleanSlug) return null;
  const byIdent = db
    .prepare(
      `SELECT ii.item_id
       FROM item_identifiers ii
       JOIN items i ON i.id = ii.item_id
       WHERE ii.owner_id = ? AND ii.namespace = 'chef_slug' AND ii.value = ? AND i.archived_at IS NULL
       LIMIT 1`
    )
    .get(userId, cleanSlug) as { item_id: string } | undefined;
  if (byIdent) return byIdent.item_id;

  const byUrl = db
    .prepare(
      `SELECT id FROM items
       WHERE owner_id = ? AND kind = 'recipe' AND archived_at IS NULL
         AND (canonical_url LIKE ? OR lower(title) = lower(?))
       LIMIT 1`
    )
    .get(userId, `%/${cleanSlug}`, cleanSlug) as { id: string } | undefined;
  return byUrl?.id ?? null;
}

export function handleLogCellarEvent(
  db: Database.Database,
  userId: string,
  itemId: string,
  rawBody: unknown
): HandlerResponse {
  const existing = getItemDetails(db, itemId);
  if (!existing || existing.item.owner_id !== userId || existing.item.kind !== "wine" || existing.item.archived_at !== null) {
    return { status: 404, body: { error: "Wine not found" } };
  }

  const parsed = logCellarEventSchema.safeParse(rawBody);
  if (!parsed.success) {
    return { status: 400, body: { error: "Invalid event payload", issues: parsed.error.issues } };
  }

  const b = parsed.data;
  const beforeWine = buildCellarWineView(existing);
  const currentPrivate = safeJsonParse<Record<string, unknown>>(existing.item.private_state_json, {});
  const currentEvents = Array.isArray(currentPrivate.cellarEvents)
    ? (currentPrivate.cellarEvents as CellarEvent[])
    : [];
  const currentTastingLogs = Array.isArray(currentPrivate.tastingLogs)
    ? (currentPrivate.tastingLogs as Array<{ date: string; note: string; score?: number }>)
    : [];

  const eventDate = b.date || new Date().toISOString().slice(0, 10);
  const newEvent: CellarEvent = {
    id: crypto.randomUUID(),
    type: b.type,
    date: eventDate,
    ...(b.note ? { note: b.note } : {}),
    ...(typeof b.score === "number" ? { score: b.score } : {}),
    ...(b.recipient ? { recipient: b.recipient } : {}),
    ...(b.recipeSlug ? { recipeSlug: b.recipeSlug } : {}),
    ...(b.recipeTitle ? { recipeTitle: b.recipeTitle } : {}),
    ...(b.actor ? { actor: b.actor } : {}),
    createdAt: new Date().toISOString(),
  };

  const decrementQty = b.decrementQty !== false;
  const nextQty = decrementQty ? Math.max(0, beforeWine.bottleQty - 1) : beforeWine.bottleQty;

  const nextTastingLogs =
    b.type === "drank" && (b.note || typeof b.score === "number")
      ? [
          {
            date: eventDate,
            note: b.note || (b.recipeTitle ? `Paired with ${b.recipeTitle}` : "Drank"),
            ...(typeof b.score === "number" ? { score: b.score } : {}),
          },
          ...currentTastingLogs,
        ]
      : currentTastingLogs;

  updateItem(db, itemId, userId, {
    stance: "owned",
    consumptionState: nextQty > 0 ? "queued" : "consumed",
    consumedAt: eventDate,
    consumedCount: existing.item.consumed_count + 1,
    ...(b.type === "drank" && typeof b.score === "number" ? { rating: b.score } : {}),
    privateStatePatch: {
      bottleQty: nextQty,
      cellarEvents: [newEvent, ...currentEvents],
      tastingLogs: nextTastingLogs,
    },
  });

  if (b.recipeSlug) {
    const recipeItemId = findMatchingCurioRecipeId(db, userId, b.recipeSlug);
    if (recipeItemId && recipeItemId !== itemId) {
      try {
        createEdge(db, {
          ownerId: userId,
          fromItemId: itemId,
          toItemId: recipeItemId,
          relationType: "PAIRS_WITH",
          origin: "manual",
          note: b.note || `Paired on ${eventDate}`,
        });
      } catch {
        // Ignore if relation creation fails cleanly
      }
    }
  }

  const finalDetails = getItemDetails(db, itemId)!;
  return {
    status: 201,
    body: {
      success: true,
      event: newEvent,
      wine: buildCellarWineView(finalDetails),
      before: projectSafeInternalWine(beforeWine),
    },
  };
}

export function handleDeleteCellarEvent(
  db: Database.Database,
  userId: string,
  itemId: string,
  eventId: string,
  opts?: { restoreQty?: boolean }
): HandlerResponse {
  const existing = getItemDetails(db, itemId);
  if (!existing || existing.item.owner_id !== userId || existing.item.kind !== "wine" || existing.item.archived_at !== null) {
    return { status: 404, body: { error: "Wine not found" } };
  }

  const currentPrivate = safeJsonParse<Record<string, unknown>>(existing.item.private_state_json, {});
  const currentEvents = Array.isArray(currentPrivate.cellarEvents)
    ? (currentPrivate.cellarEvents as CellarEvent[])
    : [];
  const idx = currentEvents.findIndex((e) => e?.id === eventId);
  if (idx === -1) {
    return { status: 404, body: { error: "Cellar event not found" } };
  }

  const removed = currentEvents[idx];
  const nextEvents = currentEvents.filter((e) => e?.id !== eventId);
  const currentQty =
    typeof currentPrivate.bottleQty === "number" ? Math.max(0, currentPrivate.bottleQty) : 0;
  const restoreQty = opts?.restoreQty !== false;
  const nextQty = restoreQty ? currentQty + 1 : currentQty;

  updateItem(db, itemId, userId, {
    stance: "owned",
    consumptionState: nextQty > 0 ? "queued" : "consumed",
    consumedCount: Math.max(0, existing.item.consumed_count - 1),
    privateStatePatch: {
      bottleQty: nextQty,
      cellarEvents: nextEvents,
    },
  });

  return {
    status: 200,
    body: {
      success: true,
      removedEventId: removed.id,
      wine: buildCellarWineView(getItemDetails(db, itemId)!),
    },
  };
}

export interface PairingQuery {
  dish?: string | null;
  description?: string | null;
  recipeTitle?: string | null;
  cuisine?: string | null;
  protein?: string | null;
  ingredients?: string[];
  tags?: string[];
  style?: string | null;
  readyOnly?: boolean;
  limit?: number | null;
  inStockOnly?: boolean;
}

interface CulinaryCategoryRule {
  id: string;
  label: string;
  re: RegExp;
  preferredStyles: string[];
  boostTerms: string[];
}

const CULINARY_RULES: CulinaryCategoryRule[] = [
  {
    id: "seafood",
    label: "marisco y pescado",
    re: /\b(fish|seafood|salmon|salm[oó]n|cod|bacalao|tuna|at[uú]n|sea bass|lubina|dorada|shrimp|prawn|gambas|langostino|calamar|octopus|pulpo|oyster|ostra|mussel|mejill[oó]n|ceviche|pescado|marisco|tartar|sushi|trucha|trout|merluza|hake)\b/i,
    preferredStyles: ["white", "sparkling"],
    boostTerms: ["chablis", "pecorino", "pinot grigio", "sauvignon", "fendant", "champagne", "prosecco", "seafood", "fish", "oyster", "shellfish", "ceviche"],
  },
  {
    id: "red_meat",
    label: "carnes rojas y guisos",
    re: /\b(beef|steak|entrecot|solomillo|ribeye|lamb|cordero|venison|ciervo|stew|estofado|guiso|rag[uú]|ragout|bolognese|carrillera|oxtail|rabo|burger|hamburguesa|roast|asado|ternera|veal|oso\s*buco|churrasco|alb[oó]ndigas|meatball|carne\s*picada|chuleta|costilla|chorizo|morcilla)\b/i,
    preferredStyles: ["red"],
    boostTerms: ["rioja", "reserva", "mencia", "mencía", "salice salentino", "negroamaro", "gran reserva", "beef", "lamb", "stew", "roast", "braise"],
  },
  {
    id: "poultry_pork",
    label: "aves y cerdo",
    re: /\b(chicken|pollo|alitas|contramuslo|pechuga|turkey|pavo|duck|pato|pork|cerdo|ib[eé]rico|lomo|secreto|presa|pulled pork|schnitzel|escalope|rabbit|conejo|solomillo de cerdo|costillas|jam[oó]n)\b/i,
    preferredStyles: ["red", "white"],
    boostTerms: ["mencia", "mencía", "costieres", "costières", "syrah", "grenache", "chablis", "pinot grigio", "poultry", "chicken", "pork", "duck"],
  },
  {
    id: "pasta_risotto",
    label: "pasta y risotto",
    re: /\b(pasta|spaghetti|espagueti|tagliatelle|rigatoni|macarrones|lasagna|lasa[nñ]a|risotto|arroz|paella|fideu[aá]|gnocchi|pizza|carbonara|pesto|truffle|trufa|mushroom|setas|champi[nñ]ones|fungi|pomodoro|tomate|ricotta)\b/i,
    preferredStyles: ["red", "white"],
    boostTerms: ["salice", "epicuro", "vecchia torre", "chapoutier", "antinori", "pinot grigio", "pecorino", "pasta", "risotto", "mushroom"],
  },
  {
    id: "spicy_asian",
    label: "cocina especiada o asiática",
    re: /\b(spicy|picante|curry|thai|indian|india|indio|szechuan|kimchi|ginger|jengibre|chili|chile|wok|teriyaki|ramen|noodles|tandoori|tikka|masala|laksa|pad thai)\b/i,
    preferredStyles: ["white"],
    boostTerms: ["gewurztraminer", "gewürztraminer", "amigne", "germanier", "prosecco", "spicy", "thai", "curry", "asian"],
  },
  {
    id: "cheese_alpine",
    label: "quesos y cocina alpina",
    re: /\b(cheese|queso|quesos|raclette|fondue|charcuterie|embutido|jam[oó]n|foie|pat[eé]|brie|comt[eé]|gruy[eè]re|gorgonzola)\b/i,
    preferredStyles: ["white", "red", "sparkling"],
    boostTerms: ["fendant", "valcombe", "amigne", "germanier", "gewurztraminer", "champagne", "rioja", "cheese", "raclette", "fondue", "charcuterie"],
  },
  {
    id: "salad_aperitivo",
    label: "ensaladas y aperitivo",
    re: /\b(salad|ensalada|aperitivo|tapas|bruschetta|gazpacho|salmorejo|hummus|vegetable|verduras|roasted veg|zucchini|calabac[ií]n|eggplant|berenjena|br[oó]coli|esp[aá]rrago|artichoke|alcachofa|quiche|frittata|crema de|sopa|tortilla|huevo|lentejas|garbanzos|alubias|legumbre)\b/i,
    preferredStyles: ["white", "sparkling"],
    boostTerms: ["prosecco", "carpene", "col del sol", "champagne", "colligny", "sauvignon", "fendant", "antinori", "pecorino", "salad", "aperitif", "tapas"],
  },
  {
    id: "dessert_fruit",
    label: "postres y fruta",
    re: /\b(dessert|postre|tart|tarta|cake|pastel|chocolate|berry|berries|frutos rojos|strawberry|fresa|fresas|raspberry|frambuesa|panna cotta|tiramisu|fruit|fruta|bun|buns|cinnamon|canela|kanelboller|brioche|bollo|bizcocho|brownie|galleta|cookie|muffin|crepe|waffle|pancake|mousse|flan|cheesecake|dulce|merienda|reposter[ií]a)\b/i,
    preferredStyles: ["dessert", "sparkling"],
    boostTerms: ["brachetto", "piero gatti", "dessert", "strawberry", "berries", "chocolate", "fruit", "pastry", "cake", "sweet"],
  },
];

export interface PairingResultItem {
  wine: CellarWineView;
  score: number;
  reason: string;
  matchedTags: string[];
}

export function handleSuggestCellarPairings(
  db: Database.Database,
  userId: string,
  query: PairingQuery
): HandlerResponse {
  const allWines = loadAllCellarWines(db, userId);
  const inStockOnly = query.inStockOnly !== false;
  const basePool = inStockOnly ? allWines.filter((w) => w.bottleQty > 0) : allWines;
  const availableStyles = Array.from(
    new Set(
      basePool
        .map((w) => (w.colorStyle ?? "").trim().toLowerCase())
        .filter(Boolean)
    )
  ).sort();
  const inStockCount = allWines.filter((w) => w.bottleQty > 0).length;

  let candidates = basePool;
  const styleFilter = normalizeColorStyle(query.style);
  if (styleFilter) {
    candidates = candidates.filter((w) => (w.colorStyle ?? "").toLowerCase() === styleFilter);
  }
  if (query.readyOnly) {
    candidates = candidates.filter((w) => w.agingClass !== "improve");
  }

  const limit = typeof query.limit === "number" && query.limit > 0 ? Math.min(query.limit, 12) : 3;

  const probeText = [
    query.dish,
    query.description,
    query.recipeTitle,
    query.cuisine,
    query.protein,
    ...(query.ingredients ?? []),
    ...(query.tags ?? []),
  ]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();

  const probeTokens = Array.from(
    new Set(
      probeText
        .split(/[^a-z0-9áéíóúüñàèìòùç]+/i)
        .map((t) => t.trim())
        .filter((t) => t.length >= 3)
    )
  );

  const matchedRules = CULINARY_RULES.filter((rule) => rule.re.test(probeText));
  const isDessertQuery = matchedRules.some((r) => r.id === "dessert_fruit");
  const matchedBoostTerms = new Set(
    matchedRules.flatMap((r) => r.boostTerms.map((t) => t.toLowerCase()))
  );

  const scored: PairingResultItem[] = candidates.map((wine) => {
    let score = 0;
    const reasons: string[] = [];
    const matchedTags: string[] = [];

    const wineHaystack = [
      wine.title,
      wine.winery,
      wine.appellation,
      wine.region,
      wine.country,
      ...wine.varietals,
      ...wine.tastingNotes,
      ...wine.cellarPairings,
    ]
      .filter(Boolean)
      .join(" ")
      .toLowerCase();

    // Direct token hits in curated cellarPairings
    const pairingsText = wine.cellarPairings.join(" ").toLowerCase();
    for (const token of probeTokens) {
      if (pairingsText.includes(token)) {
        score += 14;
        matchedTags.push(token);
      }
    }

    // Culinary rule matches
    for (const rule of matchedRules) {
      if (wine.colorStyle && rule.preferredStyles.includes(wine.colorStyle)) {
        score += 18;
        reasons.push(rule.label);
      }
      for (const term of rule.boostTerms) {
        if (wineHaystack.includes(term)) {
          score += 10;
          if (!matchedTags.includes(term)) matchedTags.push(term);
        }
      }
    }

    // Penalize dessert wines for savory dishes unless matched explicitly
    if (!isDessertQuery && (wine.colorStyle === "dessert" || wineHaystack.includes("brachetto"))) {
      score -= 25;
    }

    // Penalize crisp dry whites on sweet desserts/pastries when not explicitly matching
    if (isDessertQuery && wine.colorStyle === "white" && matchedTags.length === 0) {
      score -= 10;
    }

    // Prefer ready-to-drink wines (fresh / peak) over bottles marked to cellar & improve
    if (wine.agingClass === "fresh") score += 4;
    else if (wine.agingClass === "peak") score += 3;
    else if (wine.agingClass === "improve") score -= 3;

    // Fallback default if query was very short/generic
    if (matchedRules.length === 0 && score === 0) {
      if (wine.agingClass === "fresh" || wine.agingClass === "peak") score += 5;
    }

    // Filter curated cellarPairings strictly to entries relevant to this dish
    const relevantPairings = wine.cellarPairings.filter((entry) => {
      const lower = entry.toLowerCase();
      if (probeTokens.some((t) => lower.includes(t))) return true;
      for (const term of matchedBoostTerms) {
        if (lower.includes(term)) return true;
      }
      if (matchedRules.some((r) => r.re.test(lower))) return true;
      return false;
    });

    let reasonText = "";
    if (relevantPairings.length > 0) {
      reasonText = relevantPairings.slice(0, 3).join(" · ");
    } else if (reasons.length > 0) {
      reasonText = `Encaja con ${Array.from(new Set(reasons)).join(" y ")}`;
      if (wine.tastingNotes.length > 0) {
        reasonText += ` · ${wine.tastingNotes.slice(0, 2).join(", ")}`;
      }
    } else if (wine.tastingNotes.length > 0) {
      reasonText = wine.tastingNotes.slice(0, 3).join(" · ");
    } else {
      reasonText = [wine.colorStyle, wine.region ?? wine.country].filter(Boolean).join(" · ") || "Disponible en bodega";
    }

    if (wine.agingClass === "improve" && wine.peakWindow) {
      reasonText += ` (Recomendado guardar hasta ${wine.peakWindow})`;
    }

    return {
      wine,
      score,
      reason: reasonText,
      matchedTags: matchedTags.slice(0, 5),
    };
  });

  scored.sort(
    (a, b) =>
      b.score - a.score ||
      b.wine.bottleQty - a.wine.bottleQty ||
      a.wine.title.localeCompare(b.wine.title)
  );

  return {
    status: 200,
    body: {
      success: true,
      pairings: scored.slice(0, limit),
      availableStyles,
      inStockCount,
    },
  };
}
