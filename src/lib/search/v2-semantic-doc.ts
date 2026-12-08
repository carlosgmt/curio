import crypto from "crypto";

export interface SemanticDocInput {
  title: string;
  subtitle?: string | null;
  kind: string;
  subtype?: string | null;
  brandOrCreator?: string | null;
  model?: string | null;
  summary?: string | null;
  personalNotes?: string | null;
  color?: string | null;
  material?: string | null;
  locationLabel?: string | null;
  facets?: Record<string, unknown>;
  tags?: string[];
  conceptBlurb?: string | null;
}

const KIND_HUMAN_LABELS: Record<string, string> = {
  product: "product",
  garment: "clothing garment",
  outfit: "clothing outfit",
  book: "book, libro",
  film: "movie, film, película",
  music: "music album",
  game: "video game",
  software: "software app",
  recipe: "recipe, receta",
  place: "place, location",
  media_clip: "saved clip",
  kit: "gear kit setup",
  note: "note",
  creator: "creator person artist",
  wine: "wine bottle cellar",
  artwork: "artwork painting sculpture",
};

const SUBTYPE_HUMAN_LABELS: Record<string, string> = {
  bicycle: "bicycle, bike, bicicleta, cycling",
  cycling_accessory: "bicycle accessory, cycling gear",
  electronics: "electronics device",
  furniture: "furniture",
  appliance: "home appliance",
  audio: "audio gear",
  tool: "tool",
  home: "home item",
  toy: "kids toy activity",
  watch: "wristwatch",
  wine: "wine, vino, cellar",
  coffee: "specialty coffee, espresso",
  art: "art design architecture",
  art_print: "art print poster edition",
  lighting: "lighting lamp",
  decor: "home decor object",
  textile: "home textile rug",
  tableware: "tableware ceramics",
  reference: "travel reference",
  quote: "quote",
  travel_pass: "travel pass",
  track: "music song track",
  playlist: "music playlist",
  artist: "artist painter sculptor",
  musician: "musician band composer",
  designer: "industrial designer",
  architect: "architect",
  author: "author writer",
  director: "film director",
  winery: "winery producer bodega",
  studio: "creative game studio",
  painting: "painting artwork",
  sculpture: "sculpture artwork",
  photograph: "photograph fine art",
  architecture: "architecture building",
  installation: "art installation",
};

const OPERATIONAL_TAG_RE = /^(owner:|closet$|lookbook$|worn$|outfit$|keep-idea$|letterboxd$|goodreads$|instagram$|recipe$)/i;
const STUB_SUMMARY_RE = /^[^·]{1,40}\s·\s[a-z0-9_]+$/i;

function cleanTags(tags: string[] | undefined): string[] {
  if (!tags) return [];
  return Array.from(
    new Set(
      tags
        .map((t) => t.trim())
        .filter((t) => t.length > 0 && !OPERATIONAL_TAG_RE.test(t))
    )
  );
}

function cleanSummary(summary: string | null | undefined): string | null {
  if (!summary) return null;
  const trimmed = summary.trim();
  if (!trimmed || STUB_SUMMARY_RE.test(trimmed)) return null;
  return trimmed.slice(0, 500);
}

const GARMENT_SYNONYM_RULES: Array<{ re: RegExp; aliases: string[] }> = [
  { re: /\b(jacket|coat|parka|blazer|anorak|outerwear|overshirt|chore|trench|windbreaker|shell|chaqueta|abrigo|cazadora)\b/i, aliases: ["chaqueta", "abrigo", "cazadora", "jacket", "jacke"] },
  { re: /\b(pant|pants|chino|chinos|trouser|trousers|jean|jeans|short|shorts|pantalon)\b/i, aliases: ["pantalon", "pantalones", "pants", "hose"] },
  { re: /\b(shirt|tee|t-shirt|polo|henley|camisa|camiseta)\b/i, aliases: ["camisa", "camiseta", "shirt", "hemd"] },
  { re: /\b(shoe|shoes|sneaker|sneakers|boot|boots|loafer|sandal|zapatos|zapatillas|botas)\b/i, aliases: ["zapatos", "zapatillas", "botas", "shoes", "schuhe"] },
  { re: /\b(sweater|knit|knitwear|cardigan|hoodie|pullover|fleece|jersey|sudadera)\b/i, aliases: ["jersey", "sudadera", "pullover"] },
  { re: /\b(scarf|beanie|hat|cap|glove|gloves|toque|bufanda|gorro)\b/i, aliases: ["bufanda", "gorro", "guantes"] },
];

export function getGarmentMultilingualAliases(
  title: string,
  facets: Record<string, unknown> | undefined
): string[] {
  const haystack = [
    title,
    typeof facets?.garmentType === "string" ? facets.garmentType : "",
    typeof facets?.garmentSubtype === "string" ? facets.garmentSubtype : "",
  ]
    .filter(Boolean)
    .join(" ");
  const matched = new Set<string>();
  for (const rule of GARMENT_SYNONYM_RULES) {
    if (rule.re.test(haystack)) {
      for (const a of rule.aliases) matched.add(a);
    }
  }
  return Array.from(matched);
}

function extractHumanFacets(
  kind: string,
  title: string,
  facets: Record<string, unknown> | undefined
): string {
  if (!facets) return "";
  const parts: string[] = [];
  if (kind === "garment") {
    if (typeof facets.garmentType === "string") parts.push(facets.garmentType);
    if (typeof facets.garmentSubtype === "string") parts.push(facets.garmentSubtype);
    if (typeof facets.style === "string") parts.push(facets.style);
    const garmentAliases = getGarmentMultilingualAliases(title, facets);
    if (garmentAliases.length > 0) parts.push(garmentAliases.join(", "));
  } else if (kind === "recipe") {
    if (typeof facets.cuisine === "string") parts.push(`${facets.cuisine} cuisine`);
    if (typeof facets.primaryProtein === "string") parts.push(facets.primaryProtein);
    if (Array.isArray(facets.mealTypes)) parts.push(facets.mealTypes.join(", "));
  } else if (kind === "film" || kind === "book") {
    if (Array.isArray(facets.genres)) parts.push(facets.genres.join(", "));
  } else if (kind === "place") {
    if (typeof facets.city === "string") parts.push(facets.city);
    if (typeof facets.address === "string") parts.push(facets.address);
  } else if (kind === "outfit") {
    if (typeof facets.occasion === "string") parts.push(facets.occasion);
    if (typeof facets.weather === "string") parts.push(facets.weather);
  } else if (kind === "media_clip") {
    if (typeof facets.caption === "string") parts.push(facets.caption.slice(0, 240));
  } else if (kind === "creator") {
    if (typeof facets.role === "string") parts.push(facets.role);
    if (typeof facets.nationality === "string") parts.push(facets.nationality);
    if (Array.isArray(facets.movements)) parts.push(facets.movements.join(", "));
    if (Array.isArray(facets.disciplines)) parts.push(facets.disciplines.join(", "));
    if (Array.isArray(facets.notableWorks)) parts.push(facets.notableWorks.join(", "));
  } else if (kind === "wine") {
    if (typeof facets.winery === "string") parts.push(facets.winery);
    if (typeof facets.country === "string") parts.push(facets.country);
    if (typeof facets.region === "string") parts.push(facets.region);
    if (typeof facets.appellation === "string") parts.push(facets.appellation);
    if (Array.isArray(facets.varietals)) parts.push(facets.varietals.join(", "));
    if (typeof facets.colorStyle === "string") parts.push(facets.colorStyle);
    if (typeof facets.qualityTier === "string") parts.push(facets.qualityTier);
    if (typeof facets.agingClass === "string") parts.push(facets.agingClass);
    if (typeof facets.peakWindow === "string") parts.push(`peak ${facets.peakWindow}`);
    if (typeof facets.agingNote === "string") parts.push(facets.agingNote);
    if (Array.isArray(facets.cellarPairings)) parts.push(facets.cellarPairings.join(", "));
    if (Array.isArray(facets.tastingNotes)) parts.push(facets.tastingNotes.join(", "));
  } else if (kind === "artwork") {
    if (typeof facets.yearCreated === "string") parts.push(facets.yearCreated);
    if (typeof facets.medium === "string") parts.push(facets.medium);
    if (typeof facets.movement === "string") parts.push(facets.movement);
    if (typeof facets.collectionOrMuseum === "string") parts.push(facets.collectionOrMuseum);
  } else if (kind === "music") {
    if (typeof facets.musicType === "string") parts.push(facets.musicType);
    if (typeof facets.label === "string") parts.push(facets.label);
    if (Array.isArray(facets.genres)) parts.push(facets.genres.join(", "));
    if (Array.isArray(facets.tracklist)) {
      const titles = facets.tracklist
        .map((t) => (typeof t === "string" ? t : typeof (t as any)?.title === "string" ? (t as any).title : ""))
        .filter(Boolean);
      if (titles.length > 0) parts.push(titles.slice(0, 12).join(", "));
    }
  } else if (kind === "product") {
    const design = facets.design as Record<string, unknown> | undefined;
    if (design && typeof design === "object") {
      if (typeof design.designer === "string") parts.push(design.designer);
      if (typeof design.manufacturer === "string") parts.push(design.manufacturer);
      if (typeof design.designYear === "number") parts.push(String(design.designYear));
      if (Array.isArray(design.materials)) parts.push(design.materials.join(", "));
      if (typeof design.room === "string") parts.push(design.room);
    }
  } else if (kind === "game") {
    if (typeof facets.series === "string") parts.push(facets.series);
    if (Array.isArray(facets.platforms)) parts.push(facets.platforms.join(", "));
    if (Array.isArray(facets.genres)) parts.push(facets.genres.join(", "));
    if (typeof facets.developer === "string") parts.push(facets.developer);
  } else if (kind === "software") {
    if (Array.isArray(facets.platforms)) parts.push(facets.platforms.join(", "));
    if (typeof facets.platform === "string") parts.push(facets.platform);
    if (typeof facets.pricingModel === "string") parts.push(facets.pricingModel);
    if (typeof facets.category === "string") parts.push(facets.category);
  }
  return parts.filter(Boolean).join(". ");
}

/**
 * Deterministic boilerplate-free natural-language document for multilingual embedding.
 * Strips "| type:", "| brand:", operational tags, and "Brand · retailer" stubs to prevent
 * anisotropy collapse across unrelated items.
 */
export function renderSemanticDoc(input: SemanticDocInput): string {
  const sentences: string[] = [];
  sentences.push(input.title.trim());
  if (input.subtitle?.trim()) sentences.push(input.subtitle.trim());

  const subtypeLabel = input.subtype ? SUBTYPE_HUMAN_LABELS[input.subtype] ?? input.subtype.replace(/_/g, " ") : "";
  const kindLabel = KIND_HUMAN_LABELS[input.kind] ?? input.kind;
  const typePhrase = subtypeLabel || kindLabel;
  if (typePhrase) sentences.push(typePhrase);

  const titleLower = input.title.toLowerCase();
  if (input.brandOrCreator?.trim() && !titleLower.includes(input.brandOrCreator.trim().toLowerCase())) {
    sentences.push(input.brandOrCreator.trim());
  }
  if (input.model?.trim() && !titleLower.includes(input.model.trim().toLowerCase())) {
    sentences.push(input.model.trim());
  }
  if (input.color?.trim()) sentences.push(input.color.trim());
  if (input.material?.trim()) sentences.push(input.material.trim());

  const tags = cleanTags(input.tags);
  if (tags.length > 0) sentences.push(tags.join(", "));

  const facetText = extractHumanFacets(input.kind, input.title, input.facets);
  if (facetText) sentences.push(facetText);

  const summary = cleanSummary(input.summary);
  if (summary && !summary.toLowerCase().startsWith(titleLower.slice(0, 24))) {
    sentences.push(summary);
  }

  if (input.conceptBlurb?.trim()) {
    sentences.push(input.conceptBlurb.trim());
  }

  return sentences.join(". ").slice(0, 1200);
}

/**
 * Brand-stripped concept text for Stage 2 Concept-PRF expansion.
 * Explicitly excludes brand_or_creator and model codes so brand phonetics
 * (e.g. "Topeak" -> "TP-Link"/"Teva") do not pollute Stage 2 related items.
 */
export function renderBrandStrippedConceptText(input: SemanticDocInput): string {
  const parts: string[] = [];
  const subtypeLabel = input.subtype ? SUBTYPE_HUMAN_LABELS[input.subtype] ?? input.subtype.replace(/_/g, " ") : "";
  const kindLabel = KIND_HUMAN_LABELS[input.kind] ?? input.kind;
  if (subtypeLabel) parts.push(subtypeLabel);
  else if (kindLabel) parts.push(kindLabel);

  const tags = cleanTags(input.tags);
  if (tags.length > 0) parts.push(tags.join(", "));

  // Include non-brand descriptive tokens from title
  const brandTokens = new Set(
    [input.brandOrCreator ?? "", input.model ?? ""]
      .join(" ")
      .toLowerCase()
      .split(/\W+/)
      .filter((t) => t.length >= 2)
  );
  const titleWords = input.title
    .split(/\s+/)
    .filter((w) => {
      const clean = w.toLowerCase().replace(/[^a-z0-9]/g, "");
      return clean.length >= 2 && !brandTokens.has(clean);
    })
    .join(" ");
  if (titleWords) parts.push(titleWords);

  const facetText = extractHumanFacets(input.kind, input.title, input.facets);
  if (facetText) parts.push(facetText);
  if (input.conceptBlurb?.trim()) parts.push(input.conceptBlurb.trim());

  return parts.join(". ").slice(0, 600);
}

export function semanticDocHash(docText: string, model: string): string {
  return crypto.createHash("sha256").update(`${model}\n${docText}`).digest("hex");
}
