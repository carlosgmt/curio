import type { ItemKind } from "@/db/v2/facets";

export type ArchetypeId =
  | "vinyl"
  | "cinema"
  | "videogame"
  | "book"
  | "wine"
  | "art"
  | "recipe"
  | "place"
  | "place_spot"
  | "private_memo"
  | "product"
  | "garment"
  | "outfit"
  | "cosmetics"
  | "electronics"
  | "quote"
  | "checklist"
  | "travel"
  | "creator"
  | "photo"
  | "link"
  | "software_app";

export function mapV2KindToLegacy(
  kind: ItemKind,
  subtype?: string | null
): { coreType: string; typePath: string } {
  const sub = (subtype ?? "").toLowerCase();
  switch (kind) {
    case "product":
      if (sub === "electronics") return { coreType: "PRODUCT", typePath: "/product/electronics" };
      if (
        sub === "furniture" ||
        sub === "lighting" ||
        sub === "decor" ||
        sub === "textile" ||
        sub === "tableware"
      ) {
        return { coreType: "PRODUCT", typePath: "/product/furniture" };
      }
      if (sub === "watch") return { coreType: "PRODUCT", typePath: "/product/watch" };
      if (sub === "wine") return { coreType: "PRODUCT", typePath: "/product/beverage/wine" };
      if (sub === "art" || sub === "art_print") return { coreType: "PRODUCT", typePath: "/product/art" };
      if (sub === "reference") return { coreType: "PRODUCT", typePath: "/product/reference" };
      if (sub === "toy") return { coreType: "PRODUCT", typePath: "/product/kids-activity" };
      return { coreType: "PRODUCT", typePath: "/product" };
    case "garment":
      return { coreType: "PRODUCT", typePath: "/product/garment" };
    case "outfit":
      return { coreType: "PRODUCT", typePath: "/style/outfit" };
    case "book":
      return { coreType: "BOOK", typePath: "/product/book" };
    case "film":
      return { coreType: "MEDIA", typePath: "/media/film" };
    case "music":
      if (sub === "track") return { coreType: "MEDIA", typePath: "/media/music/song" };
      if (sub === "playlist") return { coreType: "MEDIA", typePath: "/media/music/playlist" };
      return { coreType: "MEDIA", typePath: "/media/music/album" };
    case "game":
      return { coreType: "MEDIA", typePath: "/media/videogame" };
    case "software":
      return { coreType: "PRODUCT", typePath: "/product/software" };
    case "recipe":
      return { coreType: "CULINARY", typePath: "/culinary/recipe" };
    case "place":
      return { coreType: "PLACE", typePath: "/place" };
    case "media_clip":
      if (sub === "image") return { coreType: "MEDIA", typePath: "/media/image" };
      return { coreType: "LINK", typePath: "/link" };
    case "kit":
      return { coreType: "PRODUCT", typePath: "/product/kit" };
    case "note":
      if (sub === "memo") return { coreType: "MEMO", typePath: "/memo" };
      return { coreType: "QUOTE", typePath: "/quote" };
    case "creator":
      return {
        coreType: "CREATOR",
        typePath: sub ? `/person/${sub}` : "/person/creator",
      };
    case "wine":
      return { coreType: "PRODUCT", typePath: "/product/beverage/wine" };
    case "artwork":
      return {
        coreType: "ART",
        typePath: sub ? `/art/${sub}` : "/product/art",
      };
  }
}

export function mapLegacyTypePathToV2Kind(
  typePath?: string | null,
  content?: string,
  isPrivateMemo?: boolean
): { kind: ItemKind; subtype: string | null } {
  if (isPrivateMemo) return { kind: "note", subtype: "memo" };
  const p = (typePath ?? "").toLowerCase().trim();

  if (p.startsWith("/person") || p.startsWith("/creator")) {
    const sub = p.split("/").filter(Boolean)[1];
    return {
      kind: "creator",
      subtype: sub && sub !== "creator" ? sub : "artist",
    };
  }
  if (p === "/product/beverage/wine" || p.startsWith("/wine")) {
    return { kind: "wine", subtype: "wine" };
  }
  if (p.startsWith("/art") || p === "/product/art") {
    const sub = p.startsWith("/art/") ? p.split("/").filter(Boolean)[1] ?? null : null;
    return { kind: "artwork", subtype: sub };
  }
  if (p.startsWith("/media/film")) return { kind: "film", subtype: "film" };
  if (p === "/media/music/song" || p === "/media/music/track") {
    return { kind: "music", subtype: "track" };
  }
  if (p === "/media/music/playlist") {
    return { kind: "music", subtype: "playlist" };
  }
  if (p.startsWith("/media/music")) return { kind: "music", subtype: "album" };
  if (p.startsWith("/media/videogame")) return { kind: "game", subtype: "videogame" };
  if (p.startsWith("/media/image")) return { kind: "media_clip", subtype: "image" };
  if (p.startsWith("/product/book")) return { kind: "book", subtype: "book" };
  if (p.startsWith("/product/garment")) return { kind: "garment", subtype: "garment" };
  if (p.startsWith("/style/outfit")) return { kind: "outfit", subtype: "outfit" };
  if (p.startsWith("/product/electronics")) return { kind: "product", subtype: "electronics" };
  if (p.startsWith("/product/furniture")) return { kind: "product", subtype: "furniture" };
  if (p.startsWith("/product/software")) return { kind: "software", subtype: "app" };
  if (p === "/product/kit" || p.startsWith("/kit")) return { kind: "kit", subtype: "kit" };
  if (p.startsWith("/product")) return { kind: "product", subtype: null };
  if (p.startsWith("/culinary")) return { kind: "recipe", subtype: "recipe" };
  if (p.startsWith("/place")) return { kind: "place", subtype: "place" };
  if (p === "/memo") return { kind: "note", subtype: "memo" };
  if (p === "/quote") return { kind: "note", subtype: "quote" };
  if (p === "/link") return { kind: "media_clip", subtype: "link" };

  if (content && /^https?:\/\//i.test(content.trim())) {
    return { kind: "media_clip", subtype: "link" };
  }
  return { kind: "note", subtype: "quote" };
}

export function resolveArchetypeFromV2(
  kind: ItemKind,
  subtype?: string | null,
  silhouette?: string | null
): ArchetypeId {
  const sub = (subtype ?? "").toLowerCase();
  const sil = (silhouette ?? "").toLowerCase();

  switch (kind) {
    case "creator":
      return "creator";
    case "wine":
      return "wine";
    case "artwork":
      return "art";
    case "music":
      return "vinyl";
    case "film":
      return "cinema";
    case "game":
      return "videogame";
    case "book":
      return "book";
    case "recipe":
      return "recipe";
    case "place":
      return sub === "spot" || sil === "place_spot" ? "place_spot" : "place";
    case "garment":
      return "garment";
    case "outfit":
      return "outfit";
    case "media_clip":
      return sub === "image" ? "photo" : "link";
    case "note":
      if (sub === "memo" || sil === "private_memo") return "private_memo";
      if (sub === "travel_pass" || sil === "travel_pass") return "travel";
      if (sub === "checklist" || sil === "checklist") return "checklist";
      return "quote";
    case "software":
      return "software_app";
    case "kit":
      return "product";
    case "product":
      if (sub === "software") return "software_app";
      if (sub === "electronics") return "electronics";
      if (sub === "cosmetics") return "cosmetics";
      if (sub === "wine") return "wine";
      if (sub === "art" || sub === "art_print") return "art";
      if (sub === "reference" || sil === "map_pass") return "travel";
      return "product";
  }
}
