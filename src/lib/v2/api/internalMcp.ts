import type Database from "better-sqlite3";
import { getUserMcpScopes, recordMcpAuditEvent } from "@/lib/mcp/scopes";
import {
  handleV2GraphClusters,
  handleV2SystemTelemetry,
} from "@/lib/v2/api/graphExport";
import { resolvePrimaryCurioOwnerId } from "@/lib/v2/api/internalAuth";
import type { HandlerResponse } from "@/lib/v2/api/items";
import {
  handleV2McpCapture,
  handleV2McpListBoards,
  handleV2McpMusicDigest,
  handleV2McpSearch,
  handleV2McpTasteGraph,
  resolveV2ItemMcpDomain,
} from "@/lib/v2/mcp/handlers";
import type { OllamaEmbedClient } from "@/lib/v2/search/ollama";

export const SUPPORTED_INTERNAL_MCP_TOOLS = [
  "curio_capture_item",
  "curio_search_taste",
  "curio_get_telemetry",
  "curio_list_boards",
  "get_user_taste_graph",
  "curio_get_music_digest",
] as const;
export type InternalMcpToolName = (typeof SUPPORTED_INTERNAL_MCP_TOOLS)[number];

export async function handleV2InternalMcpDispatch(
  db: Database.Database,
  rawBody: unknown,
  opts?: {
    ownerId?: string;
    embedClient?: OllamaEmbedClient;
  }
): Promise<HandlerResponse> {
  const body = (rawBody && typeof rawBody === "object" ? rawBody : {}) as {
    tool?: unknown;
    arguments?: unknown;
  };

  const tool = typeof body.tool === "string" ? body.tool.trim() : "";
  if (!(SUPPORTED_INTERNAL_MCP_TOOLS as readonly string[]).includes(tool)) {
    return {
      status: 400,
      body: { ok: false, error: `Unknown MCP tool: ${tool || "(empty)"}` },
    };
  }

  const ownerId = opts?.ownerId ?? resolvePrimaryCurioOwnerId(db);
  if (!ownerId) {
    return {
      status: 503,
      body: { ok: false, error: "primary_owner_not_initialized" },
    };
  }

  const args =
    body.arguments && typeof body.arguments === "object" && !Array.isArray(body.arguments)
      ? (body.arguments as Record<string, any>)
      : {};

  const { scopes } = getUserMcpScopes(ownerId, db);

  switch (tool as InternalMcpToolName) {
    case "curio_capture_item": {
      const content = typeof args.content === "string" ? args.content : "";
      if (!content.trim()) {
        return { status: 400, body: { ok: false, error: "content is required" } };
      }
      const result = await handleV2McpCapture(db, ownerId, {
        content,
        title: typeof args.title === "string" ? args.title : undefined,
        typePath: typeof args.typePath === "string" ? args.typePath : undefined,
        isPrivateMemo: Boolean(args.isPrivateMemo),
        notes: typeof args.notes === "string" ? args.notes : undefined,
        tags: Array.isArray(args.tags)
          ? args.tags.filter((t): t is string => typeof t === "string")
          : undefined,
      });
      const domainId = resolveV2ItemMcpDomain({
        kind: result.kind,
        isEncrypted: result.isPrivateMemo,
      });
      recordMcpAuditEvent(
        ownerId,
        {
          toolName: tool,
          domainId,
          summary: result.isPrivateMemo
            ? "Captured private memo"
            : `Captured "${String(result.title).slice(0, 60)}"`,
        },
        db
      );
      return { status: 200, body: { ok: true, result } };
    }

    case "curio_search_taste": {
      const query = typeof args.query === "string" ? args.query : "";
      const result = await handleV2McpSearch(
        db,
        ownerId,
        {
          query,
          limit: typeof args.limit === "number" ? args.limit : 10,
          category: typeof args.category === "string" ? args.category : undefined,
          includePrivate: Boolean(args.includePrivate),
        },
        { scopes, client: opts?.embedClient }
      );
      recordMcpAuditEvent(
        ownerId,
        {
          toolName: tool,
          domainId: null,
          summary: `q="${query.slice(0, 48)}" -> ${result.totalResults} hits`,
        },
        db
      );
      return { status: 200, body: { ok: true, result } };
    }

    case "curio_get_telemetry": {
      const telemetry = handleV2SystemTelemetry(db);
      const queuedJobs =
        (
          db
            .prepare(`SELECT count(*) AS c FROM background_jobs WHERE status = 'QUEUED'`)
            .get() as { c: number } | undefined
        )?.c ?? 0;
      const result = {
        ...telemetry,
        detailed: Boolean(args.detailed),
        queuedJobs,
      };
      recordMcpAuditEvent(
        ownerId,
        {
          toolName: tool,
          domainId: null,
          summary: `${telemetry.counts.items} items · ${telemetry.counts.embeddings} embeddings`,
        },
        db
      );
      return { status: 200, body: { ok: true, result } };
    }

    case "curio_list_boards": {
      const visibility =
        args.visibility === "PUBLIC" || args.visibility === "PRIVATE"
          ? args.visibility
          : "ALL";
      const result = handleV2McpListBoards(db, ownerId, { visibility }, scopes);
      recordMcpAuditEvent(
        ownerId,
        {
          toolName: tool,
          domainId: null,
          summary: `visibility=${visibility} -> ${result.count} boards`,
        },
        db
      );
      return { status: 200, body: { ok: true, result } };
    }

    case "get_user_taste_graph": {
      const includeClusters = args.includeClusters !== false;
      const graph = handleV2McpTasteGraph(
        db,
        ownerId,
        {
          limit: typeof args.limit === "number" ? args.limit : 50,
          includeClusters,
        },
        scopes
      );
      // Merge scoped cluster metadata via handleV2GraphClusters intersected with allowed nodes
      if (includeClusters && graph.clusters.length === 0 && graph.nodeCount > 0) {
        const rawClusters = handleV2GraphClusters(db, ownerId);
        const allowedIds = new Set(graph.nodes.map((n) => n.itemId));
        graph.clusters = rawClusters.clusters
          .map((c) => {
            const filtered = c.saveIds.filter((id) => allowedIds.has(id));
            return { ...c, itemCount: filtered.length, saveIds: filtered };
          })
          .filter((c) => c.itemCount > 0);
      }
      recordMcpAuditEvent(
        ownerId,
        {
          toolName: tool,
          domainId: null,
          summary: `${graph.nodeCount} nodes · ${graph.edgeCount} edges · ${graph.clusters.length} clusters`,
        },
        db
      );
      return { status: 200, body: { ok: true, result: graph } };
    }

    case "curio_get_music_digest": {
      const period =
        args.period === "6m" || args.period === "all" ? args.period : "4w";
      const result = handleV2McpMusicDigest(
        db,
        ownerId,
        {
          period,
          includeDiscovery: args.includeDiscovery !== false,
          includeConcerts: args.includeConcerts !== false,
          limit: typeof args.limit === "number" ? args.limit : 20,
        },
        scopes
      );
      recordMcpAuditEvent(
        ownerId,
        {
          toolName: tool,
          domainId: "music",
          summary: result.locked
            ? `Blocked (music scope locked)`
            : `period=${period}`,
        },
        db
      );
      return { status: 200, body: { ok: true, result } };
    }
  }
}
