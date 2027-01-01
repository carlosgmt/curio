import crypto from "node:crypto";
import type Database from "better-sqlite3";
import { sqlite } from "@/db";
import {
  DEFAULT_MCP_SCOPES,
  MCP_DOMAIN_DEFS,
  resolveBoardMcpDomain,
  resolveItemMcpDomain,
  type McpDomainId,
  type McpDomainMeta,
  type McpScopeMap,
} from "./scopeDefs";

export {
  DEFAULT_MCP_SCOPES,
  MCP_DOMAIN_DEFS,
  resolveBoardMcpDomain,
  resolveItemMcpDomain,
  type McpDomainId,
  type McpDomainMeta,
  type McpScopeMap,
};

const readyDatabases = new WeakSet<Database.Database>();

function ensureMcpScopesTable(dbConn: Database.Database = sqlite) {
  if (readyDatabases.has(dbConn) || dbConn.readonly) return;
  dbConn.exec(`
    CREATE TABLE IF NOT EXISTS user_mcp_scopes (
      user_id TEXT PRIMARY KEY,
      scopes_json TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS user_mcp_audit (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      tool_name TEXT NOT NULL,
      domain_id TEXT,
      summary TEXT,
      created_at TEXT NOT NULL
    );
  `);
  readyDatabases.add(dbConn);
}

export interface McpAuditEvent {
  id: string;
  toolName: string;
  domainId: string | null;
  summary: string | null;
  createdAt: string;
}

export function getUserMcpScopes(
  userId: string,
  dbConn: Database.Database = sqlite
): {
  scopes: McpScopeMap;
  isConfigured: boolean;
  updatedAt: string | null;
} {
  ensureMcpScopesTable(dbConn);
  let row: { scopes_json: string; updated_at: string } | undefined;
  try {
    row = dbConn
      .prepare("SELECT scopes_json, updated_at FROM user_mcp_scopes WHERE user_id = ?")
      .get(userId) as { scopes_json: string; updated_at: string } | undefined;
  } catch {
    return { scopes: { ...DEFAULT_MCP_SCOPES }, isConfigured: false, updatedAt: null };
  }

  if (!row) {
    return { scopes: { ...DEFAULT_MCP_SCOPES }, isConfigured: false, updatedAt: null };
  }

  try {
    const parsed = JSON.parse(row.scopes_json) as Partial<McpScopeMap>;
    const merged: McpScopeMap = { ...DEFAULT_MCP_SCOPES };
    for (const def of MCP_DOMAIN_DEFS) {
      if (typeof parsed[def.id] === "boolean") {
        merged[def.id] = Boolean(parsed[def.id]);
      }
    }
    return { scopes: merged, isConfigured: true, updatedAt: row.updated_at || null };
  } catch {
    return {
      scopes: { ...DEFAULT_MCP_SCOPES },
      isConfigured: false,
      updatedAt: row.updated_at || null,
    };
  }
}

export function recordMcpAuditEvent(
  userId: string,
  event: { toolName: string; domainId?: string | null; summary?: string | null },
  dbConn: Database.Database = sqlite
): void {
  if (dbConn.readonly) return;
  ensureMcpScopesTable(dbConn);
  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  dbConn
    .prepare(
      `INSERT INTO user_mcp_audit (id, user_id, tool_name, domain_id, summary, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`
    )
    .run(
      id,
      userId,
      event.toolName,
      event.domainId ?? null,
      event.summary ?? null,
      now
    );

  // Retain latest 50 audit entries per user
  dbConn
    .prepare(
      `DELETE FROM user_mcp_audit
       WHERE user_id = ?
         AND id NOT IN (
           SELECT id FROM user_mcp_audit
           WHERE user_id = ?
           ORDER BY created_at DESC
           LIMIT 50
         )`
    )
    .run(userId, userId);
}

export function getRecentMcpAudit(
  userId: string,
  limit = 10,
  dbConn: Database.Database = sqlite
): McpAuditEvent[] {
  ensureMcpScopesTable(dbConn);
  const safeLimit = Math.max(1, Math.min(50, limit));
  try {
    return dbConn
      .prepare(
        `SELECT id, tool_name as toolName, domain_id as domainId, summary, created_at as createdAt
         FROM user_mcp_audit
         WHERE user_id = ?
         ORDER BY created_at DESC
         LIMIT ?`
      )
      .all(userId, safeLimit) as McpAuditEvent[];
  } catch {
    return [];
  }
}

export function setUserMcpScopes(
  userId: string,
  partial: Partial<Record<string, boolean>>,
  dbConn: Database.Database = sqlite
): McpScopeMap {
  ensureMcpScopesTable(dbConn);
  const current = getUserMcpScopes(userId, dbConn).scopes;
  const next: McpScopeMap = { ...current };
  const changedDomains: string[] = [];
  for (const def of MCP_DOMAIN_DEFS) {
    if (typeof partial[def.id] === "boolean" && next[def.id] !== Boolean(partial[def.id])) {
      next[def.id] = Boolean(partial[def.id]);
      changedDomains.push(`${def.id}=${next[def.id] ? "scoped" : "locked"}`);
    }
  }
  dbConn
    .prepare(
      `INSERT INTO user_mcp_scopes (user_id, scopes_json, updated_at)
       VALUES (?, ?, ?)
       ON CONFLICT(user_id) DO UPDATE SET
         scopes_json = excluded.scopes_json,
         updated_at = excluded.updated_at`
    )
    .run(userId, JSON.stringify(next), new Date().toISOString());

  if (changedDomains.length > 0) {
    recordMcpAuditEvent(
      userId,
      {
        toolName: "scope.update",
        domainId: changedDomains.length === 1 ? changedDomains[0].split("=")[0] : null,
        summary: changedDomains.join(", "),
      },
      dbConn
    );
  }

  return next;
}
