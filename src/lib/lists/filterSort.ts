export type BoardSortKey =
  | "default"
  | "newest"
  | "title"
  | "creator"
  | "price_asc"
  | "price_desc";

export interface BoardFilterOptions {
  query?: string;
  sortBy?: BoardSortKey;
  missingImageOnly?: boolean;
}

export function countMissingImages(items: Array<{ entity: any }>): number {
  let count = 0;
  for (const item of items) {
    const url = item.entity?.heroImageUrl;
    if (typeof url !== "string" || url.trim().length === 0) {
      count++;
    }
  }
  return count;
}

function resolveDisplayTitle(item: { save: any; entity: any }): string {
  return String(item.save?.privateTitle || item.entity?.title || "").trim();
}

function resolveCreatedMs(item: { save: any }): number {
  const raw = item.save?.createdAt;
  if (!raw) return 0;
  const ms = new Date(raw).getTime();
  return Number.isFinite(ms) ? ms : 0;
}

export function filterAndSortBoardItems<T extends { save: any; entity: any }>(
  items: T[],
  opts: BoardFilterOptions
): T[] {
  const query = (opts.query || "").trim().toLowerCase();
  const sortBy = opts.sortBy || "default";
  const missingImageOnly = Boolean(opts.missingImageOnly);

  let out = items;

  if (missingImageOnly || query) {
    out = items.filter((item) => {
      if (missingImageOnly) {
        const img = item.entity?.heroImageUrl;
        if (typeof img === "string" && img.trim().length > 0) return false;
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
      default:
        return 0;
    }
  });

  return sorted;
}
