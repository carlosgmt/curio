import type Database from "better-sqlite3";
import type { ItemKind } from "@/db/v2/facets";
import { handleV2MusicDigestGet } from "@/lib/v2/api/musicDigest";
import { captureV2Item } from "@/lib/v2/ingest/capture";
import { mapLegacyTypePathToV2Kind, mapV2KindToLegacy } from "@/lib/v2/projection/archetypeMap";
import type { OllamaEmbedClient } from "@/lib/v2/search/ollama";
import { searchV2Items, type V2SearchFilters } from "@/lib/v2/search/service";
import {
  DEFAULT_MCP_SCOPES,
  resolveBoardMcpDomain,
  type McpDomainId,
  type McpScopeMap,
} from "@/lib/mcp/scopeDefs";

export { mapLegacyTypePathToV2Kind };

export function resolveV2ItemMcpDomain(item: {
  kind: string;
  subtype?: string | null;
  primaryDomain?: string | null;
  stance?: string;
  isEncrypted?: number | boolean;
}): McpDomainId | null {
  if (item.isEncrypted) return "privateMemos";
  switch (item.kind) {
    case "garment":
    case "outfit":
      return "closet";
    case "book":
      return "books";
    case "film":
      return "films";
    case "music":
      return "music";
    case "creator":
      if (item.subtype === "musician" || item.primaryDomain === "music") {
        return "music";
      }
      return item.stance === "owned" ? "myStuff" : null;
    case "recipe":
      return "recipes";
    case "place":
      return "places";
    default:
      if (item.stance === "owned") return "myStuff";
      return null;
  }
}

export async function handleV2McpCapture(
  db: Database.Database,
  userId: string,
  args: {
    content: string;
    title?: string;
    typePath?: string;
    isPrivateMemo?: boolean;
    notes?: string;
    tags?: string[];
  }
) {
  const isEncrypted = Boolean(args.isPrivateMemo);
  const { kind, subtype } = mapLegacyTypePathToV2Kind(
    args.typePath,
    args.content,
    isEncrypted
  );
  const isUrl = /^https?:\/\//i.test(args.content.trim());
  const derivedTitle =
    args.title?.trim() ||
    args.content.trim().slice(0, 80).split("\n")[0] ||
    (isEncrypted ? "Private Memo" : "Captured Item");

  const personalNotes = isEncrypted
    ? args.notes
      ? `${args.notes}\n\n${args.content}`
      : args.content
    : args.notes;

  const res = await captureV2Item(db, {
    ownerId: userId,
    channel: "mcp",
    sourceSystem: "mcp",
    kind,
    subtype,
    title: derivedTitle,
    summary: isEncrypted ? null : args.notes ?? (!isUrl ? args.content : null),
    sourceUrl: !isEncrypted && isUrl ? args.content.trim() : null,
    canonicalUrl: !isEncrypted && isUrl ? args.content.trim() : null,
    stance: "saved_ref",
    personalNotes: personalNotes ?? null,
    isEncrypted,
    tags: args.tags ?? (isEncrypted ? ["memo", "private"] : []),
  });

  const legacy = mapV2KindToLegacy(res.details.item.kind, res.details.item.subtype);

  return {
    success: true,
    schemaVersion: 2,
    saveId: res.details.item.id,
    itemId: res.details.item.id,
    title: res.details.item.title,
    kind: res.details.item.kind,
    typePath: legacy.typePath,
    canonicalUrl: res.details.item.canonical_url,
    status: isEncrypted ? "LOCAL_ONLY" : res.action,
    isPrivateMemo: isEncrypted,
  };
}

function mapCategoryPrefixToV2Kinds(category?: string): string[] | undefined {
  if (!category) return undefined;
  const c = category.toLowerCase().trim();
  if (c.startsWith("/person") || c.startsWith("/creator")) return ["creator"];
  if (c.startsWith("/product/beverage/wine") || c.startsWith("/wine")) return ["wine"];
  if (c.startsWith("/art") || c.startsWith("/product/art")) return ["artwork", "product"];
  if (c.startsWith("/product/book")) return ["book"];
  if (c.startsWith("/product/garment")) return ["garment"];
  if (c.startsWith("/product")) return ["product"];
  if (c.startsWith("/place")) return ["place"];
  if (c.startsWith("/culinary")) return ["recipe"];
  if (c.startsWith("/media/film")) return ["film"];
  if (c.startsWith("/media/music")) return ["music"];
  if (c.startsWith("/media/videogame")) return ["game"];
  if (c.startsWith("/media")) return ["film", "music", "game", "media_clip"];
  return undefined;
}

export async function handleV2McpSearch(
  db: Database.Database,
  userId: string,
  args: {
    query: string;
    limit?: number;
    category?: string;
    includePrivate?: boolean;
  },
  options?: { scopes?: McpScopeMap; client?: OllamaEmbedClient }
) {
  const limit = args.limit ?? 10;
  const scopes = options?.scopes ?? DEFAULT_MCP_SCOPES;
  const kinds = mapCategoryPrefixToV2Kinds(args.category);
  const filters: V2SearchFilters | undefined = kinds ? { kinds } : undefined;

  const v2 = await searchV2Items(db, {
    ownerId: userId,
    query: args.query,
    limit: limit * 2,
    relatedLimit: limit,
    filters,
    client: options?.client,
  });

  const allowMatch = (item: {
    kind: string;
    subtype?: string | null;
    primaryDomain?: string | null;
    stance: string;
  }) => {
    const domain = resolveV2ItemMcpDomain({
      kind: item.kind,
      subtype: item.subtype,
      primaryDomain: item.primaryDomain,
      stance: item.stance,
      isEncrypted: false,
    });
    return !domain || scopes[domain];
  };

  const directMatches = v2.directMatches.filter(allowMatch).slice(0, limit);
  const relatedItems = v2.relatedItems.filter(allowMatch).slice(0, limit);

  const items = directMatches.map((m) => {
    const legacy = mapV2KindToLegacy(m.kind as ItemKind, m.subtype);
    return {
      saveId: m.itemId,
      itemId: m.itemId,
      title: m.title,
      typePath: legacy.typePath,
      coreType: legacy.coreType,
      kind: m.kind,
      subtype: m.subtype,
      stance: m.stance,
      summary: m.subtitle,
      heroImageUrl: m.heroImageUrl,
      score: Number(m.score.toFixed(3)),
      reasons: m.reasons,
    };
  });

  return {
    schemaVersion: 2,
    query: args.query,
    mode: v2.mode,
    totalResults: items.length,
    directMatches,
    relatedItems,
    items,
  };
}

export function handleV2McpListBoards(
  db: Database.Database,
  userId: string,
  args: { visibility?: "PUBLIC" | "PRIVATE" | "ALL" },
  scopes: McpScopeMap = DEFAULT_MCP_SCOPES
) {
  const clauses = ["owner_id = ?"];
  const params: unknown[] = [userId];
  if (args.visibility === "PUBLIC") {
    clauses.push("visibility = 'PUBLIC'");
  } else if (args.visibility === "PRIVATE") {
    clauses.push("visibility = 'PRIVATE'");
  }

  const allBoards = db
    .prepare(
      `SELECT
        id,
        title,
        slug,
        description,
        visibility,
        is_paywalled AS isPaywalled,
        access_price_cents AS accessPriceCents,
        external_sync_target AS externalSyncTarget,
        cached_item_count AS itemCount,
        created_at AS createdAt
       FROM collections
       WHERE ${clauses.join(" AND ")}
       ORDER BY position_index ASC, created_at DESC`
    )
    .all(...params) as Array<Record<string, unknown>>;

  const boards = allBoards.filter((b) => {
    const domain = resolveBoardMcpDomain(String(b.slug || ""));
    return !domain || scopes[domain];
  });

  return {
    schemaVersion: 2,
    visibilityFilter: args.visibility || "ALL",
    count: boards.length,
    boards,
  };
}

export function handleV2McpTasteGraph(
  db: Database.Database,
  userId: string,
  args: { limit?: number }
) {
  const limit = args.limit ?? 50;
  const items = db
    .prepare(
      `SELECT id, title, kind, subtype, primary_domain, stance, hero_image_url
       FROM items
       WHERE owner_id = ? AND archived_at IS NULL AND is_encrypted = 0
       ORDER BY created_at DESC
       LIMIT ?`
    )
    .all(userId, limit) as Array<{
    id: string;
    title: string;
    kind: ItemKind;
    subtype: string | null;
    primary_domain: string | null;
    stance: string;
    hero_image_url: string | null;
  }>;

  const nodeIds = new Set(items.map((i) => i.id));
  const rawEdges = db
    .prepare(
      `SELECT id, from_item_id, to_item_id, relation_type, origin, weight, confidence
       FROM item_edges
       WHERE owner_id = ? AND status = 'active' AND origin != 'inferred'`
    )
    .all(userId) as Array<{
    id: string;
    from_item_id: string;
    to_item_id: string;
    relation_type: string;
    origin: string;
    weight: number;
    confidence: number;
  }>;

  const edges = rawEdges
    .filter((e) => nodeIds.has(e.from_item_id) && nodeIds.has(e.to_item_id))
    .map((e) => ({
      edgeId: e.id,
      fromItemId: e.from_item_id,
      toItemId: e.to_item_id,
      relationType: e.relation_type,
      origin: e.origin,
      weight: e.weight,
      confidence: e.confidence,
    }));

  const nodes = items.map((i) => {
    const legacy = mapV2KindToLegacy(i.kind, i.subtype);
    return {
      saveId: i.id,
      itemId: i.id,
      title: i.title,
      kind: i.kind,
      subtype: i.subtype,
      primaryDomain: i.primary_domain,
      stance: i.stance,
      typePath: legacy.typePath,
      coreType: legacy.coreType,
      heroImageUrl: i.hero_image_url,
      isPrivateMemo: false,
    };
  });

  return {
    success: true,
    schemaVersion: 2,
    nodeCount: nodes.length,
    edgeCount: edges.length,
    nodes,
    edges,
  };
}

export function getV2TelemetryCounts(db: Database.Database) {
  const count = (sql: string) =>
    (db.prepare(sql).get() as { c: number } | undefined)?.c ?? 0;
  return {
    items: count(`SELECT count(*) c FROM items WHERE archived_at IS NULL`),
    itemEdges: count(`SELECT count(*) c FROM item_edges WHERE status = 'active'`),
    activeInferredEdges: count(
      `SELECT count(*) c FROM item_edges WHERE status = 'active' AND origin = 'inferred'`
    ),
    embeddings: count(`SELECT count(*) c FROM item_embeddings`),
    collections: count(`SELECT count(*) c FROM collections`),
    observations: count(`SELECT count(*) c FROM item_observations WHERE deleted_upstream_at IS NULL`),
  };
}

export function handleV2McpMusicDigest(
  db: Database.Database,
  userId: string,
  args: {
    period?: "4w" | "6m" | "all";
    includeDiscovery?: boolean;
    includeConcerts?: boolean;
    limit?: number;
  },
  scopes: McpScopeMap = DEFAULT_MCP_SCOPES
) {
  if (!scopes.music) {
    return {
      schemaVersion: 2,
      blocked: true as const,
      reason: "MCP scope 'music' is locked in Curio Settings.",
    };
  }

  const digest = handleV2MusicDigestGet(db, userId);
  const period = args.period ?? "4w";
  const limit = Math.max(1, Math.min(args.limit ?? 20, 50));
  const bucket = digest.periods[period] ?? digest.periods.all ?? {};

  return {
    schemaVersion: 2,
    blocked: false as const,
    period,
    updatedAt: digest.updatedAt,
    lastSyncedAt: digest.lastSyncedAt,
    connectorStatus: digest.connectorStatus,
    topGenres: (bucket.top_genres ?? []).slice(0, limit),
    topArtists: (bucket.top_artists ?? []).slice(0, limit),
    topAlbums: (bucket.top_albums ?? []).slice(0, limit),
    topTracks: (bucket.top_tracks ?? []).slice(0, limit),
    topPlaylists: (bucket.top_playlists ?? []).slice(0, limit),
    ...(args.includeDiscovery !== false
      ? {
          discoveryPicks: digest.discoveryPicks
            .filter((d) => d.status !== "dismissed")
            .slice(0, limit),
        }
      : {}),
    ...(args.includeConcerts !== false
      ? {
          concerts: digest.concerts
            .filter((c) => c.status !== "dismissed")
            .slice(0, limit),
        }
      : {}),
  };
}
