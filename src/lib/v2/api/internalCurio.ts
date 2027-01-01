import type Database from "better-sqlite3";
import type { ItemKind, ItemStance } from "@/db/v2/facets";
import { isHardSealed, type V2ItemRow } from "@/db/v2/visibility";
import { captureV2Item } from "@/lib/v2/ingest/capture";
import { scheduleDebouncedV2Drain } from "@/lib/v2/jobs/drainer";
import type { HandlerResponse } from "./items";

export const GATEWAY_CURIO_ALLOWED_KINDS = [
  "artwork",
  "book",
  "film",
  "game",
  "place",
  "product",
] as const;
export type GatewayCurioKind = (typeof GATEWAY_CURIO_ALLOWED_KINDS)[number];

const ALLOWED_KIND_SET = new Set<string>(GATEWAY_CURIO_ALLOWED_KINDS);
const SAFE_ID_RE = /^[A-Za-z0-9_-]{4,80}$/;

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

export function isItemAllowedForGatewayCurio(
  db: Database.Database,
  row: V2ItemRow
): boolean {
  if (isHardSealed(row)) return false;
  if (!ALLOWED_KIND_SET.has(row.kind)) return false;
  if (row.kind === "product" && row.stance !== "wishlist") {
    return false;
  }

  // Exclude items inside m-said or synced exclusively from private Instagram saves
  const inMSaid = db
    .prepare(
      `SELECT 1 FROM collection_items ci
       JOIN collections c ON c.id = ci.collection_id
       WHERE ci.item_id = ? AND c.slug = 'm-said' AND ci.membership_mode = 'include'
       LIMIT 1`
    )
    .get(row.id);
  if (inMSaid) return false;

  const fromInstagram = db
    .prepare(
      `SELECT 1 FROM item_observations
       WHERE item_id = ? AND source_system = 'instagram' AND deleted_upstream_at IS NULL
       LIMIT 1`
    )
    .get(row.id);
  if (fromInstagram) return false;

  return true;
}

export function projectGatewayCurioItem(
  db: Database.Database,
  row: V2ItemRow
): Record<string, unknown> {
  const facets = safeParseFacets(row.facets_json);
  const tagRows = db
    .prepare(`SELECT tag FROM item_tags WHERE item_id = ? ORDER BY tag ASC LIMIT 16`)
    .all(row.id) as Array<{ tag: string }>;

  const publicMeta: Record<string, unknown> = {};
  switch (row.kind) {
    case "book":
      if (typeof facets.publisher === "string") publicMeta.publisher = facets.publisher;
      if (typeof facets.pageCount === "number") publicMeta.page_count = facets.pageCount;
      if (typeof facets.language === "string") publicMeta.language = facets.language;
      if (Array.isArray(facets.genres)) publicMeta.genres = facets.genres.map(String).slice(0, 8);
      break;
    case "film":
      if (typeof facets.runtimeMin === "number") publicMeta.runtime_min = facets.runtimeMin;
      if (typeof facets.country === "string") publicMeta.country = facets.country;
      if (Array.isArray(facets.genres)) publicMeta.genres = facets.genres.map(String).slice(0, 8);
      break;
    case "place":
      // City, country & place_category ONLY — never street address or raw lat/lng
      if (typeof facets.city === "string") publicMeta.city = facets.city;
      if (typeof facets.country === "string") publicMeta.country = facets.country;
      if (typeof facets.placeCategory === "string") {
        publicMeta.place_category = facets.placeCategory;
      }
      break;
    case "game":
      if (typeof facets.developer === "string") publicMeta.developer = facets.developer;
      if (Array.isArray(facets.platforms)) {
        publicMeta.platforms = facets.platforms.map(String).slice(0, 8);
      }
      break;
    case "artwork":
      if (typeof facets.medium === "string") publicMeta.medium = facets.medium;
      if (typeof facets.collectionOrMuseum === "string") {
        publicMeta.museum = facets.collectionOrMuseum;
      }
      break;
    case "product":
      if (row.model) publicMeta.model = row.model;
      break;
  }

  return {
    id: row.id,
    kind: row.kind,
    stance: row.stance,
    consumption_state: row.consumption_state ?? null,
    title: row.title,
    creator: row.brand_or_creator ?? null,
    year: typeof row.year === "number" ? row.year : null,
    summary: row.summary ?? null,
    rating: typeof row.rating === "number" ? row.rating : null,
    canonical_url: row.canonical_url ?? null,
    tags: tagRows.map((t) => t.tag),
    meta: publicMeta,
    created_at: row.created_at,
  };
}

export function handleV2InternalCurioListItems(
  db: Database.Database,
  ownerId: string,
  params: {
    q?: string | null;
    kind?: string | null;
    stance?: string | null;
    limit?: number;
  }
): HandlerResponse {
  const limit = Math.max(1, Math.min(50, params.limit ?? 20));

  if (params.kind) {
    const k = params.kind.trim().toLowerCase();
    if (!ALLOWED_KIND_SET.has(k)) {
      return {
        status: 422,
        body: {
          error: "validation_error",
          message: `Unsupported kind '${params.kind}'`,
          allowed_values: [...GATEWAY_CURIO_ALLOWED_KINDS],
        },
      };
    }
  }

  const clauses: string[] = [
    "i.owner_id = ?",
    "i.archived_at IS NULL",
    "i.is_encrypted = 0",
    "((i.kind IN ('book','film','place','game','artwork')) OR (i.kind = 'product' AND i.stance = 'wishlist'))",
    "NOT EXISTS (SELECT 1 FROM collection_items ci JOIN collections c ON c.id = ci.collection_id WHERE ci.item_id = i.id AND c.slug = 'm-said' AND ci.membership_mode = 'include')",
    "NOT EXISTS (SELECT 1 FROM item_observations o WHERE o.item_id = i.id AND o.source_system = 'instagram' AND o.deleted_upstream_at IS NULL)",
  ];
  const sqlParams: unknown[] = [ownerId];

  if (params.kind) {
    const k = params.kind.trim().toLowerCase();
    clauses.push("i.kind = ?");
    sqlParams.push(k);
  }

  if (params.stance) {
    const st = params.stance.trim().toLowerCase();
    if (!["owned", "wishlist", "saved_ref"].includes(st)) {
      return {
        status: 422,
        body: {
          error: "validation_error",
          message: `Unsupported stance '${params.stance}'`,
          allowed_values: ["owned", "saved_ref", "wishlist"],
        },
      };
    }
    clauses.push("i.stance = ?");
    sqlParams.push(st);
  }

  const q = (params.q ?? "").trim();
  if (q) {
    const pat = `%${q.toLowerCase()}%`;
    clauses.push(
      `(lower(i.title) LIKE ? OR lower(coalesce(i.brand_or_creator, '')) LIKE ? OR lower(coalesce(i.summary, '')) LIKE ? OR EXISTS (SELECT 1 FROM item_tags t WHERE t.item_id = i.id AND lower(t.tag) LIKE ?))`
    );
    sqlParams.push(pat, pat, pat, pat);
  }

  const rows = db
    .prepare(
      `SELECT i.* FROM items i
       WHERE ${clauses.join(" AND ")}
       ORDER BY i.updated_at DESC, i.created_at DESC
       LIMIT ?`
    )
    .all(...sqlParams, limit) as V2ItemRow[];

  const items = rows
    .filter((r) => !isHardSealed(r))
    .map((r) => projectGatewayCurioItem(db, r));

  return {
    status: 200,
    body: {
      items,
      count: items.length,
    },
  };
}

export function handleV2InternalCurioGetItem(
  db: Database.Database,
  ownerId: string,
  itemId: string
): HandlerResponse {
  const cleanId = itemId.trim();
  if (!SAFE_ID_RE.test(cleanId)) {
    return { status: 400, body: { error: "invalid_item_id" } };
  }
  const row = db
    .prepare(`SELECT * FROM items WHERE id = ? AND owner_id = ? LIMIT 1`)
    .get(cleanId, ownerId) as V2ItemRow | undefined;

  if (!row || !isItemAllowedForGatewayCurio(db, row)) {
    return { status: 404, body: { error: "item_not_found" } };
  }

  return {
    status: 200,
    body: {
      item: projectGatewayCurioItem(db, row),
    },
  };
}

export async function handleV2InternalCurioSaveItem(
  db: Database.Database,
  ownerId: string,
  rawBody: unknown,
  principal = "unknown"
): Promise<HandlerResponse> {
  const body = (rawBody && typeof rawBody === "object" ? rawBody : {}) as Record<
    string,
    unknown
  >;

  const rawKind = typeof body.kind === "string" ? body.kind.trim().toLowerCase() : "";
  if (!ALLOWED_KIND_SET.has(rawKind)) {
    return {
      status: 422,
      body: {
        error: "validation_error",
        message: `Field 'kind' must be one of: ${GATEWAY_CURIO_ALLOWED_KINDS.join(", ")}`,
        allowed_values: [...GATEWAY_CURIO_ALLOWED_KINDS],
      },
    };
  }
  const kind = rawKind as ItemKind;

  const title = typeof body.title === "string" ? body.title.trim() : "";
  if (!title || title.length > 240) {
    return {
      status: 422,
      body: {
        error: "validation_error",
        message: "Field 'title' is required (1..240 chars)",
      },
    };
  }

  let stance: ItemStance = kind === "product" ? "wishlist" : "saved_ref";
  if (body.stance !== undefined) {
    const rawStance = String(body.stance || "").trim().toLowerCase();
    if (rawStance !== "saved_ref" && rawStance !== "wishlist") {
      return {
        status: 422,
        body: {
          error: "validation_error",
          message: "Field 'stance' must be 'saved_ref' or 'wishlist'",
          allowed_values: ["saved_ref", "wishlist"],
        },
      };
    }
    if (kind === "product" && rawStance !== "wishlist") {
      return {
        status: 422,
        body: {
          error: "validation_error",
          message: "Product saves via Agent Gateway must use stance='wishlist'",
          allowed_values: ["wishlist"],
        },
      };
    }
    stance = rawStance;
  }

  const creator =
    typeof body.creator === "string" && body.creator.trim()
      ? body.creator.trim().slice(0, 160)
      : null;
  const year =
    typeof body.year === "number" &&
    Number.isInteger(body.year) &&
    body.year >= 1000 &&
    body.year <= 2100
      ? body.year
      : null;
  const summary =
    typeof body.summary === "string" && body.summary.trim()
      ? body.summary.trim().slice(0, 800)
      : null;
  const url =
    typeof body.url === "string" && /^https?:\/\//i.test(body.url.trim())
      ? body.url.trim().slice(0, 600)
      : null;
  const tags = Array.isArray(body.tags)
    ? body.tags
        .filter((t): t is string => typeof t === "string")
        .map((t) => t.trim().slice(0, 40))
        .filter(Boolean)
        .slice(0, 10)
    : [];

  const facets: Record<string, unknown> = {};
  if (kind === "place") {
    if (typeof body.city === "string" && body.city.trim()) {
      facets.city = body.city.trim().slice(0, 100);
    }
    if (typeof body.country === "string" && body.country.trim()) {
      facets.country = body.country.trim().slice(0, 100);
    }
  }

  const captured = await captureV2Item(db, {
    ownerId,
    channel: "mcp",
    sourceSystem: "agent_gateway",
    kind,
    subtype:
      kind === "game"
        ? "videogame"
        : kind === "product" || kind === "artwork"
        ? null
        : kind,
    title,
    brandOrCreator: creator,
    year,
    summary,
    canonicalUrl: url,
    sourceUrl: url,
    stance,
    isEncrypted: false,
    facets,
    tags,
    rawPayload: { principal },
  });

  scheduleDebouncedV2Drain(db);

  return {
    status: captured.action === "created" ? 201 : 200,
    body: {
      action: captured.action,
      item: projectGatewayCurioItem(db, captured.details.item),
    },
  };
}
