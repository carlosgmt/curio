import type Database from "better-sqlite3";
import { applyV2Schema } from "@/db/v2/ddl";
import { seedV2Defaults } from "@/db/v2/seeds";

export function hasV2Tables(db: Database.Database): boolean {
  const row = db
    .prepare(`SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'items' LIMIT 1`)
    .get();
  return Boolean(row);
}

export function hasV1Tables(db: Database.Database): boolean {
  const row = db
    .prepare(`SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'user_saves' LIMIT 1`)
    .get();
  return Boolean(row);
}

/**
 * Returns true when queries should execute against the v2 schema.
 * Keeps dual-schema test/cutover safety until Phase 6 flips src/db/index.ts.
 */
export function shouldUseV2(db: Database.Database, ownerId?: string): boolean {
  if (!hasV2Tables(db)) return false;
  if (!hasV1Tables(db) || process.env.CURIO_SCHEMA_VERSION === "2") return true;

  if (ownerId) {
    const ownerRow = db
      .prepare(`SELECT 1 FROM items WHERE owner_id = ? LIMIT 1`)
      .get(ownerId);
    return Boolean(ownerRow);
  }
  const anyRow = db.prepare(`SELECT 1 FROM items LIMIT 1`).get();
  return Boolean(anyRow);
}

export function ensureV2SchemaIfEnabled(db: Database.Database): boolean {
  if (hasV2Tables(db)) return true;
  if (process.env.CURIO_SCHEMA_VERSION === "2") {
    applyV2Schema(db);
    seedV2Defaults(db);
    return true;
  }
  return false;
}
