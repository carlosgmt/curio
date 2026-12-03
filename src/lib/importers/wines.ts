import { parseCSV } from "./csvParser";
import {
  extractWineVintageFromText,
  normalizeWineColorStyle,
  type WineColorStyle,
} from "../enrichment/providers/wines";

export interface ImportedWine {
  source: "vivino" | "cellartracker";
  coreType: "PRODUCT";
  typePath: "/product/beverage/wine";
  title: string;
  winery?: string;
  vintage?: number;
  country?: string;
  region?: string;
  appellation?: string;
  varietals?: string[];
  colorStyle?: WineColorStyle;
  abv?: number;
  bottleQty?: number;
  cellarLocation?: string;
  drinkingWindowFrom?: number;
  drinkingWindowTo?: number;
  rating10?: number;
  review?: string;
  dateTasted?: string;
  canonicalUrl?: string;
  canonicalExternalId: string;
  vivinoWineId?: string;
  vivinoVintageKey?: string;
  tags: string[];
}

function parseIntOrUndefined(raw?: string): number | undefined {
  if (!raw) return undefined;
  const n = parseInt(raw.replace(/[^0-9-]/g, ""), 10);
  return Number.isFinite(n) && n > 0 ? n : undefined;
}

function normalizeIsoDate(raw?: string): string | undefined {
  if (!raw || !raw.trim()) return undefined;
  const d = new Date(raw.trim());
  return Number.isNaN(d.getTime()) ? raw.trim() : d.toISOString().slice(0, 10);
}

/**
 * Parses Vivino GDPR data export CSV ("cellar.csv" / "ratings.csv" / "wishlist.csv").
 */
export function parseVivinoCSV(csvText: string): ImportedWine[] {
  const rows = parseCSV(csvText);
  if (rows.length === 0) return [];

  const wines: ImportedWine[] = [];
  for (const row of rows) {
    const wineName = (row["Wine"] || row["Wine Name"] || row["Name"] || "").trim();
    const winery = (row["Winery"] || row["Producer"] || "").trim() || undefined;
    if (!wineName) continue;

    const vintageRaw = (row["Vintage"] || "").trim();
    const vintage =
      parseIntOrUndefined(vintageRaw) ?? extractWineVintageFromText(wineName);
    const region = (row["Region"] || "").trim() || undefined;
    const country = (row["Country"] || "").trim() || undefined;
    const style = (row["Regional wine style"] || row["Wine style"] || row["Type"] || "").trim();
    const colorStyle = normalizeWineColorStyle(style || wineName);
    const grapesRaw = (row["Grape(s)"] || row["Grapes"] || row["Varietal"] || "").trim();
    const varietals = grapesRaw
      ? grapesRaw
          .split(/[,;/]+/)
          .map((g) => g.trim())
          .filter(Boolean)
      : undefined;

    const yourRating = parseFloat(row["Your rating"] || row["Personal rating"] || "");
    const rating10 =
      Number.isFinite(yourRating) && yourRating > 0
        ? Math.round(Math.min(10, yourRating * 2) * 10) / 10
        : undefined;

    const review = (row["Your review"] || row["Notes"] || "").trim() || undefined;
    const scanDate = normalizeIsoDate(row["Scan date"] || row["Date"] || "");
    const link = (row["Link"] || row["URL"] || "").trim() || undefined;
    const qty = parseIntOrUndefined(row["Quantity"] || row["Bottles"] || "");
    const windowRaw = (row["Drinking window"] || row["Drinking Window"] || "").trim();
    const windowMatch = windowRaw.match(/\b(19\d{2}|20\d{2})\s*[-–—]+\s*(19\d{2}|20\d{2})\b/);
    const drinkingWindowFrom = windowMatch ? parseInt(windowMatch[1], 10) : undefined;
    const drinkingWindowTo = windowMatch ? parseInt(windowMatch[2], 10) : undefined;

    const vivinoMatch = link?.match(/vivino\.com\/(?:[^/]+\/)*w\/(\d+)/i);
    const vivinoWineId = vivinoMatch?.[1];
    const vivinoVintageKey =
      vivinoWineId && vintage ? `${vivinoWineId}:${vintage}` : undefined;

    const title = winery && !wineName.toLowerCase().startsWith(winery.toLowerCase())
      ? `${winery} ${wineName}`
      : wineName;

    wines.push({
      source: "vivino",
      coreType: "PRODUCT",
      typePath: "/product/beverage/wine",
      title,
      winery,
      vintage,
      country,
      region,
      appellation: style || undefined,
      varietals,
      colorStyle,
      bottleQty: qty,
      drinkingWindowFrom,
      drinkingWindowTo,
      rating10,
      review,
      dateTasted: scanDate,
      canonicalUrl: link,
      canonicalExternalId:
        vivinoVintageKey
          ? `vivino_vintage:${vivinoVintageKey}`
          : `vivino:${title.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-${vintage ?? "nv"}`,
      vivinoWineId,
      vivinoVintageKey,
      tags: ["wine", "vivino", ...(country ? [country.toLowerCase()] : [])],
    });
  }

  return wines;
}

/**
 * Parses CellarTracker CSV cellar export.
 */
export function parseCellarTrackerCSV(csvText: string): ImportedWine[] {
  const rows = parseCSV(csvText);
  if (rows.length === 0) return [];

  const wines: ImportedWine[] = [];
  for (const row of rows) {
    const wineName = (row["Wine"] || "").trim();
    const producer = (row["Producer"] || "").trim() || undefined;
    if (!wineName) continue;

    const vintage =
      parseIntOrUndefined(row["Vintage"] || "") ?? extractWineVintageFromText(wineName);
    const country = (row["Country"] || "").trim() || undefined;
    const region = (row["Region"] || "").trim() || undefined;
    const appellation = (row["Appellation"] || row["SubRegion"] || "").trim() || undefined;
    const varietalRaw = (row["Varietal"] || row["MasterVarietal"] || "").trim();
    const varietals = varietalRaw
      ? varietalRaw
          .split(/[,;/]+/)
          .map((g) => g.trim())
          .filter(Boolean)
      : undefined;
    const colorStyle = normalizeWineColorStyle(row["Color"] || row["Type"] || row["Category"] || wineName);
    const qty = parseIntOrUndefined(row["Quantity"] || row["PCount"] || "");
    const cellarLocation =
      [row["Location"], row["Bin"]].map((s) => (s || "").trim()).filter(Boolean).join(" / ") ||
      undefined;
    const drinkingWindowFrom = parseIntOrUndefined(row["BeginConsume"] || "");
    const drinkingWindowTo = parseIntOrUndefined(row["EndConsume"] || "");

    const rawScore = parseFloat(row["MyScore"] || row["Valuation"] ? row["MyScore"] || "" : "");
    const rating10 =
      Number.isFinite(rawScore) && rawScore > 0
        ? rawScore > 10
          ? Math.round(Math.min(10, rawScore / 10) * 10) / 10
          : Math.round(Math.min(10, rawScore) * 10) / 10
        : undefined;

    const review =
      (row["MyNotes"] || row["PrivateNotes"] || row["PersonalNote"] || row["Notes"] || "").trim() ||
      undefined;
    const iWine = (row["iWine"] || "").trim();

    wines.push({
      source: "cellartracker",
      coreType: "PRODUCT",
      typePath: "/product/beverage/wine",
      title: wineName,
      winery: producer,
      vintage,
      country,
      region,
      appellation,
      varietals,
      colorStyle,
      bottleQty: qty,
      cellarLocation,
      drinkingWindowFrom,
      drinkingWindowTo,
      rating10,
      review,
      canonicalExternalId: iWine
        ? `cellartracker:${iWine}-${vintage ?? "nv"}`
        : `cellartracker:${wineName.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-${vintage ?? "nv"}`,
      tags: ["wine", "cellartracker", ...(country ? [country.toLowerCase()] : [])],
    });
  }

  return wines;
}
