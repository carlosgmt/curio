import type Database from "better-sqlite3";
import type { entitySources, globalEntities, listItems, smartLists, userSaves } from "@/db";
import type { UserAffiliateTags } from "@/lib/commerce/affiliate";
import {
  computeLibraryStats,
  normalizeDateString,
  type BookFormat,
  type BookOriginSource,
  type BookSource,
  type LibraryBookView,
  type ReadingStatus,
} from "@/lib/books/library";
import { sanitizeGoodreadsNote } from "@/lib/books/identity";
import {
  computeCinemaStats,
  type CinemaStats,
  type FilmOriginSource,
  type FilmView,
  type WatchStatus,
} from "@/lib/cinema/library";
import type {
  BoardChildSummary,
  BoardTreeNode,
  ListItemCardData,
  ListWithSections,
  SectionGroup,
} from "@/lib/lists/service";
import type { SaveDetails } from "@/lib/saves/service";
import type { CollectionQuerySpec } from "@/db/v2/facets";
import { projectItemForPublic, type PublicItemProjection, type V2ItemRow } from "@/db/v2/visibility";
import {
  computeOwnerCollectionCounts,
  getCollectionTree,
  getUserCollections,
  type CollectionCountEntry,
  type CollectionRow,
  type CollectionTreeNode,
  type CollectionWithSections,
} from "@/lib/v2/collections/service";
import { getConnectedItemsMap, type V2EdgeItem } from "@/lib/v2/edges/service";
import type {
  CommerceOfferRow,
  ItemIdentifierRow,
  ItemObservationRow,
  V2ItemDetails,
  V2ItemViewerResult,
} from "@/lib/v2/items/service";
import {
  mapV2EdgeToLegacyConnectedItem,
  toLegacyCardProjectionFromDetails,
  toLegacyCardProjectionFromPublic,
} from "./legacyCard";
import { normalizeItemHeroImageUrl } from "./mediaUrl";

type LegacySave = typeof userSaves.$inferSelect;
type LegacyEntity = typeof globalEntities.$inferSelect;
type LegacySource = typeof entitySources.$inferSelect;
type LegacySmartList = typeof smartLists.$inferSelect;
type LegacyListItem = typeof listItems.$inferSelect;

function safeJsonParse<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function buildLegacySaveAndEntityFromDetails(details: V2ItemDetails): {
  save: LegacySave;
  entity: LegacyEntity;
  sources: LegacySource[];
} {
  const card = toLegacyCardProjectionFromDetails(details);
  const { item } = details;
  const ce = card.entity!;
  const save: LegacySave = {
    id: item.id,
    userId: item.owner_id,
    entityId: item.id,
    customTypeId: null,
    typeId: null,
    typePath: ce.typePath ?? null,
    preferredSourceId: details.offers.find((o) => o.is_preferred === 1)?.id ?? details.offers[0]?.id ?? null,
    isPrivateMemo: card.save.isPrivateMemo,
    wishlist: Boolean(card.save.wishlist),
    privateTitle: null,
    personalNotes: card.save.personalNotes ?? null,
    userCustomValues: card.save.userCustomValues ?? {},
    candidateFallbacks: [],
    autoTags: card.save.autoTags ?? [],
    hasConvertedPurchase: item.stance === "owned",
    enrichmentStatus: "ENRICHED",
    visibility: item.visibility,
    privateEmbedding: null,
    createdAt: item.created_at,
  };

  const entity: LegacyEntity = {
    id: item.id,
    parentEntityId: null,
    canonicalExternalId: null,
    identityFingerprint: null,
    brandOrCreator: item.brand_or_creator,
    typePath: ce.typePath ?? null,
    urlHash: item.id,
    entityKey: `v2:${item.id}`,
    canonicalUrl: item.canonical_url ?? "",
    coreType: ce.coreType,
    title: item.title,
    summary: item.summary,
    heroImageUrl: ce.heroImageUrl ?? normalizeItemHeroImageUrl(item.kind, item.hero_image_url),
    coreStructuredData: ce.coreStructuredData ?? {},
    extendedAttributes: ce.extendedAttributes ?? {},
    ucpSkuId: null,
    priceCents: ce.priceCents ?? null,
    bestPriceCents: ce.priceCents ?? null,
    currency: ce.currency ?? "EUR",
    priceVerifiedAt: null,
    embedding: null,
    createdAt: item.created_at,
    updatedAt: item.updated_at,
  };

  const sources: LegacySource[] = details.offers.map((o) => ({
    id: o.id,
    entityId: item.id,
    sellerName: o.merchant_name,
    sourceUrl: o.offer_url,
    urlHash: o.offer_url_hash,
    priceCents: o.price_cents,
    currency: o.currency,
    affiliateTemplate: o.affiliate_template,
    inStock: o.in_stock === 1,
    createdAt: item.created_at,
    updatedAt: item.updated_at,
  }));

  return { save, entity, sources };
}

function buildLegacySaveAndEntityFromPublic(
  publicItem: PublicItemProjection,
  ownerId: string,
  createdAt?: string
): {
  save: LegacySave;
  entity: LegacyEntity;
  sources: LegacySource[];
} {
  const card = toLegacyCardProjectionFromPublic(publicItem, { createdAt });
  const ts = createdAt ?? new Date(0).toISOString();
  const ce = card.entity!;

  const save: LegacySave = {
    id: publicItem.id,
    userId: ownerId,
    entityId: publicItem.id,
    customTypeId: null,
    typeId: null,
    typePath: ce.typePath ?? null,
    preferredSourceId: card.primarySource?.id ?? null,
    isPrivateMemo: false,
    wishlist: false,
    privateTitle: null,
    personalNotes: null,
    userCustomValues: card.save.userCustomValues ?? {},
    candidateFallbacks: [],
    autoTags: [],
    hasConvertedPurchase: false,
    enrichmentStatus: "ENRICHED",
    visibility: "PUBLIC",
    privateEmbedding: null,
    createdAt: ts,
  };

  const entity: LegacyEntity = {
    id: publicItem.id,
    parentEntityId: null,
    canonicalExternalId: null,
    identityFingerprint: null,
    brandOrCreator: publicItem.brandOrCreator,
    typePath: ce.typePath ?? null,
    urlHash: publicItem.id,
    entityKey: `v2:${publicItem.id}`,
    canonicalUrl: publicItem.canonicalUrl ?? "",
    coreType: ce.coreType,
    title: publicItem.title,
    summary: publicItem.summary,
    heroImageUrl: publicItem.heroImageUrl,
    coreStructuredData: ce.coreStructuredData ?? {},
    extendedAttributes: ce.extendedAttributes ?? {},
    ucpSkuId: null,
    priceCents: ce.priceCents ?? null,
    bestPriceCents: ce.priceCents ?? null,
    currency: ce.currency ?? "EUR",
    priceVerifiedAt: null,
    embedding: null,
    createdAt: ts,
    updatedAt: ts,
  };

  const sources: LegacySource[] = publicItem.offers.map((o) => ({
    id: o.id,
    entityId: publicItem.id,
    sellerName: o.merchantName,
    sourceUrl: o.offerUrl,
    urlHash: o.id,
    priceCents: o.priceCents,
    currency: o.currency,
    affiliateTemplate: null,
    inStock: o.inStock,
    createdAt: ts,
    updatedAt: ts,
  }));

  return { save, entity, sources };
}

export function toLegacySmartList(col: CollectionRow): LegacySmartList {
  return {
    id: col.id,
    userId: col.owner_id,
    parentId: col.parent_id,
    positionIndex: col.position_index,
    title: col.title,
    slug: col.slug,
    description: col.description,
    isPaywalled: col.is_paywalled === 1,
    accessPriceCents: col.access_price_cents,
    autoRules: col.query_spec_json ? safeJsonParse(col.query_spec_json, null) : null,
    externalSyncTarget: col.external_sync_target,
    defaultLayout: col.default_layout,
    visibility: col.visibility,
    createdAt: col.created_at,
  };
}

export function toLegacySaveDetailsFromViewer(
  db: Database.Database,
  view: V2ItemViewerResult
): {
  status: "not_found" | "forbidden" | "ok";
  isOwner: boolean;
  details: SaveDetails | null;
  publicItem: PublicItemProjection | null;
} {
  if (view.status !== "ok") {
    return { status: view.status, isOwner: false, details: null, publicItem: null };
  }

  if (view.isOwner) {
    const { details } = view;
    const { save, entity, sources } = buildLegacySaveAndEntityFromDetails(details);
    const lists = details.collections
      .filter((c) => c.isMember)
      .map((c) => {
        const colRow = db
          .prepare(`SELECT * FROM collections WHERE id = ?`)
          .get(c.id) as CollectionRow | undefined;
        const smartList: LegacySmartList = colRow
          ? toLegacySmartList(colRow)
          : {
              id: c.id,
              userId: details.item.owner_id,
              parentId: c.parentId,
              positionIndex: c.positionIndex,
              title: c.title,
              slug: c.slug,
              description: null,
              isPaywalled: false,
              accessPriceCents: null,
              autoRules: null,
              externalSyncTarget: "NONE",
              defaultLayout: null,
              visibility: c.visibility,
              createdAt: details.item.created_at,
            };
        const listItem: LegacyListItem = {
          id: `${c.id}:${details.item.id}`,
          listId: c.id,
          saveId: details.item.id,
          positionIndex: 0,
          sectionHeader: null,
          curatorNote: null,
          isPinned: false,
          addedAt: details.item.created_at,
        };
        return { ...smartList, listItem };
      });

    // Project publicly allowlisted subset for SEO JSON-LD when item/board is public
    const publicItem =
      details.item.is_encrypted === 0 && details.item.archived_at === null
        ? projectItemForPublic(db, details.item, null)
        : null;

    return {
      status: "ok",
      isOwner: true,
      details: {
        save,
        entity,
        curioType: null,
        connections: details.edges.map(mapV2EdgeToLegacyConnectedItem),
        lists,
        sources,
        owner: details.owner
          ? {
              id: details.owner.id,
              username: details.owner.username,
              displayName: details.owner.displayName,
              affiliateTags: details.owner.affiliateTags as UserAffiliateTags | null,
            }
          : null,
      },
      publicItem,
    };
  }

  const ownerId = view.owner?.id ?? "";
  const { save, entity, sources } = buildLegacySaveAndEntityFromPublic(view.publicItem, ownerId);

  return {
    status: "ok",
    isOwner: false,
    details: {
      save,
      entity,
      curioType: null,
      connections: [],
      lists: [],
      sources,
      owner: view.owner
        ? {
            id: view.owner.id,
            username: view.owner.username,
            displayName: view.owner.displayName,
            affiliateTags: view.owner.affiliateTags as UserAffiliateTags | null,
          }
        : null,
    },
    publicItem: view.publicItem,
  };
}

function projectCollectionEntryToLegacy(
  db: Database.Database,
  entry: CollectionWithSections["sections"][number]["items"][number],
  ownerId: string,
  isOwner: boolean
): ListItemCardData | null {
  const listItemMeta = entry.membership
    ? {
        id: entry.membership.id,
        positionIndex: entry.membership.positionIndex,
        sectionHeader: entry.membership.sectionHeader,
        curatorNote: entry.membership.curatorNote,
        isPinned: entry.membership.isPinned,
        addedAt: entry.membership.addedAt,
      }
    : undefined;

  if (isOwner && entry.item) {
    const item = entry.item;
    const obs = db
      .prepare(`SELECT * FROM item_observations WHERE item_id = ? AND deleted_upstream_at IS NULL`)
      .all(item.id) as ItemObservationRow[];
    const offers = db
      .prepare(`SELECT * FROM commerce_offers WHERE item_id = ? ORDER BY is_preferred DESC`)
      .all(item.id) as CommerceOfferRow[];
    const tags = db
      .prepare(`SELECT tag, origin FROM item_tags WHERE item_id = ?`)
      .all(item.id) as Array<{ tag: string; origin: string }>;

    const details: V2ItemDetails = {
      item,
      domains: [],
      tags,
      observations: obs,
      identifiers: [],
      offers,
      edges: entry.edges,
      collections: [],
      owner: null,
    };
    const { save, entity } = buildLegacySaveAndEntityFromDetails(details);
    return {
      ...(listItemMeta ? { listItem: listItemMeta } : {}),
      save,
      entity,
      connections: entry.edges.map(mapV2EdgeToLegacyConnectedItem),
    };
  }

  if (entry.publicItem) {
    const { save, entity } = buildLegacySaveAndEntityFromPublic(
      entry.publicItem,
      ownerId,
      entry.membership?.addedAt
    );
    return {
      ...(listItemMeta ? { listItem: listItemMeta } : {}),
      save,
      entity,
      connections: entry.edges.map(mapV2EdgeToLegacyConnectedItem),
    };
  }

  return null;
}

export function toLegacyListWithSections(
  db: Database.Database,
  data: CollectionWithSections
): ListWithSections {
  const sections: SectionGroup[] = data.sections.map((sec) => ({
    name: sec.name,
    items: sec.items
      .map((entry) =>
        projectCollectionEntryToLegacy(db, entry, data.collection.owner_id, data.isOwner)
      )
      .filter((x): x is ListItemCardData => x !== null),
  }));

  const children: BoardChildSummary[] = data.children.map((child) => {
    const childSections: SectionGroup[] | undefined = child.sections?.map((sec) => ({
      name: sec.name,
      items: sec.items
        .map((entry) =>
          projectCollectionEntryToLegacy(db, entry, data.collection.owner_id, data.isOwner)
        )
        .filter((x): x is ListItemCardData => x !== null),
    }));
    const childCount = childSections
      ? childSections.reduce((acc, s) => acc + s.items.length, 0)
      : child.cached_item_count;
    return {
      ...toLegacySmartList(child),
      itemCount: childCount,
      ...(childSections ? { sections: childSections } : {}),
    };
  });

  const directItemCount = sections.reduce((acc, s) => acc + s.items.length, 0);
  const uniqueIds = new Set<string>();
  for (const sec of sections) {
    for (const entry of sec.items) {
      uniqueIds.add(entry.save.id);
    }
  }
  for (const child of children) {
    if (child.sections) {
      for (const sec of child.sections) {
        for (const entry of sec.items) {
          uniqueIds.add(entry.save.id);
        }
      }
    }
  }
  const rolledUpItemCount =
    children.length > 0 && uniqueIds.size > 0
      ? uniqueIds.size
      : data.rolledUpItemCount ?? directItemCount;

  return {
    list: toLegacySmartList(data.collection),
    owner: data.owner
      ? {
          id: data.owner.id,
          username: data.owner.username,
          displayName: data.owner.displayName,
          avatarUrl: data.owner.avatarUrl,
          affiliateTags: data.owner.affiliateTags as UserAffiliateTags | null,
        }
      : null,
    itemCount: rolledUpItemCount,
    directItemCount,
    rolledUpItemCount,
    sections,
    ancestors: data.ancestors,
    children,
  } as ListWithSections & { directItemCount: number; rolledUpItemCount: number };
}

export function hydrateV2ItemsAsLegacyCards(
  db: Database.Database,
  itemIds: string[]
) {
  if (itemIds.length === 0) return [];
  const uniqueIds = Array.from(new Set(itemIds));
  const rowById = new Map<string, V2ItemRow>();
  const CHUNK = 400;
  for (let i = 0; i < uniqueIds.length; i += CHUNK) {
    const chunk = uniqueIds.slice(i, i + CHUNK);
    const ph = chunk.map(() => "?").join(",");
    const rows = db
      .prepare(`SELECT * FROM items WHERE id IN (${ph}) AND archived_at IS NULL`)
      .all(...chunk) as V2ItemRow[];
    for (const r of rows) {
      rowById.set(r.id, r);
    }
  }

  const foundIds = Array.from(rowById.keys());
  const { obsByItem, identByItem, tagsByItem, offersByItem, edgesByItem } = batchLoadItemMeta(
    db,
    foundIds
  );

  const cards = [];
  for (const id of itemIds) {
    const item = rowById.get(id);
    if (!item) continue;
    cards.push(
      toLegacyCardProjectionFromDetails({
        item,
        domains: [],
        tags: tagsByItem.get(item.id) ?? [],
        observations: obsByItem.get(item.id) ?? [],
        identifiers: identByItem.get(item.id) ?? [],
        offers: offersByItem.get(item.id) ?? [],
        edges: edgesByItem.get(item.id) ?? [],
        collections: [],
        owner: null,
      })
    );
  }
  return cards;
}

function batchLoadItemMeta(
  db: Database.Database,
  itemIds: string[]
): {
  obsByItem: Map<string, ItemObservationRow[]>;
  identByItem: Map<string, ItemIdentifierRow[]>;
  tagsByItem: Map<string, Array<{ tag: string; origin: string }>>;
  offersByItem: Map<string, CommerceOfferRow[]>;
  edgesByItem: Map<string, V2EdgeItem[]>;
} {
  const obsByItem = new Map<string, ItemObservationRow[]>();
  const identByItem = new Map<string, ItemIdentifierRow[]>();
  const tagsByItem = new Map<string, Array<{ tag: string; origin: string }>>();
  const offersByItem = new Map<string, CommerceOfferRow[]>();

  if (itemIds.length === 0) {
    return { obsByItem, identByItem, tagsByItem, offersByItem, edgesByItem: new Map() };
  }

  const CHUNK = 400;
  for (let i = 0; i < itemIds.length; i += CHUNK) {
    const chunk = itemIds.slice(i, i + CHUNK);
    const ph = chunk.map(() => "?").join(",");

    const obs = db
      .prepare(
        `SELECT * FROM item_observations WHERE item_id IN (${ph}) AND deleted_upstream_at IS NULL`
      )
      .all(...chunk) as ItemObservationRow[];
    for (const o of obs) {
      const list = obsByItem.get(o.item_id) ?? [];
      list.push(o);
      obsByItem.set(o.item_id, list);
    }

    const idents = db
      .prepare(`SELECT id, item_id, namespace, value, is_work_unique, confidence, observation_id FROM item_identifiers WHERE item_id IN (${ph})`)
      .all(...chunk) as Array<ItemIdentifierRow & { item_id: string }>;
    for (const idt of idents) {
      const list = identByItem.get(idt.item_id) ?? [];
      list.push(idt);
      identByItem.set(idt.item_id, list);
    }

    const tags = db
      .prepare(`SELECT item_id, tag, origin FROM item_tags WHERE item_id IN (${ph})`)
      .all(...chunk) as Array<{ item_id: string; tag: string; origin: string }>;
    for (const t of tags) {
      const list = tagsByItem.get(t.item_id) ?? [];
      list.push({ tag: t.tag, origin: t.origin });
      tagsByItem.set(t.item_id, list);
    }

    const offers = db
      .prepare(
        `SELECT * FROM commerce_offers WHERE item_id IN (${ph}) ORDER BY is_preferred DESC`
      )
      .all(...chunk) as CommerceOfferRow[];
    for (const off of offers) {
      const list = offersByItem.get(off.item_id) ?? [];
      list.push(off);
      offersByItem.set(off.item_id, list);
    }
  }

  const edgesByItem = getConnectedItemsMap(db, itemIds, {
    includeAutoCoWear: false,
    includeInferred: true,
  });

  return { obsByItem, identByItem, tagsByItem, offersByItem, edgesByItem };
}

const BOOK_NOISE_TAGS = new Set([
  "book",
  "books",
  "goodreads",
  "read",
  "currently-reading",
  "to-read",
  "reading material",
  "media",
  "[edit]",
  "edit",
]);

export function getV2LibraryBooksPayload(db: Database.Database, ownerId: string) {
  const rows = db
    .prepare(
      `SELECT * FROM items
       WHERE owner_id = ? AND kind = 'book' AND archived_at IS NULL AND is_encrypted = 0
       ORDER BY created_at DESC`
    )
    .all(ownerId) as V2ItemRow[];

  const ids = rows.map((r) => r.id);
  const { obsByItem, identByItem, tagsByItem, offersByItem, edgesByItem } = batchLoadItemMeta(
    db,
    ids
  );

  const books: LibraryBookView[] = rows.map((item) => {
    const facets = safeJsonParse<Record<string, unknown>>(item.facets_json, {});
    const privateState = safeJsonParse<Record<string, unknown>>(item.private_state_json, {});
    const obs = obsByItem.get(item.id) ?? [];
    const idents = identByItem.get(item.id) ?? [];
    const tags = tagsByItem.get(item.id) ?? [];
    const offers = offersByItem.get(item.id) ?? [];
    const edges = edgesByItem.get(item.id) ?? [];

    const isOwned =
      item.stance === "owned" ||
      obs.some((o) => o.source_system === "purchase_hub");
    const hasGoodreads =
      obs.some((o) => o.source_system === "goodreads") ||
      idents.some((id) => id.namespace === "goodreads");

    const sources: BookOriginSource[] = [];
    if (isOwned) sources.push("MY_STUFF");
    if (hasGoodreads) sources.push("GOODREADS");
    if (sources.length === 0) sources.push("MANUAL");

    const readingStatus: ReadingStatus =
      item.consumption_state === "consumed"
        ? "FINISHED"
        : item.consumption_state === "in_progress"
        ? "READING"
        : "WANT_TO_READ";

    const bookSource: BookSource = isOwned
      ? "OWNED"
      : hasGoodreads
      ? "GOODREADS"
      : "READ_ONLINE";

    const rawFormat =
      typeof facets.format === "string" ? facets.format.toUpperCase() : "";
    const format: BookFormat =
      rawFormat === "PHYSICAL" ||
      rawFormat === "KINDLE" ||
      rawFormat === "EBOOK" ||
      rawFormat === "AUDIOBOOK" ||
      rawFormat === "ONLINE"
        ? (rawFormat as BookFormat)
        : isOwned
        ? "PHYSICAL"
        : "ONLINE";

    const isbn =
      (typeof facets.isbn13 === "string" && facets.isbn13) ||
      (typeof facets.isbn10 === "string" && facets.isbn10) ||
      idents.find((i) => i.namespace === "isbn13")?.value ||
      idents.find((i) => i.namespace === "isbn10")?.value ||
      null;

    const goodreadsObs = obs.find((o) => o.source_system === "goodreads");
    const grState = goodreadsObs
      ? safeJsonParse<Record<string, unknown>>(goodreadsObs.source_state_json, {})
      : {};
    const goodreadsShelves = Array.isArray(grState.shelves)
      ? grState.shelves.map((s) => String(s)).filter(Boolean)
      : [];

    const displayTags = Array.from(
      new Set(
        [...goodreadsShelves, ...tags.map((t) => t.tag)].filter((t) => {
          const low = t.trim().toLowerCase();
          return low && !BOOK_NOISE_TAGS.has(low) && !low.startsWith("owner:");
        })
      )
    );

    const card = toLegacyCardProjectionFromDetails({
      item,
      domains: [],
      tags,
      observations: obs,
      identifiers: idents,
      offers,
      edges,
      collections: [],
      owner: null,
    });

    return {
      saveId: item.id,
      entityId: item.id,
      title: item.title,
      author:
        (typeof facets.author === "string" && facets.author) ||
        item.brand_or_creator ||
        "Unknown Author",
      coverUrl: normalizeItemHeroImageUrl(item.kind, item.hero_image_url),
      summary: item.summary,
      isbn,
      pageCount: typeof facets.pageCount === "number" ? facets.pageCount : null,
      publisher: typeof facets.publisher === "string" ? facets.publisher : null,
      year: item.year,
      readingStatus,
      bookSource,
      sources,
      format,
      isOwned,
      rating: item.rating !== null ? Math.round((item.rating / 2) * 2) / 2 : null,
      dateRead: normalizeDateString(item.consumed_at),
      dateAdded: normalizeDateString(item.created_at) || item.created_at.slice(0, 10),
      personalNotes: sanitizeGoodreadsNote(item.personal_notes),
      marginQuotes: Array.isArray(facets.marginQuotes)
        ? facets.marginQuotes
            .map((q) => (typeof q === "string" ? q : typeof q === "object" && q && "text" in q ? String((q as { text: unknown }).text) : ""))
            .filter(Boolean)
        : [],
      tags: displayTags,
      goodreadsShelves,
      goodreadsBookId:
        idents.find((i) => i.namespace === "goodreads")?.value ??
        goodreadsObs?.external_id ??
        null,
      retailer:
        typeof privateState.retailerPurchasedFrom === "string"
          ? privateState.retailerPurchasedFrom
          : null,
      purchaseDate: normalizeDateString(item.acquired_at),
      priceCents: item.price_paid_cents,
      currency: item.price_paid_currency,
      canonicalUrl: item.canonical_url ?? `https://bookshop.org/search?keywords=${encodeURIComponent(item.title)}`,
      createdAt: item.created_at,
      card,
    };
  });

  const stats = computeLibraryStats(books);

  const grConnector = db
    .prepare(
      `SELECT status, account_handle, cursor_json, last_synced_at, last_error
       FROM sync_connectors WHERE owner_id = ? AND source_system = 'goodreads' LIMIT 1`
    )
    .get(ownerId) as
    | {
        status: string;
        account_handle: string | null;
        cursor_json: string;
        last_synced_at: string | null;
        last_error: string | null;
      }
    | undefined;
  const grCursor = grConnector
    ? safeJsonParse<Record<string, unknown>>(grConnector.cursor_json, {})
    : {};
  const grUserId =
    grConnector?.account_handle ||
    (typeof grCursor.goodreadsUserId === "string" && grCursor.goodreadsUserId) ||
    null;

  return {
    success: true,
    schemaVersion: 2 as const,
    books,
    stats,
    duplicateCount: 0,
    goodreadsStatus: {
      configured: Boolean(grUserId),
      goodreadsUserId: grUserId,
      hasCookie: false,
      authStatus: grConnector?.status || "unconfigured",
      lastError: grConnector?.last_error ?? null,
      lastSyncedAt: grConnector?.last_synced_at ?? null,
    },
  };
}

const FILM_NOISE_TAGS = new Set([
  "media",
  "film",
  "films",
  "movie",
  "movies",
  "cinema",
  "letterboxd",
  "filmaffinity",
  "watchlist",
]);

export function getV2CinemaFilmsPayload(db: Database.Database, ownerId: string): {
  success: true;
  schemaVersion: 2;
  films: FilmView[];
  stats: CinemaStats;
  letterboxdStatus: {
    configured: boolean;
    letterboxdUsername: string | null;
    lastSyncedAt: string | null;
    lastError: string | null;
  };
} {
  const rows = db
    .prepare(
      `SELECT * FROM items
       WHERE owner_id = ? AND kind = 'film' AND archived_at IS NULL AND is_encrypted = 0
       ORDER BY created_at DESC`
    )
    .all(ownerId) as V2ItemRow[];

  const ids = rows.map((r) => r.id);
  const { obsByItem, identByItem, tagsByItem, offersByItem, edgesByItem } = batchLoadItemMeta(
    db,
    ids
  );

  const films: FilmView[] = rows.map((item) => {
    const facets = safeJsonParse<Record<string, unknown>>(item.facets_json, {});
    const privateState = safeJsonParse<Record<string, unknown>>(item.private_state_json, {});
    const obs = obsByItem.get(item.id) ?? [];
    const idents = identByItem.get(item.id) ?? [];
    const tags = tagsByItem.get(item.id) ?? [];
    const offers = offersByItem.get(item.id) ?? [];
    const edges = edgesByItem.get(item.id) ?? [];

    const isOwned =
      item.stance === "owned" ||
      obs.some((o) => o.source_system === "purchase_hub");
    const hasLetterboxd =
      obs.some((o) => o.source_system === "letterboxd") ||
      idents.some((i) => i.namespace === "letterboxd");
    const hasFilmaffinity =
      obs.some((o) => o.source_system === "filmaffinity") ||
      idents.some((i) => i.namespace === "filmaffinity");

    const sources: FilmOriginSource[] = [];
    if (isOwned) sources.push("MY_STUFF");
    if (hasLetterboxd) sources.push("LETTERBOXD");
    if (hasFilmaffinity) sources.push("FILMAFFINITY");
    if (sources.length === 0) sources.push("MANUAL");

    const watchStatus: WatchStatus =
      item.consumption_state === "consumed" ? "WATCHED" : "WATCHLIST";

    const lbObs = obs.find((o) => o.source_system === "letterboxd");
    const lbState = lbObs
      ? safeJsonParse<Record<string, unknown>>(lbObs.source_state_json, {})
      : {};
    const letterboxdTags = Array.isArray(lbState.tags)
      ? lbState.tags.map((t) => String(t)).filter(Boolean)
      : [];

    const displayTags = Array.from(
      new Set(
        [...letterboxdTags, ...tags.map((t) => t.tag)].filter((t) => {
          const low = t.trim().toLowerCase();
          return low && !FILM_NOISE_TAGS.has(low) && !low.startsWith("owner:");
        })
      )
    );

    const genres = Array.isArray(facets.genres)
      ? facets.genres.map((g) => String(g).trim()).filter(Boolean)
      : [];

    const card = toLegacyCardProjectionFromDetails({
      item,
      domains: [],
      tags,
      observations: obs,
      identifiers: idents,
      offers,
      edges,
      collections: [],
      owner: null,
    });

    return {
      saveId: item.id,
      entityId: item.id,
      title: item.title,
      director:
        (typeof facets.director === "string" && facets.director) ||
        item.brand_or_creator ||
        "Unknown Director",
      genres,
      posterUrl: normalizeItemHeroImageUrl(item.kind, item.hero_image_url),
      summary: item.summary,
      releaseYear: item.year,
      runtimeMinutes:
        typeof facets.runtimeMin === "number"
          ? facets.runtimeMin
          : typeof facets.runtimeMinutes === "number"
          ? facets.runtimeMinutes
          : null,
      tmdbId: idents.find((i) => i.namespace === "tmdb_movie")?.value ?? null,
      imdbId: idents.find((i) => i.namespace === "imdb")?.value ?? null,
      filmaffinityId: idents.find((i) => i.namespace === "filmaffinity")?.value ?? null,
      watchStatus,
      isOwned,
      sources,
      rating: item.rating !== null ? Math.round((item.rating / 2) * 2) / 2 : null,
      dateWatched: normalizeDateString(item.consumed_at),
      rewatch: (item.consumed_count ?? 0) > 1,
      personalNotes: item.personal_notes,
      tags: displayTags,
      letterboxdTags,
      retailer:
        typeof privateState.retailerPurchasedFrom === "string"
          ? privateState.retailerPurchasedFrom
          : null,
      canonicalUrl:
        item.canonical_url ??
        `https://letterboxd.com/search/${encodeURIComponent(item.title)}/`,
      createdAt: item.created_at,
      card,
    };
  });

  const stats = computeCinemaStats(films);
  const lbConnector = db
    .prepare(
      `SELECT account_handle, cursor_json, last_synced_at, last_error
       FROM sync_connectors WHERE owner_id = ? AND source_system = 'letterboxd' LIMIT 1`
    )
    .get(ownerId) as
    | {
        account_handle: string | null;
        cursor_json: string;
        last_synced_at: string | null;
        last_error: string | null;
      }
    | undefined;
  const lbCursor = lbConnector
    ? safeJsonParse<Record<string, unknown>>(lbConnector.cursor_json, {})
    : {};
  const lbUsername =
    lbConnector?.account_handle ||
    (typeof lbCursor.letterboxdUsername === "string" && lbCursor.letterboxdUsername) ||
    null;

  return {
    success: true,
    schemaVersion: 2,
    films,
    stats,
    letterboxdStatus: {
      configured: Boolean(lbUsername),
      letterboxdUsername: lbUsername,
      lastSyncedAt: lbConnector?.last_synced_at ?? null,
      lastError: lbConnector?.last_error ?? null,
    },
  };
}

export function getV2HomeFeedPayload(
  db: Database.Database,
  ownerId: string,
  searchParams: URLSearchParams
) {
  const cursor = searchParams.get("cursor")?.trim() || null;
  const wishlistOnly = searchParams.get("wishlist") === "true";
  const includeWearLogs =
    wishlistOnly ||
    searchParams.get("includeWearLogs") === "true" ||
    searchParams.get("excludeWearLogs") === "false";
  const excludeCloset =
    !wishlistOnly && searchParams.get("excludeCloset") === "true";
  const excludeMyStuff =
    !wishlistOnly && searchParams.get("excludeMyStuff") === "true";
  const rawLimit = parseInt(searchParams.get("limit") || "50", 10);
  const limit = Math.max(1, Math.min(Number.isNaN(rawLimit) ? 50 : rawLimit, 200));

  const counts = db
    .prepare(
      `SELECT
         count(*) AS vaultTotalCount,
         coalesce(sum(CASE WHEN stance = 'wishlist' THEN 1 ELSE 0 END), 0) AS wishlistCount,
         coalesce(sum(CASE WHEN kind = 'outfit' THEN 1 ELSE 0 END), 0) AS wearLogCount,
         coalesce(sum(CASE WHEN kind IN ('garment', 'outfit') THEN 1 ELSE 0 END), 0) AS closetCount,
         coalesce(sum(CASE WHEN stance = 'owned' AND kind NOT IN ('garment', 'outfit', 'recipe') THEN 1 ELSE 0 END), 0) AS myStuffCount
       FROM items
       WHERE owner_id = ? AND archived_at IS NULL AND is_encrypted = 0`
    )
    .get(ownerId) as {
    vaultTotalCount: number;
    wishlistCount: number;
    wearLogCount: number;
    closetCount: number;
    myStuffCount: number;
  };

  const baseClauses = ["owner_id = ?", "archived_at IS NULL", "is_encrypted = 0"];
  const baseArgs: unknown[] = [ownerId];

  if (wishlistOnly) {
    baseClauses.push(`stance = 'wishlist'`);
  } else {
    if (!includeWearLogs) {
      baseClauses.push(`kind != 'outfit'`);
    }
    if (excludeCloset) {
      baseClauses.push(`kind NOT IN ('garment', 'outfit')`);
    }
    if (excludeMyStuff) {
      baseClauses.push(`NOT (stance = 'owned' AND kind NOT IN ('garment', 'outfit', 'recipe'))`);
    }
  }

  const totalCountRow = db
    .prepare(`SELECT count(*) AS total FROM items WHERE ${baseClauses.join(" AND ")}`)
    .get(...baseArgs) as { total: number };

  const queryClauses = [...baseClauses];
  const queryArgs = [...baseArgs];

  if (cursor) {
    const cursorRow = db
      .prepare(
        `SELECT id, created_at FROM items
         WHERE id = ? AND owner_id = ? AND archived_at IS NULL
         LIMIT 1`
      )
      .get(cursor, ownerId) as { id: string; created_at: string } | undefined;

    if (cursorRow) {
      queryClauses.push(`(created_at < ? OR (created_at = ? AND id < ?))`);
      queryArgs.push(cursorRow.created_at, cursorRow.created_at, cursorRow.id);
    } else if (/^\d{4}-\d{2}-\d{2}/.test(cursor)) {
      queryClauses.push(`created_at < ?`);
      queryArgs.push(cursor);
    }
  }

  const rows = db
    .prepare(
      `SELECT * FROM items
       WHERE ${queryClauses.join(" AND ")}
       ORDER BY created_at DESC, id DESC
       LIMIT ?`
    )
    .all(...queryArgs, limit + 1) as V2ItemRow[];

  let nextCursor: string | null = null;
  if (rows.length > limit) {
    rows.pop();
    nextCursor = rows[rows.length - 1]?.id ?? null;
  }

  const ids = rows.map((r) => r.id);
  const { obsByItem, identByItem, tagsByItem, offersByItem, edgesByItem } = batchLoadItemMeta(
    db,
    ids
  );

  const saves = rows.map((item) =>
    toLegacyCardProjectionFromDetails({
      item,
      domains: [],
      tags: tagsByItem.get(item.id) ?? [],
      observations: obsByItem.get(item.id) ?? [],
      identifiers: identByItem.get(item.id) ?? [],
      offers: offersByItem.get(item.id) ?? [],
      edges: edgesByItem.get(item.id) ?? [],
      collections: [],
      owner: null,
    })
  );

  return {
    success: true,
    schemaVersion: 2 as const,
    saves,
    nextCursor,
    totalCount: totalCountRow.total,
    vaultTotalCount: counts.vaultTotalCount,
    wishlistCount: counts.wishlistCount,
    wearLogCount: counts.wearLogCount,
    closetCount: counts.closetCount,
    myStuffCount: counts.myStuffCount,
  };
}

export function getV2UserListsAsLegacy(
  db: Database.Database,
  ownerId: string,
  opts?: { rootOnly?: boolean; parentId?: string | null }
): Array<
  LegacySmartList & {
    itemCount: number;
    directItemCount: number;
    rolledUpItemCount: number;
    isPinned: boolean;
  }
> {
  const countsMap = computeOwnerCollectionCounts(db, ownerId);
  const cols = getUserCollections(db, ownerId).filter((c) => {
    if (opts?.rootOnly) return c.parent_id === null;
    if (opts?.parentId !== undefined) return c.parent_id === opts.parentId;
    return true;
  });
  return cols.map((c) => {
    const counts = countsMap.get(c.id);
    const directItemCount = counts?.directItemCount ?? c.cached_item_count;
    const rolledUpItemCount = counts?.rolledUpItemCount ?? directItemCount;
    return {
      ...toLegacySmartList(c),
      itemCount: rolledUpItemCount,
      directItemCount,
      rolledUpItemCount,
      isPinned: c.is_pinned === 1,
    };
  });
}

function mapTreeNodeToLegacy(
  node: CollectionTreeNode,
  countsMap: Map<string, CollectionCountEntry>
): BoardTreeNode & {
  directItemCount: number;
  rolledUpItemCount: number;
  isPinned: boolean;
} {
  const counts = countsMap.get(node.id);
  const directItemCount = counts?.directItemCount ?? node.cached_item_count;
  const rolledUpItemCount = counts?.rolledUpItemCount ?? directItemCount;
  return {
    ...toLegacySmartList(node),
    itemCount: rolledUpItemCount,
    directItemCount,
    rolledUpItemCount,
    isPinned: node.is_pinned === 1,
    children: node.children.map((child) => mapTreeNodeToLegacy(child, countsMap)),
  };
}

export function getV2BoardTreeAsLegacy(
  db: Database.Database,
  ownerId: string
): BoardTreeNode[] {
  const countsMap = computeOwnerCollectionCounts(db, ownerId);
  return getCollectionTree(db, ownerId).map((node) => mapTreeNodeToLegacy(node, countsMap));
}

export function legacyAutoRulesToQuerySpec(
  autoRules:
    | {
        coreType?: string;
        typePathPrefix?: string;
        tagsInclude?: string[];
        maxPriceCents?: number;
      }
    | null
    | undefined
): CollectionQuerySpec | null {
  if (!autoRules) return null;
  const spec: CollectionQuerySpec = {};
  const p = (autoRules.typePathPrefix || "").toLowerCase();
  const c = (autoRules.coreType || "").toUpperCase();
  if (p.startsWith("/media/film")) spec.kinds = ["film"];
  else if (p.startsWith("/media/music")) spec.kinds = ["music"];
  else if (p.startsWith("/media/videogame")) spec.kinds = ["game"];
  else if (p.startsWith("/product/book") || c === "BOOK") spec.kinds = ["book"];
  else if (p.startsWith("/product/garment")) spec.kinds = ["garment"];
  else if (p.startsWith("/style/outfit")) spec.kinds = ["outfit"];
  else if (p.startsWith("/culinary") || c === "CULINARY") spec.kinds = ["recipe"];
  else if (p.startsWith("/place") || c === "PLACE") spec.kinds = ["place"];
  else if (p.startsWith("/product") || c === "PRODUCT") spec.kinds = ["product"];
  else if (c === "MEDIA") spec.kinds = ["film", "music", "game"];

  if (autoRules.tagsInclude && autoRules.tagsInclude.length > 0) {
    spec.tagsAny = autoRules.tagsInclude;
  }
  if (typeof autoRules.maxPriceCents === "number" && autoRules.maxPriceCents >= 0) {
    spec.maxPriceCents = Math.round(autoRules.maxPriceCents);
  }
  return Object.keys(spec).length > 0 ? spec : null;
}
