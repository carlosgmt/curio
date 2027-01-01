import type Database from "better-sqlite3";
import type { ItemKind } from "@/db/v2/facets";
import { mapV2KindToLegacy } from "@/lib/v2/projection/legacyCard";
import { hydrateV2ItemsAsLegacyCards } from "@/lib/v2/projection/legacyViews";
import type { OllamaEmbedClient } from "@/lib/v2/search/ollama";
import {
  searchV2Items,
  type V2SearchFilters,
  type V2SearchSortMode,
} from "@/lib/v2/search/service";

function splitCsvParam(raw: string | null): string[] | undefined {
  if (!raw) return undefined;
  const parts = raw
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  return parts.length > 0 ? parts : undefined;
}

function parseBoolParam(raw: string | null): boolean {
  return raw === "1" || raw === "true";
}

export interface V2VaultFacetCounts {
  total: number;
  memos: number;
  missingPhoto: number;
  closet: number;
  wearLogs: number;
  myStuff: number;
  byStance: {
    owned: number;
    wishlist: number;
    saved_ref: number;
  };
  byKind: Record<string, number>;
  booksReading: number;
  booksFinished: number;
  booksFiveStar: number;
  filmsWatched: number;
  filmsWatchlist: number;
  placesMapped: number;
  placesUnmapped: number;
  winesInStock: number;
  artPieces: number;
  artOwned: number;
  artWishlist: number;
  artLiked: number;
}

export function computeV2VaultFacetCounts(
  db: Database.Database,
  ownerId: string
): V2VaultFacetCounts {
  const rows = db
    .prepare(
      `SELECT kind, subtype, stance, consumption_state, rating, is_encrypted, hero_image_url, facets_json, private_state_json
       FROM items
       WHERE owner_id = ? AND archived_at IS NULL`
    )
    .all(ownerId) as Array<{
    kind: string;
    subtype: string | null;
    stance: string;
    consumption_state: string | null;
    rating: number | null;
    is_encrypted: number;
    hero_image_url: string | null;
    facets_json: string;
    private_state_json: string;
  }>;

  const counts: V2VaultFacetCounts = {
    total: 0,
    memos: 0,
    missingPhoto: 0,
    closet: 0,
    wearLogs: 0,
    myStuff: 0,
    byStance: { owned: 0, wishlist: 0, saved_ref: 0 },
    byKind: {},
    booksReading: 0,
    booksFinished: 0,
    booksFiveStar: 0,
    filmsWatched: 0,
    filmsWatchlist: 0,
    placesMapped: 0,
    placesUnmapped: 0,
    winesInStock: 0,
    artPieces: 0,
    artOwned: 0,
    artWishlist: 0,
    artLiked: 0,
  };

  for (const r of rows) {
    const isMemo =
      r.is_encrypted === 1 ||
      (r.kind === "note" && (r.subtype === "memo" || r.subtype === "private_memo"));
    if (isMemo && r.is_encrypted === 1) {
      counts.memos++;
      continue;
    }
    if (isMemo) {
      counts.memos++;
    }

    counts.total++;
    counts.byKind[r.kind] = (counts.byKind[r.kind] ?? 0) + 1;

    if (!r.hero_image_url || !r.hero_image_url.trim()) {
      counts.missingPhoto++;
    }
    if (r.stance === "owned") counts.byStance.owned++;
    else if (r.stance === "wishlist") counts.byStance.wishlist++;
    else if (r.stance === "saved_ref") counts.byStance.saved_ref++;

    if (r.kind === "garment" || r.kind === "outfit") {
      counts.closet++;
      if (r.kind === "outfit") counts.wearLogs++;
    } else if (r.stance === "owned" && r.kind !== "recipe") {
      counts.myStuff++;
    }

    if (r.kind === "book") {
      if (r.consumption_state === "in_progress") counts.booksReading++;
      else if (r.consumption_state === "consumed") counts.booksFinished++;
      if ((r.rating ?? 0) >= 9.5) counts.booksFiveStar++;
    } else if (r.kind === "film") {
      if (r.consumption_state === "consumed") counts.filmsWatched++;
      else counts.filmsWatchlist++;
    } else if (r.kind === "place") {
      let hasCoords = false;
      try {
        const f = JSON.parse(r.facets_json || "{}") as Record<string, unknown>;
        hasCoords = typeof f.lat === "number" && typeof f.lng === "number";
      } catch {
        hasCoords = false;
      }
      if (hasCoords) counts.placesMapped++;
      else counts.placesUnmapped++;
    } else if (r.kind === "wine") {
      try {
        const ps = JSON.parse(r.private_state_json || "{}") as Record<
          string,
          unknown
        >;
        const qty = typeof ps.bottleQty === "number" ? ps.bottleQty : 1;
        if (qty > 0) counts.winesInStock++;
      } catch {
        counts.winesInStock++;
      }
    } else if (r.kind === "artwork" && r.subtype !== "architecture") {
      counts.artPieces++;
      if (r.stance === "owned") counts.artOwned++;
      else if (r.stance === "wishlist") counts.artWishlist++;
      else counts.artLiked++;
    }
  }

  return counts;
}

export async function executeV2SearchApi(
  db: Database.Database,
  ownerId: string,
  searchParams: URLSearchParams,
  options?: { client?: OllamaEmbedClient }
) {
  const query = searchParams.get("q") || "";
  const isSemanticParam = searchParams.get("semantic");
  const includeCards = parseBoolParam(searchParams.get("includeCards"));
  const browseEmpty = parseBoolParam(searchParams.get("browse")) || includeCards;

  const maxLimit = includeCards ? 200 : 100;
  const defaultLimit = includeCards ? 60 : 15;
  const limitParam = parseInt(searchParams.get("limit") || String(defaultLimit), 10);
  const limit = Number.isNaN(limitParam)
    ? defaultLimit
    : Math.min(maxLimit, Math.max(1, limitParam));

  const relatedParam = parseInt(
    searchParams.get("relatedLimit") || (includeCards && !query.trim() ? "0" : "10"),
    10
  );
  const relatedLimit = Number.isNaN(relatedParam) ? 10 : Math.min(30, Math.max(0, relatedParam));

  const rawSort = searchParams.get("sort");
  const sort: V2SearchSortMode =
    rawSort === "newest" ||
    rawSort === "oldest" ||
    rawSort === "rating" ||
    rawSort === "title" ||
    rawSort === "relevance"
      ? rawSort
      : "relevance";

  const filters: V2SearchFilters = {};
  const kinds = splitCsvParam(searchParams.get("kind"));
  const domains = splitCsvParam(searchParams.get("domain"));
  const stances = splitCsvParam(searchParams.get("stance"));
  const consumptionStates = splitCsvParam(searchParams.get("consumptionState"));
  const collectionId = searchParams.get("collectionId")?.trim();
  const minRatingRaw = searchParams.get("minRating");

  if (kinds) filters.kinds = kinds;
  if (domains) filters.domains = domains;
  if (stances) filters.stances = stances;
  if (consumptionStates) filters.consumptionStates = consumptionStates;
  if (collectionId) filters.collectionId = collectionId;
  if (parseBoolParam(searchParams.get("missingPhoto"))) filters.missingPhoto = true;
  if (parseBoolParam(searchParams.get("memos"))) filters.memosOnly = true;
  if (parseBoolParam(searchParams.get("excludeCloset"))) filters.excludeCloset = true;
  if (parseBoolParam(searchParams.get("excludeMyStuff"))) filters.excludeMyStuff = true;
  if (parseBoolParam(searchParams.get("excludeWearLogs"))) filters.excludeWearLogs = true;
  if (minRatingRaw !== null && !Number.isNaN(Number(minRatingRaw))) {
    filters.minRating = Number(minRatingRaw);
  }

  const v2 = await searchV2Items(db, {
    ownerId,
    query,
    limit,
    relatedLimit,
    browseWhenEmpty: browseEmpty,
    sort,
    semantic: isSemanticParam !== "false" && !filters.memosOnly,
    filters: Object.keys(filters).length > 0 ? filters : undefined,
    client: options?.client,
  });

  const hydratedCards = includeCards
    ? hydrateV2ItemsAsLegacyCards(
        db,
        v2.directMatches.map((m) => m.itemId)
      )
    : undefined;
  const hydratedRelatedCards =
    includeCards && v2.relatedItems.length > 0
      ? hydrateV2ItemsAsLegacyCards(
          db,
          v2.relatedItems.map((r) => r.itemId)
        )
      : undefined;

  const cardById = new Map(
    (hydratedCards ?? []).map((card) => [card.save.id, card] as const)
  );
  const relatedCardById = new Map(
    (hydratedRelatedCards ?? []).map((card) => [card.save.id, card] as const)
  );

  const legacyDirect = v2.directMatches.map((m) => {
    const legacy = mapV2KindToLegacy(m.kind as ItemKind, m.subtype);
    const card = cardById.get(m.itemId);
    return {
      saveId: m.itemId,
      title: m.title,
      summary: m.subtitle ?? m.brandOrCreator ?? null,
      heroImageUrl: m.heroImageUrl,
      typePath: legacy.typePath,
      coreType: legacy.coreType,
      isPrivateMemo: Boolean(m.isEncrypted),
      score: m.score,
      semanticScore: Math.max(0, m.semanticCos),
      lexicalScore: m.ftsRank !== null ? 1 : 0,
      kind: m.kind,
      subtype: m.subtype,
      stance: m.stance,
      primaryDomain: m.primaryDomain,
      reasons: m.reasons,
      matchGroup: "direct" as const,
      ...(card ? { card } : {}),
    };
  });

  const legacyRelated = v2.relatedItems.map((r) => {
    const legacy = mapV2KindToLegacy(r.kind as ItemKind, r.subtype);
    const card = relatedCardById.get(r.itemId);
    return {
      saveId: r.itemId,
      title: r.title,
      summary: r.brandOrCreator ?? null,
      heroImageUrl: r.heroImageUrl,
      typePath: legacy.typePath,
      coreType: legacy.coreType,
      isPrivateMemo: false,
      score: r.score,
      semanticScore: Math.max(0, r.centeredCos),
      lexicalScore: 0,
      kind: r.kind,
      subtype: r.subtype,
      stance: r.stance,
      primaryDomain: r.primaryDomain,
      edgeType: r.edgeType,
      reasons: r.reasons,
      matchGroup: "related" as const,
      ...(card ? { card } : {}),
    };
  });

  const results = [...legacyDirect, ...legacyRelated];
  const facetCounts = computeV2VaultFacetCounts(db, ownerId);

  return {
    success: true,
    schemaVersion: 2 as const,
    query: v2.query,
    mode: v2.mode,
    anchorItemId: v2.anchorItemId,
    totalDirectMatches: v2.totalDirectMatches ?? v2.directMatches.length,
    directMatches: v2.directMatches,
    relatedItems: v2.relatedItems,
    facetCounts,
    ...(hydratedCards ? { cards: hydratedCards } : {}),
    ...(hydratedRelatedCards ? { relatedCards: hydratedRelatedCards } : {}),
    timingMs: v2.timingMs,
    count: results.length,
    results,
  };
}
