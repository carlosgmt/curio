import type { UniversalClipPayload } from "@/lib/clip/protocol";

export type WineColorStyle =
  | "red"
  | "white"
  | "rose"
  | "sparkling"
  | "orange"
  | "fortified"
  | "dessert";

export interface ExtractedWineData {
  winery?: string;
  vintage?: number;
  country?: string;
  region?: string;
  appellation?: string;
  varietals?: string[];
  colorStyle?: WineColorStyle;
  abv?: number;
  tastingNotes?: string[];
  bottleFormatMl?: number;
  vivinoWineId?: string;
  vivinoVintageKey?: string;
}

const WINE_HOSTS_RE =
  /(?:^|\.)(?:provini\.ch|decantalo\.com|lavinia\.com|lavinia\.es|lavinia\.fr|vivino\.com|wine-searcher\.com|bodeboca\.com|millesima\.[a-z.]+|chateauonline\.[a-z.]+)$/i;

const VARIETAL_PATTERNS: Array<[RegExp, string]> = [
  [/\bpinot\s*noir\b/i, "Pinot Noir"],
  [/\btempranillo\b/i, "Tempranillo"],
  [/\bnebbiolo\b/i, "Nebbiolo"],
  [/\bsangiovese\b/i, "Sangiovese"],
  [/\bcabernet\s*sauvignon\b/i, "Cabernet Sauvignon"],
  [/\bcabernet\s*franc\b/i, "Cabernet Franc"],
  [/\bmerlot\b/i, "Merlot"],
  [/\bsyrah\b|\bshiraz\b/i, "Syrah"],
  [/\bgrenache\b|\bgarnacha\b/i, "Grenache"],
  [/\bmourv[eè]dre\b|\bmonastrell\b/i, "Mourvedre"],
  [/\bmalbec\b/i, "Malbec"],
  [/\bchardonnay\b/i, "Chardonnay"],
  [/\bsauvignon\s*blanc\b/i, "Sauvignon Blanc"],
  [/\briesling\b/i, "Riesling"],
  [/\bchenin\s*blanc\b/i, "Chenin Blanc"],
  [/\balbari[nñ]o\b/i, "Albariño"],
  [/\bgodello\b/i, "Godello"],
  [/\bmenc[ií]a\b/i, "Mencía"],
  [/\bgamay\b/i, "Gamay"],
  [/\bgr[uü]ner\s*veltliner\b/i, "Grüner Veltliner"],
  [/\bviognier\b/i, "Viognier"],
  [/\bpetite?\s*arvine\b/i, "Petite Arvine"],
  [/\bchasselas\b/i, "Chasselas"],
  [/\bcorvina\b/i, "Corvina"],
  [/\bnerello\s*mascalese\b/i, "Nerello Mascalese"],
];

const REGION_COUNTRIES: Array<{ re: RegExp; region: string; country: string }> = [
  { re: /\brioja\b/i, region: "Rioja", country: "Spain" },
  { re: /\bribera\s+del\s+duero\b/i, region: "Ribera del Duero", country: "Spain" },
  { re: /\bpriorat\b/i, region: "Priorat", country: "Spain" },
  { re: /\br[ií]as\s+baixas\b/i, region: "Rías Baixas", country: "Spain" },
  { re: /\bbierzo\b/i, region: "Bierzo", country: "Spain" },
  { re: /\bjerez\b|\bsherry\b/i, region: "Jerez", country: "Spain" },
  { re: /\bburgundy\b|\bbourgogne\b|\bc[oô]te\s+de\s+(?:nuits|beaune)\b|\bchablis\b/i, region: "Burgundy", country: "France" },
  { re: /\bbordeaux\b|\bpauillac\b|\bmargaux\b|\bpomerol\b|\bsaint-[eé]milion\b/i, region: "Bordeaux", country: "France" },
  { re: /\bchampagne\b/i, region: "Champagne", country: "France" },
  { re: /\brh[oô]ne\b|\bch[aâ]teauneuf-du-pape\b|\bc[oô]te[- ]r[oô]tie\b/i, region: "Rhône Valley", country: "France" },
  { re: /\bloire\b|\bsancerre\b|\bpouilly-fum[eé]\b/i, region: "Loire Valley", country: "France" },
  { re: /\bjura\b|\barbois\b/i, region: "Jura", country: "France" },
  { re: /\balsace\b/i, region: "Alsace", country: "France" },
  { re: /\bpiedmont\b|\bpiemonte\b|\bbarolo\b|\bbarbaresco\b|\blanghe\b/i, region: "Piedmont", country: "Italy" },
  { re: /\btuscany\b|\btoscana\b|\bchianti\b|\bbrunello\b|\bmontalcino\b|\bbolgheri\b/i, region: "Tuscany", country: "Italy" },
  { re: /\betna\b/i, region: "Sicily", country: "Italy" },
  { re: /\bvalpolicella\b|\bamarone\b/i, region: "Veneto", country: "Italy" },
  { re: /\bvalais\b|\bwallis\b/i, region: "Valais", country: "Switzerland" },
  { re: /\blavaux\b|\bvaud\b/i, region: "Vaud", country: "Switzerland" },
  { re: /\bmosel\b/i, region: "Mosel", country: "Germany" },
  { re: /\brheingau\b|\bpfalz\b/i, region: "Rhine", country: "Germany" },
  { re: /\bwachau\b/i, region: "Wachau", country: "Austria" },
  { re: /\bdouro\b/i, region: "Douro", country: "Portugal" },
  { re: /\bnapa(?:\s+valley)?\b|\bsonoma\b/i, region: "California", country: "USA" },
  { re: /\bwillamette\b/i, region: "Oregon", country: "USA" },
  { re: /\bmendoza\b/i, region: "Mendoza", country: "Argentina" },
];

export function isWineHost(url: string): boolean {
  try {
    const hostname = new URL(url).hostname.toLowerCase();
    return WINE_HOSTS_RE.test(hostname);
  } catch {
    return false;
  }
}

export function extractWineVintageFromText(text: string): number | undefined {
  const matches = text.match(/\b(19[5-9]\d|20[0-2]\d)\b/g);
  if (!matches) return undefined;
  const parsed = Number(matches[0]);
  return Number.isInteger(parsed) && parsed >= 1950 && parsed <= 2035 ? parsed : undefined;
}

export function normalizeWineColorStyle(raw?: string | null): WineColorStyle | undefined {
  if (!raw) return undefined;
  const s = raw.toLowerCase();
  if (/\b(?:red|tinto|rouge|rot|rosso)\b/.test(s)) return "red";
  if (/\b(?:white|blanco|blanc|weiss|bianco)\b/.test(s)) return "white";
  if (/\b(?:ros[eé]|rosado|rosato)\b/.test(s)) return "rose";
  if (/\b(?:sparkling|espumoso|champagne|cava|prosecco|cr[eé]mant|pet-?nat|brut)\b/.test(s)) {
    return "sparkling";
  }
  if (/\borange\b|\bskin[- ]contact\b|\b[aá]mbar\b/.test(s)) return "orange";
  if (/\b(?:fortified|sherry|port|porto|jerez|madeira)\b/.test(s)) return "fortified";
  if (/\b(?:dessert|sauternes|tokaj|ice\s*wine|passito|dulce)\b/.test(s)) return "dessert";
  return undefined;
}

export function extractWineFromClip(clip: UniversalClipPayload): ExtractedWineData {
  const probe = [clip.name, clip.brand, clip.description, clip.caption, clip.selection, clip.url]
    .filter(Boolean)
    .join(" ");

  const vintage = extractWineVintageFromText(`${clip.name || ""} ${clip.url || ""} ${clip.description || ""}`);

  let winery = clip.brand?.trim() || undefined;
  if (!winery && clip.name) {
    const estateMatch = clip.name.match(
      /\b((?:Domaine|Ch[aâ]teau|Bodegas?|Weingut|Tenuta|Podere|Finca|Maison|Caves?)\s+[\p{L}\p{N}'’.-]+(?:\s+[\p{L}\p{N}'’.-]+){0,2})/u
    );
    if (estateMatch) {
      winery = estateMatch[1].trim();
    }
  }

  let country: string | undefined;
  let region: string | undefined;
  for (const rc of REGION_COUNTRIES) {
    if (rc.re.test(probe)) {
      region = rc.region;
      country = rc.country;
      break;
    }
  }

  let appellation: string | undefined;
  const appMatch = probe.match(
    /\b((?:D\.?O\.?Ca\.?|D\.?O\.?C\.?G\.?|D\.?O\.?C\.?|A\.?O\.?C\.?|A\.?O\.?P\.?|D\.?O\.?|I\.?G\.?T\.?|Grand Cru|Premier Cru|1er Cru)\s+[A-ZÀ-ÖØ-Ý][\p{L}'’-]+(?:\s+[\p{L}'’-]+){0,2})/u
  );
  if (appMatch) {
    appellation = appMatch[1].trim();
  }

  const varietals: string[] = [];
  for (const [re, label] of VARIETAL_PATTERNS) {
    if (re.test(probe) && !varietals.includes(label)) {
      varietals.push(label);
    }
  }

  const colorStyle = normalizeWineColorStyle(probe);

  let abv: number | undefined;
  const abvMatch = probe.match(/\b(1?\d(?:[.,]\d{1,2})?)\s*%\s*(?:vol|alc|abv)?/i);
  if (abvMatch) {
    const num = parseFloat(abvMatch[1].replace(",", "."));
    if (Number.isFinite(num) && num >= 4 && num <= 24) {
      abv = num;
    }
  }

  let bottleFormatMl: number | undefined;
  const mlMatch = probe.match(/\b(375|500|750|1500|3000)\s*ml\b/i);
  if (mlMatch) {
    bottleFormatMl = parseInt(mlMatch[1], 10);
  } else if (/\b(75|150)\s*cl\b/i.test(probe)) {
    const clMatch = probe.match(/\b(75|150)\s*cl\b/i);
    if (clMatch) bottleFormatMl = parseInt(clMatch[1], 10) * 10;
  } else if (/\bmagnum\b/i.test(probe)) {
    bottleFormatMl = 1500;
  }

  let vivinoWineId: string | undefined;
  let vivinoVintageKey: string | undefined;
  const vivinoMatch = clip.url.match(/vivino\.com\/(?:[^/]+\/)*w\/(\d+)/i);
  if (vivinoMatch) {
    vivinoWineId = vivinoMatch[1];
    vivinoVintageKey = vintage ? `${vivinoWineId}:${vintage}` : undefined;
  }

  return {
    ...(winery ? { winery } : {}),
    ...(vintage ? { vintage } : {}),
    ...(country ? { country } : {}),
    ...(region ? { region } : {}),
    ...(appellation ? { appellation } : {}),
    ...(varietals.length > 0 ? { varietals } : {}),
    ...(colorStyle ? { colorStyle } : {}),
    ...(abv !== undefined ? { abv } : {}),
    ...(bottleFormatMl ? { bottleFormatMl } : {}),
    ...(vivinoWineId ? { vivinoWineId } : {}),
    ...(vivinoVintageKey ? { vivinoVintageKey } : {}),
  };
}
