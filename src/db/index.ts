import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { mkdirSync } from "fs";
import { dirname } from "path";
import * as schema from "./schema";
import { applyV2Schema } from "./v2/ddl";
import { seedV2Defaults } from "./v2/seeds";
import { hasV2Tables } from "./v2/runtime";

function getDatabasePath(): string {
  if (
    process.env.NEXT_PHASE === "phase-production-build" ||
    process.env.DATABASE_PATH === ":memory:"
  ) {
    return ":memory:";
  }
  if (process.env.DATABASE_PATH) {
    return process.env.DATABASE_PATH;
  }
  if (process.env.NODE_ENV === "test" || process.env.BUN_ENV === "test") {
    return "./data/curio-test.db";
  }
  return "./data/curio.db";
}

const DB_PATH = getDatabasePath();

if (DB_PATH !== ":memory:") {
  try {
    mkdirSync(dirname(DB_PATH), { recursive: true });
  } catch {
    // directory exists
  }
}

export const sqlite = new Database(DB_PATH, { timeout: 15000 });
sqlite.pragma("busy_timeout = 15000");
if (DB_PATH !== ":memory:") {
  sqlite.pragma("journal_mode = WAL");
}
sqlite.pragma("foreign_keys = ON");

const isV2Db = hasV2Tables(sqlite) || process.env.CURIO_SCHEMA_VERSION === "2";

if (isV2Db) {
  applyV2Schema(sqlite, { isMemory: DB_PATH === ":memory:" });
  seedV2Defaults(sqlite);
} else {
// Helper to safely add column if it doesn't already exist
function ensureColumn(table: string, column: string, columnDef: string) {
  const columns = sqlite.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
  if (!columns.some((c) => c.name === column)) {
    try {
      sqlite.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${columnDef}`);
    } catch (e) {
      console.warn(`Could not add column ${column} to ${table}:`, e);
    }
  }
}

// 1. Ensure core tables exist (base structures)
sqlite.exec(`
  CREATE TABLE IF NOT EXISTS users (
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
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS user_sessions (
    id TEXT PRIMARY KEY NOT NULL,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    token TEXT NOT NULL UNIQUE,
    expires_at TEXT NOT NULL,
    ip_address TEXT,
    user_agent TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS user_accounts (
    id TEXT PRIMARY KEY NOT NULL,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    provider TEXT NOT NULL,
    provider_account_id TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS curio_types (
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
    type_embedding TEXT,
    localized_aliases TEXT DEFAULT '{}',
    own_json_schema TEXT DEFAULT '{}',
    effective_json_schema TEXT DEFAULT '{}',
    ui_field_config TEXT DEFAULT '[]',
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS global_entities (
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
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS entity_sources (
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

  CREATE TABLE IF NOT EXISTS user_saves (
    id TEXT PRIMARY KEY NOT NULL,
    user_id TEXT NOT NULL REFERENCES users(id),
    entity_id TEXT REFERENCES global_entities(id),
    custom_type_id TEXT REFERENCES curio_types(id),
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
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS smart_lists (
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

  CREATE TABLE IF NOT EXISTS list_items (
    id TEXT PRIMARY KEY NOT NULL,
    list_id TEXT NOT NULL REFERENCES smart_lists(id),
    save_id TEXT NOT NULL REFERENCES user_saves(id),
    position_index INTEGER NOT NULL DEFAULT 0,
    section_header TEXT,
    curator_note TEXT,
    is_pinned INTEGER NOT NULL DEFAULT 0,
    added_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS entry_connections (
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

  CREATE TABLE IF NOT EXISTS checkout_sessions (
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

  CREATE TABLE IF NOT EXISTS entity_price_history (
    id TEXT PRIMARY KEY NOT NULL,
    entity_id TEXT NOT NULL REFERENCES global_entities(id),
    source_id TEXT REFERENCES entity_sources(id),
    seller_name TEXT NOT NULL,
    price_cents INTEGER NOT NULL,
    currency TEXT NOT NULL DEFAULT 'USD',
    in_stock INTEGER NOT NULL DEFAULT 1,
    recorded_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS background_jobs (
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

  CREATE TABLE IF NOT EXISTS audit_logs (
    id TEXT PRIMARY KEY NOT NULL,
    operator_user_id TEXT NOT NULL REFERENCES users(id),
    action TEXT NOT NULL,
    target_entity_id TEXT,
    metadata TEXT,
    ip_address TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
`);

// 2. Safe in-place schema migrations for existing SQLite databases (PRD v3.2 columns)
ensureColumn("users", "password_hash", "TEXT");
ensureColumn("users", "onboarding_completed", "INTEGER NOT NULL DEFAULT 0");
ensureColumn("users", "is_admin", "INTEGER NOT NULL DEFAULT 0");
ensureColumn("users", "taste_vector", "BLOB");

ensureColumn("curio_types", "parent_type_id", "TEXT");
ensureColumn("curio_types", "type_path", "TEXT NOT NULL DEFAULT ''");
ensureColumn("curio_types", "root_archetype", "TEXT NOT NULL DEFAULT 'PRODUCT'");
ensureColumn("curio_types", "default_silhouette", "TEXT NOT NULL DEFAULT 'generic'");
ensureColumn("curio_types", "identity_rules", "TEXT");
ensureColumn("curio_types", "type_embedding", "BLOB");
ensureColumn("curio_types", "localized_aliases", "TEXT DEFAULT '{}'");
ensureColumn("curio_types", "own_json_schema", "TEXT DEFAULT '{}'");
ensureColumn("curio_types", "effective_json_schema", "TEXT DEFAULT '{}'");
ensureColumn("curio_types", "ui_field_config", "TEXT DEFAULT '[]'");

ensureColumn("user_saves", "wishlist", "INTEGER NOT NULL DEFAULT 0");
ensureColumn("global_entities", "canonical_external_id", "TEXT");
ensureColumn("global_entities", "identity_fingerprint", "TEXT");
ensureColumn("global_entities", "brand_or_creator", "TEXT");
ensureColumn("global_entities", "type_path", "TEXT");
ensureColumn("global_entities", "best_price_cents", "INTEGER");
ensureColumn("global_entities", "embedding", "BLOB");

ensureColumn("user_saves", "type_id", "TEXT REFERENCES curio_types(id)");
ensureColumn("user_saves", "type_path", "TEXT");
ensureColumn("user_saves", "preferred_source_id", "TEXT REFERENCES entity_sources(id)");
ensureColumn("user_saves", "private_embedding", "BLOB");

ensureColumn("entry_connections", "weight", "REAL DEFAULT 1.0");
ensureColumn("entry_connections", "confidence", "REAL DEFAULT 1.0");
ensureColumn("entry_connections", "is_bidirectional", "INTEGER DEFAULT 1");
ensureColumn("entry_connections", "metadata", "TEXT DEFAULT '{}'");

ensureColumn("smart_lists", "parent_id", "TEXT REFERENCES smart_lists(id) ON DELETE CASCADE");
ensureColumn("smart_lists", "position_index", "INTEGER NOT NULL DEFAULT 0");
ensureColumn("smart_lists", "default_layout", "TEXT");

// Normalize legacy 'films' and 'music' board auto_rules to strict /media/* prefixes
try {
  sqlite.exec(`
    UPDATE smart_lists
    SET auto_rules = '{"typePathPrefix":"/media/film"}'
    WHERE slug = 'films'
      AND (auto_rules IS NULL OR auto_rules = '' OR auto_rules = '{"coreType":"MEDIA"}');

    UPDATE smart_lists
    SET auto_rules = '{"typePathPrefix":"/media/music"}'
    WHERE slug = 'music'
      AND (auto_rules IS NULL OR auto_rules = '' OR auto_rules = '{"coreType":"MEDIA"}');
  `);
} catch {
  // Non-fatal
}

// 3. Now create indexes safely on all tables/columns
sqlite.exec(`
  CREATE INDEX IF NOT EXISTS idx_user_sessions_user_id ON user_sessions (user_id);
  CREATE UNIQUE INDEX IF NOT EXISTS idx_user_sessions_token ON user_sessions (token);

  CREATE INDEX IF NOT EXISTS idx_user_accounts_user_id ON user_accounts (user_id);
  CREATE UNIQUE INDEX IF NOT EXISTS idx_user_accounts_provider_account ON user_accounts (provider, provider_account_id);

  CREATE INDEX IF NOT EXISTS idx_curio_types_path ON curio_types (type_path);
  CREATE INDEX IF NOT EXISTS idx_curio_types_parent ON curio_types (parent_type_id);

  CREATE INDEX IF NOT EXISTS idx_global_entities_url_hash ON global_entities (url_hash);
  CREATE INDEX IF NOT EXISTS idx_global_entities_parent_id ON global_entities (parent_entity_id);
  CREATE INDEX IF NOT EXISTS idx_global_entities_price_cents ON global_entities (price_cents);
  CREATE INDEX IF NOT EXISTS idx_global_entities_canonical_ext ON global_entities (canonical_external_id);
  CREATE INDEX IF NOT EXISTS idx_global_entities_type_path ON global_entities (type_path);
  CREATE INDEX IF NOT EXISTS idx_global_entities_title ON global_entities (title);

  CREATE INDEX IF NOT EXISTS idx_entity_sources_entity_id ON entity_sources (entity_id);
  CREATE INDEX IF NOT EXISTS idx_entity_sources_url_hash ON entity_sources (url_hash);

  CREATE INDEX IF NOT EXISTS idx_user_saves_user_id ON user_saves (user_id);
  CREATE INDEX IF NOT EXISTS idx_user_saves_entity_id ON user_saves (entity_id);
  CREATE INDEX IF NOT EXISTS idx_user_saves_type_path ON user_saves (type_path);
  CREATE INDEX IF NOT EXISTS idx_user_saves_private_title ON user_saves (private_title);

  CREATE INDEX IF NOT EXISTS idx_smart_lists_parent ON smart_lists (parent_id, position_index);
  CREATE INDEX IF NOT EXISTS idx_smart_lists_user ON smart_lists (user_id);

  CREATE INDEX IF NOT EXISTS idx_list_items_list_order ON list_items (list_id, position_index);

  CREATE INDEX IF NOT EXISTS idx_entry_connections_user ON entry_connections (user_id);
  CREATE INDEX IF NOT EXISTS idx_entry_connections_pair ON entry_connections (source_save_id, target_save_id);

  CREATE INDEX IF NOT EXISTS idx_checkout_sessions_curator ON checkout_sessions (curator_id);
  CREATE INDEX IF NOT EXISTS idx_checkout_sessions_board ON checkout_sessions (board_id);
  CREATE INDEX IF NOT EXISTS idx_checkout_sessions_expires ON checkout_sessions (expires_at);

  CREATE INDEX IF NOT EXISTS idx_price_history_entity ON entity_price_history (entity_id, recorded_at);

  CREATE INDEX IF NOT EXISTS idx_jobs_queue_status ON background_jobs (queue_name, status, scheduled_at);

  CREATE INDEX IF NOT EXISTS idx_audit_logs_operator ON audit_logs (operator_user_id, created_at);
`);
}

export const db = drizzle(sqlite, { schema });
export * from "./schema";
