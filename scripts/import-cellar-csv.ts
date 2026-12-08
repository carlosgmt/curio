#!/usr/bin/env bun
/**
 * Import wine_cellar_inventory_complete.csv (+ optional wine_photos_drunk_log-v2.csv) into Curio via HTTP API.
 * Never writes directly to live SQLite while the Curio container runs.
 *
 * Usage:
 *   python3 ~/Utilities/Scripts/secret_helper.py exec -k INSTINCT_CURIO_INTERNAL_TOKEN -- \
 *     bun run scripts/import-cellar-csv.ts --csv <path> --photo-map <path> [--drunk-csv <path>] [--base-url http://127.0.0.1:3000/curio]
 */

import { readFileSync } from "fs";

interface PhotoMapEntry {
  source_file: string;
  slug: string;
  wine_name: string;
  winery: string;
}

interface AgingOverride {
  agingClass: "improve" | "peak" | "fresh";
  peakWindow: string;
  agingNote: string;
  decantingMinutes?: number;
  qualityTier?: string;
}

const AGING_BY_SLUG: Record<string, AgingOverride> = {
  "samuel-billaud-chablis-les-fourneaux-2019": {
    agingClass: "improve",
    peakWindow: "2027–2034",
    agingNote: "Premier Cru Kimmeridgian mineral core and taut 2019 acidity will soften and develop hazelnut/honeyed depth over 5–8+ years.",
    qualityTier: "Collector",
  },
  "paixar-dragonte-2021": {
    agingClass: "improve",
    peakWindow: "2027–2033",
    agingNote: "High-altitude old-vine Bierzo Mencía from a structured vintage; tannins integrate further with time (decant 60m if opened now).",
    decantingMinutes: 60,
    qualityTier: "Collector",
  },
  "germanier-amigne-vetroz-2-bees-2024": {
    agingClass: "improve",
    peakWindow: "2028–2035",
    agingNote: "2-Bee off-dry Amigne balances residual sugar with high Valais acidity and ages gracefully into marmalade, saffron, and beeswax.",
    qualityTier: "Collector",
  },
  "marques-de-riscal-reserva-2021": {
    agingClass: "improve",
    peakWindow: "2028–2034",
    agingNote: "Classic oak-aged Rioja Reserva; young 2021 tannins and American oak spice mellow into silky balsamic leather with 2–6 years in cellar.",
    decantingMinutes: 30,
    qualityTier: "Premium",
  },
  "peter-zemmer-pinot-grigio-giatl": {
    agingClass: "improve",
    peakWindow: "2027–2031",
    agingNote: "Barrel-fermented single-vineyard Alto Adige Riserva gains creamy brioche and spiced pear complexity over 3–5 years.",
    qualityTier: "Prestige",
  },
  "las-flores-gran-reserva-2016": {
    agingClass: "peak",
    peakWindow: "Now–2030",
    agingNote: "2016 Rioja Gran Reserva has already completed extended bottle maturation and sits squarely in its savory drinking window.",
    decantingMinutes: 30,
    qualityTier: "Prestige",
  },
  "billiot-champagne-grand-cru-ambonnay-nv": {
    agingClass: "peak",
    peakWindow: "Now–2032",
    agingNote: "Non-malolactic Ambonnay Grand Cru grower Champagne drinking brilliantly today; holds richness cleanly through 2032.",
    qualityTier: "Collector",
  },
  "pittacum-mencia-2020": {
    agingClass: "peak",
    peakWindow: "Now–2029",
    agingNote: "2020 Bierzo oak-aged Mencía is open, supple, and ready to pour alongside grilled meats.",
    decantingMinutes: 20,
    qualityTier: "Premium",
  },
  "madonna-delle-vittorie-capoalago-gewurztraminer": {
    agingClass: "peak",
    peakWindow: "Now–2029",
    agingNote: "Aromatic Garda Gewürztraminer at peak expressive lychee/rose perfume; best enjoyed within the next 2–3 years.",
    qualityTier: "Premium",
  },
  "vecchia-torre-salice-salentino": {
    agingClass: "peak",
    peakWindow: "Now–2029",
    agingNote: "Supple southern Italian Negroamaro blend drinking smoothly now with hearty pasta and roasted dishes.",
    qualityTier: "Everyday",
  },
  "chapoutier-costieres-de-nimes-2025": {
    agingClass: "peak",
    peakWindow: "Now–2029",
    agingNote: "Juicy Southern Rhône Grenache-Syrah crafted for approachable medium-term enjoyment.",
    qualityTier: "Everyday",
  },
  "carpene-malvolti-1868-prosecco-nv": {
    agingClass: "fresh",
    peakWindow: "Now–2027",
    agingNote: "Benchmark Conegliano Prosecco made for crisp primary green-apple freshness and fine perlage.",
    qualityTier: "Premium",
  },
  "col-del-sol-prosecco-superiore-nv": {
    agingClass: "fresh",
    peakWindow: "Now–2027",
    agingNote: "Extra Dry Valdobbiadene Prosecco best opened chilled within 12 months for bright orchard fruit.",
    qualityTier: "Everyday",
  },
  "valcombe-fendant-valais-50cl": {
    agingClass: "fresh",
    peakWindow: "Now–2027",
    agingNote: "50 cl Swiss Valais Chasselas meant to be poured crisp and young with fondue, raclette, or aperitivo.",
    qualityTier: "Everyday",
  },
  "360-loire-sauvignon-blanc": {
    agingClass: "fresh",
    peakWindow: "Now–2027",
    agingNote: "Zesty 11% ABV Loire Sauvignon Blanc prioritizing bright lime and crisp palate vibrancy now.",
    qualityTier: "Everyday",
  },
  "piero-gatti-piemonte-brachetto-2025": {
    agingClass: "fresh",
    peakWindow: "Now–2027",
    agingNote: "Low-alcohol sweet aromatic red frizzante; vibrant strawberry/rose aromas are best enjoyed very fresh.",
    qualityTier: "Premium",
  },
  "villa-antinori-bianco-2025": {
    agingClass: "fresh",
    peakWindow: "Now–2027",
    agingNote: "Stainless-steel Tuscan white bottled for crisp citrus and floral vibrancy in its first 1–2 years.",
    qualityTier: "Premium",
  },
  "castelfeder-pinot-grigio-15": {
    agingClass: "fresh",
    peakWindow: "Now–2028",
    agingNote: "Steel-aged Alto Adige Pinot Grigio highlighting clean alpine pear and minerality while young.",
    qualityTier: "Premium",
  },
  "jasci-pecorino-biologico": {
    agingClass: "fresh",
    peakWindow: "Now–2028",
    agingNote: "Organic Abruzzo Pecorino shining now for herbal citrus lift and crisp seaside pairings.",
    qualityTier: "Premium",
  },
  "colligny-champagne-brut-nv": {
    agingClass: "fresh",
    peakWindow: "Now–2028",
    agingNote: "Non-vintage Champagne Brut blended for immediate celebratory drinking without further cellaring.",
    qualityTier: "Everyday",
  },
  "epicuro-salice-salentino-2024": {
    agingClass: "fresh",
    peakWindow: "Now–2028",
    agingNote: "Fruit-forward 2024 oak-aged Puglian red at its juiciest over the next 1–2 years.",
    qualityTier: "Everyday",
  },
};

function parseCsvRows(text: string): Array<Record<string, string>> {
  const cleanText = text.replace(/^\uFEFF/, "");
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;

  for (let i = 0; i < cleanText.length; i++) {
    const ch = cleanText[i];
    if (inQuotes) {
      if (ch === '"') {
        if (cleanText[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      row.push(field);
      field = "";
    } else if (ch === "\n") {
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else if (ch !== "\r") {
      field += ch;
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }

  const headers = rows[0] ?? [];
  return rows
    .slice(1)
    .filter((r) => r.some((v) => v.trim().length > 0))
    .map((r) => {
      const obj: Record<string, string> = {};
      headers.forEach((h, idx) => {
        obj[h.trim()] = (r[idx] ?? "").trim();
      });
      return obj;
    });
}

function parseColorStyle(typeCol: string): string | null {
  const s = typeCol.toLowerCase();
  if (!s || s.includes("not captured") || s.includes("confirm color")) return null;
  if (s.includes("sweet") && s.includes("sparkling")) return "dessert";
  if (s.includes("sparkling") || s.includes("champagne") || s.includes("prosecco") || s.includes("cava")) {
    return "sparkling";
  }
  if (s.includes("orange") || s.includes("skin-contact")) return "orange";
  if (s.includes("sweet") || s.includes("dessert")) return "dessert";
  if (s.includes("ros")) return "rose";
  if (s.includes("white")) return "white";
  if (s.includes("red")) return "red";
  return null;
}

function parseFormatMl(sizeCol: string): number {
  const s = sizeCol.toLowerCase();
  if (s.includes("50 cl") || s.includes("500 ml")) return 500;
  if (s.includes("37.5") || s.includes("375")) return 375;
  if (s.includes("150 cl") || s.includes("1.5")) return 1500;
  return 750;
}

function parseVarietals(col: string): string[] {
  if (!col || col.toLowerCase().includes("not captured")) return [];
  return col
    .replace(/\([^)]*\)/g, "")
    .split(/,|&|\band\b/i)
    .map((v) => v.trim())
    .filter((v) => v.length > 1);
}

function slugifyWineKey(input: string): string {
  return input
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 96);
}

function unescapeMarkdownPunctuation(val: string): string {
  return val.replace(/\\#/g, "#").replace(/\\~/g, "~");
}

function cleanOptionalText(val: string | undefined): string | null {
  const s = unescapeMarkdownPunctuation((val ?? "").trim());
  if (!s) return null;
  const lower = s.toLowerCase();
  if (
    lower === "not captured" ||
    lower.startsWith("not captured (") ||
    lower.startsWith("unknown (") ||
    lower === "depends on style" ||
    lower === "depends on wine style"
  ) {
    return null;
  }
  return s;
}

function buildDrunkEventNote(row: Record<string, string>): string {
  const venue = cleanOptionalText(row["Venue"]);
  const location = cleanOptionalText(row["Location"]);
  const occasion = cleanOptionalText(row["Occasion / Companions"]);
  const place = [venue, location].filter(Boolean).join(", ");
  const rawNote = cleanOptionalText(row["Notes"]);

  const isRedundantPlaceNote =
    Boolean(place) &&
    Boolean(rawNote) &&
    (/^Photographed\s+(?:at|in|on\s+the\s+table\s+in)\s+[^.;]+[. ]*$/i.test(rawNote!) ||
      rawNote === "Photographed in Zürich alongside 3 other Spanish wines.");
  const extraNote = isRedundantPlaceNote ? null : rawNote;

  const header = [place, occasion].filter(Boolean).join(" — ");
  return (
    [header, extraNote].filter(Boolean).join(" · ").slice(0, 580) ||
    cleanOptionalText(row["Status"]) ||
    "Drunk"
  );
}

function getArg(flag: string, fallback?: string): string | undefined {
  const idx = process.argv.indexOf(flag);
  if (idx >= 0 && process.argv[idx + 1]) return process.argv[idx + 1];
  return fallback;
}

async function importInventoryCsv(
  baseUrl: string,
  token: string,
  csvPath: string,
  photoMapPath: string
) {
  const csvRows = parseCsvRows(readFileSync(csvPath, "utf8"));
  const photoMap = JSON.parse(readFileSync(photoMapPath, "utf8")) as PhotoMapEntry[];
  const slugBySourceFile = new Map(photoMap.map((p) => [p.source_file, p.slug]));

  let created = 0;
  let deduped = 0;

  for (const row of csvRows) {
    const slug = slugBySourceFile.get(row["Source File"]);
    if (!slug) {
      throw new Error(`Missing photo_map slug for Source File '${row["Source File"]}'`);
    }
    const aging = AGING_BY_SLUG[slug];
    if (!aging) {
      throw new Error(`Missing aging classification for slug '${slug}'`);
    }
    const vintageNum = /^\d{4}$/.test(row["Vintage"]) ? Number(row["Vintage"]) : null;
    const pairings = row["Food Pairings"]
      ? row["Food Pairings"].split(",").map((p) => p.trim()).filter(Boolean)
      : [];

    const payload = {
      slug,
      title: row["Wine Name"],
      winery: cleanOptionalText(row["Winery / Producer"]),
      vintage: vintageNum,
      country: cleanOptionalText(row["Country"]),
      region: cleanOptionalText(row["Region / Appellation"]),
      appellation: cleanOptionalText(row["Region / Appellation"]),
      varietals: parseVarietals(row["Grape Variety"] || ""),
      colorStyle: parseColorStyle(row["Type"] || ""),
      qualityTier: aging.qualityTier ?? cleanOptionalText(row["Quality Tier"]),
      agingClass: aging.agingClass,
      peakWindow: aging.peakWindow,
      agingNote: aging.agingNote,
      drinkingWindowNote: cleanOptionalText(row["Drinking Window"]),
      servingTempLabel: cleanOptionalText(row["Serving Temp (C)"]),
      ...(aging.decantingMinutes ? { decantingMinutes: aging.decantingMinutes } : {}),
      tastingNotes: cleanOptionalText(row["Quality Assessment"]) ? [row["Quality Assessment"]] : [],
      cellarPairings: pairings,
      bottleQty: 1,
      bottleFormatMl: parseFormatMl(row["Bottle Size"] || "75 cl"),
      imageUrl: `/curio/api/v1/media/wines/${slug}.webp`,
      tags: [
        "cellar",
        `aging:${aging.agingClass}`,
        cleanOptionalText(row["Country"])?.toLowerCase() || "",
      ].filter(Boolean),
    };

    const res = await fetch(`${baseUrl}/api/v1/internal/cellar/wines`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Instinct-Internal-Auth": token,
        "X-Instinct-Principal": "carlos",
      },
      body: JSON.stringify(payload),
    });
    const body = (await res.json().catch(() => ({}))) as Record<string, any>;
    if (!res.ok) {
      throw new Error(`Import failed for ${slug} (${res.status}): ${JSON.stringify(body)}`);
    }
    if (body.deduped) deduped++;
    else created++;
    console.log(`INV ${body.deduped ? "DEDUPED" : "CREATED"} ${slug}`);
  }
  console.log(`Inventory CSV: created=${created}, deduped=${deduped}, rows=${csvRows.length}`);
}

async function importDrunkLogCsv(baseUrl: string, token: string, drunkCsvPath: string) {
  const rows = parseCsvRows(readFileSync(drunkCsvPath, "utf8"));
  let winesCreated = 0;
  let winesDeduped = 0;
  let eventsCreated = 0;
  let eventsUpdated = 0;
  let eventsSkipped = 0;

  for (const row of rows) {
    const title = row["Wine Name"];
    if (!title) continue;
    const winery = cleanOptionalText(row["Winery / Producer"]);
    const vintageMatch = (row["Vintage"] || "").match(/\b(19\d\d|20[0-3]\d)\b/);
    const vintageNum = vintageMatch ? Number(vintageMatch[1]) : null;
    const slug = `drunk-${slugifyWineKey([winery, title, vintageNum ?? "nv"].filter(Boolean).join("-"))}`;

    const pairingsRaw = cleanOptionalText(row["Food Pairings"]);
    const pairings = pairingsRaw
      ? pairingsRaw.split(",").map((p) => p.trim()).filter(Boolean)
      : [];
    const assessment = cleanOptionalText(row["Quality Assessment"]);
    const country = cleanOptionalText(row["Country"]);

    const createPayload = {
      slug,
      title,
      winery,
      vintage: vintageNum,
      country,
      region: cleanOptionalText(row["Region / Appellation"]),
      appellation: cleanOptionalText(row["Region / Appellation"]),
      varietals: parseVarietals(row["Grape Variety"] || ""),
      colorStyle: parseColorStyle(row["Type"] || ""),
      qualityTier: cleanOptionalText(row["Quality Tier"]),
      drinkingWindowNote: cleanOptionalText(row["Drinking Window"]),
      servingTempLabel: cleanOptionalText(row["Serving Temp (C)"]),
      tastingNotes: assessment ? [assessment] : [],
      cellarPairings: pairings,
      bottleQty: 0,
      bottleFormatMl: parseFormatMl(row["Bottle Size"] || "75 cl"),
      tags: ["cellar", "drunk-log", country ? country.toLowerCase() : ""].filter(Boolean),
    };

    const res = await fetch(`${baseUrl}/api/v1/internal/cellar/wines`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Instinct-Internal-Auth": token,
        "X-Instinct-Principal": "carlos",
      },
      body: JSON.stringify(createPayload),
    });
    const body = (await res.json().catch(() => ({}))) as Record<string, any>;
    if (!res.ok || !body.wine?.id) {
      throw new Error(`Drunk-log wine upsert failed for ${slug} (${res.status}): ${JSON.stringify(body)}`);
    }
    if (body.deduped) winesDeduped++;
    else winesCreated++;

    const rawDate = (row["Photo Date (Assumed Date Drunk)"] || "").trim();
    const date = /^\d{4}-\d{2}-\d{2}$/.test(rawDate) ? rawDate : new Date().toISOString().slice(0, 10);
    const note = buildDrunkEventNote(row);

    const existingEvents = Array.isArray(body.wine.cellarEvents) ? body.wine.cellarEvents : [];
    const alreadyLogged = existingEvents.some(
      (ev: any) => ev?.type === "drank" && ev?.date === date && (ev?.note || "") === note
    );
    if (alreadyLogged) {
      eventsSkipped++;
      continue;
    }

    const staleEvents = existingEvents.filter(
      (ev: any) => ev?.type === "drank" && ev?.date === date && (ev?.actor === "import" || !ev?.actor)
    );
    for (const stale of staleEvents) {
      const delRes = await fetch(
        `${baseUrl}/api/v1/internal/cellar/wines/${encodeURIComponent(body.wine.id)}/events?eventId=${encodeURIComponent(stale.id)}&restoreQty=false`,
        {
          method: "DELETE",
          headers: {
            "X-Instinct-Internal-Auth": token,
            "X-Instinct-Principal": "carlos",
          },
        }
      );
      if (!delRes.ok) {
        const delBody = await delRes.text().catch(() => "");
        throw new Error(`Failed deleting stale event ${stale.id} for ${slug} (${delRes.status}): ${delBody}`);
      }
    }

    const evRes = await fetch(
      `${baseUrl}/api/v1/internal/cellar/wines/${encodeURIComponent(body.wine.id)}/events`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Instinct-Internal-Auth": token,
          "X-Instinct-Principal": "carlos",
        },
        body: JSON.stringify({
          type: "drank",
          date,
          note,
          decrementQty: false,
          actor: "import",
        }),
      }
    );
    const evBody = (await evRes.json().catch(() => ({}))) as Record<string, any>;
    if (!evRes.ok) {
      throw new Error(`Drunk-log event failed for ${slug} (${evRes.status}): ${JSON.stringify(evBody)}`);
    }
    if (staleEvents.length > 0) {
      eventsUpdated++;
      console.log(`DRANK_EVENT_UPDATED ${date} ${slug}`);
    } else {
      eventsCreated++;
      console.log(`DRANK_EVENT ${date} ${slug}`);
    }
  }

  console.log(
    `Drunk CSV: winesCreated=${winesCreated}, winesDeduped=${winesDeduped}, eventsCreated=${eventsCreated}, eventsUpdated=${eventsUpdated}, eventsSkipped=${eventsSkipped}, rows=${rows.length}`
  );
}

async function main() {
  const csvPath = getArg("--csv");
  const photoMapPath = getArg("--photo-map");
  const drunkCsvPath = getArg("--drunk-csv");
  const baseUrl = (getArg("--base-url", "http://127.0.0.1:3000/curio") || "").replace(/\/+$/, "");
  const token = (process.env.INSTINCT_CURIO_INTERNAL_TOKEN || "").trim();

  if (!csvPath && !drunkCsvPath) {
    console.error(
      "Usage: bun run scripts/import-cellar-csv.ts [--csv <file.csv> --photo-map <photo_map.json>] [--drunk-csv <drunk_log.csv>] [--base-url <url>]"
    );
    process.exit(2);
  }
  if ((csvPath && !photoMapPath) || (!csvPath && photoMapPath)) {
    console.error("--csv and --photo-map must be provided together.");
    process.exit(2);
  }
  if (!token) {
    console.error("INSTINCT_CURIO_INTERNAL_TOKEN env var is required.");
    process.exit(2);
  }

  if (csvPath && photoMapPath) {
    await importInventoryCsv(baseUrl, token, csvPath, photoMapPath);
  }
  if (drunkCsvPath) {
    await importDrunkLogCsv(baseUrl, token, drunkCsvPath);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
