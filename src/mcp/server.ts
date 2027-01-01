#!/usr/bin/env bun
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";

function resolveMcpEndpointUrl(): string {
  if (process.env.CURIO_MCP_API_URL?.trim()) {
    return process.env.CURIO_MCP_API_URL.trim();
  }
  const base = (
    process.env.CURIO_BASE_URL || "http://127.0.0.1:3000/curio"
  ).replace(/\/+$/, "");
  return `${base}/api/v1/internal/mcp`;
}

function resolveCurioSyncSecret(): string {
  if (process.env.CURIO_SYNC_SECRET?.trim()) {
    return process.env.CURIO_SYNC_SECRET.trim();
  }
  const candidates = [
    process.env.CURIO_SYNC_SECRET_PATH?.trim(),
    path.join(os.homedir(), "dockermounts", "curio", ".sync-secret"),
    "/data/.sync-secret",
  ].filter((p): p is string => Boolean(p));

  for (const filePath of candidates) {
    try {
      if (fs.existsSync(filePath) && !fs.lstatSync(filePath).isSymbolicLink()) {
        const val = fs.readFileSync(filePath, "utf8").trim();
        if (val) return val;
      }
    } catch {
      // Try next path
    }
  }
  return "";
}

export async function callCurioInternalMcp(
  tool: string,
  args: Record<string, unknown>,
  opts?: {
    endpointUrl?: string;
    syncSecret?: string;
    fetchFn?: typeof fetch;
    timeoutMs?: number;
  }
): Promise<unknown> {
  const useInProcessTestFallback =
    process.env.NODE_ENV === "test" &&
    !opts?.endpointUrl &&
    !opts?.fetchFn &&
    !process.env.CURIO_MCP_API_URL?.trim();

  if (useInProcessTestFallback) {
    const testModPath = "./inProcess" + "TestFallback";
    const mod = (await import(testModPath)) as {
      handleInProcessTestMcpCall: (
        t: string,
        a: Record<string, unknown>
      ) => Promise<unknown>;
    };
    return mod.handleInProcessTestMcpCall(tool, args);
  }

  const endpointUrl = opts?.endpointUrl ?? resolveMcpEndpointUrl();
  const syncSecret = opts?.syncSecret ?? resolveCurioSyncSecret();
  if (!syncSecret) {
    throw new Error(
      "Curio sync secret missing (expected ~/dockermounts/curio/.sync-secret or CURIO_SYNC_SECRET)"
    );
  }

  const fetchFn = opts?.fetchFn ?? fetch;
  const timeoutMs = opts?.timeoutMs ?? 25000;

  const res = await fetchFn(endpointUrl, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json",
      "X-Curio-Sync-Secret": syncSecret,
    },
    body: JSON.stringify({ tool, arguments: args }),
    signal: AbortSignal.timeout(timeoutMs),
  });

  const payload = (await res.json().catch(() => null)) as
    | { ok?: boolean; result?: unknown; error?: string }
    | null;

  if (!res.ok || !payload?.ok) {
    if (res.status === 404) {
      throw new Error(
        "Curio internal MCP HTTP 404 — redeploy curio container to activate /api/v1/internal/mcp"
      );
    }
    throw new Error(
      payload?.error || `Curio internal MCP HTTP ${res.status}`
    );
  }
  return payload.result;
}

export function createCurioMcpServer(opts?: {
  endpointUrl?: string;
  syncSecret?: string;
  fetchFn?: typeof fetch;
}) {
  const server = new McpServer({
    name: "curio",
    version: "2.1.0",
  });

  const invoke = async (label: string, tool: string, args: Record<string, unknown>) => {
    try {
      const result = await callCurioInternalMcp(tool, args, opts);
      return {
        content: [{ type: "text" as const, text: JSON.stringify(result, null, 2) }],
      };
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      return {
        content: [{ type: "text" as const, text: `Error ${label}: ${msg}` }],
        isError: true,
      };
    }
  };

  // Tool 1: curio_capture_item
  server.tool(
    "curio_capture_item",
    "Capture any URL, text snippet, book, film, product, place, or private note into Curio over its loopback HTTP boundary.",
    {
      content: z.string().describe("URL or raw text note to capture"),
      title: z.string().optional().describe("Title override"),
      typePath: z
        .string()
        .optional()
        .describe("Optional type path override, e.g. /media/film, /product/book, /place"),
      isPrivateMemo: z
        .boolean()
        .optional()
        .describe("Strictly isolate as a private memo (zero external scraping, local only)"),
      notes: z.string().optional().describe("Curator commentary or personal review"),
      tags: z.array(z.string()).optional().describe("List of tags to attach"),
    },
    async (args) => invoke("capturing item", "curio_capture_item", args)
  );

  // Tool 2: curio_search_taste
  server.tool(
    "curio_search_taste",
    "Perform hybrid semantic vector and lexical search across Curio respecting default-deny MCP scopes.",
    {
      query: z
        .string()
        .describe(
          "Natural language search query, e.g. 'cozy cafe', 'sci-fi books', 'japanese cinema'"
        ),
      limit: z.number().optional().default(10).describe("Maximum items to return"),
      category: z
        .string()
        .optional()
        .describe("Filter by typePath prefix, e.g. /product/book, /place, /media/film"),
      includePrivate: z
        .boolean()
        .optional()
        .default(false)
        .describe("Whether to include private memos when scoped"),
    },
    async (args) => invoke("searching taste graph", "curio_search_taste", args)
  );

  // Tool 3: curio_get_telemetry
  server.tool(
    "curio_get_telemetry",
    "Retrieve Curio Schema v2.1 item, edge, embedding, collection, and background job queue counts.",
    {
      detailed: z
        .boolean()
        .optional()
        .default(false)
        .describe("Return extended job queue telemetry"),
    },
    async (args) => invoke("fetching telemetry", "curio_get_telemetry", args)
  );

  // Tool 4: curio_list_boards
  server.tool(
    "curio_list_boards",
    "List curated collections and boards in Curio permitted by active MCP domain scopes.",
    {
      visibility: z
        .enum(["PUBLIC", "PRIVATE", "ALL"])
        .optional()
        .default("ALL")
        .describe("Filter boards by visibility"),
    },
    async (args) => invoke("listing boards", "curio_list_boards", args)
  );

  // Tool 5: get_user_taste_graph
  server.tool(
    "get_user_taste_graph",
    "Retrieve Curio taste graph nodes, synaptic connections, and domain clusters permitted by active MCP scopes.",
    {
      limit: z.number().optional().default(50).describe("Maximum number of nodes to return"),
      includeClusters: z
        .boolean()
        .optional()
        .default(true)
        .describe("Whether to include taste clusters"),
    },
    async (args) => invoke("retrieving taste graph", "get_user_taste_graph", args)
  );

  // Tool 6: curio_get_music_digest
  server.tool(
    "curio_get_music_digest",
    "Retrieve clean Spotify & YouTube Music listening digest (kids music excluded), discovery picks, and Zürich/CH concerts.",
    {
      period: z
        .enum(["4w", "6m", "all"])
        .optional()
        .default("4w")
        .describe("Listening window: 4w, 6m, or all"),
      includeDiscovery: z
        .boolean()
        .optional()
        .default(true)
        .describe("Include active discovery picks"),
      includeConcerts: z
        .boolean()
        .optional()
        .default(true)
        .describe("Include upcoming Zürich & Switzerland concerts"),
      limit: z
        .number()
        .int()
        .min(1)
        .max(50)
        .optional()
        .default(20)
        .describe("Max entries per section (1-50)"),
    },
    async (args) => invoke("retrieving music digest", "curio_get_music_digest", args)
  );

  return server;
}

export async function handleGetUserTasteGraph(args: {
  limit?: number;
  includeClusters?: boolean;
  userId?: string;
}) {
  if (process.env.NODE_ENV === "test" && !process.env.CURIO_MCP_API_URL?.trim()) {
    const testModPath = "./inProcess" + "TestFallback";
    const mod = (await import(testModPath)) as {
      handleInProcessGetUserTasteGraph: (a: typeof args) => Promise<{
        success: boolean;
        nodeCount: number;
        edgeCount: number;
        nodes: Array<{
          saveId: string;
          title: string;
          typePath: string;
          coreType: string;
          heroImageUrl: string | null;
          isPrivateMemo: boolean;
        }>;
        edges: Array<Record<string, unknown>>;
        clusters: Array<Record<string, unknown>>;
      }>;
    };
    return mod.handleInProcessGetUserTasteGraph(args);
  }
  return (await callCurioInternalMcp("get_user_taste_graph", args)) as {
    success: boolean;
    nodeCount: number;
    edgeCount: number;
    nodes: Array<{
      saveId: string;
      title: string;
      typePath: string;
      coreType: string;
      heroImageUrl: string | null;
      isPrivateMemo: boolean;
    }>;
    edges: Array<Record<string, unknown>>;
    clusters: Array<Record<string, unknown>>;
  };
}

export async function startMcpServer() {
  const server = createCurioMcpServer();
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

if (import.meta.main) {
  startMcpServer().catch((err) => {
    console.error("Curio MCP Server error:", err);
    process.exit(1);
  });
}
