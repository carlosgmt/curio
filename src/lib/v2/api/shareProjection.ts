import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type Database from "better-sqlite3";
import { RATING_ALLOWED_PUBLIC_KINDS } from "@/db/v2/facets";
import {
  isHardSealed,
  resolveCollectionItemIds,
  type V2ItemRow,
} from "@/db/v2/visibility";
import type { CollectionRow } from "@/lib/v2/collections/service";
import type { HandlerResponse } from "./items";

export type CurioShareApp = "cellar" | "curio_item" | "curio_board";

export interface ShareProjectionPayload {
  app: CurioShareApp;
  entity_ref: string;
  title: string;
  data: Record<string, unknown>;
  images: Record<string, string>; // logical name -> confined relative path under mediaRoot
}

const ALLOWED_MEDIA_TOP_DIRS = new Set([
  "wines",
  "artworks",
  "instagram",
  "purchase-hub",
  "closet",
  "garments",
]);
const SAFE_SEGMENT_RE = /^[A-Za-z0-9_][A-Za-z0-9._-]{0,160}$/;
const REF_RE = /^[A-Za-z0-9_-]{1,120}$/;
const EXTERNAL_URL_TEXT_RE =
  /\s*(?:(?:Fuente(?:\s+original)?|Source|Original)\s*:\s*)?https?:\/\/\S+/gi;
const HOST_PATH_RE = /\/(?:Users|home)\/[A-Za-z0-9._-]+|file:\/\//gi;

function readShareTokenFile(tokPath: string): string {
  try {
    if (!fs.existsSync(tokPath) || fs.lstatSync(tokPath).isSymbolicLink()) {
      return "";
    }
    return fs.readFileSync(tokPath, "utf8").trim();
  } catch {
    return "";
  }
}

export function resolveShareMintToken(opts?: {
  token?: string;
  tokenPath?: string;
}): string {
  const explicit = (
    opts?.token ??
    process.env.CURIO_SHARE_MINT_TOKEN ??
    process.env.SHARE_MINT_TOKEN ??
    ""
  ).trim();
  if (explicit) return explicit;

  const dataDir =
    process.env.CURIO_DATA_DIR ||
    process.env.DATA_DIR ||
    (process.env.DATABASE_PATH && process.env.DATABASE_PATH !== ":memory:"
      ? path.dirname(process.env.DATABASE_PATH)
      : fs.existsSync("/data")
      ? "/data"
      : "/Users/carlosgmt/dockermounts/curio");

  return readShareTokenFile(opts?.tokenPath ?? path.join(dataDir, ".share-mint-token"));
}

export function verifyInternalShareAuth(
  providedHeader: string | null | undefined,
  opts?: { token?: string; tokenPath?: string }
): { ok: true } | { ok: false; status: number; error: string } {
  const expected = resolveShareMintToken(opts);
  if (!expected) {
    return { ok: false, status: 503, error: "share_mint_token_missing" };
  }
  const provided = (providedHeader ?? "").trim();
  if (!provided) {
    return { ok: false, status: 401, error: "unauthorized" };
  }
  const hashA = crypto.createHash("sha256").update(provided, "utf8").digest();
  const hashB = crypto.createHash("sha256").update(expected, "utf8").digest();
  if (!crypto.timingSafeEqual(hashA, hashB)) {
    return { ok: false, status: 401, error: "unauthorized" };
  }
  return { ok: true };
}

export function resolveDefaultShareMediaRoot(explicitRoot?: string): string {
  if (explicitRoot) return path.resolve(explicitRoot);
  if (process.env.MEDIA_PATH) return path.resolve(process.env.MEDIA_PATH);
  if (fs.existsSync("/data/media")) return "/data/media";
  if (
    process.env.NODE_ENV !== "test" &&
    fs.existsSync("/Users/carlosgmt/dockermounts/curio/media")
  ) {
    return "/Users/carlosgmt/dockermounts/curio/media";
  }
  return path.resolve(process.cwd(), "data", "media");
}

function stripExternalUrlsAndPaths(raw: unknown, maxLen = 1200): string {
  if (typeof raw !== "string") return "";
  return raw
    .replace(EXTERNAL_URL_TEXT_RE, "")
    .replace(HOST_PATH_RE, "")
    .trim()
    .slice(0, maxLen);
}

function nonEmptyOrNull(raw: unknown, maxLen = 400): string | null {
  const cleaned = stripExternalUrlsAndPaths(raw, maxLen);
  return cleaned ? cleaned : null;
}

function safeParseFacets(raw: string | null | undefined): Record<string, any> {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, any>)
      : {};
  } catch {
    return {};
  }
}

function cleanStringList(raw: unknown, maxItems = 16, maxLen = 180): string[] {
  if (!Array.isArray(raw)) return [];
  const out: string[] = [];
  for (const entry of raw) {
    const cleaned = stripExternalUrlsAndPaths(entry, maxLen);
    if (cleaned) out.push(cleaned);
    if (out.length >= maxItems) break;
  }
  return out;
}

/**
 * Resolves a Curio local media URL (e.g. `/curio/api/v1/media/wines/foo.webp`)
 * into a confined, symlink-free relative path under `mediaRoot` (e.g. `wines/foo.webp`).
 * Explicitly blocks `quotes/`, dotfiles, symlinks, traversal, and remote URLs.
 */
export function resolveConfinedShareMediaRelPath(
  rawUrl: unknown,
  mediaRoot: string
): string | null {
  if (typeof rawUrl !== "string") return null;
  const trimmed = rawUrl.trim();
  if (!trimmed || /^https?:\/\//i.test(trimmed)) return null;

  const cleanPath = trimmed.split("#")[0]?.split("?")[0] ?? "";
  let rel = "";
  const mediaPrefixMatch = /^\/(?:curio\/)?api\/v1\/media\/(.+)$/.exec(cleanPath);
  if (mediaPrefixMatch) {
    rel = mediaPrefixMatch[1];
  } else {
    const uploadMatch = /^\/(?:curio\/)?uploads\/([^/]+)$/.exec(cleanPath);
    if (uploadMatch) {
      rel = uploadMatch[1];
    } else {
      return null;
    }
  }

  let segments: string[];
  try {
    segments = rel
      .split("/")
      .filter(Boolean)
      .map((s) => decodeURIComponent(s));
  } catch {
    return null;
  }

  if (segments.length === 0 || segments.length > 3) return null;
  if (segments.some((s) => !SAFE_SEGMENT_RE.test(s) || s === ".." || s === ".")) {
    return null;
  }
  if (segments[0] === "quotes") {
    return null;
  }
  if (segments.length > 1 && !ALLOWED_MEDIA_TOP_DIRS.has(segments[0])) {
    return null;
  }

  if (!fs.existsSync(mediaRoot)) return null;
  try {
    if (fs.lstatSync(mediaRoot).isSymbolicLink()) return null;
    const realRoot = fs.realpathSync(mediaRoot);

    let cursor = mediaRoot;
    for (let i = 0; i < segments.length; i++) {
      cursor = path.join(cursor, segments[i]);
      if (!fs.existsSync(cursor)) {
        // Allow closet/* virtual paths to be forwarded cleanly so host share_engine can resolve CLOSET_DIR
        if (segments[0] === "closet" && segments.length === 3) {
          return segments.join("/");
        }
        return null;
      }
      const st = fs.lstatSync(cursor);
      if (st.isSymbolicLink()) return null;
      if (i === segments.length - 1 && !st.isFile()) return null;
      if (i < segments.length - 1 && !st.isDirectory()) return null;
    }

    const realTarget = fs.realpathSync(cursor);
    if (!realTarget.startsWith(realRoot + path.sep)) {
      return null;
    }
    return segments.join("/");
  } catch {
    return null;
  }
}

function projectV2WineRow(
  item: V2ItemRow,
  mediaRoot: string
): ShareProjectionPayload {
  const facets = safeParseFacets(item.facets_json);
  const vintage =
    typeof facets.vintage === "number" && Number.isInteger(facets.vintage)
      ? facets.vintage
      : typeof item.year === "number" && Number.isInteger(item.year)
      ? item.year
      : null;

  const data: Record<string, unknown> = {
    title: stripExternalUrlsAndPaths(item.title, 240),
    winery: nonEmptyOrNull(facets.winery ?? item.brand_or_creator, 160),
    vintage,
    country: nonEmptyOrNull(facets.country, 120),
    region: nonEmptyOrNull(facets.region, 140),
    appellation: nonEmptyOrNull(facets.appellation, 140),
    varietals: cleanStringList(facets.varietals, 12, 80),
    color_style: nonEmptyOrNull(facets.colorStyle, 40),
    serving_temp: nonEmptyOrNull(facets.servingTempLabel, 60),
    decanting_minutes:
      typeof facets.decantingMinutes === "number" && Number.isInteger(facets.decantingMinutes)
        ? facets.decantingMinutes
        : null,
    tasting_notes: cleanStringList(facets.tastingNotes, 12, 220),
    pairings: cleanStringList(facets.cellarPairings, 12, 160),
  };

  const bottleRel =
    resolveConfinedShareMediaRelPath(item.hero_image_url, mediaRoot) ??
    resolveConfinedShareMediaRelPath(facets.labelImageUrl, mediaRoot);

  const images: Record<string, string> = {};
  if (bottleRel) {
    images.bottle = bottleRel;
  }

  return {
    app: "cellar",
    entity_ref: item.id,
    title: String(data.title || "Wine"),
    data,
    images,
  };
}

function buildAllowlistedItemDetails(
  item: V2ItemRow,
  facets: Record<string, any>
): Array<[string, string]> {
  const details: Array<[string, string]> = [];
  const push = (label: string, val: unknown) => {
    const cleaned = nonEmptyOrNull(val, 180);
    if (cleaned) details.push([label, cleaned]);
  };

  switch (item.kind) {
    case "book":
      push("Author", item.brand_or_creator);
      push("Publisher", facets.publisher);
      if (typeof facets.pageCount === "number") push("Pages", String(facets.pageCount));
      push("Language", facets.language);
      if (Array.isArray(facets.genres) && facets.genres.length > 0) {
        push("Genres", cleanStringList(facets.genres, 6, 48).join(", "));
      }
      break;
    case "film":
      push("Director", item.brand_or_creator);
      if (typeof facets.runtimeMin === "number") push("Runtime", `${facets.runtimeMin} min`);
      push("Country", facets.country);
      if (Array.isArray(facets.genres) && facets.genres.length > 0) {
        push("Genres", cleanStringList(facets.genres, 6, 48).join(", "));
      }
      if (Array.isArray(facets.cast) && facets.cast.length > 0) {
        push("Cast", cleanStringList(facets.cast, 6, 60).join(", "));
      }
      break;
    case "music":
      push("Artist", item.brand_or_creator);
      push("Label", facets.label);
      push("Format", facets.format ?? facets.musicType);
      if (Array.isArray(facets.genres) && facets.genres.length > 0) {
        push("Genres", cleanStringList(facets.genres, 6, 48).join(", "));
      }
      break;
    case "place":
      // City & country & category ONLY — never street address or home GPS
      push("City", facets.city);
      push("Country", facets.country);
      push("Category", facets.placeCategory);
      break;
    case "wine":
      push("Winery", facets.winery ?? item.brand_or_creator);
      push("Region", facets.appellation ?? facets.region);
      push("Country", facets.country);
      if (Array.isArray(facets.varietals) && facets.varietals.length > 0) {
        push("Grapes", cleanStringList(facets.varietals, 6, 60).join(", "));
      }
      push("Style", facets.colorStyle);
      break;
    case "artwork":
      push("Artist", item.brand_or_creator);
      push("Medium", facets.medium);
      push("Collection", facets.collectionOrMuseum);
      push("Dimensions", facets.dimensionsCm);
      break;
    case "game":
      push("Developer", facets.developer ?? item.brand_or_creator);
      if (Array.isArray(facets.platforms) && facets.platforms.length > 0) {
        push("Platforms", cleanStringList(facets.platforms, 6, 48).join(", "));
      }
      break;
    case "garment":
      // Brand, color, material ONLY — never prices, wear counts, cost-per-wear, notes
      push("Brand", item.brand_or_creator);
      push("Color", item.color);
      push("Material", item.material);
      push("Type", facets.garmentType);
      break;
    case "product":
    case "software":
      push("Maker", item.brand_or_creator);
      push("Model", item.model);
      break;
    default:
      push("Creator", item.brand_or_creator);
      break;
  }

  return details;
}

function projectV2GenericItem(
  item: V2ItemRow,
  mediaRoot: string
): ShareProjectionPayload {
  const facets = safeParseFacets(item.facets_json);
  const title = stripExternalUrlsAndPaths(item.title, 240) || "Shared Item";
  const rating =
    RATING_ALLOWED_PUBLIC_KINDS.has(item.kind) && typeof item.rating === "number"
      ? item.rating
      : null;

  const summarySource =
    item.kind === "note" && item.subtype === "quote"
      ? facets.quoteText ?? item.summary
      : item.summary;

  const data: Record<string, unknown> = {
    title,
    subtitle: nonEmptyOrNull(item.subtitle, 180),
    kind: item.kind,
    creator: nonEmptyOrNull(item.brand_or_creator, 160),
    year: typeof item.year === "number" && Number.isInteger(item.year) ? item.year : null,
    summary: nonEmptyOrNull(summarySource, 800),
    rating,
    details: buildAllowlistedItemDetails(item, facets),
    ingredients:
      item.kind === "recipe" && Array.isArray(facets.ingredients)
        ? facets.ingredients
            .map((ing: any) =>
              typeof ing === "string"
                ? stripExternalUrlsAndPaths(ing, 180)
                : stripExternalUrlsAndPaths(
                    [ing?.quantity, ing?.unit, ing?.name].filter(Boolean).join(" "),
                    180
                  )
            )
            .filter(Boolean)
            .slice(0, 40)
        : [],
    steps:
      item.kind === "recipe" && Array.isArray(facets.steps)
        ? facets.steps
            .map((st: any) =>
              typeof st === "string"
                ? stripExternalUrlsAndPaths(st, 320)
                : stripExternalUrlsAndPaths(st?.text ?? "", 320)
            )
            .filter(Boolean)
            .slice(0, 30)
        : [],
  };

  // Prefer isolated studio cutout for garments; otherwise confined local hero/label media
  const preferredMediaCandidate =
    item.kind === "garment" && typeof facets.cutoutUrl === "string"
      ? facets.cutoutUrl
      : item.hero_image_url;
  const heroRel =
    resolveConfinedShareMediaRelPath(preferredMediaCandidate, mediaRoot) ??
    resolveConfinedShareMediaRelPath(item.hero_image_url, mediaRoot) ??
    resolveConfinedShareMediaRelPath(facets.labelImageUrl, mediaRoot);

  const images: Record<string, string> = {};
  if (heroRel) {
    images.hero = heroRel;
  }

  return {
    app: "curio_item",
    entity_ref: item.id,
    title,
    data,
    images,
  };
}

function projectV2Board(
  db: Database.Database,
  col: CollectionRow,
  mediaRoot: string
): ShareProjectionPayload {
  const members = resolveCollectionItemIds(db, col.id);
  const itemIds = members.map((m) => m.itemId);

  const rowsById = new Map<string, V2ItemRow>();
  for (let i = 0; i < itemIds.length; i += 400) {
    const slice = itemIds.slice(i, i + 400);
    const ph = slice.map(() => "?").join(",");
    const rows = db
      .prepare(`SELECT * FROM items WHERE id IN (${ph})`)
      .all(...slice) as V2ItemRow[];
    for (const r of rows) {
      if (!isHardSealed(r)) {
        rowsById.set(r.id, r);
      }
    }
  }

  const orderedSafeItems: V2ItemRow[] = [];
  for (const id of itemIds) {
    const row = rowsById.get(id);
    if (row) orderedSafeItems.push(row);
  }

  const images: Record<string, string> = {};
  const projectedItems: Array<Record<string, unknown>> = [];

  for (const row of orderedSafeItems.slice(0, 48)) {
    const facets = safeParseFacets(row.facets_json);
    const preferredMedia =
      row.kind === "garment" && typeof facets.cutoutUrl === "string"
        ? facets.cutoutUrl
        : row.hero_image_url;
    const rel =
      projectedItems.length < 24
        ? resolveConfinedShareMediaRelPath(preferredMedia, mediaRoot) ??
          resolveConfinedShareMediaRelPath(row.hero_image_url, mediaRoot) ??
          resolveConfinedShareMediaRelPath(facets.labelImageUrl, mediaRoot)
        : null;

    let imageKey: string | null = null;
    if (rel) {
      imageKey = `item-${projectedItems.length + 1}`;
      images[imageKey] = rel;
    }

    projectedItems.push({
      title: stripExternalUrlsAndPaths(row.title, 200),
      creator: nonEmptyOrNull(row.brand_or_creator ?? facets.winery, 140),
      year: typeof row.year === "number" && Number.isInteger(row.year) ? row.year : null,
      kind: row.kind,
      summary: nonEmptyOrNull(row.summary, 260),
      image_key: imageKey,
    });
  }

  const title = stripExternalUrlsAndPaths(col.title, 180) || "Curio Board";
  return {
    app: "curio_board",
    entity_ref: col.slug,
    title,
    data: {
      title,
      description: nonEmptyOrNull(col.description, 500),
      item_count: orderedSafeItems.length,
      items: projectedItems,
    },
    images,
  };
}

export function handleV2InternalShareProject(
  db: Database.Database,
  params: {
    app: string;
    ref: string;
    ownerId?: string | null;
    mediaRoot?: string;
  }
): HandlerResponse {
  const app = params.app.trim() as CurioShareApp;
  const ref = params.ref.trim();

  if (
    (app !== "cellar" && app !== "curio_item" && app !== "curio_board") ||
    !REF_RE.test(ref)
  ) {
    return { status: 400, body: { ok: false, error: "invalid_app_or_ref" } };
  }

  const mediaRoot = resolveDefaultShareMediaRoot(params.mediaRoot);

  if (app === "cellar") {
    const row = (
      params.ownerId
        ? db
            .prepare(
              `SELECT * FROM items WHERE id = ? AND owner_id = ? AND kind = 'wine' LIMIT 1`
            )
            .get(ref, params.ownerId)
        : db
            .prepare(`SELECT * FROM items WHERE id = ? AND kind = 'wine' LIMIT 1`)
            .get(ref)
    ) as V2ItemRow | undefined;

    if (!row || isHardSealed(row)) {
      return { status: 404, body: { ok: false, error: "wine_not_found" } };
    }
    return {
      status: 200,
      body: { ok: true, projection: projectV2WineRow(row, mediaRoot) },
    };
  }

  if (app === "curio_item") {
    const row = (
      params.ownerId
        ? db
            .prepare(`SELECT * FROM items WHERE id = ? AND owner_id = ? LIMIT 1`)
            .get(ref, params.ownerId)
        : db.prepare(`SELECT * FROM items WHERE id = ? LIMIT 1`).get(ref)
    ) as V2ItemRow | undefined;

    if (!row || isHardSealed(row)) {
      return { status: 404, body: { ok: false, error: "item_not_found" } };
    }

    // Also block items exclusively inside m-said
    const inMSaid = db
      .prepare(
        `SELECT 1 FROM collection_items ci
         JOIN collections c ON c.id = ci.collection_id
         WHERE ci.item_id = ? AND c.slug = 'm-said' AND ci.membership_mode = 'include'
         LIMIT 1`
      )
      .get(row.id);
    if (inMSaid) {
      return { status: 404, body: { ok: false, error: "item_not_found" } };
    }

    return {
      status: 200,
      body: { ok: true, projection: projectV2GenericItem(row, mediaRoot) },
    };
  }

  // curio_board
  if (ref.toLowerCase() === "m-said") {
    return { status: 404, body: { ok: false, error: "board_not_shareable" } };
  }

  const col = (
    params.ownerId
      ? db
          .prepare(
            `SELECT * FROM collections
             WHERE owner_id = ? AND (slug = ? OR id = ?)
             LIMIT 1`
          )
          .get(params.ownerId, ref, ref)
      : db
          .prepare(`SELECT * FROM collections WHERE slug = ? OR id = ? LIMIT 1`)
          .get(ref, ref)
  ) as CollectionRow | undefined;

  if (!col || col.slug === "m-said") {
    return { status: 404, body: { ok: false, error: "board_not_found" } };
  }

  return {
    status: 200,
    body: { ok: true, projection: projectV2Board(db, col, mediaRoot) },
  };
}

export async function handleV2MintCurioShare(
  db: Database.Database,
  userId: string,
  rawBody: unknown,
  opts?: {
    token?: string;
    tokenPath?: string;
    mintUrl?: string;
    mediaRoot?: string;
    fetchFn?: typeof fetch;
  }
): Promise<HandlerResponse> {
  const payload = (rawBody && typeof rawBody === "object" ? rawBody : {}) as {
    app?: unknown;
    ref?: unknown;
    tier?: unknown;
    ttl_days?: unknown;
  };

  const app = typeof payload.app === "string" ? payload.app.trim() : "";
  const ref = typeof payload.ref === "string" ? payload.ref.trim() : "";
  const tier = typeof payload.tier === "string" ? payload.tier.trim() : "home";

  if (tier !== "home") {
    return {
      status: 403,
      body: {
        ok: false,
        error: "home_tier_only",
        detail: "Public and named shares require CoS approval",
      },
    };
  }

  if (
    (app !== "cellar" && app !== "curio_item" && app !== "curio_board") ||
    !REF_RE.test(ref)
  ) {
    return { status: 400, body: { ok: false, error: "invalid_app_or_ref" } };
  }

  const ttl = payload.ttl_days === undefined ? null : payload.ttl_days;
  if (
    ttl !== null &&
    (typeof ttl !== "number" || !Number.isFinite(ttl) || ttl <= 0 || ttl > 365)
  ) {
    return { status: 400, body: { ok: false, error: "invalid_ttl" } };
  }

  // Validate ownership & non-sealed eligibility before calling Homepage mint-home
  const check = handleV2InternalShareProject(db, {
    app,
    ref,
    ownerId: userId,
    mediaRoot: opts?.mediaRoot,
  });
  if (check.status !== 200) {
    return check;
  }

  const canonicalRef = String(
    (check.body as any)?.projection?.entity_ref ?? ref
  );
  const token = resolveShareMintToken({
    token: opts?.token,
    tokenPath: opts?.tokenPath,
  });
  if (!token) {
    return { status: 503, body: { ok: false, error: "share_mint_token_missing" } };
  }

  const mintUrl =
    opts?.mintUrl ??
    process.env.SHARE_MINT_URL ??
    "http://host.docker.internal:8768/internal/shares/mint-home";
  const fetchFn = opts?.fetchFn ?? fetch;

  try {
    const res = await fetchFn(mintUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Share-Internal-Auth": token,
      },
      body: JSON.stringify({
        app,
        ref: canonicalRef,
        tier: "home",
        ttl_days: ttl,
      }),
    });
    const data = await res
      .json()
      .catch(() => ({ ok: false, error: "invalid_upstream_response" }));
    return {
      status: res.status,
      body: (data && typeof data === "object" ? data : { ok: false }) as Record<
        string,
        unknown
      >,
    };
  } catch (err) {
    return {
      status: 502,
      body: {
        ok: false,
        error: "share_service_unreachable",
        detail: String(err),
      },
    };
  }
}
