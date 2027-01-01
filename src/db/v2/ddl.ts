import type Database from "better-sqlite3";
import { getGarmentMultilingualAliases } from "@/lib/search/v2-semantic-doc";

const V2_DDL_STATEMENTS = `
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
  taste_vector BLOB,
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
CREATE UNIQUE INDEX IF NOT EXISTS idx_user_sessions_token ON user_sessions(token);
CREATE INDEX IF NOT EXISTS idx_user_sessions_user_id ON user_sessions(user_id);

CREATE TABLE IF NOT EXISTS user_accounts (
  id TEXT PRIMARY KEY NOT NULL,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  provider TEXT NOT NULL,
  provider_account_id TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_user_accounts_user_id ON user_accounts(user_id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_user_accounts_provider_account ON user_accounts(provider, provider_account_id);

-- 1. Core Personal Vault Items
CREATE TABLE IF NOT EXISTS items (
  id TEXT PRIMARY KEY NOT NULL,
  owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN (
    'product','garment','outfit','book','film','music','game',
    'software','recipe','place','media_clip','kit','note',
    'creator','wine','artwork'
  )),
  subtype TEXT,
  silhouette TEXT NOT NULL DEFAULT 'product_card',
  title TEXT NOT NULL,
  subtitle TEXT,
  summary TEXT,
  brand_or_creator TEXT,
  model TEXT,
  year INTEGER,
  primary_domain TEXT,
  hero_image_url TEXT,
  canonical_url TEXT,
  aliases_json TEXT NOT NULL DEFAULT '[]',
  stance TEXT NOT NULL DEFAULT 'saved_ref' CHECK (stance IN (
    'owned','wishlist','saved_ref','retired','sold','archived','none'
  )),
  consumption_state TEXT CHECK (consumption_state IS NULL OR consumption_state IN (
    'idea','queued','in_progress','consumed','revisit'
  )),
  consumed_at TEXT,
  consumed_count INTEGER NOT NULL DEFAULT 0,
  owner_scope TEXT NOT NULL DEFAULT 'personal' CHECK (owner_scope IN (
    'personal','home','family','shared'
  )),
  rating REAL CHECK (rating IS NULL OR (rating >= 0 AND rating <= 10)),
  visibility TEXT NOT NULL DEFAULT 'PRIVATE' CHECK (visibility IN ('PRIVATE','UNLISTED','PUBLIC')),
  is_encrypted INTEGER NOT NULL DEFAULT 0 CHECK (is_encrypted IN (0, 1)),
  color TEXT,
  material TEXT,
  location_label TEXT,
  price_paid_cents INTEGER,
  price_paid_currency TEXT,
  acquired_at TEXT,
  warranty_until TEXT,
  personal_notes TEXT,
  facets_json TEXT NOT NULL DEFAULT '{}',
  private_state_json TEXT NOT NULL DEFAULT '{}',
  user_overrides_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  archived_at TEXT,
  CHECK (NOT (is_encrypted = 1 AND visibility != 'PRIVATE'))
);
CREATE INDEX IF NOT EXISTS idx_items_owner_active_kind_stance ON items(owner_id, archived_at, kind, stance);
CREATE INDEX IF NOT EXISTS idx_items_owner_domain ON items(owner_id, primary_domain) WHERE archived_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_items_owner_brand ON items(owner_id, brand_or_creator COLLATE NOCASE) WHERE archived_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_items_owner_created ON items(owner_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_items_owner_consumed ON items(owner_id, kind, consumed_at) WHERE consumed_at IS NOT NULL;

-- 2. Subtype Registry
CREATE TABLE IF NOT EXISTS subtype_definitions (
  kind TEXT NOT NULL,
  subtype_slug TEXT NOT NULL,
  owner_id TEXT REFERENCES users(id) ON DELETE CASCADE,
  label TEXT NOT NULL,
  default_silhouette TEXT NOT NULL,
  default_domain TEXT,
  spec_schema_json TEXT NOT NULL DEFAULT '{}',
  aliases_json TEXT NOT NULL DEFAULT '[]',
  is_system INTEGER NOT NULL DEFAULT 0 CHECK (is_system IN (0, 1)),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (kind, subtype_slug)
);

-- 3. Orthogonal Domains & Tags
CREATE TABLE IF NOT EXISTS item_domains (
  item_id TEXT NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  domain_slug TEXT NOT NULL,
  is_primary INTEGER NOT NULL DEFAULT 0 CHECK (is_primary IN (0, 1)),
  origin TEXT NOT NULL DEFAULT 'manual' CHECK (origin IN ('manual','synced','inferred')),
  confidence REAL NOT NULL DEFAULT 1.0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (item_id, domain_slug)
);
CREATE INDEX IF NOT EXISTS idx_item_domains_slug ON item_domains(domain_slug, item_id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_item_domains_one_primary ON item_domains(item_id) WHERE is_primary = 1;

CREATE TABLE IF NOT EXISTS item_tags (
  item_id TEXT NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  tag TEXT NOT NULL,
  origin TEXT NOT NULL DEFAULT 'manual' CHECK (origin IN ('manual','synced','inferred')),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (item_id, tag)
);
CREATE INDEX IF NOT EXISTS idx_item_tags_tag ON item_tags(tag COLLATE NOCASE, item_id);

-- 4. First-Class Typed Graph
CREATE TABLE IF NOT EXISTS relation_types (
  code TEXT PRIMARY KEY NOT NULL,
  category TEXT NOT NULL CHECK (category IN ('structural','wear','reference','editorial')),
  is_symmetric INTEGER NOT NULL CHECK (is_symmetric IN (0, 1)),
  forward_label TEXT NOT NULL,
  inverse_label TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS item_edges (
  id TEXT PRIMARY KEY NOT NULL,
  owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  from_item_id TEXT NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  to_item_id TEXT NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  relation_type TEXT NOT NULL REFERENCES relation_types(code),
  origin TEXT NOT NULL DEFAULT 'manual' CHECK (origin IN ('manual','synced','inferred')),
  source_system TEXT,
  confidence REAL NOT NULL DEFAULT 1.0,
  weight REAL NOT NULL DEFAULT 1.0,
  is_symmetric INTEGER NOT NULL DEFAULT 0 CHECK (is_symmetric IN (0, 1)),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','dismissed','suspended')),
  note TEXT,
  metadata_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  CHECK (from_item_id != to_item_id),
  CHECK (is_symmetric = 0 OR from_item_id < to_item_id),
  UNIQUE (from_item_id, to_item_id, relation_type)
);
CREATE INDEX IF NOT EXISTS idx_item_edges_to ON item_edges(to_item_id, status, relation_type);
CREATE INDEX IF NOT EXISTS idx_item_edges_owner_status ON item_edges(owner_id, status, relation_type);

-- 5. Collections / Boards
CREATE TABLE IF NOT EXISTS collections (
  id TEXT PRIMARY KEY NOT NULL,
  owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  parent_id TEXT REFERENCES collections(id) ON DELETE CASCADE,
  position_index INTEGER NOT NULL DEFAULT 0,
  title TEXT NOT NULL,
  slug TEXT NOT NULL,
  description TEXT,
  default_layout TEXT,
  is_pinned INTEGER NOT NULL DEFAULT 0 CHECK (is_pinned IN (0, 1)),
  visibility TEXT NOT NULL DEFAULT 'PRIVATE' CHECK (visibility IN ('PRIVATE','UNLISTED','PUBLIC')),
  is_paywalled INTEGER NOT NULL DEFAULT 0 CHECK (is_paywalled IN (0, 1)),
  access_price_cents INTEGER,
  external_sync_target TEXT NOT NULL DEFAULT 'NONE',
  query_spec_json TEXT,
  cached_item_count INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (owner_id, slug)
);
CREATE INDEX IF NOT EXISTS idx_collections_parent ON collections(owner_id, parent_id, position_index);

CREATE TABLE IF NOT EXISTS collection_items (
  id TEXT PRIMARY KEY NOT NULL,
  collection_id TEXT NOT NULL REFERENCES collections(id) ON DELETE CASCADE,
  item_id TEXT NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  membership_mode TEXT NOT NULL DEFAULT 'include' CHECK (membership_mode IN ('include','exclude')),
  position_index INTEGER NOT NULL DEFAULT 0,
  section_header TEXT,
  curator_note TEXT,
  is_pinned INTEGER NOT NULL DEFAULT 0 CHECK (is_pinned IN (0, 1)),
  added_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (collection_id, item_id)
);
CREATE INDEX IF NOT EXISTS idx_collection_items_order ON collection_items(collection_id, membership_mode, is_pinned DESC, position_index ASC);
CREATE INDEX IF NOT EXISTS idx_collection_items_item ON collection_items(item_id, membership_mode);

-- 6. Provenance, Unified Identifiers, Commerce & Sync State
CREATE TABLE IF NOT EXISTS item_observations (
  id TEXT PRIMARY KEY NOT NULL,
  owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  item_id TEXT NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  source_system TEXT NOT NULL,
  ingestion_channel TEXT NOT NULL DEFAULT 'sync',
  source_role TEXT NOT NULL CHECK (source_role IN (
    'authoritative_ownership','authoritative_wardrobe','authoritative_recipe',
    'consumption_log','reference_clip','enrichment','manual_record'
  )),
  external_id TEXT,
  source_url TEXT,
  source_url_hash TEXT,
  is_private_url INTEGER NOT NULL DEFAULT 0 CHECK (is_private_url IN (0, 1)),
  source_state_json TEXT NOT NULL DEFAULT '{}',
  raw_payload_json TEXT NOT NULL DEFAULT '{}',
  payload_hash TEXT,
  upstream_updated_at TEXT,
  first_seen_at TEXT NOT NULL DEFAULT (datetime('now')),
  last_synced_at TEXT NOT NULL DEFAULT (datetime('now')),
  deleted_upstream_at TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_obs_source_ext_id
  ON item_observations(owner_id, source_system, external_id)
  WHERE external_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS idx_obs_null_ext_public_url
  ON item_observations(owner_id, source_system, source_url_hash)
  WHERE external_id IS NULL AND source_url_hash IS NOT NULL AND is_private_url = 0;
CREATE INDEX IF NOT EXISTS idx_obs_item_active ON item_observations(item_id, deleted_upstream_at);
CREATE INDEX IF NOT EXISTS idx_obs_url_hash ON item_observations(source_url_hash) WHERE source_url_hash IS NOT NULL;

CREATE TABLE IF NOT EXISTS item_identifiers (
  id TEXT PRIMARY KEY NOT NULL,
  owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  item_id TEXT NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  namespace TEXT NOT NULL,
  value TEXT NOT NULL,
  is_work_unique INTEGER NOT NULL DEFAULT 1 CHECK (is_work_unique IN (0, 1)),
  confidence REAL NOT NULL DEFAULT 1.0,
  observation_id TEXT REFERENCES item_observations(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_ident_work_unique
  ON item_identifiers(owner_id, namespace, value)
  WHERE is_work_unique = 1;
CREATE INDEX IF NOT EXISTS idx_ident_lookup ON item_identifiers(owner_id, namespace, value);
CREATE INDEX IF NOT EXISTS idx_ident_item ON item_identifiers(item_id);

CREATE TABLE IF NOT EXISTS commerce_offers (
  id TEXT PRIMARY KEY NOT NULL,
  item_id TEXT NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  merchant_slug TEXT NOT NULL,
  merchant_name TEXT NOT NULL,
  offer_url TEXT NOT NULL,
  offer_url_hash TEXT NOT NULL,
  price_cents INTEGER,
  currency TEXT NOT NULL DEFAULT 'EUR',
  in_stock INTEGER NOT NULL DEFAULT 1 CHECK (in_stock IN (0, 1)),
  affiliate_template TEXT,
  is_preferred INTEGER NOT NULL DEFAULT 0 CHECK (is_preferred IN (0, 1)),
  verified_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (item_id, offer_url_hash)
);
CREATE INDEX IF NOT EXISTS idx_commerce_offers_item ON commerce_offers(item_id, is_preferred DESC);

CREATE TABLE IF NOT EXISTS commerce_price_history (
  id TEXT PRIMARY KEY NOT NULL,
  offer_id TEXT NOT NULL REFERENCES commerce_offers(id) ON DELETE CASCADE,
  item_id TEXT NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  price_cents INTEGER NOT NULL,
  currency TEXT NOT NULL DEFAULT 'EUR',
  in_stock INTEGER NOT NULL DEFAULT 1 CHECK (in_stock IN (0, 1)),
  recorded_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_commerce_price_hist_item ON commerce_price_history(item_id, recorded_at DESC);

CREATE TABLE IF NOT EXISTS sync_connectors (
  id TEXT PRIMARY KEY NOT NULL,
  owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  source_system TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'unconfigured' CHECK (status IN ('ok','expired','challenge','error','unconfigured')),
  account_handle TEXT,
  supports_full_snapshot_prune INTEGER NOT NULL DEFAULT 0 CHECK (supports_full_snapshot_prune IN (0, 1)),
  cursor_json TEXT NOT NULL DEFAULT '{}',
  last_synced_at TEXT,
  last_error TEXT,
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (owner_id, source_system)
);

CREATE TABLE IF NOT EXISTS merge_candidates (
  id TEXT PRIMARY KEY NOT NULL,
  owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  item_a_id TEXT REFERENCES items(id) ON DELETE CASCADE,
  item_b_id TEXT REFERENCES items(id) ON DELETE CASCADE,
  incoming_source_system TEXT,
  incoming_external_id TEXT,
  incoming_payload_json TEXT,
  match_reason TEXT NOT NULL,
  confidence REAL NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','merged','dismissed')),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  resolved_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_merge_candidates_pending ON merge_candidates(owner_id, status);

-- 7. Search, Embeddings & Deduplicated Jobs (is_encrypted=1 rows EXCLUDED from both)
CREATE VIRTUAL TABLE IF NOT EXISTS item_search_fts USING fts5(
  item_id UNINDEXED,
  title,
  brand_model,
  aliases,
  kind_domain,
  tags_collections,
  structured_facets,
  summary_notes,
  tokenize = 'unicode61 remove_diacritics 2'
);

CREATE TABLE IF NOT EXISTS item_embeddings (
  item_id TEXT PRIMARY KEY NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  model TEXT NOT NULL,
  dims INTEGER NOT NULL,
  content_hash TEXT NOT NULL,
  vector BLOB NOT NULL,
  embedded_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_item_embeddings_watermark ON item_embeddings(embedded_at);

CREATE TABLE IF NOT EXISTS background_jobs (
  id TEXT PRIMARY KEY NOT NULL,
  queue_name TEXT NOT NULL,
  dedupe_key TEXT,
  payload_json TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'QUEUED' CHECK (status IN ('QUEUED','PROCESSING','COMPLETED','FAILED')),
  attempts INTEGER NOT NULL DEFAULT 0,
  max_attempts INTEGER NOT NULL DEFAULT 3,
  last_error TEXT,
  scheduled_at TEXT NOT NULL DEFAULT (datetime('now')),
  locked_at TEXT,
  completed_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_jobs_active_dedupe
  ON background_jobs(queue_name, dedupe_key)
  WHERE dedupe_key IS NOT NULL AND status IN ('QUEUED','PROCESSING');
CREATE INDEX IF NOT EXISTS idx_jobs_queue_status ON background_jobs(queue_name, status, scheduled_at);

CREATE TABLE IF NOT EXISTS checkout_sessions (
  id TEXT PRIMARY KEY NOT NULL,
  board_id TEXT REFERENCES collections(id) ON DELETE SET NULL,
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
CREATE INDEX IF NOT EXISTS idx_checkout_sessions_curator ON checkout_sessions(curator_id);
CREATE INDEX IF NOT EXISTS idx_checkout_sessions_board ON checkout_sessions(board_id);
CREATE INDEX IF NOT EXISTS idx_checkout_sessions_expires ON checkout_sessions(expires_at);

CREATE TABLE IF NOT EXISTS audit_logs (
  id TEXT PRIMARY KEY NOT NULL,
  operator_user_id TEXT NOT NULL REFERENCES users(id),
  action TEXT NOT NULL,
  target_entity_id TEXT,
  metadata TEXT,
  ip_address TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_audit_logs_operator ON audit_logs(operator_user_id, created_at);
`;

export function applyV2Schema(db: Database.Database, options?: { isMemory?: boolean }): void {
  db.pragma("busy_timeout = 15000");
  if (!options?.isMemory) {
    db.pragma("journal_mode = WAL");
  }
  db.pragma("foreign_keys = ON");
  db.exec(V2_DDL_STATEMENTS);
  if (!db.readonly) {
    const cols = db.pragma("table_info(collections)") as Array<{ name: string }>;
    if (!cols.some((c) => c.name === "is_pinned")) {
      db.exec(`ALTER TABLE collections ADD COLUMN is_pinned INTEGER NOT NULL DEFAULT 0`);
    }
  }
}

const DOMAIN_SYNONYMS: Record<string, string[]> = {
  cycling: ["bike", "bicycle", "bicicleta", "bici", "ciclismo", "fahrrad", "gravel", "ebike"],
  coffee: ["espresso", "cafe", "kaffee", "pour over", "specialty coffee"],
  cooking: ["recipe", "receta", "cocina", "culinary", "kitchen"],
  wardrobe: ["clothing", "garment", "ropa", "outfit"],
  cinema: ["film", "movie", "pelicula", "peliculas", "cine"],
  reading: ["book", "libro", "libros", "novel", "reading"],
  home_office: ["desk", "workstation", "office", "monitor", "keyboard"],
  wine: ["wine", "vino", "cellar", "bodega", "vintage", "tasting"],
  design: ["furniture", "mueble", "lighting", "deco", "decor", "architecture", "interior"],
  art: ["artwork", "painting", "sculpture", "museum", "gallery", "cuadro"],
  gaming: ["game", "videogame", "videojuego", "console", "steam"],
  music: ["music", "album", "track", "song", "vinyl", "disco", "playlist"],
};

function safeJsonParse<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function compactAlnum(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]/g, "");
}

function extractFacetSearchText(facets: Record<string, unknown>): string {
  const parts: string[] = [];
  for (const [k, v] of Object.entries(facets)) {
    if (k === "cutoutUrl" || k === "localMediaPaths" || k === "steps") continue;
    if (typeof v === "string") {
      parts.push(v);
    } else if (Array.isArray(v)) {
      for (const entry of v) {
        if (typeof entry === "string") parts.push(entry);
        else if (entry && typeof entry === "object") {
          if ("name" in entry && typeof entry.name === "string") parts.push(entry.name);
          if ("title" in entry && typeof entry.title === "string") parts.push(entry.title);
        }
      }
    } else if (v && typeof v === "object") {
      for (const nested of Object.values(v)) {
        if (typeof nested === "string") parts.push(nested);
      }
    }
  }
  return parts.join(" ");
}

/**
 * Synchronize a single item into item_search_fts.
 * Encrypted (is_encrypted=1) or archived items are strictly removed/excluded.
 */
export function syncItemToFts(db: Database.Database, itemId: string): void {
  const row = db
    .prepare(
      `SELECT id, kind, subtype, title, subtitle, summary, brand_or_creator, model, year,
              primary_domain, aliases_json, color, material, location_label,
              personal_notes, facets_json, is_encrypted, archived_at
       FROM items WHERE id = ?`
    )
    .get(itemId) as
    | {
        id: string;
        kind: string;
        subtype: string | null;
        title: string;
        subtitle: string | null;
        summary: string | null;
        brand_or_creator: string | null;
        model: string | null;
        year: number | null;
        primary_domain: string | null;
        aliases_json: string;
        color: string | null;
        material: string | null;
        location_label: string | null;
        personal_notes: string | null;
        facets_json: string;
        is_encrypted: number;
        archived_at: string | null;
      }
    | undefined;

  db.prepare(`DELETE FROM item_search_fts WHERE item_id = ?`).run(itemId);

  if (!row || row.is_encrypted === 1 || row.archived_at !== null) {
    return;
  }

  const domains = (
    db.prepare(`SELECT domain_slug FROM item_domains WHERE item_id = ?`).all(itemId) as Array<{ domain_slug: string }>
  ).map((d) => d.domain_slug);
  if (row.primary_domain && !domains.includes(row.primary_domain)) {
    domains.unshift(row.primary_domain);
  }

  const tags = (
    db.prepare(`SELECT tag FROM item_tags WHERE item_id = ?`).all(itemId) as Array<{ tag: string }>
  ).map((t) => t.tag);

  const collectionTitles = (
    db
      .prepare(
        `SELECT c.title FROM collection_items ci
         JOIN collections c ON c.id = ci.collection_id
         WHERE ci.item_id = ? AND ci.membership_mode = 'include'`
      )
      .all(itemId) as Array<{ title: string }>
  ).map((c) => c.title);

  const identifiers = (
    db.prepare(`SELECT value FROM item_identifiers WHERE item_id = ?`).all(itemId) as Array<{ value: string }>
  ).map((x) => x.value);

  const aliases = safeJsonParse<string[]>(row.aliases_json, []);
  const domainAliases = domains.flatMap((d) => DOMAIN_SYNONYMS[d] ?? []);

  // Split German/hyphenated compounds in title/model for better lexical recall
  const compoundSplits = [row.title, row.model ?? "", row.brand_or_creator ?? ""]
    .join(" ")
    .split(/[-_/]+/)
    .filter((t) => t.length >= 2);
  const compactTokens = [row.model, row.brand_or_creator, ...identifiers]
    .filter((x): x is string => Boolean(x))
    .map(compactAlnum)
    .filter((x) => x.length >= 3);

  const facetsObj = safeJsonParse<Record<string, unknown>>(row.facets_json, {});
  const garmentAliases = row.kind === "garment" ? getGarmentMultilingualAliases(row.title, facetsObj) : [];

  const brandModelText = [row.brand_or_creator, row.model, ...identifiers, ...compactTokens]
    .filter(Boolean)
    .join(" ");
  const aliasesText = Array.from(new Set([...aliases, ...domainAliases, ...garmentAliases, ...compoundSplits])).join(" ");
  const kindDomainText = [row.kind, row.subtype?.replace(/_/g, " "), ...domains].filter(Boolean).join(" ");
  const tagsCollectionsText = [...tags, ...collectionTitles].join(" ");
  const structuredFacetsText = [
    row.year ? String(row.year) : "",
    row.color ?? "",
    row.material ?? "",
    row.location_label ?? "",
    extractFacetSearchText(facetsObj),
  ]
    .filter(Boolean)
    .join(" ");
  const summaryNotesText = [row.subtitle, row.summary, row.personal_notes].filter(Boolean).join(" ");

  db.prepare(
    `INSERT INTO item_search_fts (
      item_id, title, brand_model, aliases, kind_domain, tags_collections, structured_facets, summary_notes
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    row.id,
    row.title,
    brandModelText,
    aliasesText,
    kindDomainText,
    tagsCollectionsText,
    structuredFacetsText,
    summaryNotesText
  );
}

/**
 * Tokenize and escape user query for FTS5 MATCH so hyphens (e.g. "BSB-141")
 * never parse as boolean NOT operators.
 */
export function buildSafeFtsQuery(rawQuery: string): string | null {
  const cleaned = rawQuery
    .normalize("NFKC")
    .trim()
    .replace(/[^\p{L}\p{N}\s]+/gu, " ")
    .trim();
  if (!cleaned) return null;
  const tokens = cleaned
    .split(/\s+/)
    .map((t) => t.trim())
    .filter((t) => t.length > 0);
  if (tokens.length === 0) return null;

  const escaped = tokens.map((t) => {
    const safe = t.replace(/"/g, "");
    return safe.length >= 3 ? `"${safe}"*` : `"${safe}"`;
  });
  return escaped.join(" AND ");
}
