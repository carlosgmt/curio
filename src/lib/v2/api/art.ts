import crypto from "crypto";
import type Database from "better-sqlite3";
import { z } from "zod";
import {
  CONSUMPTION_STATES,
  ITEM_STANCES,
  OWNER_SCOPES,
  validateFacetsForKind,
  type PrivateState,
} from "@/db/v2/facets";
import type { V2ItemRow } from "@/db/v2/visibility";
import {
  addItemToCollection,
  createCollection,
  refreshOwnerCollectionCounts,
} from "@/lib/v2/collections/service";
import { upsertIdentifiers } from "@/lib/v2/ingest/resolver";
import {
  archiveItem,
  createItem,
  getItemDetails,
  updateItem,
  type V2ItemDetails,
} from "@/lib/v2/items/service";
import { toLegacyCardProjectionFromDetails } from "@/lib/v2/projection/legacyCard";
import {
  createOrPromoteOwnedItemWithPurchaseHub,
  promoteExistingOwnedItemToPurchaseHub,
  pushItemEditToPurchaseHub,
  type PurchaseHubPushOptions,
} from "@/lib/v2/sync/purchaseHub";
import type { CardData } from "@/components/cards/PolymorphicCard";
import type { HandlerResponse } from "./items";

export const ART_COLLECTION_SLUG = "art";

export const ART_FORMATS = [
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
] as const;
export type ArtFormat = (typeof ART_FORMATS)[number];

export interface ArtPieceView {
  id: string;
  title: string;
  artist: string | null;
  subtype: string | null;
  stance: string;
  consumptionState: string | null;
  yearCreated: string | null;
  year: number | null;
  artFormat: ArtFormat | null;
  medium: string | null;
  dimensionsCm: string | null;
  movement: string | null;
  collectionOrMuseum: string | null;
  accessionNumber: string | null;
  iiifImageUrl: string | null;
  edition: string | null;
  editionSize: number | null;
  signed: boolean | null;
  framed: boolean | null;
  frameDetails: string | null;
  provenance: string | null;
  certificateOfAuthenticity: boolean | null;
  locationLabel: string | null;
  pricePaidCents: number | null;
  pricePaidCurrency: string | null;
  acquiredAt: string | null;
  quantity: number | null;
  customsCostCents: number | null;
  framingCostCents: number | null;
  orderRef: string | null;
  scroogeTxIds: string[];
  personalNotes: string | null;
  canonicalUrl: string | null;
  imageUrl: string | null;
  rating: number | null;
  tags: string[];
  purchaseHubProductId: string | null;
  createdAt: string;
  updatedAt: string;
  card: CardData;
}

export interface ArtStats {
  totalPieces: number;
  ownedCount: number;
  wishlistCount: number;
  likedCount: number;
  framedCount: number;
  unframedOwnedCount: number;
  artistsCount: number;
  missingPhotoCount: number;
}

export type ArtSortMode =
  | "recent"
  | "acquired_desc"
  | "artist_asc"
  | "title_asc"
  | "year_desc";

function safeJsonParse<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function formatToSubtype(format?: string | null): string {
  switch ((format ?? "").toLowerCase()) {
    case "original":
      return "painting";
    case "print":
      return "print";
    case "photography":
      return "photograph";
    case "engraving":
      return "engraving";
    case "sculpture":
      return "sculpture";
    case "textile":
      return "textile";
    case "poster":
      return "poster";
    case "drawing":
      return "drawing";
    case "architecture":
      return "architecture";
    default:
      return "print";
  }
}

function parseYearNumber(raw: string | number | null | undefined): number | null {
  if (typeof raw === "number" && Number.isFinite(raw)) return Math.round(raw);
  if (typeof raw !== "string") return null;
  const m = raw.match(/\b(1\d{3}|20\d{2})\b/);
  return m ? Number(m[1]) : null;
}

export function isSafeRemoteImageUrl(raw: string): boolean {
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    return false;
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return false;
  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (!host || host === "localhost" || host.endsWith(".local") || host.endsWith(".internal")) {
    return false;
  }
  if (host === "::1" || host.startsWith("fe80:") || host.startsWith("fc") || host.startsWith("fd")) {
    return false;
  }
  const ipv4 = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4) {
    const [a, b] = [Number(ipv4[1]), Number(ipv4[2])];
    if (a === 0 || a === 10 || a === 127) return false;
    if (a === 169 && b === 254) return false;
    if (a === 172 && b >= 16 && b <= 31) return false;
    if (a === 192 && b === 168) return false;
    if (a === 100 && b >= 64 && b <= 127) return false;
  }
  return true;
}

export function ensureArtCollection(db: Database.Database, ownerId: string): string {
  const existing = db
    .prepare(`SELECT id FROM collections WHERE owner_id = ? AND slug = ? LIMIT 1`)
    .get(ownerId, ART_COLLECTION_SLUG) as { id: string } | undefined;
  if (existing) return existing.id;

  const col = createCollection(db, ownerId, {
    title: "Art Pieces",
    slug: ART_COLLECTION_SLUG,
    description: "Owned art and prints, wishlist pieces, and visual references.",
    defaultLayout: "grid",
    visibility: "PRIVATE",
    querySpec: {
      kinds: ["artwork"],
      excludeSubtypes: ["architecture"],
      sortBy: "created_desc",
    },
  });
  return col.id;
}

export function projectArtPieceView(details: V2ItemDetails): ArtPieceView {
  const { item, tags, observations, identifiers } = details;
  const facets = safeJsonParse<Record<string, unknown>>(item.facets_json, {});
  const privateState = safeJsonParse<Record<string, unknown>>(item.private_state_json, {});
  const card = toLegacyCardProjectionFromDetails(details);

  const phIdFromObs = observations.find(
    (o) => o.source_system === "purchase_hub" && o.external_id && o.deleted_upstream_at === null
  )?.external_id;
  const phIdFromIdent = identifiers.find((i) => i.namespace === "purchase_hub")?.value;

  const artFormatRaw = typeof facets.artFormat === "string" ? facets.artFormat : null;
  const artFormat =
    artFormatRaw && (ART_FORMATS as readonly string[]).includes(artFormatRaw)
      ? (artFormatRaw as ArtFormat)
      : null;

  return {
    id: item.id,
    title: item.title,
    artist: item.brand_or_creator ?? null,
    subtype: item.subtype ?? null,
    stance: item.stance,
    consumptionState: item.consumption_state ?? null,
    yearCreated: typeof facets.yearCreated === "string" ? facets.yearCreated : item.year ? String(item.year) : null,
    year: item.year ?? parseYearNumber(typeof facets.yearCreated === "string" ? facets.yearCreated : null),
    artFormat,
    medium: typeof facets.medium === "string" ? facets.medium : null,
    dimensionsCm: typeof facets.dimensionsCm === "string" ? facets.dimensionsCm : null,
    movement: typeof facets.movement === "string" ? facets.movement : null,
    collectionOrMuseum: typeof facets.collectionOrMuseum === "string" ? facets.collectionOrMuseum : null,
    accessionNumber: typeof facets.accessionNumber === "string" ? facets.accessionNumber : null,
    iiifImageUrl: typeof facets.iiifImageUrl === "string" ? facets.iiifImageUrl : null,
    edition: typeof facets.edition === "string" ? facets.edition : null,
    editionSize: typeof facets.editionSize === "number" ? facets.editionSize : null,
    signed: typeof facets.signed === "boolean" ? facets.signed : null,
    framed: typeof facets.framed === "boolean" ? facets.framed : null,
    frameDetails: typeof facets.frameDetails === "string" ? facets.frameDetails : null,
    provenance: typeof facets.provenance === "string" ? facets.provenance : null,
    certificateOfAuthenticity:
      typeof facets.certificateOfAuthenticity === "boolean" ? facets.certificateOfAuthenticity : null,
    locationLabel: item.location_label ?? null,
    pricePaidCents: item.price_paid_cents ?? null,
    pricePaidCurrency: item.price_paid_currency ?? null,
    acquiredAt: item.acquired_at ?? null,
    quantity: typeof privateState.quantity === "number" ? privateState.quantity : null,
    customsCostCents: typeof privateState.customsCostCents === "number" ? privateState.customsCostCents : null,
    framingCostCents: typeof privateState.framingCostCents === "number" ? privateState.framingCostCents : null,
    orderRef: typeof privateState.orderRef === "string" ? privateState.orderRef : null,
    scroogeTxIds: Array.isArray(privateState.scroogeTxIds)
      ? privateState.scroogeTxIds.map(String).filter(Boolean)
      : [],
    personalNotes: item.personal_notes ?? null,
    canonicalUrl: item.canonical_url ?? null,
    imageUrl: item.hero_image_url ?? null,
    rating: item.rating ?? null,
    tags: tags.map((t) => t.tag),
    purchaseHubProductId: phIdFromObs ?? phIdFromIdent ?? null,
    createdAt: item.created_at,
    updatedAt: item.updated_at,
    card,
  };
}

function computeArtStats(pieces: ArtPieceView[]): ArtStats {
  const artists = new Set<string>();
  let ownedCount = 0;
  let wishlistCount = 0;
  let likedCount = 0;
  let framedCount = 0;
  let unframedOwnedCount = 0;
  let missingPhotoCount = 0;

  for (const p of pieces) {
    if (p.artist && p.artist.trim()) artists.add(p.artist.trim().toLowerCase());
    if (p.stance === "owned") {
      ownedCount++;
      if (p.framed === true) framedCount++;
      else unframedOwnedCount++;
    } else if (p.stance === "wishlist") {
      wishlistCount++;
      if (p.framed === true) framedCount++;
    } else {
      likedCount++;
      if (p.framed === true) framedCount++;
    }
    if (!p.imageUrl && !p.iiifImageUrl) missingPhotoCount++;
  }

  return {
    totalPieces: pieces.length,
    ownedCount,
    wishlistCount,
    likedCount,
    framedCount,
    unframedOwnedCount,
    artistsCount: artists.size,
    missingPhotoCount,
  };
}

export function compareArtPieces(a: ArtPieceView, b: ArtPieceView, sort: ArtSortMode): number {
  if (sort === "acquired_desc") {
    const da = a.acquiredAt ?? "";
    const db = b.acquiredAt ?? "";
    if (da !== db) return db.localeCompare(da);
    return b.createdAt.localeCompare(a.createdAt);
  }
  if (sort === "artist_asc") {
    const aa = (a.artist ?? "zzz").toLowerCase();
    const ab = (b.artist ?? "zzz").toLowerCase();
    if (aa !== ab) return aa.localeCompare(ab);
    return a.title.localeCompare(b.title);
  }
  if (sort === "title_asc") {
    return a.title.localeCompare(b.title);
  }
  if (sort === "year_desc") {
    const ya = a.year ?? -9999;
    const yb = b.year ?? -9999;
    if (ya !== yb) return yb - ya;
    return a.title.localeCompare(b.title);
  }
  return b.createdAt.localeCompare(a.createdAt);
}

export interface ListArtQuery {
  q?: string | null;
  stance?: string | null;
  format?: string | null;
  framed?: string | null;
  artist?: string | null;
  room?: string | null;
  includeArchitecture?: boolean;
  sort?: string | null;
  limit?: number | null;
}

export function handleListArtPieces(
  db: Database.Database,
  ownerId: string,
  query: ListArtQuery = {}
): HandlerResponse {
  const includeArch = Boolean(query.includeArchitecture);
  const rows = db
    .prepare(
      includeArch
        ? `SELECT id FROM items WHERE owner_id = ? AND kind = 'artwork' AND archived_at IS NULL ORDER BY created_at DESC`
        : `SELECT id FROM items WHERE owner_id = ? AND kind = 'artwork' AND (subtype IS NULL OR subtype != 'architecture') AND archived_at IS NULL ORDER BY created_at DESC`
    )
    .all(ownerId) as Array<{ id: string }>;

  const allPieces: ArtPieceView[] = [];
  for (const r of rows) {
    const details = getItemDetails(db, r.id);
    if (details) {
      allPieces.push(projectArtPieceView(details));
    }
  }

  const stats = computeArtStats(allPieces);
  const artistsSet = new Set<string>();
  const formatsSet = new Set<string>();
  const mediumsSet = new Set<string>();
  const roomsSet = new Set<string>();
  for (const p of allPieces) {
    if (p.artist) artistsSet.add(p.artist);
    if (p.artFormat) formatsSet.add(p.artFormat);
    if (p.medium) mediumsSet.add(p.medium);
    if (p.locationLabel) roomsSet.add(p.locationLabel);
  }

  let filtered = allPieces;
  const stance = (query.stance ?? "all").toLowerCase().trim();
  if (stance === "owned") filtered = filtered.filter((p) => p.stance === "owned");
  else if (stance === "wishlist") filtered = filtered.filter((p) => p.stance === "wishlist");
  else if (stance === "liked" || stance === "saved_ref") {
    filtered = filtered.filter((p) => p.stance !== "owned" && p.stance !== "wishlist");
  }

  const fmt = (query.format ?? "all").toLowerCase().trim();
  if (fmt && fmt !== "all") {
    filtered = filtered.filter(
      (p) => (p.artFormat ?? "").toLowerCase() === fmt || (p.subtype ?? "").toLowerCase() === fmt
    );
  }

  const framed = (query.framed ?? "all").toLowerCase().trim();
  if (framed === "framed") filtered = filtered.filter((p) => p.framed === true);
  else if (framed === "unframed") filtered = filtered.filter((p) => p.framed !== true);

  const artist = (query.artist ?? "all").trim();
  if (artist && artist.toLowerCase() !== "all") {
    const low = artist.toLowerCase();
    filtered = filtered.filter((p) => (p.artist ?? "").toLowerCase() === low);
  }

  const room = (query.room ?? "all").trim();
  if (room && room.toLowerCase() !== "all") {
    const low = room.toLowerCase();
    filtered = filtered.filter((p) => (p.locationLabel ?? "").toLowerCase() === low);
  }

  const q = (query.q ?? "").trim().toLowerCase();
  if (q) {
    filtered = filtered.filter((p) => {
      const hay = [
        p.title,
        p.artist,
        p.medium,
        p.movement,
        p.provenance,
        p.collectionOrMuseum,
        p.locationLabel,
        p.edition,
        p.frameDetails,
        p.personalNotes,
        p.tags.join(" "),
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return hay.includes(q);
    });
  }

  const sortRaw = (query.sort ?? "recent").toLowerCase().trim();
  const sortMode: ArtSortMode =
    sortRaw === "acquired_desc" ||
    sortRaw === "artist_asc" ||
    sortRaw === "title_asc" ||
    sortRaw === "year_desc"
      ? sortRaw
      : "recent";

  filtered = [...filtered].sort((a, b) => compareArtPieces(a, b, sortMode));
  if (typeof query.limit === "number" && Number.isFinite(query.limit) && query.limit > 0) {
    filtered = filtered.slice(0, Math.min(Math.round(query.limit), 500));
  }

  return {
    status: 200,
    body: {
      pieces: filtered,
      stats,
      facetsOptions: {
        artists: Array.from(artistsSet).sort((a, b) => a.localeCompare(b)),
        formats: Array.from(formatsSet).sort((a, b) => a.localeCompare(b)),
        mediums: Array.from(mediumsSet).sort((a, b) => a.localeCompare(b)),
        rooms: Array.from(roomsSet).sort((a, b) => a.localeCompare(b)),
      },
    },
  };
}

export function handleGetArtPiece(
  db: Database.Database,
  ownerId: string,
  itemId: string
): HandlerResponse {
  const details = getItemDetails(db, itemId);
  if (!details || details.item.owner_id !== ownerId || details.item.kind !== "artwork" || details.item.archived_at) {
    return { status: 404, body: { error: "Art piece not found" } };
  }
  return { status: 200, body: { piece: projectArtPieceView(details) } };
}

const createArtSchema = z.object({
  title: z.string().min(1).max(300),
  artist: z.string().max(200).optional().nullable(),
  subtype: z.string().max(64).optional().nullable(),
  stance: z.enum(ITEM_STANCES).optional(),
  consumptionState: z.enum(CONSUMPTION_STATES).optional().nullable(),
  ownerScope: z.enum(OWNER_SCOPES).optional(),
  yearCreated: z.union([z.string(), z.number()]).optional().nullable(),
  artFormat: z.enum(ART_FORMATS).optional().nullable(),
  medium: z.string().max(200).optional().nullable(),
  dimensionsCm: z.string().max(120).optional().nullable(),
  movement: z.string().max(120).optional().nullable(),
  collectionOrMuseum: z.string().max(200).optional().nullable(),
  accessionNumber: z.string().max(120).optional().nullable(),
  iiifImageUrl: z.string().max(1000).optional().nullable(),
  edition: z.string().max(120).optional().nullable(),
  editionSize: z.number().int().positive().optional().nullable(),
  signed: z.boolean().optional().nullable(),
  framed: z.boolean().optional().nullable(),
  frameDetails: z.string().max(240).optional().nullable(),
  provenance: z.string().max(240).optional().nullable(),
  certificateOfAuthenticity: z.boolean().optional().nullable(),
  locationLabel: z.string().max(200).optional().nullable(),
  pricePaidCents: z.number().int().nonnegative().optional().nullable(),
  pricePaidCurrency: z.string().max(10).optional().nullable(),
  acquiredAt: z.string().max(40).optional().nullable(),
  personalNotes: z.string().max(4000).optional().nullable(),
  heroImageUrl: z.string().max(1500).optional().nullable(),
  canonicalUrl: z.string().max(1500).optional().nullable(),
  tags: z.array(z.string()).optional(),
  rating: z.number().min(0).max(10).optional().nullable(),
  metObjectId: z.string().max(64).optional().nullable(),
  aicId: z.string().max(64).optional().nullable(),
  wikidataQid: z.string().max(64).optional().nullable(),
  pushToPurchaseHub: z.boolean().optional(),
  privateState: z
    .object({
      quantity: z.number().int().positive().optional(),
      customsCostCents: z.number().int().nonnegative().optional(),
      framingCostCents: z.number().int().nonnegative().optional(),
      orderRef: z.string().max(120).optional(),
      scroogeTxIds: z.array(z.string()).optional(),
      retailerPurchasedFrom: z.string().max(200).optional(),
    })
    .optional(),
});

const updateArtSchema = createArtSchema.partial();

function buildArtworkFacetsFromInput(input: z.infer<typeof updateArtSchema>): Record<string, unknown> {
  const raw: Record<string, unknown> = {};
  if (input.yearCreated !== undefined && input.yearCreated !== null && String(input.yearCreated).trim()) {
    raw.yearCreated = String(input.yearCreated).trim();
  }
  if (input.artFormat) raw.artFormat = input.artFormat;
  if (input.medium !== undefined && input.medium !== null && input.medium.trim()) raw.medium = input.medium.trim();
  if (input.dimensionsCm !== undefined && input.dimensionsCm !== null && input.dimensionsCm.trim()) {
    raw.dimensionsCm = input.dimensionsCm.trim();
  }
  if (input.movement !== undefined && input.movement !== null && input.movement.trim()) {
    raw.movement = input.movement.trim();
  }
  if (input.collectionOrMuseum !== undefined && input.collectionOrMuseum !== null && input.collectionOrMuseum.trim()) {
    raw.collectionOrMuseum = input.collectionOrMuseum.trim();
  }
  if (input.accessionNumber !== undefined && input.accessionNumber !== null && input.accessionNumber.trim()) {
    raw.accessionNumber = input.accessionNumber.trim();
  }
  if (input.iiifImageUrl !== undefined && input.iiifImageUrl !== null && input.iiifImageUrl.trim()) {
    raw.iiifImageUrl = input.iiifImageUrl.trim();
  }
  if (input.edition !== undefined && input.edition !== null && input.edition.trim()) {
    raw.edition = input.edition.trim();
  }
  if (typeof input.editionSize === "number") raw.editionSize = input.editionSize;
  if (typeof input.signed === "boolean") raw.signed = input.signed;
  if (typeof input.framed === "boolean") raw.framed = input.framed;
  if (input.frameDetails !== undefined && input.frameDetails !== null && input.frameDetails.trim()) {
    raw.frameDetails = input.frameDetails.trim();
  }
  if (input.provenance !== undefined && input.provenance !== null && input.provenance.trim()) {
    raw.provenance = input.provenance.trim();
  }
  if (typeof input.certificateOfAuthenticity === "boolean") {
    raw.certificateOfAuthenticity = input.certificateOfAuthenticity;
  }
  return validateFacetsForKind("artwork", raw);
}

export async function handleCreateArtPiece(
  db: Database.Database,
  ownerId: string,
  body: unknown,
  opts?: PurchaseHubPushOptions
): Promise<HandlerResponse> {
  const parsed = createArtSchema.safeParse(body);
  if (!parsed.success) {
    return {
      status: 400,
      body: { error: "Invalid art piece payload", details: parsed.error.flatten() },
    };
  }
  const input = parsed.data;
  const stance = input.stance ?? "saved_ref";
  const facets = buildArtworkFacetsFromInput(input);
  const year = parseYearNumber(input.yearCreated);
  const subtype = input.subtype?.trim() || formatToSubtype(input.artFormat);

  const identifiers: Array<{ namespace: string; value: string; confidence?: number }> = [];
  if (input.metObjectId) identifiers.push({ namespace: "met_object_id", value: input.metObjectId, confidence: 0.95 });
  if (input.aicId) identifiers.push({ namespace: "aic_id", value: input.aicId, confidence: 0.95 });
  if (input.wikidataQid && /^Q\d+$/i.test(input.wikidataQid)) {
    identifiers.push({ namespace: "wikidata_qid", value: input.wikidataQid.toUpperCase(), confidence: 0.9 });
  }

  const privateState: PrivateState = {
    ...(input.privateState?.quantity !== undefined ? { quantity: input.privateState.quantity } : {}),
    ...(input.privateState?.customsCostCents !== undefined ? { customsCostCents: input.privateState.customsCostCents } : {}),
    ...(input.privateState?.framingCostCents !== undefined ? { framingCostCents: input.privateState.framingCostCents } : {}),
    ...(input.privateState?.orderRef ? { orderRef: input.privateState.orderRef } : {}),
    ...(input.privateState?.scroogeTxIds?.length ? { scroogeTxIds: input.privateState.scroogeTxIds } : {}),
    ...(input.privateState?.retailerPurchasedFrom
      ? { retailerPurchasedFrom: input.privateState.retailerPurchasedFrom }
      : input.provenance
      ? { retailerPurchasedFrom: input.provenance }
      : {}),
  };

  const createInput = {
    ownerId,
    kind: "artwork" as const,
    subtype,
    silhouette: "art_frame",
    title: input.title.trim(),
    brandOrCreator: input.artist?.trim() || null,
    year,
    primaryDomain: "design",
    domains: ["design"],
    heroImageUrl: input.heroImageUrl?.trim() || null,
    canonicalUrl: input.canonicalUrl?.trim() || null,
    stance,
    consumptionState: input.consumptionState ?? null,
    ownerScope: input.ownerScope ?? "home",
    locationLabel: input.locationLabel?.trim() || null,
    pricePaidCents: input.pricePaidCents ?? null,
    pricePaidCurrency: input.pricePaidCents != null ? (input.pricePaidCurrency?.trim() || "EUR") : null,
    acquiredAt: input.acquiredAt?.trim() || null,
    personalNotes: input.personalNotes?.trim() || null,
    rating: input.rating ?? null,
    facets,
    privateState,
    tags: input.tags ?? [],
    identifiers,
    observation: {
      sourceSystem: "manual",
      ingestionChannel: "manual_form" as const,
      sourceRole: stance === "owned" ? ("authoritative_ownership" as const) : ("manual_record" as const),
    },
  };

  const shouldPush = stance === "owned" && input.pushToPurchaseHub !== false;
  let details: V2ItemDetails;
  let purchaseHubProductId: string | null = null;
  let queuedRetry = false;

  if (shouldPush) {
    const res = await createOrPromoteOwnedItemWithPurchaseHub(db, createInput, opts);
    details = res.details;
    purchaseHubProductId = res.purchaseHubProductId;
    queuedRetry = res.queuedRetry;
  } else {
    details = createItem(db, createInput);
  }

  const colId = ensureArtCollection(db, ownerId);
  addItemToCollection(db, colId, details.item.id);
  refreshOwnerCollectionCounts(db, ownerId);

  return {
    status: 201,
    body: {
      piece: projectArtPieceView(getItemDetails(db, details.item.id)!),
      purchaseHubProductId,
      queuedRetry,
    },
  };
}

export async function handleUpdateArtPiece(
  db: Database.Database,
  ownerId: string,
  itemId: string,
  body: unknown,
  opts?: PurchaseHubPushOptions
): Promise<HandlerResponse> {
  const existing = getItemDetails(db, itemId);
  if (!existing || existing.item.owner_id !== ownerId || existing.item.kind !== "artwork" || existing.item.archived_at) {
    return { status: 404, body: { error: "Art piece not found" } };
  }
  const parsed = updateArtSchema.safeParse(body);
  if (!parsed.success) {
    return {
      status: 400,
      body: { error: "Invalid art update payload", details: parsed.error.flatten() },
    };
  }
  const input = parsed.data;
  const facetsPatch = buildArtworkFacetsFromInput(input);

  const privateStatePatch: Partial<PrivateState> = {};
  if (input.privateState) {
    if (input.privateState.quantity !== undefined) privateStatePatch.quantity = input.privateState.quantity;
    if (input.privateState.customsCostCents !== undefined) privateStatePatch.customsCostCents = input.privateState.customsCostCents;
    if (input.privateState.framingCostCents !== undefined) privateStatePatch.framingCostCents = input.privateState.framingCostCents;
    if (input.privateState.orderRef !== undefined) privateStatePatch.orderRef = input.privateState.orderRef;
    if (input.privateState.scroogeTxIds !== undefined) privateStatePatch.scroogeTxIds = input.privateState.scroogeTxIds;
    if (input.privateState.retailerPurchasedFrom !== undefined) {
      privateStatePatch.retailerPurchasedFrom = input.privateState.retailerPurchasedFrom;
    }
  }

  const nextSubtype =
    input.subtype !== undefined
      ? input.subtype?.trim() || null
      : input.artFormat
      ? formatToSubtype(input.artFormat)
      : undefined;

  updateItem(db, itemId, ownerId, {
    ...(input.title !== undefined ? { title: input.title.trim() } : {}),
    ...(input.artist !== undefined ? { brandOrCreator: input.artist?.trim() || null } : {}),
    ...(nextSubtype !== undefined ? { subtype: nextSubtype } : {}),
    ...(input.stance !== undefined ? { stance: input.stance } : {}),
    ...(input.consumptionState !== undefined ? { consumptionState: input.consumptionState } : {}),
    ...(input.ownerScope !== undefined ? { ownerScope: input.ownerScope } : {}),
    ...(input.yearCreated !== undefined ? { year: parseYearNumber(input.yearCreated) } : {}),
    ...(input.locationLabel !== undefined ? { locationLabel: input.locationLabel?.trim() || null } : {}),
    ...(input.pricePaidCents !== undefined ? { pricePaidCents: input.pricePaidCents } : {}),
    ...(input.pricePaidCurrency !== undefined ? { pricePaidCurrency: input.pricePaidCurrency?.trim() || null } : {}),
    ...(input.acquiredAt !== undefined ? { acquiredAt: input.acquiredAt?.trim() || null } : {}),
    ...(input.personalNotes !== undefined ? { personalNotes: input.personalNotes?.trim() || null } : {}),
    ...(input.heroImageUrl !== undefined ? { heroImageUrl: input.heroImageUrl?.trim() || null } : {}),
    ...(input.canonicalUrl !== undefined ? { canonicalUrl: input.canonicalUrl?.trim() || null } : {}),
    ...(input.rating !== undefined ? { rating: input.rating } : {}),
    ...(input.tags !== undefined ? { tags: input.tags } : {}),
    ...(Object.keys(facetsPatch).length > 0 ? { facetsPatch } : {}),
    ...(Object.keys(privateStatePatch).length > 0 ? { privateStatePatch } : {}),
  });

  if (input.metObjectId || input.aicId || (input.wikidataQid && /^Q\d+$/i.test(input.wikidataQid))) {
    const obsId = existing.observations[0]?.id ?? null;
    upsertIdentifiers(db, {
      ownerId,
      itemId,
      observationId: obsId,
      identifiers: [
        ...(input.metObjectId ? [{ namespace: "met_object_id", value: input.metObjectId, confidence: 0.95 }] : []),
        ...(input.aicId ? [{ namespace: "aic_id", value: input.aicId, confidence: 0.95 }] : []),
        ...(input.wikidataQid && /^Q\d+$/i.test(input.wikidataQid)
          ? [{ namespace: "wikidata_qid", value: input.wikidataQid.toUpperCase(), confidence: 0.9 }]
          : []),
      ],
    });
  }

  let purchaseHubProductId: string | null = null;
  const becameOwned = input.stance === "owned" && existing.item.stance !== "owned";
  if (becameOwned && input.pushToPurchaseHub !== false) {
    const promoted = await promoteExistingOwnedItemToPurchaseHub(db, itemId, opts);
    purchaseHubProductId = promoted.purchaseHubProductId;
  } else if (
    input.title !== undefined ||
    input.artist !== undefined ||
    input.locationLabel !== undefined ||
    input.personalNotes !== undefined ||
    input.stance !== undefined
  ) {
    await pushItemEditToPurchaseHub(
      db,
      itemId,
      {
        ...(input.title !== undefined ? { title: input.title.trim() } : {}),
        ...(input.artist !== undefined ? { brandOrCreator: input.artist?.trim() || null } : {}),
        ...(input.locationLabel !== undefined ? { locationLabel: input.locationLabel?.trim() || null } : {}),
        ...(input.personalNotes !== undefined ? { notes: input.personalNotes?.trim() || null } : {}),
        ...(input.stance !== undefined ? { stance: input.stance } : {}),
      },
      opts
    );
  }

  refreshOwnerCollectionCounts(db, ownerId);
  const updated = getItemDetails(db, itemId)!;
  return {
    status: 200,
    body: {
      piece: projectArtPieceView(updated),
      ...(purchaseHubProductId ? { purchaseHubProductId } : {}),
    },
  };
}

export function handleDeleteArtPiece(
  db: Database.Database,
  ownerId: string,
  itemId: string
): HandlerResponse {
  const existing = getItemDetails(db, itemId);
  if (!existing || existing.item.owner_id !== ownerId || existing.item.kind !== "artwork") {
    return { status: 404, body: { error: "Art piece not found" } };
  }
  archiveItem(db, itemId, ownerId);
  refreshOwnerCollectionCounts(db, ownerId);
  return { status: 200, body: { archived: true, id: itemId } };
}
