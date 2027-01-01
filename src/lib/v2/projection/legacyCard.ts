import type { CardData } from "@/components/cards/PolymorphicCard";
import type { ConnectedItem, ConnectionType } from "@/lib/connections/service";
import type { PublicItemProjection } from "@/db/v2/visibility";
import type { V2EdgeItem } from "@/lib/v2/edges/service";
import type { V2ItemDetails } from "@/lib/v2/items/service";
import { mapV2KindToLegacy } from "./archetypeMap";
import { normalizeItemHeroImageUrl } from "./mediaUrl";

export { mapV2KindToLegacy };

const DIRECT_LEGACY_TYPES = new Set<string>([
  "PAIRED_WITH",
  "SOUNDTRACK_TO",
  "CONSUMED_AT",
  "COUNTERPOINT_TO",
  "INSPIRED_BY",
]);

export function mapV2RelationToLegacyType(relationType: string): ConnectionType {
  if (relationType === "WORN_IN") return "WORN_ON";
  if (relationType === "CO_WORN_WITH" || relationType === "PAIRS_WITH") return "PAIRED_WITH";
  if (relationType === "VARIANT_OF") return "MATERIAL_VARIANT";
  if (relationType === "REPLACED_BY") return "EVOLUTION_OF";
  if (
    relationType === "ACCESSORY_FOR" ||
    relationType === "MOUNTED_ON" ||
    relationType === "PART_OF" ||
    relationType === "COMPATIBLE_WITH" ||
    relationType === "USED_WITH"
  ) {
    return "COMPLEMENTARY_TO";
  }
  if (
    relationType === "ABOUT" ||
    relationType === "MENTIONS" ||
    relationType === "EXTRACTED_FROM" ||
    relationType === "CREATED_BY" ||
    relationType === "DESIGNED_BY" ||
    relationType === "PRODUCED_BY"
  ) {
    return "DERIVATION_OF";
  }
  if (relationType === "EXHIBITED_AT") {
    return "CONSUMED_AT";
  }
  if (DIRECT_LEGACY_TYPES.has(relationType)) {
    return relationType as ConnectionType;
  }
  return "PAIRED_WITH";
}

export function mapV2EdgeToLegacyConnectedItem(edge: V2EdgeItem): ConnectedItem {
  const { coreType, typePath } = mapV2KindToLegacy(edge.item.kind, edge.item.subtype);
  const isAutoCoWear = edge.relationType === "CO_WORN_WITH" && edge.origin === "synced";
  return {
    connectionId: edge.edgeId,
    connectionType: mapV2RelationToLegacyType(edge.relationType),
    contextNote: edge.note,
    direction: edge.direction,
    saveId: edge.item.id,
    title: edge.item.title,
    heroImageUrl: normalizeItemHeroImageUrl(edge.item.kind, edge.item.heroImageUrl),
    coreType,
    typePath,
    weight: edge.weight,
    confidence: edge.confidence,
    isBidirectional: edge.isSymmetric,
    ...(isAutoCoWear ? { isAutoCoWear: true } : {}),
    metadata: edge.metadata,
  };
}

function safeParseJson<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function toLegacyCardProjectionFromDetails(details: V2ItemDetails): CardData {
  const { item } = details;
  const { coreType, typePath } = mapV2KindToLegacy(item.kind, item.subtype);
  const facets = safeParseJson<Record<string, unknown>>(item.facets_json, {});
  const privateState = safeParseJson<Record<string, unknown>>(item.private_state_json, {});

  const coreStructuredData: Record<string, unknown> = {
    title: item.title,
    ...facets,
  };
  if (item.brand_or_creator) {
    coreStructuredData.brand = item.brand_or_creator;
    if (item.kind === "book") coreStructuredData.author = item.brand_or_creator;
    else if (item.kind === "film") coreStructuredData.director = item.brand_or_creator;
    else if (item.kind === "music" || item.kind === "artwork") coreStructuredData.artist = item.brand_or_creator;
  }
  if (item.kind === "wine") {
    const winery =
      (typeof facets.winery === "string" && facets.winery) || item.brand_or_creator || undefined;
    if (winery) {
      coreStructuredData.winery = winery;
      coreStructuredData.producer = winery;
    }
    if (item.year) coreStructuredData.vintage = item.year;
    if (Array.isArray(facets.varietals) && facets.varietals.length > 0) {
      coreStructuredData.varietal = facets.varietals.join(", ");
    }
    if (typeof facets.servingTempLabel === "string" && facets.servingTempLabel) {
      coreStructuredData.servingTemp = facets.servingTempLabel;
    } else if (typeof facets.servingTempC === "number") {
      coreStructuredData.servingTemp = `${facets.servingTempC}°C`;
    }
    if (facets.drinkingWindowFrom || facets.drinkingWindowTo) {
      coreStructuredData.drinkingWindow = [facets.drinkingWindowFrom, facets.drinkingWindowTo]
        .filter(Boolean)
        .join(" – ");
    } else if (typeof facets.peakWindow === "string" && facets.peakWindow) {
      coreStructuredData.drinkingWindow = facets.peakWindow;
    }
    if (item.hero_image_url && /\/media\/wines\//i.test(item.hero_image_url)) {
      coreStructuredData.hasCutout = true;
      coreStructuredData.cutoutUrl = item.hero_image_url;
    }
  }
  if (item.year) coreStructuredData.releaseYear = item.year;
  if (item.color) coreStructuredData.color = item.color;
  if (item.material) coreStructuredData.material = item.material;
  if (item.model) coreStructuredData.modelNumber = item.model;
  if (item.kind === "recipe") {
    coreStructuredData.timesCooked = item.consumed_count;
    coreStructuredData.lastCookedAt = item.consumed_at;
  } else if (
    item.kind === "outfit" &&
    (!Array.isArray(coreStructuredData.items) || coreStructuredData.items.length === 0)
  ) {
    const garmentEdges = details.edges.filter(
      (e) =>
        e.item.kind === "garment" &&
        (e.relationType === "WORN_IN" || e.relationType === "PAIRED_WITH")
    );
    const wornEdges = garmentEdges.filter((e) => e.relationType === "WORN_IN");
    const chosenEdges = wornEdges.length > 0 ? wornEdges : garmentEdges;
    if (chosenEdges.length > 0) {
      coreStructuredData.items = chosenEdges.map((e) => ({
        saveId: e.item.id,
        title: e.item.title,
        brand: e.item.subtype || "Closet",
        photoUrl: normalizeItemHeroImageUrl(e.item.kind, e.item.heroImageUrl),
      }));
    }
  }

  const userCustomValues: Record<string, unknown> = {};
  if (item.rating !== null) {
    userCustomValues.rating = item.kind === "book" || item.kind === "film" ? item.rating / 2 : item.rating;
  }
  if (item.kind === "film") {
    if (item.consumption_state === "consumed") userCustomValues.watchStatus = "WATCHED";
    else if (item.consumption_state === "queued") userCustomValues.watchStatus = "WATCHLIST";
    if (item.consumed_at) userCustomValues.dateWatched = item.consumed_at;
  } else if (item.kind === "book") {
    if (item.consumption_state === "consumed") {
      userCustomValues.readingStatus = "FINISHED";
      userCustomValues.shelf = "read";
    } else if (item.consumption_state === "in_progress") {
      userCustomValues.readingStatus = "READING";
      userCustomValues.shelf = "currently-reading";
    } else if (item.consumption_state === "queued") {
      userCustomValues.readingStatus = "WANT_TO_READ";
      userCustomValues.shelf = "to-read";
    }
    if (item.consumed_at) userCustomValues.dateRead = item.consumed_at;
    userCustomValues.owned = item.stance === "owned";
  } else if (item.kind === "garment") {
    userCustomValues.timesWorn = item.consumed_count;
    if (privateState.inLaundry !== undefined) userCustomValues.inLaundry = privateState.inLaundry;
    if (privateState.lastWornAt !== undefined) userCustomValues.lastWorn = privateState.lastWornAt;
    if (facets.size !== undefined) userCustomValues.size = facets.size;
  } else if (item.kind === "wine") {
    if (privateState.bottleQty !== undefined) userCustomValues.bottleQty = privateState.bottleQty;
    if (privateState.bottleFormatMl !== undefined) userCustomValues.bottleFormatMl = privateState.bottleFormatMl;
    if (privateState.cellarLocation !== undefined) userCustomValues.cellarLocation = privateState.cellarLocation;
    if (Array.isArray(privateState.cellarEvents)) userCustomValues.cellarEvents = privateState.cellarEvents;
    if (Array.isArray(privateState.tastingLogs)) userCustomValues.tastingLogs = privateState.tastingLogs;
  } else if (item.kind === "artwork") {
    if (item.consumption_state === "consumed") userCustomValues.seenInPerson = true;
    if (item.consumed_at) userCustomValues.seenDate = item.consumed_at;
    if (facets.framed !== undefined) userCustomValues.framed = facets.framed;
    if (item.location_label) userCustomValues.locationLabel = item.location_label;
    if (item.price_paid_cents !== null) userCustomValues.pricePaidCents = item.price_paid_cents;
    if (item.price_paid_currency) userCustomValues.pricePaidCurrency = item.price_paid_currency;
    if (item.acquired_at) userCustomValues.acquiredAt = item.acquired_at;
    if (privateState.quantity !== undefined) userCustomValues.quantity = privateState.quantity;
    if (privateState.customsCostCents !== undefined) userCustomValues.customsCostCents = privateState.customsCostCents;
    if (privateState.framingCostCents !== undefined) userCustomValues.framingCostCents = privateState.framingCostCents;
    if (privateState.orderRef !== undefined) userCustomValues.orderRef = privateState.orderRef;
    if (Array.isArray(privateState.scroogeTxIds)) userCustomValues.scroogeTxIds = privateState.scroogeTxIds;
  } else if (item.kind === "game") {
    if (item.consumption_state === "consumed" || item.consumption_state === "in_progress" || item.consumption_state === "queued") {
      userCustomValues.playStatus = item.consumption_state;
    }
    if (privateState.ownedPlatform !== undefined) userCustomValues.ownedPlatform = privateState.ownedPlatform;
    if (privateState.hoursPlayed !== undefined) userCustomValues.hoursPlayed = privateState.hoursPlayed;
    if (privateState.completionPct !== undefined) userCustomValues.completionPct = privateState.completionPct;
  } else if (item.kind === "software") {
    if (privateState.renewalDate !== undefined) userCustomValues.renewalDate = privateState.renewalDate;
    if (privateState.seatCount !== undefined) userCustomValues.seatCount = privateState.seatCount;
    if (privateState.licenseRef !== undefined) userCustomValues.licenseRef = privateState.licenseRef;
  } else if (item.kind === "note") {
    if (typeof facets.quoteText === "string") {
      coreStructuredData.quoteText = facets.quoteText;
      userCustomValues.text = facets.quoteText;
    }
    const speaker =
      typeof facets.speaker === "string" && facets.speaker.trim()
        ? facets.speaker.trim()
        : item.brand_or_creator || undefined;
    if (speaker) {
      coreStructuredData.speaker = speaker;
      userCustomValues.author = speaker;
    }
    if (typeof facets.spokenAt === "string" && facets.spokenAt) {
      coreStructuredData.spokenAt = facets.spokenAt;
      userCustomValues.date = facets.spokenAt;
    }
    const loc =
      typeof facets.locationLabel === "string" && facets.locationLabel.trim()
        ? facets.locationLabel.trim()
        : item.location_label || undefined;
    if (loc) {
      coreStructuredData.locationLabel = loc;
      userCustomValues.location = loc;
    }
    if (typeof facets.city === "string" && facets.city) {
      coreStructuredData.city = facets.city;
    }
    const ctxNote =
      typeof facets.context === "string" && facets.context.trim()
        ? facets.context.trim()
        : item.personal_notes || undefined;
    if (ctxNote) {
      coreStructuredData.context = ctxNote;
      userCustomValues.context = ctxNote;
    }
    if (typeof facets.ageLabel === "string" && facets.ageLabel) {
      coreStructuredData.ageLabel = facets.ageLabel;
      userCustomValues.ageLabel = facets.ageLabel;
    }
    if (typeof facets.ageMonths === "number") {
      coreStructuredData.ageMonths = facets.ageMonths;
    }
    if (typeof facets.audioUrl === "string" && facets.audioUrl) {
      coreStructuredData.audioUrl = facets.audioUrl;
      userCustomValues.audioUrl = facets.audioUrl;
    }
    if (typeof facets.audioDurationSec === "number") {
      coreStructuredData.audioDurationSec = facets.audioDurationSec;
      userCustomValues.audioDurationSec = facets.audioDurationSec;
    }
    if (typeof facets.capturedBy === "string" && facets.capturedBy) {
      coreStructuredData.capturedBy = facets.capturedBy;
      userCustomValues.capturedBy = facets.capturedBy;
    }
    if (typeof facets.captureChannel === "string" && facets.captureChannel) {
      coreStructuredData.captureChannel = facets.captureChannel;
      userCustomValues.captureChannel = facets.captureChannel;
    }
    if (typeof facets.language === "string" && facets.language) {
      coreStructuredData.language = facets.language;
    }
    if (typeof facets.sourceWork === "string" && facets.sourceWork) {
      coreStructuredData.sourceWork = facets.sourceWork;
      userCustomValues.work = facets.sourceWork;
    }
  }

  const preferredOffer = details.offers.find((o) => o.is_preferred === 1) ?? details.offers[0] ?? null;
  const igObs = details.observations.find((o) => o.source_system === "instagram");
  const igState = igObs ? safeParseJson<Record<string, unknown>>(igObs.source_state_json, {}) : null;
  const hasIgState = Boolean(igState && Object.keys(igState).length > 0);

  return {
    save: {
      id: item.id,
      isPrivateMemo: item.is_encrypted === 1 || (item.kind === "note" && item.subtype === "memo"),
      privateTitle: null,
      wishlist: item.stance === "wishlist" || item.consumption_state === "idea",
      personalNotes: item.personal_notes,
      userCustomValues,
      candidateFallbacks: [],
      typePath,
      autoTags: details.tags.map((t) => t.tag),
      enrichmentStatus: "ENRICHED",
      createdAt: item.created_at,
    },
    entity: {
      id: item.id,
      title: item.title,
      summary: item.summary,
      heroImageUrl: normalizeItemHeroImageUrl(item.kind, item.hero_image_url),
      coreType,
      typePath,
      brandOrCreator: item.brand_or_creator,
      canonicalUrl: item.canonical_url ?? "",
      priceCents: item.price_paid_cents ?? preferredOffer?.price_cents ?? null,
      currency: item.price_paid_currency ?? preferredOffer?.currency ?? "EUR",
      ucpSkuId: null,
      coreStructuredData,
      extendedAttributes: {
        primaryDomain: item.primary_domain,
        stance: item.stance,
        ownerScope: item.owner_scope,
        v2Kind: item.kind,
        v2Subtype: item.subtype,
        v2Silhouette: item.silhouette,
        ...(hasIgState ? { instagram: igState } : {}),
        observations: details.observations.map((o) => ({
          sourceSystem: o.source_system,
          sourceRole: o.source_role,
          externalId: o.external_id,
          sourceUrl: o.source_url,
        })),
      },
    },
    primarySource: preferredOffer
      ? {
          id: preferredOffer.id,
          sellerName: preferredOffer.merchant_name,
          sourceUrl: preferredOffer.offer_url,
          priceCents: preferredOffer.price_cents,
          currency: preferredOffer.currency,
          inStock: preferredOffer.in_stock === 1,
        }
      : null,
    connections: details.edges.map(mapV2EdgeToLegacyConnectedItem),
    creatorAffiliateTags: details.owner?.affiliateTags ?? null,
    v2: {
      kind: item.kind,
      subtype: item.subtype,
      silhouette: item.silhouette,
    },
  };
}

export function toLegacyCardProjectionFromPublic(
  publicItem: PublicItemProjection,
  opts?: {
    edges?: V2EdgeItem[];
    creatorAffiliateTags?: Record<string, string> | null;
    createdAt?: string;
  }
): CardData {
  const { coreType, typePath } = mapV2KindToLegacy(publicItem.kind, publicItem.subtype);
  const coreStructuredData: Record<string, unknown> = {
    title: publicItem.title,
    ...publicItem.facets,
  };
  if (publicItem.brandOrCreator) {
    coreStructuredData.brand = publicItem.brandOrCreator;
    if (publicItem.kind === "book") coreStructuredData.author = publicItem.brandOrCreator;
    else if (publicItem.kind === "film") coreStructuredData.director = publicItem.brandOrCreator;
    else if (publicItem.kind === "music" || publicItem.kind === "artwork") {
      coreStructuredData.artist = publicItem.brandOrCreator;
    }
  }
  if (publicItem.kind === "wine") {
    const winery =
      (typeof publicItem.facets.winery === "string" && publicItem.facets.winery) ||
      publicItem.brandOrCreator ||
      undefined;
    if (winery) {
      coreStructuredData.winery = winery;
      coreStructuredData.producer = winery;
    }
    if (publicItem.year) coreStructuredData.vintage = publicItem.year;
    if (Array.isArray(publicItem.facets.varietals) && publicItem.facets.varietals.length > 0) {
      coreStructuredData.varietal = publicItem.facets.varietals.join(", ");
    }
    if (typeof publicItem.facets.servingTempLabel === "string" && publicItem.facets.servingTempLabel) {
      coreStructuredData.servingTemp = publicItem.facets.servingTempLabel;
    } else if (typeof publicItem.facets.servingTempC === "number") {
      coreStructuredData.servingTemp = `${publicItem.facets.servingTempC}°C`;
    }
    if (publicItem.facets.drinkingWindowFrom || publicItem.facets.drinkingWindowTo) {
      coreStructuredData.drinkingWindow = [
        publicItem.facets.drinkingWindowFrom,
        publicItem.facets.drinkingWindowTo,
      ]
        .filter(Boolean)
        .join(" – ");
    } else if (typeof publicItem.facets.peakWindow === "string" && publicItem.facets.peakWindow) {
      coreStructuredData.drinkingWindow = publicItem.facets.peakWindow;
    }
    if (publicItem.heroImageUrl && /\/media\/wines\//i.test(publicItem.heroImageUrl)) {
      coreStructuredData.hasCutout = true;
      coreStructuredData.cutoutUrl = publicItem.heroImageUrl;
    }
  }
  if (publicItem.year) coreStructuredData.releaseYear = publicItem.year;
  if (publicItem.model) coreStructuredData.modelNumber = publicItem.model;

  const userCustomValues: Record<string, unknown> = {};
  if (publicItem.rating !== null) {
    userCustomValues.rating =
      publicItem.kind === "book" || publicItem.kind === "film"
        ? publicItem.rating / 2
        : publicItem.rating;
  }

  const preferredOffer =
    publicItem.offers.find((o) => o.isPreferred) ?? publicItem.offers[0] ?? null;

  return {
    save: {
      id: publicItem.id,
      isPrivateMemo: false,
      privateTitle: null,
      wishlist: false,
      personalNotes: null,
      userCustomValues,
      candidateFallbacks: [],
      typePath,
      autoTags: [],
      enrichmentStatus: "ENRICHED",
      createdAt: opts?.createdAt ?? new Date(0).toISOString(),
    },
    entity: {
      id: publicItem.id,
      title: publicItem.title,
      summary: publicItem.summary,
      heroImageUrl: normalizeItemHeroImageUrl(publicItem.kind, publicItem.heroImageUrl),
      coreType,
      typePath,
      brandOrCreator: publicItem.brandOrCreator,
      canonicalUrl: publicItem.canonicalUrl ?? "",
      priceCents: preferredOffer?.priceCents ?? null,
      currency: preferredOffer?.currency ?? "EUR",
      ucpSkuId: null,
      coreStructuredData,
      extendedAttributes: {
        primaryDomain: publicItem.primaryDomain,
        v2Kind: publicItem.kind,
        v2Subtype: publicItem.subtype,
        v2Silhouette: publicItem.silhouette,
      },
    },
    primarySource: preferredOffer
      ? {
          id: preferredOffer.id,
          sellerName: preferredOffer.merchantName,
          sourceUrl: preferredOffer.offerUrl,
          priceCents: preferredOffer.priceCents,
          currency: preferredOffer.currency,
          inStock: preferredOffer.inStock,
        }
      : null,
    connections: (opts?.edges ?? []).map(mapV2EdgeToLegacyConnectedItem),
    creatorAffiliateTags: opts?.creatorAffiliateTags ?? null,
    v2: {
      kind: publicItem.kind,
      subtype: publicItem.subtype,
      silhouette: publicItem.silhouette,
    },
  };
}
