import { and, desc, eq } from "drizzle-orm";
import {
  db,
  entryConnections,
  globalEntities,
  smartLists,
  sqlite,
  userSaves,
} from "@/db";
import { shouldUseV2 } from "@/db/v2/runtime";
import { getPrecomputedClusters } from "@/lib/graph/clustering";
import { getOrCreateDefaultUser, ingestCapture } from "@/lib/ingest/cascade";
import {
  getUserMcpScopes,
  resolveBoardMcpDomain,
  resolveItemMcpDomain,
} from "@/lib/mcp/scopes";
import { generateEmbedding, hybridSearch } from "@/lib/search/vector";
import { getDatabaseTelemetry } from "@/lib/system/telemetry";
import { handleV2InternalMcpDispatch } from "@/lib/v2/api/internalMcp";
import {
  getV2TelemetryCounts,
  handleV2McpTasteGraph,
} from "@/lib/v2/mcp/handlers";

/**
 * In-process test-only fallback used exclusively when `NODE_ENV === "test"`
 * runs MCP tool assertions without an external HTTP server on port 3000.
 * Never statically imported by `src/mcp/server.ts` and never compiled into
 * the standalone `curio-mcp` binary (`bun run mcp:build`).
 */
export async function handleInProcessTestMcpCall(
  tool: string,
  args: Record<string, any>
): Promise<unknown> {
  const user = await getOrCreateDefaultUser();

  if (shouldUseV2(sqlite, user.id)) {
    const res = await handleV2InternalMcpDispatch(
      sqlite,
      { tool, arguments: args },
      { ownerId: user.id }
    );
    if (res.status !== 200 || !(res.body as any)?.ok) {
      throw new Error(String((res.body as any)?.error || `HTTP ${res.status}`));
    }
    return (res.body as any).result;
  }

  switch (tool) {
    case "curio_capture_item": {
      if (args.isPrivateMemo) {
        const displayTitle =
          args.title ||
          String(args.content || "")
            .slice(0, 48)
            .split("\n")[0] ||
          "Private Memo";
        const autoTags = args.tags || ["memo", "private"];
        const embedding = await generateEmbedding(
          `${displayTitle} ${args.notes || ""} ${args.content}`
        );
        const [save] = await db
          .insert(userSaves)
          .values({
            userId: user.id,
            entityId: null,
            typePath: args.typePath || "/memo",
            isPrivateMemo: true,
            privateTitle: displayTitle,
            personalNotes: args.notes
              ? `${args.notes}\n\n${args.content}`
              : args.content,
            autoTags,
            privateEmbedding: embedding,
            enrichmentStatus: "LOCAL_ONLY",
            visibility: "PRIVATE",
          })
          .returning();

        return {
          success: true,
          saveId: save.id,
          title: displayTitle,
          typePath: "/memo",
          isPrivateMemo: true,
          status: "LOCAL_ONLY",
          message:
            "Saved strictly as a local private memo (zero external scraping).",
        };
      }

      const result = await ingestCapture(args.content, user);
      if (args.title || args.notes || args.typePath) {
        await db
          .update(userSaves)
          .set({
            ...(args.title ? { privateTitle: args.title } : {}),
            ...(args.notes ? { personalNotes: args.notes } : {}),
            ...(args.typePath ? { typePath: args.typePath } : {}),
            ...(args.tags ? { autoTags: args.tags } : {}),
          })
          .where(eq(userSaves.id, result.save.id));
      }

      return {
        success: true,
        saveId: result.save.id,
        entityId: result.entity?.id,
        title: args.title || result.entity?.title || result.save.privateTitle,
        typePath: args.typePath || result.save.typePath,
        canonicalUrl: result.entity?.canonicalUrl,
        status: result.status,
        isPrivateMemo: result.is_private_memo,
      };
    }

    case "curio_search_taste": {
      const limit = args.limit || 10;
      const { scopes, isConfigured } = getUserMcpScopes(user.id);
      const results = await hybridSearch({
        userId: user.id,
        query: args.query,
        limit: limit * 2,
        category: args.category,
      });

      const filtered = results
        .filter((item) => {
          if (item.isPrivateMemo) {
            return isConfigured
              ? scopes.privateMemos
              : Boolean(args.includePrivate);
          }
          const domain = resolveItemMcpDomain({
            typePath: item.typePath,
            coreType: item.coreType,
            isPrivateMemo: item.isPrivateMemo,
            tags: item.save?.autoTags,
            extendedAttributes: item.entity?.extendedAttributes,
          });
          return !domain || scopes[domain];
        })
        .slice(0, limit)
        .map((item) => ({
          saveId: item.saveId,
          title: item.title,
          typePath: item.typePath,
          coreType: item.coreType,
          summary: item.summary,
          heroImageUrl: item.heroImageUrl,
          score: Number(item.score.toFixed(3)),
          personalNotes: item.save?.personalNotes || undefined,
          tags: item.save?.autoTags || [],
        }));

      return {
        query: args.query,
        totalResults: filtered.length,
        items: filtered,
      };
    }

    case "curio_get_telemetry": {
      const telemetry = await getDatabaseTelemetry();
      const v2Counts = shouldUseV2(sqlite)
        ? getV2TelemetryCounts(sqlite)
        : undefined;
      if (!args.detailed) {
        return {
          storage: {
            dbSizeMb: telemetry.storage.dbSizeMb,
            walSizeMb: telemetry.storage.walSizeMb,
            journalMode: telemetry.storage.journalMode,
            integrity: telemetry.storage.integrityCheck,
          },
          counts: telemetry.counts,
          ...(v2Counts ? { v2Counts } : {}),
          cacheEfficiency: {
            hitRatePercent: `${telemetry.cache.cacheHitRatePercent}%`,
            hits: telemetry.cache.cacheHitCount,
            savedDollarsEst: `$${(telemetry.cache.cacheHitCount * 0.025).toFixed(2)}`,
          },
          ollama: telemetry.ollama,
        };
      }
      return v2Counts ? { ...telemetry, v2Counts } : telemetry;
    }

    case "curio_list_boards": {
      const { scopes } = getUserMcpScopes(user.id);
      let query = `
        SELECT 
          sl.id,
          sl.title,
          sl.slug,
          sl.description,
          sl.visibility,
          sl.is_paywalled as isPaywalled,
          sl.access_price_cents as accessPriceCents,
          sl.external_sync_target as externalSyncTarget,
          sl.created_at as createdAt,
          (SELECT COUNT(*) FROM list_items li WHERE li.list_id = sl.id) as itemCount
        FROM smart_lists sl
        WHERE sl.user_id = ?
      `;
      const params: unknown[] = [user.id];
      if (args.visibility === "PUBLIC") {
        query += ` AND sl.visibility = 'PUBLIC'`;
      } else if (args.visibility === "PRIVATE") {
        query += ` AND sl.visibility = 'PRIVATE'`;
      }
      query += ` ORDER BY sl.created_at DESC`;

      const allBoards = sqlite.prepare(query).all(...params) as Array<
        Record<string, unknown>
      >;
      const boards = allBoards.filter((b) => {
        const domain = resolveBoardMcpDomain(String(b.slug || ""));
        return !domain || scopes[domain];
      });

      return {
        visibilityFilter: args.visibility || "ALL",
        count: boards.length,
        boards,
      };
    }

    case "get_user_taste_graph":
      return handleInProcessGetUserTasteGraph(args);

    default:
      throw new Error(`Unsupported in-process test tool: ${tool}`);
  }
}

export async function handleInProcessGetUserTasteGraph(args: {
  limit?: number;
  includeClusters?: boolean;
  userId?: string;
}) {
  const user = args.userId
    ? { id: args.userId }
    : await getOrCreateDefaultUser();

  if (shouldUseV2(sqlite, user.id)) {
    const v2Graph = handleV2McpTasteGraph(sqlite, user.id, args);
    const clusters =
      args.includeClusters !== false
        ? await getPrecomputedClusters(user.id)
        : [];
    return {
      ...v2Graph,
      clusters,
    };
  }

  const saves = await db
    .select({
      save: userSaves,
      entity: globalEntities,
    })
    .from(userSaves)
    .leftJoin(globalEntities, eq(userSaves.entityId, globalEntities.id))
    .where(
      and(eq(userSaves.userId, user.id), eq(userSaves.isPrivateMemo, false))
    )
    .orderBy(desc(userSaves.createdAt))
    .limit(args.limit || 50);

  const publicSaveIds = new Set(saves.map((s) => s.save.id));
  const allConnections = await db
    .select()
    .from(entryConnections)
    .where(eq(entryConnections.userId, user.id));

  const publicConnections = allConnections.filter(
    (c) =>
      publicSaveIds.has(c.sourceSaveId) && publicSaveIds.has(c.targetSaveId)
  );

  let clusters: unknown[] = [];
  if (args.includeClusters !== false) {
    clusters = await getPrecomputedClusters(user.id);
  }

  const nodes = saves.map((s) => ({
    saveId: s.save.id,
    title: s.entity?.title || s.save.privateTitle || "Untitled",
    typePath: s.save.typePath || s.entity?.typePath || "/general",
    coreType: s.entity?.coreType || "PRODUCT",
    heroImageUrl: s.entity?.heroImageUrl || null,
    isPrivateMemo: s.save.isPrivateMemo,
  }));

  const edges = publicConnections.map((c) => ({
    connectionId: c.id,
    sourceSaveId: c.sourceSaveId,
    targetSaveId: c.targetSaveId,
    connectionType: c.connectionType,
    weight: c.weight,
  }));

  return {
    success: true,
    nodeCount: nodes.length,
    edgeCount: edges.length,
    nodes,
    edges,
    clusters,
  };
}
