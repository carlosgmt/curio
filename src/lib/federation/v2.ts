import type Database from "better-sqlite3";
import {
  isHardSealed,
  projectItemForPublic,
  type PublicItemProjection,
} from "@/db/v2/visibility";
import type { CollectionWithSections } from "@/lib/v2/collections/service";

export interface V2PublicOwnerInfo {
  id?: string;
  username: string;
  displayName?: string | null;
  avatarUrl?: string | null;
}

function cleanUndefined<T extends Record<string, unknown>>(obj: T): T {
  const result: Record<string, unknown> = {};
  for (const [key, val] of Object.entries(obj)) {
    if (val === undefined || val === null) continue;
    if (typeof val === "object" && !Array.isArray(val)) {
      const sub = cleanUndefined(val as Record<string, unknown>);
      if (Object.keys(sub).length > 0) result[key] = sub;
    } else {
      result[key] = val;
    }
  }
  return result as T;
}

function escapeXml(unsafe: string): string {
  return unsafe
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function escapeHtml(unsafe: string): string {
  return unsafe
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function formatRfc822Date(dateStr?: string | null): string {
  if (!dateStr) return new Date().toUTCString();
  const date = new Date(dateStr);
  return Number.isNaN(date.getTime()) ? new Date().toUTCString() : date.toUTCString();
}

function resolvePublicEntryProjection(
  db: Database.Database,
  entry: CollectionWithSections["sections"][number]["items"][number]
): PublicItemProjection | null {
  if (entry.publicItem) return entry.publicItem;
  if (!entry.item || isHardSealed(entry.item)) return null;
  return projectItemForPublic(db, entry.item, entry.membership?.curatorNote ?? null);
}

/**
 * Generates Schema.org JSON-LD exclusively from allowlisted PublicItemProjection fields.
 * Never reads price_paid_cents, personal_notes, warranty_until, location_label, or private URLs.
 */
export function generateV2ItemJsonLd(
  publicItem: PublicItemProjection | null | undefined,
  owner?: V2PublicOwnerInfo | null,
  cardUrl?: string
): Record<string, unknown> | null {
  if (!publicItem) return null;

  const facets = publicItem.facets ?? {};
  const creatorObj = owner
    ? { "@type": "Person", name: owner.displayName || owner.username }
    : undefined;
  const itemUrl = publicItem.canonicalUrl || cardUrl || undefined;

  if (publicItem.kind === "book") {
    const author =
      (typeof facets.author === "string" && facets.author) ||
      publicItem.brandOrCreator ||
      undefined;
    return cleanUndefined({
      "@context": "https://schema.org",
      "@type": "Book",
      name: publicItem.title,
      author: author ? { "@type": "Person", name: author } : undefined,
      isbn:
        (typeof facets.isbn13 === "string" && facets.isbn13) ||
        (typeof facets.isbn10 === "string" && facets.isbn10) ||
        undefined,
      publisher:
        typeof facets.publisher === "string" && facets.publisher
          ? { "@type": "Organization", name: facets.publisher }
          : undefined,
      inLanguage:
        (typeof facets.language === "string" && facets.language) || "en",
      numberOfPages:
        typeof facets.pageCount === "number" ? facets.pageCount : undefined,
      description: publicItem.summary || undefined,
      image: publicItem.heroImageUrl || undefined,
      url: itemUrl,
      creator: creatorObj,
    });
  }

  if (publicItem.kind === "film") {
    const director =
      (typeof facets.director === "string" && facets.director) ||
      publicItem.brandOrCreator ||
      undefined;
    const yearStr = publicItem.year ? String(publicItem.year) : undefined;
    const aggregateRating =
      publicItem.rating !== null
        ? {
            "@type": "AggregateRating",
            ratingValue: publicItem.rating,
            bestRating: "10",
            worstRating: "1",
          }
        : undefined;
    return cleanUndefined({
      "@context": "https://schema.org",
      "@type": "Movie",
      name: publicItem.title,
      director: director ? { "@type": "Person", name: director } : undefined,
      datePublished: yearStr,
      aggregateRating,
      duration:
        typeof facets.runtimeMin === "number"
          ? `PT${facets.runtimeMin}M`
          : typeof facets.runtimeMinutes === "number"
          ? `PT${facets.runtimeMinutes}M`
          : undefined,
      description: publicItem.summary || undefined,
      image: publicItem.heroImageUrl || undefined,
      url: itemUrl,
      creator: creatorObj,
    });
  }

  if (publicItem.kind === "music") {
    const artist =
      (typeof facets.artist === "string" && facets.artist) ||
      publicItem.brandOrCreator ||
      undefined;
    const musicType =
      facets.musicType === "track" || publicItem.subtype === "track"
        ? "track"
        : facets.musicType === "playlist" || publicItem.subtype === "playlist"
        ? "playlist"
        : "album";
    const rawTracks = Array.isArray(facets.tracklist)
      ? facets.tracklist
      : Array.isArray(facets.tracks)
      ? facets.tracks
      : [];
    const tracks = rawTracks
      .map((t, idx) => {
        if (typeof t === "string") {
          return { "@type": "MusicRecording", name: t, position: idx + 1 };
        }
        if (t && typeof t === "object" && typeof (t as { title?: unknown }).title === "string") {
          const obj = t as { title: string; durationSec?: number; position?: number };
          return cleanUndefined({
            "@type": "MusicRecording",
            name: obj.title,
            position: obj.position ?? idx + 1,
            duration: typeof obj.durationSec === "number" ? `PT${Math.round(obj.durationSec)}S` : undefined,
          });
        }
        return null;
      })
      .filter(Boolean);

    if (musicType === "track") {
      return cleanUndefined({
        "@context": "https://schema.org",
        "@type": "MusicRecording",
        name: publicItem.title,
        byArtist: artist ? { "@type": "MusicGroup", name: artist } : undefined,
        isrcCode: typeof facets.isrc === "string" ? facets.isrc : undefined,
        duration:
          typeof facets.durationSec === "number"
            ? `PT${Math.round(facets.durationSec)}S`
            : undefined,
        datePublished: publicItem.year ? String(publicItem.year) : undefined,
        description: publicItem.summary || undefined,
        image: publicItem.heroImageUrl || undefined,
        url: itemUrl,
        creator: creatorObj,
      });
    }

    if (musicType === "playlist") {
      return cleanUndefined({
        "@context": "https://schema.org",
        "@type": "MusicPlaylist",
        name: publicItem.title,
        numTracks:
          typeof facets.trackCount === "number"
            ? facets.trackCount
            : tracks.length > 0
            ? tracks.length
            : undefined,
        track: tracks.length > 0 ? tracks : undefined,
        description: publicItem.summary || undefined,
        image: publicItem.heroImageUrl || undefined,
        url: typeof facets.externalPlaylistUrl === "string" ? facets.externalPlaylistUrl : itemUrl,
        creator: creatorObj,
      });
    }

    return cleanUndefined({
      "@context": "https://schema.org",
      "@type": "MusicAlbum",
      name: publicItem.title,
      byArtist: artist ? { "@type": "MusicGroup", name: artist } : undefined,
      albumReleaseType: "https://schema.org/AlbumRelease",
      track: tracks.length > 0 ? tracks : undefined,
      datePublished: publicItem.year ? String(publicItem.year) : undefined,
      description: publicItem.summary || undefined,
      image: publicItem.heroImageUrl || undefined,
      url: itemUrl,
      creator: creatorObj,
    });
  }

  if (publicItem.kind === "creator") {
    return cleanUndefined({
      "@context": "https://schema.org",
      "@type": "Person",
      name: publicItem.title,
      jobTitle: typeof facets.role === "string" ? facets.role : publicItem.subtype || undefined,
      nationality: typeof facets.nationality === "string" ? facets.nationality : undefined,
      sameAs: typeof facets.websiteUrl === "string" ? facets.websiteUrl : undefined,
      description: publicItem.summary || undefined,
      image: publicItem.heroImageUrl || undefined,
      url: itemUrl,
    });
  }

  if (publicItem.kind === "artwork") {
    return cleanUndefined({
      "@context": "https://schema.org",
      "@type": "VisualArtwork",
      name: publicItem.title,
      creator: publicItem.brandOrCreator
        ? { "@type": "Person", name: publicItem.brandOrCreator }
        : creatorObj,
      artMedium: typeof facets.medium === "string" ? facets.medium : undefined,
      artform: publicItem.subtype || undefined,
      dateCreated:
        typeof facets.yearCreated === "string"
          ? facets.yearCreated
          : publicItem.year
          ? String(publicItem.year)
          : undefined,
      description: publicItem.summary || undefined,
      image: publicItem.heroImageUrl || undefined,
      url: itemUrl,
    });
  }

  if (publicItem.kind === "recipe") {
    const ingredients = Array.isArray(facets.ingredients)
      ? facets.ingredients
          .map((ing) => {
            if (typeof ing === "string") return ing;
            if (ing && typeof ing === "object") {
              const obj = ing as Record<string, unknown>;
              return [obj.amount ?? obj.quantity, obj.unit, obj.item ?? obj.name]
                .filter(Boolean)
                .join(" ");
            }
            return "";
          })
          .filter(Boolean)
      : undefined;
    const rawDirs = Array.isArray(facets.directions) ? facets.directions : [];
    const recipeInstructions = rawDirs
      .map((step, idx) =>
        typeof step === "string"
          ? { "@type": "HowToStep", position: idx + 1, text: step }
          : null
      )
      .filter(Boolean);
    return cleanUndefined({
      "@context": "https://schema.org",
      "@type": "Recipe",
      name: publicItem.title,
      recipeIngredient: ingredients && ingredients.length > 0 ? ingredients : undefined,
      recipeInstructions:
        recipeInstructions.length > 0 ? recipeInstructions : undefined,
      prepTime:
        typeof facets.prepTimeMinutes === "number"
          ? `PT${facets.prepTimeMinutes}M`
          : undefined,
      cookTime:
        typeof facets.cookTimeMinutes === "number"
          ? `PT${facets.cookTimeMinutes}M`
          : undefined,
      recipeYield:
        typeof facets.yieldServings === "number"
          ? `${facets.yieldServings} servings`
          : undefined,
      recipeCuisine:
        typeof facets.cuisine === "string" ? facets.cuisine : undefined,
      description: publicItem.summary || undefined,
      image: publicItem.heroImageUrl || undefined,
      url: itemUrl,
      creator: creatorObj,
    });
  }

  if (publicItem.kind === "place") {
    const geo =
      typeof facets.lat === "number" && typeof facets.lng === "number"
        ? { "@type": "GeoCoordinates", latitude: facets.lat, longitude: facets.lng }
        : undefined;
    const addressParts = [
      typeof facets.address === "string" ? facets.address : null,
      typeof facets.city === "string" ? facets.city : null,
      typeof facets.country === "string" ? facets.country : null,
    ].filter(Boolean);
    return cleanUndefined({
      "@context": "https://schema.org",
      "@type": "Place",
      name: publicItem.title,
      geo,
      address:
        addressParts.length > 0
          ? { "@type": "PostalAddress", streetAddress: addressParts.join(", ") }
          : undefined,
      description: publicItem.summary || undefined,
      image: publicItem.heroImageUrl || undefined,
      url: itemUrl,
      creator: creatorObj,
    });
  }

  if (publicItem.kind === "software" || publicItem.kind === "game") {
    return cleanUndefined({
      "@context": "https://schema.org",
      "@type": "SoftwareApplication",
      name: publicItem.title,
      applicationCategory:
        publicItem.kind === "game" ? "GameApplication" : "SoftwareApplication",
      operatingSystem:
        typeof facets.platform === "string" ? facets.platform : undefined,
      publisher: publicItem.brandOrCreator
        ? { "@type": "Organization", name: publicItem.brandOrCreator }
        : undefined,
      description: publicItem.summary || undefined,
      image: publicItem.heroImageUrl || undefined,
      url: itemUrl,
      creator: creatorObj,
    });
  }

  if (publicItem.kind === "media_clip" || publicItem.kind === "note") {
    return cleanUndefined({
      "@context": "https://schema.org",
      "@type": "CreativeWork",
      name: publicItem.title,
      author: publicItem.brandOrCreator
        ? { "@type": "Person", name: publicItem.brandOrCreator }
        : undefined,
      description: publicItem.summary || undefined,
      image: publicItem.heroImageUrl || undefined,
      url: itemUrl,
      creator: creatorObj,
    });
  }

  if (publicItem.kind === "wine") {
    const winery =
      (typeof facets.winery === "string" && facets.winery) ||
      publicItem.brandOrCreator ||
      undefined;
    const preferredOffer =
      publicItem.offers.find((o) => o.isPreferred) ?? publicItem.offers[0] ?? null;
    const offers = preferredOffer
      ? cleanUndefined({
          "@type": "Offer",
          price:
            preferredOffer.priceCents != null
              ? (preferredOffer.priceCents / 100).toFixed(2)
              : undefined,
          priceCurrency: preferredOffer.currency || "EUR",
          url: preferredOffer.offerUrl,
          availability: preferredOffer.inStock
            ? "https://schema.org/InStock"
            : "https://schema.org/OutOfStock",
          seller: { "@type": "Organization", name: preferredOffer.merchantName },
        })
      : undefined;
    const additionalProperty = [
      typeof facets.region === "string"
        ? { "@type": "PropertyValue", name: "region", value: facets.region }
        : null,
      typeof facets.appellation === "string"
        ? { "@type": "PropertyValue", name: "appellation", value: facets.appellation }
        : null,
      Array.isArray(facets.varietals) && facets.varietals.length > 0
        ? { "@type": "PropertyValue", name: "varietals", value: facets.varietals.join(", ") }
        : null,
    ].filter(Boolean);

    return cleanUndefined({
      "@context": "https://schema.org",
      "@type": "Product",
      name: publicItem.title,
      category: "Wine",
      brand: winery ? { "@type": "Brand", name: winery } : undefined,
      releaseDate: publicItem.year ? String(publicItem.year) : undefined,
      additionalProperty: additionalProperty.length > 0 ? additionalProperty : undefined,
      offers,
      description: publicItem.summary || undefined,
      image: publicItem.heroImageUrl || undefined,
      url: itemUrl,
      creator: creatorObj,
    });
  }

  // Product / Garment / Outfit / Kit -> Schema.org Product (offers strictly from retail commerce_offers)
  const preferredOffer =
    publicItem.offers.find((o) => o.isPreferred) ?? publicItem.offers[0] ?? null;

  const offers = preferredOffer
    ? cleanUndefined({
        "@type": "Offer",
        price:
          preferredOffer.priceCents != null
            ? (preferredOffer.priceCents / 100).toFixed(2)
            : undefined,
        priceCurrency: preferredOffer.currency || "EUR",
        url: preferredOffer.offerUrl,
        availability: preferredOffer.inStock
          ? "https://schema.org/InStock"
          : "https://schema.org/OutOfStock",
        seller: { "@type": "Organization", name: preferredOffer.merchantName },
      })
    : undefined;

  return cleanUndefined({
    "@context": "https://schema.org",
    "@type": "Product",
    name: publicItem.title,
    category: publicItem.subtype || publicItem.primaryDomain || publicItem.kind,
    brand: publicItem.brandOrCreator
      ? { "@type": "Brand", name: publicItem.brandOrCreator }
      : undefined,
    model: publicItem.model || undefined,
    offers,
    description: publicItem.summary || undefined,
    image: publicItem.heroImageUrl || undefined,
    url: itemUrl,
    creator: creatorObj,
  });
}

export function generateV2CollectionJsonLd(
  db: Database.Database,
  data: CollectionWithSections | null | undefined,
  baseUrl: string = ""
): Record<string, unknown> | null {
  if (!data || data.collection.visibility === "PRIVATE") return null;

  const projectedItems: Array<{
    publicItem: PublicItemProjection;
    curatorNote: string | null;
  }> = [];
  for (const section of data.sections) {
    for (const entry of section.items) {
      const pub = resolvePublicEntryProjection(db, entry);
      if (!pub) continue;
      projectedItems.push({
        publicItem: pub,
        curatorNote: entry.membership?.curatorNote ?? pub.curatorNote ?? null,
      });
    }
  }

  const elements = projectedItems.map(({ publicItem }, index) => {
    const cardUrl = `${baseUrl}/card/${publicItem.id}`;
    const nested = generateV2ItemJsonLd(publicItem, null, cardUrl);
    return cleanUndefined({
      "@type": "ListItem",
      position: index + 1,
      name: publicItem.title,
      url: cardUrl,
      item: nested || undefined,
    });
  });

  return cleanUndefined({
    "@context": "https://schema.org",
    "@type": "CollectionPage",
    name: data.collection.title,
    description: data.collection.description || undefined,
    url: `${baseUrl}/list/${data.collection.slug}`,
    author: data.owner
      ? {
          "@type": "Person",
          name: data.owner.displayName || data.owner.username,
          identifier: data.owner.id,
        }
      : undefined,
    mainEntity: {
      "@type": "ItemList",
      name: data.collection.title,
      numberOfItems: elements.length,
      itemListOrder: "https://schema.org/ItemListOrderAscending",
      itemListElement: elements,
    },
  });
}

export function generateV2RssFeed(
  db: Database.Database,
  data: CollectionWithSections,
  baseUrl: string = "https://curio.app"
): string {
  const cleanBase = baseUrl.replace(/\/+$/, "");
  const slug = data.collection.slug || data.collection.id;
  const boardUrl = `${cleanBase}/list/${slug}`;
  const feedUrl = `${cleanBase}/api/v1/lists/${slug}/feed.rss`;
  const lastBuildDate = formatRfc822Date(
    data.collection.updated_at || data.collection.created_at
  );

  const xmlItems: string[] = [];
  for (const section of data.sections) {
    for (const entry of section.items) {
      const pub = resolvePublicEntryProjection(db, entry);
      if (!pub) continue;
      const cardUrl = `${cleanBase}/card/${pub.id}`;
      const desc = entry.membership?.curatorNote || pub.summary || pub.title;
      const pubDate = formatRfc822Date(
        entry.membership?.addedAt || entry.item?.created_at || data.collection.created_at
      );

      let enclosureTag = "";
      let mediaTag = "";
      if (pub.heroImageUrl) {
        const imgUrl = escapeXml(pub.heroImageUrl);
        enclosureTag = `\n      <enclosure url="${imgUrl}" type="image/jpeg" length="0" />`;
        mediaTag = `\n      <media:content url="${imgUrl}" medium="image" />`;
      }

      xmlItems.push(`    <item>
      <title>${escapeXml(pub.title)}</title>
      <link>${escapeXml(cardUrl)}</link>
      <guid isPermaLink="true">${escapeXml(cardUrl)}</guid>
      <pubDate>${pubDate}</pubDate>
      <description><![CDATA[${desc}]]></description>${enclosureTag}${mediaTag}
    </item>`);
    }
  }

  const authorTag = data.owner
    ? `\n    <managingEditor>${escapeXml(data.owner.username)}@curio.app (${escapeXml(
        data.owner.displayName || data.owner.username
      )})</managingEditor>`
    : "";

  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom" xmlns:media="http://search.yahoo.com/mrss/">
  <channel>
    <title>${escapeXml(data.collection.title)}</title>
    <link>${escapeXml(boardUrl)}</link>
    <atom:link href="${escapeXml(feedUrl)}" rel="self" type="application/rss+xml" />
    <description>${escapeXml(
      data.collection.description || `${data.collection.title} — Curated collection on Curio`
    )}</description>
    <language>en-us</language>
    <lastBuildDate>${lastBuildDate}</lastBuildDate>${authorTag}
${xmlItems.join("\n")}
  </channel>
</rss>`;
}

export function generateV2ActivityPubCollection(
  db: Database.Database,
  data: CollectionWithSections,
  baseUrl: string = "https://curio.app"
): Record<string, unknown> {
  const cleanBase = baseUrl.replace(/\/+$/, "");
  const slug = data.collection.slug || data.collection.id;
  const collectionId = `${cleanBase}/api/v1/federation/lists/${slug}`;
  const actor = data.owner ? `${cleanBase}/@${data.owner.username}` : cleanBase;

  const orderedItems: Array<Record<string, unknown>> = [];
  for (const section of data.sections) {
    for (const entry of section.items) {
      const pub = resolvePublicEntryProjection(db, entry);
      if (!pub) continue;
      const cardUrl = `${cleanBase}/card/${pub.id}`;
      const published =
        entry.membership?.addedAt ||
        entry.item?.created_at ||
        data.collection.created_at ||
        new Date().toISOString();
      const noteText = entry.membership?.curatorNote || pub.summary || pub.title;
      const attachment = pub.heroImageUrl
        ? [{ type: "Image", url: pub.heroImageUrl, mediaType: "image/jpeg" }]
        : undefined;

      orderedItems.push({
        id: `${cardUrl}#activity`,
        type: "Create",
        actor,
        published,
        to: ["https://www.w3.org/ns/activitystreams#Public"],
        object: {
          id: cardUrl,
          type: "Note",
          name: pub.title,
          summary: entry.membership?.curatorNote || undefined,
          content: `<p>${escapeHtml(noteText)}</p>`,
          url: cardUrl,
          published,
          attributedTo: actor,
          ...(attachment ? { attachment } : {}),
        },
      });
    }
  }

  return {
    "@context": "https://www.w3.org/ns/activitystreams",
    id: collectionId,
    type: "OrderedCollection",
    name: data.collection.title,
    summary: data.collection.description || undefined,
    url: `${cleanBase}/list/${slug}`,
    attributedTo: actor,
    totalItems: orderedItems.length,
    orderedItems,
  };
}
