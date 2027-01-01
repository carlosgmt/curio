import type Database from "better-sqlite3";
import type { ItemKind } from "@/db/v2/facets";
import { isHardSealed } from "@/db/v2/visibility";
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

export function isV2ItemHardSealedForMcp(item: {
  kind: string;
  subtype?: string | null;
  isEncrypted?: number | boolean;
  archivedAt?: string | null;
  inMSaid?: boolean;
}): boolean {
  if (item.inMSaid) return true;
  if (item.kind === "note" && item.subtype === "child_quote") return true;
  return isHardSealed({
    archived_at: item.archivedAt ?? null,
    is_encrypted: item.isEncrypted ? 1 : 0,
    kind: item.kind as ItemKind,
    subtype: item.subtype ?? null,
  });
}

export function resolveV2ItemMcpDomain(item: {
  kind: string;
  subtype?: string | null;
  primaryDomain?: string | null;
  stance?: string;
  isEncrypted?: number | boolean;
  hasInstagramObservation?: boolean;
  inMSaid?: boolean;
}): McpDomainId | null {
  // Child quotes (M said) are unconditionally hard-sealed — never mapped to an unlockable scope
  if (item.inMSaid || (item.kind === "note" && item.subtype === "child_quote")) {
    return null;
  }
  if (item.isEncrypted || (item.kind === "note" && item.subtype === "memo")) {
    return "privateMemos";
  }
  if (item.hasInstagramObservation) {
    return "instagramSaves";
  }

  const sub = (item.subtype ?? "").toLowerCase();
  switch (item.kind) {
    case "wine":
      return "cellar";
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
      if (sub === "musician" || item.primaryDomain === "music") {
        return "music";
      }
      if (sub === "director" || item.primaryDomain === "cinema") {
        return "films";
      }
      if (sub === "author" || item.primaryDomain === "books") {
        return "books";
      }
      return item.stance === "owned" ? "myStuff" : null;
    case "recipe":
      return "recipes";
    case "place":
      return "places";
    case "product":
      if (sub === "wine") return "cellar";
      if (sub === "garment") return "closet";
      return "myStuff";
    case "software":
    case "kit":
      return "myStuff";
    case "media_clip":
      return "instagramSaves";
    case "note":
      return "privateMemos";
    case "game":
    case "artwork":
      return item.stance === "owned" ? "myStuff" : "films";
    default:
      // Unmapped sensitive domains return null (default-denied by isV2ItemAllowedByMcpScopes)
      return null;
  }
}

export function isV2ItemAllowedByMcpScopes(
  item: {
    kind: string;
    subtype?: string | null;
    primaryDomain?: string | null;
    stance?: string;
    isEncrypted?: number | boolean;
    hasInstagramObservation?: boolean;
    inMSaid?: boolean;
  },
  scopes: McpScopeMap = DEFAULT_MCP_SCOPES
): boolean {
  if (item.inMSaid || (item.kind === "note" && item.subtype === "child_quote")) {
    return false;
  }
  const domain = resolveV2ItemMcpDomain(item);
  // Default-deny when domain is unmapped (null)
  if (!domain) return false;
  return Boolean(scopes[domain]);
}

function loadItemProvenanceSets(
  db: Database.Database,
  ownerId: string,
  itemIds: string[]
): { instagramIds: Set<string>; mSaidIds: Set<string> } {
  const instagramIds = new Set<string>();
  const mSaidIds = new Set<string>();
  if (itemIds.length === 0) return { instagramIds, mSaidIds };

  for (let i = 0; i < itemIds.length; i += 400) {
    const slice = itemIds.slice(i, i + 400);
    const ph = slice.map(() => "?").join(",");
    const igRows = db
      .prepare(
        `SELECT DISTINCT item_id FROM item_observations
         WHERE owner_id = ? AND source_system = 'instagram' AND deleted_upstream_at IS NULL
           AND item_id IN (${ph})`
      )
      .all(ownerId, ...slice) as Array<{ item_id: string }>;
    for (const r of igRows) instagramIds.add(r.item_id);

    const msRows = db
      .prepare(
        `SELECT DISTINCT ci.item_id
         FROM collection_items ci
         JOIN collections c ON c.id = ci.collection_id
         WHERE c.owner_id = ? AND c.slug = 'm-said' AND ci.membership_mode = 'include'
           AND ci.item_id IN (${ph})`
      )
      .all(ownerId, ...slice) as Array<{ item_id: string }>;
    for (const r of msRows) mSaidIds.add(r.item_id);
  }

  return { instagramIds, mSaidIds };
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
  const limit = Math.max(1, Math.min(50, args.limit ?? 10));
  const scopes = options?.scopes ?? DEFAULT_MCP_SCOPES;
  const allowPrivateMemos = Boolean(args.includePrivate) && Boolean(scopes.privateMemos);
  const kinds = mapCategoryPrefixToV2Kinds(args.category);
  const filters: V2SearchFilters | undefined = kinds ? { kinds } : undefined;

  const v2 = await searchV2Items(db, {
    ownerId: userId,
    query: args.query,
    browseWhenEmpty: true,
    limit: limit * 3,
    relatedLimit: limit * 2,
    filters,
    client: options?.client,
  });

  // When both `scopes.privateMemos` and `args.includePrivate` are true, merge pure SQLite lexical memo hits (never calling Ollama)
  const memoV2 = allowPrivateMemos
    ? await searchV2Items(db, {
        ownerId: userId,
        query: args.query,
        browseWhenEmpty: true,
        limit,
        relatedLimit: 0,
        semantic: false,
        filters: { memosOnly: true, ...(kinds ? { kinds } : {}) },
      })
    : null;

  const allIds = Array.from(
    new Set([
      ...v2.directMatches.map((m) => m.itemId),
      ...v2.relatedItems.map((m) => m.itemId),
      ...(memoV2?.directMatches.map((m) => m.itemId) ?? []),
    ])
  );
  const { instagramIds, mSaidIds } = loadItemProvenanceSets(db, userId, allIds);

  const isMemoKind = (kind: string, subtype?: string | null, isEncrypted?: boolean) =>
    Boolean(isEncrypted) ||
    (kind === "note" && (subtype === "memo" || subtype === "private_memo"));

  const allowMatch = (item: {
    itemId: string;
    kind: string;
    subtype?: string | null;
    primaryDomain?: string | null;
    stance: string;
    isEncrypted?: boolean;
  }) => {
    if (isMemoKind(item.kind, item.subtype, item.isEncrypted)) {
      return allowPrivateMemos && !mSaidIds.has(item.itemId);
    }
    return isV2ItemAllowedByMcpScopes(
      {
        kind: item.kind,
        subtype: item.subtype,
        primaryDomain: item.primaryDomain,
        stance: item.stance,
        isEncrypted: false,
        hasInstagramObservation: instagramIds.has(item.itemId),
        inMSaid: mSaidIds.has(item.itemId),
      },
      scopes
    );
  };

  const mergedDirectMap = new Map<string, (typeof v2.directMatches)[number]>();
  for (const m of v2.directMatches) {
    if (allowMatch(m)) mergedDirectMap.set(m.itemId, m);
  }
  if (memoV2) {
    for (const m of memoV2.directMatches) {
      if (allowMatch(m) && !mergedDirectMap.has(m.itemId)) {
        mergedDirectMap.set(m.itemId, m);
      }
    }
  }

  const directMatches = Array.from(mergedDirectMap.values())
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);
  const relatedItems = v2.relatedItems.filter(allowMatch).slice(0, limit);

  const items = directMatches.map((m) => {
    const legacy = mapV2KindToLegacy(m.kind as ItemKind, m.subtype);
    const isPrivateMemo = isMemoKind(m.kind, m.subtype, m.isEncrypted);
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
      isPrivateMemo,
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
    results: items,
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
    const slug = String(b.slug || "").toLowerCase();
    // M said is unconditionally hard-sealed
    if (slug === "m-said") return false;
    const domain = resolveBoardMcpDomain(slug);
    if (domain) return Boolean(scopes[domain]);
    // Unmapped private boards are default-denied; only explicitly PUBLIC boards pass without a mapped domain
    return String(b.visibility || "") === "PUBLIC";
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
  args: { limit?: number; includeClusters?: boolean },
  scopes: McpScopeMap = DEFAULT_MCP_SCOPES
) {
  const limit = Math.max(1, Math.min(200, args.limit ?? 50));
  const rawItems = db
    .prepare(
      `SELECT id, title, kind, subtype, primary_domain, stance, hero_image_url, is_encrypted, archived_at
       FROM items
       WHERE owner_id = ? AND archived_at IS NULL AND is_encrypted = 0
       ORDER BY created_at DESC`
    )
    .all(userId) as Array<{
    id: string;
    title: string;
    kind: ItemKind;
    subtype: string | null;
    primary_domain: string | null;
    stance: string;
    hero_image_url: string | null;
    is_encrypted: number;
    archived_at: string | null;
  }>;

  const { instagramIds, mSaidIds } = loadItemProvenanceSets(
    db,
    userId,
    rawItems.map((r) => r.id)
  );

  const allowedAll = rawItems.filter(
    (r) =>
      !isHardSealed(r) &&
      isV2ItemAllowedByMcpScopes(
        {
          kind: r.kind,
          subtype: r.subtype,
          primaryDomain: r.primary_domain,
          stance: r.stance,
          isEncrypted: r.is_encrypted === 1,
          hasInstagramObservation: instagramIds.has(r.id),
          inMSaid: mSaidIds.has(r.id),
        },
        scopes
      )
  );

  const items = allowedAll.slice(0, limit);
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

  // Scope-filtered v2 clusters (derived from handleV2GraphClusters grouping over allowedAll)
  let clusters: Array<{
    id: string;
    label: string;
    clusterIndex: number;
    itemCount: number;
    saveIds: string[];
  }> = [];
  if (args.includeClusters !== false) {
    const grouped = new Map<string, string[]>();
    for (const r of allowedAll) {
      const key = r.primary_domain || r.kind;
      const list = grouped.get(key) ?? [];
      list.push(r.id);
      grouped.set(key, list);
    }
    clusters = Array.from(grouped.entries()).map(([label, saveIds], idx) => ({
      id: `cluster_${label}`,
      label,
      clusterIndex: idx,
      itemCount: saveIds.length,
      saveIds,
    }));
  }

  return {
    success: true,
    schemaVersion: 2,
    nodeCount: nodes.length,
    edgeCount: edges.length,
    nodes,
    edges,
    clusters,
  };
}

export function getV2TelemetryCounts(db: Database.Database) {
  const count = (sql: string) =>
    (db.prepare(sql).get() as { c: number } | undefined)?.c ?? 0;
  return {
    items: count(
      `SELECT count(*) c FROM items
       WHERE archived_at IS NULL AND is_encrypted = 0
         AND NOT (kind = 'note' AND subtype IN ('memo', 'child_quote'))`
    ),
    itemEdges: count(`SELECT count(*) c FROM item_edges WHERE status = 'active'`),
    activeInferredEdges: count(
      `SELECT count(*) c FROM item_edges WHERE status = 'active' AND origin = 'inferred'`
    ),
    embeddings: count(`SELECT count(*) c FROM item_embeddings`),
    collections: count(`SELECT count(*) c FROM collections WHERE slug != 'm-said'`),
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
      schemaVersion: 2 as const,
      blocked: true as const,
      locked: true as const,
      error: "Music domain is currently locked in Curio MCP scope settings.",
    };
  }

  const period = args.period ?? "4w";
  const maxItems = Math.max(1, Math.min(50, args.limit ?? 20));
  const payload = handleV2MusicDigestGet(db, userId);
  const bucket = payload.periods[period] ?? payload.periods["4w"];

  return {
    schemaVersion: 2 as const,
    blocked: false as const,
    locked: false as const,
    period,
    updatedAt: payload.updatedAt,
    topGenres: (bucket?.top_genres ?? []).slice(0, maxItems),
    topArtists: (bucket?.top_artists ?? []).slice(0, maxItems),
    topAlbums: (bucket?.top_albums ?? []).slice(0, maxItems),
    topTracks: (bucket?.top_tracks ?? []).slice(0, maxItems),
    topPlaylists: (bucket?.top_playlists ?? []).slice(0, maxItems),
    ...(args.includeDiscovery !== false
      ? {
          discoveryPicks: payload.discoveryPicks
            .filter((d) => d.status !== "dismissed")
            .slice(0, maxItems),
        }
      : {}),
    ...(args.includeConcerts !== false
      ? {
          concerts: payload.concerts
            .filter((c) => c.status !== "dismissed")
            .slice(0, maxItems),
        }
      : {}),
  };
}
