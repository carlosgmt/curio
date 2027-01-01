import type Database from "better-sqlite3";
import { parseLetterboxdRssXml } from "@/lib/sync/letterboxdRss";
import type { ChefExportRecipe } from "@/lib/sync/chef";
import type { ClosetGarmentPayload, ClosetOutfitPayload } from "@/lib/sync/closet";
import { enqueueInferEdgesJob } from "@/lib/v2/edges/infer";
import { scheduleDebouncedV2Drain } from "@/lib/v2/jobs/drainer";
import {
  mapChefToV2Record,
  mapClosetToV2Batch,
  mapLetterboxdToV2Record,
  type ChefRecipeRaw,
  type ClosetGarmentRaw,
  type ClosetOutfitRaw,
} from "@/lib/v2/sync/adapters";
import { runV2SyncBatch, updateSyncConnector } from "@/lib/v2/sync/engine";
import { toCurioClosetMediaUrl } from "@/lib/v2/projection/mediaUrl";
import {
  drainPurchaseHubPushJobs,
  getPurchaseHubApiBaseUrl,
  mapPurchaseHubItemToV2Record,
  type PurchaseHubRawItem,
} from "@/lib/v2/sync/purchaseHub";

function safeJsonParse<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function getV2SyncConnectorStatus(
  db: Database.Database,
  ownerId: string,
  sourceSystem: string,
  configuredUrl?: string
) {
  const row = db
    .prepare(
      `SELECT status, account_handle, cursor_json, last_synced_at, last_error, updated_at
       FROM sync_connectors
       WHERE owner_id = ? AND source_system = ?
       LIMIT 1`
    )
    .get(ownerId, sourceSystem) as
    | {
        status: string;
        account_handle: string | null;
        cursor_json: string;
        last_synced_at: string | null;
        last_error: string | null;
        updated_at: string;
      }
    | undefined;

  const cursor = safeJsonParse<Record<string, unknown>>(row?.cursor_json, {});
  return {
    schemaVersion: 2 as const,
    configuredUrl: configuredUrl ?? null,
    status: row?.status ?? "unconfigured",
    accountHandle: row?.account_handle ?? null,
    lastSyncedAt: row?.last_synced_at ?? null,
    lastError: row?.last_error ?? null,
    lastDigest: typeof cursor.digest === "string" ? cursor.digest : null,
    lastResult: cursor.lastCounts ?? null,
    cursor,
  };
}

export async function syncPurchaseHubV2(
  db: Database.Database,
  ownerId: string,
  options?: {
    force?: boolean;
    purchaseHubApiUrl?: string;
    ownerScopes?: string[];
    timeoutMs?: number;
    fetchFn?: typeof fetch;
  }
) {
  const fetchFn = options?.fetchFn ?? fetch;
  const baseUrl = (options?.purchaseHubApiUrl || getPurchaseHubApiBaseUrl()).replace(/\/+$/, "");
  const timeoutMs = options?.timeoutMs ?? 6000;
  const scopes =
    options?.ownerScopes && options.ownerScopes.length > 0
      ? options.ownerScopes.join(",")
      : "home,personal";

  // Best-effort drain pending local-to-PH pushes before pulling snapshot
  await drainPurchaseHubPushJobs(db, {
    baseUrl,
    fetchFn,
    timeoutMs,
    maxJobs: 25,
  }).catch(() => null);

  let payload: { digest?: string; items?: PurchaseHubRawItem[] };
  try {
    const res = await fetchFn(
      `${baseUrl}/api/sync/curio?owner_scopes=${encodeURIComponent(scopes)}`,
      {
        signal: AbortSignal.timeout(timeoutMs),
        headers: { Accept: "application/json" },
      }
    );
    if (!res.ok) {
      throw new Error(`Purchase Hub API returned ${res.status}`);
    }
    payload = (await res.json()) as { digest?: string; items?: PurchaseHubRawItem[] };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    updateSyncConnector(db, ownerId, "purchase_hub", {
      status: "error",
      lastError: msg.slice(0, 500),
    });
    throw err;
  }

  const rawItems = Array.isArray(payload.items) ? payload.items : [];
  const records = rawItems
    .filter((item): item is PurchaseHubRawItem => Boolean(item && item.product_id))
    .map((item) => mapPurchaseHubItemToV2Record(item));

  const res = runV2SyncBatch(db, ownerId, {
    sourceSystem: "purchase_hub",
    supportsFullSnapshotPrune: true,
    records,
  });

  const digest = payload.digest || `purchase-hub-${records.length}`;
  updateSyncConnector(db, ownerId, "purchase_hub", {
    status: "ok",
    supportsFullSnapshotPrune: true,
    cursor: { digest, lastCounts: res },
    lastError: null,
  });

  if (res.created > 0 || res.updated > 0) {
    enqueueInferEdgesJob(db, ownerId);
  }
  scheduleDebouncedV2Drain(db);

  return {
    synced: true,
    schemaVersion: 2 as const,
    digest,
    syncedAt: new Date().toISOString(),
    ...res,
  };
}

function normalizeClosetGarmentPayload(g: ClosetGarmentPayload): ClosetGarmentRaw {
  return {
    id: g.id,
    name: g.name?.trim() || `Garment ${g.id}`,
    type: g.type ?? null,
    subtype: g.subtype ?? null,
    color: g.color ?? null,
    pattern: g.pattern ?? null,
    material: g.material ?? null,
    brand: g.brand ?? null,
    style: g.style ?? null,
    season: g.season ?? null,
    size: g.size ?? null,
    is_waterproof: g.is_waterproof !== null && g.is_waterproof !== undefined ? Boolean(g.is_waterproof) : undefined,
    is_favorite: g.is_favorite !== null && g.is_favorite !== undefined ? Boolean(g.is_favorite) : undefined,
    is_retired: g.is_retired !== null && g.is_retired !== undefined ? Boolean(g.is_retired) : undefined,
    in_laundry: g.in_laundry !== null && g.in_laundry !== undefined ? Boolean(g.in_laundry) : undefined,
    wear_count: g.wear_count ?? g.times_worn ?? 0,
    last_worn: g.last_worn ?? null,
    cost_per_wear: g.cost_per_wear ?? null,
    purchase_date: g.purchase_date ?? null,
    price: g.price ?? null,
    currency: g.currency ?? null,
    source_url: g.source_url ?? null,
    notes: g.notes ?? null,
    photo_url: toCurioClosetMediaUrl("garments", g.photo_path ?? g.image ?? null),
    cutout_url: toCurioClosetMediaUrl("cutouts", g.cutout_path ?? g.cutout ?? null),
    updated_at: g.updated_at ?? null,
  };
}

function normalizeClosetOutfitPayload(o: ClosetOutfitPayload): ClosetOutfitRaw {
  return {
    id: o.id,
    date: o.date ?? null,
    name: o.name ?? null,
    kind: o.kind ?? null,
    occasion: o.occasion ?? null,
    weather: o.weather ?? null,
    temp_c: o.temp_c ?? null,
    location: o.location ?? null,
    notes: o.notes ?? null,
    photo_url:
      toCurioClosetMediaUrl("covers", o.cover_path ?? null) ??
      toCurioClosetMediaUrl("outfits", o.photo_path ?? null) ??
      null,
    items: Array.isArray(o.items) ? o.items.map((it) => ({ id: it.id })) : [],
  };
}

export async function syncClosetV2(
  db: Database.Database,
  ownerId: string,
  options?: {
    closetApiUrl?: string;
    timeoutMs?: number;
    fetchFn?: typeof fetch;
  }
) {
  const fetchFn = options?.fetchFn ?? fetch;
  const baseUrl = (
    options?.closetApiUrl ||
    process.env.CLOSET_API_URL ||
    "http://host.docker.internal:8710"
  ).replace(/\/+$/, "");
  const timeoutMs = options?.timeoutMs ?? 6000;

  let garmentsRaw: unknown;
  let outfitsRaw: unknown;
  try {
    const [gRes, oRes] = await Promise.all([
      fetchFn(`${baseUrl}/api/garments?limit=500`, {
        signal: AbortSignal.timeout(timeoutMs),
        headers: { Accept: "application/json" },
      }),
      fetchFn(`${baseUrl}/api/outfits?limit=500&kind=all`, {
        signal: AbortSignal.timeout(timeoutMs),
        headers: { Accept: "application/json" },
      }),
    ]);
    if (!gRes.ok || !oRes.ok) {
      throw new Error(`Closet API returned HTTP ${gRes.status}/${oRes.status}`);
    }
    garmentsRaw = await gRes.json();
    outfitsRaw = await oRes.json();
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    updateSyncConnector(db, ownerId, "closet", {
      status: "error",
      lastError: msg.slice(0, 500),
    });
    throw err;
  }

  const rawGarmentList: ClosetGarmentPayload[] = Array.isArray(garmentsRaw)
    ? garmentsRaw
    : Array.isArray((garmentsRaw as { items?: unknown })?.items)
    ? ((garmentsRaw as { items: ClosetGarmentPayload[] }).items)
    : [];
  const rawOutfitList: ClosetOutfitPayload[] = Array.isArray(outfitsRaw)
    ? outfitsRaw
    : Array.isArray((outfitsRaw as { items?: unknown })?.items)
    ? ((outfitsRaw as { items: ClosetOutfitPayload[] }).items)
    : [];

  const garments = rawGarmentList.map(normalizeClosetGarmentPayload);
  const outfits = rawOutfitList.map(normalizeClosetOutfitPayload);
  const { records, edges } = mapClosetToV2Batch(garments, outfits);

  const res = runV2SyncBatch(db, ownerId, {
    sourceSystem: "closet",
    supportsFullSnapshotPrune: true,
    records,
    edges,
  });

  const digest = `closet-${garments.length}-${outfits.length}`;
  updateSyncConnector(db, ownerId, "closet", {
    status: "ok",
    supportsFullSnapshotPrune: true,
    cursor: { digest, lastCounts: res },
    lastError: null,
  });
  scheduleDebouncedV2Drain(db);

  return {
    synced: true,
    schemaVersion: 2 as const,
    garmentsSynced: garments.length,
    outfitsSynced: outfits.length,
    connectionsSynced: res.edgesSynced,
    prunedSaves: res.archived,
    prunedEntities: res.tombstoned,
    digest,
    syncedAt: new Date().toISOString(),
    ...res,
  };
}

function normalizeChefExportRecipe(r: ChefExportRecipe): ChefRecipeRaw {
  return {
    slug: r.slug,
    title: r.title,
    description: r.description ?? null,
    status: r.status,
    source_type: r.source_type ?? null,
    source_ref: r.source_ref ?? null,
    servings: r.servings ?? null,
    meal_types: r.meal_types ?? null,
    cuisine: r.cuisine ?? null,
    image_path: r.image_path ?? null,
    primary_protein: r.primary_protein ?? null,
    carb_base: r.carb_base ?? null,
    kid_friendly: r.kid_friendly ?? null,
    spice_level: r.spice_level ?? null,
    allergens: r.allergens ?? null,
    diet_flags: r.diet_flags ?? null,
    thermal_profile: r.thermal_profile ?? null,
    seasonality_mode: r.seasonality_mode ?? null,
    peak_seasons: r.peak_seasons ?? null,
    in_season_now: r.in_season_now ?? null,
    carb_load: r.carb_load ?? null,
    health_tier: r.health_tier ?? null,
    nutrition_traits: r.nutrition_traits ?? null,
    active_prep_min: r.active_prep_min ?? null,
    passive_cook_min: r.passive_cook_min ?? null,
    total_time_min: r.total_time_min ?? null,
    effort_tier: r.effort_tier ?? null,
    free_tags: r.free_tags ?? null,
    chef_notes: r.chef_notes ?? null,
    variations: r.variations ?? null,
    pairs_with: r.pairs_with ?? null,
    times_cooked: r.times_cooked ?? null,
    keep_prior_count: r.keep_prior_count ?? null,
    last_cooked_at: r.last_cooked_at ?? null,
    ingredients: Array.isArray(r.ingredients)
      ? r.ingredients
          .map((ing) => ({
            name: (ing.display_name || ing.name || ing.raw_text || "").trim(),
            quantity: ing.amount_min ?? null,
            unit: ing.unit ?? null,
            note: ing.prep_note ?? null,
          }))
          .filter((ing) => Boolean(ing.name))
      : [],
    steps: Array.isArray(r.steps) ? r.steps : [],
    updated_at: r.updated_at ?? null,
  };
}

export async function syncChefV2(
  db: Database.Database,
  ownerId: string,
  options?: {
    chefApiUrl?: string;
    timeoutMs?: number;
    fetchFn?: typeof fetch;
  }
) {
  const fetchFn = options?.fetchFn ?? fetch;
  const baseUrl = (
    options?.chefApiUrl ||
    process.env.CHEF_API_URL ||
    "http://host.docker.internal:8720"
  ).replace(/\/+$/, "");
  const timeoutMs = options?.timeoutMs ?? 6000;

  let payload: { digest?: string; recipes?: ChefExportRecipe[] };
  try {
    const res = await fetchFn(`${baseUrl}/api/recipes/export`, {
      signal: AbortSignal.timeout(timeoutMs),
      headers: { Accept: "application/json" },
    });
    if (!res.ok) {
      throw new Error(`Chef UI API returned ${res.status}`);
    }
    payload = (await res.json()) as { digest?: string; recipes?: ChefExportRecipe[] };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    updateSyncConnector(db, ownerId, "chef", {
      status: "error",
      lastError: msg.slice(0, 500),
    });
    throw err;
  }

  const rawRecipes = Array.isArray(payload.recipes) ? payload.recipes : [];
  const records = rawRecipes
    .filter((r) => Boolean(r && r.slug && r.title))
    .map((r) => mapChefToV2Record(normalizeChefExportRecipe(r)));

  const res = runV2SyncBatch(db, ownerId, {
    sourceSystem: "chef",
    supportsFullSnapshotPrune: true,
    records,
  });

  const digest = payload.digest || `chef-${records.length}`;
  updateSyncConnector(db, ownerId, "chef", {
    status: "ok",
    supportsFullSnapshotPrune: true,
    cursor: { digest, lastCounts: res },
    lastError: null,
  });
  scheduleDebouncedV2Drain(db);

  return {
    synced: true,
    schemaVersion: 2 as const,
    digest,
    syncedAt: new Date().toISOString(),
    ...res,
  };
}

export async function syncLetterboxdV2(
  db: Database.Database,
  ownerId: string,
  rawUsername: string,
  options?: { timeoutMs?: number; fetchFn?: typeof fetch }
) {
  const username = rawUsername
    .trim()
    .replace(/^@/, "")
    .replace(/^https?:\/\/(?:www\.)?letterboxd\.com\//i, "")
    .replace(/\/.*$/, "");
  if (!username) {
    throw new Error("Letterboxd username cannot be empty");
  }

  const fetchFn = options?.fetchFn ?? fetch;
  const timeoutMs = options?.timeoutMs ?? 8000;
  const rssUrl = `https://letterboxd.com/${encodeURIComponent(username)}/rss/`;

  let xml: string;
  try {
    const res = await fetchFn(rssUrl, {
      signal: AbortSignal.timeout(timeoutMs),
      headers: { "User-Agent": "Curio/2.0 (+https://curio.local)" },
    });
    if (!res.ok) {
      throw new Error(`Letterboxd RSS returned ${res.status}`);
    }
    xml = await res.text();
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    updateSyncConnector(db, ownerId, "letterboxd", {
      status: "error",
      accountHandle: username,
      lastError: msg.slice(0, 500),
    });
    throw err;
  }

  const parsed = parseLetterboxdRssXml(xml);
  const records = parsed.map((item) =>
    mapLetterboxdToV2Record({
      slug: item.slug,
      filmTitle: item.filmTitle,
      filmYear: item.filmYear ?? null,
      genres: item.genres,
      memberRating: item.memberRating ?? null,
      watchedDate: item.watchedDate ?? null,
      rewatch: item.rewatch,
      isWatchlist: item.isWatchlist,
      tmdbId: item.tmdbId ?? null,
      posterUrl: item.posterUrl ?? null,
      reviewText: item.reviewText ?? null,
      letterboxdUrl: item.canonicalFilmUrl,
      letterboxdTags: item.letterboxdTags,
    })
  );

  const res = runV2SyncBatch(db, ownerId, {
    sourceSystem: "letterboxd",
    supportsFullSnapshotPrune: false,
    records,
    accountHandle: username,
  });

  updateSyncConnector(db, ownerId, "letterboxd", {
    status: "ok",
    accountHandle: username,
    supportsFullSnapshotPrune: false,
    cursor: { letterboxdUsername: username, fetchedCount: parsed.length },
    lastError: null,
  });
  scheduleDebouncedV2Drain(db);

  return {
    schemaVersion: 2 as const,
    username,
    fetchedCount: parsed.length,
    watchedCount: parsed.filter((i) => !i.isWatchlist).length,
    watchlistCount: parsed.filter((i) => Boolean(i.isWatchlist)).length,
    createdEntities: res.created,
    createdSaves: res.created,
    updatedSaves: res.updated,
    syncedAt: new Date().toISOString(),
  };
}
