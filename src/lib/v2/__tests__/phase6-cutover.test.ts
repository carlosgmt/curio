import { describe, expect, test } from "bun:test";
import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { eq } from "drizzle-orm";
import { mkdtempSync, rmSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";
import * as schema from "@/db/schema";
import { users, USER_CORE_COLUMNS } from "@/db/schema";
import { applyV2Schema } from "@/db/v2/ddl";
import { seedV2Defaults } from "@/db/v2/seeds";
import { hasV1Tables, hasV2Tables, shouldUseV2 } from "@/db/v2/runtime";
import { finalizeV2Database } from "../../../../scripts/finalize_v2_db";

describe("Curio v2 Phase 6 Cutover Safety", () => {
  test("pure v2 schema omits v1 tables and google_sync_tokens, and Drizzle USER_CORE_COLUMNS queries cleanly", () => {
    const db = new Database(":memory:");
    applyV2Schema(db, { isMemory: true });
    seedV2Defaults(db);

    expect(hasV2Tables(db)).toBe(true);
    expect(hasV1Tables(db)).toBe(false);
    expect(shouldUseV2(db)).toBe(true);

    const userCols = db.pragma("table_info(users)") as Array<{ name: string }>;
    expect(userCols.some((c) => c.name === "google_sync_tokens")).toBe(false);

    db.prepare(
      `INSERT INTO users (id, email, username, display_name, is_admin) VALUES (?, ?, ?, ?, ?)`
    ).run("u-pure-v2", "v2@test.local", "v2user", "V2 User", 1);

    const orm = drizzle(db, { schema });
    const rows = orm.select(USER_CORE_COLUMNS).from(users).where(eq(users.id, "u-pure-v2")).all();
    expect(rows).toHaveLength(1);
    expect(rows[0].email).toBe("v2@test.local");
    expect(rows[0].username).toBe("v2user");
    expect(rows[0].isAdmin).toBe(true);
    db.close();
  });

  test("finalizeV2Database snapshots synthetic v1 DB, migrates to pure v2, infers edges, and passes integrity checks", async () => {
    const workDir = mkdtempSync(join(tmpdir(), "curio-p6-"));
    const srcPath = join(workDir, "v1-source.db");
    const tgtPath = join(workDir, "v2-target.db");

    try {
      const src = new Database(srcPath);
      src.exec(`
        CREATE TABLE users (
          id TEXT PRIMARY KEY NOT NULL,
          email TEXT NOT NULL UNIQUE,
          username TEXT NOT NULL UNIQUE,
          display_name TEXT,
          avatar_url TEXT,
          password_hash TEXT,
          onboarding_completed INTEGER NOT NULL DEFAULT 0,
          is_pro INTEGER NOT NULL DEFAULT 0,
          is_admin INTEGER NOT NULL DEFAULT 0,
          ai_credits_remaining INTEGER NOT NULL DEFAULT 25,
          ai_credits_reset_at TEXT,
          custom_domain TEXT,
          affiliate_tags TEXT,
          google_sync_tokens TEXT,
          taste_vector BLOB,
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        CREATE TABLE user_sessions (
          id TEXT PRIMARY KEY NOT NULL,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          token TEXT NOT NULL UNIQUE,
          expires_at TEXT NOT NULL,
          ip_address TEXT,
          user_agent TEXT,
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        CREATE TABLE user_accounts (
          id TEXT PRIMARY KEY NOT NULL,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          provider TEXT NOT NULL,
          provider_account_id TEXT NOT NULL,
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        CREATE TABLE curio_types (
          id TEXT PRIMARY KEY NOT NULL,
          parent_type_id TEXT,
          user_id TEXT REFERENCES users(id),
          name TEXT NOT NULL,
          type_path TEXT NOT NULL DEFAULT '',
          root_archetype TEXT NOT NULL DEFAULT 'PRODUCT',
          default_silhouette TEXT NOT NULL DEFAULT 'generic',
          identity_rules TEXT,
          json_schema TEXT NOT NULL,
          public_field_keys TEXT NOT NULL DEFAULT '[]',
          extraction_prompt TEXT,
          type_embedding BLOB,
          localized_aliases TEXT DEFAULT '{}',
          own_json_schema TEXT DEFAULT '{}',
          effective_json_schema TEXT DEFAULT '{}',
          ui_field_config TEXT DEFAULT '[]',
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        CREATE TABLE global_entities (
          id TEXT PRIMARY KEY NOT NULL,
          parent_entity_id TEXT,
          url_hash TEXT NOT NULL,
          entity_key TEXT NOT NULL UNIQUE,
          canonical_url TEXT NOT NULL,
          core_type TEXT NOT NULL,
          title TEXT NOT NULL,
          summary TEXT,
          hero_image_url TEXT,
          core_structured_data TEXT NOT NULL DEFAULT '{}',
          extended_attributes TEXT NOT NULL DEFAULT '{}',
          ucp_sku_id TEXT,
          price_cents INTEGER,
          currency TEXT DEFAULT 'USD',
          price_verified_at TEXT,
          canonical_external_id TEXT,
          identity_fingerprint TEXT,
          brand_or_creator TEXT,
          type_path TEXT,
          best_price_cents INTEGER,
          embedding BLOB,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        CREATE TABLE entity_sources (
          id TEXT PRIMARY KEY NOT NULL,
          entity_id TEXT NOT NULL REFERENCES global_entities(id) ON DELETE CASCADE,
          seller_name TEXT NOT NULL,
          source_url TEXT NOT NULL,
          url_hash TEXT NOT NULL,
          price_cents INTEGER,
          currency TEXT DEFAULT 'USD',
          affiliate_template TEXT,
          in_stock INTEGER NOT NULL DEFAULT 1,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        CREATE TABLE user_saves (
          id TEXT PRIMARY KEY NOT NULL,
          user_id TEXT NOT NULL REFERENCES users(id),
          entity_id TEXT REFERENCES global_entities(id),
          custom_type_id TEXT REFERENCES curio_types(id),
          type_id TEXT REFERENCES curio_types(id),
          type_path TEXT,
          preferred_source_id TEXT REFERENCES entity_sources(id),
          is_private_memo INTEGER NOT NULL DEFAULT 0,
          wishlist INTEGER NOT NULL DEFAULT 0,
          private_title TEXT,
          personal_notes TEXT,
          user_custom_values TEXT NOT NULL DEFAULT '{}',
          candidate_fallbacks TEXT NOT NULL DEFAULT '[]',
          auto_tags TEXT NOT NULL DEFAULT '[]',
          has_converted_purchase INTEGER NOT NULL DEFAULT 0,
          enrichment_status TEXT NOT NULL DEFAULT 'ENRICHED',
          visibility TEXT NOT NULL DEFAULT 'PRIVATE',
          private_embedding BLOB,
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        CREATE TABLE smart_lists (
          id TEXT PRIMARY KEY NOT NULL,
          user_id TEXT NOT NULL REFERENCES users(id),
          parent_id TEXT REFERENCES smart_lists(id) ON DELETE CASCADE,
          position_index INTEGER NOT NULL DEFAULT 0,
          title TEXT NOT NULL,
          slug TEXT NOT NULL,
          description TEXT,
          is_paywalled INTEGER NOT NULL DEFAULT 0,
          access_price_cents INTEGER,
          auto_rules TEXT,
          external_sync_target TEXT DEFAULT 'NONE',
          default_layout TEXT,
          visibility TEXT NOT NULL DEFAULT 'PRIVATE',
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        CREATE TABLE list_items (
          id TEXT PRIMARY KEY NOT NULL,
          list_id TEXT NOT NULL REFERENCES smart_lists(id),
          save_id TEXT NOT NULL REFERENCES user_saves(id),
          position_index INTEGER NOT NULL DEFAULT 0,
          section_header TEXT,
          curator_note TEXT,
          is_pinned INTEGER NOT NULL DEFAULT 0,
          added_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        CREATE TABLE entry_connections (
          id TEXT PRIMARY KEY NOT NULL,
          user_id TEXT NOT NULL REFERENCES users(id),
          source_save_id TEXT NOT NULL REFERENCES user_saves(id) ON DELETE CASCADE,
          target_save_id TEXT NOT NULL REFERENCES user_saves(id) ON DELETE CASCADE,
          connection_type TEXT NOT NULL,
          context_note TEXT,
          weight REAL NOT NULL DEFAULT 1.0,
          confidence REAL NOT NULL DEFAULT 1.0,
          is_bidirectional INTEGER NOT NULL DEFAULT 1,
          metadata TEXT DEFAULT '{}',
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        CREATE TABLE checkout_sessions (
          id TEXT PRIMARY KEY NOT NULL,
          board_id TEXT REFERENCES smart_lists(id),
          curator_id TEXT NOT NULL REFERENCES users(id),
          buyer_user_id TEXT REFERENCES users(id),
          total_cents INTEGER NOT NULL,
          currency TEXT NOT NULL DEFAULT 'USD',
          status TEXT NOT NULL DEFAULT 'READY',
          ucp_line_items TEXT NOT NULL,
          affiliate_items TEXT NOT NULL,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          expires_at TEXT NOT NULL
        );
        CREATE TABLE background_jobs (
          id TEXT PRIMARY KEY NOT NULL,
          queue_name TEXT NOT NULL,
          payload TEXT NOT NULL,
          status TEXT NOT NULL DEFAULT 'QUEUED',
          attempts INTEGER NOT NULL DEFAULT 0,
          max_attempts INTEGER NOT NULL DEFAULT 3,
          last_error TEXT,
          scheduled_at TEXT NOT NULL DEFAULT (datetime('now')),
          locked_at TEXT,
          completed_at TEXT,
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
      `);
      src.prepare(
        `INSERT INTO users (id, email, username, display_name, google_sync_tokens)
         VALUES ('u1', 'carlos@test.local', 'carlos', 'Carlos', '{"instagramUsername":"c"}')`
      ).run();
      src.prepare(
        `INSERT INTO global_entities (id, url_hash, entity_key, canonical_url, core_type, title, brand_or_creator, type_path)
         VALUES ('e1', 'h1', 'k1', 'https://cannondale.example/topstone', 'PRODUCT', 'Cannondale Topstone 1', 'Cannondale', '/product')`
      ).run();
      src.prepare(
        `INSERT INTO user_saves (id, user_id, entity_id, type_path, visibility)
         VALUES ('s1', 'u1', 'e1', '/product', 'PUBLIC')`
      ).run();
      src.prepare(
        `INSERT INTO smart_lists (id, user_id, title, slug, visibility)
         VALUES ('l1', 'u1', 'Cycling', 'cycling', 'PUBLIC')`
      ).run();
      src.prepare(
        `INSERT INTO list_items (id, list_id, save_id) VALUES ('li1', 'l1', 's1')`
      ).run();
      src.close();

      const report = await finalizeV2Database({
        sourcePath: srcPath,
        targetPath: tgtPath,
        skipEmbeddings: true,
      });

      expect(report.foreignKeyErrors).toBe(0);
      expect(report.integrityCheck.toLowerCase()).toBe("ok");
      expect(report.hasV1UserSaves).toBe(false);
      expect(report.hasUsersGoogleSyncTokens).toBe(false);
      expect(report.counts.users).toBe(1);
      expect(report.counts.items).toBe(1);
      expect(report.counts.collections).toBe(1);

      const v2 = new Database(tgtPath, { readonly: true });
      expect(hasV2Tables(v2)).toBe(true);
      expect(hasV1Tables(v2)).toBe(false);
      expect(shouldUseV2(v2, "u1")).toBe(true);

      const orm = drizzle(v2, { schema });
      const ormUsers = orm.select(USER_CORE_COLUMNS).from(users).all();
      expect(ormUsers).toHaveLength(1);
      expect(ormUsers[0].username).toBe("carlos");
      v2.close();
    } finally {
      rmSync(workDir, { recursive: true, force: true });
    }
  });
});
