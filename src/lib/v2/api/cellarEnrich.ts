import fs from "fs";
import path from "path";
import type Database from "better-sqlite3";
import {
  downloadWineLabelImage,
  resolveWineLabelAndQuality,
} from "@/lib/enrichment/providers/wineEnrich";
import { updateItem } from "@/lib/v2/items/service";
import { slugifyWineKey } from "./cellar";

interface WineDbRow {
  id: string;
  title: string;
  brand_or_creator: string | null;
  year: number | null;
  hero_image_url: string | null;
  canonical_url: string | null;
  facets_json: string | null;
  private_state_json: string | null;
}

function safeParseJson(raw: string | null | undefined): Record<string, unknown> {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

export function resolveCellarMediaDir(): string {
  if (process.env.MEDIA_PATH) {
    return path.resolve(process.env.MEDIA_PATH);
  }
  if (fs.existsSync(/*turbopackIgnore: true*/ "/data/media")) {
    return "/data/media";
  }
  if (
    process.env.NODE_ENV !== "test" &&
    fs.existsSync(/*turbopackIgnore: true*/ "/Users/carlosgmt/dockermounts/curio/media")
  ) {
    return path.resolve("/Users/carlosgmt/dockermounts/curio/media");
  }
  return path.resolve(process.cwd(), "data", "media");
}

export interface EnrichCellarOptions {
  limit?: number;
  wineId?: string | null;
  includeScores?: boolean;
  onlyMissingLabels?: boolean;
  mediaDir?: string;
  tavilyApiKey?: string;
  fetchFn?: typeof fetch;
  delayMs?: number;
}

export interface EnrichCellarResult {
  success: boolean;
  totalChecked: number;
  enrichedCount: number;
  labelsFetched: number;
  scoresFetched: number;
  remaining: number;
  updatedIds: string[];
}

export async function handleV2EnrichCellarPost(
  db: Database.Database,
  ownerId: string,
  opts?: EnrichCellarOptions
): Promise<EnrichCellarResult> {
  const limit = Math.max(1, Math.min(30, opts?.limit ?? 12));
  const includeScores = opts?.includeScores ?? true;
  const delayMs = opts?.delayMs ?? 150;
  const mediaDir = opts?.mediaDir ?? resolveCellarMediaDir();

  const rows = (
    opts?.wineId
      ? db
          .prepare(
            `SELECT id, title, brand_or_creator, year, hero_image_url, canonical_url, facets_json, private_state_json
             FROM items
             WHERE owner_id = ? AND id = ? AND kind = 'wine' AND archived_at IS NULL`
          )
          .all(ownerId, opts.wineId)
      : db
          .prepare(
            `SELECT id, title, brand_or_creator, year, hero_image_url, canonical_url, facets_json, private_state_json
             FROM items
             WHERE owner_id = ? AND kind = 'wine' AND stance = 'owned' AND archived_at IS NULL
             ORDER BY
               CASE WHEN coalesce(json_extract(private_state_json, '$.bottleQty'), 0) > 0 THEN 0 ELSE 1 END,
               created_at DESC`
          )
          .all(ownerId)
  ) as WineDbRow[];

  const candidates = rows.filter((row) => {
    if (opts?.wineId) return true;
    const facets = safeParseJson(row.facets_json);
    const hasHero = typeof row.hero_image_url === "string" && row.hero_image_url.trim().length > 0;
    const hasLabel =
      typeof facets.labelImageUrl === "string" && facets.labelImageUrl.trim().length > 0;
    const missingLabel = !hasHero || (!hasLabel && !/\/media\/wines\/[^/?#]+\.webp/i.test(row.hero_image_url ?? ""));
    const missingScore =
      includeScores &&
      typeof facets.globalScore !== "number" &&
      typeof facets.vivinoRating !== "number";
    return opts?.onlyMissingLabels ? missingLabel : missingLabel || missingScore;
  });

  const batch = candidates.slice(0, limit);
  const updatedIds: string[] = [];
  let labelsFetched = 0;
  let scoresFetched = 0;

  for (let i = 0; i < batch.length; i++) {
    const row = batch[i];
    const facets = safeParseJson(row.facets_json);
    const winery =
      typeof facets.winery === "string" && facets.winery.trim()
        ? facets.winery.trim()
        : row.brand_or_creator;
    const hasHero = typeof row.hero_image_url === "string" && row.hero_image_url.trim().length > 0;
    const hasLabel =
      typeof facets.labelImageUrl === "string" && facets.labelImageUrl.trim().length > 0;
    const needsLabel =
      !hasHero ||
      (!hasLabel && !/\/media\/wines\/[^/?#]+\.webp/i.test(row.hero_image_url ?? ""));
    const needsScore =
      includeScores &&
      typeof facets.globalScore !== "number" &&
      typeof facets.vivinoRating !== "number";

    const resolved = await resolveWineLabelAndQuality(
      {
        title: row.title,
        winery,
        vintage: row.year,
        region: typeof facets.region === "string" ? facets.region : null,
        country: typeof facets.country === "string" ? facets.country : null,
      },
      {
        tavilyApiKey: opts?.tavilyApiKey,
        fetchFn: opts?.fetchFn,
        timeoutMs: 8000,
      }
    ).catch(() => null);

    if (!resolved) {
      if (delayMs > 0 && i < batch.length - 1) {
        await new Promise((r) => setTimeout(r, delayMs));
      }
      continue;
    }

    const facetsPatch: Record<string, unknown> = {};
    let nextHeroImageUrl: string | undefined;
    let didUpdate = false;

    if (needsLabel && resolved.candidateImageUrls.length > 0) {
      const slugBase = slugifyWineKey(
        `${winery ?? ""} ${row.title} ${row.year ?? "nv"}`
      );
      const saved = await downloadWineLabelImage(
        resolved.candidateImageUrls,
        mediaDir,
        `${slugBase}-${row.id.slice(0, 6)}`,
        { fetchFn: opts?.fetchFn, timeoutMs: 8000 }
      );
      if (saved) {
        facetsPatch.labelImageUrl = saved.localUrl;
        if (!hasHero) {
          nextHeroImageUrl = saved.localUrl;
        }
        labelsFetched += 1;
        didUpdate = true;
      }
    }

    if (needsScore) {
      let gotScore = false;
      if (
        typeof resolved.vivinoRating === "number" &&
        typeof facets.vivinoRating !== "number"
      ) {
        facetsPatch.vivinoRating = resolved.vivinoRating;
        gotScore = true;
      }
      if (
        typeof resolved.globalScore === "number" &&
        typeof facets.globalScore !== "number"
      ) {
        facetsPatch.globalScore = resolved.globalScore;
        gotScore = true;
      }
      if (gotScore) {
        if (resolved.qualitySource && typeof facets.qualitySource !== "string") {
          facetsPatch.qualitySource = resolved.qualitySource;
        }
        scoresFetched += 1;
        didUpdate = true;
      }
    }

    if (didUpdate) {
      updateItem(
        db,
        row.id,
        ownerId,
        {
          ...(nextHeroImageUrl ? { heroImageUrl: nextHeroImageUrl } : {}),
          ...(Object.keys(facetsPatch).length > 0 ? { facetsPatch } : {}),
        },
        { source: "sync", sourceSystem: "wine_enrich" }
      );
      updatedIds.push(row.id);
    }

    if (delayMs > 0 && i < batch.length - 1) {
      await new Promise((r) => setTimeout(r, delayMs));
    }
  }

  return {
    success: true,
    totalChecked: batch.length,
    enrichedCount: updatedIds.length,
    labelsFetched,
    scoresFetched,
    remaining: Math.max(0, candidates.length - batch.length),
    updatedIds,
  };
}
