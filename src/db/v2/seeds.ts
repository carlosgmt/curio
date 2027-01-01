import type Database from "better-sqlite3";
import type { ItemKind, RelationCategory } from "./facets";

export interface RelationTypeSeed {
  code: string;
  category: RelationCategory;
  isSymmetric: boolean;
  forwardLabel: string;
  inverseLabel: string;
}

export const RELATION_TYPE_SEEDS: RelationTypeSeed[] = [
  // Structural / Kit
  { code: "ACCESSORY_FOR", category: "structural", isSymmetric: false, forwardLabel: "Accessory for", inverseLabel: "Has accessory" },
  { code: "MOUNTED_ON", category: "structural", isSymmetric: false, forwardLabel: "Mounted on", inverseLabel: "Mounts" },
  { code: "PART_OF", category: "structural", isSymmetric: false, forwardLabel: "Part of", inverseLabel: "Contains" },
  { code: "REPLACED_BY", category: "structural", isSymmetric: false, forwardLabel: "Replaced by", inverseLabel: "Replaces" },
  { code: "COMPATIBLE_WITH", category: "structural", isSymmetric: true, forwardLabel: "Compatible with", inverseLabel: "Compatible with" },
  { code: "USED_WITH", category: "structural", isSymmetric: true, forwardLabel: "Used with", inverseLabel: "Used with" },
  // Wear
  { code: "WORN_IN", category: "wear", isSymmetric: false, forwardLabel: "Worn in", inverseLabel: "Includes garment" },
  { code: "CO_WORN_WITH", category: "wear", isSymmetric: true, forwardLabel: "Co-worn with", inverseLabel: "Co-worn with" },
  // Reference / Provenance
  { code: "ABOUT", category: "reference", isSymmetric: false, forwardLabel: "About", inverseLabel: "Referenced by" },
  { code: "MENTIONS", category: "reference", isSymmetric: false, forwardLabel: "Mentions", inverseLabel: "Mentioned in" },
  { code: "EXTRACTED_FROM", category: "reference", isSymmetric: false, forwardLabel: "Extracted from", inverseLabel: "Source for" },
  { code: "INSPIRED_BY", category: "reference", isSymmetric: false, forwardLabel: "Inspired by", inverseLabel: "Inspired" },
  { code: "VARIANT_OF", category: "reference", isSymmetric: false, forwardLabel: "Variant of", inverseLabel: "Has variant" },
  { code: "CREATED_BY", category: "reference", isSymmetric: false, forwardLabel: "Created by", inverseLabel: "Created" },
  { code: "DESIGNED_BY", category: "reference", isSymmetric: false, forwardLabel: "Designed by", inverseLabel: "Designed" },
  { code: "PRODUCED_BY", category: "reference", isSymmetric: false, forwardLabel: "Produced by", inverseLabel: "Produced" },
  { code: "EXHIBITED_AT", category: "reference", isSymmetric: false, forwardLabel: "Exhibited at", inverseLabel: "Exhibits" },
  // Editorial / Synaptic
  { code: "PAIRS_WITH", category: "editorial", isSymmetric: true, forwardLabel: "Pairs with", inverseLabel: "Pairs with" },
  { code: "SOUNDTRACK_TO", category: "editorial", isSymmetric: false, forwardLabel: "Soundtrack to", inverseLabel: "Has soundtrack" },
  { code: "CONSUMED_AT", category: "editorial", isSymmetric: false, forwardLabel: "Consumed at", inverseLabel: "Hosted" },
  { code: "COUNTERPOINT_TO", category: "editorial", isSymmetric: true, forwardLabel: "Counterpoint to", inverseLabel: "Counterpoint to" },
];

export interface SubtypeSeed {
  kind: ItemKind;
  subtypeSlug: string;
  label: string;
  defaultSilhouette: string;
  defaultDomain: string | null;
  aliases: string[];
}

export const SUBTYPE_SEEDS: SubtypeSeed[] = [
  // Products
  { kind: "product", subtypeSlug: "bicycle", label: "Bicycle", defaultSilhouette: "product_card", defaultDomain: "cycling", aliases: ["bike", "bicicleta", "bici", "fahrrad", "e-bike", "gravel bike"] },
  { kind: "product", subtypeSlug: "cycling_accessory", label: "Cycling Accessory", defaultSilhouette: "product_card", defaultDomain: "cycling", aliases: ["bike accessory", "bikepacking", "cycling gear"] },
  { kind: "product", subtypeSlug: "electronics", label: "Electronics", defaultSilhouette: "product_card", defaultDomain: "home_office", aliases: ["gadget", "tech", "device"] },
  { kind: "product", subtypeSlug: "furniture", label: "Furniture", defaultSilhouette: "product_card", defaultDomain: "home", aliases: ["mueble", "decor"] },
  { kind: "product", subtypeSlug: "appliance", label: "Appliance", defaultSilhouette: "product_card", defaultDomain: "home", aliases: ["electrodomestico"] },
  { kind: "product", subtypeSlug: "audio", label: "Audio Gear", defaultSilhouette: "product_card", defaultDomain: "home_audio", aliases: ["speaker", "headphones", "hifi"] },
  { kind: "product", subtypeSlug: "tool", label: "Tool", defaultSilhouette: "product_card", defaultDomain: "diy", aliases: ["herramienta"] },
  { kind: "product", subtypeSlug: "home", label: "Home & Kitchen", defaultSilhouette: "product_card", defaultDomain: "home", aliases: ["kitchenware", "homeware"] },
  { kind: "product", subtypeSlug: "toy", label: "Toy & Kids", defaultSilhouette: "product_card", defaultDomain: "kids", aliases: ["kids activity", "juguete"] },
  { kind: "product", subtypeSlug: "consumable", label: "Consumable", defaultSilhouette: "product_card", defaultDomain: null, aliases: [] },
  { kind: "product", subtypeSlug: "watch", label: "Watch", defaultSilhouette: "circle", defaultDomain: "wardrobe", aliases: ["reloj", "timepiece"] },
  { kind: "product", subtypeSlug: "wine", label: "Wine", defaultSilhouette: "tall_portrait", defaultDomain: "cooking", aliases: ["vino", "bottle"] },
  { kind: "product", subtypeSlug: "coffee", label: "Specialty Coffee", defaultSilhouette: "product_card", defaultDomain: "coffee", aliases: ["cafe", "beans", "espresso"] },
  { kind: "product", subtypeSlug: "art", label: "Art & Design Object", defaultSilhouette: "art_frame", defaultDomain: "design", aliases: ["sculpture", "architecture", "renovation"] },
  { kind: "product", subtypeSlug: "art_print", label: "Art Print / Edition", defaultSilhouette: "art_frame", defaultDomain: "design", aliases: ["print", "poster", "lithograph", "edition"] },
  { kind: "product", subtypeSlug: "lighting", label: "Lighting & Lamps", defaultSilhouette: "product_card", defaultDomain: "home", aliases: ["lamp", "lampara", "sconce", "pendant"] },
  { kind: "product", subtypeSlug: "decor", label: "Decor & Object", defaultSilhouette: "product_card", defaultDomain: "home", aliases: ["decor", "vase", "object", "ceramic"] },
  { kind: "product", subtypeSlug: "textile", label: "Home Textile", defaultSilhouette: "product_card", defaultDomain: "home", aliases: ["rug", "alfombra", "blanket", "linen"] },
  { kind: "product", subtypeSlug: "tableware", label: "Tableware", defaultSilhouette: "product_card", defaultDomain: "home", aliases: ["ceramics", "vajilla", "glassware"] },
  { kind: "product", subtypeSlug: "reference", label: "Reference / Travel", defaultSilhouette: "map_pass", defaultDomain: "travel", aliases: [] },
  // Garment & Outfit
  { kind: "garment", subtypeSlug: "garment", label: "Garment", defaultSilhouette: "tall_portrait", defaultDomain: "wardrobe", aliases: ["clothing", "ropa", "prenda"] },
  { kind: "outfit", subtypeSlug: "outfit", label: "Outfit", defaultSilhouette: "tall_portrait", defaultDomain: "wardrobe", aliases: ["look", "conjunto"] },
  // Creators
  { kind: "creator", subtypeSlug: "artist", label: "Artist", defaultSilhouette: "creator", defaultDomain: "design", aliases: ["painter", "sculptor", "pintor", "artista"] },
  { kind: "creator", subtypeSlug: "musician", label: "Musician / Band", defaultSilhouette: "creator", defaultDomain: "music", aliases: ["band", "composer", "musico"] },
  { kind: "creator", subtypeSlug: "designer", label: "Designer", defaultSilhouette: "creator", defaultDomain: "design", aliases: ["industrial designer", "diseñador"] },
  { kind: "creator", subtypeSlug: "architect", label: "Architect", defaultSilhouette: "creator", defaultDomain: "design", aliases: ["arquitecto", "architecture studio"] },
  { kind: "creator", subtypeSlug: "author", label: "Author", defaultSilhouette: "creator", defaultDomain: "reading", aliases: ["writer", "autor", "escritor"] },
  { kind: "creator", subtypeSlug: "director", label: "Director", defaultSilhouette: "creator", defaultDomain: "cinema", aliases: ["filmmaker", "cineasta"] },
  { kind: "creator", subtypeSlug: "winery", label: "Winery / Producer", defaultSilhouette: "creator", defaultDomain: "cooking", aliases: ["bodega", "domaine", "chateau", "vineyard"] },
  { kind: "creator", subtypeSlug: "studio", label: "Game / Creative Studio", defaultSilhouette: "creator", defaultDomain: "gaming", aliases: ["developer", "game studio"] },
  // Wine
  { kind: "wine", subtypeSlug: "wine", label: "Wine", defaultSilhouette: "tall_portrait", defaultDomain: "cooking", aliases: ["vino", "bottle", "cellar", "vin"] },
  // Artworks
  { kind: "artwork", subtypeSlug: "painting", label: "Painting", defaultSilhouette: "art_frame", defaultDomain: "design", aliases: ["cuadro", "oil painting", "canvas"] },
  { kind: "artwork", subtypeSlug: "print", label: "Art Print / Edition", defaultSilhouette: "art_frame", defaultDomain: "design", aliases: ["print", "lámina", "lamina", "giclee", "giclée", "lithograph", "serigrafía", "risograph", "edition"] },
  { kind: "artwork", subtypeSlug: "engraving", label: "Engraving / Embossing", defaultSilhouette: "art_frame", defaultDomain: "design", aliases: ["grabado", "embossing", "etching", "woodblock", "linocut"] },
  { kind: "artwork", subtypeSlug: "textile", label: "Textile / Embroidery", defaultSilhouette: "art_frame", defaultDomain: "design", aliases: ["bordado", "embroidery", "tapestry", "fiber art"] },
  { kind: "artwork", subtypeSlug: "poster", label: "Poster", defaultSilhouette: "art_frame", defaultDomain: "design", aliases: ["poster", "póster", "affiche"] },
  { kind: "artwork", subtypeSlug: "drawing", label: "Drawing / Sketch", defaultSilhouette: "art_frame", defaultDomain: "design", aliases: ["drawing", "sketch", "dibujo", "watercolor"] },
  { kind: "artwork", subtypeSlug: "sculpture", label: "Sculpture", defaultSilhouette: "art_frame", defaultDomain: "design", aliases: ["escultura"] },
  { kind: "artwork", subtypeSlug: "photograph", label: "Photograph", defaultSilhouette: "art_frame", defaultDomain: "design", aliases: ["photography", "foto", "print"] },
  { kind: "artwork", subtypeSlug: "architecture", label: "Architecture", defaultSilhouette: "art_frame", defaultDomain: "design", aliases: ["building", "edificio", "arquitectura"] },
  { kind: "artwork", subtypeSlug: "installation", label: "Installation", defaultSilhouette: "art_frame", defaultDomain: "design", aliases: ["instalacion"] },
  // Cultural Media
  { kind: "book", subtypeSlug: "book", label: "Book", defaultSilhouette: "book_jacket", defaultDomain: "reading", aliases: ["libro", "libros", "novel"] },
  { kind: "film", subtypeSlug: "film", label: "Film", defaultSilhouette: "tall_portrait", defaultDomain: "cinema", aliases: ["movie", "pelicula", "peliculas"] },
  { kind: "music", subtypeSlug: "album", label: "Music Album", defaultSilhouette: "art_frame", defaultDomain: "music", aliases: ["album", "vinyl", "disco"] },
  { kind: "music", subtypeSlug: "track", label: "Music Track", defaultSilhouette: "art_frame", defaultDomain: "music", aliases: ["song", "cancion", "single"] },
  { kind: "music", subtypeSlug: "playlist", label: "Music Playlist", defaultSilhouette: "art_frame", defaultDomain: "music", aliases: ["mixtape", "setlist"] },
  { kind: "game", subtypeSlug: "videogame", label: "Video Game", defaultSilhouette: "tall_portrait", defaultDomain: "gaming", aliases: ["videojuego", "game"] },
  { kind: "software", subtypeSlug: "app", label: "App / Digital License", defaultSilhouette: "product_card", defaultDomain: null, aliases: ["app", "subscription", "map pack"] },
  // Culinary, Place, Clips, Kits, Notes
  { kind: "recipe", subtypeSlug: "recipe", label: "Recipe", defaultSilhouette: "recipe_card", defaultDomain: "cooking", aliases: ["receta", "recetas", "dish"] },
  { kind: "place", subtypeSlug: "place", label: "Place", defaultSilhouette: "map_pass", defaultDomain: "travel", aliases: ["restaurant", "cafe", "city", "lugar"] },
  { kind: "media_clip", subtypeSlug: "social_post", label: "Social Post / Reel", defaultSilhouette: "art_frame", defaultDomain: null, aliases: ["instagram", "reel", "post"] },
  { kind: "media_clip", subtypeSlug: "link", label: "Web Link / Article", defaultSilhouette: "landscape_label", defaultDomain: null, aliases: ["article", "bookmark", "link"] },
  { kind: "media_clip", subtypeSlug: "image", label: "Visual Reference", defaultSilhouette: "art_frame", defaultDomain: null, aliases: ["photo", "image"] },
  { kind: "kit", subtypeSlug: "kit", label: "Setup / Kit", defaultSilhouette: "landscape_label", defaultDomain: null, aliases: ["setup", "kit", "gear list"] },
  { kind: "note", subtypeSlug: "quote", label: "Quote", defaultSilhouette: "landscape_label", defaultDomain: null, aliases: ["cita", "frase"] },
  { kind: "note", subtypeSlug: "child_quote", label: "Child Quote", defaultSilhouette: "landscape_label", defaultDomain: null, aliases: ["m said", "matilda quote"] },
  { kind: "note", subtypeSlug: "travel_pass", label: "Travel Pass", defaultSilhouette: "map_pass", defaultDomain: "travel", aliases: ["ticket", "boarding pass"] },
  { kind: "note", subtypeSlug: "memo", label: "Private Memo", defaultSilhouette: "private_memo", defaultDomain: null, aliases: ["note", "memo"] },
];

export function seedV2Defaults(db: Database.Database): void {
  const insertRel = db.prepare(`
    INSERT INTO relation_types (code, category, is_symmetric, forward_label, inverse_label)
    VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(code) DO NOTHING
  `);
  for (const r of RELATION_TYPE_SEEDS) {
    insertRel.run(r.code, r.category, r.isSymmetric ? 1 : 0, r.forwardLabel, r.inverseLabel);
  }

  const insertSubtype = db.prepare(`
    INSERT INTO subtype_definitions (
      kind, subtype_slug, owner_id, label, default_silhouette, default_domain,
      spec_schema_json, aliases_json, is_system
    ) VALUES (?, ?, NULL, ?, ?, ?, '{}', ?, 1)
    ON CONFLICT(kind, subtype_slug) DO NOTHING
  `);
  for (const s of SUBTYPE_SEEDS) {
    insertSubtype.run(
      s.kind,
      s.subtypeSlug,
      s.label,
      s.defaultSilhouette,
      s.defaultDomain,
      JSON.stringify(s.aliases)
    );
  }
}
