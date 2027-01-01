import crypto from "crypto";
import type Database from "better-sqlite3";
import { NextRequest, NextResponse } from "next/server";
import { db, users, USER_CORE_COLUMNS } from "@/db";

export interface InternalAuthContext {
  caller: "instinct" | "chef";
  principal: string;
}

function timingSafeMatch(provided: string, expected: string): boolean {
  const a = crypto.createHash("sha256").update(provided, "utf8").digest();
  const b = crypto.createHash("sha256").update(expected, "utf8").digest();
  return crypto.timingSafeEqual(a, b);
}

export function verifyInternalCellarAuth(
  req: NextRequest | Request
): { ok: true; context: InternalAuthContext } | { ok: false; response: NextResponse } {
  const instinctToken = (process.env.INSTINCT_CURIO_INTERNAL_TOKEN || "").trim();
  const chefToken = (process.env.CHEF_CELLAR_INTERNAL_TOKEN || "").trim();

  if (!instinctToken && !chefToken) {
    return {
      ok: false,
      response: NextResponse.json({ error: "internal_auth_unconfigured" }, { status: 503 }),
    };
  }

  const provided =
    req.headers.get("x-instinct-internal-auth") ||
    req.headers.get("x-curio-cellar-auth") ||
    "";
  if (!provided) {
    return {
      ok: false,
      response: NextResponse.json({ error: "unauthorized" }, { status: 401 }),
    };
  }

  if (instinctToken && timingSafeMatch(provided, instinctToken)) {
    const rawPrincipal = (req.headers.get("x-instinct-principal") || "unknown")
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9_-]/g, "");
    return {
      ok: true,
      context: {
        caller: "instinct",
        principal: rawPrincipal || "unknown",
      },
    };
  }

  if (chefToken && timingSafeMatch(provided, chefToken)) {
    return {
      ok: true,
      context: {
        caller: "chef",
        principal: "chef",
      },
    };
  }

  return {
    ok: false,
    response: NextResponse.json({ error: "unauthorized" }, { status: 401 }),
  };
}

export function verifyInternalCurioAuth(
  req: NextRequest | Request
): { ok: true; context: InternalAuthContext } | { ok: false; response: NextResponse } {
  const instinctToken = (process.env.INSTINCT_CURIO_INTERNAL_TOKEN || "").trim();
  if (!instinctToken) {
    return {
      ok: false,
      response: NextResponse.json({ error: "internal_auth_unconfigured" }, { status: 503 }),
    };
  }

  const provided =
    req.headers.get("x-instinct-internal-auth") ||
    req.headers.get("x-curio-internal-auth") ||
    "";
  if (!provided || !timingSafeMatch(provided, instinctToken)) {
    return {
      ok: false,
      response: NextResponse.json({ error: "unauthorized" }, { status: 401 }),
    };
  }

  const rawPrincipal = (req.headers.get("x-instinct-principal") || "unknown")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, "");

  return {
    ok: true,
    context: {
      caller: "instinct",
      principal: rawPrincipal || "unknown",
    },
  };
}

export function resolvePrimaryCurioOwnerId(sqliteDb?: Database.Database): string | null {
  if (sqliteDb) {
    const row = sqliteDb
      .prepare(`SELECT id FROM users ORDER BY created_at ASC LIMIT 1`)
      .get() as { id: string } | undefined;
    return row?.id ?? null;
  }

  const [row] = db.select(USER_CORE_COLUMNS).from(users).limit(1).all();
  return row?.id ?? null;
}
