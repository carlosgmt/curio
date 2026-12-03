import type { UniversalClipPayload } from "@/lib/clip/protocol";

export type DesignSubtype = "furniture" | "lighting" | "decor" | "textile" | "tableware";

export interface ExtractedDesignData {
  subtype: DesignSubtype;
  design: {
    designer?: string;
    manufacturer?: string;
    designYear?: number;
    dimensionsCm?: string;
    materials?: string[];
    finish?: string;
    room?: string;
    edition?: string;
  };
}

export interface ResolvedDesignObject {
  title: string;
  subtype: DesignSubtype;
  manufacturer?: string;
  summary?: string;
  heroImageUrl?: string | null;
  typePath: "/product/furniture";
  coreType: "PRODUCT";
  canonicalExternalId: string;
  canonicalUrl: string;
  designFacets: ExtractedDesignData["design"];
}

const DESIGN_HOST_LABELS = new Set([
  "vitra",
  "hay",
  "flos",
  "artemide",
  "muuto",
  "carlhansen",
  "knoll",
  "hermanmiller",
  "fermliving",
  "stringfurniture",
  "tylko",
  "zarahome",
  "cassina",
  "louispoulsen",
  "artek",
  "fritzhansen",
  "usm",
  "kartell",
  "frama",
  "maisonsdumonde",
  "sklum",
  "kavehome",
  "ikea",
]);

const DESIGN_MATERIALS_RE: Array<[RegExp, string]> = [
  [/\b(?:oak|roble|eiche|ch[eê]ne)\b/i, "Oak"],
  [/\b(?:walnut|nogal|nussbaum|noyer)\b/i, "Walnut"],
  [/\b(?:ash|fresno|esche)\b/i, "Ash"],
  [/\b(?:birch|abedul|birke)\b/i, "Birch"],
  [/\b(?:beech|haya|buche)\b/i, "Beech"],
  [/\b(?:teak|teca)\b/i, "Teak"],
  [/\b(?:leather|piel|cuero|leder|cuir)\b/i, "Leather"],
  [/\b(?:anodized\s+alumin(?:um|ium)|alumin(?:um|ium)|aluminio)\b/i, "Aluminum"],
  [/\b(?:stainless\s+steel|steel|acero|stahl|acier|brass|lat[oó]n|messing|chrome|cromado)\b/i, "Metal"],
  [/\b(?:marble|m[aá]rmol|marmor|travertine|travertino|carrara)\b/i, "Stone"],
  [/\b(?:opal\s+glass|murano|glass|vidrio|cristal|glas|verre)\b/i, "Glass"],
  [/\b(?:ceramic|cer[aá]mica|stoneware|porcelain|gres|terracotta)\b/i, "Ceramic"],
  [/\b(?:wool|lana|boucl[eé]|linen|lino|cotton|algod[oó]n)\b/i, "Textile"],
  [/\b(?:polycarbonate|fiberglass|polypropylene|bentwood|plywood)\b/i, "Composite"],
];

export function extractDesignHostLabel(url: string): string {
  try {
    const parts = new URL(url).hostname
      .toLowerCase()
      .replace(/\.$/, "")
      .split(".")
      .filter(Boolean);
    const prefixes = new Set(["www", "www2", "shop", "store", "eu", "ch", "uk", "us", "en", "de", "fr", "it", "m"]);
    while (parts.length > 2 && prefixes.has(parts[0])) parts.shift();
    return parts[0] || "";
  } catch {
    return "";
  }
}

export function isDesignHost(url: string): boolean {
  const label = extractDesignHostLabel(url);
  return DESIGN_HOST_LABELS.has(label);
}

export function detectDesignSubtype(probeText: string): DesignSubtype {
  const s = probeText.toLowerCase();
  if (
    /\b(?:lamp|l[aá]mpara|sconce|aplique|pendant|colgante|chandelier|floor\s+lamp|table\s+lamp|desk\s+lamp|desk\s+light|luminaires?|leuchte|arco|ph\s?5|snoopy|tizio|tolomeo)\b/i.test(
      s
    )
  ) {
    return "lighting";
  }
  if (/\b(?:rug|alfombra|teppich|tapis|blanket|manta|throw|cushion|coj[ií]n|pillow|curtain|cortina|linen\s+bedding|duvet)\b/i.test(s)) {
    return "textile";
  }
  if (/\b(?:tableware|vajilla|plate|plato|bowl|cuenco|carafe|jarra|glassware|copa|vaso|teapot|tetera|cutlery|cubiertos)\b/i.test(s)) {
    return "tableware";
  }
  if (/\b(?:vase|jarr[oó]n|mirror|espejo|spiegel|candle|vela|tray|bandeja|wall\s+clock|decorative|deco|objeto)\b/i.test(s)) {
    return "decor";
  }
  return "furniture";
}

export function extractDesignFromClip(clip: UniversalClipPayload): ExtractedDesignData {
  const probe = [clip.name, clip.brand, clip.materialText, clip.material, clip.description, clip.caption, clip.url]
    .filter(Boolean)
    .join(" ");

  const subtype = detectDesignSubtype(probe);
  const manufacturer = clip.brand?.trim() || undefined;

  let designer: string | undefined;
  const designerMatch = probe.match(
    /\b(?:designed\s+by|design\s+by|dise[nñ]o\s+de|entwurf\s+von)\s+([A-ZÀ-ÖØ-Ý][\p{L}'’.-]+(?:\s+(?:&|and|und)?\s*[A-ZÀ-ÖØ-Ý][\p{L}'’.-]+){0,3})/u
  );
  if (designerMatch) {
    designer = designerMatch[1].trim();
  }

  let designYear: number | undefined;
  const yearMatch = probe.match(/\b(?:since|designed\s+in|from|year)?\s*(19[0-9]\d|20[0-2]\d)\b/i);
  if (yearMatch) {
    designYear = parseInt(yearMatch[1], 10);
  }

  let dimensionsCm: string | undefined;
  const dimMatch = probe.match(
    /\b(\d{1,3}(?:[.,]\d+)?\s*[x×]\s*\d{1,3}(?:[.,]\d+)?(?:\s*[x×]\s*\d{1,3}(?:[.,]\d+)?)?\s*(?:cm|mm))\b/i
  );
  if (dimMatch) {
    dimensionsCm = dimMatch[1].replace(/\s+/g, " ").trim();
  }

  const materials: string[] = [];
  for (const [re, mat] of DESIGN_MATERIALS_RE) {
    if (re.test(probe) && !materials.includes(mat)) {
      materials.push(mat);
    }
  }
  if (clip.material && clip.material.trim() && !materials.includes(clip.material.trim())) {
    materials.unshift(clip.material.trim());
  }

  const finish = clip.color?.trim() || clip.colors?.[0]?.trim() || undefined;

  let room: string | undefined;
  const roomMatch = probe.match(/\b(living\s+room|dining\s+room|bedroom|kitchen|office|study|hallway|bathroom|balcony|terrace|sal[oó]n|comedor|dormitorio|cocina|despacho)\b/i);
  if (roomMatch) {
    room = roomMatch[1].trim();
  }

  return {
    subtype,
    design: {
      ...(designer ? { designer } : {}),
      ...(manufacturer ? { manufacturer } : {}),
      ...(designYear ? { designYear } : {}),
      ...(dimensionsCm ? { dimensionsCm } : {}),
      ...(materials.length > 0 ? { materials: materials.slice(0, 4) } : {}),
      ...(finish ? { finish } : {}),
      ...(room ? { room } : {}),
    },
  };
}

function getClaimEntityIds(claims: Record<string, any>, prop: string): string[] {
  const arr = Array.isArray(claims[prop]) ? claims[prop] : [];
  const ids: string[] = [];
  for (const c of arr) {
    const id = c?.mainsnak?.datavalue?.value?.id;
    if (typeof id === "string" && /^Q\d+$/i.test(id)) ids.push(id);
  }
  return ids;
}

export async function resolveDesignObject(
  query: string,
  options?: { fetchFn?: typeof fetch; timeoutMs?: number }
): Promise<ResolvedDesignObject | null> {
  const trimmed = query.trim();
  if (!trimmed) return null;
  const fetchFn = options?.fetchFn ?? fetch;
  const timeoutMs = options?.timeoutMs ?? 4500;
  const headers = {
    "User-Agent": "Curio/3.2 (https://curio.local; design-resolver)",
    Accept: "application/json",
  };

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const searchUrl = `https://www.wikidata.org/w/api.php?action=wbsearchentities&search=${encodeURIComponent(
      trimmed
    )}&language=en&uselang=en&format=json&limit=5`;
    const searchRes = await fetchFn(searchUrl, { headers, signal: controller.signal });
    if (!searchRes.ok) return null;
    const searchJson = await searchRes.json();
    const hit = (searchJson?.search || []).find((cand: any) =>
      /\b(?:chair|armchair|sofa|lamp|luminaire|table|desk|shelf|furniture|stool|object|clock|design)\b/i.test(
        `${cand.description || ""} ${cand.label || ""}`
      )
    ) || searchJson?.search?.[0];

    if (!hit?.id) return null;
    const qid = String(hit.id).toUpperCase();

    const entUrl = `https://www.wikidata.org/w/api.php?action=wbgetentities&ids=${encodeURIComponent(
      qid
    )}&props=claims|labels|descriptions&languages=en&format=json`;
    const entRes = await fetchFn(entUrl, { headers, signal: controller.signal });
    if (!entRes.ok) return null;
    const entJson = await entRes.json();
    const entity = entJson?.entities?.[qid];
    if (!entity) return null;

    const claims = entity.claims || {};
    const designerIds = [...getClaimEntityIds(claims, "P287"), ...getClaimEntityIds(claims, "P170")].slice(0, 2);
    const manufacturerIds = getClaimEntityIds(claims, "P176").slice(0, 2);
    const materialIds = getClaimEntityIds(claims, "P186").slice(0, 3);
    const relatedQids = Array.from(new Set([...designerIds, ...manufacturerIds, ...materialIds]));

    const labelMap = new Map<string, string>();
    if (relatedQids.length > 0) {
      const lblUrl = `https://www.wikidata.org/w/api.php?action=wbgetentities&ids=${encodeURIComponent(
        relatedQids.join("|")
      )}&props=labels&languages=en&format=json`;
      const lblRes = await fetchFn(lblUrl, { headers, signal: controller.signal }).catch(() => null);
      if (lblRes && lblRes.ok) {
        const lblJson = await lblRes.json();
        for (const [k, v] of Object.entries<any>(lblJson?.entities || {})) {
          const val = v?.labels?.en?.value;
          if (val) labelMap.set(k, String(val));
        }
      }
    }

    const p571Time = claims.P571?.[0]?.mainsnak?.datavalue?.value?.time;
    const yearMatch = typeof p571Time === "string" ? p571Time.match(/[+-]?(\d{4})/) : null;
    const designYear = yearMatch ? parseInt(yearMatch[1], 10) : undefined;

    const p18File = claims.P18?.[0]?.mainsnak?.datavalue?.value;
    const heroImageUrl =
      typeof p18File === "string" && p18File.trim()
        ? `https://commons.wikimedia.org/wiki/Special:FilePath/${encodeURIComponent(p18File.trim())}?width=800`
        : null;

    const designer = designerIds.map((id) => labelMap.get(id)).filter(Boolean).join(", ") || undefined;
    const manufacturer = manufacturerIds.map((id) => labelMap.get(id)).filter(Boolean)[0] || undefined;
    const materials = materialIds.map((id) => labelMap.get(id)).filter((v): v is string => Boolean(v));
    const title = entity.labels?.en?.value || hit.label || trimmed;
    const summary = entity.descriptions?.en?.value || hit.description || undefined;
    const subtype = detectDesignSubtype(`${title} ${summary || ""}`);

    return {
      title,
      subtype,
      ...(manufacturer ? { manufacturer } : {}),
      ...(summary ? { summary } : {}),
      heroImageUrl,
      typePath: "/product/furniture",
      coreType: "PRODUCT",
      canonicalExternalId: `wikidata:${qid}`,
      canonicalUrl: `https://www.wikidata.org/wiki/${qid}`,
      designFacets: {
        ...(designer ? { designer } : {}),
        ...(manufacturer ? { manufacturer } : {}),
        ...(designYear ? { designYear } : {}),
        ...(materials.length > 0 ? { materials } : {}),
      },
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}
