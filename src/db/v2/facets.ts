import { z } from "zod";

export const ITEM_KINDS = [
  "product",
  "garment",
  "outfit",
  "book",
  "film",
  "music",
  "game",
  "software",
  "recipe",
  "place",
  "media_clip",
  "kit",
  "note",
  "creator",
  "wine",
  "artwork",
] as const;
export type ItemKind = (typeof ITEM_KINDS)[number];

export const ITEM_STANCES = [
  "owned",
  "wishlist",
  "saved_ref",
  "retired",
  "sold",
  "archived",
  "none",
] as const;
export type ItemStance = (typeof ITEM_STANCES)[number];

export const CONSUMPTION_STATES = [
  "idea",
  "queued",
  "in_progress",
  "consumed",
  "revisit",
] as const;
export type ConsumptionState = (typeof CONSUMPTION_STATES)[number];

export const OWNER_SCOPES = ["personal", "home", "family", "shared"] as const;
export type OwnerScope = (typeof OWNER_SCOPES)[number];

export const VISIBILITIES = ["PRIVATE", "UNLISTED", "PUBLIC"] as const;
export type Visibility = (typeof VISIBILITIES)[number];

export const RELATION_CATEGORIES = [
  "structural",
  "wear",
  "reference",
  "editorial",
] as const;
export type RelationCategory = (typeof RELATION_CATEGORIES)[number];

export const EDGE_ORIGINS = ["manual", "synced", "inferred"] as const;
export type EdgeOrigin = (typeof EDGE_ORIGINS)[number];

export const EDGE_STATUSES = ["active", "dismissed", "suspended"] as const;
export type EdgeStatus = (typeof EDGE_STATUSES)[number];

export const OBSERVATION_ROLES = [
  "authoritative_ownership",
  "authoritative_wardrobe",
  "authoritative_recipe",
  "consumption_log",
  "reference_clip",
  "enrichment",
  "manual_record",
] as const;
export type ObservationRole = (typeof OBSERVATION_ROLES)[number];

export const INGESTION_CHANNELS = [
  "sync",
  "omnibox",
  "chrome_extension",
  "bookmarklet",
  "share_target",
  "import",
  "mcp",
  "manual_form",
  "curio_push",
  "audio",
] as const;
export type IngestionChannel = (typeof INGESTION_CHANNELS)[number];

export const WORK_UNIQUE_NAMESPACES = [
  "isbn13",
  "isbn10",
  "tmdb_movie",
  "tmdb_tv",
  "imdb",
  "goodreads",
  "filmaffinity",
  "letterboxd",
  "wikipedia",
  "osm_id",
  "spotify_album",
  "spotify_artist",
  "spotify_track",
  "ytmusic_video",
  "mbid_artist",
  "mbid_release_group",
  "isrc",
  "igdb_id",
  "steam_appid",
  "vivino_vintage",
  "cellar_slug",
  "wine_canonical",
  "met_object_id",
  "aic_id",
  "github_repo",
  "bundle_id",
  "homebrew_cask",
] as const;

export const NON_UNIQUE_NAMESPACES = [
  "wikidata_qid",
  "vivino_wine",
  "mbid_release",
  "discogs_master",
  "discogs_release",
  "mpn",
  "gtin",
  "asin",
  "purchase_hub",
  "closet_garment",
  "closet_outfit",
  "chef_slug",
  "ig_shortcode",
  "url_canonical",
  "spotify_playlist",
  "ytmusic_playlist",
] as const;

export const IDENTIFIER_NAMESPACES = [
  ...WORK_UNIQUE_NAMESPACES,
  ...NON_UNIQUE_NAMESPACES,
] as const;
export type IdentifierNamespace = (typeof IDENTIFIER_NAMESPACES)[number];

export function isWorkUniqueNamespace(ns: string): boolean {
  return (WORK_UNIQUE_NAMESPACES as readonly string[]).includes(ns);
}

// --- Public-Safe Shareable Facets per Kind (NO private telemetry, NO author/director dup) ---

export const productDesignFacetsSchema = z
  .object({
    designer: z.string().optional(),
    manufacturer: z.string().optional(),
    designYear: z.number().int().optional(),
    dimensionsCm: z.string().optional(),
    materials: z.array(z.string()).optional(),
    finish: z.string().optional(),
    room: z.string().optional(),
    edition: z.string().optional(),
  })
  .strict();

export const productFacetsSchema = z
  .object({
    specs: z.record(z.string(), z.unknown()).optional(),
    features: z.array(z.string()).optional(),
    dimensions: z.string().optional(),
    weightGrams: z.number().nonnegative().optional(),
    releaseYear: z.number().int().optional(),
    design: productDesignFacetsSchema.optional(),
  })
  .strict();

export const garmentFacetsSchema = z
  .object({
    garmentType: z.string().optional(),
    garmentSubtype: z.string().optional(),
    pattern: z.string().optional(),
    style: z.string().optional(),
    seasons: z.array(z.string()).optional(),
    size: z.string().optional(),
    isWaterproof: z.boolean().optional(),
    cutoutUrl: z.string().optional(),
    specs: z.record(z.string(), z.unknown()).optional(),
  })
  .strict();

export const outfitFacetsSchema = z
  .object({
    occasion: z.string().optional(),
    weather: z.string().optional(),
    tempC: z.number().optional(),
    outfitKind: z.string().optional(),
    garmentCount: z.number().int().nonnegative().optional(),
  })
  .strict();

export const bookFacetsSchema = z
  .object({
    publisher: z.string().optional(),
    pageCount: z.number().int().positive().optional(),
    edition: z.string().optional(),
    language: z.string().optional(),
    format: z.string().optional(),
    obiText: z.string().optional(),
    genres: z.array(z.string()).optional(),
    marginQuotes: z
      .array(
        z.object({
          text: z.string(),
          page: z.union([z.number(), z.string()]).optional(),
          note: z.string().optional(),
        })
      )
      .optional(),
  })
  .strict();

export const filmFacetsSchema = z
  .object({
    cast: z.array(z.string()).optional(),
    genres: z.array(z.string()).optional(),
    runtimeMin: z.number().int().positive().optional(),
    originalTitle: z.string().optional(),
    country: z.string().optional(),
    mediaSubtype: z.enum(["film", "series", "documentary", "short"]).optional(),
  })
  .strict();

export const musicFacetsSchema = z
  .object({
    musicType: z.enum(["album", "track", "playlist"]).optional(),
    genres: z.array(z.string()).optional(),
    label: z.string().optional(),
    catalogNo: z.string().optional(),
    format: z.string().optional(),
    trackCount: z.number().int().positive().optional(),
    durationMin: z.number().positive().optional(),
    durationSec: z.number().int().positive().optional(),
    bpm: z.number().positive().optional(),
    isrc: z.string().optional(),
    platform: z.string().optional(),
    externalPlaylistUrl: z.string().optional(),
    tracks: z.array(z.string()).optional(),
    tracklist: z
      .array(
        z.union([
          z.string(),
          z
            .object({
              title: z.string(),
              durationSec: z.number().optional(),
              position: z.number().optional(),
            })
            .strict(),
        ])
      )
      .optional(),
  })
  .strict();

export const gameFacetsSchema = z
  .object({
    platforms: z.array(z.string()).optional(),
    genres: z.array(z.string()).optional(),
    developer: z.string().optional(),
    publisher: z.string().optional(),
    multiplayer: z.boolean().optional(),
    estimatedHoursMain: z.number().nonnegative().optional(),
    metacriticScore: z.number().min(0).max(100).optional(),
    series: z.string().optional(),
  })
  .strict();

export const softwareFacetsSchema = z
  .object({
    platform: z.string().optional(),
    platforms: z.array(z.string()).optional(),
    licenseType: z.string().optional(),
    billingCycle: z.string().optional(),
    category: z.string().optional(),
    openSourceRepoUrl: z.string().optional(),
    pricingModel: z.enum(["free", "oss", "one_time", "subscription", "freemium"]).optional(),
  })
  .strict();

export const recipeIngredientSchema = z.object({
  name: z.string(),
  quantity: z.union([z.number(), z.string()]).nullable().optional(),
  unit: z.string().nullable().optional(),
  note: z.string().nullable().optional(),
  role: z.string().nullable().optional(),
  slug: z.string().nullable().optional(),
  storageType: z.string().nullable().optional(),
});

export const recipeFacetsSchema = z
  .object({
    servings: z.number().positive().nullable().optional(),
    mealTypes: z.array(z.string()).optional(),
    cuisine: z.string().nullable().optional(),
    primaryProtein: z.string().nullable().optional(),
    carbBase: z.string().nullable().optional(),
    kidFriendly: z.union([z.boolean(), z.number().int()]).nullable().optional(),
    spiceLevel: z.union([z.string(), z.number()]).nullable().optional(),
    allergens: z.array(z.string()).optional(),
    dietFlags: z.array(z.string()).optional(),
    thermalProfile: z.string().nullable().optional(),
    seasonalityMode: z.string().nullable().optional(),
    peakSeasons: z.array(z.string()).optional(),
    inSeasonNow: z.boolean().nullable().optional(),
    carbLoad: z.string().nullable().optional(),
    healthTier: z.string().nullable().optional(),
    nutritionTraits: z.array(z.string()).optional(),
    activePrepMin: z.number().nonnegative().nullable().optional(),
    passiveCookMin: z.number().nonnegative().nullable().optional(),
    totalTimeMin: z.number().nonnegative().nullable().optional(),
    effortTier: z.string().nullable().optional(),
    variations: z.array(z.string()).optional(),
    pairsWith: z.array(z.string()).optional(),
    ingredients: z.array(z.union([z.string(), recipeIngredientSchema])).optional(),
    steps: z.array(z.union([z.string(), z.record(z.string(), z.unknown())])).optional(),
  })
  .strict();

export const placeFacetsSchema = z
  .object({
    address: z.string().nullable().optional(),
    city: z.string().nullable().optional(),
    country: z.string().nullable().optional(),
    lat: z.number().nullable().optional(),
    lng: z.number().nullable().optional(),
    placeCategory: z.string().nullable().optional(),
  })
  .strict();

export const mediaClipFacetsSchema = z
  .object({
    platform: z.string().optional(),
    authorHandle: z.string().optional(),
    authorName: z.string().optional(),
    mediaType: z.string().optional(),
    caption: z.string().optional(),
    transcript: z.string().optional(),
    localMediaPaths: z.array(z.string()).optional(),
    durationSec: z.number().nonnegative().optional(),
    publishedAt: z.string().optional(),
    audioTrack: z.string().optional(),
    locationName: z.string().optional(),
  })
  .strict();

export const kitFacetsSchema = z
  .object({
    purpose: z.string().optional(),
    specs: z.record(z.string(), z.unknown()).optional(),
  })
  .strict();

export const noteFacetsSchema = z
  .object({
    quoteText: z.string().optional(),
    sourceWork: z.string().optional(),
    spokenAt: z.string().optional(),
    speaker: z.string().optional(),
    context: z.string().optional(),
    locationLabel: z.string().optional(),
    city: z.string().optional(),
    ageLabel: z.string().optional(),
    ageMonths: z.number().nonnegative().optional(),
    audioUrl: z.string().optional(),
    audioDurationSec: z.number().nonnegative().optional(),
    transcriptRaw: z.string().optional(),
    capturedBy: z.string().optional(),
    captureChannel: z.string().optional(),
    language: z.string().optional(),
    specs: z.record(z.string(), z.unknown()).optional(),
  })
  .strict();

export const creatorFacetsSchema = z
  .object({
    role: z.string().optional(),
    birthYear: z.number().int().optional(),
    deathYear: z.number().int().optional(),
    nationality: z.string().optional(),
    movements: z.array(z.string()).optional(),
    disciplines: z.array(z.string()).optional(),
    websiteUrl: z.string().optional(),
    notableWorks: z.array(z.string()).optional(),
  })
  .strict();

export const wineFacetsSchema = z
  .object({
    winery: z.string().optional(),
    country: z.string().optional(),
    region: z.string().optional(),
    appellation: z.string().optional(),
    varietals: z.array(z.string()).optional(),
    colorStyle: z
      .enum(["red", "white", "rose", "sparkling", "orange", "fortified", "dessert"])
      .optional(),
    abv: z.number().nonnegative().optional(),
    drinkingWindowFrom: z.number().int().optional(),
    drinkingWindowTo: z.number().int().optional(),
    servingTempC: z.number().optional(),
    servingTempLabel: z.string().optional(),
    decantingMinutes: z.number().int().nonnegative().optional(),
    qualityTier: z.string().optional(),
    globalScore: z.number().min(0).max(100).optional(),
    vivinoRating: z.number().min(0).max(5).optional(),
    qualitySource: z.string().optional(),
    labelImageUrl: z.string().optional(),
    agingClass: z.enum(["improve", "peak", "fresh"]).optional(),
    peakWindow: z.string().optional(),
    agingNote: z.string().optional(),
    drinkingWindowNote: z.string().optional(),
    cellarPairings: z.array(z.string()).optional(),
    tastingNotes: z.array(z.string()).optional(),
  })
  .strict();

export const artworkFacetsSchema = z
  .object({
    yearCreated: z.string().optional(),
    medium: z.string().optional(),
    dimensionsCm: z.string().optional(),
    movement: z.string().optional(),
    collectionOrMuseum: z.string().optional(),
    accessionNumber: z.string().optional(),
    iiifImageUrl: z.string().optional(),
    artFormat: z
      .enum([
        "original",
        "print",
        "photography",
        "engraving",
        "sculpture",
        "textile",
        "poster",
        "drawing",
        "mixed_media",
        "architecture",
        "other",
      ])
      .optional(),
    edition: z.string().optional(),
    editionSize: z.number().int().positive().optional(),
    signed: z.boolean().optional(),
    framed: z.boolean().optional(),
    frameDetails: z.string().optional(),
    provenance: z.string().optional(),
    certificateOfAuthenticity: z.boolean().optional(),
  })
  .strict();

export const FACET_SCHEMAS_BY_KIND = {
  product: productFacetsSchema,
  garment: garmentFacetsSchema,
  outfit: outfitFacetsSchema,
  book: bookFacetsSchema,
  film: filmFacetsSchema,
  music: musicFacetsSchema,
  game: gameFacetsSchema,
  software: softwareFacetsSchema,
  recipe: recipeFacetsSchema,
  place: placeFacetsSchema,
  media_clip: mediaClipFacetsSchema,
  kit: kitFacetsSchema,
  note: noteFacetsSchema,
  creator: creatorFacetsSchema,
  wine: wineFacetsSchema,
  artwork: artworkFacetsSchema,
} as const;

export function validateFacetsForKind(
  kind: ItemKind,
  raw: Record<string, unknown>
): Record<string, unknown> {
  const schema = FACET_SCHEMAS_BY_KIND[kind];
  return schema.parse(raw);
}

// --- Private Operational State (NEVER serialized publicly) ---

export const privateStateSchema = z
  .object({
    inLaundry: z.boolean().optional(),
    isFavorite: z.boolean().optional(),
    lastWornAt: z.string().optional(),
    wornDate: z.string().optional(),
    costPerWearCents: z.number().int().nonnegative().optional(),
    serialNumber: z.string().optional(),
    retailerPurchasedFrom: z.string().optional(),
    hasManual: z.boolean().optional(),
    manualUrl: z.string().optional(),
    lastSyncedClosetNotes: z.string().nullable().optional(),
    sourceType: z.string().optional(),
    keepPriorCount: z.number().int().nonnegative().optional(),
    rawCollections: z.array(z.string()).optional(),
    bottleQty: z.number().int().nonnegative().optional(),
    bottleFormatMl: z.number().int().positive().optional(),
    cellarLocation: z.string().optional(),
    purchaseHubSyncedQty: z.number().int().nonnegative().optional(),
    inventoryVerifiedAt: z.string().optional(),
    lastOrderReconciledAt: z.string().optional(),
    createdBy: z.string().optional(),
    cellarEvents: z
      .array(
        z
          .object({
            id: z.string(),
            type: z.enum(["drank", "gifted"]),
            date: z.string(),
            note: z.string().optional(),
            score: z.number().min(0).max(10).optional(),
            recipient: z.string().optional(),
            recipeSlug: z.string().optional(),
            recipeTitle: z.string().optional(),
            actor: z.string().optional(),
            createdAt: z.string().optional(),
          })
          .strict()
      )
      .optional(),
    tastingLogs: z
      .array(
        z
          .object({
            date: z.string(),
            note: z.string(),
            score: z.number().min(0).max(10).optional(),
          })
          .strict()
      )
      .optional(),
    ownedPlatform: z.string().optional(),
    hoursPlayed: z.number().nonnegative().optional(),
    completionPct: z.number().min(0).max(100).optional(),
    renewalDate: z.string().optional(),
    seatCount: z.number().int().positive().optional(),
    licenseRef: z.string().optional(),
    quantity: z.number().int().positive().optional(),
    customsCostCents: z.number().int().nonnegative().optional(),
    framingCostCents: z.number().int().nonnegative().optional(),
    scroogeTxIds: z.array(z.string()).optional(),
    orderRef: z.string().optional(),
    extra: z.record(z.string(), z.unknown()).optional(),
  })
  .strict();
export type PrivateState = z.infer<typeof privateStateSchema>;

// --- 3-Way User Override Metadata ---

export const userOverrideEntrySchema = z.object({
  editedAt: z.string(),
  lastSyncedValue: z.unknown(),
  sourceSystem: z.string().optional(),
});
export const userOverridesSchema = z.record(z.string(), userOverrideEntrySchema);
export type UserOverrides = z.infer<typeof userOverridesSchema>;

// --- SQL-Pushable Collection Query Spec ---

export const collectionQuerySpecSchema = z
  .object({
    kinds: z.array(z.enum(ITEM_KINDS)).optional(),
    subtypes: z.array(z.string()).optional(),
    excludeSubtypes: z.array(z.string()).optional(),
    domains: z.array(z.string()).optional(),
    stances: z.array(z.enum(ITEM_STANCES)).optional(),
    consumptionStates: z.array(z.enum(CONSUMPTION_STATES)).optional(),
    excludeConsumptionStates: z.array(z.enum(CONSUMPTION_STATES)).optional(),
    ownerScopes: z.array(z.enum(OWNER_SCOPES)).optional(),
    tagsAny: z.array(z.string()).optional(),
    sources: z.array(z.string()).optional(),
    brand: z.string().optional(),
    connectedToItemId: z.string().optional(),
    maxPriceCents: z.number().int().nonnegative().optional(),
    sortBy: z.enum(["created_desc", "updated_desc", "consumed_desc", "title_asc", "rating_desc"]).optional(),
  })
  .strict();
export type CollectionQuerySpec = z.infer<typeof collectionQuerySpecSchema>;

export const RATING_ALLOWED_PUBLIC_KINDS = new Set<ItemKind>([
  "book",
  "film",
  "music",
  "game",
  "place",
  "recipe",
  "wine",
  "artwork",
]);
