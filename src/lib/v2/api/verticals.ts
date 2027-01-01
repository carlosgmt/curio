import fs from "node:fs";
import path from "node:path";
import type Database from "better-sqlite3";
import crypto from "crypto";
import type { ItemKind } from "@/db/v2/facets";
import { cleanCommercialBookTitle, normalizeDateString, readingStatusToShelf } from "@/lib/books/library";
import { resolveBook } from "@/lib/enrichment/providers/books";
import { resolveFilm } from "@/lib/enrichment/providers/cinema";
import { normalizeEntityString } from "@/lib/enrichment/universalDiscovery";
import { parseFilmAffinityCSV, parseFilmAffinityHtml } from "@/lib/importers/filmaffinity";
import { parseGoodreadsCSV } from "@/lib/importers/goodreads";
import { parseLetterboxdCSV } from "@/lib/importers/letterboxd";
import { releaseLocalLlmModel } from "@/lib/llm/client";
import type { SyncFetchFn } from "@/lib/sync/engine";
import {
  clearInstagramAuthRecord,
  getInstagramAuthRecord,
  setInstagramAuthRecord,
} from "@/lib/sync/instagramAuthStore";
import {
  fetchInstagramSavedPosts,
  InstagramAuthExpiredError,
  InstagramChallengeError,
  type InstagramSavedPost,
} from "@/lib/sync/instagramClient";
import { classifyInstagramPost, type UserBoardHint } from "@/lib/sync/instagramClassifier";
import {
  archiveInstagramPostMedia,
  resolveInstagramMediaBaseDir,
  type ArchivedInstagramMedia,
  type ArchivedMediaItem,
} from "@/lib/sync/instagramMedia";
import { INSTAGRAM_ROOT_BOARD_SLUG, slugifyCollectionName } from "@/lib/sync/instagram";
import { handleV2BatchImport, handleV2InstagramImport } from "@/lib/v2/api/capture";
import type { HandlerResponse } from "@/lib/v2/api/items";
import {
  addItemToCollection,
  createCollection,
  refreshCollectionItemCount,
} from "@/lib/v2/collections/service";
import { captureV2Item } from "@/lib/v2/ingest/capture";
import { scheduleDebouncedV2Drain } from "@/lib/v2/jobs/drainer";
import { upsertCommerceOffer, upsertIdentifiers } from "@/lib/v2/ingest/resolver";
import { archiveItem, getItemDetails, updateItem } from "@/lib/v2/items/service";
import { pushInstagramRecipeToChef } from "@/lib/v2/sync/pushInstagramRecipeToChef";
import { mapLegacyTypePathToV2Kind } from "@/lib/v2/projection/archetypeMap";
import {
  getV2CinemaFilmsPayload,
  getV2LibraryBooksPayload,
} from "@/lib/v2/projection/legacyViews";
import {
  getV2SyncConnectorStatus,
  syncChefV2,
  syncClosetV2,
  syncLetterboxdV2,
  syncPurchaseHubV2,
} from "@/lib/v2/sync/runners";

function safeJsonParse<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function getV2ConnectorRow(
  db: Database.Database,
  ownerId: string,
  sourceSystem: string
) {
  return db
    .prepare(
      `SELECT id, status, account_handle, cursor_json, last_synced_at, last_error, updated_at
       FROM sync_connectors WHERE owner_id = ? AND source_system = ? LIMIT 1`
    )
    .get(ownerId, sourceSystem) as
    | {
        id: string;
        status: string;
        account_handle: string | null;
        cursor_json: string;
        last_synced_at: string | null;
        last_error: string | null;
        updated_at: string;
      }
    | undefined;
}

export function upsertV2ConnectorState(
  db: Database.Database,
  ownerId: string,
  sourceSystem: string,
  patch: {
    status?: "ok" | "expired" | "challenge" | "error" | "unconfigured";
    accountHandle?: string | null;
    lastSyncedAt?: string | null;
    lastError?: string | null;
    cursor?: Record<string, unknown>;
  }
): void {
  const existing = getV2ConnectorRow(db, ownerId, sourceSystem);
  const nextStatus = patch.status ?? (existing?.status as any) ?? "unconfigured";
  const nextHandle =
    patch.accountHandle !== undefined
      ? patch.accountHandle
      : existing?.account_handle ?? null;
  const nextSyncedAt =
    patch.lastSyncedAt !== undefined
      ? patch.lastSyncedAt
      : existing?.last_synced_at ?? null;
  const nextError =
    patch.lastError !== undefined ? patch.lastError : existing?.last_error ?? null;
  const nextCursor =
    patch.cursor !== undefined
      ? JSON.stringify(patch.cursor)
      : existing?.cursor_json ?? "{}";

  db.prepare(
    `INSERT INTO sync_connectors (
      id, owner_id, source_system, status, account_handle,
      supports_full_snapshot_prune, cursor_json, last_synced_at, last_error, updated_at
    ) VALUES (?, ?, ?, ?, ?, 0, ?, ?, ?, datetime('now'))
    ON CONFLICT(owner_id, source_system) DO UPDATE SET
      status = excluded.status,
      account_handle = excluded.account_handle,
      cursor_json = excluded.cursor_json,
      last_synced_at = excluded.last_synced_at,
      last_error = excluded.last_error,
      updated_at = datetime('now')`
  ).run(
    existing?.id ?? crypto.randomUUID(),
    ownerId,
    sourceSystem,
    nextStatus,
    nextHandle,
    nextCursor,
    nextSyncedAt,
    nextError
  );
}

// --- Unified Sync Orchestrator ---

const V2_SYNC_SOURCES = [
  "purchase_hub",
  "closet",
  "chef",
  "letterboxd",
  "instagram",
  "music_digest",
] as const;

export function handleV2SyncListStatuses(db: Database.Database, ownerId: string) {
  const sources = V2_SYNC_SOURCES.map((sourceId) => ({
    sourceId,
    ...getV2SyncConnectorStatus(db, ownerId, sourceId),
  }));
  return { success: true, sources };
}

export async function handleV2SyncRun(
  db: Database.Database,
  ownerId: string,
  sourceId?: string,
  opts?: { force?: boolean }
) {
  const runOne = async (id: string) => {
    if (id === "purchase_hub" || id === "purchase-hub") {
      return syncPurchaseHubV2(db, ownerId, { force: opts?.force });
    }
    if (id === "closet") {
      return syncClosetV2(db, ownerId);
    }
    if (id === "chef") {
      return syncChefV2(db, ownerId);
    }
    if (id === "letterboxd") {
      const conn = getV2ConnectorRow(db, ownerId, "letterboxd");
      if (!conn?.account_handle) {
        return { skipped: true, reason: "letterboxd_unconfigured" };
      }
      return syncLetterboxdV2(db, ownerId, conn.account_handle);
    }
    if (id === "instagram") {
      return { skipped: true, reason: "use_instagram_sync_endpoint" };
    }
    if (id === "music_digest" || id === "music-digest") {
      return { skipped: true, reason: "push_via_host_music_pipeline" };
    }
    throw new Error(`Unknown sync source: ${id}`);
  };

  if (sourceId) {
    const result = await runOne(sourceId);
    return { success: true, result };
  }

  const results: Record<string, unknown> = {};
  const errors: Record<string, string> = {};
  for (const id of V2_SYNC_SOURCES) {
    try {
      results[id] = await runOne(id);
    } catch (err: unknown) {
      errors[id] = err instanceof Error ? err.message : "Sync failed";
    }
  }
  return { success: true, results, errors };
}

// --- Instagram Auth & Sync ---

export function handleV2InstagramGet(db: Database.Database, ownerId: string) {
  const conn = getV2ConnectorRow(db, ownerId, "instagram");
  const authRec = getInstagramAuthRecord(ownerId);
  const hasCookie = Boolean(authRec?.cookie);
  return {
    success: true,
    configured: hasCookie,
    instagramUsername: authRec?.igUsername || conn?.account_handle || null,
    hasCookie,
    authStatus: conn?.status && conn.status !== "unconfigured" ? conn.status : hasCookie ? "ok" : "unconfigured",
    lastError: conn?.last_error ?? null,
    lastSyncedAt: conn?.last_synced_at ?? null,
    boardSlug: INSTAGRAM_ROOT_BOARD_SLUG,
  };
}

export function handleV2InstagramAuthPost(
  db: Database.Database,
  ownerId: string,
  opts: { cookie: string; igUsername?: string }
) {
  const stored = setInstagramAuthRecord(ownerId, {
    cookie: opts.cookie,
    igUsername: opts.igUsername,
  });
  upsertV2ConnectorState(db, ownerId, "instagram", {
    status: "ok",
    accountHandle: opts.igUsername ?? undefined,
    lastError: null,
  });
  return {
    success: true,
    configured: true,
    updatedAt: stored.updatedAt,
  };
}

export function handleV2InstagramDelete(db: Database.Database, ownerId: string) {
  clearInstagramAuthRecord(ownerId);
  upsertV2ConnectorState(db, ownerId, "instagram", {
    status: "unconfigured",
    lastError: null,
  });
  return { success: true };
}

const V2_SILHOUETTE_BY_KIND: Record<ItemKind, string> = {
  place: "map_pass",
  recipe: "recipe_card",
  book: "book_jacket",
  film: "tall_portrait",
  game: "tall_portrait",
  music: "square_sleeve",
  garment: "garment_hanger",
  outfit: "outfit_card",
  wine: "wine_bottle",
  artwork: "art_frame",
  note: "quote_card",
  media_clip: "landscape_label",
  product: "product_card",
  software: "product_card",
  kit: "product_card",
  creator: "product_card",
};

function mapIgTypePathToV2(typePath: string): {
  kind: ItemKind;
  subtype: string | null;
  silhouette: string;
} {
  const normalized = typePath.trim().toLowerCase();
  if (normalized === "/product/watch") {
    return { kind: "product", subtype: "watch", silhouette: "product_card" };
  }
  if (normalized === "/product/cosmetics") {
    return { kind: "product", subtype: "cosmetics", silhouette: "product_card" };
  }
  const { kind, subtype } = mapLegacyTypePathToV2Kind(typePath);
  const silhouette =
    kind === "media_clip" && subtype === "image"
      ? "art_frame"
      : V2_SILHOUETTE_BY_KIND[kind] ?? "product_card";
  return { kind, subtype, silhouette };
}

function buildStrictIgFacets(
  kind: ItemKind,
  post: InstagramSavedPost,
  archived: {
    coverUrl: string | null;
    videoUrl: string | null;
    carouselItems: ArchivedMediaItem[];
  }
): Record<string, unknown> {
  if (kind === "media_clip") {
    const localMediaPaths = Array.from(
      new Set(
        [
          archived.coverUrl,
          archived.videoUrl,
          ...archived.carouselItems.map((c) => c.url),
        ].filter((u): u is string => Boolean(u))
      )
    );
    return {
      platform: "instagram",
      authorHandle: post.authorUsername,
      ...(post.authorFullName ? { authorName: post.authorFullName } : {}),
      mediaType: post.mediaType,
      ...(post.caption ? { caption: post.caption } : {}),
      ...(post.takenAt ? { publishedAt: post.takenAt } : {}),
      ...(post.location?.name ? { locationName: post.location.name } : {}),
      ...(localMediaPaths.length > 0 ? { localMediaPaths } : {}),
    };
  }
  if (kind === "place") {
    const cityVal = post.location?.city || post.location?.name;
    return {
      ...(post.location?.address ? { address: post.location.address } : {}),
      ...(cityVal ? { city: cityVal } : {}),
      ...(typeof post.location?.lat === "number" ? { lat: post.location.lat } : {}),
      ...(typeof post.location?.lng === "number" ? { lng: post.location.lng } : {}),
    };
  }
  if (kind === "note") {
    return {
      ...(post.caption ? { quoteText: post.caption.slice(0, 400) } : {}),
    };
  }
  return {};
}

function isRemoteExpiringIgUrl(url: string | null | undefined): boolean {
  if (!url) return false;
  if (/^https?:\/\/[^/]*(?:fbcdn\.net|cdninstagram\.com)/i.test(url)) return true;
  return !url.startsWith("/curio/api/v1/media/instagram/");
}

function needsStubRepair(row: {
  kind: string;
  subtype: string | null;
  hero_image_url: string | null;
  tag_count: number;
}): boolean {
  if (!row.hero_image_url || isRemoteExpiringIgUrl(row.hero_image_url)) {
    return true;
  }
  return row.kind === "media_clip" && row.subtype === "social_post" && row.tag_count === 0;
}

function hostnameLabel(rawUrl: string): string {
  try {
    return new URL(rawUrl).hostname.replace(/^www\./i, "") || "Link";
  } catch {
    return "Link";
  }
}

export async function handleV2InstagramPost(
  db: Database.Database,
  ownerId: string,
  body: Record<string, any>,
  opts?: {
    fetchFn?: SyncFetchFn;
    mediaFetchFn?: SyncFetchFn;
    delayFn?: (ms: number) => Promise<void>;
    mediaBaseDir?: string;
    skipMediaArchive?: boolean;
    preloadedPosts?: InstagramSavedPost[];
    pushRecipesToChef?: boolean;
    chefApiUrl?: string;
    chefFetchFn?: typeof fetch;
  }
): Promise<HandlerResponse> {
  if (body?.exportJson !== undefined) {
    const res = await handleV2InstagramImport(db, ownerId, body.exportJson);
    upsertV2ConnectorState(db, ownerId, "instagram", {
      status: "ok",
      lastSyncedAt: new Date().toISOString(),
      lastError: null,
    });
    return {
      status: 200,
      body: {
        success: true,
        mode: "export",
        boardSlug: INSTAGRAM_ROOT_BOARD_SLUG,
        ...res,
      },
    };
  }

  if (typeof body?.cookie === "string" && body.cookie.trim()) {
    handleV2InstagramAuthPost(db, ownerId, {
      cookie: body.cookie.trim(),
      igUsername:
        typeof body.igUsername === "string" ? body.igUsername.trim() : undefined,
    });
  }

  const existingAuth = getInstagramAuthRecord(ownerId);
  if (!opts?.preloadedPosts && !existingAuth?.cookie) {
    return {
      status: 400,
      body: {
        error:
          "Instagram session cookie is not configured. Refresh via the Curio Chrome extension or paste your cookie.",
        code: "INSTAGRAM_COOKIE_REQUIRED",
      },
    };
  }

  interface ExistingIgRow {
    shortcode: string;
    item_id: string;
    kind: string;
    subtype: string | null;
    title: string;
    summary: string | null;
    hero_image_url: string | null;
    tag_count: number;
    obs_source_state: string | null;
  }

  const existingRows = db
    .prepare(
      `SELECT idf.value AS shortcode, i.id AS item_id, i.kind, i.subtype, i.title, i.summary, i.hero_image_url,
              (SELECT COUNT(*) FROM item_tags t WHERE t.item_id = i.id) AS tag_count,
              (SELECT o.source_state_json FROM item_observations o
               WHERE o.item_id = i.id AND o.owner_id = idf.owner_id AND o.source_system = 'instagram'
               LIMIT 1) AS obs_source_state
       FROM item_identifiers idf
       JOIN items i ON i.id = idf.item_id
       WHERE idf.owner_id = ? AND idf.namespace = 'ig_shortcode' AND i.archived_at IS NULL`
    )
    .all(ownerId) as ExistingIgRow[];

  const existingByShortcode = new Map<string, ExistingIgRow>();
  const knownShortcodes = new Set<string>();
  for (const row of existingRows) {
    if (!row.shortcode) continue;
    existingByShortcode.set(row.shortcode, row);
    if (!needsStubRepair(row)) {
      knownShortcodes.add(row.shortcode);
    }
  }

  const manualCollections = db
    .prepare(
      `SELECT slug, title FROM collections
       WHERE owner_id = ? AND query_spec_json IS NULL`
    )
    .all(ownerId) as UserBoardHint[];

  const manualUserBoards = manualCollections.filter(
    (c) =>
      c.slug !== INSTAGRAM_ROOT_BOARD_SLUG &&
      !c.slug.startsWith("instagram-") &&
      !c.slug.startsWith("ig-")
  );
  const manualBoardSlugSet = new Set(manualUserBoards.map((b) => b.slug));

  let posts: InstagramSavedPost[];
  let pagesFetched = 0;
  let stoppedEarly = false;
  let nextMaxId: string | null = null;
  let moreAvailable = false;

  try {
    if (opts?.preloadedPosts) {
      posts = opts.preloadedPosts;
    } else {
      const fetched = await fetchInstagramSavedPosts(existingAuth!, {
        maxPages: typeof body?.maxPages === "number" ? body.maxPages : 5,
        startMaxId:
          typeof body?.startMaxId === "string" && body.startMaxId.trim()
            ? body.startMaxId.trim()
            : null,
        knownShortcodes,
        incremental: body?.incremental !== false,
        fetchFn: opts?.fetchFn,
        delayFn: opts?.delayFn,
        onCookieUpdate: (mergedCookie) => {
          setInstagramAuthRecord(ownerId, {
            cookie: mergedCookie,
            igUsername: existingAuth?.igUsername,
          });
        },
      });
      posts = fetched.posts;
      pagesFetched = fetched.pagesFetched;
      stoppedEarly = fetched.stoppedEarly;
      nextMaxId = fetched.nextMaxId;
      moreAvailable = fetched.moreAvailable;
    }
  } catch (err) {
    if (err instanceof InstagramAuthExpiredError) {
      upsertV2ConnectorState(db, ownerId, "instagram", {
        status: "expired",
        lastError: err.message,
      });
    } else if (err instanceof InstagramChallengeError) {
      upsertV2ConnectorState(db, ownerId, "instagram", {
        status: "challenge",
        lastError: err.message,
      });
    } else {
      upsertV2ConnectorState(db, ownerId, "instagram", {
        status: "error",
        lastError: err instanceof Error ? err.message : "Instagram sync failed",
      });
    }
    throw err;
  }

  const existingParent = db
    .prepare(`SELECT id FROM collections WHERE owner_id = ? AND slug = 'instagram-saves' LIMIT 1`)
    .get(ownerId) as { id: string } | undefined;
  const rootId = existingParent
    ? existingParent.id
    : createCollection(db, ownerId, {
        title: "Instagram Saves",
        slug: "instagram-saves",
        visibility: "PRIVATE",
        querySpec: { sources: ["instagram"] },
      }).id;

  const mediaBaseDir = resolveInstagramMediaBaseDir(opts?.mediaBaseDir);
  const maxNewItems =
    typeof body?.maxNewItems === "number"
      ? Math.max(1, body.maxNewItems)
      : opts?.preloadedPosts
      ? Number.POSITIVE_INFINITY
      : 25;

  let createdSaves = 0;
  let updatedSaves = 0;
  let repairedSaves = 0;
  let mediaArchivedCount = 0;
  let recipesPushedToChef = 0;
  let newItemsProcessed = 0;
  let hasMoreUnprocessed = false;
  let usedLlmInBatch = false;
  const shouldPushToChef =
    opts?.pushRecipesToChef ??
    (Boolean(opts?.chefFetchFn) ||
      (process.env.NODE_ENV !== "test" && process.env.BUN_ENV !== "test"));

  try {
    for (const post of posts) {
      const existing = existingByShortcode.get(post.shortcode);
      const repairExisting = Boolean(existing && needsStubRepair(existing));

      if (!existing && newItemsProcessed >= maxNewItems) {
        hasMoreUnprocessed = true;
        continue;
      }
      if (!existing) {
        newItemsProcessed++;
      }

      const safeCode = post.shortcode.replace(/[^A-Za-z0-9_-]/g, "") || "post";
      const hasMediaOnDisk = fs.existsSync(path.join(/*turbopackIgnore: true*/ mediaBaseDir, safeCode));
      const shouldArchiveMedia =
        !opts?.skipMediaArchive &&
        Boolean(post.coverUrl || post.videoUrl || post.carouselAssets.length > 0) &&
        (!existing ||
          !existing.hero_image_url?.startsWith("/curio/api/v1/media/instagram/") ||
          !hasMediaOnDisk);

      let archived: ArchivedInstagramMedia = {
        coverUrl: null,
        videoUrl: null,
        carouselItems: [],
        bytesWritten: 0,
        warnings: [],
      };
      if (shouldArchiveMedia) {
        archived = await archiveInstagramPostMedia(post, {
          fetchFn: opts?.mediaFetchFn ?? opts?.fetchFn,
          baseDir: mediaBaseDir,
        });
        if (archived.bytesWritten > 0) {
          mediaArchivedCount++;
        }
      }

      const preservedCoverUrl =
        archived.coverUrl ??
        (existing?.hero_image_url?.startsWith("/curio/api/v1/media/instagram/")
          ? existing.hero_image_url
          : null) ??
        post.coverUrl ??
        null;

      const igSourceState: Record<string, unknown> = {
        shortcode: post.shortcode,
        mediaPk: post.mediaPk,
        permalink: post.permalink,
        mediaType: post.mediaType,
        productType: post.productType ?? null,
        authorUsername: post.authorUsername,
        authorFullName: post.authorFullName ?? null,
        caption: post.caption || "",
        takenAt: post.takenAt ?? null,
        savedAt: post.savedAt ?? null,
        collections: post.collections,
        coverUrl: preservedCoverUrl,
        videoUrl: archived.videoUrl ?? null,
        carouselItems: archived.carouselItems,
        externalLinks: post.externalLinks,
        location: post.location ?? null,
        audioTitle: post.audioTitle ?? null,
        audioArtist: post.audioArtist ?? null,
      };

      const offers: Array<{
        merchantName: string;
        offerUrl: string;
        isPreferred?: boolean;
      }> = [
        {
          merchantName: "Instagram",
          offerUrl: post.permalink,
          isPreferred: post.externalLinks.length === 0,
        },
        ...post.externalLinks.map((url) => ({
          merchantName: hostnameLabel(url),
          offerUrl: url,
        })),
      ];

      let itemId: string;
      let suggestedBoardSlug: string | null = null;
      let finalKind = existing?.kind ?? "";
      let finalTitle = existing?.title ?? "";
      let finalSummary: string | null = existing?.summary ?? null;

      if (!existing) {
        const classified = await classifyInstagramPost(post, manualUserBoards);
        if (classified.usedLlm) usedLlmInBatch = true;
        const { kind, subtype, silhouette } = mapIgTypePathToV2(classified.typePath);
        const facets = buildStrictIgFacets(kind, post, archived);

        const res = await captureV2Item(db, {
          ownerId,
          channel: "sync",
          sourceSystem: "instagram",
          externalId: post.shortcode,
          kind,
          subtype,
          silhouette,
          title: classified.title,
          summary: classified.summary,
          brandOrCreator: classified.brandOrCreator,
          heroImageUrl: archived.coverUrl ?? post.coverUrl ?? null,
          canonicalUrl: post.permalink,
          sourceUrl: post.permalink,
          stance: classified.wishlist ? "wishlist" : "saved_ref",
          facets,
          tags: classified.tags,
          identifiers: [{ namespace: "ig_shortcode", value: post.shortcode }],
          offers,
          sourceState: igSourceState,
        });
        if (res.action === "created") createdSaves++;
        else updatedSaves++;
        itemId = res.details.item.id;
        suggestedBoardSlug = classified.suggestedBoardSlug;
        finalKind = kind;
        finalTitle = classified.title;
        finalSummary = classified.summary;
      } else if (repairExisting) {
        const classified = await classifyInstagramPost(post, manualUserBoards);
        if (classified.usedLlm) usedLlmInBatch = true;
        const { kind, subtype, silhouette } = mapIgTypePathToV2(classified.typePath);
        const facets = buildStrictIgFacets(kind, post, archived);

        updateItem(
          db,
          existing.item_id,
          ownerId,
          {
            kind,
            subtype,
            silhouette,
            title: classified.title,
            summary: classified.summary,
            brandOrCreator: classified.brandOrCreator,
            heroImageUrl: archived.coverUrl ?? existing.hero_image_url ?? post.coverUrl ?? null,
            stance: classified.wishlist ? "wishlist" : "saved_ref",
            facetsPatch: facets,
            tags: classified.tags,
          },
          { source: "sync", sourceSystem: "instagram" }
        );
        db.prepare(
          `UPDATE item_observations SET source_state_json = ?, last_synced_at = datetime('now')
           WHERE owner_id = ? AND item_id = ? AND source_system = 'instagram'`
        ).run(JSON.stringify(igSourceState), ownerId, existing.item_id);
        for (const off of offers) {
          upsertCommerceOffer(db, {
            itemId: existing.item_id,
            merchantName: off.merchantName,
            offerUrl: off.offerUrl,
            isPreferred: off.isPreferred,
          });
        }
        repairedSaves++;
        updatedSaves++;
        itemId = existing.item_id;
        suggestedBoardSlug = classified.suggestedBoardSlug;
        finalKind = kind;
        finalTitle = classified.title;
        finalSummary = classified.summary;
      } else {
        if (archived.coverUrl && !existing.hero_image_url?.startsWith("/curio/api/v1/media/instagram/")) {
          updateItem(
            db,
            existing.item_id,
            ownerId,
            { heroImageUrl: archived.coverUrl },
            { source: "sync", sourceSystem: "instagram" }
          );
        }
        if (!existing.obs_source_state || existing.obs_source_state === "{}") {
          db.prepare(
            `UPDATE item_observations SET source_state_json = ?, last_synced_at = datetime('now')
             WHERE owner_id = ? AND item_id = ? AND source_system = 'instagram'`
          ).run(JSON.stringify(igSourceState), ownerId, existing.item_id);
        }
        updatedSaves++;
        itemId = existing.item_id;
      }

      if (shouldPushToChef && finalKind === "recipe") {
        const existingState = safeJsonParse<Record<string, unknown>>(existing?.obs_source_state, {});
        const alreadyChefSlug =
          typeof existingState.chefSyncedSlug === "string" && existingState.chefSyncedSlug.trim()
            ? existingState.chefSyncedSlug.trim()
            : null;
        if (!alreadyChefSlug) {
          const pushRes = await pushInstagramRecipeToChef(
            {
              permalink: post.permalink,
              shortcode: post.shortcode,
              title: finalTitle || `Receta de @${post.authorUsername}`,
              caption: post.caption || null,
              summary: finalSummary,
              authorUsername: post.authorUsername,
              authorFullName: post.authorFullName ?? null,
              externalLinks: post.externalLinks,
              coverUrl: preservedCoverUrl,
            },
            {
              chefApiUrl: opts?.chefApiUrl,
              mediaBaseDir,
              fetchFn: opts?.chefFetchFn,
            }
          );
          if (pushRes.ok) {
            const nextState = {
              ...igSourceState,
              chefSyncedSlug: pushRes.slug,
              chefSyncedAt: new Date().toISOString(),
            };
            db.prepare(
              `UPDATE item_observations SET source_state_json = ?, last_synced_at = datetime('now')
               WHERE owner_id = ? AND item_id = ? AND source_system = 'instagram'`
            ).run(JSON.stringify(nextState), ownerId, itemId);
            upsertIdentifiers(db, {
              ownerId,
              itemId,
              identifiers: [{ namespace: "chef_slug", value: pushRes.slug, confidence: 1.0 }],
            });
            recipesPushedToChef++;
          }
        }
      }

      for (const col of post.collections) {
        const colSlug = `ig-${slugifyCollectionName(col.name)}`;
        const found = db
          .prepare(`SELECT id FROM collections WHERE owner_id = ? AND slug = ? LIMIT 1`)
          .get(ownerId, colSlug) as { id: string } | undefined;
        const colId = found
          ? found.id
          : createCollection(db, ownerId, {
              title: col.name,
              slug: colSlug,
              parentId: rootId,
              visibility: "PRIVATE",
            }).id;
        addItemToCollection(db, colId, itemId);
      }

      if (suggestedBoardSlug && manualBoardSlugSet.has(suggestedBoardSlug)) {
        const target = db
          .prepare(`SELECT id FROM collections WHERE owner_id = ? AND slug = ? LIMIT 1`)
          .get(ownerId, suggestedBoardSlug) as { id: string } | undefined;
        if (target) {
          addItemToCollection(db, target.id, itemId);
        }
      }
    }
  } finally {
    if (usedLlmInBatch) {
      await releaseLocalLlmModel();
    }
  }

  refreshCollectionItemCount(db, rootId);

  const syncedAt = new Date().toISOString();
  upsertV2ConnectorState(db, ownerId, "instagram", {
    status: "ok",
    accountHandle: existingAuth?.igUsername ?? undefined,
    lastSyncedAt: syncedAt,
    lastError: null,
  });

  try {
    db.pragma("wal_checkpoint(TRUNCATE)");
  } catch {
    // Non-fatal in :memory: or read-only test contexts
  }
  scheduleDebouncedV2Drain(db);

  return {
    status: 200,
    body: {
      success: true,
      mode: "cookie",
      boardSlug: INSTAGRAM_ROOT_BOARD_SLUG,
      recordsProcessed: posts.length,
      fetchedCount: posts.length,
      createdSaves,
      updatedSaves,
      repairedSaves,
      syncedAt,
      meta: {
        pagesFetched,
        stoppedEarly,
        nextMaxId,
        moreAvailable,
        mediaArchivedCount,
        recipesPushedToChef,
        newItemsProcessed,
        hasMoreUnprocessed,
      },
    },
  };
}

// --- Library (Books, Enrich, Deduplicate, Goodreads) ---

export async function handleV2LogBookPost(
  db: Database.Database,
  ownerId: string,
  input: {
    title: string;
    author?: string | null;
    isbn?: string | null;
    pageCount?: number | null;
    publisher?: string | null;
    year?: number | null;
    coverUrl?: string | null;
    summary?: string | null;
    canonicalUrl?: string | null;
    readingStatus: "WANT_TO_READ" | "READING" | "FINISHED";
    bookSource: "OWNED" | "READ_ONLINE" | "BORROWED" | "GOODREADS";
    format?: "PHYSICAL" | "KINDLE" | "EBOOK" | "AUDIOBOOK" | "ONLINE";
    rating?: number | null;
    dateRead?: string | null;
    personalNotes?: string | null;
    tags?: string[];
    marginQuotes?: string[];
  },
  opts?: { skipNetwork?: boolean }
): Promise<HandlerResponse> {
  const cleaned = cleanCommercialBookTitle(input.title);
  const cleanIsbn = input.isbn?.replace(/[^0-9Xx]/g, "").trim() || undefined;
  let resolvedAuthor = input.author?.trim() || cleaned.authorHint || undefined;
  let resolvedCover = input.coverUrl?.trim() || undefined;
  let resolvedPages = input.pageCount ?? undefined;
  let resolvedPublisher = input.publisher?.trim() || undefined;
  let resolvedYear = input.year ?? undefined;
  let resolvedSummary = input.summary?.trim() || undefined;
  let resolvedIsbn = cleanIsbn;
  let resolvedCanonicalUrl = input.canonicalUrl?.trim() || undefined;

  if (!opts?.skipNetwork && (!resolvedCover || !resolvedPages || !resolvedAuthor)) {
    const resolved = await resolveBook(cleaned.title, {
      authorHint: resolvedAuthor,
      isbnHint: resolvedIsbn,
      yearHint: resolvedYear ?? undefined,
      timeoutMs: 4000,
    }).catch(() => null);
    if (resolved) {
      resolvedAuthor = resolvedAuthor || resolved.author;
      resolvedCover = resolvedCover || resolved.coverUrl;
      resolvedPages = resolvedPages ?? resolved.pageCount;
      resolvedPublisher = resolvedPublisher || resolved.publisher;
      resolvedYear = resolvedYear ?? resolved.releaseYear;
      resolvedIsbn = resolvedIsbn || resolved.isbn;
      resolvedSummary = resolvedSummary || resolved.summary;
      resolvedCanonicalUrl = resolvedCanonicalUrl || resolved.canonicalUrl;
    }
  }

  const finalAuthor = resolvedAuthor || "Unknown Author";
  const isOwned = input.bookSource === "OWNED";
  const consumptionState =
    input.readingStatus === "FINISHED"
      ? "consumed"
      : input.readingStatus === "READING"
      ? "in_progress"
      : "queued";
  const identifiers: Array<{ namespace: string; value: string }> = [];
  if (resolvedIsbn) {
    identifiers.push({
      namespace: resolvedIsbn.length === 13 ? "isbn13" : "isbn10",
      value: resolvedIsbn,
    });
  }

  const res = await captureV2Item(db, {
    ownerId,
    channel: "manual_form",
    sourceSystem: "manual",
    kind: "book",
    subtype: "book",
    silhouette: "book_jacket",
    title: input.title.trim(),
    summary:
      resolvedSummary ||
      `By ${finalAuthor}${resolvedYear ? ` (${resolvedYear})` : ""}`,
    brandOrCreator: finalAuthor,
    year: resolvedYear ?? null,
    primaryDomain: "reading",
    heroImageUrl: resolvedCover ?? null,
    canonicalUrl: resolvedCanonicalUrl ?? null,
    stance: isOwned ? "owned" : input.readingStatus === "WANT_TO_READ" ? "wishlist" : "saved_ref",
    consumptionState,
    personalNotes: input.personalNotes?.trim() || null,
    facets: {
      ...(resolvedPublisher ? { publisher: resolvedPublisher } : {}),
      ...(resolvedPages ? { pageCount: resolvedPages } : {}),
      ...(input.format ? { format: input.format } : {}),
      ...(input.personalNotes ? { obiText: input.personalNotes.trim().slice(0, 140) } : {}),
      ...(input.marginQuotes?.length
        ? { marginQuotes: input.marginQuotes.map((q) => ({ text: q })) }
        : {}),
    },
    tags: [
      "book",
      ...(input.bookSource === "READ_ONLINE" ? ["read-online"] : []),
      ...(input.tags ?? []),
    ],
    identifiers,
    sourceState: {
      readingStatus: input.readingStatus,
      shelf: readingStatusToShelf(input.readingStatus),
      bookSource: input.bookSource,
      owned: isOwned,
      dateRead: normalizeDateString(input.dateRead) ?? null,
    },
  });

  const effectiveDateRead =
    normalizeDateString(input.dateRead) ||
    (input.readingStatus === "FINISHED"
      ? new Date().toISOString().slice(0, 10)
      : null);

  updateItem(
    db,
    res.details.item.id,
    ownerId,
    {
      consumptionState,
      ...(typeof input.rating === "number"
        ? { rating: Math.min(10, Math.max(0, input.rating * 2)) }
        : {}),
      ...(effectiveDateRead ? { consumedAt: effectiveDateRead } : {}),
    },
    { source: "manual" }
  );

  const booksBoard = db
    .prepare(`SELECT id FROM collections WHERE owner_id = ? AND slug = 'books' LIMIT 1`)
    .get(ownerId) as { id: string } | undefined;
  if (!booksBoard) {
    createCollection(db, ownerId, {
      title: "Books",
      slug: "books",
      defaultLayout: "shelf",
      visibility: "PRIVATE",
      querySpec: { kinds: ["book"] },
    });
  }

  const booksPayload = getV2LibraryBooksPayload(db, ownerId);
  const bookView = booksPayload.books.find((b) => b.saveId === res.details.item.id);
  return {
    status: res.action === "created" ? 201 : 200,
    body: {
      success: true,
      book: bookView ?? { saveId: res.details.item.id, title: res.details.item.title },
    },
  };
}

export async function handleV2EnrichBooksPost(db: Database.Database, ownerId: string) {
  const rows = db
    .prepare(
      `SELECT id, title, brand_or_creator, hero_image_url, summary, facets_json
       FROM items
       WHERE owner_id = ? AND kind = 'book' AND archived_at IS NULL AND is_encrypted = 0`
    )
    .all(ownerId) as Array<{
    id: string;
    title: string;
    brand_or_creator: string | null;
    hero_image_url: string | null;
    summary: string | null;
    facets_json: string;
  }>;

  const candidates = rows
    .filter((r) => {
      const f = safeJsonParse<Record<string, unknown>>(r.facets_json, {});
      const creatorLower = (r.brand_or_creator || "").trim().toLowerCase();
      const missingAuthor = !creatorLower || creatorLower === "unknown author";
      return !r.hero_image_url || missingAuthor || !f.pageCount || !r.summary;
    })
    .slice(0, 60);

  let enrichedCount = 0;
  for (const r of candidates) {
    const resolved = await resolveBook(cleanCommercialBookTitle(r.title).title, {
      authorHint: r.brand_or_creator ?? undefined,
      timeoutMs: 4000,
    }).catch(() => null);
    if (!resolved) continue;
    updateItem(
      db,
      r.id,
      ownerId,
      {
        ...(resolved.author && !r.brand_or_creator ? { brandOrCreator: resolved.author } : {}),
        ...(resolved.coverUrl && !r.hero_image_url ? { heroImageUrl: resolved.coverUrl } : {}),
        ...(resolved.summary && !r.summary ? { summary: resolved.summary } : {}),
        facetsPatch: {
          ...(resolved.publisher ? { publisher: resolved.publisher } : {}),
          ...(resolved.pageCount ? { pageCount: resolved.pageCount } : {}),
        },
      },
      { source: "sync", sourceSystem: "library_enrich" }
    );
    enrichedCount++;
  }

  const dedup = handleV2DeduplicateBooksPost(db, ownerId, false);
  return {
    success: true,
    enrichedCount,
    totalChecked: candidates.length,
    mergedSavesRemoved: dedup.mergedSavesRemoved,
  };
}

export function handleV2DeduplicateBooksPost(
  db: Database.Database,
  ownerId: string,
  dryRun = false
) {
  const rows = db
    .prepare(
      `SELECT id, title, brand_or_creator, hero_image_url, summary, stance, rating, created_at
       FROM items
       WHERE owner_id = ? AND kind = 'book' AND archived_at IS NULL AND is_encrypted = 0
       ORDER BY created_at ASC`
    )
    .all(ownerId) as Array<{
    id: string;
    title: string;
    brand_or_creator: string | null;
    hero_image_url: string | null;
    summary: string | null;
    stance: string;
    rating: number | null;
    created_at: string;
  }>;

  const groups = new Map<string, typeof rows>();
  for (const r of rows) {
    const key = `${normalizeEntityString(cleanCommercialBookTitle(r.title).title)}::${normalizeEntityString(r.brand_or_creator || "")}`;
    const list = groups.get(key) ?? [];
    list.push(r);
    groups.set(key, list);
  }

  let mergedGroups = 0;
  let mergedSavesRemoved = 0;
  const duplicates: Array<{ keepId: string; archivedIds: string[]; title: string }> = [];

  for (const group of groups.values()) {
    if (group.length < 2) continue;
    mergedGroups++;
    const sorted = [...group].sort((a, b) => {
      const score = (x: typeof a) =>
        (x.stance === "owned" ? 4 : 0) +
        (x.hero_image_url ? 2 : 0) +
        (x.summary ? 1 : 0) +
        (x.rating !== null ? 1 : 0);
      return score(b) - score(a);
    });
    const keep = sorted[0];
    const dups = sorted.slice(1);
    duplicates.push({
      keepId: keep.id,
      archivedIds: dups.map((d) => d.id),
      title: keep.title,
    });
    if (!dryRun) {
      db.transaction(() => {
        for (const dup of dups) {
          db.prepare(
            `UPDATE OR IGNORE item_observations SET item_id = ? WHERE item_id = ?`
          ).run(keep.id, dup.id);
          db.prepare(
            `UPDATE OR IGNORE item_tags SET item_id = ? WHERE item_id = ?`
          ).run(keep.id, dup.id);
          archiveItem(db, dup.id, ownerId);
          mergedSavesRemoved++;
        }
      })();
    } else {
      mergedSavesRemoved += dups.length;
    }
  }

  return {
    success: true,
    dryRun,
    mergedGroups,
    mergedSavesRemoved,
    duplicates,
  };
}

export async function handleV2GoodreadsSync(
  db: Database.Database,
  ownerId: string,
  method: "GET" | "POST" | "DELETE",
  body?: Record<string, any>
): Promise<HandlerResponse> {
  if (method === "GET") {
    const status = getV2SyncConnectorStatus(db, ownerId, "goodreads");
    return {
      status: 200,
      body: {
        success: true,
        configured: status.status === "ok" || Boolean(status.lastSyncedAt),
        goodreadsUserId: status.accountHandle,
        hasCookie: false,
        authStatus: status.status,
        lastError: status.lastError,
        lastSyncedAt: status.lastSyncedAt,
      },
    };
  }
  if (method === "DELETE") {
    upsertV2ConnectorState(db, ownerId, "goodreads", {
      status: "unconfigured",
      lastError: null,
    });
    return { status: 200, body: { success: true } };
  }

  if (typeof body?.csvText === "string" && body.csvText.trim()) {
    const parsedBooks = parseGoodreadsCSV(body.csvText);
    if (parsedBooks.length === 0) {
      return {
        status: 400,
        body: { error: "No book rows found in Goodreads CSV." },
      };
    }
    const importRes = await handleV2BatchImport(db, ownerId, parsedBooks);
    const syncedAt = new Date().toISOString();
    upsertV2ConnectorState(db, ownerId, "goodreads", {
      status: "ok",
      lastSyncedAt: syncedAt,
      lastError: null,
    });
    return {
      status: 200,
      body: {
        success: true,
        mode: "csv",
        recordsProcessed: parsedBooks.length,
        createdSaves: importRes.insertedCount,
        updatedSaves: importRes.cacheHitCount,
        syncedAt,
      },
    };
  }

  return {
    status: 400,
    body: {
      error: "Goodreads retired unauthenticated RSS feeds. Import your Goodreads library CSV export.",
      code: "GOODREADS_CSV_REQUIRED",
    },
  };
}

// --- Cinema (Films, Enrich, Letterboxd, FilmAffinity) ---

export async function handleV2LogFilmPost(
  db: Database.Database,
  ownerId: string,
  input: {
    title: string;
    director?: string | null;
    releaseYear?: number | null;
    runtimeMinutes?: number | null;
    posterUrl?: string | null;
    summary?: string | null;
    canonicalUrl?: string | null;
    tmdbId?: string | null;
    watchStatus: "WATCHED" | "WATCHLIST";
    isOwned?: boolean;
    rating?: number | null;
    dateWatched?: string | null;
    rewatch?: boolean;
    personalNotes?: string | null;
    tags?: string[];
  },
  opts?: { skipNetwork?: boolean }
): Promise<HandlerResponse> {
  const cleanTitle = input.title.trim();
  let resolvedDirector = input.director?.trim() || undefined;
  let resolvedYear = input.releaseYear ?? undefined;
  let resolvedRuntime = input.runtimeMinutes ?? undefined;
  let resolvedPoster = input.posterUrl?.trim() || undefined;
  let resolvedSummary = input.summary?.trim() || undefined;
  let resolvedCanonicalUrl = input.canonicalUrl?.trim() || undefined;
  let resolvedTmdbId = input.tmdbId?.trim() || undefined;

  if (!opts?.skipNetwork && (!resolvedPoster || !resolvedDirector || !resolvedRuntime)) {
    const resolved = await resolveFilm(cleanTitle, {
      yearHint: resolvedYear ?? undefined,
      creatorHint: resolvedDirector,
      tmdbId: resolvedTmdbId,
      timeoutMs: 4000,
    }).catch(() => null);
    if (resolved) {
      resolvedDirector = resolvedDirector || resolved.director;
      resolvedYear = resolvedYear ?? resolved.releaseYear;
      resolvedRuntime = resolvedRuntime ?? resolved.runtimeMinutes;
      resolvedPoster = resolvedPoster || resolved.posterUrl;
      resolvedSummary = resolvedSummary || resolved.summary;
      resolvedCanonicalUrl = resolvedCanonicalUrl || resolved.canonicalUrl;
      if (!resolvedTmdbId && resolved.coreStructuredData?.tmdbId) {
        resolvedTmdbId = String(resolved.coreStructuredData.tmdbId);
      }
    }
  }

  const isOwned = Boolean(input.isOwned);
  const consumptionState = input.watchStatus === "WATCHLIST" ? "queued" : "consumed";
  const effectiveDateWatched =
    normalizeDateString(input.dateWatched) ||
    (input.watchStatus === "WATCHED" ? new Date().toISOString().slice(0, 10) : null);

  const res = await captureV2Item(db, {
    ownerId,
    channel: "manual_form",
    sourceSystem: "manual",
    kind: "film",
    subtype: "film",
    silhouette: "tall_portrait",
    title: cleanTitle,
    summary:
      resolvedSummary ||
      `Feature film${resolvedYear ? ` (${resolvedYear})` : ""}`,
    brandOrCreator: resolvedDirector ?? null,
    year: resolvedYear ?? null,
    primaryDomain: "cinema",
    heroImageUrl: resolvedPoster ?? null,
    canonicalUrl: resolvedCanonicalUrl ?? null,
    stance: isOwned ? "owned" : input.watchStatus === "WATCHLIST" ? "wishlist" : "saved_ref",
    consumptionState,
    personalNotes: input.personalNotes?.trim() || null,
    facets: {
      ...(resolvedRuntime ? { runtimeMin: resolvedRuntime } : {}),
    },
    tags: [
      "film",
      ...(input.watchStatus === "WATCHLIST" ? ["watchlist"] : []),
      ...(input.tags ?? []),
    ],
    identifiers: resolvedTmdbId
      ? [{ namespace: "tmdb_movie", value: resolvedTmdbId }]
      : [],
    sourceState: {
      watchStatus: input.watchStatus,
      rewatch: Boolean(input.rewatch),
      dateWatched: effectiveDateWatched,
    },
  });

  updateItem(
    db,
    res.details.item.id,
    ownerId,
    {
      consumptionState,
      ...(typeof input.rating === "number"
        ? { rating: Math.min(10, Math.max(0, input.rating * 2)) }
        : {}),
      ...(effectiveDateWatched ? { consumedAt: effectiveDateWatched } : {}),
    },
    { source: "manual" }
  );

  const filmsBoard = db
    .prepare(`SELECT id FROM collections WHERE owner_id = ? AND slug = 'films' LIMIT 1`)
    .get(ownerId) as { id: string } | undefined;
  if (!filmsBoard) {
    createCollection(db, ownerId, {
      title: "Films",
      slug: "films",
      defaultLayout: "posters",
      visibility: "PRIVATE",
      querySpec: { kinds: ["film"] },
    });
  }

  const filmsPayload = getV2CinemaFilmsPayload(db, ownerId);
  const filmView = filmsPayload.films.find((f) => f.saveId === res.details.item.id);
  return {
    status: res.action === "created" ? 201 : 200,
    body: {
      success: true,
      film: filmView ?? { saveId: res.details.item.id, title: res.details.item.title },
    },
  };
}

export async function handleV2LetterboxdSync(
  db: Database.Database,
  ownerId: string,
  method: "GET" | "POST" | "DELETE",
  body?: Record<string, any>,
  viaSecret = false
): Promise<HandlerResponse> {
  if (method === "GET") {
    const status = getV2SyncConnectorStatus(db, ownerId, "letterboxd");
    return {
      status: 200,
      body: {
        success: true,
        configured: Boolean(status.accountHandle),
        letterboxdUsername: status.accountHandle,
        lastSyncedAt: status.lastSyncedAt,
        lastError: status.lastError,
      },
    };
  }
  if (method === "DELETE") {
    upsertV2ConnectorState(db, ownerId, "letterboxd", {
      status: "unconfigured",
      accountHandle: null,
      lastError: null,
    });
    return { status: 200, body: { success: true } };
  }

  if (typeof body?.csvText === "string" && body.csvText.trim()) {
    const parsedFilms = parseLetterboxdCSV(body.csvText, {
      isWatchlist: Boolean(body.isWatchlist),
    });
    if (parsedFilms.length === 0) {
      return { status: 400, body: { error: "No film rows found in Letterboxd CSV." } };
    }
    const importRes = await handleV2BatchImport(db, ownerId, parsedFilms);
    const syncedAt = new Date().toISOString();
    upsertV2ConnectorState(db, ownerId, "letterboxd", {
      status: "ok",
      lastSyncedAt: syncedAt,
      lastError: null,
    });
    return {
      status: 200,
      body: {
        success: true,
        mode: "csv",
        recordsProcessed: parsedFilms.length,
        createdSaves: importRes.insertedCount,
        updatedSaves: importRes.cacheHitCount,
        syncedAt,
      },
    };
  }

  const conn = getV2ConnectorRow(db, ownerId, "letterboxd");
  const rawUsername =
    (typeof body?.username === "string" && body.username.trim()) ||
    (typeof body?.letterboxdUsername === "string" && body.letterboxdUsername.trim()) ||
    conn?.account_handle ||
    "";

  if (!rawUsername) {
    if (viaSecret) {
      return {
        status: 200,
        body: { success: true, skipped: true, skippedReason: "not_configured" },
      };
    }
    return {
      status: 400,
      body: { error: "Provide a Letterboxd username or profile URL." },
    };
  }

  const res = await syncLetterboxdV2(db, ownerId, rawUsername);
  return {
    status: 200,
    body: { success: true, mode: "rss", ...res },
  };
}

export async function handleV2FilmAffinitySync(
  db: Database.Database,
  ownerId: string,
  method: "GET" | "POST" | "DELETE",
  body?: Record<string, any>
): Promise<HandlerResponse> {
  if (method === "GET") {
    const status = getV2SyncConnectorStatus(db, ownerId, "filmaffinity");
    return {
      status: 200,
      body: {
        success: true,
        configured: Boolean(status.accountHandle || status.lastSyncedAt),
        filmaffinityUserId: status.accountHandle,
        lastSyncedAt: status.lastSyncedAt,
        lastError: status.lastError,
      },
    };
  }
  if (method === "DELETE") {
    upsertV2ConnectorState(db, ownerId, "filmaffinity", {
      status: "unconfigured",
      accountHandle: null,
      lastError: null,
    });
    return { status: 200, body: { success: true } };
  }

  const isWatchlist = Boolean(body?.isWatchlist);
  const mode =
    typeof body?.htmlText === "string" && body.htmlText.trim()
      ? "html"
      : typeof body?.csvText === "string" && body.csvText.trim()
      ? "csv"
      : null;

  if (!mode) {
    return {
      status: 400,
      body: { error: "Provide a FilmAffinity HTML or CSV export on v2." },
    };
  }

  const parsed =
    mode === "html"
      ? parseFilmAffinityHtml(body!.htmlText, { isWatchlist })
      : parseFilmAffinityCSV(body!.csvText, { isWatchlist });
  if (parsed.length === 0) {
    return { status: 400, body: { error: "No FilmAffinity film rows found." } };
  }

  let createdSaves = 0;
  let updatedSaves = 0;
  for (const f of parsed) {
    const extId =
      f.filmaffinityId ||
      `${f.title.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-${f.releaseYear ?? ""}`;
    const res = await captureV2Item(db, {
      ownerId,
      channel: "import",
      sourceSystem: "filmaffinity",
      externalId: extId,
      kind: "film",
      subtype: "film",
      silhouette: "tall_portrait",
      title: f.title,
      brandOrCreator: f.director ?? null,
      year: f.releaseYear ?? null,
      primaryDomain: "cinema",
      heroImageUrl: f.posterUrl ?? null,
      canonicalUrl: f.canonicalUrl ?? null,
      stance: f.isWatchlist ? "wishlist" : "saved_ref",
      consumptionState: f.isWatchlist ? "queued" : "consumed",
      personalNotes: f.review ?? null,
      facets: f.genres?.length ? { genres: f.genres } : {},
      identifiers: f.filmaffinityId
        ? [{ namespace: "filmaffinity", value: f.filmaffinityId }]
        : [],
    });
    const rating10 =
      typeof f.filmaffinityRating10 === "number"
        ? f.filmaffinityRating10
        : typeof f.rating === "number"
        ? f.rating <= 5
          ? f.rating * 2
          : f.rating
        : undefined;
    if (typeof rating10 === "number" || f.dateWatched) {
      updateItem(
        db,
        res.details.item.id,
        ownerId,
        {
          ...(typeof rating10 === "number" ? { rating: Math.min(10, rating10) } : {}),
          ...(f.dateWatched ? { consumedAt: f.dateWatched } : {}),
        },
        { source: "sync", sourceSystem: "filmaffinity" }
      );
    }
    if (res.action === "created") createdSaves++;
    else updatedSaves++;
  }

  const syncedAt = new Date().toISOString();
  upsertV2ConnectorState(db, ownerId, "filmaffinity", {
    status: "ok",
    lastSyncedAt: syncedAt,
    lastError: null,
  });

  return {
    status: 200,
    body: {
      success: true,
      mode,
      recordsProcessed: parsed.length,
      createdSaves,
      updatedSaves,
      syncedAt,
    },
  };
}

export async function handleV2EnrichFilmsPost(db: Database.Database, ownerId: string) {
  const rows = db
    .prepare(
      `SELECT id, title, brand_or_creator, year, hero_image_url, summary, facets_json
       FROM items
       WHERE owner_id = ? AND kind = 'film' AND archived_at IS NULL AND is_encrypted = 0`
    )
    .all(ownerId) as Array<{
    id: string;
    title: string;
    brand_or_creator: string | null;
    year: number | null;
    hero_image_url: string | null;
    summary: string | null;
    facets_json: string;
  }>;

  const candidates = rows
    .filter((r) => {
      const f = safeJsonParse<Record<string, unknown>>(r.facets_json, {});
      const genres = Array.isArray(f.genres) ? f.genres : [];
      return !r.brand_or_creator || genres.length === 0 || !r.hero_image_url || !f.runtimeMin || !r.summary;
    })
    .slice(0, 60);

  let enrichedCount = 0;
  for (const r of candidates) {
    const resolved = await resolveFilm(r.title, {
      yearHint: r.year ?? undefined,
      creatorHint: r.brand_or_creator ?? undefined,
      timeoutMs: 4500,
    }).catch(() => null);
    if (!resolved) continue;
    updateItem(
      db,
      r.id,
      ownerId,
      {
        ...(resolved.director && !r.brand_or_creator ? { brandOrCreator: resolved.director } : {}),
        ...(resolved.releaseYear && !r.year ? { year: resolved.releaseYear } : {}),
        ...(resolved.posterUrl && !r.hero_image_url ? { heroImageUrl: resolved.posterUrl } : {}),
        ...(resolved.summary && !r.summary ? { summary: resolved.summary } : {}),
        facetsPatch: {
          ...(resolved.genres?.length ? { genres: resolved.genres } : {}),
          ...(resolved.runtimeMinutes ? { runtimeMin: resolved.runtimeMinutes } : {}),
        },
      },
      { source: "sync", sourceSystem: "cinema_enrich" }
    );
    enrichedCount++;
  }

  return {
    success: true,
    enrichedCount,
    totalChecked: candidates.length,
  };
}
