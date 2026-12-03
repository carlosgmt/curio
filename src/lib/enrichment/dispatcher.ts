import { fetchAndExtractMetadata, type ExtractedMetadata } from "./opengraph";
import {
  parseBookQueryHints,
  resolveBook,
  type ResolvedBook,
} from "./providers/books";
import { resolveFilm, type ResolvedFilm } from "./providers/cinema";
import { resolveMusicBrainz, resolveSpotifyUrl, type ResolvedMusic } from "./providers/music";
import { resolveBarcode, resolveWineQuery, type ResolvedProduct } from "./providers/products";
import {
  discoverUniversalEntities,
  normalizeEntityString,
  type DiscoveredCandidate,
  type CandidateFallback,
} from "./universalDiscovery";
import {
  detectAndParseCommercialSku,
  resolveCommercialProduct,
} from "./providers/commercial";
import { resolvePlace, isAcceptableWikiPlace, hasVenueWords, type ResolvedPlace } from "./providers/places";
import { resolveCreator, type ResolvedCreator } from "./providers/creators";
import { resolveDesignObject } from "./providers/design";
import { resolveArtwork } from "./providers/artworks";
import { resolveGame } from "./providers/games";
import { resolveSoftware } from "./providers/software";
import { parseTransitPass, type ParsedTransitPass } from "./providers/travel";
import { lookupByCanonicalIdentity } from "../ingest/cacheLookup";
import { routeKnownDomainUrl } from "./urlRouter";

export interface EnrichmentPayload {
  title: string;
  summary?: string | null;
  heroImageUrl?: string | null;
  coreType: string;
  typePath: string;
  canonicalExternalId?: string | null;
  canonicalUrl: string;
  brandOrCreator?: string | null;
  priceCents?: number | null;
  currency?: string | null;
  coreStructuredData: Record<string, any>;
  primarySource?: {
    sellerName: string;
    sourceUrl: string;
    priceCents?: number | null;
    currency?: string | null;
  };
  runnerUpCandidates?: CandidateFallback[];
  cachedEntityId?: string | null;
}

export interface TargetCandidateContext {
  title: string;
  subtitle?: string;
  creator?: string | null;
  year?: number | null;
  typePath?: string;
  badgeLabel?: string;
  heroImageUrl?: string | null;
  canonicalUrl?: string;
  conceptUri?: string | null;
  curioTypeId?: string | null;
}

export interface EnrichCaptureOptions {
  detectedType?: string;
  forcedTypePath?: string;
  targetCandidate?: TargetCandidateContext;
  universalCandidates?: DiscoveredCandidate[];
  locationHint?: string | null;
  queryContext?: string | null;
  fetchFn?: typeof fetch;
  skipCache?: boolean;
}

/**
 * Extracts creator and year hints from a candidate's discrete fields or formatted subtitle ("Creator • 1996")
 */
export function extractCandidateHints(cand?: TargetCandidateContext | null): {
  creator: string | null;
  year: number | null;
} {
  if (!cand) return { creator: null, year: null };
  let creator = cand.creator ?? null;
  let year = cand.year ?? null;

  if ((!creator || !year) && cand.subtitle) {
    const cleanSub = cand.subtitle
      .replace(/^In your saves\s*•?\s*/i, "")
      .replace(/^Quote\s*•?\s*/i, "")
      .trim();
    const parts = cleanSub.split(/\s*•\s*/).filter(Boolean);
    for (const part of parts) {
      if (/^(1[89]\d\d|20[0-2]\d)$/.test(part)) {
        if (!year) year = parseInt(part, 10);
      } else if (!creator && part.length <= 60 && !/^(Place|Save as)/i.test(part)) {
        creator = part;
      }
    }
  }

  return { creator, year };
}

function buildPlaceEnrichmentPayload(
  placeRes: NonNullable<Awaited<ReturnType<typeof resolvePlace>>>,
  targetTitle: string,
  safeCandidate: DiscoveredCandidate | null,
  runnerUpCandidates: CandidateFallback[]
): EnrichmentPayload {
  return {
    title: placeRes.title || safeCandidate?.title || targetTitle,
    summary: placeRes.summary || safeCandidate?.snippet || `Verified location for ${targetTitle}`,
    heroImageUrl: placeRes.heroImageUrl || safeCandidate?.thumbnailUrl || null,
    coreType: "PLACE",
    typePath: "/place",
    canonicalExternalId: placeRes.canonicalExternalId || safeCandidate?.conceptUri,
    canonicalUrl: placeRes.canonicalUrl || safeCandidate?.url || placeRes.googleMapsUrl,
    brandOrCreator: placeRes.city ? `${placeRes.city}${placeRes.country ? `, ${placeRes.country}` : ""}` : null,
    priceCents: null,
    coreStructuredData: {
      ...placeRes.coreStructuredData,
    },
    primarySource: {
      sellerName: "Google Maps",
      sourceUrl: placeRes.googleMapsUrl,
    },
    runnerUpCandidates,
  };
}
async function hydrateSpecialist(
  targetTitle: string,
  typePath: string,
  winningCandidate: DiscoveredCandidate | null,
  fetchFn: typeof fetch,
  runnerUpCandidates: CandidateFallback[],
  locationHint?: string | null
): Promise<EnrichmentPayload> {
  // Cinema & Film
  if (typePath === "/media/film") {
    const wikiUrlHint =
      winningCandidate?.url && winningCandidate.url.includes("wikipedia.org")
        ? winningCandidate.url
        : null;
    const wikidataId = winningCandidate?.conceptUri?.match(/Q\d+/i)?.[0] || null;
    const filmRes = await resolveFilm(targetTitle, {
      yearHint: winningCandidate?.year,
      creatorHint: winningCandidate?.creator,
      wikiUrlHint,
      wikidataId,
      fetchFn,
    });
    if (filmRes) {
      return {
        title: filmRes.title,
        summary: filmRes.summary || winningCandidate?.snippet,
        heroImageUrl: filmRes.posterUrl || winningCandidate?.thumbnailUrl || null,
        coreType: "MEDIA",
        typePath: "/media/film",
        canonicalExternalId: filmRes.canonicalExternalId || winningCandidate?.conceptUri,
        canonicalUrl:
          (filmRes.canonicalUrl && !filmRes.canonicalUrl.includes("/search")
            ? filmRes.canonicalUrl
            : null) ||
          winningCandidate?.url ||
          filmRes.canonicalUrl ||
          `https://en.wikipedia.org/wiki/${encodeURIComponent(filmRes.title)}`,
        brandOrCreator: filmRes.director || winningCandidate?.creator,
        priceCents: filmRes.priceCents,
        coreStructuredData: {
          ...filmRes.coreStructuredData,
          ...(winningCandidate?.year && !filmRes.coreStructuredData.releaseYear
            ? { releaseYear: winningCandidate.year }
            : {}),
          ...(winningCandidate?.creator && !filmRes.coreStructuredData.director
            ? { director: winningCandidate.creator }
            : {}),
          wikidataUri: winningCandidate?.conceptUri,
        },
        primarySource: {
          sellerName: "MUBI",
          sourceUrl: `https://mubi.com/search?query=${encodeURIComponent(filmRes.title)}`,
          priceCents: filmRes.priceCents,
        },
        runnerUpCandidates,
      };
    }

    return {
      title: winningCandidate?.title || targetTitle,
      summary: winningCandidate?.snippet || `Film: ${targetTitle}`,
      heroImageUrl: winningCandidate?.thumbnailUrl || null,
      coreType: "MEDIA",
      typePath: "/media/film",
      canonicalExternalId: winningCandidate?.conceptUri,
      canonicalUrl: winningCandidate?.url || `https://en.wikipedia.org/wiki/${encodeURIComponent(targetTitle)}`,
      brandOrCreator: winningCandidate?.creator,
      priceCents: 1499,
      currency: "USD",
      coreStructuredData: {
        wikidataUri: winningCandidate?.conceptUri,
        releaseYear: winningCandidate?.year,
        director: winningCandidate?.creator,
      },
      primarySource: {
        sellerName: "MUBI",
        sourceUrl: `https://mubi.com/search?query=${encodeURIComponent(targetTitle)}`,
        priceCents: 1499,
      },
      runnerUpCandidates,
    };
  }

  // Books
  if (typePath === "/product/book") {
    const bookRes = await resolveBook(targetTitle, {
      authorHint: winningCandidate?.creator,
      yearHint: winningCandidate?.year,
      fetchFn,
    });
    if (bookRes) {
      return {
        title: bookRes.title,
        summary: bookRes.summary || winningCandidate?.snippet,
        heroImageUrl: bookRes.coverUrl || winningCandidate?.thumbnailUrl || null,
        coreType: "BOOK",
        typePath: "/product/book",
        canonicalExternalId: bookRes.canonicalExternalId || winningCandidate?.conceptUri,
        canonicalUrl:
          bookRes.canonicalUrl ||
          winningCandidate?.url ||
          `https://openlibrary.org/search?q=${encodeURIComponent(bookRes.title)}`,
        brandOrCreator: bookRes.author || winningCandidate?.creator,
        priceCents: bookRes.priceCents,
        coreStructuredData: {
          ...bookRes.coreStructuredData,
          wikidataUri: winningCandidate?.conceptUri,
        },
        primarySource: {
          sellerName: "Bookshop.org",
          sourceUrl: `https://bookshop.org/search?keywords=${encodeURIComponent(bookRes.title)}`,
          priceCents: bookRes.priceCents,
        },
        runnerUpCandidates,
      };
    }

    return {
      title: winningCandidate?.title || targetTitle,
      summary: winningCandidate?.snippet || `Book: ${targetTitle}`,
      heroImageUrl: winningCandidate?.thumbnailUrl || null,
      coreType: "BOOK",
      typePath: "/product/book",
      canonicalExternalId: winningCandidate?.conceptUri,
      canonicalUrl: winningCandidate?.url || `https://openlibrary.org/search?q=${encodeURIComponent(targetTitle)}`,
      brandOrCreator: winningCandidate?.creator,
      priceCents: 2200,
      currency: "USD",
      coreStructuredData: {
        wikidataUri: winningCandidate?.conceptUri,
        publicationYear: winningCandidate?.year,
        author: winningCandidate?.creator,
      },
      primarySource: {
        sellerName: "Bookshop.org",
        sourceUrl: `https://bookshop.org/search?keywords=${encodeURIComponent(targetTitle)}`,
        priceCents: 2200,
      },
      runnerUpCandidates,
    };
  }

  // Music: Album, Song & Vinyl
  if (typePath === "/media/music/vinyl" || typePath.startsWith("/media/music")) {
    const isSong = typePath === "/media/music/song";
    const musicRes = await resolveMusicBrainz(targetTitle, {
      fetchFn,
      subType: isSong ? "song" : "album",
      creatorHint: winningCandidate?.creator || undefined,
    });
    const effectiveMusicTypePath =
      typePath === "/media/music/song"
        ? "/media/music/song"
        : typePath === "/media/music/album"
        ? "/media/music/album"
        : musicRes?.typePath || "/media/music/album";

    if (musicRes) {
      return {
        title: musicRes.title,
        summary: musicRes.summary,
        heroImageUrl: musicRes.coverUrl || winningCandidate?.thumbnailUrl || null,
        coreType: "MEDIA",
        typePath: effectiveMusicTypePath,
        canonicalExternalId: musicRes.canonicalExternalId || winningCandidate?.conceptUri,
        canonicalUrl: musicRes.canonicalUrl || winningCandidate?.url || "",
        brandOrCreator: musicRes.artist || winningCandidate?.creator,
        priceCents: musicRes.priceCents,
        coreStructuredData: {
          ...musicRes.coreStructuredData,
          wikidataUri: winningCandidate?.conceptUri,
        },
        ...(musicRes.canonicalUrl
          ? {
              primarySource: {
                sellerName: musicRes.canonicalUrl.includes("musicbrainz.org")
                  ? "MusicBrainz"
                  : musicRes.canonicalUrl.includes("discogs.com")
                  ? "Discogs"
                  : musicRes.canonicalUrl.includes("spotify.com")
                  ? "Spotify"
                  : "Listen",
                sourceUrl: musicRes.canonicalUrl,
              },
            }
          : {}),
        runnerUpCandidates,
      };
    }

    return {
      title: winningCandidate?.title || targetTitle,
      summary: winningCandidate?.snippet || `${isSong ? "Song" : "Album"}: ${targetTitle}`,
      heroImageUrl: winningCandidate?.thumbnailUrl || null,
      coreType: "MEDIA",
      typePath: effectiveMusicTypePath,
      canonicalExternalId: winningCandidate?.conceptUri,
      canonicalUrl: winningCandidate?.url || "",
      brandOrCreator: winningCandidate?.creator,
      priceCents: isSong ? 129 : 2999,
      currency: "USD",
      coreStructuredData: {
        wikidataUri: winningCandidate?.conceptUri,
        artist: winningCandidate?.creator,
        year: winningCandidate?.year,
      },
      primarySource: {
        sellerName: "Discogs",
        sourceUrl: `https://www.discogs.com/search/?q=${encodeURIComponent(targetTitle)}&type=release`,
        priceCents: isSong ? 129 : 2999,
      },
      runnerUpCandidates,
    };
  }

  // Wine & Beverages
  if (typePath === "/product/beverage/wine" || typePath.includes("wine")) {
    const wineRes = resolveWineQuery(targetTitle);
    return {
      title: wineRes.title,
      summary: wineRes.summary,
      heroImageUrl:
        winningCandidate?.thumbnailUrl ||
        "https://images.unsplash.com/photo-1510812431401-41d2bd2722f3?auto=format&fit=crop&w=600&q=80",
      coreType: "PRODUCT",
      typePath: "/product/beverage/wine",
      canonicalExternalId: wineRes.canonicalExternalId || winningCandidate?.conceptUri,
      canonicalUrl: winningCandidate?.url || wineRes.canonicalUrl,
      brandOrCreator: wineRes.brandOrProducer,
      priceCents: wineRes.priceCents,
      coreStructuredData: {
        ...wineRes.coreStructuredData,
        wikidataUri: winningCandidate?.conceptUri,
      },
      primarySource: {
        sellerName: "Wine.com",
        sourceUrl: `https://www.wine.com/search/${encodeURIComponent(wineRes.title)}`,
        priceCents: wineRes.priceCents,
      },
      runnerUpCandidates,
    };
  }

  // Places & Venues — OSM-first; never trust a non-matching discovery candidate
  if (typePath === "/place" || typePath.startsWith("/place")) {
    const placeRes = await resolvePlace(targetTitle, {
      fetchFn,
      locationHint: winningCandidate?.creator || locationHint,
      canonicalUrlHint: winningCandidate?.url || null,
    });
    const safeCandidate =
      winningCandidate && isAcceptableWikiPlace(targetTitle, { title: winningCandidate.title, description: winningCandidate.snippet })
        ? winningCandidate
        : null;
    if (placeRes) {
      return buildPlaceEnrichmentPayload(placeRes, targetTitle, safeCandidate, runnerUpCandidates);
    }

    return {
      title: safeCandidate?.title || targetTitle,
      summary: safeCandidate?.snippet || `Verified location for ${targetTitle}`,
      heroImageUrl: safeCandidate?.thumbnailUrl || null,
      coreType: "PLACE",
      typePath: "/place",
      canonicalExternalId: safeCandidate?.conceptUri,
      canonicalUrl: safeCandidate?.url || `https://maps.google.com/?q=${encodeURIComponent(targetTitle)}`,
      brandOrCreator: null,
      priceCents: null,
      coreStructuredData: {
        wikidataUri: safeCandidate?.conceptUri,
        locationName: targetTitle,
      },
      primarySource: {
        sellerName: "Google Maps",
        sourceUrl: `https://maps.google.com/?q=${encodeURIComponent(targetTitle)}`,
      },
      runnerUpCandidates,
    };
  }

  // Creators & People
  if (typePath.startsWith("/person")) {
    const creatorRes = await resolveCreator(targetTitle, { fetchFn });
    if (creatorRes) {
      return {
        title: creatorRes.name || winningCandidate?.title || targetTitle,
        summary: creatorRes.summary || winningCandidate?.snippet || `Biographical profile of ${targetTitle}`,
        heroImageUrl: creatorRes.portraitUrl || winningCandidate?.thumbnailUrl || null,
        coreType: "CREATOR",
        typePath: creatorRes.typePath || typePath,
        canonicalExternalId: creatorRes.canonicalExternalId || winningCandidate?.conceptUri,
        canonicalUrl:
          creatorRes.canonicalUrl ||
          winningCandidate?.url ||
          `https://en.wikipedia.org/wiki/${encodeURIComponent(targetTitle)}`,
        brandOrCreator: creatorRes.nationality
          ? `${creatorRes.nationality} ${creatorRes.role}`
          : creatorRes.role,
        priceCents: null,
        coreStructuredData: {
          ...creatorRes.coreStructuredData,
          wikidataUri: winningCandidate?.conceptUri,
        },
        primarySource: {
          sellerName: "Wikipedia",
          sourceUrl: creatorRes.canonicalUrl,
        },
        runnerUpCandidates,
      };
    }

    return {
      title: winningCandidate?.title || targetTitle,
      summary: winningCandidate?.snippet || `Biographical profile for ${targetTitle}`,
      heroImageUrl: winningCandidate?.thumbnailUrl || null,
      coreType: "CREATOR",
      typePath,
      canonicalExternalId: winningCandidate?.conceptUri,
      canonicalUrl: winningCandidate?.url || `https://en.wikipedia.org/wiki/${encodeURIComponent(targetTitle)}`,
      brandOrCreator: winningCandidate?.creator || "Creator",
      priceCents: null,
      coreStructuredData: {
        wikidataUri: winningCandidate?.conceptUri,
        name: targetTitle,
      },
      primarySource: {
        sellerName: "Wikipedia",
        sourceUrl: winningCandidate?.url || `https://en.wikipedia.org/wiki/${encodeURIComponent(targetTitle)}`,
      },
      runnerUpCandidates,
    };
  }

  // Video Games
  if (typePath === "/media/videogame") {
    const game = await resolveGame(targetTitle, { fetchFn }).catch(() => null);
    if (game) {
      return {
        title: game.title,
        summary: game.summary || winningCandidate?.snippet || `Video game: ${targetTitle}`,
        heroImageUrl: game.heroImageUrl || winningCandidate?.thumbnailUrl || null,
        coreType: "VIDEOGAME",
        typePath: "/media/videogame",
        canonicalExternalId: game.canonicalExternalId || winningCandidate?.conceptUri,
        canonicalUrl: game.canonicalUrl || winningCandidate?.url || "",
        brandOrCreator: game.developer || game.publisher || winningCandidate?.creator,
        priceCents: null,
        coreStructuredData: {
          title: game.title,
          developer: game.developer || winningCandidate?.creator,
          publisher: game.publisher,
          platforms: game.platforms,
          genres: game.genres,
          multiplayer: game.multiplayer,
          estimatedHoursMain: game.estimatedHoursMain,
          metacriticScore: game.metacriticScore,
          releaseYear: game.releaseYear ?? winningCandidate?.year,
          steamAppId: game.steamAppId,
          rawgId: game.rawgId,
          wikidataUri: game.wikidataQid
            ? `https://www.wikidata.org/wiki/${game.wikidataQid}`
            : winningCandidate?.conceptUri,
        },
        runnerUpCandidates,
      };
    }
    return {
      title: winningCandidate?.title || targetTitle,
      summary: winningCandidate?.snippet || `Video game: ${targetTitle}`,
      heroImageUrl: winningCandidate?.thumbnailUrl || null,
      coreType: "VIDEOGAME",
      typePath: "/media/videogame",
      canonicalExternalId: winningCandidate?.conceptUri,
      canonicalUrl: winningCandidate?.url || winningCandidate?.conceptUri || "",
      brandOrCreator: winningCandidate?.creator,
      priceCents: null,
      coreStructuredData: {
        wikidataUri: winningCandidate?.conceptUri,
        developer: winningCandidate?.creator,
        releaseYear: winningCandidate?.year,
      },
      runnerUpCandidates,
    };
  }

  // Software & Apps
  if (typePath === "/product/software") {
    const sw = await resolveSoftware(targetTitle, { fetchFn }).catch(() => null);
    if (sw) {
      return {
        title: sw.title,
        summary: sw.summary || winningCandidate?.snippet || `Software: ${targetTitle}`,
        heroImageUrl: sw.heroImageUrl || winningCandidate?.thumbnailUrl || null,
        coreType: "PRODUCT",
        typePath: "/product/software",
        canonicalExternalId: sw.canonicalExternalId || winningCandidate?.conceptUri,
        canonicalUrl: sw.canonicalUrl || winningCandidate?.url || "",
        brandOrCreator: sw.developer || winningCandidate?.creator,
        priceCents: null,
        coreStructuredData: {
          title: sw.title,
          platform: sw.platform,
          platforms: sw.platforms,
          licenseType: sw.licenseType,
          billingCycle: sw.billingCycle,
          category: sw.category,
          openSourceRepoUrl: sw.openSourceRepoUrl,
          pricingModel: sw.pricingModel,
          githubRepo: sw.githubRepo,
          appstoreId: sw.appstoreId,
          bundleId: sw.bundleId,
          homebrewCask: sw.homebrewCask,
        },
        runnerUpCandidates,
      };
    }
  }

  // Art & Paintings
  if (typePath === "/product/art" || typePath.startsWith("/art")) {
    const artwork = await resolveArtwork(targetTitle, {
      artistHint: winningCandidate?.creator ?? undefined,
      wikidataUriHint: winningCandidate?.conceptUri ?? undefined,
      fetchFn,
    }).catch(() => null);
    if (artwork) {
      return {
        title: artwork.title,
        summary: artwork.summary || winningCandidate?.snippet || `Artwork: ${targetTitle}`,
        heroImageUrl: artwork.heroImageUrl || winningCandidate?.thumbnailUrl || null,
        coreType: "ART",
        typePath: "/product/art",
        canonicalExternalId: artwork.canonicalExternalId,
        canonicalUrl: artwork.canonicalUrl,
        brandOrCreator: artwork.artist || winningCandidate?.creator,
        priceCents: null,
        coreStructuredData: {
          title: artwork.title,
          artist: artwork.artist || winningCandidate?.creator,
          yearCreated: artwork.yearCreated ?? (winningCandidate?.year ? String(winningCandidate.year) : undefined),
          medium: artwork.medium,
          dimensionsCm: artwork.dimensionsCm,
          movement: artwork.movement,
          collectionOrMuseum: artwork.collectionOrMuseum,
          accessionNumber: artwork.accessionNumber,
          iiifImageUrl: artwork.iiifImageUrl,
          metObjectId: artwork.metObjectId,
          aicId: artwork.aicId,
          wikidataUri: artwork.wikidataQid
            ? `https://www.wikidata.org/wiki/${artwork.wikidataQid}`
            : winningCandidate?.conceptUri,
        },
        runnerUpCandidates,
      };
    }
    return {
      title: winningCandidate?.title || targetTitle,
      summary: winningCandidate?.snippet || `Artwork: ${targetTitle}`,
      heroImageUrl: winningCandidate?.thumbnailUrl || null,
      coreType: "ART",
      typePath: "/product/art",
      canonicalExternalId: winningCandidate?.conceptUri,
      canonicalUrl: winningCandidate?.url || winningCandidate?.conceptUri || "",
      brandOrCreator: winningCandidate?.creator,
      priceCents: null,
      coreStructuredData: {
        wikidataUri: winningCandidate?.conceptUri,
        artist: winningCandidate?.creator,
        yearCreated: winningCandidate?.year ? String(winningCandidate.year) : undefined,
      },
      runnerUpCandidates,
    };
  }

  // Furniture, Lighting & Design Objects
  if (typePath === "/product/furniture") {
    const designObj = await resolveDesignObject(targetTitle, { fetchFn });
    if (designObj) {
      return {
        title: designObj.title,
        summary: designObj.summary || winningCandidate?.snippet || `Design object: ${targetTitle}`,
        heroImageUrl: designObj.heroImageUrl || winningCandidate?.thumbnailUrl || null,
        coreType: "PRODUCT",
        typePath: "/product/furniture",
        canonicalExternalId: designObj.canonicalExternalId,
        canonicalUrl: designObj.canonicalUrl,
        brandOrCreator: designObj.manufacturer || designObj.designFacets.designer || winningCandidate?.creator || null,
        priceCents: null,
        coreStructuredData: {
          title: designObj.title,
          design: designObj.designFacets,
          subtype: designObj.subtype,
        },
        runnerUpCandidates,
      };
    }
  }

  // Culinary & Recipes
  if (typePath === "/article/recipe") {
    return {
      title: winningCandidate?.title || targetTitle,
      summary: winningCandidate?.snippet || `Recipe: ${targetTitle}`,
      heroImageUrl: winningCandidate?.thumbnailUrl || null,
      coreType: "CULINARY",
      typePath: "/article/recipe",
      canonicalExternalId: winningCandidate?.conceptUri,
      canonicalUrl:
        winningCandidate?.url || `https://duckduckgo.com/?q=${encodeURIComponent(targetTitle + " recipe")}`,
      brandOrCreator: winningCandidate?.creator,
      priceCents: null,
      coreStructuredData: {
        wikidataUri: winningCandidate?.conceptUri,
        recipeName: targetTitle,
      },
      primarySource: {
        sellerName: "Recipe Index",
        sourceUrl: `https://duckduckgo.com/?q=${encodeURIComponent(targetTitle + " recipe")}`,
      },
      runnerUpCandidates,
    };
  }

  // Fallback Product / Watch / Generic
  const finalTitle = winningCandidate?.title || targetTitle.charAt(0).toUpperCase() + targetTitle.slice(1);
  let heroImageUrl = winningCandidate?.thumbnailUrl || null;
  let summary = winningCandidate?.snippet || null;

  if (!heroImageUrl) {
    try {
      const summaryUrl = `https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(
        finalTitle.replace(/\s+/g, "_")
      )}`;
      const sumRes = await fetchFn(summaryUrl, {
        headers: { Accept: "application/json" },
      });
      if (sumRes.ok) {
        const sumData = await sumRes.json();
        if (sumData?.originalimage?.source || sumData?.thumbnail?.source) {
          heroImageUrl = sumData.originalimage?.source || sumData.thumbnail?.source;
        }
        if (sumData?.extract) {
          summary = sumData.extract;
        }
      }
    } catch {
      // Non-fatal
    }
  }

  const effectiveTypePath =
    typePath && typePath !== "/product/generic"
      ? typePath
      : winningCandidate?.typePath || "/product/generic";
  const isWatch = effectiveTypePath === "/product/watch";

  return {
    title: finalTitle,
    summary: summary || `Curated item: ${targetTitle}`,
    heroImageUrl,
    coreType: winningCandidate?.coreType || "PRODUCT",
    typePath: effectiveTypePath,
    canonicalExternalId: winningCandidate?.conceptUri || null,
    canonicalUrl:
      winningCandidate?.url ||
      (isWatch
        ? `https://www.chrono24.com/search/index.htm?query=${encodeURIComponent(finalTitle)}`
        : `https://www.google.com/search?tbm=shop&q=${encodeURIComponent(finalTitle)}`),
    brandOrCreator: winningCandidate?.creator || finalTitle,
    coreStructuredData: {
      query: targetTitle,
      brand: winningCandidate?.creator || finalTitle,
      category: isWatch ? "Watch" : "Product",
      wikidataUri: winningCandidate?.conceptUri,
    },
    priceCents: isWatch ? 650000 : 2900,
    primarySource: isWatch
      ? {
          sellerName: "Chrono24",
          sourceUrl: `https://www.chrono24.com/search/index.htm?query=${encodeURIComponent(finalTitle)}`,
          priceCents: 650000,
        }
      : {
          sellerName: "Google Shopping",
          sourceUrl: `https://www.google.com/search?tbm=shop&q=${encodeURIComponent(finalTitle)}`,
          priceCents: 2900,
        },
    runnerUpCandidates,
  };
}

/**
 * Unified Live Enrichment Dispatcher
 * Routes URL or query to the optimal external metadata provider
 */
export async function enrichCaptureInput(
  input: string,
  options?: EnrichCaptureOptions
): Promise<EnrichmentPayload> {
  const trimmed = input.trim();
  const urlPrefixMatch = trimmed.match(/^(https?:\/\/[^\s]+)/i);
  const isUrl = Boolean(urlPrefixMatch);
  const fetchFn = options?.fetchFn ?? fetch;

  // 1. URL Path
  if (isUrl && urlPrefixMatch) {
    const cleanUrl = urlPrefixMatch[1];
    // 1a. Domain-Aware URL Router (Spotify, Apple Music, Letterboxd, IMDb, Goodreads, YouTube, Google Maps, Wikipedia)
    const domainRouted = await routeKnownDomainUrl(cleanUrl, {
      fetchFn,
      forcedTypePath: options?.forcedTypePath,
    });
    if (domainRouted) {
      return domainRouted;
    }

    // 1b. General Webpage OpenGraph + JSON-LD Extraction
    const og = await fetchAndExtractMetadata(cleanUrl, { fetchFn });
    const parsedUrl = new URL(cleanUrl);
    const domain = parsedUrl.hostname.replace("www.", "");
    const title = og.title || cleanUrl;
    const coreType = og.structuredType || "LINK";
    const typePath = options?.forcedTypePath || og.typePath || (coreType === "BOOK" ? "/product/book" : "/link");

    return {
      title,
      summary: og.description || `Captured from ${domain}`,
      heroImageUrl: og.image || null,
      coreType,
      typePath,
      canonicalUrl: og.url || cleanUrl,
      brandOrCreator: og.authorOrCreator || og.siteName || domain,
      priceCents: og.price,
      currency: og.currency || "USD",
      coreStructuredData: {
        rawUrl: cleanUrl,
        siteName: og.siteName,
        domain,
        jsonLd: og.jsonLd,
        readingTimeMinutes: og.description ? Math.max(1, Math.round(og.description.length / 250)) : 3,
      },
      primarySource: {
        sellerName: og.siteName || domain,
        sourceUrl: cleanUrl,
        priceCents: og.price,
        currency: og.currency,
      },
      runnerUpCandidates: [],
    };
  }

  // 1.5 Travel & Transit Pass
  const transitPass = parseTransitPass(trimmed);
  if (
    options?.forcedTypePath?.startsWith("/travel") ||
    (transitPass && (transitPass.operator || trimmed.match(/\b(flight|train|ave|tgv|ice|eurostar|ib\d|ba\d|lh\d|af\d|seat|gate)\b/i)))
  ) {
    const pass = transitPass || {
      code: "PASS",
      origin: "ORIGIN",
      destination: "DEST",
      departureTime: "08:30",
      arrivalTime: "10:15",
      date: new Date().toISOString().split("T")[0],
      seat: "12A",
      gate: "B22",
      terminal: "T4",
      bookingRef: "CR789K",
      status: "ON TIME",
      mode: "flight" as const,
    };
    return {
      title: `${pass.code}: ${pass.origin} ✈ ${pass.destination}`,
      summary: `${pass.operator || "Transit"} ${pass.code} from ${pass.origin} to ${pass.destination}. Date: ${pass.date}, Seat: ${pass.seat}, Gate: ${pass.gate}`,
      heroImageUrl: null,
      coreType: "TRAVEL",
      typePath: "/travel/transit",
      canonicalExternalId: `transit:${pass.code}:${pass.date}`,
      canonicalUrl: `https://www.flightradar24.com/data/flights/${encodeURIComponent(pass.code.replace(/\s+/g, ""))}`,
      brandOrCreator: pass.operator || "Transit Operator",
      priceCents: null,
      coreStructuredData: {
        operator: pass.operator,
        code: pass.code,
        origin: pass.origin,
        destination: pass.destination,
        departureTime: pass.departureTime,
        arrivalTime: pass.arrivalTime,
        date: pass.date,
        seat: pass.seat,
        gate: pass.gate,
        terminal: pass.terminal,
        bookingRef: pass.bookingRef,
        status: pass.status,
        mode: pass.mode,
      },
      primarySource: {
        sellerName: pass.operator || "Transit Carrier",
        sourceUrl: `https://www.google.com/search?q=${encodeURIComponent(pass.code + " status")}`,
      },
      runnerUpCandidates: [],
    };
  }

  // 1.6 Checklist / Structured List (/memo/list)
  if (
    options?.forcedTypePath === "/memo/list" ||
    trimmed.startsWith("- [ ]") ||
    trimmed.startsWith("[ ]") ||
    trimmed.startsWith("TODO:") ||
    trimmed.startsWith("Todo:")
  ) {
    const rawLines = trimmed.split("\n").filter((l) => l.trim().length > 0);
    const titleLine = rawLines[0].replace(/^(?:TODO|Todo|List):\s*/i, "").replace(/^[-*]\s*\[[ xX]\]\s*/, "").trim();
    const items = rawLines.map((line, idx) => {
      const isCompleted = /^[-*]?\s*\[[xX]\]/.test(line);
      const text = line.replace(/^[-*]?\s*\[[ xX]\]\s*/, "").replace(/^[-*]\s*/, "").trim();
      return {
        id: `item-${idx + 1}`,
        text: text || `Item ${idx + 1}`,
        completed: isCompleted,
      };
    });

    return {
      title: titleLine || "Checklist",
      summary: `${items.filter((i) => i.completed).length} of ${items.length} completed`,
      heroImageUrl: null,
      coreType: "NOTE",
      typePath: "/memo/list",
      canonicalExternalId: `list:${Date.now()}`,
      canonicalUrl: "",
      brandOrCreator: null,
      priceCents: null,
      coreStructuredData: {
        title: titleLine || "Checklist",
        items,
      },
      runnerUpCandidates: [],
    };
  }

  // 2. Barcode (EAN / UPC)
  if (/^\d{8,14}$/.test(trimmed)) {
    const barcodeRes = await resolveBarcode(trimmed, { fetchFn });
    if (barcodeRes) {
      return {
        title: barcodeRes.title,
        summary: barcodeRes.summary,
        heroImageUrl: barcodeRes.imageUrl,
        coreType: barcodeRes.coreType,
        typePath: barcodeRes.typePath,
        canonicalExternalId: barcodeRes.canonicalExternalId,
        canonicalUrl: barcodeRes.canonicalUrl,
        brandOrCreator: barcodeRes.brandOrProducer,
        priceCents: barcodeRes.priceCents,
        coreStructuredData: barcodeRes.coreStructuredData,
        runnerUpCandidates: [],
      };
    }
  }

  // 3. Forced typePath / Omnibox Selected Candidate Context
  if (options?.forcedTypePath || options?.targetCandidate) {
    const effectivePath =
      options?.forcedTypePath || options?.targetCandidate?.typePath || "/product/generic";
    const { creator, year } = extractCandidateHints(options?.targetCandidate);
    const candidateContext: DiscoveredCandidate | null = options?.targetCandidate
      ? {
          title: options.targetCandidate.title || trimmed,
          snippet: options.targetCandidate.subtitle || "",
          url: options.targetCandidate.canonicalUrl || "",
          coreType: effectivePath.includes("/book")
            ? "BOOK"
            : effectivePath.includes("/film") || effectivePath.includes("/music")
            ? "MEDIA"
            : effectivePath.includes("/place")
            ? "PLACE"
            : "PRODUCT",
          typePath: effectivePath,
          badgeLabel: options.targetCandidate.badgeLabel || "ITEM",
          creator,
          year,
          thumbnailUrl: options.targetCandidate.heroImageUrl || null,
          conceptUri: options.targetCandidate.conceptUri || null,
        }
      : null;

    const effectiveLocationHint =
      options?.locationHint ||
      options?.targetCandidate?.creator ||
      (options?.queryContext && options.queryContext.trim() !== trimmed
        ? options.queryContext.trim()
        : null);
    return hydrateSpecialist(
      trimmed,
      effectivePath,
      candidateContext,
      fetchFn,
      [],
      effectiveLocationHint
    );
  }

  // 4. LAYER 1A: Commercial SKU Detector (Garments, Watches/Luxury, Electronics, Cosmetics)
  const skuAnalysis = detectAndParseCommercialSku(trimmed);
  if (skuAnalysis) {
    // For garments and cosmetics, resolve deterministically without encyclopedic Wikipedia noise
    if (skuAnalysis.category === "garment" || skuAnalysis.category === "cosmetics") {
      return resolveCommercialProduct(trimmed, skuAnalysis, { fetchFn });
    }

    // For watches, luxury & electronics, optionally pull product-line imagery & history from Universal Graph
    const lineCandidates =
      options?.universalCandidates ??
      (await discoverUniversalEntities(skuAnalysis.productLineQuery, { fetchFn, limit: 3 }).catch(() => []));
    const wikiCandidate = lineCandidates[0] || null;
    const lineRunnerUps: CandidateFallback[] = lineCandidates.slice(1).map((c) => ({
      title: c.year ? `${c.title} (${c.year})` : c.title,
      url: c.url,
      snippet: c.snippet,
      coreType: c.coreType,
      typePath: c.typePath,
      badgeLabel: c.badgeLabel,
    }));

    return resolveCommercialProduct(trimmed, skuAnalysis, {
      fetchFn,
      wikiCandidate,
      runnerUpCandidates: lineRunnerUps,
    });
  }

  // 5. LAYER 1B: Universal Knowledge Graph Discovery (Single-call Wikidata + Wikipedia)
  const candidates =
    options?.universalCandidates ??
    (await discoverUniversalEntities(trimmed, { fetchFn }).catch(() => []));

  if (candidates.length > 0) {
    const winning = candidates[0];
    const hints = parseBookQueryHints(trimmed);
    const queryWords = normalizeEntityString(hints.cleanQuery)
      .split(" ")
      .filter((w) => w.length >= 3);
    const winTitleNorm = normalizeEntityString(winning.title || "");
    const titleWordHits = queryWords.filter((w) => winTitleNorm.includes(w)).length;
    const isStrongTitleMatch =
      queryWords.length === 0 || titleWordHits / queryWords.length >= 0.9;
    const shouldCheckBookOverride =
      winning.typePath !== "/product/book" &&
      !winning.typePath.startsWith("/place") &&
      (options?.detectedType === "BOOK" ||
        hints.authorHint !== null ||
        (!isStrongTitleMatch && winning.typePath !== "/media/film"));

    if (shouldCheckBookOverride) {
      const bookOverride = await resolveBook(trimmed, {
        fetchFn,
        requireStrongMatch: true,
      });
      if (bookOverride) {
        return {
          title: bookOverride.title,
          summary: bookOverride.summary,
          heroImageUrl: bookOverride.coverUrl,
          coreType: "BOOK",
          typePath: "/product/book",
          canonicalExternalId: bookOverride.canonicalExternalId,
          canonicalUrl: bookOverride.canonicalUrl,
          brandOrCreator: bookOverride.author,
          priceCents: bookOverride.priceCents,
          coreStructuredData: bookOverride.coreStructuredData,
          primarySource: {
            sellerName: "Bookshop.org",
            sourceUrl: `https://bookshop.org/search?keywords=${encodeURIComponent(bookOverride.title)}`,
            priceCents: bookOverride.priceCents,
          },
          runnerUpCandidates: [],
        };
      }
    }

    const runnerUpCandidates: CandidateFallback[] = candidates.slice(1).map((c) => ({
      title: c.year ? `${c.title} (${c.year})` : c.title,
      url: c.url,
      snippet: c.snippet,
      coreType: c.coreType,
      typePath: c.typePath,
      badgeLabel: c.badgeLabel,
    }));

    // LAYER 1.5: Second Local Cache Gate (Canonical ID / Wikidata Q-ID Deduplication)
    if (!options?.skipCache) {
      const cachedByCanonical = await lookupByCanonicalIdentity({
        canonicalExternalId: winning.conceptUri,
        wikidataUri: winning.conceptUri,
        canonicalUrl: winning.url,
        queryToRegisterAsAlias: trimmed,
        distinguisherQuery: trimmed,
      }).catch(() => null);

      if (cachedByCanonical) {
        const coreData = (cachedByCanonical.coreStructuredData as Record<string, any>) || {};
        return {
          title: cachedByCanonical.title,
          summary: cachedByCanonical.summary,
          heroImageUrl: cachedByCanonical.heroImageUrl,
          coreType: cachedByCanonical.coreType,
          typePath: cachedByCanonical.typePath || winning.typePath,
          canonicalExternalId: cachedByCanonical.canonicalExternalId || winning.conceptUri,
          canonicalUrl: cachedByCanonical.canonicalUrl,
          brandOrCreator: cachedByCanonical.brandOrCreator,
          priceCents: cachedByCanonical.priceCents,
          currency: cachedByCanonical.currency || "USD",
          coreStructuredData: coreData,
          runnerUpCandidates,
          cachedEntityId: cachedByCanonical.id,
        };
      }
    }

    // LAYER 2: Deep Specialist Hydration (Only on True Cache Miss)
    const effectiveLocationHint = options?.locationHint || options?.queryContext || null;
    const winningIsAcceptablePlace =
      winning.typePath.startsWith("/place") &&
      isAcceptableWikiPlace(trimmed, { title: winning.title, description: winning.snippet });
    const hasBoardOrVenuePlaceSignal =
      hasVenueWords(trimmed) || winning.typePath.startsWith("/place") || Boolean(options?.locationHint);

    if (hasBoardOrVenuePlaceSignal && !winningIsAcceptablePlace) {
      const osmPlace = await resolvePlace(trimmed, {
        fetchFn,
        locationHint: effectiveLocationHint,
        requireHighConfidencePoi: !winning.typePath.startsWith("/place") && !hasVenueWords(trimmed),
      });
      if (osmPlace) {
        return buildPlaceEnrichmentPayload(osmPlace, trimmed, null, runnerUpCandidates);
      }
    }
    return hydrateSpecialist(
      winning.title,
      winning.typePath,
      winning,
      fetchFn,
      runnerUpCandidates,
      effectiveLocationHint || (trimmed !== winning.title ? trimmed : null)
    );
  }

  // 5. Secondary Keyword Heuristics (when universal discovery returned 0 candidates)
  const lower = trimmed.toLowerCase();
  const fallbackLocationHint = options?.locationHint || options?.queryContext || null;

  if (options?.detectedType === "PLACE" || hasVenueWords(trimmed)) {
    const placeRes = await resolvePlace(trimmed, {
      fetchFn,
      locationHint: fallbackLocationHint,
    });
    if (placeRes) {
      return buildPlaceEnrichmentPayload(placeRes, trimmed, null, []);
    }
  }

  // Books
  if (options?.detectedType === "BOOK" || /\b(?:book|novel|memoir|author|libro|novela|autor)\b/i.test(lower)) {
    const bookRes = await resolveBook(trimmed, { fetchFn });
    if (bookRes) {
      return {
        title: bookRes.title,
        summary: bookRes.summary,
        heroImageUrl: bookRes.coverUrl,
        coreType: "BOOK",
        typePath: "/product/book",
        canonicalExternalId: bookRes.canonicalExternalId,
        canonicalUrl: bookRes.canonicalUrl,
        brandOrCreator: bookRes.author,
        priceCents: bookRes.priceCents,
        coreStructuredData: bookRes.coreStructuredData,
        primarySource: {
          sellerName: "Bookshop.org",
          sourceUrl: `https://bookshop.org/search?keywords=${encodeURIComponent(bookRes.title)}`,
          priceCents: bookRes.priceCents,
        },
        runnerUpCandidates: [],
      };
    }
  }

  // Music & Vinyl
  if (/\b(?:vinyl|album|record|lp|song|artist)\b/i.test(lower)) {
    const musicRes = await resolveMusicBrainz(trimmed, { fetchFn });
    if (musicRes) {
      return {
        title: musicRes.title,
        summary: musicRes.summary,
        heroImageUrl: musicRes.coverUrl,
        coreType: "MEDIA",
        typePath: musicRes.typePath || "/media/music/vinyl",
        canonicalExternalId: musicRes.canonicalExternalId,
        canonicalUrl: musicRes.canonicalUrl,
        brandOrCreator: musicRes.artist,
        priceCents: musicRes.priceCents,
        coreStructuredData: musicRes.coreStructuredData,
        primarySource: {
          sellerName: "Discogs",
          sourceUrl: `https://www.discogs.com/search/?q=${encodeURIComponent(musicRes.title)}&type=release`,
          priceCents: musicRes.priceCents,
        },
        runnerUpCandidates: [],
      };
    }
  }

  // Cinema & Film
  if (options?.detectedType === "MEDIA" || /\b(?:movie|film|cinema|criterion|director)\b/i.test(lower)) {
    const filmRes = await resolveFilm(trimmed, { fetchFn });
    if (filmRes) {
      return {
        title: filmRes.title,
        summary: filmRes.summary,
        heroImageUrl: filmRes.posterUrl,
        coreType: "MEDIA",
        typePath: "/media/film",
        canonicalExternalId: filmRes.canonicalExternalId,
        canonicalUrl: filmRes.canonicalUrl,
        brandOrCreator: filmRes.director,
        priceCents: filmRes.priceCents,
        coreStructuredData: filmRes.coreStructuredData,
        primarySource: {
          sellerName: "MUBI",
          sourceUrl: `https://mubi.com/search?query=${encodeURIComponent(filmRes.title)}`,
          priceCents: filmRes.priceCents,
        },
        runnerUpCandidates: [],
      };
    }
  }

  // Wine & Beverages
  if (/\b(?:wine|cuvée|domaine|chateau|château|pinot|cabernet|syrah|chardonnay)\b/i.test(lower)) {
    const wineRes = resolveWineQuery(trimmed);
    return {
      title: wineRes.title,
      summary: wineRes.summary,
      heroImageUrl:
        "https://images.unsplash.com/photo-1510812431401-41d2bd2722f3?auto=format&fit=crop&w=600&q=80",
      coreType: "PRODUCT",
      typePath: "/product/beverage/wine",
      canonicalExternalId: wineRes.canonicalExternalId,
      canonicalUrl: wineRes.canonicalUrl,
      brandOrCreator: wineRes.brandOrProducer,
      priceCents: wineRes.priceCents,
      coreStructuredData: wineRes.coreStructuredData,
      primarySource: {
        sellerName: "Wine.com",
        sourceUrl: `https://www.wine.com/search/${encodeURIComponent(wineRes.title)}`,
        priceCents: wineRes.priceCents,
      },
      runnerUpCandidates: [],
    };
  }

  // High-confidence POI / City+Venue fallback (e.g. "Mimar Granada" when Wikidata has no entry)
  if (!(options?.detectedType === "PLACE" || hasVenueWords(trimmed))) {
    const placeFallback = await resolvePlace(trimmed, {
      fetchFn,
      locationHint: fallbackLocationHint,
      requireHighConfidencePoi: true,
    });
    if (placeFallback) {
      return buildPlaceEnrichmentPayload(placeFallback, trimmed, null, []);
    }
  }

  // High-confidence Book + Author fallback (e.g. "Plomo Jose Luis Sastre", "Plomo by Jose Luis Sastre")
  const fallbackBook = await resolveBook(trimmed, {
    fetchFn,
    requireStrongMatch: true,
  });
  if (fallbackBook) {
    return {
      title: fallbackBook.title,
      summary: fallbackBook.summary,
      heroImageUrl: fallbackBook.coverUrl,
      coreType: "BOOK",
      typePath: "/product/book",
      canonicalExternalId: fallbackBook.canonicalExternalId,
      canonicalUrl: fallbackBook.canonicalUrl,
      brandOrCreator: fallbackBook.author,
      priceCents: fallbackBook.priceCents,
      coreStructuredData: fallbackBook.coreStructuredData,
      primarySource: {
        sellerName: "Bookshop.org",
        sourceUrl: `https://bookshop.org/search?keywords=${encodeURIComponent(fallbackBook.title)}`,
        priceCents: fallbackBook.priceCents,
      },
      runnerUpCandidates: [],
    };
  }

  // 6. General Fallback
  return {
    title: trimmed.charAt(0).toUpperCase() + trimmed.slice(1),
    summary: `Curated item: ${trimmed}`,
    coreType: options?.detectedType || "PRODUCT",
    typePath: "/product/generic",
    canonicalUrl: `https://duckduckgo.com/?q=${encodeURIComponent(trimmed)}`,
    coreStructuredData: { query: trimmed },
    priceCents: 2900,
    runnerUpCandidates: [],
  };
}
