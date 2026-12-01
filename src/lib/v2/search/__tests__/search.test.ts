import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import Database from "better-sqlite3";
import { existsSync } from "fs";
import { applyV2Schema, syncItemToFts } from "@/db/v2/ddl";
import { seedV2Defaults } from "@/db/v2/seeds";
import { createItem } from "@/lib/v2/items/service";
import { createEdge, dismissEdge } from "@/lib/v2/edges/service";
import { backfillAllEmbeddings, drainEmbedJobs, embedItemsById } from "@/lib/v2/search/embedder";
import {
  createOllamaClient,
  needsConceptBlurb,
  normalizeVector,
  resolveOllamaBaseUrl,
  type OllamaEmbedClient,
} from "@/lib/v2/search/ollama";
import { searchV2Items } from "@/lib/v2/search/service";
import { getVectorIndex, invalidateVectorIndex } from "@/lib/v2/search/vectorIndex";
import { V2_EMBEDDING_MODEL } from "@/lib/search/v2-constants";
import { migrateV1ToV2 } from "../../../../../scripts/migrate_v1_to_v2";

function makeDeterministicMockClient(): { client: OllamaEmbedClient; calls: string[][] } {
  const calls: string[][] = [];
  const encodeText = (text: string): Float32Array => {
    const v = new Float32Array(64);
    const lower = text.toLowerCase();
    // Deterministic topic axes so mock semantic tests stay completely predictable
    if (/cannondale|bike|bicycle|pedal|mudhugger|topeak|cycling|gravel/.test(lower)) {
      v[0] += 5;
    }
    if (/garmin|gps|edge/.test(lower)) {
      v[0] += 2;
      v[1] += 4;
    }
    if (/espresso|coffee|breville|lelit/.test(lower)) {
      v[2] += 5;
    }
    if (/jacket|chaqueta|garment|coat/.test(lower)) {
      v[3] += 5;
    }
    // Small fallback signal from first word hash
    for (let i = 0; i < lower.length; i++) {
      v[(lower.charCodeAt(i) % 50) + 10] += 0.05;
    }
    return normalizeVector(v);
  };

  const client: OllamaEmbedClient = {
    async embedTexts(texts: string[]) {
      calls.push(texts);
      return texts.map(encodeText);
    },
    async releaseModel() {},
    async generateConceptBlurb(item) {
      return `Cycling gear: ${item.title}`;
    },
  };
  return { client, calls };
}

function setupMemoryDb(): { db: Database.Database; ownerId: string } {
  const db = new Database(":memory:");
  applyV2Schema(db, { isMemory: true });
  seedV2Defaults(db);
  const ownerId = "owner-1";
  db.prepare(`INSERT INTO users (id, email, username) VALUES (?, ?, ?)`).run(
    ownerId,
    "owner@test.local",
    "owner"
  );
  return { db, ownerId };
}

describe("Curio v2 Search Engine (In-Memory & Mocked Ollama)", () => {
  let db: Database.Database;
  let ownerId: string;

  beforeEach(() => {
    const s = setupMemoryDb();
    db = s.db;
    ownerId = s.ownerId;
  });

  test("drainEmbedJobs embeds active items, skips unchanged hashes, excludes encrypted memos, and handles errors", async () => {
    const bike = createItem(db, {
      ownerId,
      kind: "product",
      subtype: "bicycle",
      title: "Cannondale Topstone Neo SL 1",
      brandOrCreator: "Cannondale",
      stance: "owned",
    });
    const memo = createItem(db, {
      ownerId,
      kind: "note",
      subtype: "memo",
      title: "Private Secret Key",
      personalNotes: "enc:v1:deadbeef",
      isEncrypted: true,
    });

    const { client, calls } = makeDeterministicMockClient();
    const res1 = await drainEmbedJobs(db, { client, releaseOnDone: true });
    expect(res1.jobsClaimed).toBe(1);
    expect(res1.jobsCompleted).toBe(1);
    expect(res1.result.embedded).toBe(1);
    expect(calls).toHaveLength(1);

    // Encrypted memo never gets embedded
    const memoVec = db
      .prepare(`SELECT 1 FROM item_embeddings WHERE item_id = ?`)
      .get(memo.item.id);
    expect(memoVec).toBeUndefined();

    // Re-running embedItemsById skips unchanged content_hash
    const res2 = await embedItemsById(db, [bike.item.id], { client });
    expect(res2.skipped).toBe(1);
    expect(res2.embedded).toBe(0);

    // Failing Ollama client retries cleanly and marks FAILED at max_attempts
    createItem(db, {
      ownerId,
      kind: "product",
      title: "Topeak MidLoader",
      brandOrCreator: "Topeak",
      stance: "owned",
    });
    const failingClient: OllamaEmbedClient = {
      async embedTexts() {
        throw new Error("Connection refused");
      },
      async releaseModel() {},
      async generateConceptBlurb() {
        return null;
      },
    };
    const failRun = await drainEmbedJobs(db, { client: failingClient });
    expect(failRun.jobsFailed).toBe(1);
    const jobRow = db
      .prepare(`SELECT status, attempts, last_error FROM background_jobs WHERE status IN ('QUEUED','FAILED') ORDER BY created_at DESC LIMIT 1`)
      .get() as { status: string; attempts: number; last_error: string };
    expect(jobRow.attempts).toBe(1);
    expect(jobRow.status).toBe("QUEUED"); // still < max_attempts (3)
    expect(jobRow.last_error).toContain("Connection refused");
  });

  test("vectorIndex reloads automatically when item_embeddings watermark changes out-of-process", async () => {
    const item1 = createItem(db, { ownerId, kind: "product", title: "Item One", stance: "owned" });
    const item2 = createItem(db, { ownerId, kind: "product", title: "Item Two", stance: "owned" });
    const { client } = makeDeterministicMockClient();

    await embedItemsById(db, [item1.item.id], { client });
    const snap1 = getVectorIndex(db);
    expect(snap1.count).toBe(1);

    // Out-of-process write with bumped timestamp
    const buf = Buffer.from(normalizeVector(new Float32Array(64).fill(1)).buffer);
    db.prepare(
      `INSERT INTO item_embeddings (item_id, model, dims, content_hash, vector, embedded_at)
       VALUES (?, ?, 64, 'h2', ?, '2099-01-01 00:00:00')`
    ).run(item2.item.id, V2_EMBEDDING_MODEL, buf);

    const snap2 = getVectorIndex(db);
    expect(snap2.count).toBe(2);
    expect(snap2.rawByItemId.has(item2.item.id)).toBe(true);
    invalidateVectorIndex(db);
  });

  test("searchV2Items degrades cleanly to lexical_only when Ollama is offline, escapes hyphens, and boosts active edges", async () => {
    const bike = createItem(db, {
      ownerId,
      kind: "product",
      subtype: "bicycle",
      title: "Cannondale Topstone",
      brandOrCreator: "Cannondale",
      stance: "owned",
    });
    const bag = createItem(db, {
      ownerId,
      kind: "product",
      subtype: "cycling_accessory",
      title: "BBB Front Fellow BSB-141",
      brandOrCreator: "BBB",
      model: "BSB-141",
      stance: "owned",
    });
    const ignored = createItem(db, {
      ownerId,
      kind: "product",
      title: "Colander Stainless Steel",
      stance: "owned",
    });
    const secretMemo = createItem(db, {
      ownerId,
      kind: "note",
      subtype: "memo",
      title: "Cannondale Secret Pin",
      personalNotes: "enc:v1:abc",
      isEncrypted: true,
    });

    const { client } = makeDeterministicMockClient();
    await drainEmbedJobs(db, { client });

    // 1. Offline Ollama -> clean lexical_only degradation, hyphenated model works, encrypted excluded
    const offlineClient: OllamaEmbedClient = {
      async embedTexts() {
        throw new Error("ECONNREFUSED");
      },
      async releaseModel() {},
      async generateConceptBlurb() {
        return null;
      },
    };
    const lexBsb = await searchV2Items(db, { ownerId, query: "BSB-141", client: offlineClient });
    expect(lexBsb.mode).toBe("lexical_only");
    expect(lexBsb.directMatches[0].itemId).toBe(bag.item.id);

    const lexCann = await searchV2Items(db, { ownerId, query: "cannondale", client: offlineClient });
    expect(lexCann.directMatches.map((m) => m.itemId)).toEqual([bike.item.id]);
    expect(lexCann.directMatches.some((m) => m.itemId === secretMemo.item.id)).toBe(false);

    const lexMiss = await searchV2Items(db, { ownerId, query: "xylophone", client: offlineClient });
    expect(lexMiss.directMatches).toHaveLength(0);
    expect(lexMiss.relatedItems).toHaveLength(0);

    // 2. Hybrid with edges: active MOUNTED_ON edge appears in relatedItems, dismissed edge is ignored
    const mountEdge = createEdge(db, {
      ownerId,
      fromItemId: bag.item.id,
      toItemId: bike.item.id,
      relationType: "MOUNTED_ON",
      origin: "manual",
    });
    const colanderEdge = createEdge(db, {
      ownerId,
      fromItemId: ignored.item.id,
      toItemId: bike.item.id,
      relationType: "USED_WITH",
      origin: "inferred",
      confidence: 0.5,
    });
    dismissEdge(db, colanderEdge.id, ownerId);

    const hybRes = await searchV2Items(db, { ownerId, query: "cannondale", client });
    expect(hybRes.mode).toBe("hybrid");
    expect(hybRes.directMatches[0].itemId).toBe(bike.item.id);
    const bagRel = hybRes.relatedItems.find((r) => r.itemId === bag.item.id);
    expect(bagRel).toBeDefined();
    expect(bagRel!.edgeType).toBe("MOUNTED_ON");
    expect(hybRes.relatedItems.some((r) => r.itemId === ignored.item.id)).toBe(false);
    expect(mountEdge.id).toBeTruthy();
  });

  test("needsConceptBlurb identifies cryptic product titles without descriptions", () => {
    expect(
      needsConceptBlurb({
        title: "FLYER Gotour4/5 RN(keine)",
        kind: "product",
        summary: null,
      })
    ).toBe(true);
    expect(
      needsConceptBlurb({
        title: "Garmin Edge 530 - GPS-Fahrradcomputer",
        kind: "product",
        summary: "Garmin · amazon",
      })
    ).toBe(true);
    expect(
      needsConceptBlurb({
        title: "Cannondale Topstone Neo SL 1",
        kind: "product",
        summary: "Electric gravel road bicycle with Mahle motor and carbon fork.",
      })
    ).toBe(false);
  });
});

describe("Curio v2 Golden-Query Suite (Live Snapshot + qwen3-embedding:0.6b)", () => {
  const SNAPSHOT_V1 = "/tmp/curio-v1-snapshot.db";
  const GOLDEN_V2 = "/tmp/curio-v2-golden.db";
  let liveReady = false;
  let db: Database.Database | null = null;
  let ownerId = "";
  const client = createOllamaClient({ timeoutMs: 25000 });

  afterAll(async () => {
    await client.releaseModel(V2_EMBEDDING_MODEL);
    db?.close();
  });

  test("unlinked multilingual golden queries return accurate results and zero false positives", async () => {
    if (!existsSync(GOLDEN_V2) && !existsSync(SNAPSHOT_V1)) return;
    try {
      const probe = await fetch(`${resolveOllamaBaseUrl()}/api/tags`, {
        signal: AbortSignal.timeout(1500),
      });
      if (!probe.ok) return;
      const json = (await probe.json()) as { models?: Array<{ name: string }> };
      liveReady = Boolean(json.models?.some((m) => m.name.startsWith("qwen3-embedding:0.6b")));
    } catch {
      return;
    }
    if (!liveReady) return;

    if (!existsSync(GOLDEN_V2)) {
      migrateV1ToV2(SNAPSHOT_V1, GOLDEN_V2);
    }

    db = new Database(GOLDEN_V2);
    const owner = db.prepare(`SELECT id FROM users LIMIT 1`).get() as { id: string };
    ownerId = owner.id;

    // Refresh FTS5 & any stale semantic docs (e.g. narrowed wardrobe synonyms + garment jacket aliases)
    const activeIds = (
      db.prepare(`SELECT id FROM items WHERE is_encrypted = 0 AND archived_at IS NULL`).all() as Array<{ id: string }>
    ).map((r) => r.id);
    db.transaction(() => {
      for (const id of activeIds) syncItemToFts(db!, id);
    })();
    await backfillAllEmbeddings(db, { client, model: V2_EMBEDDING_MODEL });
    invalidateVectorIndex(db);

    const runUnlinked = (q: string) =>
      searchV2Items(db!, {
        ownerId,
        query: q,
        includeEdges: false,
        includeDomainBoost: false,
        client,
      });

    // 1. "cannondale" -> Cannondale Topstone #1, related items are pure cycling gear
    const cann = await runUnlinked("cannondale");
    expect(cann.mode).toBe("hybrid");
    expect(cann.directMatches[0].title).toContain("Cannondale");
    expect(cann.relatedItems.length).toBeGreaterThanOrEqual(6);
    const cyclingRe = /pedal|topeak|mudhugger|ass savers|crankbrothers|cleats|garmin edge|airtag bike|flyer|bbb front|cycling|komoot/i;
    for (const rel of cann.relatedItems.slice(0, 6)) {
      expect(cyclingRe.test(rel.title)).toBe(true);
    }

    // 2. "topeak" -> Topeak BackLoader & MidLoader, related cycling items without TP-Link/Teva
    const topeak = await runUnlinked("topeak");
    expect(topeak.directMatches.slice(0, 2).every((m) => m.title.includes("Topeak"))).toBe(true);
    expect(topeak.relatedItems.some((r) => /BBB Front|CITYWAY|Ass Savers|Cycling Mitts/i.test(r.title))).toBe(true);
    expect(topeak.relatedItems.some((r) => /TP-Link|Teva/i.test(r.title))).toBe(false);

    // 3. Spanish & German cycling queries (no food/cake/fridge false positives)
    for (const q of ["bici", "bicicleta", "ciclismo", "fahrrad"]) {
      const res = await runUnlinked(q);
      expect(res.directMatches.length).toBeGreaterThan(0);
      expect(
        res.directMatches.slice(0, 5).some((m) => cyclingRe.test(m.title))
      ).toBe(true);
      expect(
        res.directMatches.slice(0, 5).some((m) => /Bica de Laza|Crema de Coliflor|Weinkühlschrank/i.test(m.title))
      ).toBe(false);
    }

    // 4. "chaqueta" -> actual jacket garment at #1, NOT Casual Formula outfit and NOT Chapata bread
    const chaqueta = await runUnlinked("chaqueta");
    expect(chaqueta.directMatches.length).toBeGreaterThan(0);
    expect(chaqueta.directMatches[0].kind).toBe("garment");
    expect(chaqueta.directMatches[0].title).toMatch(/jacket|coat|parka|blazer|chaqueta|abrigo|overshirt|chore|trench|shell/i);
    expect(chaqueta.directMatches.some((m) => /Chapata/i.test(m.title))).toBe(false);

    // 5. "espresso" & "películas"
    const espresso = await runUnlinked("espresso");
    expect(espresso.directMatches.slice(0, 2).some((m) => /Breville|Lelit/i.test(m.title))).toBe(true);

    const peliculas = await runUnlinked("películas");
    expect(peliculas.directMatches.slice(0, 5).every((m) => m.kind === "film")).toBe(true);

    // 6. Non-existent queries -> clean empty
    for (const miss of ["xylophone", "zqxjv"]) {
      const res = await runUnlinked(miss);
      expect(res.directMatches).toHaveLength(0);
      expect(res.relatedItems).toHaveLength(0);
    }
  }, 180000);
});
