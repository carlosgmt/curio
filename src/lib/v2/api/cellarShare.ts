import { existsSync, lstatSync, readFileSync } from "fs";
import { join } from "path";
import type Database from "better-sqlite3";
import { handleGetCellarWine } from "./cellar";
import type { HandlerResponse } from "./items";

export interface ShareWineOptions {
  token?: string;
  tokenPath?: string;
  mintUrl?: string;
  fetchFn?: typeof fetch;
}

function readTokenFile(tokPath: string): string {
  try {
    if (!existsSync(tokPath) || lstatSync(tokPath).isSymbolicLink()) return "";
    return readFileSync(tokPath, "utf8").trim();
  } catch {
    return "";
  }
}

export async function handleShareCellarWine(
  db: Database.Database,
  userId: string,
  itemId: string,
  rawBody: unknown,
  opts?: ShareWineOptions,
): Promise<HandlerResponse> {
  const existing = handleGetCellarWine(db, userId, itemId);
  if (existing.status !== 200) {
    return existing;
  }

  const payload = (rawBody && typeof rawBody === "object" ? rawBody : {}) as {
    tier?: unknown;
    ttl_days?: unknown;
  };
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

  const ttl = payload.ttl_days === undefined ? null : payload.ttl_days;
  if (ttl !== null && (typeof ttl !== "number" || !Number.isFinite(ttl) || ttl <= 0 || ttl > 365)) {
    return { status: 400, body: { ok: false, error: "invalid_ttl" } };
  }

  const dataDir = process.env.CURIO_DATA_DIR || process.env.DATA_DIR || "/data";
  const token =
    (opts?.token ?? process.env.CURIO_SHARE_MINT_TOKEN ?? process.env.SHARE_MINT_TOKEN ?? "").trim() ||
    readTokenFile(opts?.tokenPath ?? join(dataDir, ".share-mint-token"));

  if (!token) {
    return { status: 503, body: { ok: false, error: "share_mint_token_missing" } };
  }

  const mintUrl =
    opts?.mintUrl ?? process.env.SHARE_MINT_URL ?? "http://host.docker.internal:8768/internal/shares/mint-home";
  const fetchFn = opts?.fetchFn ?? fetch;

  try {
    const res = await fetchFn(mintUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Share-Internal-Auth": token,
      },
      body: JSON.stringify({
        app: "cellar",
        ref: itemId,
        tier: "home",
        ttl_days: ttl,
      }),
    });
    const data = await res.json().catch(() => ({ ok: false, error: "invalid_upstream_response" }));
    return {
      status: res.status,
      body: (data && typeof data === "object" ? data : { ok: false }) as Record<string, unknown>,
    };
  } catch (err) {
    return {
      status: 502,
      body: { ok: false, error: "share_service_unreachable", detail: String(err) },
    };
  }
}
