import type Database from "better-sqlite3";
import type { ItemKind, ItemStance } from "@/db/v2/facets";
import type { AnyImportedItem } from "@/lib/importers/batchIngest";
import { parseInstagramExportJson } from "@/lib/importers/instagramExport";
import { slugifyCollectionName } from "@/lib/sync/instagram";
import {
  classifyClipDestination,
  normalizeClipCurrency,
  parseClipPriceCents,
  type UniversalClipPayload,
} from "@/lib/clip/protocol";
import { extractOpenGraphHead } from "@/lib/enrichment/opengraph";
import { classifyWithHeuristics } from "@/lib/router/privacy";
import { parseQuoteInput } from "@/lib/types/catalog";
import type { HandlerResponse } from "@/lib/v2/api/items";
import { handleLegacyPatchV2Save } from "@/lib/v2/api/saves";
import { addItemToCollection, createCollection } from "@/lib/v2/collections/service";
import { captureV2Item } from "@/lib/v2/ingest/capture";
import { normalizePublicUrl } from "@/lib/v2/ingest/resolver";
import { createItem, getItemDetailsForViewer, updateItem } from "@/lib/v2/items/service";
import { scheduleDebouncedV2Drain } from "@/lib/v2/jobs/drainer";
import { mapLegacyTypePathToV2Kind, mapV2KindToLegacy } from "@/lib/v2/projection/archetypeMap";
import { toLegacySaveDetailsFromViewer } from "@/lib/v2/projection/legacyViews";

export interface V2OmniboxCapturePayload {
  input: string;
  forcedTypePath?: string;
  isPrivateMemo?: boolean;
  listId?: string;
  queryContext?: string;
  boardContext?: {
    title?: string;
    slug?: string;
    coreType?: string;
    typePathPrefix?: string;
  };
  targetCandidate?: {
    title: string;
    subtitle?: string;
    creator?: string | null;
    year?: number | null;
    conceptUri?: string | null;
    typePath?: string;
    badgeLabel?: string;
    heroImageUrl?: string | null;
    canonicalUrl?: string;
    curioTypeId?: string | null;
  };
  targetSaveId?: string;
}

export async function handleV2OmniboxCapture(
  db: Database.Database,
  userId: string,
  payload: V2OmniboxCapturePayload,
  opts?: { skipNetwork?: boolean }
): Promise<HandlerResponse> {
  if (payload.targetSaveId) {
    const patchRes = await handleLegacyPatchV2Save(db, payload.targetSaveId, userId, {
      title: payload.targetCandidate?.title ?? payload.input,
      brandOrCreator: payload.targetCandidate?.creator,
      heroImageUrl: payload.targetCandidate?.heroImageUrl,
      typePath: payload.targetCandidate?.typePath ?? payload.forcedTypePath,
    });
    if (patchRes.status !== 200) return patchRes;
    return {
      status: 200,
      body: {
        status: "edited",
        action: "edited",
        is_private_memo: Boolean((patchRes.body.save as any)?.isPrivateMemo),
        entity_id: (patchRes.body.entity as any)?.id ?? payload.targetSaveId,
        save: patchRes.body.save,
        entity: patchRes.body.entity,
        connections: patchRes.body.connections ?? [],
        candidate_fallbacks: [],
      },
    };
  }

  const trimmed = payload.input.trim();
  const urlMatch = trimmed.match(/^https?:\/\/[^\s<>"]+$/i) ?? trimmed.match(/https?:\/\/[^\s<>"]+/i);
  const extractedUrl = urlMatch ? urlMatch[0] : null;
  const privacy = classifyWithHeuristics(trimmed);
  const isPrivateMemo =
    Boolean(payload.isPrivateMemo) ||
    (!payload.targetCandidate && !extractedUrl && privacy.intent === "PRIVATE_MEMO");

  if (isPrivateMemo) {
    const memoTitle = privacy.suggestedTitle || trimmed.slice(0, 80) || "Private Memo";
    const created = await captureV2Item(db, {
      ownerId: userId,
      channel: "omnibox",
      sourceSystem: "omnibox",
      kind: "note",
      subtype: "memo",
      silhouette: "private_memo",
      title: memoTitle,
      stance: "none",
      personalNotes: trimmed,
      isEncrypted: true,
      tags: ["memo", "private"],
    });
    if (payload.listId) {
      addItemToCollection(db, payload.listId, created.details.item.id);
    }
    const view = getItemDetailsForViewer(db, created.details.item.id, userId);
    const legacy = toLegacySaveDetailsFromViewer(db, view);
    return {
      status: 201,
      body: {
        status: "created",
        is_private_memo: true,
        entity_id: created.details.item.id,
        save: legacy.details?.save,
        entity: legacy.details?.entity,
        connections: [],
        candidate_fallbacks: [],
      },
    };
  }

  let title = payload.targetCandidate?.title?.trim() || "";
  let brandOrCreator = payload.targetCandidate?.creator?.trim() || null;
  let summary = payload.targetCandidate?.subtitle?.trim() || null;
  let heroImageUrl = payload.targetCandidate?.heroImageUrl || null;
  let canonicalUrl =
    normalizePublicUrl(payload.targetCandidate?.canonicalUrl) ||
    normalizePublicUrl(extractedUrl);
  const year = payload.targetCandidate?.year ?? null;

  const hintedTypePath =
    payload.targetCandidate?.typePath ||
    payload.forcedTypePath ||
    payload.boardContext?.typePathPrefix ||
    null;

  let { kind, subtype } = mapLegacyTypePathToV2Kind(hintedTypePath, trimmed, false);

  const parsedQuote = !payload.targetCandidate && !extractedUrl ? parseQuoteInput(trimmed) : null;
  if (parsedQuote) {
    kind = "note";
    subtype = "quote";
    title = parsedQuote.text;
    brandOrCreator = parsedQuote.author || null;
  } else if (!title) {
    if (extractedUrl) {
      if (!opts?.skipNetwork) {
        try {
          const head = await extractOpenGraphHead(extractedUrl);
          if (head.title) title = head.title;
          if (head.imageUrl && !heroImageUrl) heroImageUrl = head.imageUrl;
        } catch {
          // Non-fatal fallback
        }
      }
      if (!title) {
        try {
          title = new URL(extractedUrl).hostname.replace(/^www\./, "");
        } catch {
          title = extractedUrl.slice(0, 80);
        }
      }
      if (!hintedTypePath) {
        kind = "media_clip";
        subtype = "link";
      }
    } else {
      title = trimmed.slice(0, 120);
    }
  }

  const identifiers: Array<{ namespace: string; value: string; confidence?: number }> = [];
  if (payload.targetCandidate?.conceptUri?.includes("wikidata.org/entity/")) {
    const qid = payload.targetCandidate.conceptUri.split("/").pop()?.trim();
    if (qid) identifiers.push({ namespace: "wikidata_qid", value: qid, confidence: 0.9 });
  }

  const res = await captureV2Item(db, {
    ownerId: userId,
    channel: "omnibox",
    sourceSystem: "omnibox",
    kind,
    subtype,
    title,
    summary,
    brandOrCreator,
    year,
    heroImageUrl,
    sourceUrl: extractedUrl ?? canonicalUrl,
    canonicalUrl,
    stance: "saved_ref",
    facets:
      kind === "note" && subtype === "quote"
        ? { quoteText: title, ...(brandOrCreator ? { sourceWork: brandOrCreator } : {}) }
        : {},
    identifiers,
    rawPayload: payload as unknown as Record<string, unknown>,
  });

  if (payload.listId) {
    addItemToCollection(db, payload.listId, res.details.item.id);
  }
  scheduleDebouncedV2Drain(db);

  const view = getItemDetailsForViewer(db, res.details.item.id, userId);
  const legacy = toLegacySaveDetailsFromViewer(db, view);
  return {
    status: 201,
    body: {
      status: res.action === "created" ? "created" : "existing",
      is_private_memo: false,
      entity_id: res.details.item.id,
      save: legacy.details?.save,
      entity: legacy.details?.entity,
      connections: legacy.details?.connections ?? [],
      candidate_fallbacks: [],
    },
  };
}

export async function handleV2ClipCapture(
  db: Database.Database,
  userId: string,
  clip: UniversalClipPayload
): Promise<HandlerResponse> {
  const classification = classifyClipDestination(clip);
  const priceCents = parseClipPriceCents(clip.price);
  const currency = normalizeClipCurrency(clip.currency, clip.price);
  const heroImageUrl = clip.images?.[0] || null;
  const summary =
    clip.description ||
    (clip.caption ? clip.caption.slice(0, 400) : null) ||
    clip.selection ||
    null;
  const brandOrCreator = clip.brand || clip.retailer || null;
  let hostname = "Web";
  try {
    hostname = new URL(clip.url).hostname.replace(/^www\./, "");
  } catch {
    hostname = "Web";
  }
  const displayTitle = clip.name || hostname;
  const { kind, subtype } = mapLegacyTypePathToV2Kind(classification.typePath, clip.url, false);
  const isShoppingWishlist =
    classification.destination === "closet" || classification.destination === "my-stuff";

  const isSocialUrl = /instagram\.com|letterboxd\.com|goodreads\.com/i.test(clip.url);

  const res = await captureV2Item(db, {
    ownerId: userId,
    channel: "bookmarklet",
    sourceSystem: "web_clip",
    kind,
    subtype,
    title: displayTitle,
    summary,
    brandOrCreator,
    heroImageUrl,
    sourceUrl: clip.url,
    canonicalUrl: clip.url,
    stance: isShoppingWishlist ? "wishlist" : "saved_ref",
    personalNotes: clip.selection || null,
    tags: classification.tags,
    offers:
      !isSocialUrl && normalizePublicUrl(clip.url)
        ? [
            {
              merchantName: clip.retailer || clip.brand || hostname,
              offerUrl: clip.url,
              priceCents,
              currency,
              inStock: true,
              isPreferred: true,
            },
          ]
        : [],
    sourceState: {
      clippedFrom: "bookmarklet",
      routedTo: classification.destination,
    },
    rawPayload: clip as unknown as Record<string, unknown>,
  });

  if (
    res.action === "attached_observation" &&
    clip.selection &&
    !(res.details.item.personal_notes || "").includes(clip.selection)
  ) {
    const mergedNotes = res.details.item.personal_notes
      ? `${res.details.item.personal_notes}\n\n${clip.selection}`
      : clip.selection;
    updateItem(db, res.details.item.id, userId, { personalNotes: mergedNotes }, { source: "manual" });
  }

  scheduleDebouncedV2Drain(db);

  const view = getItemDetailsForViewer(db, res.details.item.id, userId);
  const legacy = toLegacySaveDetailsFromViewer(db, view);
  const status = res.action === "created" ? "created" : "existing";

  return {
    status: status === "created" ? 201 : 200,
    body: {
      ok: true,
      status,
      save: legacy.details?.save,
      entity: legacy.details?.entity,
      routing: {
        ...classification,
        targetPath:
          classification.destination === "curio"
            ? `/curio/card/${encodeURIComponent(res.details.item.id)}`
            : classification.targetPath,
      },
    },
  };
}

export function handleV2SuggestExistingItems(
  db: Database.Database,
  userId: string,
  query: string
) {
  const pattern = `%${query}%`;
  const rows = db
    .prepare(
      `SELECT id, kind, subtype, title, brand_or_creator, hero_image_url, canonical_url
       FROM items
       WHERE owner_id = ?
         AND archived_at IS NULL
         AND is_encrypted = 0
         AND (title LIKE ? OR coalesce(brand_or_creator, '') LIKE ?)
       ORDER BY created_at DESC
       LIMIT 3`
    )
    .all(userId, pattern, pattern) as Array<{
    id: string;
    kind: ItemKind;
    subtype: string | null;
    title: string;
    brand_or_creator: string | null;
    hero_image_url: string | null;
    canonical_url: string | null;
  }>;

  return rows.map((r) => ({
    saveId: r.id,
    typePath: mapV2KindToLegacy(r.kind, r.subtype).typePath,
    customTypeId: null,
    title: r.title,
    creator: r.brand_or_creator,
    heroImageUrl: r.hero_image_url,
    canonicalUrl: r.canonical_url,
  }));
}

export function handleV2Disambiguate(
  db: Database.Database,
  userId: string,
  payload: {
    saveId: string;
    targetUrl: string;
    targetCandidate?: {
      title: string;
      subtitle?: string;
      creator?: string | null;
      year?: number | null;
      typePath?: string;
      heroImageUrl?: string | null;
      canonicalUrl?: string;
    };
  }
): HandlerResponse {
  const viewBefore = getItemDetailsForViewer(db, payload.saveId, userId);
  if (viewBefore.status === "not_found") {
    return { status: 404, body: { error: "Save not found" } };
  }
  if (viewBefore.status === "forbidden") {
    return { status: 403, body: { error: "Forbidden: Not your save" } };
  }

  const cand = payload.targetCandidate;
  const kindPatch = cand?.typePath
    ? mapLegacyTypePathToV2Kind(cand.typePath, cand.canonicalUrl ?? payload.targetUrl, false)
    : {};

  updateItem(
    db,
    payload.saveId,
    userId,
    {
      ...kindPatch,
      ...(cand?.title ? { title: cand.title } : {}),
      ...(cand?.subtitle !== undefined ? { summary: cand.subtitle } : {}),
      ...(cand?.creator !== undefined ? { brandOrCreator: cand.creator } : {}),
      ...(cand?.year !== undefined ? { year: cand.year } : {}),
      ...(cand?.heroImageUrl !== undefined ? { heroImageUrl: cand.heroImageUrl } : {}),
      canonicalUrl: normalizePublicUrl(cand?.canonicalUrl ?? payload.targetUrl),
    },
    { source: "manual" }
  );

  const viewAfter = getItemDetailsForViewer(db, payload.saveId, userId);
  const legacy = toLegacySaveDetailsFromViewer(db, viewAfter);
  return {
    status: 200,
    body: {
      success: true,
      ...legacy.details,
    },
  };
}

export function handleV2ShareImageCapture(
  db: Database.Database,
  userId: string,
  opts: {
    title: string;
    uploadedImageUrl: string;
    username: string;
    notes: string | null;
  }
): HandlerResponse {
  const canonicalUrl = `https://curio.local${opts.uploadedImageUrl}`;
  const created = createItem(db, {
    ownerId: userId,
    kind: "media_clip",
    subtype: "image",
    silhouette: "art_frame",
    title: opts.title,
    summary: opts.notes || "Captured visual inspiration",
    brandOrCreator: `@${opts.username}`,
    heroImageUrl: opts.uploadedImageUrl,
    canonicalUrl: null,
    stance: "saved_ref",
    personalNotes: opts.notes,
    tags: ["photo", "image"],
    observation: {
      sourceSystem: "share_target",
      ingestionChannel: "share_target",
      sourceRole: "reference_clip",
      sourceUrl: canonicalUrl,
      isPrivateUrl: true,
    },
  });
  const view = getItemDetailsForViewer(db, created.item.id, userId);
  const legacy = toLegacySaveDetailsFromViewer(db, view);
  return {
    status: 201,
    body: {
      status: "created",
      is_private_memo: false,
      entity_id: created.item.id,
      save: legacy.details?.save,
      entity: legacy.details?.entity,
      candidate_fallbacks: [],
    },
  };
}

export async function handleV2BatchImport(
  db: Database.Database,
  userId: string,
  items: AnyImportedItem[]
): Promise<{ insertedCount: number; cacheHitCount: number; errors: string[] }> {
  let insertedCount = 0;
  let cacheHitCount = 0;
  const errors: string[] = [];

  for (const item of items) {
    try {
      if ("letterboxdUri" in item || item.coreType === "MEDIA") {
        const film = item as Extract<AnyImportedItem, { typePath: "/media/film" }>;
        const isWatchlist = Boolean(film.isWatchlist);
        const res = await captureV2Item(db, {
          ownerId: userId,
          channel: "import",
          sourceSystem: "letterboxd",
          externalId: film.letterboxdUri || film.canonicalExternalId,
          kind: "film",
          subtype: "film",
          silhouette: "tall_portrait",
          title: film.title,
          year: film.releaseYear ?? null,
          primaryDomain: "cinema",
          canonicalUrl: film.letterboxdUri ?? null,
          stance: isWatchlist ? "wishlist" : "saved_ref",
          consumptionState: isWatchlist ? "queued" : "consumed",
          personalNotes: film.review ?? null,
          tags: (film.tags ?? []).filter((t) => t.toLowerCase() !== "letterboxd"),
          identifiers: film.letterboxdUri
            ? [{ namespace: "letterboxd", value: film.letterboxdUri }]
            : [],
          sourceState: {
            rating: film.rating ?? null,
            dateWatched: film.dateWatched ?? null,
            rewatch: Boolean(film.rewatch),
          },
        });
        if (typeof film.rating === "number") {
          updateItem(
            db,
            res.details.item.id,
            userId,
            { rating: Math.min(10, film.rating * 2), consumedAt: film.dateWatched ?? null },
            { source: "sync", sourceSystem: "letterboxd" }
          );
        }
        if (res.action === "created") insertedCount++;
        else cacheHitCount++;
        continue;
      }

      if (item.coreType === "BOOK") {
        const book = item as Extract<AnyImportedItem, { coreType: "BOOK" }>;
        const stance: ItemStance =
          (book.ownedCopies ?? 0) > 0 ? "owned" : book.wishlist ? "wishlist" : "saved_ref";
        const consumptionState =
          book.shelf === "read"
            ? "consumed"
            : book.shelf === "currently-reading"
            ? "in_progress"
            : "queued";
        const identifiers: Array<{ namespace: string; value: string }> = [];
        if (book.bookId) identifiers.push({ namespace: "goodreads", value: book.bookId });
        if (book.isbn13) identifiers.push({ namespace: "isbn13", value: book.isbn13 });
        else if (book.isbn && book.isbn.length === 13)
          identifiers.push({ namespace: "isbn13", value: book.isbn });
        else if (book.isbn && book.isbn.length === 10)
          identifiers.push({ namespace: "isbn10", value: book.isbn });

        const res = await captureV2Item(db, {
          ownerId: userId,
          channel: "import",
          sourceSystem: "goodreads",
          externalId: book.bookId || book.canonicalExternalId,
          kind: "book",
          subtype: "book",
          silhouette: "book_jacket",
          title: book.title,
          brandOrCreator: book.author,
          year: book.yearPublished ?? null,
          primaryDomain: "reading",
          stance,
          consumptionState,
          personalNotes: book.privateNotes || book.review || null,
          facets: {
            ...(book.publisher ? { publisher: book.publisher } : {}),
            ...(book.pageCount ? { pageCount: book.pageCount } : {}),
          },
          tags: (book.tags ?? []).filter((t) => t.toLowerCase() !== "goodreads"),
          identifiers,
          sourceState: {
            shelf: book.shelf ?? "read",
            readingStatus: book.readingStatus ?? null,
            dateRead: book.dateRead ?? null,
            myRating: book.myRating ?? null,
          },
        });
        if (typeof book.myRating === "number") {
          updateItem(
            db,
            res.details.item.id,
            userId,
            { rating: Math.min(10, book.myRating * 2), consumedAt: book.dateRead ?? null },
            { source: "sync", sourceSystem: "goodreads" }
          );
        }
        if (res.action === "created") insertedCount++;
        else cacheHitCount++;
        continue;
      }

      if (item.coreType === "PLACE") {
        const place = item as Extract<AnyImportedItem, { coreType: "PLACE" }>;
        const res = await captureV2Item(db, {
          ownerId: userId,
          channel: "import",
          sourceSystem: "google_maps",
          externalId: place.canonicalExternalId,
          kind: "place",
          subtype: "place",
          silhouette: "map_pass",
          title: place.title,
          primaryDomain: "travel",
          canonicalUrl: place.googleMapsUrl ?? null,
          sourceUrl: place.googleMapsUrl ?? null,
          personalNotes: place.comment ?? null,
          facets: {
            ...(place.address ? { address: place.address } : {}),
            ...(typeof place.lat === "number" ? { lat: place.lat } : {}),
            ...(typeof place.lng === "number" ? { lng: place.lng } : {}),
          },
          tags: place.tags,
        });
        if (res.action === "created") insertedCount++;
        else cacheHitCount++;
        continue;
      }

      if ("isPrivateMemo" in item) {
        const keep = item as Extract<AnyImportedItem, { isPrivateMemo: boolean }>;
        const res = await captureV2Item(db, {
          ownerId: userId,
          channel: "import",
          sourceSystem: "google_keep",
          externalId: keep.canonicalExternalId,
          kind: keep.isPrivateMemo ? "note" : "media_clip",
          subtype: keep.isPrivateMemo ? "memo" : "link",
          silhouette: keep.isPrivateMemo ? "private_memo" : "landscape_label",
          title: keep.title,
          summary: keep.isPrivateMemo ? null : keep.textContent.slice(0, 400),
          canonicalUrl: keep.isPrivateMemo ? null : keep.externalUrl ?? null,
          sourceUrl: keep.isPrivateMemo ? null : keep.externalUrl ?? null,
          stance: keep.isPrivateMemo ? "none" : "saved_ref",
          personalNotes: keep.textContent,
          isEncrypted: keep.isPrivateMemo,
          tags: keep.tags,
        });
        if (res.action === "created") insertedCount++;
        else cacheHitCount++;
        continue;
      }

      // Bookmark
      const bm = item as Extract<AnyImportedItem, { url: string }>;
      const res = await captureV2Item(db, {
        ownerId: userId,
        channel: "import",
        sourceSystem: "bookmarks",
        externalId: bm.canonicalExternalId,
        kind: "media_clip",
        subtype: "link",
        silhouette: "landscape_label",
        title: bm.title,
        summary: bm.summary ?? null,
        heroImageUrl: bm.heroImageUrl ?? null,
        canonicalUrl: bm.url,
        sourceUrl: bm.url,
        tags: bm.tags,
      });
      if (res.action === "created") insertedCount++;
      else cacheHitCount++;
    } catch (err: unknown) {
      errors.push(err instanceof Error ? err.message : String(err));
    }
  }

  return { insertedCount, cacheHitCount, errors };
}

export async function handleV2InstagramImport(
  db: Database.Database,
  userId: string,
  rawPayload: string | Record<string, unknown> | Array<unknown>
) {
  const posts = parseInstagramExportJson(rawPayload);
  if (posts.length === 0) {
    throw new Error("No Instagram saved posts or collections found in JSON export.");
  }

  let createdSaves = 0;
  let updatedSaves = 0;
  let boardsCreated = 0;
  const colCache = new Map<string, string>();

  const existingParent = db
    .prepare(`SELECT id FROM collections WHERE owner_id = ? AND slug = 'instagram-saves' LIMIT 1`)
    .get(userId) as { id: string } | undefined;
  const rootId = existingParent
    ? existingParent.id
    : createCollection(db, userId, {
        title: "Instagram Saves",
        slug: "instagram-saves",
        visibility: "PRIVATE",
        querySpec: { sources: ["instagram"] },
      }).id;

  for (const post of posts) {
    const res = await captureV2Item(db, {
      ownerId: userId,
      channel: "import",
      sourceSystem: "instagram",
      externalId: post.shortcode,
      kind: "media_clip",
      subtype: "social_post",
      silhouette: "art_frame",
      title:
        post.caption?.slice(0, 90) ||
        `@${post.authorUsername} (${post.shortcode})`,
      summary: post.caption || null,
      brandOrCreator: `@${post.authorUsername}`,
      heroImageUrl: post.coverUrl ?? null,
      canonicalUrl: post.permalink,
      sourceUrl: post.permalink,
      facets: {
        platform: "instagram",
        authorHandle: post.authorUsername,
        authorName: post.authorFullName ?? undefined,
        mediaType: post.mediaType,
        caption: post.caption || undefined,
      },
      identifiers: [{ namespace: "ig_shortcode", value: post.shortcode }],
    });
    if (res.action === "created") createdSaves++;
    else updatedSaves++;

    for (const col of post.collections) {
      const colSlug = `ig-${slugifyCollectionName(col.name)}`;
      let colId = colCache.get(colSlug);
      if (!colId) {
        const found = db
          .prepare(`SELECT id FROM collections WHERE owner_id = ? AND slug = ? LIMIT 1`)
          .get(userId, colSlug) as { id: string } | undefined;
        if (found) {
          colId = found.id;
        } else {
          colId = createCollection(db, userId, {
            title: col.name,
            slug: colSlug,
            parentId: rootId,
            visibility: "PRIVATE",
          }).id;
          boardsCreated++;
        }
        colCache.set(colSlug, colId);
      }
      addItemToCollection(db, colId, res.details.item.id);
    }
  }

  return {
    parsedCount: posts.length,
    createdSaves,
    updatedSaves,
    boardsCreated,
  };
}
