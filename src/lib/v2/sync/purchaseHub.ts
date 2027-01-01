import type Database from "better-sqlite3";
import crypto from "crypto";
import type { ItemKind, OwnerScope } from "@/db/v2/facets";
import type { V2ItemRow } from "@/db/v2/visibility";
import {
  createItem,
  getItemDetails,
  type CreateV2ItemInput,
  type V2ItemDetails,
} from "@/lib/v2/items/service";
import {
  isPrivateUrl,
  normalizePublicUrl,
  upsertIdentifiers,
  upsertObservation,
} from "@/lib/v2/ingest/resolver";
import type { V2SyncRecord } from "./engine";
import { extractWineFromClip, isWineHost } from "@/lib/enrichment/providers/wines";
import { extractDesignFromClip, isDesignHost } from "@/lib/enrichment/providers/design";
import { extractSoftwareFromClip, isSoftwareHost } from "@/lib/enrichment/providers/software";

export interface PurchaseHubRawItem {
  product_id: string;
  canonical_name: string;
  brand?: string | null;
  model_number?: string | null;
  category?: string | null;
  item_kind?: string | null;
  owner_scope?: string | null;
  ownership_status?: string | null;
  collections?: string[] | null;
  tags?: string[] | null;
  location?: string | null;
  manual_url?: string | null;
  has_manual?: boolean;
  image_url?: string | null;
  image_filename?: string | null;
  source_url?: string | null;
  first_bought?: string | null;
  last_bought?: string | null;
  native_currency?: string | null;
  latest_unit_price?: number | null;
  total_spent?: number | null;
  total_spent_eur?: number | null;
  warranty_until?: string | null;
  retailers?: string | null;
  notes?: string | null;
  total_qty?: number | null;
  closet_exported?: boolean;
  updated_at?: string | null;
}

export type SyncFetchFn = typeof fetch;

export function getPurchaseHubApiBaseUrl(): string {
  return (process.env.PURCHASE_HUB_API_URL || "http://127.0.0.1:8760").replace(/\/+$/, "");
}

function resolvePurchaseHubTransport(opts?: PurchaseHubPushOptions): {
  fetchFn: SyncFetchFn;
  baseUrl: string;
} {
  if (
    (process.env.VITEST || process.env.NODE_ENV === "test") &&
    !opts?.fetchFn &&
    !opts?.baseUrl
  ) {
    throw new Error(
      "Purchase Hub outbound HTTP disabled during test runs without explicit fetchFn/baseUrl"
    );
  }
  return {
    fetchFn: opts?.fetchFn ?? fetch,
    baseUrl: (opts?.baseUrl ?? getPurchaseHubApiBaseUrl()).replace(/\/+$/, ""),
  };
}

function mapOwnerScope(raw: string | null | undefined): OwnerScope {
  const s = (raw ?? "personal").toLowerCase().trim();
  if (s === "home") return "home";
  if (s === "elena" || s === "matilda" || s === "family") return "family";
  if (s === "shared") return "shared";
  return "personal";
}

function toPurchaseHubOwnerScope(scope: OwnerScope): "home" | "personal" {
  return scope === "personal" ? "personal" : "home";
}

export function computeCanonicalWineKey(
  winery: string | null | undefined,
  title: string,
  vintage: number | null | undefined
): string {
  const norm = (s: string | null | undefined) =>
    (s ?? "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase();

  const normWinery = norm(winery).trim();
  const normTitle = norm(title).trim();
  const combined =
    normWinery && !normTitle.includes(normWinery)
      ? `${normWinery} ${normTitle}`
      : normTitle || normWinery;

  const cleaned = combined
    .replace(
      /\b(?:75\s*cl|750\s*ml|0\.75\s*l|150\s*cl|1500\s*ml|1\.5\s*l|50\s*cl|500\s*ml|0\.5\s*l|37\.?5\s*cl|375\s*ml|magnum)\b/g,
      " "
    )
    .replace(/\b(?:docg|doc|dop|aoc|aop|igp|igt|vino|wein|vin|bottle|flasche|bouteille|botella)\b/g, " ")
    .replace(/\b(?:19|20)\d{2}\b/g, " ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

  const seen = new Set<string>();
  const tokens: string[] = [];
  for (const tok of cleaned.split(/\s+/)) {
    if (!tok || seen.has(tok)) continue;
    seen.add(tok);
    tokens.push(tok);
  }
  return `${tokens.join(" ")}|${vintage ?? "nv"}`;
}

function mapPurchaseHubCategory(kind: ItemKind, subtype?: string | null, domain?: string | null): string {
  if (kind === "wine") return "Wine";
  if (kind === "artwork") return "Art";
  if (kind === "book" || kind === "film" || kind === "music" || kind === "game") return "Books & Media";
  if (domain === "cycling" || subtype === "bicycle" || subtype === "cycling_accessory") {
    return "Sports & Outdoors";
  }
  if (subtype === "electronics" || subtype === "audio") return "Electronics";
  if (subtype === "furniture") return "Furniture";
  if (subtype === "appliance") return "Appliances";
  if (subtype === "tool") return "Tools & DIY";
  if (subtype === "toy") return "Baby & Kids";
  if (subtype === "home") return "Home & Kitchen";
  return "Other";
}

export function mapPurchaseHubItemToV2Record(raw: PurchaseHubRawItem): V2SyncRecord {
  const catLower = (raw.category ?? "Other").trim().toLowerCase();
  const isApparel = Boolean(raw.closet_exported) || catLower === "apparel";
  const tags = Array.isArray(raw.tags)
    ? raw.tags.map((t) => t.trim()).filter((t) => t && !t.toLowerCase().startsWith("owner:"))
    : [];
  const textProbe = `${raw.canonical_name} ${raw.brand ?? ""} ${tags.join(" ")}`.toLowerCase();

  let kind: ItemKind = "product";
  let subtype: string | null = null;
  let silhouette = "product_card";
  let primaryDomain: string | null = null;
  let year: number | null = null;
  let facets: Record<string, unknown> = {};

  const isWineAccessory = /\b(glass|glasses|gläser|copa|copas|decanter|opener|corkscrew|sacacorchos|rack|cooler|stopper|aerator)\b/i.test(
    raw.canonical_name ?? ""
  );
  const isGenericOrFoodCategory =
    catLower === "" ||
    catLower === "other" ||
    catLower === "food & drink" ||
    catLower === "food and drink" ||
    catLower === "groceries" ||
    catLower === "beverages" ||
    catLower === "drinks" ||
    catLower === "wine & spirits" ||
    catLower === "wine and spirits";
  const isWineReceipt =
    catLower === "wine" ||
    (isGenericOrFoodCategory &&
      !isWineAccessory &&
      (/\b(provini|m[oö]venpick wein|mondovino|coop mondovino|vinoselecci[oó]n|vilaviniteca|vila viniteca|uvinum|lavinia|dec[aá]ntalo|bodeboca|vinello|weinco|vinoteca|flaschenpost|baur au lac vins|bindella|vergani|schuler|wyhus|landolt|manor wein|club del gourmet|denner wein|denner wine|vivino|wine)\b/.test(
        (raw.retailers ?? "").toLowerCase()
      ) ||
        (raw.source_url ? isWineHost(raw.source_url) : false)));

  const isFrameOnly =
    /\b(?:bilderrahmen|picture frames?|photo frames?|marco(?:s)? foto|hovsta frame|lerboda frame|magnetic photo frames?|whiteboard|bed frame|wardrobe frame|frame bag)\b/i.test(
      raw.canonical_name ?? ""
    );
  const isArtReceipt =
    !isFrameOnly &&
    (catLower === "art" ||
      (isGenericOrFoodCategory &&
        (/\b(project\.?roots|alarcon[_ ]criado|alarcón criado|fifty dots|desenio|juniqe|posterlounge|kuriosis|artfinder|saatchi|yellowkorner|avantarte|lumas|artsy|1art1)\b/i.test(
          raw.retailers ?? ""
        ) ||
          /\b(?:art print|fine art|gicl[eé]e|lithograph|litograf[ií]a|serigraf[ií]a|screenprint|risograph|woodblock|linocut|etching|grabado|embossing|l[aá]minas?|bordado|artwork|art piece)\b/i.test(
            raw.canonical_name ?? ""
          ))));

  if (isApparel) {
    kind = "garment";
    subtype = "garment";
    silhouette = "tall_portrait";
    primaryDomain = "wardrobe";
  } else if (isArtReceipt) {
    kind = "artwork";
    silhouette = "art_frame";
    primaryDomain = "design";
    const nameLow = (raw.canonical_name ?? "").toLowerCase();
    let artFormat: string = "print";
    if (/\b(?:grabado|embossing|etching|woodblock|linocut)\b/.test(nameLow)) {
      subtype = "engraving";
      artFormat = "engraving";
    } else if (/\b(?:bordado|embroidery|tapestry|textile)\b/.test(nameLow)) {
      subtype = "textile";
      artFormat = "textile";
    } else if (/\b(?:p[oó]ster|poster|affiche)\b/.test(nameLow)) {
      subtype = "poster";
      artFormat = "poster";
    } else if (/\b(?:sculpture|escultura)\b/.test(nameLow)) {
      subtype = "sculpture";
      artFormat = "sculpture";
    } else if (/\b(?:drawing|sketch|dibujo|watercolor)\b/.test(nameLow)) {
      subtype = "drawing";
      artFormat = "drawing";
    } else if (/\b(?:oil on canvas|acrylic on canvas|painting|cuadro)\b/.test(nameLow)) {
      subtype = "painting";
      artFormat = "original";
    } else if (/\b(?:photo|photograph|fotograf[ií]a)\b/.test(nameLow)) {
      subtype = "photograph";
      artFormat = "photography";
    } else {
      subtype = "print";
      artFormat = "print";
    }
    const dimMatch = (raw.canonical_name ?? "").match(/\b(\d{1,3}(?:[.,]\d+)?\s*[x×]\s*\d{1,3}(?:[.,]\d+)?)\s*cm\b/i);
    const provenance =
      raw.retailers && raw.retailers.trim() && raw.retailers.trim().toLowerCase() !== "manual"
        ? raw.retailers.trim()
        : undefined;
    facets = {
      artFormat,
      ...(dimMatch ? { dimensionsCm: `${dimMatch[1].replace(/[x×]/gi, " × ").replace(/\s+/g, " ").trim()} cm` } : {}),
      ...(/\bframed\b/i.test(raw.canonical_name ?? "") ? { framed: true } : {}),
      ...(provenance ? { provenance } : {}),
    };
  } else if (isWineReceipt) {
    const wineMeta = extractWineFromClip({
      url: raw.source_url ?? "",
      name: raw.canonical_name,
      brand: raw.brand ?? undefined,
      description: raw.notes ?? undefined,
    });
    kind = "wine";
    subtype = "wine";
    silhouette = "tall_portrait";
    primaryDomain = "cooking";
    year = wineMeta.vintage ?? null;
    facets = {
      ...(wineMeta.winery ? { winery: wineMeta.winery } : raw.brand ? { winery: raw.brand } : {}),
      ...(wineMeta.country ? { country: wineMeta.country } : {}),
      ...(wineMeta.region ? { region: wineMeta.region } : {}),
      ...(wineMeta.appellation ? { appellation: wineMeta.appellation } : {}),
      ...(wineMeta.varietals?.length ? { varietals: wineMeta.varietals } : {}),
      ...(wineMeta.colorStyle ? { colorStyle: wineMeta.colorStyle } : {}),
      ...(wineMeta.abv !== undefined ? { abv: wineMeta.abv } : {}),
    };
  } else if (
    raw.retailers === "google_play" ||
    /\b(?:komoot|1password|raycast|notion|figma|setapp|jetbrains|adobe|spotify|apple one)\b/i.test(textProbe) ||
    catLower === "software" ||
    (raw.source_url ? isSoftwareHost(raw.source_url) : false)
  ) {
    kind = "software";
    subtype = "app";
    primaryDomain = /\b(komoot|bike|cycling)\b/i.test(textProbe) ? "cycling" : "home_office";
    const swClip = extractSoftwareFromClip({
      url: raw.source_url ?? "",
      name: raw.canonical_name,
      description: raw.notes ?? undefined,
    });
    facets = {
      ...(swClip.platforms ? { platforms: swClip.platforms } : {}),
      ...(swClip.openSourceRepoUrl ? { openSourceRepoUrl: swClip.openSourceRepoUrl } : {}),
      ...(swClip.pricingModel ? { pricingModel: swClip.pricingModel } : {}),
    };
  } else if (catLower === "books & media" || catLower === "books and media") {
    if (/\b(nvme|ssd|usb|cable|kindle|tablet)\b/.test(textProbe)) {
      kind = "product";
      subtype = "electronics";
      primaryDomain = "home_office";
    } else if (/\b(playstation|xbox|nintendo|steam|game|baldur|cyberpunk)\b/.test(textProbe)) {
      kind = "game";
      subtype = "videogame";
      silhouette = "tall_portrait";
      primaryDomain = "gaming";
    } else {
      kind = "book";
      subtype = "book";
      silhouette = "book_jacket";
      primaryDomain = "reading";
    }
  } else if (/\b(cannondale|e-?bike|bicycle|bicicleta|gotour)\b/.test(textProbe)) {
    kind = "product";
    subtype = "bicycle";
    primaryDomain = "cycling";
  } else if (
    /\b(topeak|mudhugger|ass savers|crankbrothers|bbb front fellow|garmin edge|tacx|rfr|cleats|cycling|airtag bike)\b/.test(
      textProbe
    )
  ) {
    kind = "product";
    subtype = /\bgarmin edge\b/.test(textProbe) ? "electronics" : "cycling_accessory";
    primaryDomain = "cycling";
  } else if (catLower === "electronics") {
    subtype = "electronics";
    primaryDomain = "home_office";
  } else if (
    catLower === "furniture" ||
    /\b(zarahome|zara home|tylko|ikea|vitra|hay|flos|artemide|fritz hansen)\b/.test(
      (raw.retailers ?? "").toLowerCase()
    ) ||
    (raw.source_url ? isDesignHost(raw.source_url) : false)
  ) {
    const designMeta = extractDesignFromClip({
      url: raw.source_url ?? "",
      name: raw.canonical_name,
      brand: raw.brand ?? undefined,
      description: raw.notes ?? undefined,
    });
    subtype = designMeta.subtype;
    primaryDomain = "home";
    if (Object.keys(designMeta.design).length > 0) {
      facets = { design: designMeta.design };
    }
  } else if (catLower === "appliances") {
    subtype = "appliance";
    primaryDomain = "home";
  } else if (catLower === "home & kitchen") {
    subtype = "home";
    primaryDomain = "home";
  } else if (catLower === "tools & diy") {
    subtype = "tool";
    primaryDomain = "diy";
  } else if (catLower === "baby & kids") {
    subtype = "toy";
    primaryDomain = "kids";
  }

  const rawUnitPrice =
    typeof raw.latest_unit_price === "number" && Number.isFinite(raw.latest_unit_price) && raw.latest_unit_price > 0
      ? raw.latest_unit_price
      : typeof raw.total_spent === "number" && Number.isFinite(raw.total_spent) && raw.total_spent > 0
        ? raw.total_spent
        : null;
  const pricePaidCents = rawUnitPrice !== null ? Math.round(rawUnitPrice * 100) : null;

  const isPriv = isPrivateUrl(raw.source_url);
  const publicUrl = isPriv ? null : normalizePublicUrl(raw.source_url);

  const stanceMap: Record<string, V2SyncRecord["stance"]> = {
    owned: "owned",
    sold: "sold",
    disposed: "retired",
    lost: "retired",
    broken: "retired",
    returned: "archived",
    gifted: "archived",
    other: "archived",
  };
  const stance = stanceMap[(raw.ownership_status ?? "owned").toLowerCase()] ?? "owned";

  const heroImageUrl =
    raw.image_filename && /^[A-Za-z0-9._-]+$/.test(raw.image_filename.trim())
      ? `/curio/api/v1/media/purchase-hub/${encodeURIComponent(raw.image_filename.trim())}`
      : (raw.image_url ?? null);

  const incomingBottleQty =
    kind === "wine"
      ? typeof raw.total_qty === "number" && Number.isFinite(raw.total_qty) && raw.total_qty > 0
        ? Math.max(1, Math.round(raw.total_qty))
        : 1
      : undefined;
  const incomingFormatMl =
    kind === "wine" && typeof raw.canonical_name === "string"
      ? /\b(50\s*cl|500\s*ml|0\.5\s*l)\b/i.test(raw.canonical_name)
        ? 500
        : /\b(37\.?5\s*cl|375\s*ml)\b/i.test(raw.canonical_name)
          ? 375
          : /\b(150\s*cl|1500\s*ml|1\.5\s*l|magnum)\b/i.test(raw.canonical_name)
            ? 1500
            : 750
      : undefined;

  const wineWinery =
    kind === "wine"
      ? (typeof facets.winery === "string" && facets.winery.trim() ? facets.winery.trim() : (raw.brand ?? null))
      : null;

  return {
    sourceSystem: "purchase_hub",
    externalId: raw.product_id,
    ingestionChannel: "sync",
    sourceRole: "authoritative_ownership",
    attachOnly: isApparel,
    kind,
    subtype,
    silhouette,
    title: raw.canonical_name,
    brandOrCreator: raw.brand ?? wineWinery ?? null,
    model: raw.model_number ?? null,
    year,
    primaryDomain,
    domains: primaryDomain ? [primaryDomain] : [],
    heroImageUrl,
    canonicalUrl: publicUrl,
    stance,
    ownerScope: mapOwnerScope(raw.owner_scope),
    locationLabel: raw.location ?? null,
    pricePaidCents,
    pricePaidCurrency: pricePaidCents !== null ? (raw.native_currency ?? "CHF") : null,
    acquiredAt: raw.first_bought ?? raw.last_bought ?? null,
    warrantyUntil: kind === "software" || kind === "wine" ? null : (raw.warranty_until ?? null),
    personalNotes: raw.notes ?? null,
    facets,
    privateState: {
      retailerPurchasedFrom: raw.retailers ?? undefined,
      hasManual: raw.has_manual ?? undefined,
      manualUrl: raw.manual_url ?? undefined,
      rawCollections: Array.isArray(raw.collections) ? raw.collections : undefined,
      ...(kind === "wine" && incomingBottleQty !== undefined
        ? {
            bottleQty: incomingBottleQty,
            purchaseHubSyncedQty: incomingBottleQty,
            ...(incomingFormatMl ? { bottleFormatMl: incomingFormatMl } : {}),
          }
        : {}),
    },
    tags,
    identifiers: [
      { namespace: "purchase_hub", value: raw.product_id, confidence: 1.0 },
      ...(kind === "wine"
        ? [
            {
              namespace: "wine_canonical",
              value: computeCanonicalWineKey(wineWinery, raw.canonical_name, year),
              confidence: 0.92,
            },
          ]
        : []),
      ...(raw.model_number ? [{ namespace: "mpn", value: raw.model_number, confidence: 0.9 }] : []),
      ...(publicUrl ? [{ namespace: "url_canonical", value: publicUrl, confidence: 1.0 }] : []),
    ],
    sourceUrl: raw.source_url ?? null,
    isPrivateUrl: isPriv,
    sourceState: {
      ownershipStatus: raw.ownership_status ?? "owned",
      itemKind: raw.item_kind ?? "durable",
      retailers: raw.retailers ?? null,
      firstBought: raw.first_bought ?? null,
      lastBought: raw.last_bought ?? null,
      totalSpentEur: raw.total_spent_eur ?? null,
    },
    rawPayload: raw as unknown as Record<string, unknown>,
    upstreamUpdatedAt: raw.updated_at ?? null,
  };
}

export function shouldPushOwnedItemToPurchaseHub(
  item: Pick<V2ItemRow, "kind" | "stance">
): boolean {
  if (item.stance !== "owned") return false;
  return ["product", "book", "game", "film", "music", "wine", "artwork"].includes(item.kind);
}

export interface PurchaseHubPushOptions {
  baseUrl?: string;
  fetchFn?: SyncFetchFn;
  timeoutMs?: number;
}

function enqueuePurchaseHubPushJob(db: Database.Database, itemId: string): void {
  db.prepare(
    `INSERT INTO background_jobs (id, queue_name, dedupe_key, payload_json, status)
     VALUES (?, 'purchase_hub_push', ?, ?, 'QUEUED')
     ON CONFLICT(queue_name, dedupe_key) WHERE dedupe_key IS NOT NULL AND status IN ('QUEUED','PROCESSING')
     DO NOTHING`
  ).run(crypto.randomUUID(), `ph_push:${itemId}`, JSON.stringify({ itemId }));
}

async function callPurchaseHubCreateApi(
  details: V2ItemDetails,
  opts?: PurchaseHubPushOptions
): Promise<{ productId: string; orderId?: string }> {
  const { item, tags } = details;
  const { fetchFn, baseUrl } = resolvePurchaseHubTransport(opts);
  const timeoutMs = opts?.timeoutMs ?? 4000;

  let privateState: Record<string, unknown> = {};
  try {
    privateState = JSON.parse(item.private_state_json || "{}");
  } catch {
    privateState = {};
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetchFn(`${baseUrl}/api/products`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        idempotency_key: `curio:${item.id}`,
        canonical_name: item.title,
        brand: item.brand_or_creator ?? null,
        model_number: item.model ?? null,
        price: item.price_paid_cents !== null ? Number((item.price_paid_cents / 100).toFixed(2)) : 0,
        currency: item.price_paid_currency ?? "EUR",
        order_date: item.acquired_at ?? new Date().toISOString().slice(0, 10),
        retailer:
          typeof privateState.retailerPurchasedFrom === "string"
            ? privateState.retailerPurchasedFrom
            : "Manual",
        category: mapPurchaseHubCategory(item.kind, item.subtype, item.primary_domain),
        item_kind: item.kind === "wine" ? "consumable" : "durable",
        quantity:
          item.kind === "wine" && typeof privateState.bottleQty === "number"
            ? privateState.bottleQty
            : 1,
        owner_scope: toPurchaseHubOwnerScope(item.owner_scope as OwnerScope),
        location: item.location_label ?? null,
        manual_url: typeof privateState.manualUrl === "string" ? privateState.manualUrl : null,
        image_url: item.hero_image_url ?? null,
        source_url: normalizePublicUrl(item.canonical_url),
        notes: item.personal_notes ?? null,
        warranty_until: item.warranty_until ?? null,
        tags: tags.map((t) => t.tag),
      }),
      signal: controller.signal,
    });
    const data = (await res.json().catch(() => ({}))) as Record<string, any>;
    if (!res.ok || !data.product_id) {
      throw new Error(data.error || `Purchase Hub returned ${res.status}`);
    }
    return {
      productId: String(data.product_id),
      orderId: data.order_id ? String(data.order_id) : undefined,
    };
  } finally {
    clearTimeout(timer);
  }
}

export function attachPurchaseHubObservation(
  db: Database.Database,
  details: V2ItemDetails,
  productId: string,
  channel: "curio_push" | "sync" = "curio_push"
): void {
  const obsId = upsertObservation(db, {
    ownerId: details.item.owner_id,
    itemId: details.item.id,
    sourceSystem: "purchase_hub",
    ingestionChannel: channel,
    sourceRole: "authoritative_ownership",
    externalId: productId,
    sourceState: { pushedFromCurio: true },
    rawPayload: { product_id: productId },
  });
  upsertIdentifiers(db, {
    ownerId: details.item.owner_id,
    itemId: details.item.id,
    observationId: obsId,
    identifiers: [{ namespace: "purchase_hub", value: productId, confidence: 1.0 }],
  });
}

export async function pushItemToPurchaseHubById(
  db: Database.Database,
  itemId: string,
  opts?: PurchaseHubPushOptions
): Promise<{ pushed: boolean; skipped?: boolean; productId: string | null }> {
  const details = getItemDetails(db, itemId);
  if (
    !details ||
    details.item.is_encrypted === 1 ||
    !shouldPushOwnedItemToPurchaseHub(details.item)
  ) {
    return { pushed: false, skipped: true, productId: null };
  }

  const existingPhObs = details.observations.find(
    (o) => o.source_system === "purchase_hub" && o.deleted_upstream_at === null
  );
  if (existingPhObs) {
    return {
      pushed: false,
      skipped: true,
      productId: existingPhObs.external_id ?? null,
    };
  }

  const res = await callPurchaseHubCreateApi(details, opts);
  attachPurchaseHubObservation(db, details, res.productId, "curio_push");
  return { pushed: true, productId: res.productId };
}

export async function promoteExistingOwnedItemToPurchaseHub(
  db: Database.Database,
  itemId: string,
  opts?: PurchaseHubPushOptions
): Promise<{ purchaseHubProductId: string | null; queuedRetry: boolean }> {
  try {
    const res = await pushItemToPurchaseHubById(db, itemId, opts);
    return {
      purchaseHubProductId: res.productId,
      queuedRetry: false,
    };
  } catch {
    enqueuePurchaseHubPushJob(db, itemId);
    return {
      purchaseHubProductId: null,
      queuedRetry: true,
    };
  }
}

/**
 * Persists a manual owned item in Curio immediately (with FTS5 + embed job)
 * and best-effort pushes it to Purchase Hub idempotently (enqueuing retry if offline).
 */
export async function createOrPromoteOwnedItemWithPurchaseHub(
  db: Database.Database,
  input: CreateV2ItemInput,
  opts?: PurchaseHubPushOptions
): Promise<{
  details: V2ItemDetails;
  purchaseHubProductId: string | null;
  queuedRetry: boolean;
}> {
  const details = createItem(db, {
    ...input,
    stance: input.stance ?? "owned",
    observation: input.observation ?? {
      sourceSystem: "manual",
      ingestionChannel: "manual_form",
      sourceRole: "authoritative_ownership",
    },
  });

  if (!shouldPushOwnedItemToPurchaseHub(details.item)) {
    return { details, purchaseHubProductId: null, queuedRetry: false };
  }

  try {
    const pushed = await callPurchaseHubCreateApi(details, opts);
    attachPurchaseHubObservation(db, details, pushed.productId, "curio_push");
    return {
      details: getItemDetails(db, details.item.id)!,
      purchaseHubProductId: pushed.productId,
      queuedRetry: false,
    };
  } catch {
    enqueuePurchaseHubPushJob(db, details.item.id);
    return { details, purchaseHubProductId: null, queuedRetry: true };
  }
}

export async function drainPurchaseHubPushJobs(
  db: Database.Database,
  opts?: PurchaseHubPushOptions & { maxJobs?: number }
): Promise<{ claimed: number; pushed: number; failed: number }> {
  const jobs = db.transaction(() => {
    const rows = db
      .prepare(
        `SELECT id, payload_json, attempts, max_attempts
         FROM background_jobs
         WHERE queue_name = 'purchase_hub_push' AND status = 'QUEUED' AND scheduled_at <= datetime('now')
         ORDER BY scheduled_at ASC
         LIMIT ?`
      )
      .all(opts?.maxJobs ?? 25) as Array<{
      id: string;
      payload_json: string;
      attempts: number;
      max_attempts: number;
    }>;
    for (const r of rows) {
      db.prepare(
        `UPDATE background_jobs SET status = 'PROCESSING', locked_at = datetime('now'), attempts = attempts + 1 WHERE id = ?`
      ).run(r.id);
    }
    return rows;
  })();

  let pushed = 0;
  let failed = 0;

  for (const job of jobs) {
    let itemId = "";
    try {
      itemId = String(JSON.parse(job.payload_json).itemId ?? "");
      const details = itemId ? getItemDetails(db, itemId) : null;
      if (!details || !shouldPushOwnedItemToPurchaseHub(details.item)) {
        db.prepare(
          `UPDATE background_jobs SET status = 'COMPLETED', completed_at = datetime('now') WHERE id = ?`
        ).run(job.id);
        continue;
      }

      const existingPhObs = details.observations.find(
        (o) => o.source_system === "purchase_hub" && o.deleted_upstream_at === null
      );
      if (existingPhObs) {
        db.prepare(
          `UPDATE background_jobs SET status = 'COMPLETED', completed_at = datetime('now') WHERE id = ?`
        ).run(job.id);
        continue;
      }

      const res = await callPurchaseHubCreateApi(details, opts);
      attachPurchaseHubObservation(db, details, res.productId, "curio_push");
      db.prepare(
        `UPDATE background_jobs SET status = 'COMPLETED', completed_at = datetime('now'), last_error = NULL WHERE id = ?`
      ).run(job.id);
      pushed++;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      db.prepare(
        `UPDATE background_jobs
         SET status = CASE WHEN attempts >= max_attempts THEN 'FAILED' ELSE 'QUEUED' END,
             last_error = ?,
             locked_at = NULL
         WHERE id = ?`
      ).run(msg.slice(0, 500), job.id);
      failed++;
    }
  }

  return { claimed: jobs.length, pushed, failed };
}

export async function pushItemEditToPurchaseHub(
  db: Database.Database,
  itemId: string,
  fields: {
    title?: string;
    brandOrCreator?: string | null;
    model?: string | null;
    locationLabel?: string | null;
    warrantyUntil?: string | null;
    notes?: string | null;
    stance?: string;
  },
  opts?: PurchaseHubPushOptions
): Promise<boolean> {
  const details = getItemDetails(db, itemId);
  if (!details) return false;
  const phObs = details.observations.find(
    (o) => o.source_system === "purchase_hub" && o.external_id && o.deleted_upstream_at === null
  );
  if (!phObs?.external_id) return false;

  const payload: Record<string, unknown> = {};
  if (fields.title !== undefined) payload.canonical_name = fields.title;
  if (fields.brandOrCreator !== undefined) payload.brand = fields.brandOrCreator ?? "";
  if (fields.model !== undefined) payload.model_number = fields.model ?? "";
  if (fields.locationLabel !== undefined) payload.location = fields.locationLabel ?? "";
  if (fields.warrantyUntil !== undefined) payload.warranty_until = fields.warrantyUntil ?? null;
  if (fields.notes !== undefined) payload.notes = fields.notes ?? "";
  if (fields.stance !== undefined) {
    const stanceToOwnership: Record<string, string> = {
      owned: "owned",
      sold: "sold",
      retired: "disposed",
      archived: "other",
    };
    const mapped = stanceToOwnership[fields.stance.toLowerCase()];
    if (mapped) payload.ownership_status = mapped;
  }
  if (Object.keys(payload).length === 0) return false;

  const { fetchFn, baseUrl } = resolvePurchaseHubTransport(opts);

  try {
    const res = await fetchFn(`${baseUrl}/api/products/${encodeURIComponent(phObs.external_id)}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(opts?.timeoutMs ?? 2500),
    });
    if (!res.ok) return false;

    const overrides = JSON.parse(details.item.user_overrides_json || "{}") as Record<
      string,
      { editedAt: string; lastSyncedValue: unknown; sourceSystem?: string }
    >;
    const now = new Date().toISOString();
    if (fields.title !== undefined) overrides.title = { editedAt: now, lastSyncedValue: fields.title, sourceSystem: "purchase_hub" };
    if (fields.brandOrCreator !== undefined) overrides.brandOrCreator = { editedAt: now, lastSyncedValue: fields.brandOrCreator, sourceSystem: "purchase_hub" };
    if (fields.notes !== undefined) overrides.personalNotes = { editedAt: now, lastSyncedValue: fields.notes, sourceSystem: "purchase_hub" };
    db.prepare(`UPDATE items SET user_overrides_json = ? WHERE id = ?`).run(
      JSON.stringify(overrides),
      itemId
    );
    return true;
  } catch {
    return false;
  }
}
