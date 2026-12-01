import {
  sqliteTable,
  text,
  integer,
  real,
  index,
  uniqueIndex,
  primaryKey,
  customType,
} from "drizzle-orm/sqlite-core";
import { sql } from "drizzle-orm";

const float32Blob = customType<{ data: Float32Array | number[]; config: { dimensions?: number } }>({
  dataType() {
    return "BLOB";
  },
  fromDriver(value: unknown): Float32Array {
    if (!value) return new Float32Array(0);
    if (Buffer.isBuffer(value) || value instanceof Uint8Array) {
      return new Float32Array(
        value.buffer,
        value.byteOffset,
        Math.floor(value.byteLength / Float32Array.BYTES_PER_ELEMENT)
      );
    }
    if (value instanceof ArrayBuffer) {
      return new Float32Array(value);
    }
    return new Float32Array(0);
  },
  toDriver(value: Float32Array | number[]) {
    if (value instanceof Float32Array) {
      return Buffer.from(value.buffer, value.byteOffset, value.byteLength);
    }
    return Buffer.from(new Float32Array(value).buffer);
  },
});

// Retained auth/ops tables (users drops google_sync_tokens -> moved to sync_connectors)
export const users = sqliteTable("users", {
  id: text("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  email: text("email").notNull().unique(),
  username: text("username").notNull().unique(),
  displayName: text("display_name"),
  avatarUrl: text("avatar_url"),
  passwordHash: text("password_hash"),
  onboardingCompleted: integer("onboarding_completed", { mode: "boolean" }).default(false).notNull(),
  isPro: integer("is_pro", { mode: "boolean" }).default(false).notNull(),
  isAdmin: integer("is_admin", { mode: "boolean" }).default(false).notNull(),
  aiCreditsRemaining: integer("ai_credits_remaining").default(25).notNull(),
  aiCreditsResetAt: text("ai_credits_reset_at"),
  customDomain: text("custom_domain"),
  affiliateTags: text("affiliate_tags", { mode: "json" }).$type<Record<string, string>>(),
  tasteVector: float32Blob("taste_vector"),
  createdAt: text("created_at").notNull().default(sql`(datetime('now'))`),
});

export const userSessions = sqliteTable(
  "user_sessions",
  {
    id: text("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
    userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    token: text("token").notNull().unique(),
    expiresAt: text("expires_at").notNull(),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    createdAt: text("created_at").notNull().default(sql`(datetime('now'))`),
  },
  (table) => [
    uniqueIndex("idx_user_sessions_token").on(table.token),
    index("idx_user_sessions_user_id").on(table.userId),
  ]
);

export const userAccounts = sqliteTable(
  "user_accounts",
  {
    id: text("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
    userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    provider: text("provider").notNull(),
    providerAccountId: text("provider_account_id").notNull(),
    createdAt: text("created_at").notNull().default(sql`(datetime('now'))`),
  },
  (table) => [
    index("idx_user_accounts_user_id").on(table.userId),
    uniqueIndex("idx_user_accounts_provider_account").on(table.provider, table.providerAccountId),
  ]
);

// 1. Core Personal Vault Items
export const items = sqliteTable(
  "items",
  {
    id: text("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
    ownerId: text("owner_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    kind: text("kind").notNull(),
    subtype: text("subtype"),
    silhouette: text("silhouette").notNull().default("product_card"),
    title: text("title").notNull(),
    subtitle: text("subtitle"),
    summary: text("summary"),
    brandOrCreator: text("brand_or_creator"),
    model: text("model"),
    year: integer("year"),
    primaryDomain: text("primary_domain"),
    heroImageUrl: text("hero_image_url"),
    canonicalUrl: text("canonical_url"),
    aliasesJson: text("aliases_json", { mode: "json" }).$type<string[]>().notNull().default([]),
    stance: text("stance").notNull().default("saved_ref"),
    consumptionState: text("consumption_state"),
    consumedAt: text("consumed_at"),
    consumedCount: integer("consumed_count").notNull().default(0),
    ownerScope: text("owner_scope").notNull().default("personal"),
    rating: real("rating"),
    visibility: text("visibility").notNull().default("PRIVATE"),
    isEncrypted: integer("is_encrypted", { mode: "boolean" }).notNull().default(false),
    color: text("color"),
    material: text("material"),
    locationLabel: text("location_label"),
    pricePaidCents: integer("price_paid_cents"),
    pricePaidCurrency: text("price_paid_currency"),
    acquiredAt: text("acquired_at"),
    warrantyUntil: text("warranty_until"),
    personalNotes: text("personal_notes"),
    facetsJson: text("facets_json", { mode: "json" }).$type<Record<string, unknown>>().notNull().default({}),
    privateStateJson: text("private_state_json", { mode: "json" }).$type<Record<string, unknown>>().notNull().default({}),
    userOverridesJson: text("user_overrides_json", { mode: "json" }).$type<Record<string, unknown>>().notNull().default({}),
    createdAt: text("created_at").notNull().default(sql`(datetime('now'))`),
    updatedAt: text("updated_at").notNull().default(sql`(datetime('now'))`),
    archivedAt: text("archived_at"),
  },
  (table) => [
    index("idx_items_owner_active_kind_stance").on(table.ownerId, table.archivedAt, table.kind, table.stance),
    index("idx_items_owner_domain").on(table.ownerId, table.primaryDomain),
    index("idx_items_owner_brand").on(table.ownerId, table.brandOrCreator),
    index("idx_items_owner_created").on(table.ownerId, table.createdAt),
    index("idx_items_owner_consumed").on(table.ownerId, table.kind, table.consumedAt),
  ]
);

// 2. Subtype Registry
export const subtypeDefinitions = sqliteTable(
  "subtype_definitions",
  {
    kind: text("kind").notNull(),
    subtypeSlug: text("subtype_slug").notNull(),
    ownerId: text("owner_id").references(() => users.id, { onDelete: "cascade" }),
    label: text("label").notNull(),
    defaultSilhouette: text("default_silhouette").notNull(),
    defaultDomain: text("default_domain"),
    specSchemaJson: text("spec_schema_json", { mode: "json" }).$type<Record<string, unknown>>().notNull().default({}),
    aliasesJson: text("aliases_json", { mode: "json" }).$type<string[]>().notNull().default([]),
    isSystem: integer("is_system", { mode: "boolean" }).notNull().default(false),
    createdAt: text("created_at").notNull().default(sql`(datetime('now'))`),
  },
  (table) => [primaryKey({ columns: [table.kind, table.subtypeSlug] })]
);

// 3. Orthogonal Domains & Tags
export const itemDomains = sqliteTable(
  "item_domains",
  {
    itemId: text("item_id").notNull().references(() => items.id, { onDelete: "cascade" }),
    domainSlug: text("domain_slug").notNull(),
    isPrimary: integer("is_primary", { mode: "boolean" }).notNull().default(false),
    origin: text("origin").notNull().default("manual"),
    confidence: real("confidence").notNull().default(1.0),
    createdAt: text("created_at").notNull().default(sql`(datetime('now'))`),
  },
  (table) => [
    primaryKey({ columns: [table.itemId, table.domainSlug] }),
    index("idx_item_domains_slug").on(table.domainSlug, table.itemId),
  ]
);

export const itemTags = sqliteTable(
  "item_tags",
  {
    itemId: text("item_id").notNull().references(() => items.id, { onDelete: "cascade" }),
    tag: text("tag").notNull(),
    origin: text("origin").notNull().default("manual"),
    createdAt: text("created_at").notNull().default(sql`(datetime('now'))`),
  },
  (table) => [
    primaryKey({ columns: [table.itemId, table.tag] }),
    index("idx_item_tags_tag").on(table.tag, table.itemId),
  ]
);

// 4. First-Class Typed Graph
export const relationTypes = sqliteTable("relation_types", {
  code: text("code").primaryKey().notNull(),
  category: text("category").notNull(),
  isSymmetric: integer("is_symmetric", { mode: "boolean" }).notNull(),
  forwardLabel: text("forward_label").notNull(),
  inverseLabel: text("inverse_label").notNull(),
});

export const itemEdges = sqliteTable(
  "item_edges",
  {
    id: text("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
    ownerId: text("owner_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    fromItemId: text("from_item_id").notNull().references(() => items.id, { onDelete: "cascade" }),
    toItemId: text("to_item_id").notNull().references(() => items.id, { onDelete: "cascade" }),
    relationType: text("relation_type").notNull().references(() => relationTypes.code),
    origin: text("origin").notNull().default("manual"),
    sourceSystem: text("source_system"),
    confidence: real("confidence").notNull().default(1.0),
    weight: real("weight").notNull().default(1.0),
    isSymmetric: integer("is_symmetric", { mode: "boolean" }).notNull().default(false),
    status: text("status").notNull().default("active"),
    note: text("note"),
    metadataJson: text("metadata_json", { mode: "json" }).$type<Record<string, unknown>>().notNull().default({}),
    createdAt: text("created_at").notNull().default(sql`(datetime('now'))`),
    updatedAt: text("updated_at").notNull().default(sql`(datetime('now'))`),
  },
  (table) => [
    uniqueIndex("idx_item_edges_unique_triple").on(table.fromItemId, table.toItemId, table.relationType),
    index("idx_item_edges_to").on(table.toItemId, table.status, table.relationType),
    index("idx_item_edges_owner_status").on(table.ownerId, table.status, table.relationType),
  ]
);

// 5. Collections / Boards
export const collections = sqliteTable(
  "collections",
  {
    id: text("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
    ownerId: text("owner_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    parentId: text("parent_id").references((): any => collections.id, { onDelete: "cascade" }),
    positionIndex: integer("position_index").notNull().default(0),
    title: text("title").notNull(),
    slug: text("slug").notNull(),
    description: text("description"),
    defaultLayout: text("default_layout"),
    visibility: text("visibility").notNull().default("PRIVATE"),
    isPaywalled: integer("is_paywalled", { mode: "boolean" }).notNull().default(false),
    accessPriceCents: integer("access_price_cents"),
    externalSyncTarget: text("external_sync_target").notNull().default("NONE"),
    querySpecJson: text("query_spec_json", { mode: "json" }).$type<Record<string, unknown> | null>(),
    cachedItemCount: integer("cached_item_count").notNull().default(0),
    createdAt: text("created_at").notNull().default(sql`(datetime('now'))`),
    updatedAt: text("updated_at").notNull().default(sql`(datetime('now'))`),
  },
  (table) => [
    uniqueIndex("idx_collections_owner_slug").on(table.ownerId, table.slug),
    index("idx_collections_parent").on(table.ownerId, table.parentId, table.positionIndex),
  ]
);

export const collectionItems = sqliteTable(
  "collection_items",
  {
    id: text("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
    collectionId: text("collection_id").notNull().references(() => collections.id, { onDelete: "cascade" }),
    itemId: text("item_id").notNull().references(() => items.id, { onDelete: "cascade" }),
    membershipMode: text("membership_mode").notNull().default("include"),
    positionIndex: integer("position_index").notNull().default(0),
    sectionHeader: text("section_header"),
    curatorNote: text("curator_note"),
    isPinned: integer("is_pinned", { mode: "boolean" }).notNull().default(false),
    addedAt: text("added_at").notNull().default(sql`(datetime('now'))`),
  },
  (table) => [
    uniqueIndex("idx_collection_items_unique").on(table.collectionId, table.itemId),
    index("idx_collection_items_order").on(table.collectionId, table.membershipMode, table.isPinned, table.positionIndex),
    index("idx_collection_items_item").on(table.itemId, table.membershipMode),
  ]
);

// 6. Provenance, Identifiers, Commerce & Sync State
export const itemObservations = sqliteTable(
  "item_observations",
  {
    id: text("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
    ownerId: text("owner_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    itemId: text("item_id").notNull().references(() => items.id, { onDelete: "cascade" }),
    sourceSystem: text("source_system").notNull(),
    ingestionChannel: text("ingestion_channel").notNull().default("sync"),
    sourceRole: text("source_role").notNull(),
    externalId: text("external_id"),
    sourceUrl: text("source_url"),
    sourceUrlHash: text("source_url_hash"),
    isPrivateUrl: integer("is_private_url", { mode: "boolean" }).notNull().default(false),
    sourceStateJson: text("source_state_json", { mode: "json" }).$type<Record<string, unknown>>().notNull().default({}),
    rawPayloadJson: text("raw_payload_json", { mode: "json" }).$type<Record<string, unknown>>().notNull().default({}),
    payloadHash: text("payload_hash"),
    upstreamUpdatedAt: text("upstream_updated_at"),
    firstSeenAt: text("first_seen_at").notNull().default(sql`(datetime('now'))`),
    lastSyncedAt: text("last_synced_at").notNull().default(sql`(datetime('now'))`),
    deletedUpstreamAt: text("deleted_upstream_at"),
  },
  (table) => [
    index("idx_obs_item_active").on(table.itemId, table.deletedUpstreamAt),
  ]
);

export const itemIdentifiers = sqliteTable(
  "item_identifiers",
  {
    id: text("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
    ownerId: text("owner_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    itemId: text("item_id").notNull().references(() => items.id, { onDelete: "cascade" }),
    namespace: text("namespace").notNull(),
    value: text("value").notNull(),
    isWorkUnique: integer("is_work_unique", { mode: "boolean" }).notNull().default(true),
    confidence: real("confidence").notNull().default(1.0),
    observationId: text("observation_id").references(() => itemObservations.id, { onDelete: "set null" }),
    createdAt: text("created_at").notNull().default(sql`(datetime('now'))`),
  },
  (table) => [
    index("idx_ident_lookup").on(table.ownerId, table.namespace, table.value),
    index("idx_ident_item").on(table.itemId),
  ]
);

export const commerceOffers = sqliteTable(
  "commerce_offers",
  {
    id: text("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
    itemId: text("item_id").notNull().references(() => items.id, { onDelete: "cascade" }),
    merchantSlug: text("merchant_slug").notNull(),
    merchantName: text("merchant_name").notNull(),
    offerUrl: text("offer_url").notNull(),
    offerUrlHash: text("offer_url_hash").notNull(),
    priceCents: integer("price_cents"),
    currency: text("currency").notNull().default("EUR"),
    inStock: integer("in_stock", { mode: "boolean" }).notNull().default(true),
    affiliateTemplate: text("affiliate_template"),
    isPreferred: integer("is_preferred", { mode: "boolean" }).notNull().default(false),
    verifiedAt: text("verified_at"),
    createdAt: text("created_at").notNull().default(sql`(datetime('now'))`),
    updatedAt: text("updated_at").notNull().default(sql`(datetime('now'))`),
  },
  (table) => [
    uniqueIndex("idx_commerce_offers_unique").on(table.itemId, table.offerUrlHash),
    index("idx_commerce_offers_item").on(table.itemId, table.isPreferred),
  ]
);

export const commercePriceHistory = sqliteTable(
  "commerce_price_history",
  {
    id: text("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
    offerId: text("offer_id").notNull().references(() => commerceOffers.id, { onDelete: "cascade" }),
    itemId: text("item_id").notNull().references(() => items.id, { onDelete: "cascade" }),
    priceCents: integer("price_cents").notNull(),
    currency: text("currency").notNull().default("EUR"),
    inStock: integer("in_stock", { mode: "boolean" }).notNull().default(true),
    recordedAt: text("recorded_at").notNull().default(sql`(datetime('now'))`),
  },
  (table) => [index("idx_commerce_price_hist_item").on(table.itemId, table.recordedAt)]
);

export const syncConnectors = sqliteTable(
  "sync_connectors",
  {
    id: text("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
    ownerId: text("owner_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    sourceSystem: text("source_system").notNull(),
    status: text("status").notNull().default("unconfigured"),
    accountHandle: text("account_handle"),
    supportsFullSnapshotPrune: integer("supports_full_snapshot_prune", { mode: "boolean" }).notNull().default(false),
    cursorJson: text("cursor_json", { mode: "json" }).$type<Record<string, unknown>>().notNull().default({}),
    lastSyncedAt: text("last_synced_at"),
    lastError: text("last_error"),
    updatedAt: text("updated_at").notNull().default(sql`(datetime('now'))`),
  },
  (table) => [uniqueIndex("idx_sync_connectors_unique").on(table.ownerId, table.sourceSystem)]
);

export const mergeCandidates = sqliteTable(
  "merge_candidates",
  {
    id: text("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
    ownerId: text("owner_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    itemAId: text("item_a_id").references(() => items.id, { onDelete: "cascade" }),
    itemBId: text("item_b_id").references(() => items.id, { onDelete: "cascade" }),
    incomingSourceSystem: text("incoming_source_system"),
    incomingExternalId: text("incoming_external_id"),
    incomingPayloadJson: text("incoming_payload_json", { mode: "json" }).$type<Record<string, unknown>>(),
    matchReason: text("match_reason").notNull(),
    confidence: real("confidence").notNull(),
    status: text("status").notNull().default("pending"),
    createdAt: text("created_at").notNull().default(sql`(datetime('now'))`),
    resolvedAt: text("resolved_at"),
  },
  (table) => [index("idx_merge_candidates_pending").on(table.ownerId, table.status)]
);

// 7. Search Embeddings & Deduplicated Jobs (FTS5 virtual table created in ddl.ts)
export const itemEmbeddings = sqliteTable(
  "item_embeddings",
  {
    itemId: text("item_id").primaryKey().notNull().references(() => items.id, { onDelete: "cascade" }),
    model: text("model").notNull(),
    dims: integer("dims").notNull(),
    contentHash: text("content_hash").notNull(),
    vector: float32Blob("vector").notNull(),
    embeddedAt: text("embedded_at").notNull().default(sql`(datetime('now'))`),
  },
  (table) => [index("idx_item_embeddings_watermark").on(table.embeddedAt)]
);

export const backgroundJobs = sqliteTable(
  "background_jobs",
  {
    id: text("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
    queueName: text("queue_name").notNull(),
    dedupeKey: text("dedupe_key"),
    payloadJson: text("payload_json", { mode: "json" }).notNull(),
    status: text("status").notNull().default("QUEUED"),
    attempts: integer("attempts").notNull().default(0),
    maxAttempts: integer("max_attempts").notNull().default(3),
    lastError: text("last_error"),
    scheduledAt: text("scheduled_at").notNull().default(sql`(datetime('now'))`),
    lockedAt: text("locked_at"),
    completedAt: text("completed_at"),
    createdAt: text("created_at").notNull().default(sql`(datetime('now'))`),
  },
  (table) => [index("idx_jobs_queue_status").on(table.queueName, table.status, table.scheduledAt)]
);

export const checkoutSessions = sqliteTable(
  "checkout_sessions",
  {
    id: text("id").primaryKey(),
    boardId: text("board_id").references(() => collections.id, { onDelete: "set null" }),
    curatorId: text("curator_id").references(() => users.id).notNull(),
    buyerUserId: text("buyer_user_id").references(() => users.id),
    totalCents: integer("total_cents").notNull(),
    currency: text("currency").notNull().default("USD"),
    status: text("status").default("READY").notNull(),
    ucpLineItems: text("ucp_line_items", { mode: "json" }).notNull(),
    affiliateItems: text("affiliate_items", { mode: "json" }).notNull(),
    createdAt: text("created_at").notNull().default(sql`(datetime('now'))`),
    expiresAt: text("expires_at").notNull(),
  },
  (tbl) => [
    index("idx_checkout_sessions_curator").on(tbl.curatorId),
    index("idx_checkout_sessions_board").on(tbl.boardId),
    index("idx_checkout_sessions_expires").on(tbl.expiresAt),
  ]
);

export const auditLogs = sqliteTable(
  "audit_logs",
  {
    id: text("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
    operatorUserId: text("operator_user_id").references(() => users.id).notNull(),
    action: text("action").notNull(),
    targetEntityId: text("target_entity_id"),
    metadata: text("metadata", { mode: "json" }),
    ipAddress: text("ip_address"),
    createdAt: text("created_at").notNull().default(sql`(datetime('now'))`),
  },
  (tbl) => [index("idx_audit_logs_operator").on(tbl.operatorUserId, tbl.createdAt)]
);
