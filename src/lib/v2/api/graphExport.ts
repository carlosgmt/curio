import type Database from "better-sqlite3";
import crypto from "crypto";
import type { ItemKind } from "@/db/v2/facets";
import { isHardSealed, projectItemForPublic, type V2ItemRow } from "@/db/v2/visibility";
import { createUcpCheckoutSession } from "@/lib/commerce/ucp";
import { generateV2CollectionJsonLd } from "@/lib/federation/v2";
import { cosineSimilarity, generateDeterministicEmbedding } from "@/lib/search/vector";
import type { HandlerResponse } from "@/lib/v2/api/items";
import {
  createCollection,
  getCollectionBySlugWithItems,
  getUserCollections,
} from "@/lib/v2/collections/service";
import { createItem } from "@/lib/v2/items/service";
import { getV2TelemetryCounts } from "@/lib/v2/mcp/handlers";
import {
  mapV2KindToLegacy,
  mapV2RelationToLegacyType,
  toLegacyCardProjectionFromPublic,
} from "@/lib/v2/projection/legacyCard";
import { toLegacySmartList } from "@/lib/v2/projection/legacyViews";

function safeJsonParse<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function bufferToNumberArray(buf: unknown): number[] | null {
  if (!buf) return null;
  if (Buffer.isBuffer(buf) || buf instanceof Uint8Array) {
    const f32 = new Float32Array(
      buf.buffer,
      buf.byteOffset,
      Math.floor(buf.byteLength / Float32Array.BYTES_PER_ELEMENT)
    );
    return Array.from(f32);
  }
  return null;
}

// --- Graph ---

export function handleV2GraphNodesEdges(db: Database.Database, ownerId: string) {
  const items = db
    .prepare(
      `SELECT id, title, kind, subtype, hero_image_url, is_encrypted
       FROM items
       WHERE owner_id = ? AND archived_at IS NULL
       ORDER BY created_at DESC`
    )
    .all(ownerId) as Array<{
    id: string;
    title: string;
    kind: ItemKind;
    subtype: string | null;
    hero_image_url: string | null;
    is_encrypted: number;
  }>;

  const edges = db
    .prepare(
      `SELECT id, from_item_id, to_item_id, relation_type, weight, is_symmetric
       FROM item_edges
       WHERE owner_id = ? AND status = 'active' AND origin != 'inferred'`
    )
    .all(ownerId) as Array<{
    id: string;
    from_item_id: string;
    to_item_id: string;
    relation_type: string;
    weight: number;
    is_symmetric: number;
  }>;

  const nodeIds = new Set(items.map((i) => i.id));
  const nodes = items.map((i, idx) => {
    const angle = (idx / Math.max(1, items.length)) * 2 * Math.PI;
    const radius = 250 + (idx % 3) * 60;
    const legacy = mapV2KindToLegacy(i.kind, i.subtype);
    return {
      id: i.id,
      title: i.title,
      coreType: i.is_encrypted === 1 ? "PRIVATE_MEMO" : legacy.coreType,
      typePath: legacy.typePath,
      heroImageUrl: i.hero_image_url,
      isPrivateMemo: i.is_encrypted === 1 || (i.kind === "note" && i.subtype === "memo"),
      x: Math.round(Math.cos(angle) * radius),
      y: Math.round(Math.sin(angle) * radius),
    };
  });

  const formattedEdges = edges
    .filter((e) => nodeIds.has(e.from_item_id) && nodeIds.has(e.to_item_id))
    .map((e) => ({
      id: e.id,
      source: e.from_item_id,
      target: e.to_item_id,
      type: mapV2RelationToLegacyType(e.relation_type),
      relationType: e.relation_type,
      weight: e.weight,
      isBidirectional: e.is_symmetric === 1,
    }));

  return {
    success: true,
    nodes,
    edges: formattedEdges,
    nodeCount: nodes.length,
    edgeCount: formattedEdges.length,
  };
}

export function handleV2GraphShortestPath(
  db: Database.Database,
  ownerId: string,
  sourceId: string,
  targetId: string,
  maxDepth = 4
): HandlerResponse {
  const endpointRows = db
    .prepare(
      `SELECT id, owner_id, title, kind, subtype
       FROM items
       WHERE id IN (?, ?) AND archived_at IS NULL`
    )
    .all(sourceId, targetId) as Array<{
    id: string;
    owner_id: string;
    title: string;
    kind: ItemKind;
    subtype: string | null;
  }>;

  const srcItem = endpointRows.find((r) => r.id === sourceId);
  const dstItem = endpointRows.find((r) => r.id === targetId);
  if (!srcItem || !dstItem) {
    return { status: 404, body: { error: "Save not found" } };
  }
  if (srcItem.owner_id !== ownerId || dstItem.owner_id !== ownerId) {
    return { status: 403, body: { error: "Forbidden" } };
  }

  if (sourceId === targetId) {
    return { status: 200, body: { found: true, path: [sourceId], hops: 0, edges: [] } };
  }

  const allEdges = db
    .prepare(
      `SELECT id, from_item_id, to_item_id, relation_type
       FROM item_edges
       WHERE owner_id = ? AND status = 'active'`
    )
    .all(ownerId) as Array<{
    id: string;
    from_item_id: string;
    to_item_id: string;
    relation_type: string;
  }>;

  const adj = new Map<string, Array<{ nextId: string; edgeId: string; relationType: string }>>();
  for (const e of allEdges) {
    const a = adj.get(e.from_item_id) ?? [];
    a.push({ nextId: e.to_item_id, edgeId: e.id, relationType: e.relation_type });
    adj.set(e.from_item_id, a);
    const b = adj.get(e.to_item_id) ?? [];
    b.push({ nextId: e.from_item_id, edgeId: e.id, relationType: e.relation_type });
    adj.set(e.to_item_id, b);
  }

  const parent = new Map<string, { prevId: string; edgeId: string; relationType: string }>();
  const visited = new Set<string>([sourceId]);
  const queue: Array<{ id: string; depth: number }> = [{ id: sourceId, depth: 0 }];

  while (queue.length > 0) {
    const curr = queue.shift()!;
    if (curr.depth >= maxDepth) continue;
    for (const next of adj.get(curr.id) ?? []) {
      if (visited.has(next.nextId)) continue;
      visited.add(next.nextId);
      parent.set(next.nextId, {
        prevId: curr.id,
        edgeId: next.edgeId,
        relationType: next.relationType,
      });
      if (next.nextId === targetId) {
        const path: string[] = [targetId];
        const edgeChain: Array<{ id: string; from: string; to: string; relationType: string }> = [];
        let walker = targetId;
        while (parent.has(walker)) {
          const p = parent.get(walker)!;
          path.unshift(p.prevId);
          edgeChain.unshift({
            id: p.edgeId,
            from: p.prevId,
            to: walker,
            relationType: p.relationType,
          });
          walker = p.prevId;
        }
        return {
          status: 200,
          body: {
            found: true,
            path,
            hops: edgeChain.length,
            edges: edgeChain,
          },
        };
      }
      queue.push({ id: next.nextId, depth: curr.depth + 1 });
    }
  }

  return { status: 200, body: { found: false, path: [], hops: 0, edges: [] } };
}

export function handleV2GraphSuggestions(
  db: Database.Database,
  ownerId: string,
  anchorItemId?: string | null,
  threshold = anchorItemId ? 0.18 : 0.82,
  limit = 10
) {
  const rows = db
    .prepare(
      `SELECT i.id, i.title, i.kind, i.subtype, i.brand_or_creator, i.primary_domain,
              i.hero_image_url, e.vector
       FROM items i
       LEFT JOIN item_embeddings e ON e.item_id = i.id
       WHERE i.owner_id = ?
         AND i.archived_at IS NULL
         AND i.is_encrypted = 0
         AND NOT (i.kind = 'note' AND i.subtype = 'memo')`
    )
    .all(ownerId) as Array<{
    id: string;
    title: string;
    kind: ItemKind;
    subtype: string | null;
    brand_or_creator: string | null;
    primary_domain: string | null;
    hero_image_url: string | null;
    vector: Buffer | null;
  }>;

  if (rows.length < 2) {
    return { success: true, suggestions: [], count: 0 };
  }

  const edges = db
    .prepare(
      `SELECT from_item_id, to_item_id
       FROM item_edges WHERE owner_id = ? AND status = 'active'`
    )
    .all(ownerId) as Array<{ from_item_id: string; to_item_id: string }>;
  const existingEdgeKeys = new Set<string>();
  for (const e of edges) {
    existingEdgeKeys.add(`${e.from_item_id}:${e.to_item_id}`);
    existingEdgeKeys.add(`${e.to_item_id}:${e.from_item_id}`);
  }

  const items = rows.map((r) => {
    const legacy = mapV2KindToLegacy(r.kind, r.subtype);
    const storedVec = bufferToNumberArray(r.vector);
    const vec =
      storedVec && !anchorItemId
        ? storedVec
        : generateDeterministicEmbedding(
            `${r.title} ${r.brand_or_creator ?? ""} ${r.kind} ${r.subtype ?? ""} ${r.primary_domain ?? ""}`,
            768
          );
    return {
      saveId: r.id,
      title: r.title,
      brandOrCreator: r.brand_or_creator,
      typePath: legacy.typePath,
      heroImageUrl: r.hero_image_url,
      vector: vec,
    };
  });

  const suggestions: Array<Record<string, unknown>> = [];

  if (anchorItemId) {
    const anchor = items.find((i) => i.saveId === anchorItemId);
    if (!anchor) return { success: true, suggestions: [], count: 0 };
    for (const candidate of items) {
      if (candidate.saveId === anchor.saveId) continue;
      if (existingEdgeKeys.has(`${anchor.saveId}:${candidate.saveId}`)) continue;
      const sim =
        anchor.vector.length === candidate.vector.length
          ? cosineSimilarity(anchor.vector, candidate.vector)
          : 0;
      if (sim >= threshold) {
        suggestions.push({
          sourceSaveId: anchor.saveId,
          sourceTitle: anchor.title,
          sourceTypePath: anchor.typePath,
          targetSaveId: candidate.saveId,
          targetTitle: candidate.title,
          targetBrandOrCreator: candidate.brandOrCreator,
          targetHeroImageUrl: candidate.heroImageUrl,
          targetTypePath: candidate.typePath,
          cosineSimilarity: sim,
          suggestedConnectionType: "PAIRED_WITH",
        });
      }
    }
  } else {
    for (let i = 0; i < items.length; i++) {
      for (let j = i + 1; j < items.length; j++) {
        const a = items[i];
        const b = items[j];
        if (existingEdgeKeys.has(`${a.saveId}:${b.saveId}`)) continue;
        const sim =
          a.vector.length === b.vector.length ? cosineSimilarity(a.vector, b.vector) : 0;
        if (sim >= threshold) {
          suggestions.push({
            sourceSaveId: a.saveId,
            sourceTitle: a.title,
            sourceTypePath: a.typePath,
            targetSaveId: b.saveId,
            targetTitle: b.title,
            targetTypePath: b.typePath,
            cosineSimilarity: sim,
            suggestedConnectionType: "AESTHETIC_SIBLING",
          });
        }
      }
    }
  }

  suggestions.sort(
    (a, b) => Number(b.cosineSimilarity) - Number(a.cosineSimilarity)
  );
  return {
    success: true,
    suggestions: suggestions.slice(0, limit),
    count: suggestions.length,
  };
}

export function handleV2GraphClusters(db: Database.Database, ownerId: string) {
  const rows = db
    .prepare(
      `SELECT id, title, kind, primary_domain
       FROM items
       WHERE owner_id = ? AND archived_at IS NULL AND is_encrypted = 0`
    )
    .all(ownerId) as Array<{
    id: string;
    title: string;
    kind: string;
    primary_domain: string | null;
  }>;

  const grouped = new Map<string, Array<{ id: string; title: string }>>();
  for (const r of rows) {
    const key = r.primary_domain || r.kind;
    const list = grouped.get(key) ?? [];
    list.push({ id: r.id, title: r.title });
    grouped.set(key, list);
  }

  const clusters = Array.from(grouped.entries()).map(([label, members], idx) => ({
    id: `cluster_${label}`,
    label,
    clusterIndex: idx,
    itemCount: members.length,
    saveIds: members.map((m) => m.id),
  }));

  return {
    success: true,
    clusters,
    count: clusters.length,
  };
}

// --- Export ---

export function handleV2ExportData(
  db: Database.Database,
  ownerId: string,
  boardId?: string | null
) {
  const userRow = db
    .prepare(`SELECT id, username, display_name AS displayName, email FROM users WHERE id = ? LIMIT 1`)
    .get(ownerId) as
    | { id: string; username: string; displayName: string | null; email: string }
    | undefined;

  const itemRows = db
    .prepare(
      `SELECT * FROM items WHERE owner_id = ? AND archived_at IS NULL ORDER BY created_at DESC`
    )
    .all(ownerId) as V2ItemRow[];

  const tagRows = db
    .prepare(
      `SELECT t.item_id, t.tag FROM item_tags t
       JOIN items i ON i.id = t.item_id WHERE i.owner_id = ?`
    )
    .all(ownerId) as Array<{ item_id: string; tag: string }>;
  const tagsByItem = new Map<string, string[]>();
  for (const t of tagRows) {
    const list = tagsByItem.get(t.item_id) ?? [];
    list.push(t.tag);
    tagsByItem.set(t.item_id, list);
  }

  const saves = itemRows.map((i) => {
    const legacy = mapV2KindToLegacy(i.kind, i.subtype);
    const isEnc = i.is_encrypted === 1 || (i.kind === "note" && i.subtype === "memo");
    return {
      save: {
        id: i.id,
        isPrivateMemo: isEnc,
        privateTitle: isEnc ? i.title : null,
        typePath: legacy.typePath,
        autoTags: tagsByItem.get(i.id) ?? [],
        personalNotes: i.personal_notes,
        createdAt: i.created_at,
      },
      entity: isEnc
        ? null
        : {
            id: i.id,
            title: i.title,
            summary: i.summary,
            coreType: legacy.coreType,
            typePath: legacy.typePath,
            canonicalUrl: i.canonical_url ?? "",
            heroImageUrl: i.hero_image_url,
          },
    };
  });

  const collections = getUserCollections(db, ownerId).map(toLegacySmartList);

  let boardJsonLd: { slug: string; jsonLd: Record<string, unknown> | null } | null = null;
  if (boardId) {
    const col = db
      .prepare(`SELECT slug FROM collections WHERE owner_id = ? AND (id = ? OR slug = ?) LIMIT 1`)
      .get(ownerId, boardId, boardId) as { slug: string } | undefined;
    if (col) {
      const withSections = getCollectionBySlugWithItems(db, col.slug, ownerId);
      const jsonLd = generateV2CollectionJsonLd(db, withSections, "https://curio.app");
      boardJsonLd = { slug: col.slug, jsonLd };
    } else {
      boardJsonLd = { slug: "", jsonLd: null };
    }
  }

  return {
    user: userRow ?? { id: ownerId, username: "curator", displayName: "Curator", email: "" },
    saves,
    lists: collections,
    boardJsonLd,
  };
}

export function handleV2ExportMyMaps(
  db: Database.Database,
  boardIdOrSlug: string,
  viewerUserId: string | null,
  isStrictOrSession: boolean
): HandlerResponse {
  const col = db
    .prepare(`SELECT * FROM collections WHERE id = ? OR slug = ? LIMIT 1`)
    .get(boardIdOrSlug, boardIdOrSlug) as { id: string; owner_id: string; visibility: string; title: string; slug: string; description: string | null } | undefined;
  if (!col) {
    return { status: 404, body: { success: false, error: "Board not found" } };
  }

  if (col.visibility === "PRIVATE") {
    if (!viewerUserId) {
      return { status: 401, body: { success: false, error: "Unauthorized" } };
    }
    if (isStrictOrSession && viewerUserId !== col.owner_id) {
      return { status: 403, body: { success: false, error: "Forbidden" } };
    }
  }
  const isOwner = Boolean(viewerUserId && (!isStrictOrSession || viewerUserId === col.owner_id));
  const data = getCollectionBySlugWithItems(db, col.slug, isOwner ? col.owner_id : null);
  if (!data) {
    return { status: 404, body: { success: false, error: "Board not found" } };
  }

  const places: Array<Record<string, unknown>> = [];
  let idx = 0;
  for (const section of data.sections) {
    for (const entry of section.items) {
      const item = entry.item;
      const pub = entry.publicItem;
      const kind = item?.kind ?? pub?.kind;
      const facets = safeJsonParse<Record<string, unknown>>(item?.facets_json, pub?.facets ?? {});
      const isPlace =
        kind === "place" ||
        facets.lat != null ||
        facets.address != null;
      if (!isPlace) continue;
      if (!isOwner && item && isHardSealed(item)) continue;

      idx++;
      const projected = !isOwner && item ? projectItemForPublic(db, item, entry.membership?.curatorNote ?? null) : pub;
      if (!isOwner && !projected) continue;

      const title = projected?.title ?? item?.title ?? `Spot ${idx}`;
      const description =
        projected?.summary ??
        item?.summary ??
        entry.membership?.curatorNote ??
        "";
      const address =
        (typeof facets.address === "string" && facets.address) ||
        (typeof facets.city === "string" && facets.city) ||
        "";
      const lat = typeof facets.lat === "number" ? facets.lat : 37.7749;
      const lng = typeof facets.lng === "number" ? facets.lng : -122.4194;
      const curatorNote =
        entry.membership?.curatorNote ?? (isOwner ? item?.personal_notes ?? null : null);

      places.push({
        id: projected?.id ?? item?.id ?? `spot-${idx}`,
        title,
        description,
        address,
        curatorNote,
        lat: Number(lat) || 0,
        lng: Number(lng) || 0,
        canonicalUrl: projected?.canonicalUrl ?? item?.canonical_url ?? null,
      });
    }
  }

  return {
    status: 200,
    body: {
      board: { title: col.title, slug: col.slug, description: col.description },
      places,
    },
  };
}

export function handleV2ExportYtMusic(
  db: Database.Database,
  boardIdOrSlug: string,
  viewerUserId: string | null,
  isStrictOrSession: boolean,
  playlistTitle?: string
): HandlerResponse {
  const col = db
    .prepare(`SELECT * FROM collections WHERE id = ? OR slug = ? LIMIT 1`)
    .get(boardIdOrSlug, boardIdOrSlug) as { id: string; owner_id: string; visibility: string; title: string; slug: string } | undefined;
  if (!col) {
    return { status: 404, body: { success: false, error: "Board not found" } };
  }

  if (col.visibility === "PRIVATE") {
    if (!viewerUserId) {
      return { status: 401, body: { success: false, error: "Unauthorized" } };
    }
    if (isStrictOrSession && viewerUserId !== col.owner_id) {
      return { status: 403, body: { success: false, error: "Forbidden" } };
    }
  }
  const isOwner = Boolean(viewerUserId && (!isStrictOrSession || viewerUserId === col.owner_id));
  const data = getCollectionBySlugWithItems(db, col.slug, isOwner ? col.owner_id : null);
  if (!data) {
    return { status: 404, body: { success: false, error: "Board not found" } };
  }

  const tracks: Array<Record<string, unknown>> = [];
  for (const section of data.sections) {
    for (const entry of section.items) {
      const item = entry.item;
      const pub = entry.publicItem;
      const kind = item?.kind ?? pub?.kind;
      const url = (pub?.canonicalUrl ?? item?.canonical_url ?? "").toLowerCase();
      const isMusic =
        kind === "music" ||
        url.includes("spotify.com") ||
        url.includes("youtube.com") ||
        url.includes("discogs.com");
      if (!isMusic) continue;
      if (!isOwner && item && isHardSealed(item)) continue;

      const title = pub?.title ?? item?.title ?? `Track ${tracks.length + 1}`;
      const artist = pub?.brandOrCreator ?? item?.brand_or_creator ?? "Various Artists";
      tracks.push({
        trackNumber: tracks.length + 1,
        title,
        artist,
        searchQuery: `${artist} - ${title}`,
        canonicalUrl: pub?.canonicalUrl ?? item?.canonical_url ?? null,
        heroImageUrl: pub?.heroImageUrl ?? item?.hero_image_url ?? null,
      });
    }
  }

  const playlistId = `PL_curio_${col.id.replace(/[^a-zA-Z0-9]/g, "").slice(0, 16)}`;
  return {
    status: 200,
    body: {
      success: true,
      boardId: col.id,
      playlistTitle: playlistTitle || `${col.title} (Curio Sync)`,
      playlistId,
      playlistUrl: `https://music.youtube.com/playlist?list=${playlistId}`,
      trackCount: tracks.length,
      tracks,
      syncedAt: new Date().toISOString(),
    },
  };
}

// --- Commerce, Onboarding, Types & System Telemetry ---

export function handleV2UcpCheckout(
  db: Database.Database,
  saveId: string,
  buyerUserId?: string | null
): HandlerResponse {
  const item = db
    .prepare(`SELECT * FROM items WHERE id = ? AND archived_at IS NULL LIMIT 1`)
    .get(saveId) as V2ItemRow | undefined;
  if (!item) {
    return { status: 404, body: { success: false, error: "Save not found" } };
  }

  const curator = db
    .prepare(`SELECT id, username, affiliate_tags FROM users WHERE id = ? LIMIT 1`)
    .get(item.owner_id) as
    | { id: string; username: string; affiliate_tags: string | null }
    | undefined;
  if (!curator) {
    return { status: 404, body: { success: false, error: "Curator user not found" } };
  }

  const preferredOffer = db
    .prepare(
      `SELECT merchant_name, offer_url, price_cents, currency, affiliate_template
       FROM commerce_offers WHERE item_id = ?
       ORDER BY is_preferred DESC, created_at ASC LIMIT 1`
    )
    .get(item.id) as
    | {
        merchant_name: string;
        offer_url: string;
        price_cents: number | null;
        currency: string;
        affiliate_template: string | null;
      }
    | undefined;

  const session = createUcpCheckoutSession({
    saveId: item.id,
    entity: {
      id: item.id,
      title: item.title,
      brandOrCreator: item.brand_or_creator,
      priceCents: item.price_paid_cents ?? preferredOffer?.price_cents ?? null,
      bestPriceCents: preferredOffer?.price_cents ?? item.price_paid_cents ?? null,
      currency: preferredOffer?.currency ?? item.price_paid_currency ?? "EUR",
      canonicalUrl: item.canonical_url ?? undefined,
      heroImageUrl: item.hero_image_url,
    },
    primarySource: preferredOffer
      ? {
          sellerName: preferredOffer.merchant_name,
          sourceUrl: preferredOffer.offer_url,
          priceCents: preferredOffer.price_cents,
          currency: preferredOffer.currency,
          affiliateTemplate: preferredOffer.affiliate_template,
        }
      : null,
    curator: {
      id: curator.id,
      username: curator.username,
      affiliateTags: safeJsonParse<Record<string, string> | null>(curator.affiliate_tags, null),
    },
    buyerUserId: buyerUserId ?? null,
  });

  return {
    status: 200,
    body: {
      success: true,
      session,
      checkoutUrl: session.checkoutUrl,
    },
  };
}

export function handleV2ListPurchase(
  db: Database.Database,
  slug: string,
  buyerUserId: string | null,
  body: Record<string, any>
): HandlerResponse {
  const list = db
    .prepare(
      `SELECT id, owner_id, title, is_paywalled, access_price_cents
       FROM collections WHERE slug = ? OR id = ? LIMIT 1`
    )
    .get(slug, slug) as
    | {
        id: string;
        owner_id: string;
        title: string;
        is_paywalled: number;
        access_price_cents: number | null;
      }
    | undefined;
  if (!list) {
    return { status: 404, body: { success: false, error: "List not found" } };
  }

  if (list.is_paywalled === 0) {
    return {
      status: 200,
      body: {
        success: true,
        message: "List is free and unpaywalled",
        isPaywalled: false,
        accessGranted: true,
      },
    };
  }

  const curator = db
    .prepare(`SELECT id, username FROM users WHERE id = ? LIMIT 1`)
    .get(list.owner_id) as { id: string; username: string } | undefined;
  if (!curator) {
    return { status: 404, body: { success: false, error: "Curator not found" } };
  }

  if (buyerUserId && buyerUserId === curator.id) {
    return {
      status: 200,
      body: {
        success: true,
        message: "Curator owner has full access",
        accessGranted: true,
      },
    };
  }

  if (buyerUserId) {
    const existing = db
      .prepare(
        `SELECT * FROM checkout_sessions
         WHERE board_id = ? AND buyer_user_id = ? AND status = 'COMPLETED' LIMIT 1`
      )
      .get(list.id, buyerUserId);
    if (existing) {
      return {
        status: 200,
        body: {
          success: true,
          message: "User has already purchased access to this list",
          accessGranted: true,
          session: existing,
        },
      };
    }
  }

  const isCompleted = Boolean(body?.paymentToken || body?.simulateSuccess);
  const sessionId = `ucp_ses_${crypto.randomUUID()}`;
  const priceCents = list.access_price_cents ?? 0;
  const now = new Date();
  const createdAt = now.toISOString();
  const expiresAt = new Date(now.getTime() + 24 * 60 * 60 * 1000).toISOString();

  const ucpLineItems = [
    {
      skuId: `list_${list.id}`,
      title: `List Access: ${list.title}`,
      priceCents,
      currency: "USD",
      quantity: 1,
      sellerName: curator.username,
      imageUrl: null,
    },
  ];

  db.prepare(
    `INSERT INTO checkout_sessions (
      id, board_id, curator_id, buyer_user_id, total_cents, currency, status,
      ucp_line_items, affiliate_items, created_at, expires_at
    ) VALUES (?, ?, ?, ?, ?, 'USD', ?, ?, '[]', ?, ?)`
  ).run(
    sessionId,
    list.id,
    curator.id,
    buyerUserId,
    priceCents,
    isCompleted ? "COMPLETED" : "READY",
    JSON.stringify(ucpLineItems),
    createdAt,
    expiresAt
  );

  if (isCompleted) {
    db.prepare(
      `INSERT INTO audit_logs (id, operator_user_id, action, target_entity_id, metadata, created_at)
       VALUES (?, ?, 'LIST_PURCHASE', ?, ?, ?)`
    ).run(
      crypto.randomUUID(),
      buyerUserId || curator.id,
      list.id,
      JSON.stringify({ priceCents, curatorId: curator.id, sessionId }),
      createdAt
    );
  }

  const session = db
    .prepare(`SELECT * FROM checkout_sessions WHERE id = ?`)
    .get(sessionId);

  return {
    status: 200,
    body: {
      success: true,
      accessGranted: isCompleted,
      checkoutUrl: isCompleted ? "" : `https://pay.google.com/gp/p/ui/pay?session=${sessionId}`,
      session,
    },
  };
}

export function handleV2OnboardingPost(
  db: Database.Database,
  userId: string,
  input: {
    displayName?: string;
    username?: string;
    avatarUrl?: string | null;
    archetypes: string[];
    seedClassics?: boolean;
  }
): HandlerResponse {
  let username = input.username;
  if (username) {
    username = username.toLowerCase().trim().replace(/^@+/, "");
    if (!/^[a-z0-9_-]+$/.test(username)) {
      return { status: 400, body: { error: "Handle contains invalid characters" } };
    }
    const taken = db
      .prepare(`SELECT id FROM users WHERE username = ? AND id != ? LIMIT 1`)
      .get(username, userId);
    if (taken) {
      return { status: 409, body: { error: "This handle is already taken" } };
    }
  }

  const updates: string[] = ["onboarding_completed = 1"];
  const params: unknown[] = [];
  if (input.displayName) {
    updates.push("display_name = ?");
    params.push(input.displayName.trim());
  }
  if (username) {
    updates.push("username = ?");
    params.push(username);
  }
  if (input.avatarUrl !== undefined) {
    updates.push("avatar_url = ?");
    params.push(input.avatarUrl);
  }
  params.push(userId);
  db.prepare(`UPDATE users SET ${updates.join(", ")} WHERE id = ?`).run(...params);

  const templates: Record<string, { title: string; desc: string; kinds: ItemKind[] }> = {
    cinema: { title: "Cinema Watchlist", desc: "Curated films, directors & cinema notes", kinds: ["film"] },
    book: { title: "The Library", desc: "Books to read, annotations & literary collections", kinds: ["book"] },
    books: { title: "The Library", desc: "Books to read, annotations & literary collections", kinds: ["book"] },
    vinyl: { title: "Vinyl & Sound Rotation", desc: "Analog records, pressing notes & sound pairings", kinds: ["music"] },
    wine: { title: "Cellar & Vintages", desc: "Notable vintages, pairings & tasting notes", kinds: ["wine"] },
    recipes: { title: "Culinary Laboratory", desc: "Tried recipes, techniques & dining records", kinds: ["recipe"] },
    art: { title: "Gallery & Art Objets", desc: "Exhibitions, sculptures & visual inspirations", kinds: ["artwork"] },
    places: { title: "Cartography & Places", desc: "Architectural spots, coffee bars & destinations", kinds: ["place"] },
  };

  const createdLists: Array<Record<string, unknown>> = [];
  const seen = new Set<string>();
  for (const raw of input.archetypes) {
    const t = templates[raw.toLowerCase().trim()];
    if (!t || seen.has(t.title)) continue;
    seen.add(t.title);
    const col = createCollection(db, userId, {
      title: t.title,
      description: t.desc,
      visibility: "PRIVATE",
      querySpec: { kinds: t.kinds },
    });
    createdLists.push(toLegacySmartList(col) as unknown as Record<string, unknown>);
  }

  if (input.seedClassics) {
    createItem(db, {
      ownerId: userId,
      kind: "film",
      subtype: "film",
      title: "In the Mood for Love",
      brandOrCreator: "Wong Kar-wai",
      year: 2000,
      tags: ["cinema", "film"],
    });
    createItem(db, {
      ownerId: userId,
      kind: "book",
      subtype: "book",
      title: "The Days of Abandonment",
      brandOrCreator: "Elena Ferrante",
      tags: ["book", "reading"],
    });
  }

  const user = db
    .prepare(
      `SELECT id, email, username, display_name AS displayName, avatar_url AS avatarUrl, onboarding_completed AS onboardingCompleted
       FROM users WHERE id = ?`
    )
    .get(userId);

  return {
    status: 200,
    body: {
      success: true,
      user,
      createdLists,
    },
  };
}

export function handleV2TypesGet(db: Database.Database) {
  const rows = db
    .prepare(
      `SELECT kind, subtype_slug, label, default_silhouette, default_domain, aliases_json, is_system
       FROM subtype_definitions ORDER BY kind, subtype_slug`
    )
    .all() as Array<{
    kind: ItemKind;
    subtype_slug: string;
    label: string;
    default_silhouette: string;
    default_domain: string | null;
    aliases_json: string;
    is_system: number;
  }>;

  const types = rows.map((r) => ({
    id: `${r.kind}:${r.subtype_slug}`,
    name: r.label,
    typePath: mapV2KindToLegacy(r.kind, r.subtype_slug).typePath,
    kind: r.kind,
    subtype: r.subtype_slug,
    defaultSilhouette: r.default_silhouette,
    defaultDomain: r.default_domain,
    aliases: safeJsonParse<string[]>(r.aliases_json, []),
    isSystem: r.is_system === 1,
  }));

  return { types };
}

export function handleV2SystemTelemetry(db: Database.Database) {
  return {
    schemaVersion: 2,
    status: "ok",
    counts: getV2TelemetryCounts(db),
  };
}

// Unused helper export kept strictly off public serialization path
export { toLegacyCardProjectionFromPublic };
