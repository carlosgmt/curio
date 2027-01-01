import type Database from "better-sqlite3";
import { V2_EMBEDDING_CHUNK_SIZE, V2_EMBEDDING_MODEL } from "@/lib/search/v2-constants";
import { renderSemanticDoc, semanticDocHash } from "@/lib/search/v2-semantic-doc";
import { createOllamaClient, needsConceptBlurb, type OllamaEmbedClient } from "./ollama";

export interface EmbedBatchResult {
  processed: number;
  embedded: number;
  skipped: number;
  removed: number;
}

function safeJsonParse<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export async function embedItemsById(
  db: Database.Database,
  itemIds: string[],
  opts?: {
    client?: OllamaEmbedClient;
    model?: string;
    keepAlive?: string | number;
    chunkSize?: number;
    enrichCryptic?: boolean;
  }
): Promise<EmbedBatchResult> {
  const uniqueIds = Array.from(new Set(itemIds.filter(Boolean)));
  if (uniqueIds.length === 0) {
    return { processed: 0, embedded: 0, skipped: 0, removed: 0 };
  }

  const client = opts?.client ?? createOllamaClient();
  const model = opts?.model ?? V2_EMBEDDING_MODEL;
  const keepAlive = opts?.keepAlive ?? "10m";
  const chunkSize = opts?.chunkSize ?? V2_EMBEDDING_CHUNK_SIZE;

  const placeholders = uniqueIds.map(() => "?").join(",");
  const rows = db
    .prepare(
      `SELECT id, title, subtitle, kind, subtype, brand_or_creator, model, summary,
              personal_notes, color, material, location_label, facets_json,
              private_state_json, is_encrypted, archived_at
       FROM items WHERE id IN (${placeholders})`
    )
    .all(...uniqueIds) as Array<Record<string, any>>;

  const rowById = new Map(rows.map((r) => [r.id as string, r]));
  const delStmt = db.prepare(`DELETE FROM item_embeddings WHERE item_id = ?`);

  let removed = 0;
  const activeIds: string[] = [];
  for (const id of uniqueIds) {
    const r = rowById.get(id);
    if (
      !r ||
      r.is_encrypted === 1 ||
      r.archived_at !== null ||
      (r.kind === "note" && (r.subtype === "memo" || r.subtype === "child_quote"))
    ) {
      const res = delStmt.run(id);
      if (res.changes > 0) removed++;
    } else {
      activeIds.push(id);
    }
  }

  if (activeIds.length === 0) {
    return { processed: uniqueIds.length, embedded: 0, skipped: 0, removed };
  }

  const activePlaceholders = activeIds.map(() => "?").join(",");
  const tagRows = db
    .prepare(`SELECT item_id, tag FROM item_tags WHERE item_id IN (${activePlaceholders})`)
    .all(...activeIds) as Array<{ item_id: string; tag: string }>;
  const tagsByItem = new Map<string, string[]>();
  for (const tr of tagRows) {
    const list = tagsByItem.get(tr.item_id) ?? [];
    list.push(tr.tag);
    tagsByItem.set(tr.item_id, list);
  }

  const existingEmbeds = new Map<string, string>(
    (
      db
        .prepare(
          `SELECT item_id, content_hash FROM item_embeddings WHERE model = ? AND item_id IN (${activePlaceholders})`
        )
        .all(model, ...activeIds) as Array<{ item_id: string; content_hash: string }>
    ).map((e) => [e.item_id, e.content_hash])
  );

  const pending: Array<{ itemId: string; doc: string; hash: string }> = [];
  let skipped = 0;
  let usedConceptModel = false;

  try {
    for (const id of activeIds) {
      const r = rowById.get(id)!;
      const privateState = safeJsonParse<Record<string, unknown>>(r.private_state_json, {});
      let conceptBlurb =
        typeof privateState.conceptBlurb === "string" ? privateState.conceptBlurb : null;

      if (
        opts?.enrichCryptic &&
        !conceptBlurb &&
        needsConceptBlurb({
          title: r.title,
          kind: r.kind,
          subtype: r.subtype,
          brandOrCreator: r.brand_or_creator,
          summary: r.summary,
        })
      ) {
        usedConceptModel = true;
        conceptBlurb = await client.generateConceptBlurb({
          title: r.title,
          kind: r.kind,
          subtype: r.subtype,
          brandOrCreator: r.brand_or_creator,
          summary: r.summary,
        });
        if (conceptBlurb) {
          privateState.conceptBlurb = conceptBlurb;
          db.prepare(`UPDATE items SET private_state_json = ? WHERE id = ?`).run(
            JSON.stringify(privateState),
            id
          );
        }
      }

      const doc = renderSemanticDoc({
        title: r.title,
        subtitle: r.subtitle,
        kind: r.kind,
        subtype: r.subtype,
        brandOrCreator: r.brand_or_creator,
        model: r.model,
        summary: r.summary,
        personalNotes: r.personal_notes,
        color: r.color,
        material: r.material,
        locationLabel: r.location_label,
        facets: safeJsonParse<Record<string, unknown>>(r.facets_json, {}),
        tags: tagsByItem.get(id) ?? [],
        conceptBlurb,
      });
      const hash = semanticDocHash(doc, model);

      if (existingEmbeds.get(id) === hash) {
        skipped++;
      } else {
        pending.push({ itemId: id, doc, hash });
      }
    }
  } finally {
    if (usedConceptModel) {
      await client.releaseModel("gemma4:12b-it-qat").catch(() => {});
    }
  }

  if (pending.length === 0) {
    return { processed: uniqueIds.length, embedded: 0, skipped, removed };
  }

  const upsertStmt = db.prepare(`
    INSERT INTO item_embeddings (item_id, model, dims, content_hash, vector, embedded_at)
    VALUES (?, ?, ?, ?, ?, datetime('now'))
    ON CONFLICT(item_id) DO UPDATE SET
      model = excluded.model,
      dims = excluded.dims,
      content_hash = excluded.content_hash,
      vector = excluded.vector,
      embedded_at = excluded.embedded_at
  `);

  let embedded = 0;
  for (let i = 0; i < pending.length; i += chunkSize) {
    const batch = pending.slice(i, i + chunkSize);
    const vecs = await client.embedTexts(
      batch.map((b) => b.doc),
      { model, keepAlive, chunkSize }
    );
    db.transaction(() => {
      for (let j = 0; j < batch.length; j++) {
        const v = vecs[j];
        const buf = Buffer.from(v.buffer, v.byteOffset, v.byteLength);
        upsertStmt.run(batch[j].itemId, model, v.length, batch[j].hash, buf);
        embedded++;
      }
    })();
  }

  return { processed: uniqueIds.length, embedded, skipped, removed };
}

export function reconcileStaleQueuedEmbedJobs(
  db: Database.Database,
  model = V2_EMBEDDING_MODEL
): string[] {
  if (db.readonly) return [];

  const queuedJobs = db
    .prepare(
      `SELECT id, payload_json
       FROM background_jobs
       WHERE queue_name = 'embed' AND status = 'QUEUED' AND scheduled_at <= datetime('now')
       ORDER BY scheduled_at ASC`
    )
    .all() as Array<{ id: string; payload_json: string }>;

  if (queuedJobs.length === 0) return [];

  const jobItemMap = new Map<string, string[]>();
  const allCandidateIds = new Set<string>();
  for (const job of queuedJobs) {
    const payload = safeJsonParse<{ itemId?: string; itemIds?: unknown }>(job.payload_json, {});
    const ids = Array.isArray(payload.itemIds)
      ? payload.itemIds.filter((x): x is string => typeof x === "string" && x.length > 0)
      : typeof payload.itemId === "string" && payload.itemId.length > 0
      ? [payload.itemId]
      : [];
    jobItemMap.set(job.id, ids);
    for (const id of ids) allCandidateIds.add(id);
  }

  const candidateList = Array.from(allCandidateIds);
  const itemRowsById = new Map<string, Record<string, any>>();
  const tagsByItem = new Map<string, string[]>();
  const existingEmbedHashById = new Map<string, string>();

  // SQLite bound parameter chunking (500 per query)
  for (let i = 0; i < candidateList.length; i += 500) {
    const slice = candidateList.slice(i, i + 500);
    const ph = slice.map(() => "?").join(",");
    const rows = db
      .prepare(
        `SELECT id, title, subtitle, kind, subtype, brand_or_creator, model, summary,
                personal_notes, color, material, location_label, facets_json,
                private_state_json, is_encrypted, archived_at
         FROM items WHERE id IN (${ph})`
      )
      .all(...slice) as Array<Record<string, any>>;
    for (const r of rows) itemRowsById.set(r.id as string, r);

    const tRows = db
      .prepare(`SELECT item_id, tag FROM item_tags WHERE item_id IN (${ph})`)
      .all(...slice) as Array<{ item_id: string; tag: string }>;
    for (const tr of tRows) {
      const list = tagsByItem.get(tr.item_id) ?? [];
      list.push(tr.tag);
      tagsByItem.set(tr.item_id, list);
    }

    const eRows = db
      .prepare(
        `SELECT item_id, content_hash FROM item_embeddings WHERE model = ? AND item_id IN (${ph})`
      )
      .all(model, ...slice) as Array<{ item_id: string; content_hash: string }>;
    for (const er of eRows) {
      existingEmbedHashById.set(er.item_id, er.content_hash);
    }
  }

  const isItemAlreadyCurrent = (itemId: string): boolean => {
    const r = itemRowsById.get(itemId);
    if (
      !r ||
      r.is_encrypted === 1 ||
      r.archived_at !== null ||
      (r.kind === "note" && (r.subtype === "memo" || r.subtype === "child_quote"))
    ) {
      // Inactive/sealed items are current once they have no stale embedding row
      return !existingEmbedHashById.has(itemId);
    }
    const existingHash = existingEmbedHashById.get(itemId);
    if (!existingHash) return false;

    const privateState = safeJsonParse<Record<string, unknown>>(r.private_state_json, {});
    const conceptBlurb =
      typeof privateState.conceptBlurb === "string" ? privateState.conceptBlurb : null;
    const doc = renderSemanticDoc({
      title: r.title,
      subtitle: r.subtitle,
      kind: r.kind,
      subtype: r.subtype,
      brandOrCreator: r.brand_or_creator,
      model: r.model,
      summary: r.summary,
      personalNotes: r.personal_notes,
      color: r.color,
      material: r.material,
      locationLabel: r.location_label,
      facets: safeJsonParse<Record<string, unknown>>(r.facets_json, {}),
      tags: tagsByItem.get(itemId) ?? [],
      conceptBlurb,
    });
    return existingHash === semanticDocHash(doc, model);
  };

  const reconciledIds: string[] = [];
  for (const job of queuedJobs) {
    const ids = jobItemMap.get(job.id) ?? [];
    if (ids.length === 0 || ids.every(isItemAlreadyCurrent)) {
      reconciledIds.push(job.id);
    }
  }

  if (reconciledIds.length > 0) {
    const completeStmt = db.prepare(
      `UPDATE background_jobs
       SET status = 'COMPLETED', completed_at = datetime('now'), last_error = NULL, locked_at = NULL
       WHERE id = ? AND status = 'QUEUED'`
    );
    db.transaction(() => {
      for (const jobId of reconciledIds) {
        completeStmt.run(jobId);
      }
    })();
  }

  return reconciledIds;
}

export async function drainEmbedJobs(
  db: Database.Database,
  opts?: {
    maxJobs?: number;
    client?: OllamaEmbedClient;
    releaseOnDone?: boolean;
    enrichCryptic?: boolean;
    reconcileFirst?: boolean;
  }
): Promise<{
  jobsClaimed: number;
  jobsCompleted: number;
  jobsFailed: number;
  reconciledJobIds: string[];
  claimedJobIds: string[];
  lastError?: string;
  result: EmbedBatchResult;
}> {
  const maxJobs = Math.max(1, Math.min(opts?.maxJobs ?? 64, 256));
  const client = opts?.client ?? createOllamaClient();
  const reconciledJobIds =
    opts?.reconcileFirst !== false ? reconcileStaleQueuedEmbedJobs(db) : [];

  const claimed = db.transaction(() => {
    const jobs = db
      .prepare(
        `SELECT id, payload_json, attempts, max_attempts
         FROM background_jobs
         WHERE queue_name = 'embed' AND status = 'QUEUED' AND scheduled_at <= datetime('now')
         ORDER BY attempts ASC, scheduled_at ASC
         LIMIT ?`
      )
      .all(maxJobs) as Array<{
      id: string;
      payload_json: string;
      attempts: number;
      max_attempts: number;
    }>;

    if (jobs.length === 0) return [];
    const lockStmt = db.prepare(
      `UPDATE background_jobs
       SET status = 'PROCESSING', locked_at = datetime('now'), attempts = attempts + 1
       WHERE id = ?`
    );
    for (const job of jobs) {
      lockStmt.run(job.id);
    }
    return jobs;
  })();

  if (claimed.length === 0) {
    if (opts?.releaseOnDone && reconciledJobIds.length > 0) {
      await client.releaseModel().catch(() => {});
    }
    return {
      jobsClaimed: 0,
      jobsCompleted: 0,
      jobsFailed: 0,
      reconciledJobIds,
      claimedJobIds: [],
      result: { processed: 0, embedded: 0, skipped: reconciledJobIds.length, removed: 0 },
    };
  }

  const itemIds: string[] = [];
  for (const job of claimed) {
    const payload = safeJsonParse<{ itemId?: string; itemIds?: unknown }>(job.payload_json, {});
    if (Array.isArray(payload.itemIds)) {
      for (const id of payload.itemIds) {
        if (typeof id === "string" && id) itemIds.push(id);
      }
    } else if (typeof payload.itemId === "string" && payload.itemId) {
      itemIds.push(payload.itemId);
    }
  }

  const claimedJobIds = claimed.map((j) => j.id);

  try {
    const result = await embedItemsById(db, itemIds, {
      client,
      keepAlive: "5m",
      chunkSize: V2_EMBEDDING_CHUNK_SIZE,
      enrichCryptic: opts?.enrichCryptic,
    });
    const completeStmt = db.prepare(
      `UPDATE background_jobs
       SET status = 'COMPLETED', completed_at = datetime('now'), last_error = NULL
       WHERE id = ?`
    );
    db.transaction(() => {
      for (const job of claimed) completeStmt.run(job.id);
    })();
    return {
      jobsClaimed: claimed.length,
      jobsCompleted: claimed.length,
      jobsFailed: 0,
      reconciledJobIds,
      claimedJobIds,
      result,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    const failStmt = db.prepare(
      `UPDATE background_jobs
       SET status = CASE WHEN attempts >= max_attempts THEN 'FAILED' ELSE 'QUEUED' END,
           last_error = ?,
           locked_at = NULL
       WHERE id = ?`
    );
    db.transaction(() => {
      for (const job of claimed) failStmt.run(msg.slice(0, 500), job.id);
    })();
    return {
      jobsClaimed: claimed.length,
      jobsCompleted: 0,
      jobsFailed: claimed.length,
      reconciledJobIds,
      claimedJobIds,
      lastError: msg,
      result: { processed: itemIds.length, embedded: 0, skipped: 0, removed: 0 },
    };
  } finally {
    if (opts?.releaseOnDone) {
      await client.releaseModel().catch(() => {});
    }
  }
}

export async function backfillAllEmbeddings(
  db: Database.Database,
  opts?: {
    client?: OllamaEmbedClient;
    model?: string;
    batchSize?: number;
    enrichCryptic?: boolean;
  }
): Promise<EmbedBatchResult> {
  const client = opts?.client ?? createOllamaClient();
  const model = opts?.model ?? V2_EMBEDDING_MODEL;
  const batchSize = opts?.batchSize ?? 128;

  const activeRows = db
    .prepare(`SELECT id FROM items WHERE is_encrypted = 0 AND archived_at IS NULL`)
    .all() as Array<{ id: string }>;

  let processed = 0;
  let embedded = 0;
  let skipped = 0;
  let removed = 0;

  try {
    for (let i = 0; i < activeRows.length; i += batchSize) {
      const slice = activeRows.slice(i, i + batchSize).map((r) => r.id);
      const res = await embedItemsById(db, slice, {
        client,
        model,
        keepAlive: "5m",
        enrichCryptic: opts?.enrichCryptic,
      });
      processed += res.processed;
      embedded += res.embedded;
      skipped += res.skipped;
      removed += res.removed;
    }
  } finally {
    await client.releaseModel(model);
  }

  return { processed, embedded, skipped, removed };
}
