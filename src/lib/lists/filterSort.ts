export type BoardSortKey =
  | "default"
  | "newest"
  | "oldest"
  | "title"
  | "creator"
  | "price_asc"
  | "price_desc"
  | "rating_desc";

export type StanceFilter = "all" | "owned" | "wishlist" | "saved";

export interface BoardFilterOptions {
  query?: string;
  sortBy?: BoardSortKey;
  missingImageOnly?: boolean;
  stance?: StanceFilter;
  kind?: string | null;
  tag?: string | null;
  source?: string | null;
}

export interface FacetBucket {
  id: string;
  label: string;
  count: number;
}

export interface FilterFacets {
  kinds: FacetBucket[];
  tags: Array<{ tag: string; count: number }>;
  sources: FacetBucket[];
  stanceCounts: {
    owned: number;
    wishlist: number;
    saved: number;
  };
  missingImageCount: number;
}

export function countMissingImages(items: Array<{ entity?: any }>): number {
  let count = 0;
  for (const item of items) {
    const url = item.entity?.heroImageUrl;
    if (typeof url !== "string" || url.trim().length === 0) {
      count++;
    }
  }
  return count;
}

function resolveDisplayTitle(item: { save: any; entity?: any }): string {
  return String(item.save?.privateTitle || item.entity?.title || "").trim();
}

function resolveCreatedMs(item: { save: any }): number {
  const raw = item.save?.createdAt;
  if (!raw) return 0;
  const ms = new Date(raw).getTime();
  return Number.isFinite(ms) ? ms : 0;
}

function resolveItemRating(item: { save: any; entity?: any }): number {
  const custom = (item.save?.userCustomValues as Record<string, any> | null) || {};
  const structured = (item.entity?.coreStructuredData as Record<string, any> | null) || {};
  const raw = custom.rating ?? custom.myRating ?? structured.rating;
  const num = typeof raw === "string" ? Number(raw) : raw;
  return typeof num === "number" && Number.isFinite(num) ? num : -1;
}

export function resolveItemStance(item: { save: any; entity?: any }): "owned" | "wishlist" | "saved" {
  if (item.save?.wishlist) return "wishlist";
  const ext = (item.entity?.extendedAttributes as Record<string, any> | null) || {};
  const custom = (item.save?.userCustomValues as Record<string, any> | null) || {};
  const stanceRaw = typeof ext.stance === "string" ? ext.stance.toLowerCase() : "";

  if (stanceRaw === "wishlist") return "wishlist";
  if (
    stanceRaw === "owned" ||
    Boolean(custom.owned) ||
    ext.source === "purchase-hub" ||
    Boolean(ext.purchaseHubProductId)
  ) {
    return "owned";
  }

  const obs = Array.isArray(ext.observations) ? ext.observations : [];
  if (
    obs.some(
      (o: any) =>
        o?.sourceSystem === "purchase-hub" ||
        (o?.sourceSystem === "closet" &&
          (o?.sourceRole === "authoritative_wardrobe" || ext.v2Kind === "garment" || ext.v2Kind === "outfit"))
    )
  ) {
    return "owned";
  }

  return "saved";
}

const KIND_LABELS: Record<string, string> = {
  book: "Books",
  film: "Films",
  place: "Places",
  garment: "Garments",
  outfit: "Outfits",
  recipe: "Recipes",
  music: "Music",
  product: "Products",
  wine: "Wine",
  game: "Games",
  artwork: "Art",
  note: "Notes",
  media_clip: "Media",
  creator: "Creators",
  kit: "Kits",
  software: "Software",
  link: "Links",
};

export function resolveItemKindBucket(item: { save: any; entity?: any }): { id: string; label: string } {
  const ext = (item.entity?.extendedAttributes as Record<string, any> | null) || {};
  const v2Kind = typeof ext.v2Kind === "string" ? ext.v2Kind.toLowerCase().trim() : "";
  if (v2Kind && KIND_LABELS[v2Kind]) {
    return { id: v2Kind, label: KIND_LABELS[v2Kind] };
  }

  const tp = String(item.entity?.typePath || item.save?.typePath || "").toLowerCase();
  const core = String(item.entity?.coreType || "").toUpperCase();

  let id = "product";
  if (core === "BOOK" || tp.startsWith("/product/book")) id = "book";
  else if (core === "FILM" || tp.startsWith("/media/film")) id = "film";
  else if (core === "PLACE" || tp === "/place" || tp.startsWith("/place/")) id = "place";
  else if (core === "GARMENT" || tp.includes("/garment")) id = "garment";
  else if (core === "OUTFIT" || tp.startsWith("/style/outfit")) id = "outfit";
  else if (core === "RECIPE" || tp.startsWith("/culinary/recipe")) id = "recipe";
  else if (core === "MUSIC" || tp.startsWith("/media/music")) id = "music";
  else if (core === "WINE" || tp.includes("/wine")) id = "wine";
  else if (core === "GAME" || tp.startsWith("/media/videogame") || tp.includes("/game")) id = "game";
  else if (tp.startsWith("/quote") || core === "NOTE") id = "note";
  else if (tp.startsWith("/link") || core === "LINK") id = "link";
  else if (ext.instagram || tp.includes("/instagram") || tp.startsWith("/media/")) id = "media_clip";

  return { id, label: KIND_LABELS[id] || "Other" };
}

const SOURCE_LABELS: Record<string, string> = {
  closet: "Closet",
  "purchase-hub": "My Stuff",
  instagram: "Instagram",
  goodreads: "Goodreads",
  letterboxd: "Letterboxd",
  filmaffinity: "FilmAffinity",
  chef: "Chef",
  manual: "Manual",
};

export function resolveItemSourceBucket(item: { save: any; entity?: any }): { id: string; label: string } {
  const ext = (item.entity?.extendedAttributes as Record<string, any> | null) || {};
  const obs = Array.isArray(ext.observations) ? ext.observations : [];
  const rawSystem =
    String(obs[0]?.sourceSystem || ext.source || "").toLowerCase().trim();

  let id = "manual";
  if (rawSystem.includes("closet") || Boolean(ext.closetGarmentId)) id = "closet";
  else if (rawSystem.includes("purchase") || Boolean(ext.purchaseHubProductId)) id = "purchase-hub";
  else if (rawSystem.includes("instagram") || Boolean(ext.instagram)) id = "instagram";
  else if (rawSystem.includes("goodreads")) id = "goodreads";
  else if (rawSystem.includes("letterboxd")) id = "letterboxd";
  else if (rawSystem.includes("filmaffinity")) id = "filmaffinity";
  else if (rawSystem.includes("chef")) id = "chef";
  else {
    const url = String(item.entity?.canonicalUrl || "").toLowerCase();
    if (url.includes("instagram.com")) id = "instagram";
    else if (url.includes("goodreads.com")) id = "goodreads";
    else if (url.includes("letterboxd.com")) id = "letterboxd";
    else if (url.includes("filmaffinity.com")) id = "filmaffinity";
  }

  return { id, label: SOURCE_LABELS[id] || "Manual" };
}

export function extractFilterFacets(items: Array<{ save: any; entity?: any }>): FilterFacets {
  const kindCounts = new Map<string, { label: string; count: number }>();
  const sourceCounts = new Map<string, { label: string; count: number }>();
  const tagMap = new Map<string, { tag: string; count: number }>();
  const stanceCounts = { owned: 0, wishlist: 0, saved: 0 };
  let missingImageCount = 0;

  for (const item of items) {
    const img = item.entity?.heroImageUrl;
    if (typeof img !== "string" || img.trim().length === 0) {
      missingImageCount++;
    }

    const stance = resolveItemStance(item);
    stanceCounts[stance]++;

    const kb = resolveItemKindBucket(item);
    const prevK = kindCounts.get(kb.id);
    kindCounts.set(kb.id, { label: kb.label, count: (prevK?.count || 0) + 1 });

    const sb = resolveItemSourceBucket(item);
    const prevS = sourceCounts.get(sb.id);
    sourceCounts.set(sb.id, { label: sb.label, count: (prevS?.count || 0) + 1 });

    const tags = Array.isArray(item.save?.autoTags) ? item.save.autoTags : [];
    for (const rawTag of tags) {
      const clean = String(rawTag || "").replace(/^#+/, "").trim();
      if (!clean) continue;
      const key = clean.toLowerCase();
      const prevT = tagMap.get(key);
      tagMap.set(key, { tag: prevT?.tag || clean, count: (prevT?.count || 0) + 1 });
    }
  }

  const kinds: FacetBucket[] = Array.from(kindCounts.entries())
    .map(([id, v]) => ({ id, label: v.label, count: v.count }))
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));

  const sources: FacetBucket[] = Array.from(sourceCounts.entries())
    .map(([id, v]) => ({ id, label: v.label, count: v.count }))
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));

  const tags = Array.from(tagMap.values())
    .sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag))
    .slice(0, 14);

  return {
    kinds,
    tags,
    sources,
    stanceCounts,
    missingImageCount,
  };
}

export function countActiveFilters(opts: BoardFilterOptions): number {
  let count = 0;
  if (opts.query?.trim()) count++;
  if (opts.sortBy && opts.sortBy !== "default") count++;
  if (opts.missingImageOnly) count++;
  if (opts.stance && opts.stance !== "all") count++;
  if (opts.kind) count++;
  if (opts.tag) count++;
  if (opts.source) count++;
  return count;
}

export function filterAndSortBoardItems<T extends { save: any; entity?: any }>(
  items: T[],
  opts: BoardFilterOptions
): T[] {
  const query = (opts.query || "").trim().toLowerCase();
  const sortBy = opts.sortBy || "default";
  const missingImageOnly = Boolean(opts.missingImageOnly);
  const stance = opts.stance || "all";
  const kind = opts.kind ? opts.kind.toLowerCase().trim() : null;
  const tag = opts.tag ? opts.tag.replace(/^#+/, "").toLowerCase().trim() : null;
  const source = opts.source ? opts.source.toLowerCase().trim() : null;

  const hasFilter =
    missingImageOnly ||
    Boolean(query) ||
    stance !== "all" ||
    Boolean(kind) ||
    Boolean(tag) ||
    Boolean(source);

  let out = items;

  if (hasFilter) {
    out = items.filter((item) => {
      if (missingImageOnly) {
        const img = item.entity?.heroImageUrl;
        if (typeof img === "string" && img.trim().length > 0) return false;
      }

      if (stance !== "all" && resolveItemStance(item) !== stance) {
        return false;
      }

      if (kind && resolveItemKindBucket(item).id !== kind) {
        return false;
      }

      if (source && resolveItemSourceBucket(item).id !== source) {
        return false;
      }

      if (tag) {
        const tags = Array.isArray(item.save?.autoTags) ? item.save.autoTags : [];
        const matchedTag = tags.some(
          (t: unknown) => String(t || "").replace(/^#+/, "").trim().toLowerCase() === tag
        );
        if (!matchedTag) return false;
      }

      if (query) {
        const s = (item.entity?.coreStructuredData as Record<string, any> | null) || {};
        const tags = Array.isArray(item.save?.autoTags) ? item.save.autoTags.join(" ") : "";
        const hay = [
          resolveDisplayTitle(item),
          item.entity?.brandOrCreator,
          item.entity?.summary,
          item.save?.personalNotes,
          tags,
          s.city,
          s.neighborhood,
          s.cuisine,
        ]
          .filter(Boolean)
          .join(" ")
          .toLowerCase();

        if (!hay.includes(query)) return false;
      }

      return true;
    });
  } else {
    out = [...items];
  }

  if (sortBy === "default") {
    return out;
  }

  const sorted = [...out];
  sorted.sort((a, b) => {
    switch (sortBy) {
      case "newest":
        return resolveCreatedMs(b) - resolveCreatedMs(a);
      case "oldest":
        return resolveCreatedMs(a) - resolveCreatedMs(b);
      case "title":
        return resolveDisplayTitle(a).localeCompare(resolveDisplayTitle(b));
      case "creator": {
        const ca = String(a.entity?.brandOrCreator || "\uffff").trim();
        const cb = String(b.entity?.brandOrCreator || "\uffff").trim();
        return ca.localeCompare(cb) || resolveDisplayTitle(a).localeCompare(resolveDisplayTitle(b));
      }
      case "price_asc": {
        const pa = typeof a.entity?.priceCents === "number" ? a.entity.priceCents : Number.POSITIVE_INFINITY;
        const pb = typeof b.entity?.priceCents === "number" ? b.entity.priceCents : Number.POSITIVE_INFINITY;
        return pa - pb || resolveDisplayTitle(a).localeCompare(resolveDisplayTitle(b));
      }
      case "price_desc": {
        const pa = typeof a.entity?.priceCents === "number" ? a.entity.priceCents : -1;
        const pb = typeof b.entity?.priceCents === "number" ? b.entity.priceCents : -1;
        return pb - pa || resolveDisplayTitle(a).localeCompare(resolveDisplayTitle(b));
      }
      case "rating_desc":
        return (
          resolveItemRating(b) - resolveItemRating(a) ||
          resolveDisplayTitle(a).localeCompare(resolveDisplayTitle(b))
        );
      default:
        return 0;
    }
  });

  return sorted;
}
