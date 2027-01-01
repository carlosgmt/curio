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
import { extractWineFromClip, isWineHost } from "@/lib/enrichment/providers/wines";
import { extractDesignFromClip, isDesignHost } from "@/lib/enrichment/providers/design";
import { extractGameFromClip, isGameHost } from "@/lib/enrichment/providers/games";
import { extractSoftwareFromClip, isSoftwareHost } from "@/lib/enrichment/providers/software";
import { enrichCaptureInput, type EnrichmentPayload } from "@/lib/enrichment/dispatcher";
import { extractOpenGraphHead } from "@/lib/enrichment/opengraph";
import { classifyWithHeuristics } from "@/lib/router/privacy";
import { parseQuoteInput } from "@/lib/types/catalog";
import type { HandlerResponse } from "@/lib/v2/api/items";
import { handleLegacyPatchV2Save } from "@/lib/v2/api/saves";
import { addItemToCollection, createCollection } from "@/lib/v2/collections/service";
import { captureV2Item } from "@/lib/v2/ingest/capture";
import { normalizePublicUrl } from "@/lib/v2/ingest/resolver";
import { enrichImportedPlaces } from "@/lib/v2/ingest/placeEnrich";
import { createItem, getItemDetailsForViewer, updateItem } from "@/lib/v2/items/service";
import { scheduleDebouncedV2Drain } from "@/lib/v2/jobs/drainer";
import { mapLegacyTypePathToV2Kind, mapV2KindToLegacy } from "@/lib/v2/projection/archetypeMap";
import { toLegacySaveDetailsFromViewer } from "@/lib/v2/projection/legacyViews";

export interface V2OmniboxCapturePayload {
  input: string;
  title?: string;
  notes?: string;
  heroImageUrl?: string | null;
  wishlist?: boolean;
  stance?: ItemStance;
  channel?: "omnibox" | "chrome_extension";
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

const VALID_CREATOR_ROLES = new Set([
  "AUTHOR",
  "DIRECTOR",
  "MUSICIAN",
  "ARTIST",
  "DESIGNER",
  "ARCHITECT",
  "WINERY",
  "STUDIO",
  "CREATOR",
]);

function mapEnrichmentToV2Fields(
  enrichment: EnrichmentPayload,
  kind: ItemKind
): {
  facets: Record<string, unknown>;
  identifiers: Array<{ namespace: string; value: string; confidence?: number }>;
  subtypeOverride?: string | null;
  yearOverride?: number | null;
} {
  const csd = (enrichment.coreStructuredData ?? {}) as Record<string, unknown>;
  const facets: Record<string, unknown> = {};
  const identifiers: Array<{ namespace: string; value: string; confidence?: number }> = [];
  let subtypeOverride: string | null | undefined;
  let yearOverride: number | null | undefined;

  const wikidataUri =
    (typeof csd.wikidataUri === "string" && csd.wikidataUri) ||
    (typeof enrichment.canonicalExternalId === "string" &&
    enrichment.canonicalExternalId.includes("wikidata.org/entity/")
      ? enrichment.canonicalExternalId
      : null);
  if (wikidataUri?.includes("wikidata.org/")) {
    const qid = wikidataUri.split("/").pop()?.trim();
    if (qid && /^Q\d+$/i.test(qid)) {
      identifiers.push({ namespace: "wikidata_qid", value: qid.toUpperCase(), confidence: 0.9 });
    }
  }

  if (kind === "artwork") {
    if (typeof csd.yearCreated === "string" && csd.yearCreated.trim()) {
      facets.yearCreated = csd.yearCreated.trim();
      const yMatch = csd.yearCreated.match(/\b(1\d{3}|20\d{2})\b/);
      if (yMatch) yearOverride = Number(yMatch[1]);
    } else if (typeof csd.yearCreated === "number") {
      facets.yearCreated = String(csd.yearCreated);
      yearOverride = csd.yearCreated;
    }
    if (typeof csd.medium === "string" && csd.medium.trim()) facets.medium = csd.medium.trim();
    if (typeof csd.dimensionsCm === "string" && csd.dimensionsCm.trim()) {
      facets.dimensionsCm = csd.dimensionsCm.trim();
    }
    if (typeof csd.movement === "string" && csd.movement.trim()) facets.movement = csd.movement.trim();
    if (typeof csd.collectionOrMuseum === "string" && csd.collectionOrMuseum.trim()) {
      facets.collectionOrMuseum = csd.collectionOrMuseum.trim();
    }
    if (typeof csd.accessionNumber === "string" && csd.accessionNumber.trim()) {
      facets.accessionNumber = csd.accessionNumber.trim();
    }
    if (typeof csd.iiifImageUrl === "string" && csd.iiifImageUrl.trim()) {
      facets.iiifImageUrl = csd.iiifImageUrl.trim();
    }
    if (csd.metObjectId !== undefined && csd.metObjectId !== null) {
      identifiers.push({ namespace: "met_object_id", value: String(csd.metObjectId), confidence: 0.95 });
    }
    if (csd.aicId !== undefined && csd.aicId !== null) {
      identifiers.push({ namespace: "aic_id", value: String(csd.aicId), confidence: 0.95 });
    }
  } else if (kind === "creator") {
    if (typeof csd.role === "string" && VALID_CREATOR_ROLES.has(csd.role.toUpperCase())) {
      facets.role = csd.role.toUpperCase();
    }
    if (typeof csd.birthYear === "number") facets.birthYear = csd.birthYear;
    if (typeof csd.deathYear === "number") facets.deathYear = csd.deathYear;
    if (typeof csd.nationality === "string" && csd.nationality.trim()) {
      facets.nationality = csd.nationality.trim();
    }
    if (Array.isArray(csd.movements) && csd.movements.length > 0) {
      facets.movements = csd.movements.map(String).filter(Boolean);
    }
    if (Array.isArray(csd.disciplines) && csd.disciplines.length > 0) {
      facets.disciplines = csd.disciplines.map(String).filter(Boolean);
    }
    if (typeof csd.websiteUrl === "string" && csd.websiteUrl.trim()) {
      facets.websiteUrl = csd.websiteUrl.trim();
    }
    if (Array.isArray(csd.notableWorks) && csd.notableWorks.length > 0) {
      facets.notableWorks = csd.notableWorks.map(String).filter(Boolean);
    }
  } else if (kind === "product" && csd.design && typeof csd.design === "object") {
    facets.design = csd.design;
    if (typeof csd.subtype === "string" && csd.subtype.trim()) {
      subtypeOverride = csd.subtype.trim();
    }
    const designYear = (csd.design as Record<string, unknown>).designYear;
    if (typeof designYear === "number") yearOverride = designYear;
  } else if (kind === "wine") {
    if (typeof csd.winery === "string" && csd.winery.trim()) facets.winery = csd.winery.trim();
    if (typeof csd.country === "string" && csd.country.trim()) facets.country = csd.country.trim();
    if (typeof csd.region === "string" && csd.region.trim()) facets.region = csd.region.trim();
    if (typeof csd.appellation === "string" && csd.appellation.trim()) facets.appellation = csd.appellation.trim();
    if (Array.isArray(csd.varietals) && csd.varietals.length > 0) {
      facets.varietals = csd.varietals.map(String).filter(Boolean);
    } else if (typeof csd.varietal === "string" && csd.varietal.trim()) {
      facets.varietals = [csd.varietal.trim()];
    }
    if (typeof csd.colorStyle === "string") facets.colorStyle = csd.colorStyle;
  } else if (kind === "game") {
    if (Array.isArray(csd.platforms) && csd.platforms.length > 0) {
      facets.platforms = csd.platforms.map(String).filter(Boolean);
    }
    if (Array.isArray(csd.genres) && csd.genres.length > 0) {
      facets.genres = csd.genres.map(String).filter(Boolean);
    }
    if (typeof csd.developer === "string" && csd.developer.trim()) {
      facets.developer = csd.developer.trim();
    }
    if (typeof csd.publisher === "string" && csd.publisher.trim()) {
      facets.publisher = csd.publisher.trim();
    }
    if (typeof csd.multiplayer === "boolean") facets.multiplayer = csd.multiplayer;
    if (typeof csd.estimatedHoursMain === "number") {
      facets.estimatedHoursMain = csd.estimatedHoursMain;
    }
    if (typeof csd.metacriticScore === "number") facets.metacriticScore = csd.metacriticScore;
    if (typeof csd.releaseYear === "number") yearOverride = csd.releaseYear;
    if (csd.steamAppId !== undefined && csd.steamAppId !== null) {
      identifiers.push({ namespace: "steam_appid", value: String(csd.steamAppId), confidence: 0.95 });
    }
    if (csd.rawgId !== undefined && csd.rawgId !== null) {
      identifiers.push({ namespace: "rawg_id", value: String(csd.rawgId), confidence: 0.9 });
    }
  } else if (kind === "software") {
    if (typeof csd.platform === "string" && csd.platform.trim()) facets.platform = csd.platform.trim();
    if (Array.isArray(csd.platforms) && csd.platforms.length > 0) {
      facets.platforms = csd.platforms.map(String).filter(Boolean);
    }
    if (typeof csd.licenseType === "string" && csd.licenseType.trim()) {
      facets.licenseType = csd.licenseType.trim();
    }
    if (typeof csd.billingCycle === "string") facets.billingCycle = csd.billingCycle;
    if (typeof csd.category === "string" && csd.category.trim()) facets.category = csd.category.trim();
    if (typeof csd.openSourceRepoUrl === "string" && csd.openSourceRepoUrl.trim()) {
      facets.openSourceRepoUrl = csd.openSourceRepoUrl.trim();
    }
    if (typeof csd.pricingModel === "string") facets.pricingModel = csd.pricingModel;
    if (typeof csd.githubRepo === "string" && csd.githubRepo.trim()) {
      identifiers.push({ namespace: "github_repo", value: csd.githubRepo.trim(), confidence: 0.99 });
    }
    if (typeof csd.appstoreId === "string" && csd.appstoreId.trim()) {
      identifiers.push({ namespace: "appstore_id", value: csd.appstoreId.trim(), confidence: 0.98 });
    }
    if (typeof csd.bundleId === "string" && csd.bundleId.trim()) {
      identifiers.push({ namespace: "bundle_id", value: csd.bundleId.trim(), confidence: 0.98 });
    }
    if (typeof csd.homebrewCask === "string" && csd.homebrewCask.trim()) {
      identifiers.push({ namespace: "homebrew_cask", value: csd.homebrewCask.trim(), confidence: 0.95 });
    }
  } else if (kind === "music") {
    if (csd.musicType === "album" || csd.musicType === "track" || csd.musicType === "playlist") {
      facets.musicType = csd.musicType;
      subtypeOverride = csd.musicType;
    }
    if (Array.isArray(csd.genres) && csd.genres.length > 0) {
      facets.genres = csd.genres.map(String).filter(Boolean);
    }
    if (typeof csd.recordLabel === "string" && csd.recordLabel.trim()) {
      facets.label = csd.recordLabel.trim();
    }
    if (typeof csd.format === "string" && csd.format.trim()) facets.format = csd.format.trim();
    if (typeof csd.trackCount === "number") facets.trackCount = csd.trackCount;
    if (typeof csd.durationSec === "number") facets.durationSec = csd.durationSec;
    if (typeof csd.isrc === "string" && csd.isrc.trim()) {
      facets.isrc = csd.isrc.trim();
      identifiers.push({ namespace: "isrc", value: csd.isrc.trim(), confidence: 0.95 });
    }
    if (typeof csd.releaseYear === "number") yearOverride = csd.releaseYear;
    if (typeof enrichment.canonicalExternalId === "string" && enrichment.canonicalExternalId.startsWith("musicbrainz:")) {
      identifiers.push({
        namespace: "musicbrainz_id",
        value: enrichment.canonicalExternalId.replace("musicbrainz:", ""),
        confidence: 0.95,
      });
    }
  }

  return { facets, identifiers, subtypeOverride, yearOverride };
}

export async function handleV2OmniboxCapture(
  db: Database.Database,
  userId: string,
  payload: V2OmniboxCapturePayload,
  opts?: { skipNetwork?: boolean; fetchFn?: typeof fetch }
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
  const hasExplicitHero = Boolean(payload.heroImageUrl && payload.heroImageUrl.trim());
  const isPrivateMemo =
    Boolean(payload.isPrivateMemo) ||
    (!payload.targetCandidate && !extractedUrl && !hasExplicitHero && privacy.intent === "PRIVATE_MEMO");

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

  let title = payload.targetCandidate?.title?.trim() || payload.title?.trim() || "";
  let brandOrCreator = payload.targetCandidate?.creator?.trim() || null;
  let summary = payload.targetCandidate?.subtitle?.trim() || null;
  let heroImageUrl = payload.targetCandidate?.heroImageUrl || payload.heroImageUrl?.trim() || null;
  let canonicalUrl =
    normalizePublicUrl(payload.targetCandidate?.canonicalUrl) ||
    normalizePublicUrl(extractedUrl);
  let year = payload.targetCandidate?.year ?? null;

  const hintedTypePath =
    payload.targetCandidate?.typePath ||
    payload.forcedTypePath ||
    payload.boardContext?.typePathPrefix ||
    null;

  let { kind, subtype } = mapLegacyTypePathToV2Kind(hintedTypePath, trimmed, false);
  let enrichedFacets: Record<string, unknown> = {};
  const identifiers: Array<{ namespace: string; value: string; confidence?: number }> = [];
  if (payload.targetCandidate?.conceptUri?.includes("wikidata.org/entity/")) {
    const qid = payload.targetCandidate.conceptUri.split("/").pop()?.trim();
    if (qid) identifiers.push({ namespace: "wikidata_qid", value: qid, confidence: 0.9 });
  }

  const parsedQuote = !payload.targetCandidate && !extractedUrl ? parseQuoteInput(trimmed) : null;
  if (parsedQuote) {
    kind = "note";
    subtype = "quote";
    title = parsedQuote.text;
    brandOrCreator = parsedQuote.author || null;
  } else {
    if ((!opts?.skipNetwork || Boolean(opts?.fetchFn)) && (!extractedUrl || Boolean(hintedTypePath))) {
      try {
        const enrichment = await enrichCaptureInput(trimmed, {
          forcedTypePath: payload.forcedTypePath || payload.boardContext?.typePathPrefix,
          queryContext: payload.queryContext,
          targetCandidate: payload.targetCandidate,
          fetchFn: opts?.fetchFn,
        });
        if (enrichment) {
          const mappedKind = mapLegacyTypePathToV2Kind(enrichment.typePath, enrichment.title, false);
          if (!hintedTypePath || enrichment.typePath !== "/product/generic") {
            kind = mappedKind.kind;
            subtype = mappedKind.subtype;
          }
          if (!title && enrichment.title) title = enrichment.title;
          if (!brandOrCreator && enrichment.brandOrCreator) brandOrCreator = enrichment.brandOrCreator;
          if (!summary && enrichment.summary) summary = enrichment.summary;
          if (!heroImageUrl && enrichment.heroImageUrl) heroImageUrl = enrichment.heroImageUrl;
          if (!canonicalUrl && enrichment.canonicalUrl) {
            canonicalUrl = normalizePublicUrl(enrichment.canonicalUrl);
          }
          const mappedFields = mapEnrichmentToV2Fields(enrichment, kind);
          enrichedFacets = mappedFields.facets;
          if (mappedFields.subtypeOverride) subtype = mappedFields.subtypeOverride;
          if (!year && mappedFields.yearOverride) year = mappedFields.yearOverride;
          for (const ident of mappedFields.identifiers) {
            if (!identifiers.some((x) => x.namespace === ident.namespace && x.value === ident.value)) {
              identifiers.push(ident);
            }
          }
        }
      } catch {
        // Non-fatal fallback
      }
    }

    if (!title) {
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
        if (!hintedTypePath && kind === "product") {
          kind = "media_clip";
          subtype = "link";
        }
      } else {
        title = trimmed.slice(0, 120);
      }
    }
  }

  const resolvedChannel =
    payload.channel === "chrome_extension" ? "chrome_extension" : "omnibox";
  const resolvedStance: ItemStance =
    payload.stance && payload.stance !== "none"
      ? payload.stance
      : payload.wishlist
      ? "wishlist"
      : "saved_ref";

  const res = await captureV2Item(db, {
    ownerId: userId,
    channel: resolvedChannel,
    sourceSystem: resolvedChannel,
    kind,
    subtype,
    title,
    summary,
    brandOrCreator,
    year,
    heroImageUrl,
    sourceUrl: extractedUrl ?? canonicalUrl,
    canonicalUrl,
    stance: resolvedStance,
    personalNotes: payload.notes?.trim() || null,
    facets:
      kind === "note" && subtype === "quote"
        ? { quoteText: title, ...(brandOrCreator ? { sourceWork: brandOrCreator } : {}) }
        : enrichedFacets,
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
  const mapped = mapLegacyTypePathToV2Kind(classification.typePath, clip.url, false);
  let kind: ItemKind = mapped.kind;
  let subtype: string | null = mapped.subtype;
  let silhouette: string | undefined;
  let year: number | null = null;
  let primaryDomain: string | null = null;
  let resolvedBrand = brandOrCreator;
  let facets: Record<string, unknown> = {};
  let privateState: Record<string, unknown> | undefined;
  const identifiers: Array<{ namespace: string; value: string; confidence?: number }> = [];

  if (kind === "wine" || isWineHost(clip.url)) {
    const wineMeta = extractWineFromClip(clip);
    kind = "wine";
    subtype = "wine";
    silhouette = "tall_portrait";
    primaryDomain = "cooking";
    if (wineMeta.vintage) year = wineMeta.vintage;
    if (wineMeta.winery) resolvedBrand = wineMeta.winery;
    facets = {
      ...(wineMeta.winery ? { winery: wineMeta.winery } : {}),
      ...(wineMeta.country ? { country: wineMeta.country } : {}),
      ...(wineMeta.region ? { region: wineMeta.region } : {}),
      ...(wineMeta.appellation ? { appellation: wineMeta.appellation } : {}),
      ...(wineMeta.varietals?.length ? { varietals: wineMeta.varietals } : {}),
      ...(wineMeta.colorStyle ? { colorStyle: wineMeta.colorStyle } : {}),
      ...(wineMeta.abv !== undefined ? { abv: wineMeta.abv } : {}),
      ...(wineMeta.tastingNotes?.length ? { tastingNotes: wineMeta.tastingNotes } : {}),
    };
    if (wineMeta.bottleFormatMl) {
      privateState = { bottleFormatMl: wineMeta.bottleFormatMl };
    }
    if (wineMeta.vivinoVintageKey) {
      identifiers.push({ namespace: "vivino_vintage", value: wineMeta.vivinoVintageKey, confidence: 1.0 });
    }
    if (wineMeta.vivinoWineId) {
      identifiers.push({ namespace: "vivino_wine", value: wineMeta.vivinoWineId, confidence: 1.0 });
    }
  } else if (classification.typePath === "/product/furniture" || isDesignHost(clip.url)) {
    const designMeta = extractDesignFromClip(clip);
    kind = "product";
    subtype = designMeta.subtype;
    silhouette = "product_card";
    primaryDomain = "home";
    if (designMeta.design.manufacturer && !resolvedBrand) {
      resolvedBrand = designMeta.design.manufacturer;
    }
    if (Object.keys(designMeta.design).length > 0) {
      facets = { design: designMeta.design };
    }
  } else if (kind === "game" || isGameHost(clip.url)) {
    const gameMeta = extractGameFromClip(clip);
    kind = "game";
    subtype = "videogame";
    silhouette = "videogame";
    primaryDomain = "gaming";
    if (gameMeta.developer && !resolvedBrand) resolvedBrand = gameMeta.developer;
    if (gameMeta.releaseYear) year = gameMeta.releaseYear;
    facets = {
      ...(gameMeta.platforms ? { platforms: gameMeta.platforms } : {}),
      ...(gameMeta.developer ? { developer: gameMeta.developer } : {}),
    };
    if (gameMeta.steamAppId) {
      identifiers.push({ namespace: "steam_appid", value: gameMeta.steamAppId, confidence: 0.98 });
    }
  } else if (kind === "software" || isSoftwareHost(clip.url)) {
    const swMeta = extractSoftwareFromClip(clip);
    kind = "software";
    subtype = "app";
    silhouette = "software_app";
    primaryDomain = "home_office";
    facets = {
      ...(swMeta.platforms ? { platforms: swMeta.platforms } : {}),
      ...(swMeta.openSourceRepoUrl ? { openSourceRepoUrl: swMeta.openSourceRepoUrl } : {}),
      ...(swMeta.pricingModel ? { pricingModel: swMeta.pricingModel } : {}),
    };
    if (swMeta.githubRepo) {
      identifiers.push({ namespace: "github_repo", value: swMeta.githubRepo, confidence: 0.99 });
    }
    if (swMeta.appstoreId) {
      identifiers.push({ namespace: "appstore_id", value: swMeta.appstoreId, confidence: 0.98 });
    }
    if (swMeta.homebrewCask) {
      identifiers.push({ namespace: "homebrew_cask", value: swMeta.homebrewCask, confidence: 0.95 });
    }
  }

  const isShoppingWishlist =
    classification.destination === "closet" ||
    classification.destination === "my-stuff" ||
    priceCents !== null;

  const isSocialUrl = /instagram\.com|letterboxd\.com|goodreads\.com/i.test(clip.url);

  const res = await captureV2Item(db, {
    ownerId: userId,
    channel: "bookmarklet",
    sourceSystem: "web_clip",
    kind,
    subtype,
    ...(silhouette ? { silhouette } : {}),
    title: displayTitle,
    summary,
    brandOrCreator: resolvedBrand,
    ...(year !== null ? { year } : {}),
    ...(primaryDomain ? { primaryDomain } : {}),
    heroImageUrl,
    sourceUrl: clip.url,
    canonicalUrl: clip.url,
    stance: isShoppingWishlist ? "wishlist" : "saved_ref",
    personalNotes: clip.selection || null,
    facets,
    ...(privateState ? { privateState } : {}),
    identifiers,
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
  items: AnyImportedItem[],
  opts?: { geoEnrich?: boolean; fetchFn?: typeof fetch }
): Promise<{ insertedCount: number; cacheHitCount: number; errors: string[] }> {
  let insertedCount = 0;
  let cacheHitCount = 0;
  const errors: string[] = [];
  const importedPlaceIds: string[] = [];

  for (const item of items) {
    try {
      if ("source" in item && (item.source === "vivino" || item.source === "cellartracker")) {
        const wine = item as Extract<AnyImportedItem, { source: "vivino" | "cellartracker" }>;
        const identifiers: Array<{ namespace: string; value: string }> = [];
        if (wine.vivinoVintageKey) {
          identifiers.push({ namespace: "vivino_vintage", value: wine.vivinoVintageKey });
        }
        if (wine.vivinoWineId) {
          identifiers.push({ namespace: "vivino_wine", value: wine.vivinoWineId });
        }
        const privateState = {
          ...(wine.bottleQty ? { bottleQty: wine.bottleQty } : {}),
          ...(wine.cellarLocation ? { cellarLocation: wine.cellarLocation } : {}),
          ...(wine.review
            ? {
                tastingLogs: [
                  {
                    date: wine.dateTasted || new Date().toISOString().slice(0, 10),
                    note: wine.review,
                    ...(typeof wine.rating10 === "number" ? { score: wine.rating10 } : {}),
                  },
                ],
              }
            : {}),
        };
        const res = await captureV2Item(db, {
          ownerId: userId,
          channel: "import",
          sourceSystem: wine.source,
          externalId: wine.canonicalExternalId,
          kind: "wine",
          subtype: "wine",
          silhouette: "tall_portrait",
          title: wine.title,
          brandOrCreator: wine.winery ?? null,
          year: wine.vintage ?? null,
          primaryDomain: "cooking",
          canonicalUrl: wine.canonicalUrl ?? null,
          stance: wine.bottleQty && wine.bottleQty > 0 ? "owned" : "saved_ref",
          consumptionState: wine.review ? "consumed" : wine.bottleQty ? "queued" : null,
          personalNotes: wine.review ?? null,
          facets: {
            ...(wine.winery ? { winery: wine.winery } : {}),
            ...(wine.country ? { country: wine.country } : {}),
            ...(wine.region ? { region: wine.region } : {}),
            ...(wine.appellation ? { appellation: wine.appellation } : {}),
            ...(wine.varietals?.length ? { varietals: wine.varietals } : {}),
            ...(wine.colorStyle ? { colorStyle: wine.colorStyle } : {}),
            ...(typeof wine.abv === "number" ? { abv: wine.abv } : {}),
            ...(wine.drinkingWindowFrom ? { drinkingWindowFrom: wine.drinkingWindowFrom } : {}),
            ...(wine.drinkingWindowTo ? { drinkingWindowTo: wine.drinkingWindowTo } : {}),
          },
          ...(Object.keys(privateState).length > 0 ? { privateState } : {}),
          tags: wine.tags,
          identifiers,
        });
        if (typeof wine.rating10 === "number") {
          updateItem(
            db,
            res.details.item.id,
            userId,
            { rating: wine.rating10, ...(wine.dateTasted ? { consumedAt: wine.dateTasted } : {}) },
            { source: "sync", sourceSystem: wine.source }
          );
        }
        if (res.action === "created") insertedCount++;
        else cacheHitCount++;
        continue;
      }

      if (
        "source" in item &&
        (item.source === "exportify" || item.source === "spotify" || item.source === "youtube_music")
      ) {
        const track = item as Extract<
          AnyImportedItem,
          { source: "exportify" | "spotify" | "youtube_music" }
        >;
        const identifiers: Array<{ namespace: string; value: string }> = [];
        if (track.spotifyId) identifiers.push({ namespace: "spotify_id", value: track.spotifyId });
        if (track.isrc) identifiers.push({ namespace: "isrc", value: track.isrc });

        const res = await captureV2Item(db, {
          ownerId: userId,
          channel: "import",
          sourceSystem: track.source,
          externalId: track.canonicalExternalId,
          kind: "music",
          subtype: track.subtype,
          silhouette: "vinyl",
          title: track.title,
          brandOrCreator: track.artist ?? null,
          year: track.releaseYear ?? null,
          primaryDomain: "music",
          canonicalUrl: track.canonicalUrl ?? null,
          stance: "saved_ref",
          facets: {
            musicType: track.subtype,
            ...(track.genres && track.genres.length > 0 ? { genres: track.genres } : {}),
            ...(track.durationSec ? { durationSec: track.durationSec } : {}),
            ...(track.trackCount ? { trackCount: track.trackCount } : {}),
            ...(track.platform ? { platform: track.platform } : {}),
            ...(track.externalPlaylistUrl ? { externalPlaylistUrl: track.externalPlaylistUrl } : {}),
            ...(track.tracks && track.tracks.length > 0
              ? {
                  tracklist: track.tracks.map((t, idx) => ({
                    position: idx + 1,
                    title: t.artist ? `${t.artist} — ${t.title}` : t.title,
                  })),
                }
              : {}),
          },
          tags: track.tags ?? ["music"],
          identifiers,
        });
        if (res.action === "created") insertedCount++;
        else cacheHitCount++;
        continue;
      }

      if ("source" in item && (item.source === "backloggd" || item.source === "hltb")) {
        const game = item as Extract<AnyImportedItem, { source: "backloggd" | "hltb" }>;
        const res = await captureV2Item(db, {
          ownerId: userId,
          channel: "import",
          sourceSystem: game.source,
          externalId: game.canonicalExternalId,
          kind: "game",
          subtype: "videogame",
          silhouette: "videogame",
          title: game.title,
          year: game.releaseYear ?? null,
          primaryDomain: "gaming",
          canonicalUrl: game.canonicalUrl ?? null,
          stance: game.consumptionState === "consumed" || game.hoursPlayed ? "owned" : "wishlist",
          consumptionState: game.consumptionState ?? null,
          personalNotes: game.review ?? null,
          facets: {
            ...(game.platforms ? { platforms: game.platforms } : {}),
            ...(game.genres ? { genres: game.genres } : {}),
            ...(game.estimatedHoursMain ? { estimatedHoursMain: game.estimatedHoursMain } : {}),
          },
          ...(game.hoursPlayed !== undefined || game.ownedPlatform
            ? {
                privateState: {
                  ...(game.hoursPlayed !== undefined ? { hoursPlayed: game.hoursPlayed } : {}),
                  ...(game.ownedPlatform ? { ownedPlatform: game.ownedPlatform } : {}),
                },
              }
            : {}),
          tags: game.tags ?? ["game"],
        });
        if (typeof game.rating10 === "number") {
          updateItem(
            db,
            res.details.item.id,
            userId,
            { rating: game.rating10 },
            { source: "sync", sourceSystem: game.source }
          );
        }
        if (res.action === "created") insertedCount++;
        else cacheHitCount++;
        continue;
      }

      if ("source" in item && item.source === "brewfile") {
        const sw = item as Extract<AnyImportedItem, { typePath: "/product/software" }>;
        const identifiers: Array<{ namespace: string; value: string }> = [];
        if (sw.homebrewCask) identifiers.push({ namespace: "homebrew_cask", value: sw.homebrewCask });
        if (sw.appstoreId) identifiers.push({ namespace: "appstore_id", value: sw.appstoreId });

        const res = await captureV2Item(db, {
          ownerId: userId,
          channel: "import",
          sourceSystem: "brewfile",
          externalId: sw.canonicalExternalId,
          kind: "software",
          subtype: "app",
          silhouette: "software_app",
          title: sw.title,
          primaryDomain: "home_office",
          canonicalUrl: sw.canonicalUrl ?? null,
          stance: "owned",
          facets: {
            ...(sw.platform ? { platform: sw.platform } : {}),
            ...(sw.platforms ? { platforms: sw.platforms } : {}),
            ...(sw.pricingModel ? { pricingModel: sw.pricingModel } : {}),
            ...(sw.billingCycle ? { billingCycle: sw.billingCycle } : {}),
          },
          tags: sw.tags ?? ["software", "homebrew"],
          identifiers,
        });
        if (res.action === "created") insertedCount++;
        else cacheHitCount++;
        continue;
      }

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
        importedPlaceIds.push(res.details.item.id);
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

  if (opts?.geoEnrich && importedPlaceIds.length > 0) {
    await enrichImportedPlaces(db, userId, {
      itemIds: importedPlaceIds,
      maxItems: 20,
      fetchFn: opts.fetchFn,
    });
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
