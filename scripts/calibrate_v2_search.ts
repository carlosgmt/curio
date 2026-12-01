import Database from "better-sqlite3";
import { buildSafeFtsQuery } from "../src/db/v2/ddl";
import {
  V2_EMBEDDING_CHUNK_SIZE,
  V2_EMBEDDING_DIMS,
  V2_EMBEDDING_MODEL,
  V2_SEARCH_THRESHOLDS,
  V2_STAGE1_INSTRUCTION,
  V2_STAGE2_INSTRUCTION,
} from "../src/lib/search/v2-constants";
import {
  renderBrandStrippedConceptText,
  renderSemanticDoc,
  semanticDocHash,
  type SemanticDocInput,
} from "../src/lib/search/v2-semantic-doc";

const OLLAMA_URL = process.env.OLLAMA_HOST ?? "http://127.0.0.1:11434";
const DB_PATH = process.argv[2] ?? "/tmp/curio-v2-verify.db";

const GOLDEN_QUERIES = [
  "cannondale",
  "topeak",
  "bike",
  "bici",
  "bicicleta",
  "ciclismo",
  "fahrrad",
  "chaqueta",
  "espresso",
  "películas",
  "garmin",
  "xylophone",
  "zqxjv",
];

function normalize(vec: Float32Array): Float32Array {
  let sum = 0;
  for (let i = 0; i < vec.length; i++) sum += vec[i] * vec[i];
  const norm = Math.sqrt(sum) || 1;
  const out = new Float32Array(vec.length);
  for (let i = 0; i < vec.length; i++) out[i] = vec[i] / norm;
  return out;
}

function dot(a: Float32Array, b: Float32Array): number {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i] * b[i];
  return s;
}

async function ollamaEmbed(inputs: string[], keepAlive: string | number = "5m"): Promise<Float32Array[]> {
  const res = await fetch(`${OLLAMA_URL}/api/embed`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      model: V2_EMBEDDING_MODEL,
      input: inputs,
      truncate: true,
      keep_alive: keepAlive,
    }),
  });
  if (!res.ok) {
    const body = await res.text();
    throw new Error(`Ollama /api/embed ${res.status}: ${body}`);
  }
  const data = (await res.json()) as { embeddings: number[][] };
  return data.embeddings.map((arr) => normalize(new Float32Array(arr)));
}

async function releaseModel(): Promise<void> {
  try {
    await fetch(`${OLLAMA_URL}/api/embed`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ model: V2_EMBEDDING_MODEL, input: "", keep_alive: 0 }),
    });
  } catch {
    // non-fatal
  }
}

interface ItemRecord extends SemanticDocInput {
  id: string;
  stance: string;
  primaryDomain: string | null;
}

async function main() {
  const db = new Database(DB_PATH);
  try {
    const rows = db
      .prepare(
        `SELECT id, title, subtitle, kind, subtype, brand_or_creator, model, summary,
                personal_notes, color, material, location_label, facets_json, stance, primary_domain
         FROM items
         WHERE is_encrypted = 0 AND archived_at IS NULL`
      )
      .all() as Array<Record<string, any>>;

    const tagRows = db.prepare(`SELECT item_id, tag FROM item_tags`).all() as Array<{ item_id: string; tag: string }>;
    const tagsByItem = new Map<string, string[]>();
    for (const tr of tagRows) {
      const list = tagsByItem.get(tr.item_id) ?? [];
      list.push(tr.tag);
      tagsByItem.set(tr.item_id, list);
    }

    const existingHashMap = new Map<string, string>(
      (db.prepare(`SELECT item_id, content_hash, model FROM item_embeddings`).all() as Array<{
        item_id: string;
        content_hash: string;
        model: string;
      }>)
        .filter((r) => r.model === V2_EMBEDDING_MODEL)
        .map((r) => [r.item_id, r.content_hash])
    );

    const items: ItemRecord[] = rows.map((r) => ({
      id: r.id,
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
      facets: JSON.parse(r.facets_json || "{}"),
      tags: tagsByItem.get(r.id) ?? [],
      stance: r.stance,
      primaryDomain: r.primary_domain,
    }));

    const toEmbed: Array<{ item: ItemRecord; doc: string; hash: string }> = [];
    for (const item of items) {
      const doc = renderSemanticDoc(item);
      const hash = semanticDocHash(doc, V2_EMBEDDING_MODEL);
      if (existingHashMap.get(item.id) !== hash) {
        toEmbed.push({ item, doc, hash });
      }
    }

    console.log(`Total active items: ${items.length} | Needing embed: ${toEmbed.length}`);
    const t0 = performance.now();

    const upsertEmbed = db.prepare(`
      INSERT INTO item_embeddings (item_id, model, dims, content_hash, vector, embedded_at)
      VALUES (?, ?, ?, ?, ?, datetime('now'))
      ON CONFLICT(item_id) DO UPDATE SET
        model = excluded.model,
        dims = excluded.dims,
        content_hash = excluded.content_hash,
        vector = excluded.vector,
        embedded_at = excluded.embedded_at
    `);

    for (let i = 0; i < toEmbed.length; i += V2_EMBEDDING_CHUNK_SIZE) {
      const batch = toEmbed.slice(i, i + V2_EMBEDDING_CHUNK_SIZE);
      const vecs = await ollamaEmbed(batch.map((b) => b.doc), "5m");
      const txn = db.transaction(() => {
        for (let j = 0; j < batch.length; j++) {
          const v = vecs[j];
          const buf = Buffer.from(v.buffer, v.byteOffset, v.byteLength);
          upsertEmbed.run(batch[j].item.id, V2_EMBEDDING_MODEL, v.length, batch[j].hash, buf);
        }
      });
      txn();
      if ((i + batch.length) % 256 === 0 || i + batch.length === toEmbed.length) {
        console.log(`Embedded ${i + batch.length}/${toEmbed.length} in ${Math.round(performance.now() - t0)}ms`);
      }
    }

    // Load all vectors into memory & compute mean-centered vectors
    const itemById = new Map(items.map((it) => [it.id, it]));
    const embedRows = db
      .prepare(`SELECT item_id, vector FROM item_embeddings WHERE model = ?`)
      .all(V2_EMBEDDING_MODEL) as Array<{ item_id: string; vector: Buffer }>;

    const rawVecs = new Map<string, Float32Array>();
    const dims = embedRows.length > 0 ? embedRows[0].vector.byteLength / 4 : V2_EMBEDDING_DIMS;
    const mean = new Float32Array(dims);

    for (const r of embedRows) {
      if (!itemById.has(r.item_id)) continue;
      const v = new Float32Array(r.vector.buffer, r.vector.byteOffset, r.vector.byteLength / 4);
      rawVecs.set(r.item_id, v);
      for (let d = 0; d < dims; d++) mean[d] += v[d];
    }
    for (let d = 0; d < dims; d++) mean[d] /= rawVecs.size || 1;

    const centeredVecs = new Map<string, Float32Array>();
    for (const [id, v] of rawVecs.entries()) {
      const diff = new Float32Array(dims);
      for (let d = 0; d < dims; d++) diff[d] = v[d] - mean[d];
      centeredVecs.set(id, normalize(diff));
    }

    // Run unlinked 2-stage golden query calibration (edges=OFF, domain_boost=OFF)
    console.log("\n=== GOLDEN QUERY CALIBRATION (UNLINKED: edges=OFF, domain_boost=OFF) ===");
    for (const q of GOLDEN_QUERIES) {
      const ftsQ = buildSafeFtsQuery(q);
      const ftsRanks = new Map<string, number>();
      if (ftsQ) {
        const ftsRows = db
          .prepare(
            `SELECT item_id, bm25(item_search_fts, 10.0, 8.0, 6.0, 4.0, 3.5, 2.0, 1.5) AS rank_score
             FROM item_search_fts
             WHERE item_search_fts MATCH ?
             ORDER BY rank_score ASC
             LIMIT 40`
          )
          .all(ftsQ) as Array<{ item_id: string; rank_score: number }>;
        ftsRows.forEach((r, idx) => ftsRanks.set(r.item_id, idx + 1));
      }

      const [qVec] = await ollamaEmbed([`Instruct: ${V2_STAGE1_INSTRUCTION}\nQuery: ${q}`], "5m");

      const sims: Array<{ id: string; cos: number }> = [];
      let sum = 0;
      for (const [id, v] of rawVecs.entries()) {
        const c = dot(qVec, v);
        sims.push({ id, cos: c });
        sum += c;
      }
      const avg = sum / (sims.length || 1);
      let varSum = 0;
      for (const s of sims) varSum += (s.cos - avg) ** 2;
      const std = Math.sqrt(varSum / (sims.length || 1)) || 1e-6;

      sims.sort((a, b) => b.cos - a.cos);
      const vecRanks = new Map<string, { rank: number; cos: number; z: number }>();
      sims.forEach((s, idx) => {
        vecRanks.set(s.id, { rank: idx + 1, cos: s.cos, z: (s.cos - avg) / std });
      });

      const isSingle = q.trim().split(/\s+/).length === 1;
      const minCos = isSingle ? V2_SEARCH_THRESHOLDS.stage1MinCosSingleToken : V2_SEARCH_THRESHOLDS.stage1MinCosMultiToken;
      const minZ = isSingle ? V2_SEARCH_THRESHOLDS.stage1MinZSingleToken : V2_SEARCH_THRESHOLDS.stage1MinZMultiToken;

      const qLower = q.trim().toLowerCase();
      const stage1: Array<{
        id: string;
        item: ItemRecord;
        score: number;
        ftsRank: number | null;
        cos: number;
        z: number;
      }> = [];

      for (const item of items) {
        const ftsRank = ftsRanks.get(item.id) ?? null;
        const vecInfo = vecRanks.get(item.id)!;
        const passes = ftsRank !== null || (vecInfo.cos >= minCos && vecInfo.z >= minZ);
        if (!passes) continue;

        const rrfFts = ftsRank !== null ? 1 / (20 + ftsRank) : 0;
        const rrfVec = 1 / (20 + vecInfo.rank);
        const exactBrandOrTitle =
          item.brandOrCreator?.toLowerCase() === qLower || item.title.toLowerCase().includes(qLower) ? 0.25 : 0;
        const ownedPrior = item.stance === "owned" ? 0.05 : 0;
        const score = 0.6 * rrfFts * 21 + 0.4 * rrfVec * 21 + exactBrandOrTitle + ownedPrior;
        stage1.push({ id: item.id, item, score, ftsRank, cos: vecInfo.cos, z: vecInfo.z });
      }
      stage1.sort((a, b) => b.score - a.score);

      // Stage 2 unlinked expansion
      const directIds = new Set(stage1.map((s) => s.id));
      const stage2: Array<{ title: string; kind: string; sCen: number; zCen: number; zPrf: number; relScore: number }> = [];

      const top1 = stage1[0];
      if (top1 && (top1.ftsRank !== null || top1.z >= V2_SEARCH_THRESHOLDS.anchorMinZ)) {
        const anchorC = centeredVecs.get(top1.id)!;
        const conceptText = renderBrandStrippedConceptText(top1.item);
        const [q2Vec] = await ollamaEmbed([`Instruct: ${V2_STAGE2_INSTRUCTION}\nQuery: ${conceptText}`], "5m");

        const cenStats: Array<{ id: string; sCen: number; sPrf: number }> = [];
        let cenSum = 0;
        let prfSum = 0;
        for (const item of items) {
          const cVec = centeredVecs.get(item.id)!;
          const rVec = rawVecs.get(item.id)!;
          const sCen = dot(anchorC, cVec);
          const sPrf = dot(q2Vec, rVec);
          cenStats.push({ id: item.id, sCen, sPrf });
          cenSum += sCen;
          prfSum += sPrf;
        }
        const cenAvg = cenSum / (cenStats.length || 1);
        const prfAvg = prfSum / (cenStats.length || 1);
        let cenVar = 0;
        let prfVar = 0;
        for (const row of cenStats) {
          cenVar += (row.sCen - cenAvg) ** 2;
          prfVar += (row.sPrf - prfAvg) ** 2;
        }
        const cenStd = Math.sqrt(cenVar / (cenStats.length || 1)) || 1e-6;
        const prfStd = Math.sqrt(prfVar / (cenStats.length || 1)) || 1e-6;

        for (const row of cenStats) {
          if (directIds.has(row.id)) continue;
          const zCen = (row.sCen - cenAvg) / cenStd;
          const zPrf = (row.sPrf - prfAvg) / prfStd;
          const passes =
            (row.sCen >= V2_SEARCH_THRESHOLDS.stage2MinCenteredCos && zCen >= V2_SEARCH_THRESHOLDS.stage2MinCenteredZ) ||
            zPrf >= V2_SEARCH_THRESHOLDS.stage2MinPrfZ;
          if (!passes) continue;
          const relScore = 0.55 * row.sCen + 0.45 * Math.max(0, zPrf) / 5.0;
          const cand = itemById.get(row.id)!;
          stage2.push({ title: cand.title, kind: cand.kind, sCen: row.sCen, zCen, zPrf, relScore });
        }
        stage2.sort((a, b) => b.relScore - a.relScore);
      }

      const maxSim = sims[0];
      const maxZ = (maxSim.cos - avg) / std;
      console.log(`\nQUERY: "${q}" | Direct=${stage1.length} | Related=${stage2.length} | topVec=(cos=${maxSim.cos.toFixed(3)}, z=${maxZ.toFixed(2)}, "${itemById.get(maxSim.id)!.title}")`);
      for (const d of stage1.slice(0, 5)) {
        console.log(`  [DIRECT] score=${d.score.toFixed(3)} fts=${d.ftsRank ?? "-"} cos=${d.cos.toFixed(3)} z=${d.z.toFixed(2)} | ${d.item.title} (${d.item.kind})`);
      }
      for (const r of stage2.slice(0, 8)) {
        console.log(`  [RELATE] rel=${r.relScore.toFixed(3)} sCen=${r.sCen.toFixed(3)} zCen=${r.zCen.toFixed(2)} zPrf=${r.zPrf.toFixed(2)} | ${r.title} (${r.kind})`);
      }
    }
  } finally {
    await releaseModel();
    db.close();
  }
}

main().catch(async (err) => {
  await releaseModel();
  console.error(err);
  process.exit(1);
});
