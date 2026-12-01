import Database from "better-sqlite3";
import { rmSync } from "fs";
import { migrateV1ToV2, type MigrationStats } from "./migrate_v1_to_v2";
import { backfillAllEmbeddings, type EmbedBatchResult } from "../src/lib/v2/search/embedder";
import { inferEdgesForOwner, type InferEdgesResult } from "../src/lib/v2/edges/infer";

export interface FinalizeV2Options {
  sourcePath: string;
  targetPath: string;
  skipEmbeddings?: boolean;
}

export interface FinalizeV2Report {
  sourcePath: string;
  targetPath: string;
  migration: MigrationStats;
  embeddings: EmbedBatchResult | null;
  edgesByOwner: Record<string, InferEdgesResult>;
  counts: {
    users: number;
    items: number;
    collections: number;
    collectionItems: number;
    itemEdges: number;
    itemEmbeddings: number;
  };
  foreignKeyErrors: number;
  integrityCheck: string;
  hasV1UserSaves: boolean;
  hasUsersGoogleSyncTokens: boolean;
}

function removeDbFiles(dbPath: string): void {
  for (const suffix of ["", "-wal", "-shm"]) {
    try {
      rmSync(`${dbPath}${suffix}`, { force: true });
    } catch {
      // Ignore cleanup failures on missing files
    }
  }
}

export async function finalizeV2Database(opts: FinalizeV2Options): Promise<FinalizeV2Report> {
  const snapshotPath = `${opts.targetPath}.src-snapshot.db`;
  removeDbFiles(snapshotPath);
  removeDbFiles(opts.targetPath);

  try {
    const srcDb = new Database(opts.sourcePath, { readonly: true, timeout: 15000 });
    try {
      await srcDb.backup(snapshotPath);
    } finally {
      srcDb.close();
    }

    const migration = migrateV1ToV2(snapshotPath, opts.targetPath);

    const db = new Database(opts.targetPath, { timeout: 15000 });
    db.pragma("busy_timeout = 15000");
    db.pragma("foreign_keys = ON");

    try {
      const embeddings = opts.skipEmbeddings
        ? null
        : await backfillAllEmbeddings(db, { enrichCryptic: false });

      const ownerRows = db.prepare(`SELECT id FROM users ORDER BY created_at ASC`).all() as Array<{
        id: string;
      }>;
      const edgesByOwner: Record<string, InferEdgesResult> = {};
      for (const owner of ownerRows) {
        edgesByOwner[owner.id] = inferEdgesForOwner(db, owner.id);
      }

      db.pragma("wal_checkpoint(TRUNCATE)");

      const fkErrors = db.pragma("foreign_key_check") as Array<Record<string, unknown>>;
      if (fkErrors.length > 0) {
        throw new Error(
          `PRAGMA foreign_key_check failed with ${fkErrors.length} error(s): ${JSON.stringify(fkErrors.slice(0, 5))}`
        );
      }

      const integrityRows = db.pragma("integrity_check") as Array<{ integrity_check?: string }>;
      const integrityStatus = integrityRows[0]?.integrity_check ?? "unknown";
      if (integrityStatus.toLowerCase() !== "ok") {
        throw new Error(`PRAGMA integrity_check failed: ${JSON.stringify(integrityRows)}`);
      }

      const hasV1UserSaves = Boolean(
        db
          .prepare(`SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'user_saves' LIMIT 1`)
          .get()
      );
      if (hasV1UserSaves) {
        throw new Error("Target DB unexpectedly contains legacy table 'user_saves'");
      }

      const userCols = db.pragma("table_info(users)") as Array<{ name: string }>;
      const hasUsersGoogleSyncTokens = userCols.some((c) => c.name === "google_sync_tokens");
      if (hasUsersGoogleSyncTokens) {
        throw new Error("Target DB users table unexpectedly contains legacy column 'google_sync_tokens'");
      }

      const countOf = (table: string) =>
        (db.prepare(`SELECT COUNT(*) AS cnt FROM ${table}`).get() as { cnt: number }).cnt;

      return {
        sourcePath: opts.sourcePath,
        targetPath: opts.targetPath,
        migration,
        embeddings,
        edgesByOwner,
        counts: {
          users: countOf("users"),
          items: countOf("items"),
          collections: countOf("collections"),
          collectionItems: countOf("collection_items"),
          itemEdges: countOf("item_edges"),
          itemEmbeddings: countOf("item_embeddings"),
        },
        foreignKeyErrors: fkErrors.length,
        integrityCheck: integrityStatus,
        hasV1UserSaves,
        hasUsersGoogleSyncTokens,
      };
    } finally {
      db.close();
    }
  } finally {
    removeDbFiles(snapshotPath);
  }
}

if (import.meta.main) {
  const args = process.argv.slice(2);
  const srcIdx = args.indexOf("--source");
  const tgtIdx = args.indexOf("--target");
  const skipEmbeddings = args.includes("--skip-embeddings");

  if (srcIdx === -1 || tgtIdx === -1 || !args[srcIdx + 1] || !args[tgtIdx + 1]) {
    console.error(
      "Usage: bun run scripts/finalize_v2_db.ts --source <v1.db> --target <v2.db> [--skip-embeddings]"
    );
    process.exit(1);
  }

  const report = await finalizeV2Database({
    sourcePath: args[srcIdx + 1],
    targetPath: args[tgtIdx + 1],
    skipEmbeddings,
  });
  console.log(JSON.stringify(report, null, 2));
}
