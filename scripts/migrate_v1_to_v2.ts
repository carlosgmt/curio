import Database from "better-sqlite3";
import crypto from "crypto";
import { applyV2Schema, syncItemToFts } from "../src/db/v2/ddl";
import { RELATION_TYPE_SEEDS, seedV2Defaults } from "../src/db/v2/seeds";
import {
  isWorkUniqueNamespace,
  validateFacetsForKind,
  type ItemKind,
  type ItemStance,
  type ConsumptionState,
  type OwnerScope,
} from "../src/db/v2/facets";
import { resolveCollectionItemIds } from "../src/db/v2/visibility";

function sha256(input: string): string {
  return crypto.createHash("sha256").update(input).digest("hex");
}

function deterministicId(prefix: string, seed: string): string {
  return `${prefix}_${sha256(seed).slice(0, 24)}`;
}

function parseJson<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function isPrivateUrl(url: string | null | undefined): boolean {
  if (!url) return false;
  const u = url.toLowerCase();
  return (
    u.includes("mail.google.com") ||
    u.includes("mini.orca-banjo.ts.net") ||
    u.startsWith("curio://") ||
    u.startsWith("http://localhost") ||
    u.startsWith("http://127.0.0.1") ||
    u.startsWith("http://host.docker.internal")
  );
}

function isSyntheticSearchUrl(url: string | null | undefined): boolean {
  if (!url) return false;
  const u = url.toLowerCase();
  return (
    u.includes("duckduckgo.com/?q=") ||
    u.includes("google.com/search") ||
    u.includes("google.com/maps/search") ||
    u.includes("bookshop.org/search") ||
    u.includes("mubi.com/search") ||
    u.includes("discogs.com/search") ||
    u.includes("example.com")
  );
}

const TRACKING_PARAMS = new Set([
  "utm_source",
  "utm_medium",
  "utm_campaign",
  "utm_term",
  "utm_content",
  "fbclid",
  "gclid",
  "igsh",
  "mc_cid",
  "mc_eid",
]);

export function cleanPublicUrl(rawUrl: string | null | undefined): string | null {
  if (!rawUrl) return null;
  if (isPrivateUrl(rawUrl) || isSyntheticSearchUrl(rawUrl)) return null;
  try {
    const u = new URL(rawUrl);
    for (const key of Array.from(u.searchParams.keys())) {
      if (TRACKING_PARAMS.has(key.toLowerCase())) {
        u.searchParams.delete(key);
      }
    }
    return u.toString();
  } catch {
    return null;
  }
}

function normalizeMerchantSlug(sellerName: string): string {
  const s = sellerName.trim().toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "");
  if (s === "zarahome") return "zara_home";
  return s || "unknown";
}

const CYCLING_ACCESSORY_RE =
  /\b(pedal|pedals|mudhugger|ass savers|fender|mudguard|saddle bag|frame bag|handlebar bag|topeak|bbb front fellow|bike mount|airtag|cleats|tacx|helm|helmet|jersey|mitts|gloves|pump|lock|bottle cage|rack|light|garmin edge)\b/i;

function isCyclingText(text: string): boolean {
  return /\b(cannondale|bicycle|bicicleta|bici|ciclismo|fahrrad|e-?bike|gravel bike|bikepacking|topeak|mudhugger|ass savers|crankbrothers|bbb front fellow|garmin edge|tacx|komoot|gotour|pedal|cleats|cycling|airtag bike mount)\b/i.test(
    text
  );
}

function classifyKindAndSubtype(opts: {
  typePath: string | null;
  coreType: string;
  title: string;
  summary: string | null;
  tags: string[];
  retailer?: string | null;
  isOwned?: boolean;
}): { kind: ItemKind; subtype: string | null; silhouette: string } {
  const tp = (opts.typePath ?? "").toLowerCase();
  const ct = (opts.coreType ?? "").toUpperCase();
  const titleAndTags = `${opts.title} ${opts.tags.join(" ")}`.toLowerCase();

  if (
    opts.retailer === "google_play" ||
    /\bkomoot\b/i.test(opts.title) ||
    /\bworld pack\b/i.test(opts.title)
  ) {
    return { kind: "software", subtype: "app", silhouette: "product_card" };
  }
  if (tp === "/product/garment") return { kind: "garment", subtype: "garment", silhouette: "tall_portrait" };
  if (tp === "/style/outfit") return { kind: "outfit", subtype: "outfit", silhouette: "tall_portrait" };
  if (tp === "/culinary/recipe" || ct === "CULINARY") {
    return { kind: "recipe", subtype: "recipe", silhouette: "recipe_card" };
  }
  if (tp === "/product/book" || ct === "BOOK") {
    return { kind: "book", subtype: "book", silhouette: "book_jacket" };
  }
  if (tp === "/media/film") return { kind: "film", subtype: "film", silhouette: "tall_portrait" };
  if (tp === "/media/music/song" || tp === "/media/music/track") {
    return { kind: "music", subtype: "track", silhouette: "art_frame" };
  }
  if (tp === "/media/music/playlist") {
    return { kind: "music", subtype: "playlist", silhouette: "art_frame" };
  }
  if (tp.startsWith("/media/music")) return { kind: "music", subtype: "album", silhouette: "art_frame" };
  if (tp === "/media/videogame") return { kind: "game", subtype: "videogame", silhouette: "tall_portrait" };
  if (tp === "/place" || ct === "PLACE") return { kind: "place", subtype: "place", silhouette: "map_pass" };
  if (tp.startsWith("/person") || tp.startsWith("/creator") || ct === "CREATOR") {
    const sub = tp.split("/").filter(Boolean)[1];
    return { kind: "creator", subtype: sub && sub !== "creator" ? sub : "artist", silhouette: "creator" };
  }
  if (tp === "/quote" || ct === "QUOTE" || ct === "MEMO") {
    return { kind: "note", subtype: "quote", silhouette: "landscape_label" };
  }
  if (tp === "/link" || ct === "LINK") return { kind: "media_clip", subtype: "link", silhouette: "landscape_label" };
  if (tp === "/media/image") return { kind: "media_clip", subtype: "image", silhouette: "art_frame" };
  if (tp === "/product/electronics") return { kind: "product", subtype: "electronics", silhouette: "product_card" };
  if (tp === "/product/furniture") return { kind: "product", subtype: "furniture", silhouette: "product_card" };
  if (tp === "/product/art" || tp.startsWith("/art") || ct === "ART") {
    if (opts.isOwned) {
      return { kind: "product", subtype: "art_print", silhouette: "art_frame" };
    }
    const sub = tp.startsWith("/art/") ? tp.split("/").filter(Boolean)[1] ?? null : null;
    return { kind: "artwork", subtype: sub, silhouette: "art_frame" };
  }
  if (tp === "/product/reference") return { kind: "product", subtype: "reference", silhouette: "map_pass" };
  if (tp === "/product/kids-activity") return { kind: "product", subtype: "toy", silhouette: "product_card" };
  if (tp === "/product/beverage/wine" || tp.startsWith("/wine")) {
    return { kind: "wine", subtype: "wine", silhouette: "tall_portrait" };
  }
  if (tp === "/product/watch") return { kind: "product", subtype: "watch", silhouette: "circle" };

  if (CYCLING_ACCESSORY_RE.test(opts.title)) {
    return { kind: "product", subtype: "cycling_accessory", silhouette: "product_card" };
  }
  if (/\b(cannondale|e-?bike|bicycle|bicicleta|gotour\d*|gravel bike|road bike|mountain bike|mtb)\b/i.test(opts.title)) {
    return { kind: "product", subtype: "bicycle", silhouette: "product_card" };
  }
  if (isCyclingText(titleAndTags)) {
    return { kind: "product", subtype: "cycling_accessory", silhouette: "product_card" };
  }

  return { kind: "product", subtype: null, silhouette: "product_card" };
}

function inferPrimaryDomain(opts: {
  kind: ItemKind;
  subtype: string | null;
  title: string;
  tags: string[];
  category?: string | null;
}): string | null {
  const combined = `${opts.title} ${opts.tags.join(" ")} ${opts.category ?? ""}`;
  if (opts.subtype === "bicycle" || opts.subtype === "cycling_accessory" || isCyclingText(combined)) {
    return "cycling";
  }
  if (opts.kind === "garment" || opts.kind === "outfit" || opts.subtype === "watch") return "wardrobe";
  if (opts.kind === "recipe" || opts.kind === "wine" || opts.subtype === "wine") return "cooking";
  if (opts.kind === "book") return "reading";
  if (opts.kind === "film") return "cinema";
  if (opts.kind === "music") return "music";
  if (opts.kind === "game") return "gaming";
  if (opts.kind === "place" || opts.subtype === "reference") return "travel";
  if (opts.kind === "creator") return null;
  if (opts.subtype === "coffee" || /\b(espresso|barista|coffee|kaffee)\b/i.test(combined)) return "coffee";
  if (opts.kind === "artwork" || opts.subtype === "art" || opts.subtype === "art_print") return "design";
  if (opts.subtype === "toy") return "kids";
  if (opts.subtype === "electronics") {
    return /\b(speaker|headphone|auricular|audio|sonos|marshall)\b/i.test(combined) ? "home_audio" : "home_office";
  }
  if (opts.subtype === "furniture" || opts.category === "Home & Kitchen" || opts.category === "Appliances") {
    return "home";
  }
  return null;
}

function detectSourceSystem(entityKey: string, ea: Record<string, unknown>, csd: Record<string, unknown>, ucv: Record<string, unknown>, tags: string[]): string {
  if (entityKey.startsWith("purchase-hub:") || ea.source === "purchase-hub") return "purchase_hub";
  if (entityKey.startsWith("garment:") || entityKey.startsWith("outfit:") || csd.closetId) return "closet";
  if (entityKey.startsWith("recipe:") || ea.source === "chef-ui" || csd.source === "chef-ui") return "chef";
  if (entityKey.startsWith("instagram:") || ea.source === "instagram") return "instagram";
  if (ucv.goodreadsBookId || tags.includes("goodreads")) return "goodreads";
  if (ucv.filmaffinityId) return "filmaffinity";
  if (tags.includes("letterboxd") || typeof csd.letterboxdUrl === "string") return "letterboxd";
  if (ucv.clippedFrom === "bookmarklet" || csd.source === "bookmarklet-clip") return "web_clip";
  return "manual";
}

function parseAutoRulesToQuerySpec(slug: string, rawAutoRules: string | null): string | null {
  if (slug === "recipes") {
    return JSON.stringify({ kinds: ["recipe"], excludeConsumptionStates: ["idea"] });
  }
  if (slug === "recipes-ideas") {
    return JSON.stringify({ kinds: ["recipe"], consumptionStates: ["idea"] });
  }
  if (slug === "instagram-saves") {
    return JSON.stringify({ sources: ["instagram"] });
  }
  if (!rawAutoRules) return null;

  const parsed = parseJson<Record<string, unknown>>(rawAutoRules, {});
  const spec: Record<string, unknown> = {};
  if (parsed.coreType === "BOOK") spec.kinds = ["book"];
  else if (parsed.typePathPrefix === "/media/film") spec.kinds = ["film"];
  else if (parsed.typePathPrefix === "/media/music") spec.kinds = ["music"];
  else if (parsed.typePathPrefix === "/media/videogame") spec.kinds = ["game"];
  else if (parsed.typePathPrefix === "/product/garment") spec.kinds = ["garment"];
  else if (parsed.typePathPrefix === "/style/outfit") spec.kinds = ["outfit"];
  else if (parsed.typePathPrefix === "/culinary/recipe") spec.kinds = ["recipe"];
  else if (parsed.typePathPrefix === "/product/beverage/wine") spec.kinds = ["wine"];
  else if (parsed.typePathPrefix === "/art" || parsed.typePathPrefix === "/product/art") spec.kinds = ["artwork"];
  else if (parsed.typePathPrefix === "/person" || parsed.typePathPrefix === "/creator") spec.kinds = ["creator"];
  if (typeof parsed.maxPriceCents === "number") spec.maxPriceCents = parsed.maxPriceCents;
  return Object.keys(spec).length > 0 ? JSON.stringify(spec) : null;
}

function cleanStringArray(val: unknown): string[] | undefined {
  if (!Array.isArray(val)) return undefined;
  const out = val.filter((x): x is string => typeof x === "string" && x.trim().length > 0);
  return out.length > 0 ? out : undefined;
}

function buildFacetsAndPrivateState(
  kind: ItemKind,
  csd: Record<string, unknown>,
  ea: Record<string, unknown>,
  ucv: Record<string, unknown>
): { facets: Record<string, unknown>; privateState: Record<string, unknown> } {
  const privateState: Record<string, unknown> = {};
  if (typeof ucv.inLaundry === "boolean" || typeof csd.inLaundry === "boolean") {
    privateState.inLaundry = Boolean(ucv.inLaundry ?? csd.inLaundry);
  }
  if (typeof csd.isFavorite === "boolean") privateState.isFavorite = csd.isFavorite;
  if (typeof ucv.lastWorn === "string" || typeof csd.lastWorn === "string") {
    privateState.lastWornAt = String(ucv.lastWorn ?? csd.lastWorn);
  }
  if (typeof csd.wornDate === "string") privateState.wornDate = csd.wornDate;
  if (typeof csd.costPerWearCents === "number") privateState.costPerWearCents = Math.max(0, Math.round(csd.costPerWearCents));
  if (typeof csd.retailer === "string") privateState.retailerPurchasedFrom = csd.retailer;
  if (typeof ea.retailers === "string" && !privateState.retailerPurchasedFrom) {
    privateState.retailerPurchasedFrom = ea.retailers;
  }
  if (typeof ea.hasManual === "boolean") privateState.hasManual = ea.hasManual;
  if (typeof ea.manualUrl === "string") privateState.manualUrl = ea.manualUrl;
  if (typeof csd.lastSyncedClosetNotes === "string") privateState.lastSyncedClosetNotes = csd.lastSyncedClosetNotes;
  if (typeof csd.sourceType === "string") privateState.sourceType = csd.sourceType;
  if (typeof ea.keepPriorCount === "number") privateState.keepPriorCount = ea.keepPriorCount;
  if (Array.isArray(ea.collections) && ea.collections.length > 0) privateState.rawCollections = ea.collections;

  let rawFacets: Record<string, unknown> = {};
  if (kind === "product") {
    const specs: Record<string, unknown> = {};
    for (const k of ["movement", "retailPrice", "installationRequirement", "productType"]) {
      if (csd[k] !== undefined) specs[k] = csd[k];
    }
    rawFacets = {
      ...(Object.keys(specs).length > 0 ? { specs } : {}),
      ...(cleanStringArray(csd.features) ? { features: cleanStringArray(csd.features) } : {}),
    };
  } else if (kind === "garment") {
    rawFacets = {
      ...(typeof csd.type === "string" ? { garmentType: csd.type } : {}),
      ...(typeof csd.subtype === "string" ? { garmentSubtype: csd.subtype } : {}),
      ...(typeof csd.pattern === "string" ? { pattern: csd.pattern } : {}),
      ...(typeof csd.style === "string" ? { style: csd.style } : {}),
      ...(cleanStringArray(csd.season ? (Array.isArray(csd.season) ? csd.season : [csd.season]) : undefined)
        ? { seasons: Array.isArray(csd.season) ? csd.season : [String(csd.season)] }
        : {}),
      ...(typeof (ucv.size ?? csd.size) === "string" ? { size: String(ucv.size ?? csd.size) } : {}),
      ...(typeof csd.isWaterproof === "boolean" ? { isWaterproof: csd.isWaterproof } : {}),
      ...(typeof csd.cutoutUrl === "string" ? { cutoutUrl: csd.cutoutUrl } : {}),
    };
  } else if (kind === "outfit") {
    rawFacets = {
      ...(typeof csd.occasion === "string" ? { occasion: csd.occasion } : {}),
      ...(typeof csd.weather === "string" ? { weather: csd.weather } : {}),
      ...(typeof csd.tempC === "number" ? { tempC: csd.tempC } : {}),
      ...(typeof csd.kind === "string" ? { outfitKind: csd.kind } : {}),
    };
  } else if (kind === "book") {
    rawFacets = {
      ...(typeof csd.publisher === "string" ? { publisher: csd.publisher } : {}),
      ...(typeof csd.pageCount === "number" && csd.pageCount > 0 ? { pageCount: Math.round(csd.pageCount) } : {}),
      ...(typeof csd.obiText === "string" ? { obiText: csd.obiText } : {}),
      ...(cleanStringArray(csd.genres) ? { genres: cleanStringArray(csd.genres) } : {}),
    };
  } else if (kind === "film") {
    rawFacets = {
      ...(cleanStringArray(csd.genres) ? { genres: cleanStringArray(csd.genres) } : {}),
      ...(typeof csd.runtimeMin === "number" && csd.runtimeMin > 0 ? { runtimeMin: Math.round(csd.runtimeMin) } : {}),
    };
  } else if (kind === "recipe") {
    const rawServings = csd.servings ?? csd.yieldServings;
    const rawMealTypes = cleanStringArray(csd.mealTypes ?? csd.mealType);
    const rawSeasons = cleanStringArray(csd.peakSeasons ?? csd.season);
    const rawActivePrep = csd.activePrepMin ?? csd.prepTimeMinutes;
    const rawPassiveCook = csd.passiveCookMin ?? csd.cookTimeMinutes;
    const rawTotalTime = csd.totalTimeMin ?? csd.totalTimeMinutes;
    const rawSteps = Array.isArray(csd.steps) ? csd.steps : Array.isArray(csd.directions) ? csd.directions : undefined;
    const rawIngredients = Array.isArray(csd.ingredients)
      ? csd.ingredients
          .map((ing: unknown) => {
            if (typeof ing === "string") return ing;
            if (ing && typeof ing === "object") {
              const obj = ing as Record<string, unknown>;
              const name = String(obj.name ?? obj.item ?? obj.ingredient ?? "").trim();
              if (!name) return null;
              return {
                name,
                ...(obj.quantity !== undefined || obj.amount !== undefined
                  ? { quantity: (obj.quantity ?? obj.amount) as string | number | null }
                  : {}),
                ...(obj.unit !== undefined ? { unit: obj.unit as string | null } : {}),
                ...(obj.note !== undefined || obj.prepNote !== undefined
                  ? { note: (obj.note ?? obj.prepNote) as string | null }
                  : {}),
                ...(obj.role !== undefined ? { role: obj.role as string | null } : {}),
                ...(obj.slug !== undefined ? { slug: obj.slug as string | null } : {}),
                ...(obj.storageType !== undefined ? { storageType: obj.storageType as string | null } : {}),
              };
            }
            return null;
          })
          .filter((x): x is NonNullable<typeof x> => x !== null)
      : undefined;

    rawFacets = {
      ...(typeof rawServings === "number" && rawServings > 0 ? { servings: rawServings } : {}),
      ...(rawMealTypes ? { mealTypes: rawMealTypes } : {}),
      ...(typeof csd.cuisine === "string" ? { cuisine: csd.cuisine } : {}),
      ...(typeof csd.primaryProtein === "string" ? { primaryProtein: csd.primaryProtein } : {}),
      ...(typeof csd.carbBase === "string" ? { carbBase: csd.carbBase } : {}),
      ...(typeof csd.kidFriendly === "boolean" || typeof csd.kidFriendly === "number"
        ? { kidFriendly: csd.kidFriendly }
        : {}),
      ...(typeof csd.spiceLevel === "string" || typeof csd.spiceLevel === "number"
        ? { spiceLevel: csd.spiceLevel }
        : {}),
      ...(cleanStringArray(csd.allergens) ? { allergens: cleanStringArray(csd.allergens) } : {}),
      ...(cleanStringArray(csd.dietFlags) ? { dietFlags: cleanStringArray(csd.dietFlags) } : {}),
      ...(typeof csd.thermalProfile === "string" ? { thermalProfile: csd.thermalProfile } : {}),
      ...(typeof csd.seasonalityMode === "string" ? { seasonalityMode: csd.seasonalityMode } : {}),
      ...(rawSeasons ? { peakSeasons: rawSeasons } : {}),
      ...(typeof csd.inSeasonNow === "boolean" ? { inSeasonNow: csd.inSeasonNow } : {}),
      ...(typeof csd.carbLoad === "string" ? { carbLoad: csd.carbLoad } : {}),
      ...(typeof csd.healthTier === "string" ? { healthTier: csd.healthTier } : {}),
      ...(cleanStringArray(csd.nutritionTraits) ? { nutritionTraits: cleanStringArray(csd.nutritionTraits) } : {}),
      ...(typeof rawActivePrep === "number" && rawActivePrep >= 0 ? { activePrepMin: rawActivePrep } : {}),
      ...(typeof rawPassiveCook === "number" && rawPassiveCook >= 0 ? { passiveCookMin: rawPassiveCook } : {}),
      ...(typeof rawTotalTime === "number" && rawTotalTime >= 0 ? { totalTimeMin: rawTotalTime } : {}),
      ...(typeof csd.effortTier === "string" ? { effortTier: csd.effortTier } : {}),
      ...(cleanStringArray(ea.variations) ? { variations: cleanStringArray(ea.variations) } : {}),
      ...(cleanStringArray(ea.pairsWith) ? { pairsWith: cleanStringArray(ea.pairsWith) } : {}),
      ...(rawIngredients ? { ingredients: rawIngredients } : {}),
      ...(rawSteps ? { steps: rawSteps } : {}),
    };
  } else if (kind === "place") {
    const coords = (csd.coordinates ?? (ea.instagram as any)?.location) as Record<string, unknown> | undefined;
    rawFacets = {
      ...(typeof csd.address === "string" ? { address: csd.address } : {}),
      ...(typeof csd.location === "string" ? { city: csd.location } : {}),
      ...(typeof coords?.lat === "number" ? { lat: coords.lat } : {}),
      ...(typeof coords?.lng === "number" ? { lng: coords.lng } : {}),
    };
  } else if (kind === "media_clip") {
    const ig = ea.instagram as Record<string, unknown> | undefined;
    rawFacets = {
      ...(ig ? { platform: "instagram" } : {}),
      ...(typeof ig?.authorUsername === "string" ? { authorHandle: ig.authorUsername } : {}),
      ...(typeof ig?.authorFullName === "string" ? { authorName: ig.authorFullName } : {}),
      ...(typeof ig?.mediaType === "string" ? { mediaType: ig.mediaType } : {}),
      ...(typeof ig?.caption === "string" ? { caption: ig.caption } : {}),
      ...(typeof ig?.takenAt === "string" ? { publishedAt: ig.takenAt } : {}),
    };
  } else if (kind === "note") {
    rawFacets = {
      ...(typeof csd.text === "string" ? { quoteText: csd.text } : {}),
      ...(typeof csd.work === "string" ? { sourceWork: csd.work } : {}),
    };
  } else if (kind === "wine") {
    const rawColor = typeof csd.colorStyle === "string" ? csd.colorStyle.toLowerCase() : typeof csd.wineType === "string" ? csd.wineType.toLowerCase() : undefined;
    const validColor =
      rawColor && ["red", "white", "rose", "sparkling", "orange", "fortified", "dessert"].includes(rawColor)
        ? rawColor
        : undefined;
    rawFacets = {
      ...(typeof csd.winery === "string" ? { winery: csd.winery } : {}),
      ...(typeof csd.country === "string" ? { country: csd.country } : {}),
      ...(typeof csd.region === "string" ? { region: csd.region } : {}),
      ...(typeof csd.appellation === "string" ? { appellation: csd.appellation } : {}),
      ...(cleanStringArray(csd.varietals) ? { varietals: cleanStringArray(csd.varietals) } : {}),
      ...(validColor ? { colorStyle: validColor } : {}),
      ...(typeof csd.abv === "number" && csd.abv >= 0 ? { abv: csd.abv } : {}),
    };
  } else if (kind === "artwork") {
    rawFacets = {
      ...(typeof csd.medium === "string" ? { medium: csd.medium } : {}),
      ...(typeof csd.yearCreated === "string" ? { yearCreated: csd.yearCreated } : {}),
      ...(typeof csd.movement === "string" ? { movement: csd.movement } : {}),
      ...(typeof csd.collectionOrMuseum === "string" ? { collectionOrMuseum: csd.collectionOrMuseum } : {}),
    };
  } else if (kind === "creator") {
    rawFacets = {
      ...(typeof csd.role === "string" ? { role: csd.role } : {}),
      ...(typeof csd.nationality === "string" ? { nationality: csd.nationality } : {}),
      ...(typeof csd.websiteUrl === "string" ? { websiteUrl: csd.websiteUrl } : {}),
    };
  }

  return {
    facets: validateFacetsForKind(kind, rawFacets),
    privateState,
  };
}

const VALID_RELATION_CODES = new Set(RELATION_TYPE_SEEDS.map((r) => r.code));

export function sortListsTopologically(lists: Array<Record<string, any>>): Array<Record<string, any>> {
  const byId = new Map<string, Record<string, any>>();
  for (const l of lists) byId.set(String(l.id), { ...l });

  const childrenByParent = new Map<string | null, Array<Record<string, any>>>();
  for (const l of byId.values()) {
    const rawParent = l.parent_id ? String(l.parent_id) : null;
    const parentId = rawParent && byId.has(rawParent) && rawParent !== String(l.id) ? rawParent : null;
    if (l.parent_id && parentId === null) {
      l.parent_id = null;
    }
    const list = childrenByParent.get(parentId) ?? [];
    list.push(l);
    childrenByParent.set(parentId, list);
  }

  for (const group of childrenByParent.values()) {
    group.sort((a, b) => (Number(a.position_index ?? 0) - Number(b.position_index ?? 0)));
  }

  const ordered: Array<Record<string, any>> = [];
  const visited = new Set<string>();
  const queue = [...(childrenByParent.get(null) ?? [])];

  while (queue.length > 0) {
    const curr = queue.shift()!;
    const id = String(curr.id);
    if (visited.has(id)) continue;
    visited.add(id);
    ordered.push(curr);
    for (const child of childrenByParent.get(id) ?? []) {
      queue.push(child);
    }
  }

  // Fallback for any disconnected cycles: break cycle by clearing parent_id
  for (const l of byId.values()) {
    const id = String(l.id);
    if (!visited.has(id)) {
      ordered.push({ ...l, parent_id: null });
      visited.add(id);
    }
  }

  return ordered;
}

export interface MigrationStats {
  users: number;
  items: number;
  orphansSkipped: number;
  observations: number;
  identifiers: number;
  commerceOffers: number;
  collections: number;
  collectionItems: number;
  edges: number;
  ftsRows: number;
}

export function migrateV1ToV2(sourcePath: string, targetPath: string): MigrationStats {
  const src = new Database(sourcePath, { readonly: true });
  const dst = new Database(targetPath);

  applyV2Schema(dst);
  seedV2Defaults(dst);

  const stats: MigrationStats = {
    users: 0,
    items: 0,
    orphansSkipped: 0,
    observations: 0,
    identifiers: 0,
    commerceOffers: 0,
    collections: 0,
    collectionItems: 0,
    edges: 0,
    ftsRows: 0,
  };

  const runTxn = dst.transaction(() => {
    // 1. Users & Sync Connectors
    const v1Users = src.prepare(`SELECT * FROM users`).all() as Array<Record<string, any>>;
    const upsertUser = dst.prepare(`
      INSERT INTO users (
        id, email, username, display_name, avatar_url, password_hash,
        onboarding_completed, is_pro, is_admin, ai_credits_remaining,
        ai_credits_reset_at, custom_domain, affiliate_tags, taste_vector, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        display_name = excluded.display_name,
        avatar_url = excluded.avatar_url
    `);

    const upsertConnector = dst.prepare(`
      INSERT INTO sync_connectors (
        id, owner_id, source_system, status, account_handle,
        supports_full_snapshot_prune, cursor_json, last_synced_at, last_error
      ) VALUES (?, ?, ?, ?, ?, ?, '{}', ?, ?)
      ON CONFLICT(owner_id, source_system) DO UPDATE SET
        status = excluded.status,
        account_handle = excluded.account_handle,
        last_synced_at = excluded.last_synced_at,
        last_error = excluded.last_error
    `);

    for (const u of v1Users) {
      upsertUser.run(
        u.id,
        u.email,
        u.username,
        u.display_name,
        u.avatar_url,
        u.password_hash,
        u.onboarding_completed ?? 0,
        u.is_pro ?? 0,
        u.is_admin ?? 0,
        u.ai_credits_remaining ?? 25,
        u.ai_credits_reset_at,
        u.custom_domain,
        u.affiliate_tags,
        u.taste_vector ?? null,
        u.created_at
      );
      stats.users++;

      const tokens = parseJson<Record<string, any>>(u.google_sync_tokens, {});
      const connectors = [
        { sys: "purchase_hub", status: "ok", handle: null, prune: 1, last: null, err: null },
        { sys: "closet", status: "ok", handle: null, prune: 1, last: null, err: null },
        { sys: "chef", status: "ok", handle: null, prune: 1, last: null, err: null },
        {
          sys: "letterboxd",
          status: tokens.letterboxdUsername ? "ok" : "unconfigured",
          handle: tokens.letterboxdUsername ?? null,
          prune: 0,
          last: tokens.letterboxdLastSyncedAt ?? null,
          err: tokens.letterboxdLastError ?? null,
        },
        {
          sys: "filmaffinity",
          status: tokens.filmaffinityUserId ? "ok" : "unconfigured",
          handle: tokens.filmaffinityUserId ?? null,
          prune: 0,
          last: tokens.filmaffinityLastSyncedAt ?? null,
          err: tokens.filmaffinityLastError ?? null,
        },
        {
          sys: "goodreads",
          status: tokens.goodreadsAuthStatus ?? (tokens.goodreadsUserId ? "ok" : "unconfigured"),
          handle: tokens.goodreadsUserId ?? null,
          prune: 0,
          last: tokens.goodreadsLastSyncedAt ?? null,
          err: tokens.goodreadsLastError ?? null,
        },
        {
          sys: "instagram",
          status: tokens.instagramAuthStatus ?? "unconfigured",
          handle: tokens.instagramUsername ?? null,
          prune: 0,
          last: tokens.instagramLastSyncedAt ?? null,
          err: tokens.instagramLastError ?? null,
        },
      ];
      for (const c of connectors) {
        upsertConnector.run(
          deterministicId("conn", `${u.id}:${c.sys}`),
          u.id,
          c.sys,
          c.status,
          c.handle,
          c.prune,
          c.last,
          c.err
        );
      }
    }

    // Sessions & Accounts
    for (const s of src.prepare(`SELECT * FROM user_sessions`).all() as Array<Record<string, any>>) {
      dst.prepare(`
        INSERT INTO user_sessions (id, user_id, token, expires_at, ip_address, user_agent, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO NOTHING
      `).run(s.id, s.user_id, s.token, s.expires_at, s.ip_address, s.user_agent, s.created_at);
    }
    for (const a of src.prepare(`SELECT * FROM user_accounts`).all() as Array<Record<string, any>>) {
      dst.prepare(`
        INSERT INTO user_accounts (id, user_id, provider, provider_account_id, created_at)
        VALUES (?, ?, ?, ?, ?) ON CONFLICT(id) DO NOTHING
      `).run(a.id, a.user_id, a.provider, a.provider_account_id, a.created_at);
    }

    // Count skipped orphans
    const orphanCount = src.prepare(
      `SELECT count(*) c FROM global_entities ge WHERE NOT EXISTS (SELECT 1 FROM user_saves us WHERE us.entity_id = ge.id)`
    ).get() as { c: number };
    stats.orphansSkipped = orphanCount.c;

    // 2. Active user_saves JOIN global_entities -> items + observations + identifiers + offers
    const saveRows = src.prepare(`
      SELECT us.*,
             ge.entity_key, ge.canonical_external_id, ge.identity_fingerprint,
             ge.brand_or_creator, ge.type_path AS ge_type_path, ge.canonical_url,
             ge.core_type, ge.title, ge.summary, ge.hero_image_url,
             ge.core_structured_data, ge.extended_attributes,
             ge.price_cents, ge.currency, ge.created_at AS ge_created_at, ge.updated_at AS ge_updated_at
      FROM user_saves us
      JOIN global_entities ge ON ge.id = us.entity_id
    `).all() as Array<Record<string, any>>;

    const upsertItem = dst.prepare(`
      INSERT INTO items (
        id, owner_id, kind, subtype, silhouette, title, subtitle, summary,
        brand_or_creator, model, year, primary_domain, hero_image_url, canonical_url,
        aliases_json, stance, consumption_state, consumed_at, consumed_count,
        owner_scope, rating, visibility, is_encrypted, color, material, location_label,
        price_paid_cents, price_paid_currency, acquired_at, warranty_until, personal_notes,
        facets_json, private_state_json, user_overrides_json, created_at, updated_at
      ) VALUES (
        ?, ?, ?, ?, ?, ?, ?, ?,
        ?, ?, ?, ?, ?, ?,
        ?, ?, ?, ?, ?,
        ?, ?, ?, ?, ?, ?, ?,
        ?, ?, ?, ?, ?,
        ?, ?, '{}', ?, ?
      )
      ON CONFLICT(id) DO UPDATE SET
        kind = excluded.kind,
        subtype = excluded.subtype,
        primary_domain = excluded.primary_domain,
        stance = excluded.stance,
        consumption_state = excluded.consumption_state,
        canonical_url = excluded.canonical_url,
        price_paid_cents = excluded.price_paid_cents,
        facets_json = excluded.facets_json,
        private_state_json = excluded.private_state_json,
        updated_at = excluded.updated_at
    `);

    const upsertDomain = dst.prepare(`
      INSERT INTO item_domains (item_id, domain_slug, is_primary, origin, confidence)
      VALUES (?, ?, ?, ?, 1.0)
      ON CONFLICT(item_id, domain_slug) DO UPDATE SET is_primary = excluded.is_primary
    `);

    const upsertTag = dst.prepare(`
      INSERT INTO item_tags (item_id, tag, origin)
      VALUES (?, ?, ?)
      ON CONFLICT(item_id, tag) DO NOTHING
    `);

    const upsertObs = dst.prepare(`
      INSERT INTO item_observations (
        id, owner_id, item_id, source_system, ingestion_channel, source_role,
        external_id, source_url, source_url_hash, is_private_url,
        source_state_json, raw_payload_json, payload_hash, first_seen_at, last_synced_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        source_state_json = excluded.source_state_json,
        last_synced_at = excluded.last_synced_at
    `);

    const insertIdent = dst.prepare(`
      INSERT INTO item_identifiers (
        id, owner_id, item_id, namespace, value, is_work_unique, confidence, observation_id
      ) VALUES (?, ?, ?, ?, ?, ?, 1.0, ?)
      ON CONFLICT DO NOTHING
    `);

    const upsertOffer = dst.prepare(`
      INSERT INTO commerce_offers (
        id, item_id, merchant_slug, merchant_name, offer_url, offer_url_hash,
        price_cents, currency, in_stock, is_preferred
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(item_id, offer_url_hash) DO NOTHING
    `);

    const itemKindMap = new Map<string, ItemKind>();

    for (const row of saveRows) {
      const csd = parseJson<Record<string, any>>(row.core_structured_data, {});
      const ea = parseJson<Record<string, any>>(row.extended_attributes, {});
      const ucv = parseJson<Record<string, any>>(row.user_custom_values, {});
      const rawTags = parseJson<string[]>(row.auto_tags, []);
      const entityKey = String(row.entity_key ?? "");
      const sourceSys = detectSourceSystem(entityKey, ea, csd, ucv, rawTags);

      const isLikelyOwned =
        sourceSys === "purchase_hub" ||
        sourceSys === "closet" ||
        row.has_converted_purchase === 1 ||
        Boolean(ea.owned || ucv.owned);

      const { kind, subtype, silhouette } = classifyKindAndSubtype({
        typePath: row.type_path ?? row.ge_type_path,
        coreType: row.core_type,
        title: row.title,
        summary: row.summary,
        tags: rawTags,
        retailer: csd.retailer ?? ea.retailers ?? null,
        isOwned: isLikelyOwned,
      });
      itemKindMap.set(row.id, kind);

      // Owner scope
      let ownerScope: OwnerScope = "personal";
      const scopeCandidate = String(ea.ownerScope ?? "").toLowerCase();
      if (scopeCandidate === "home" || rawTags.includes("owner:home")) ownerScope = "home";
      else if (scopeCandidate === "family") ownerScope = "family";
      else if (scopeCandidate === "shared") ownerScope = "shared";

      // Domain
      const primaryDomain = inferPrimaryDomain({
        kind,
        subtype,
        title: row.title,
        tags: rawTags,
        category: ea.category ?? null,
      });

      // Brand / Creator SSOT
      let brandOrCreator: string | null = row.brand_or_creator ?? csd.brand ?? csd.author ?? csd.director ?? null;
      if (kind === "product" && subtype === "bicycle" && !brandOrCreator && /\bcannondale\b/i.test(row.title)) {
        brandOrCreator = "Cannondale";
      }
      if (brandOrCreator === "cannondale") brandOrCreator = "Cannondale";

      const model: string | null = csd.modelNumber ?? ea.modelNumber ?? null;
      const yearNum = Number(csd.releaseYear ?? csd.year ?? csd.filmYear);
      const year = Number.isFinite(yearNum) && yearNum > 1800 && yearNum < 2100 ? Math.round(yearNum) : null;

      // Stance, consumption, rating
      let stance: ItemStance = "saved_ref";
      let consumptionState: ConsumptionState | null = null;
      let consumedAt: string | null = null;
      let consumedCount = 0;
      let rating: number | null = null;

      if (sourceSys === "purchase_hub") {
        stance = "owned";
      } else if (sourceSys === "closet") {
        stance = csd.isRetired ? "retired" : "owned";
        consumedCount = Number(ucv.timesWorn ?? csd.wearCount ?? 0) || 0;
        consumedAt = (ucv.lastWorn ?? csd.lastWorn ?? csd.wornDate ?? null) as string | null;
      } else if (sourceSys === "chef") {
        const isKeepStub = row.wishlist === 1 || rawTags.includes("keep-idea");
        stance = isKeepStub ? "none" : "saved_ref";
        consumedCount = Number(csd.timesCooked ?? ea.timesCooked ?? 0) || 0;
        consumedAt = (csd.lastCookedAt ?? null) as string | null;
        consumptionState = isKeepStub ? "idea" : consumedCount > 0 ? "consumed" : "queued";
      } else if (sourceSys === "letterboxd" || sourceSys === "filmaffinity" || kind === "film") {
        if (ucv.watchStatus === "WATCHED") {
          stance = "saved_ref";
          consumptionState = "consumed";
          consumedAt = (ucv.dateWatched ?? null) as string | null;
          consumedCount = ucv.rewatch ? 2 : 1;
        } else if (row.wishlist === 1 || ucv.watchStatus === "WATCHLIST") {
          stance = "wishlist";
          consumptionState = "queued";
        }
        if (typeof ucv.filmaffinityRating10 === "number") {
          rating = Math.min(10, Math.max(0, ucv.filmaffinityRating10));
        } else if (typeof ucv.rating === "number") {
          rating = ucv.rating <= 5 ? Math.min(10, ucv.rating * 2) : Math.min(10, ucv.rating);
        }
      } else if (sourceSys === "goodreads" || kind === "book") {
        const hasPh = Boolean(ea.purchaseHubProductId || (Array.isArray(ea.mergedPurchaseHubIds) && ea.mergedPurchaseHubIds.length > 0));
        const isOwned = Boolean(ea.owned || ucv.owned || hasPh || row.has_converted_purchase === 1);
        if (isOwned) stance = "owned";
        else if (row.wishlist === 1 || ucv.readingStatus === "WANT_TO_READ" || ucv.shelf === "to-read") stance = "wishlist";
        else stance = "saved_ref";

        if (ucv.readingStatus === "FINISHED" || ucv.shelf === "read") consumptionState = "consumed";
        else if (ucv.readingStatus === "READING" || ucv.shelf === "currently-reading") consumptionState = "in_progress";
        else if (ucv.readingStatus === "WANT_TO_READ" || ucv.shelf === "to-read") consumptionState = "queued";
        consumedAt = (ucv.dateRead ?? null) as string | null;
        const r = ucv.myRating ?? ucv.rating;
        if (typeof r === "number") {
          rating = r <= 5 ? Math.min(10, r * 2) : Math.min(10, r);
        }
      } else if (sourceSys === "instagram") {
        stance = "saved_ref";
      } else {
        stance = row.has_converted_purchase === 1 ? "owned" : row.wishlist === 1 ? "wishlist" : "saved_ref";
      }

      // Real paid prices ONLY (strip fake $3.99 / $18.99 placeholders)
      const isRealPaidSource =
        sourceSys === "purchase_hub" ||
        sourceSys === "closet" ||
        (row.has_converted_purchase === 1 && !["letterboxd", "filmaffinity", "goodreads"].includes(sourceSys));
      const pricePaidCents = isRealPaidSource && typeof row.price_cents === "number" && row.price_cents > 0 ? row.price_cents : null;
      const pricePaidCurrency = pricePaidCents !== null ? (row.currency ?? "EUR") : null;

      const acquiredAt: string | null =
        (ea.firstBought ?? csd.purchaseDate ?? ucv.purchaseDate ?? null) as string | null;
      const warrantyUntil: string | null =
        kind === "software" ? null : ((ea.warrantyUntil ?? csd.warrantyUntil ?? null) as string | null);

      const canonicalUrl = cleanPublicUrl(row.canonical_url);
      const aliases = Array.isArray(csd.aliases) ? csd.aliases.filter((x: unknown) => typeof x === "string") : [];

      const { facets, privateState } = buildFacetsAndPrivateState(kind, csd, ea, ucv);
      const isEncrypted = row.is_private_memo === 1 && typeof row.personal_notes === "string" && row.personal_notes.startsWith("enc:v1:") ? 1 : 0;

      upsertItem.run(
        row.id,
        row.user_id,
        kind,
        subtype,
        silhouette,
        row.private_title ?? row.title,
        null,
        row.summary,
        brandOrCreator,
        model,
        year,
        primaryDomain,
        row.hero_image_url,
        canonicalUrl,
        JSON.stringify(aliases),
        stance,
        consumptionState,
        consumedAt,
        consumedCount,
        ownerScope,
        rating,
        isEncrypted ? "PRIVATE" : (row.visibility ?? "PRIVATE"),
        isEncrypted,
        csd.color ?? null,
        csd.material ?? null,
        ea.location ?? csd.location ?? null,
        pricePaidCents,
        pricePaidCurrency,
        acquiredAt,
        warrantyUntil,
        row.personal_notes,
        JSON.stringify(facets),
        JSON.stringify(privateState),
        row.created_at,
        row.ge_updated_at ?? row.created_at
      );
      stats.items++;

      if (primaryDomain) {
        upsertDomain.run(row.id, primaryDomain, 1, "synced");
      }

      // Clean tags (drop owner:*, letterboxd, goodreads)
      for (const t of rawTags) {
        const clean = t.trim();
        if (!clean) continue;
        const lower = clean.toLowerCase();
        if (lower.startsWith("owner:") || lower === "letterboxd" || lower === "goodreads") continue;
        upsertTag.run(row.id, clean, sourceSys === "manual" ? "manual" : "synced");
      }

      // --- Observations & Identifiers ---
      const v1Sources = src
        .prepare(`SELECT * FROM entity_sources WHERE entity_id = ?`)
        .all(row.entity_id) as Array<Record<string, any>>;

      // Purchase Hub observations (unpack mergedPurchaseHubIds!)
      const phIds: string[] = Array.isArray(ea.mergedPurchaseHubIds)
        ? ea.mergedPurchaseHubIds.filter((x: unknown): x is string => typeof x === "string")
        : typeof ea.purchaseHubProductId === "string"
        ? [ea.purchaseHubProductId]
        : entityKey.startsWith("purchase-hub:")
        ? [entityKey.slice("purchase-hub:".length)]
        : [];

      const gmailSourceUrl =
        v1Sources.find((s) => isPrivateUrl(s.source_url))?.source_url ??
        (isPrivateUrl(row.canonical_url) ? row.canonical_url : null);

      for (const pid of phIds) {
        const obsId = deterministicId("obs", `${row.user_id}:purchase_hub:${pid}`);
        upsertObs.run(
          obsId,
          row.user_id,
          row.id,
          "purchase_hub",
          "sync",
          "authoritative_ownership",
          pid,
          gmailSourceUrl,
          gmailSourceUrl ? sha256(gmailSourceUrl) : null,
          gmailSourceUrl && isPrivateUrl(gmailSourceUrl) ? 1 : 0,
          JSON.stringify({
            retailers: ea.retailers ?? csd.retailer ?? null,
            firstBought: ea.firstBought ?? null,
            lastBought: ea.lastBought ?? null,
            warrantyUntil: ea.warrantyUntil ?? null,
          }),
          JSON.stringify({ entityKey, csd, ea }),
          sha256(`${pid}:${row.ge_updated_at}`),
          row.created_at,
          row.ge_updated_at ?? row.created_at
        );
        stats.observations++;

        insertIdent.run(
          deterministicId("ident", `${row.id}:purchase_hub:${pid}`),
          row.user_id,
          row.id,
          "purchase_hub",
          pid,
          0,
          obsId
        );
        stats.identifiers++;
      }

      // Goodreads observation (including 4 merged books!)
      if (sourceSys === "goodreads" || ucv.goodreadsBookId) {
        const grId = String(ucv.goodreadsBookId ?? csd.goodreadsId ?? row.canonical_external_id?.replace(/^goodreads:/, "") ?? row.id);
        const obsId = deterministicId("obs", `${row.user_id}:goodreads:${grId}`);
        upsertObs.run(
          obsId,
          row.user_id,
          row.id,
          "goodreads",
          "sync",
          "consumption_log",
          grId,
          cleanPublicUrl(row.canonical_url),
          null,
          0,
          JSON.stringify({
            shelf: ucv.shelf ?? null,
            readingStatus: ucv.readingStatus ?? null,
            goodreadsShelves: ucv.goodreadsShelves ?? [],
            dateAdded: ucv.dateAdded ?? null,
            dateRead: ucv.dateRead ?? null,
            nativeRating: ucv.myRating ?? ucv.rating ?? null,
          }),
          JSON.stringify(ucv),
          sha256(`gr:${grId}`),
          row.created_at,
          row.ge_updated_at ?? row.created_at
        );
        stats.observations++;
        if (ucv.goodreadsBookId || csd.goodreadsId) {
          insertIdent.run(
            deterministicId("ident", `${row.id}:goodreads:${grId}`),
            row.user_id,
            row.id,
            "goodreads",
            grId,
            1,
            obsId
          );
          stats.identifiers++;
        }
        if (typeof csd.isbn === "string" && csd.isbn.length >= 10) {
          const ns = csd.isbn.length === 13 ? "isbn13" : "isbn10";
          insertIdent.run(
            deterministicId("ident", `${row.id}:${ns}:${csd.isbn}`),
            row.user_id,
            row.id,
            ns,
            csd.isbn,
            1,
            obsId
          );
          stats.identifiers++;
        }
      }

      // Letterboxd / FilmAffinity / Wikipedia merged film
      if (sourceSys === "letterboxd" || typeof csd.letterboxdUrl === "string") {
        const lbExt =
          typeof csd.letterboxdUrl === "string"
            ? csd.letterboxdUrl
            : row.canonical_external_id ?? row.id;
        const obsId = deterministicId("obs", `${row.user_id}:letterboxd:${lbExt}`);
        upsertObs.run(
          obsId,
          row.user_id,
          row.id,
          "letterboxd",
          "sync",
          "consumption_log",
          lbExt,
          cleanPublicUrl(csd.letterboxdUrl ?? row.canonical_url),
          null,
          0,
          JSON.stringify({
            watchStatus: ucv.watchStatus ?? null,
            dateWatched: ucv.dateWatched ?? null,
            rewatch: ucv.rewatch ?? false,
            nativeRating5: ucv.rating ?? null,
            letterboxdTags: ucv.letterboxdTags ?? [],
          }),
          JSON.stringify({ csd, ucv }),
          sha256(`lb:${lbExt}`),
          row.created_at,
          row.ge_updated_at ?? row.created_at
        );
        stats.observations++;

        if (typeof row.canonical_external_id === "string") {
          if (row.canonical_external_id.startsWith("tmdb:movie:")) {
            insertIdent.run(
              deterministicId("ident", `${row.id}:tmdb_movie:${row.canonical_external_id}`),
              row.user_id,
              row.id,
              "tmdb_movie",
              row.canonical_external_id.slice("tmdb:movie:".length),
              1,
              obsId
            );
            stats.identifiers++;
          } else if (row.canonical_external_id.startsWith("wiki:")) {
            insertIdent.run(
              deterministicId("ident", `${row.id}:wikipedia:${row.canonical_external_id}`),
              row.user_id,
              row.id,
              "wikipedia",
              row.canonical_external_id.slice("wiki:".length),
              1,
              obsId
            );
            stats.identifiers++;
          }
        }
      }

      // Closet observation
      if (sourceSys === "closet") {
        const obsId = deterministicId("obs", `${row.user_id}:closet:${entityKey}`);
        const srcUrl = v1Sources[0]?.source_url ?? row.canonical_url ?? null;
        upsertObs.run(
          obsId,
          row.user_id,
          row.id,
          "closet",
          "sync",
          "authoritative_wardrobe",
          entityKey,
          srcUrl,
          srcUrl ? sha256(srcUrl) : null,
          isPrivateUrl(srcUrl) ? 1 : 0,
          JSON.stringify({
            timesWorn: consumedCount,
            lastWorn: consumedAt,
            inLaundry: privateState.inLaundry ?? false,
          }),
          JSON.stringify(csd),
          sha256(`closet:${entityKey}:${row.ge_updated_at}`),
          row.created_at,
          row.ge_updated_at ?? row.created_at
        );
        stats.observations++;
        const ns = kind === "outfit" ? "closet_outfit" : "closet_garment";
        insertIdent.run(
          deterministicId("ident", `${row.id}:${ns}:${entityKey}`),
          row.user_id,
          row.id,
          ns,
          entityKey.replace(/^(garment|outfit):/, ""),
          0,
          obsId
        );
        stats.identifiers++;
      }

      // Chef observation
      if (sourceSys === "chef") {
        const slug = entityKey.replace(/^recipe:/, "");
        const obsId = deterministicId("obs", `${row.user_id}:chef:${slug}`);
        const chefUrl = v1Sources.find((s) => isPrivateUrl(s.source_url))?.source_url ?? (isPrivateUrl(row.canonical_url) ? row.canonical_url : null);
        const pubUrl = cleanPublicUrl(row.canonical_url);
        const usedUrl = pubUrl ?? chefUrl;
        upsertObs.run(
          obsId,
          row.user_id,
          row.id,
          "chef",
          "sync",
          "authoritative_recipe",
          slug,
          usedUrl,
          usedUrl ? sha256(usedUrl) : null,
          usedUrl && isPrivateUrl(usedUrl) ? 1 : 0,
          JSON.stringify({
            timesCooked: consumedCount,
            lastCookedAt: consumedAt,
            sourceType: csd.sourceType ?? null,
          }),
          JSON.stringify({ csd, ea }),
          sha256(`chef:${slug}`),
          row.created_at,
          row.ge_updated_at ?? row.created_at
        );
        stats.observations++;
      }

      // Instagram observation
      if (sourceSys === "instagram") {
        const shortcode = entityKey.replace(/^instagram:/, "");
        const obsId = deterministicId("obs", `${row.user_id}:instagram:${shortcode}`);
        const igUrl = cleanPublicUrl(row.canonical_url) ?? (ea.instagram as any)?.permalink ?? null;
        upsertObs.run(
          obsId,
          row.user_id,
          row.id,
          "instagram",
          "sync",
          "reference_clip",
          shortcode,
          igUrl,
          igUrl ? sha256(igUrl) : null,
          0,
          JSON.stringify({ collections: (ea.instagram as any)?.collections ?? [] }),
          JSON.stringify(ea.instagram ?? ea),
          sha256(`ig:${shortcode}`),
          row.created_at,
          row.ge_updated_at ?? row.created_at
        );
        stats.observations++;
        insertIdent.run(
          deterministicId("ident", `${row.id}:ig_shortcode:${shortcode}`),
          row.user_id,
          row.id,
          "ig_shortcode",
          shortcode,
          0,
          obsId
        );
        stats.identifiers++;
      }

      // Fallback manual/omnibox observation when no specific observation created yet
      if (!["purchase_hub", "goodreads", "letterboxd", "closet", "chef", "instagram"].includes(sourceSys)) {
        const obsId = deterministicId("obs", `${row.user_id}:${sourceSys}:${row.id}`);
        const pubUrl = cleanPublicUrl(row.canonical_url);
        upsertObs.run(
          obsId,
          row.user_id,
          row.id,
          sourceSys,
          "omnibox",
          "manual_record",
          row.canonical_external_id ?? row.id,
          pubUrl,
          pubUrl ? sha256(pubUrl) : null,
          0,
          JSON.stringify(ucv),
          JSON.stringify(csd),
          sha256(`manual:${row.id}`),
          row.created_at,
          row.ge_updated_at ?? row.created_at
        );
        stats.observations++;
      }

      // Commerce Offers: real public retail URLs ONLY (Closet store URLs, verified public product links)
      const offerCandidates: Array<{ seller: string; url: string; price: number | null; currency: string; inStock: number }> = [];
      if (sourceSys === "closet" && canonicalUrl) {
        offerCandidates.push({
          seller: brandOrCreator ?? "Retailer",
          url: canonicalUrl,
          price: typeof row.price_cents === "number" && row.price_cents > 0 ? row.price_cents : null,
          currency: row.currency ?? "CHF",
          inStock: 1,
        });
      }
      for (const es of v1Sources) {
        const cleaned = cleanPublicUrl(es.source_url);
        if (!cleaned) continue;
        // Skip synthetic Bookshop/MUBI/Discogs/Google search or Instagram permalinks as commerce offers
        if (/instagram\.com|letterboxd\.com|goodreads\.com|claudiaandjulia\.com/i.test(cleaned)) continue;
        offerCandidates.push({
          seller: String(es.seller_name ?? "Retailer"),
          url: cleaned,
          price:
            !["letterboxd", "filmaffinity", "goodreads"].includes(sourceSys) &&
            typeof es.price_cents === "number" &&
            es.price_cents > 0
              ? es.price_cents
              : null,
          currency: String(es.currency ?? "EUR"),
          inStock: es.in_stock ?? 1,
        });
      }
      for (let i = 0; i < offerCandidates.length; i++) {
        const off = offerCandidates[i];
        const urlHash = sha256(off.url);
        upsertOffer.run(
          deterministicId("offer", `${row.id}:${urlHash}`),
          row.id,
          normalizeMerchantSlug(off.seller),
          off.seller,
          off.url,
          urlHash,
          off.price,
          off.currency,
          off.inStock,
          i === 0 ? 1 : 0
        );
        stats.commerceOffers++;
      }
    }

    // 3. smart_lists -> collections (parents before children at arbitrary nesting depth)
    const rawV1Lists = src.prepare(`SELECT * FROM smart_lists ORDER BY position_index`).all() as Array<Record<string, any>>;
    const v1Lists = sortListsTopologically(rawV1Lists);
    const upsertCollection = dst.prepare(`
      INSERT INTO collections (
        id, owner_id, parent_id, position_index, title, slug, description,
        default_layout, visibility, is_paywalled, access_price_cents,
        external_sync_target, query_spec_json, cached_item_count, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)
      ON CONFLICT(id) DO UPDATE SET
        title = excluded.title,
        visibility = excluded.visibility,
        query_spec_json = excluded.query_spec_json
    `);

    for (const l of v1Lists) {
      upsertCollection.run(
        l.id,
        l.user_id,
        l.parent_id,
        l.position_index ?? 0,
        l.title,
        l.slug,
        l.description,
        l.default_layout,
        l.visibility ?? "PRIVATE",
        l.is_paywalled ?? 0,
        l.access_price_cents,
        l.external_sync_target ?? "NONE",
        parseAutoRulesToQuerySpec(l.slug, l.auto_rules),
        l.created_at
      );
      stats.collections++;
    }

    // list_items -> collection_items (strip noisy upstream Purchase Hub section_header like "Espresso Setup" on cycling bags? Keep clean)
    const v1ListItems = src.prepare(`
      SELECT li.* FROM list_items li
      JOIN user_saves us ON us.id = li.save_id
      JOIN smart_lists sl ON sl.id = li.list_id
    `).all() as Array<Record<string, any>>;
    const upsertColItem = dst.prepare(`
      INSERT INTO collection_items (
        id, collection_id, item_id, membership_mode, position_index,
        section_header, curator_note, is_pinned, added_at
      ) VALUES (?, ?, ?, 'include', ?, ?, ?, ?, ?)
      ON CONFLICT(collection_id, item_id) DO UPDATE SET
        position_index = excluded.position_index,
        is_pinned = excluded.is_pinned
    `);

    for (const li of v1ListItems) {
      // Avoid propagating noisy Purchase Hub "Espresso Setup" section_header on cycling accessories
      const kind = itemKindMap.get(li.save_id);
      const cleanSection =
        li.section_header === "Espresso Setup" && kind === "product"
          ? null
          : li.section_header;
      upsertColItem.run(
        li.id,
        li.list_id,
        li.save_id,
        li.position_index ?? 0,
        cleanSection,
        li.curator_note,
        li.is_pinned ?? 0,
        li.added_at
      );
      stats.collectionItems++;
    }

    // Update cached_item_count on all collections
    for (const l of v1Lists) {
      const members = resolveCollectionItemIds(dst, l.id);
      dst.prepare(`UPDATE collections SET cached_item_count = ? WHERE id = ?`).run(members.length, l.id);
    }

    // 4. entry_connections -> item_edges
    const v1Conns = src.prepare(`
      SELECT ec.* FROM entry_connections ec
      JOIN user_saves s1 ON s1.id = ec.source_save_id
      JOIN user_saves s2 ON s2.id = ec.target_save_id
    `).all() as Array<Record<string, any>>;
    const upsertEdge = dst.prepare(`
      INSERT INTO item_edges (
        id, owner_id, from_item_id, to_item_id, relation_type,
        origin, source_system, confidence, weight, is_symmetric, status, note, metadata_json, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?, ?)
      ON CONFLICT(from_item_id, to_item_id, relation_type) DO NOTHING
    `);

    for (const ec of v1Conns) {
      if (ec.source_save_id === ec.target_save_id) continue;
      let fromId = String(ec.source_save_id);
      let toId = String(ec.target_save_id);
      let relationType = String(ec.connection_type);
      let origin: "manual" | "synced" = "manual";
      let sourceSystem: string | null = null;
      let isSymmetric = 0;

      if (relationType === "WORN_ON") {
        relationType = "WORN_IN";
        origin = "synced";
        sourceSystem = "closet";
        isSymmetric = 0;
        const fromKind = itemKindMap.get(fromId);
        const toKind = itemKindMap.get(toId);
        if (fromKind === "outfit" && toKind === "garment") {
          [fromId, toId] = [toId, fromId];
        }
      } else if (relationType === "PAIRED_WITH") {
        const note = String(ec.context_note ?? "");
        const isAutoCoWear = /^Co-worn together|^Worn in /i.test(note);
        if (isAutoCoWear) {
          relationType = "CO_WORN_WITH";
          origin = "synced";
          sourceSystem = "closet";
        } else {
          relationType = "PAIRS_WITH";
          origin = "manual";
        }
        isSymmetric = 1;
        if (fromId > toId) {
          [fromId, toId] = [toId, fromId];
        }
      } else if (relationType === "COMPLEMENTARY_TO") {
        relationType = "USED_WITH";
        isSymmetric = 1;
        if (fromId > toId) {
          [fromId, toId] = [toId, fromId];
        }
      } else if (relationType === "MATERIAL_VARIANT") {
        relationType = "VARIANT_OF";
        isSymmetric = 0;
      } else if (relationType === "EVOLUTION_OF") {
        relationType = "REPLACED_BY";
        isSymmetric = 0;
      } else if (relationType === "DERIVATION_OF") {
        relationType = "ABOUT";
        isSymmetric = 0;
      } else if (relationType === "COUNTERPOINT_TO") {
        relationType = "COUNTERPOINT_TO";
        isSymmetric = 1;
        if (fromId > toId) {
          [fromId, toId] = [toId, fromId];
        }
      } else if (["INSPIRED_BY", "SOUNDTRACK_TO", "CONSUMED_AT"].includes(relationType)) {
        isSymmetric = 0;
      } else if (!VALID_RELATION_CODES.has(relationType)) {
        relationType = "PAIRS_WITH";
        isSymmetric = 1;
        if (fromId > toId) {
          [fromId, toId] = [toId, fromId];
        }
      } else {
        const relSeed = RELATION_TYPE_SEEDS.find((r) => r.code === relationType);
        if (relSeed?.isSymmetric) {
          isSymmetric = 1;
          if (fromId > toId) {
            [fromId, toId] = [toId, fromId];
          }
        }
      }

      upsertEdge.run(
        deterministicId("edge", `${fromId}:${toId}:${relationType}`),
        ec.user_id,
        fromId,
        toId,
        relationType,
        origin,
        sourceSystem,
        ec.confidence ?? 1.0,
        ec.weight ?? 1.0,
        isSymmetric,
        ec.context_note ?? null,
        ec.metadata ?? "{}",
        ec.created_at
      );
      stats.edges++;
    }

    // 5. Rebuild FTS5 index for all active non-encrypted items
    const activeIds = dst.prepare(`SELECT id FROM items WHERE is_encrypted = 0 AND archived_at IS NULL`).all() as Array<{ id: string }>;
    for (const { id } of activeIds) {
      syncItemToFts(dst, id);
      stats.ftsRows++;
    }
  });

  runTxn();
  src.close();
  dst.close();
  return stats;
}

if (import.meta.main) {
  const args = process.argv.slice(2);
  const srcIdx = args.indexOf("--source");
  const tgtIdx = args.indexOf("--target");
  if (srcIdx === -1 || tgtIdx === -1 || !args[srcIdx + 1] || !args[tgtIdx + 1]) {
    console.error("Usage: bun run scripts/migrate_v1_to_v2.ts --source <v1.db> --target <v2.db>");
    process.exit(1);
  }
  const result = migrateV1ToV2(args[srcIdx + 1], args[tgtIdx + 1]);
  console.log("Migration complete:", JSON.stringify(result, null, 2));
}
