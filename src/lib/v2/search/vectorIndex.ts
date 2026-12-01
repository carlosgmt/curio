import type Database from "better-sqlite3";
import { V2_EMBEDDING_DIMS, V2_EMBEDDING_MODEL } from "@/lib/search/v2-constants";
import { normalizeVector } from "./ollama";

export interface VectorIndexSnapshot {
  model: string;
  dims: number;
  watermark: string;
  count: number;
  rawByItemId: Map<string, Float32Array>;
  centeredByItemId: Map<string, Float32Array>;
  ownerByItemId: Map<string, string>;
}

const cacheByDb = new WeakMap<Database.Database, Map<string, VectorIndexSnapshot>>();

export function invalidateVectorIndex(db: Database.Database): void {
  cacheByDb.delete(db);
}

/**
 * Loads L2-normalized embeddings into memory and computes per-owner mean-centered
 * unit vectors to eliminate anisotropy bias in doc-to-doc Stage 2 similarity.
 * Automatically reloads whenever (count(*), max(embedded_at)) changes out-of-process.
 */
export function getVectorIndex(
  db: Database.Database,
  model = V2_EMBEDDING_MODEL
): VectorIndexSnapshot {
  const wm = db
    .prepare(
      `SELECT count(*) AS cnt, coalesce(max(embedded_at), '') AS max_ts
       FROM item_embeddings WHERE model = ?`
    )
    .get(model) as { cnt: number; max_ts: string };

  const watermark = `${wm.cnt}:${wm.max_ts}`;
  const modelMap = cacheByDb.get(db) ?? new Map<string, VectorIndexSnapshot>();
  const existing = modelMap.get(model);
  if (existing && existing.watermark === watermark) {
    return existing;
  }

  const rows = db
    .prepare(
      `SELECT e.item_id, e.dims, e.vector, i.owner_id
       FROM item_embeddings e
       JOIN items i ON i.id = e.item_id
       WHERE e.model = ? AND i.is_encrypted = 0 AND i.archived_at IS NULL`
    )
    .all(model) as Array<{ item_id: string; dims: number; vector: Buffer; owner_id: string }>;

  const rawByItemId = new Map<string, Float32Array>();
  const ownerByItemId = new Map<string, string>();
  const ownerSums = new Map<string, Float32Array>();
  const ownerCounts = new Map<string, number>();

  const dims = rows.length > 0 ? rows[0].dims : V2_EMBEDDING_DIMS;

  for (const r of rows) {
    const floatCount = Math.floor(r.vector.byteLength / Float32Array.BYTES_PER_ELEMENT);
    if (floatCount !== dims) continue;
    // Copy into aligned Float32Array so Buffer byteOffset quirks never corrupt reads
    const aligned = new Float32Array(floatCount);
    const view = new Float32Array(r.vector.buffer, r.vector.byteOffset, floatCount);
    aligned.set(view);

    rawByItemId.set(r.item_id, aligned);
    ownerByItemId.set(r.item_id, r.owner_id);

    let sumVec = ownerSums.get(r.owner_id);
    if (!sumVec) {
      sumVec = new Float32Array(dims);
      ownerSums.set(r.owner_id, sumVec);
    }
    for (let d = 0; d < dims; d++) sumVec[d] += aligned[d];
    ownerCounts.set(r.owner_id, (ownerCounts.get(r.owner_id) ?? 0) + 1);
  }

  const ownerMeans = new Map<string, Float32Array>();
  for (const [ownerId, sumVec] of ownerSums.entries()) {
    const count = ownerCounts.get(ownerId) ?? 1;
    const mean = new Float32Array(dims);
    for (let d = 0; d < dims; d++) mean[d] = sumVec[d] / count;
    ownerMeans.set(ownerId, mean);
  }

  const centeredByItemId = new Map<string, Float32Array>();
  for (const [itemId, vec] of rawByItemId.entries()) {
    const ownerId = ownerByItemId.get(itemId)!;
    const mean = ownerMeans.get(ownerId)!;
    const diff = new Float32Array(dims);
    for (let d = 0; d < dims; d++) diff[d] = vec[d] - mean[d];
    centeredByItemId.set(itemId, normalizeVector(diff));
  }

  const snapshot: VectorIndexSnapshot = {
    model,
    dims,
    watermark,
    count: rawByItemId.size,
    rawByItemId,
    centeredByItemId,
    ownerByItemId,
  };
  modelMap.set(model, snapshot);
  cacheByDb.set(db, modelMap);
  return snapshot;
}
