import type { ItemKind } from "@/db/v2/facets";
import { isPrivateUrl, normalizePublicUrl } from "@/lib/v2/ingest/resolver";
import { extractInstagramShortcodeFromUrl } from "@/lib/v2/sync/pushInstagramRecipeToChef";
import type { V2SyncEdgeInput, V2SyncRecord } from "./engine";

export interface ClosetGarmentRaw {
  id: string | number;
  name: string;
  type?: string | null;
  subtype?: string | null;
  color?: string | null;
  pattern?: string | null;
  material?: string | null;
  brand?: string | null;
  style?: string | null;
  season?: string | string[] | null;
  size?: string | null;
  is_waterproof?: boolean;
  is_favorite?: boolean;
  is_retired?: boolean;
  in_laundry?: boolean;
  wear_count?: number;
  last_worn?: string | null;
  cost_per_wear?: number | null;
  purchase_date?: string | null;
  price?: number | null;
  currency?: string | null;
  source_url?: string | null;
  notes?: string | null;
  photo_url?: string | null;
  cutout_url?: string | null;
  updated_at?: string | null;
}

export interface ClosetOutfitRaw {
  id: string | number;
  date?: string | null;
  name?: string | null;
  kind?: string | null;
  occasion?: string | null;
  weather?: string | null;
  temp_c?: number | null;
  location?: string | null;
  notes?: string | null;
  photo_url?: string | null;
  items?: Array<{ id: string | number }>;
  updated_at?: string | null;
}

export function mapClosetToV2Batch(
  garments: ClosetGarmentRaw[],
  outfits: ClosetOutfitRaw[]
): { records: V2SyncRecord[]; edges: V2SyncEdgeInput[] } {
  const records: V2SyncRecord[] = [];
  const edges: V2SyncEdgeInput[] = [];

  for (const g of garments) {
    const extId = `garment:${g.id}`;
    const cleanOfferUrl = normalizePublicUrl(g.source_url);
    const priceCents = typeof g.price === "number" && g.price > 0 ? Math.round(g.price * 100) : null;
    const seasons = Array.isArray(g.season) ? g.season : g.season ? [g.season] : undefined;

    records.push({
      sourceSystem: "closet",
      externalId: extId,
      ingestionChannel: "sync",
      sourceRole: "authoritative_wardrobe",
      kind: "garment",
      subtype: "garment",
      silhouette: "tall_portrait",
      title: g.name,
      brandOrCreator: g.brand ?? null,
      primaryDomain: "wardrobe",
      domains: ["wardrobe"],
      heroImageUrl: g.cutout_url ?? g.photo_url ?? null,
      canonicalUrl: cleanOfferUrl,
      stance: g.is_retired ? "retired" : "owned",
      consumedAt: g.last_worn ?? null,
      consumedCount: g.wear_count ?? 0,
      ownerScope: "personal",
      color: g.color ?? null,
      material: g.material ?? null,
      pricePaidCents: priceCents,
      pricePaidCurrency: priceCents !== null ? (g.currency ?? "CHF") : null,
      acquiredAt: g.purchase_date ?? null,
      personalNotes: g.notes ?? null,
      facets: {
        ...(g.type ? { garmentType: g.type } : {}),
        ...(g.subtype ? { garmentSubtype: g.subtype } : {}),
        ...(g.pattern ? { pattern: g.pattern } : {}),
        ...(g.style ? { style: g.style } : {}),
        ...(seasons ? { seasons } : {}),
        ...(g.size ? { size: g.size } : {}),
        ...(g.is_waterproof !== undefined ? { isWaterproof: g.is_waterproof } : {}),
        ...(g.cutout_url ? { cutoutUrl: g.cutout_url } : {}),
      },
      privateState: {
        inLaundry: g.in_laundry,
        isFavorite: g.is_favorite,
        lastWornAt: g.last_worn ?? undefined,
        costPerWearCents:
          typeof g.cost_per_wear === "number" ? Math.round(g.cost_per_wear * 100) : undefined,
      },
      identifiers: [
        { namespace: "closet_garment", value: String(g.id), confidence: 1.0 },
        ...(cleanOfferUrl ? [{ namespace: "url_canonical", value: cleanOfferUrl, confidence: 1.0 }] : []),
      ],
      offers: cleanOfferUrl
        ? [
            {
              merchantName: g.brand ?? "Retailer",
              offerUrl: cleanOfferUrl,
              priceCents,
              currency: g.currency ?? "CHF",
              isPreferred: true,
            },
          ]
        : [],
      sourceUrl: g.source_url ?? null,
      isPrivateUrl: isPrivateUrl(g.source_url),
      sourceState: {
        wearCount: g.wear_count ?? 0,
        lastWorn: g.last_worn ?? null,
        inLaundry: Boolean(g.in_laundry),
      },
      rawPayload: g as unknown as Record<string, unknown>,
      upstreamUpdatedAt: g.updated_at ?? null,
    });
  }

  for (const o of outfits) {
    const outfitExtId = `outfit:${o.id}`;
    records.push({
      sourceSystem: "closet",
      externalId: outfitExtId,
      ingestionChannel: "sync",
      sourceRole: "authoritative_wardrobe",
      kind: "outfit",
      subtype: "outfit",
      silhouette: "tall_portrait",
      title: o.name?.trim() || `Outfit ${o.date ?? o.id}`,
      primaryDomain: "wardrobe",
      domains: ["wardrobe"],
      heroImageUrl: o.photo_url ?? null,
      stance: "owned",
      consumedAt: o.date ?? null,
      ownerScope: "personal",
      locationLabel: o.location ?? null,
      personalNotes: o.notes ?? null,
      facets: {
        ...(o.occasion ? { occasion: o.occasion } : {}),
        ...(o.weather ? { weather: o.weather } : {}),
        ...(typeof o.temp_c === "number" ? { tempC: o.temp_c } : {}),
        ...(o.kind ? { outfitKind: o.kind } : {}),
        ...(Array.isArray(o.items) ? { garmentCount: o.items.length } : {}),
      },
      privateState: o.date ? { wornDate: o.date } : {},
      identifiers: [{ namespace: "closet_outfit", value: String(o.id), confidence: 1.0 }],
      rawPayload: o as unknown as Record<string, unknown>,
      upstreamUpdatedAt: o.updated_at ?? null,
    });

    const garmentExtIds = (o.items ?? []).map((it) => `garment:${it.id}`);
    for (const gExt of garmentExtIds) {
      edges.push({
        fromSourceSystem: "closet",
        fromExternalId: gExt,
        toSourceSystem: "closet",
        toExternalId: outfitExtId,
        relationType: "WORN_IN",
        note: o.date ? `Worn on ${o.date}` : null,
      });
    }
    for (let i = 0; i < garmentExtIds.length; i++) {
      for (let j = i + 1; j < garmentExtIds.length; j++) {
        edges.push({
          fromSourceSystem: "closet",
          fromExternalId: garmentExtIds[i],
          toSourceSystem: "closet",
          toExternalId: garmentExtIds[j],
          relationType: "CO_WORN_WITH",
          metadata: o.date ? { lastWornTogether: o.date } : {},
        });
      }
    }
  }

  return { records, edges };
}

export interface ChefRecipeRaw {
  slug: string;
  title: string;
  description?: string | null;
  status?: string | null;
  source_type?: string | null;
  source_ref?: string | null;
  servings?: number | null;
  meal_types?: string[] | null;
  cuisine?: string | null;
  image_path?: string | null;
  primary_protein?: string | null;
  carb_base?: string | null;
  kid_friendly?: boolean | number | null;
  spice_level?: string | number | null;
  allergens?: string[] | null;
  diet_flags?: string[] | null;
  thermal_profile?: string | null;
  seasonality_mode?: string | null;
  peak_seasons?: string[] | null;
  in_season_now?: boolean | null;
  carb_load?: string | null;
  health_tier?: string | null;
  nutrition_traits?: string[] | null;
  active_prep_min?: number | null;
  passive_cook_min?: number | null;
  total_time_min?: number | null;
  effort_tier?: string | null;
  free_tags?: string[] | null;
  chef_notes?: string | null;
  variations?: string[] | null;
  pairs_with?: string[] | null;
  times_cooked?: number | null;
  keep_prior_count?: number | null;
  last_cooked_at?: string | null;
  ingredients?: Array<{ name: string; quantity?: number | string | null; unit?: string | null; note?: string | null }>;
  steps?: string[];
  updated_at?: string | null;
}

export function mapChefToV2Record(raw: ChefRecipeRaw): V2SyncRecord {
  const isStub = raw.status === "stub" || raw.status === "idea" || raw.source_type === "keep";
  const cooked = raw.times_cooked ?? 0;
  const publicRefUrl = normalizePublicUrl(raw.source_ref);
  const rawImg = typeof raw.image_path === "string" ? raw.image_path.trim() : "";
  const heroImageUrl = rawImg
    ? rawImg.startsWith("/") || /^https?:\/\//i.test(rawImg)
      ? rawImg
      : `/curio/api/v1/media/chef/${encodeURIComponent(rawImg.replace(/^.*[/\\]/, ""))}`
    : null;
  const igShortcode = extractInstagramShortcodeFromUrl(raw.source_ref);

  return {
    sourceSystem: "chef",
    externalId: raw.slug,
    ingestionChannel: "sync",
    sourceRole: "authoritative_recipe",
    kind: "recipe",
    subtype: "recipe",
    silhouette: "recipe_card",
    title: raw.title,
    summary: raw.description ?? null,
    primaryDomain: "cooking",
    domains: ["cooking"],
    heroImageUrl,
    canonicalUrl: publicRefUrl,
    stance: isStub ? "none" : "saved_ref",
    consumptionState: isStub ? "idea" : cooked > 0 ? "consumed" : "queued",
    consumedAt: raw.last_cooked_at ?? null,
    consumedCount: cooked,
    personalNotes: raw.chef_notes ?? null,
    facets: {
      ...(typeof raw.servings === "number" && raw.servings > 0 ? { servings: raw.servings } : {}),
      ...(raw.meal_types?.length ? { mealTypes: raw.meal_types } : {}),
      ...(raw.cuisine ? { cuisine: raw.cuisine } : {}),
      ...(raw.primary_protein ? { primaryProtein: raw.primary_protein } : {}),
      ...(raw.carb_base ? { carbBase: raw.carb_base } : {}),
      ...(raw.kid_friendly !== undefined ? { kidFriendly: raw.kid_friendly } : {}),
      ...(raw.spice_level !== undefined ? { spiceLevel: raw.spice_level } : {}),
      ...(raw.allergens?.length ? { allergens: raw.allergens } : {}),
      ...(raw.diet_flags?.length ? { dietFlags: raw.diet_flags } : {}),
      ...(raw.thermal_profile ? { thermalProfile: raw.thermal_profile } : {}),
      ...(raw.seasonality_mode ? { seasonalityMode: raw.seasonality_mode } : {}),
      ...(raw.peak_seasons?.length ? { peakSeasons: raw.peak_seasons } : {}),
      ...(raw.in_season_now !== undefined ? { inSeasonNow: raw.in_season_now } : {}),
      ...(raw.carb_load ? { carbLoad: raw.carb_load } : {}),
      ...(raw.health_tier ? { healthTier: raw.health_tier } : {}),
      ...(raw.nutrition_traits?.length ? { nutritionTraits: raw.nutrition_traits } : {}),
      ...(typeof raw.active_prep_min === "number" ? { activePrepMin: raw.active_prep_min } : {}),
      ...(typeof raw.passive_cook_min === "number" ? { passiveCookMin: raw.passive_cook_min } : {}),
      ...(typeof raw.total_time_min === "number" ? { totalTimeMin: raw.total_time_min } : {}),
      ...(raw.effort_tier ? { effortTier: raw.effort_tier } : {}),
      ...(raw.variations?.length ? { variations: raw.variations } : {}),
      ...(raw.pairs_with?.length ? { pairsWith: raw.pairs_with } : {}),
      ...(raw.ingredients?.length ? { ingredients: raw.ingredients } : {}),
      ...(raw.steps?.length ? { steps: raw.steps } : {}),
    },
    privateState: {
      sourceType: raw.source_type ?? undefined,
      keepPriorCount: raw.keep_prior_count ?? undefined,
    },
    tags: raw.free_tags ?? [],
    identifiers: [
      { namespace: "chef_slug", value: raw.slug, confidence: 1.0 },
      ...(igShortcode ? [{ namespace: "ig_shortcode", value: igShortcode, confidence: 1.0 }] : []),
    ],
    sourceUrl: raw.source_ref ?? null,
    isPrivateUrl: isPrivateUrl(raw.source_ref),
    sourceState: { status: raw.status ?? "complete", sourceType: raw.source_type ?? null },
    rawPayload: raw as unknown as Record<string, unknown>,
    upstreamUpdatedAt: raw.updated_at ?? null,
  };
}

export interface InstagramPostRaw {
  shortcode: string;
  permalink: string;
  authorUsername?: string | null;
  authorFullName?: string | null;
  caption?: string | null;
  mediaType?: string | null;
  takenAt?: string | null;
  collections?: string[];
  coverUrl?: string | null;
  location?: { name?: string | null; address?: string | null; city?: string | null; lat?: number; lng?: number } | null;
}

export function mapInstagramToV2Record(
  post: InstagramPostRaw,
  classification: {
    mode: "reference_clip" | "primary_subject";
    kind?: ItemKind;
    subtype?: string | null;
    title: string;
    summary?: string | null;
    primaryDomain?: string | null;
    brandOrCreator?: string | null;
    tags?: string[];
  }
): V2SyncRecord {
  const isShoppingCollection = (post.collections ?? []).some((c) =>
    /\b(wishlist|buy|shop|gifts?|to buy)\b/i.test(c)
  );

  if (classification.mode === "reference_clip") {
    return {
      sourceSystem: "instagram",
      externalId: post.shortcode,
      ingestionChannel: "sync",
      sourceRole: "reference_clip",
      kind: "media_clip",
      subtype: "social_post",
      silhouette: "art_frame",
      title: classification.title,
      summary: classification.summary ?? post.caption?.slice(0, 300) ?? null,
      primaryDomain: classification.primaryDomain ?? null,
      domains: classification.primaryDomain ? [classification.primaryDomain] : [],
      heroImageUrl: post.coverUrl ?? null,
      canonicalUrl: normalizePublicUrl(post.permalink),
      stance: "saved_ref",
      facets: {
        platform: "instagram",
        ...(post.authorUsername ? { authorHandle: post.authorUsername } : {}),
        ...(post.authorFullName ? { authorName: post.authorFullName } : {}),
        ...(post.mediaType ? { mediaType: post.mediaType } : {}),
        ...(post.caption ? { caption: post.caption } : {}),
        ...(post.takenAt ? { publishedAt: post.takenAt } : {}),
        ...(post.location?.name ? { locationName: post.location.name } : {}),
      },
      tags: classification.tags ?? [],
      identifiers: [{ namespace: "ig_shortcode", value: post.shortcode, confidence: 1.0 }],
      sourceUrl: post.permalink,
      isPrivateUrl: false,
      sourceState: { collections: post.collections ?? [] },
      rawPayload: post as unknown as Record<string, unknown>,
    };
  }

  const targetKind: ItemKind = classification.kind ?? "place";
  const facets: Record<string, unknown> = {};
  if (targetKind === "place" && post.location) {
    if (post.location.address) facets.address = post.location.address;
    if (post.location.city ?? post.location.name) facets.city = post.location.city ?? post.location.name;
    if (typeof post.location.lat === "number") facets.lat = post.location.lat;
    if (typeof post.location.lng === "number") facets.lng = post.location.lng;
  }

  return {
    sourceSystem: "instagram",
    externalId: post.shortcode,
    ingestionChannel: "sync",
    sourceRole: "reference_clip",
    kind: targetKind,
    subtype: classification.subtype ?? targetKind,
    silhouette: targetKind === "place" ? "map_pass" : targetKind === "recipe" ? "recipe_card" : "product_card",
    title: classification.title,
    summary: classification.summary ?? null,
    brandOrCreator: classification.brandOrCreator ?? null,
    primaryDomain: classification.primaryDomain ?? null,
    domains: classification.primaryDomain ? [classification.primaryDomain] : [],
    heroImageUrl: post.coverUrl ?? null,
    canonicalUrl: normalizePublicUrl(post.permalink),
    stance: isShoppingCollection ? "wishlist" : "saved_ref",
    facets,
    tags: classification.tags ?? [],
    identifiers: [{ namespace: "ig_shortcode", value: post.shortcode, confidence: 1.0 }],
    sourceUrl: post.permalink,
    isPrivateUrl: false,
    sourceState: { collections: post.collections ?? [], authorHandle: post.authorUsername ?? null },
    rawPayload: post as unknown as Record<string, unknown>,
  };
}

export function mapLetterboxdToV2Record(film: {
  slug: string;
  filmTitle: string;
  filmYear?: number | null;
  director?: string | null;
  genres?: string[];
  memberRating?: number | null;
  watchedDate?: string | null;
  rewatch?: boolean;
  isWatchlist?: boolean;
  tmdbId?: string | null;
  posterUrl?: string | null;
  reviewText?: string | null;
  letterboxdUrl: string;
  letterboxdTags?: string[];
}): V2SyncRecord {
  const rating10 =
    typeof film.memberRating === "number" ? Math.min(10, Math.max(0, film.memberRating * 2)) : null;

  return {
    sourceSystem: "letterboxd",
    externalId: film.slug,
    ingestionChannel: "sync",
    sourceRole: "consumption_log",
    kind: "film",
    subtype: "film",
    silhouette: "tall_portrait",
    title: film.filmTitle,
    brandOrCreator: film.director ?? null,
    year: film.filmYear ?? null,
    primaryDomain: "cinema",
    domains: ["cinema"],
    heroImageUrl: film.posterUrl ?? null,
    canonicalUrl: normalizePublicUrl(film.letterboxdUrl),
    stance: film.isWatchlist ? "wishlist" : "saved_ref",
    consumptionState: film.isWatchlist ? "queued" : "consumed",
    consumedAt: film.watchedDate ?? null,
    consumedCount: film.isWatchlist ? 0 : film.rewatch ? 2 : 1,
    rating: rating10,
    pricePaidCents: null,
    personalNotes: film.reviewText ?? null,
    facets: {
      ...(film.genres?.length ? { genres: film.genres } : {}),
    },
    identifiers: [
      { namespace: "letterboxd", value: film.slug, confidence: 1.0 },
      ...(film.tmdbId ? [{ namespace: "tmdb_movie", value: film.tmdbId, confidence: 1.0 }] : []),
    ],
    sourceUrl: film.letterboxdUrl,
    isPrivateUrl: false,
    sourceState: {
      nativeRating5: film.memberRating ?? null,
      watchedDate: film.watchedDate ?? null,
      rewatch: Boolean(film.rewatch),
      isWatchlist: Boolean(film.isWatchlist),
      letterboxdTags: film.letterboxdTags ?? [],
    },
    rawPayload: film as unknown as Record<string, unknown>,
  };
}

export function mapFilmAffinityToV2Record(film: {
  filmaffinityId: string;
  title: string;
  releaseYear?: number | null;
  director?: string | null;
  genres?: string[];
  filmaffinityRating10?: number | null;
  dateWatched?: string | null;
  isWatchlist?: boolean;
  review?: string | null;
  posterUrl?: string | null;
  canonicalUrl: string;
  tmdbId?: string | null;
}): V2SyncRecord {
  return {
    sourceSystem: "filmaffinity",
    externalId: film.filmaffinityId,
    ingestionChannel: "import",
    sourceRole: "consumption_log",
    kind: "film",
    subtype: "film",
    silhouette: "tall_portrait",
    title: film.title,
    brandOrCreator: film.director ?? null,
    year: film.releaseYear ?? null,
    primaryDomain: "cinema",
    domains: ["cinema"],
    heroImageUrl: film.posterUrl ?? null,
    canonicalUrl: normalizePublicUrl(film.canonicalUrl),
    stance: film.isWatchlist ? "wishlist" : "saved_ref",
    consumptionState: film.isWatchlist ? "queued" : "consumed",
    consumedAt: film.dateWatched ?? null,
    consumedCount: film.isWatchlist ? 0 : 1,
    rating: typeof film.filmaffinityRating10 === "number" ? film.filmaffinityRating10 : null,
    pricePaidCents: null,
    personalNotes: film.review ?? null,
    facets: {
      ...(film.genres?.length ? { genres: film.genres } : {}),
    },
    identifiers: [
      { namespace: "filmaffinity", value: film.filmaffinityId, confidence: 1.0 },
      ...(film.tmdbId ? [{ namespace: "tmdb_movie", value: film.tmdbId, confidence: 1.0 }] : []),
    ],
    sourceUrl: film.canonicalUrl,
    isPrivateUrl: false,
    sourceState: {
      filmaffinityRating10: film.filmaffinityRating10 ?? null,
      dateWatched: film.dateWatched ?? null,
      isWatchlist: Boolean(film.isWatchlist),
    },
    rawPayload: film as unknown as Record<string, unknown>,
  };
}

export function mapGoodreadsToV2Record(book: {
  bookId: string;
  title: string;
  author?: string | null;
  isbn?: string | null;
  isbn13?: string | null;
  userRating?: number | null;
  userReadAt?: string | null;
  userDateAdded?: string | null;
  userReview?: string | null;
  bookPublished?: number | null;
  numPages?: number | null;
  coverUrl?: string | null;
  publisher?: string | null;
  shelf: string;
  customShelves?: string[];
  ownedCopies?: number;
  bookUrl: string;
}): V2SyncRecord {
  const shelf = book.shelf.toLowerCase();
  const consumptionState =
    shelf === "read" ? "consumed" : shelf === "currently-reading" ? "in_progress" : "queued";
  const isOwned = (book.ownedCopies ?? 0) > 0;
  const rating10 =
    typeof book.userRating === "number" && book.userRating > 0
      ? Math.min(10, book.userRating * 2)
      : null;

  const identifiers: Array<{ namespace: string; value: string; confidence?: number }> = [
    { namespace: "goodreads", value: book.bookId, confidence: 1.0 },
  ];
  if (book.isbn13) identifiers.push({ namespace: "isbn13", value: book.isbn13, confidence: 1.0 });
  if (book.isbn) identifiers.push({ namespace: "isbn10", value: book.isbn, confidence: 1.0 });

  return {
    sourceSystem: "goodreads",
    externalId: book.bookId,
    ingestionChannel: "sync",
    sourceRole: "consumption_log",
    kind: "book",
    subtype: "book",
    silhouette: "book_jacket",
    title: book.title,
    brandOrCreator: book.author ?? null,
    year: book.bookPublished ?? null,
    primaryDomain: "reading",
    domains: ["reading"],
    heroImageUrl: book.coverUrl ?? null,
    canonicalUrl: normalizePublicUrl(book.bookUrl),
    stance: isOwned ? "owned" : shelf === "to-read" ? "wishlist" : "saved_ref",
    consumptionState,
    consumedAt: book.userReadAt ?? null,
    consumedCount: shelf === "read" ? 1 : 0,
    rating: rating10,
    pricePaidCents: null,
    personalNotes: book.userReview ?? null,
    facets: {
      ...(book.publisher ? { publisher: book.publisher } : {}),
      ...(typeof book.numPages === "number" && book.numPages > 0 ? { pageCount: book.numPages } : {}),
    },
    identifiers,
    sourceUrl: book.bookUrl,
    isPrivateUrl: false,
    sourceState: {
      shelf: book.shelf,
      customShelves: book.customShelves ?? [],
      nativeRating5: book.userRating ?? null,
      dateRead: book.userReadAt ?? null,
      dateAdded: book.userDateAdded ?? null,
      ownedCopies: book.ownedCopies ?? 0,
    },
    rawPayload: book as unknown as Record<string, unknown>,
  };
}
