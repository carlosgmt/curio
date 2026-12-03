import type Database from "better-sqlite3";
import crypto from "crypto";
import type { V2ItemRow } from "@/db/v2/visibility";
import { createEdge } from "@/lib/v2/edges/service";
import { getVectorIndex } from "@/lib/v2/search/vectorIndex";
import { V2_EMBEDDING_MODEL } from "@/lib/search/v2-constants";

export interface InferEdgesOptions {
  includeVectorPairing?: boolean;
  vectorThreshold?: number;
  maxVectorPairsPerItem?: number;
  model?: string;
}

export interface InferEdgesResult {
  scannedItems: number;
  createdCount: number;
  skippedExistingOrDismissed: number;
  byRule: {
    heroKit: number;
    brandCompat: number;
    mediaReference: number;
    vectorPair: number;
    creatorWork: number;
  };
}

const CYCLING_ACCESSORY_RE =
  /\b(pedal|pedals|mudhugger|ass savers|fender|mudguard|saddle bag|frame bag|handlebar bag|topeak|bbb front fellow|bike mount|airtag|cleats|tacx|helm|helmet|jersey|mitts|gloves|pump|lock|bottle cage|rack|light|garmin edge|fahrradcomputer|rfr standard pro)\b/i;

const BICYCLE_TITLE_RE =
  /\b(cannondale|e-?bike|bicycle|bicicleta|gotour\d*|gravel bike|road bike|mountain bike|mtb)\b/i;

const MOUNTABLE_HARDWARE_RE =
  /\b(pedal|pedals|mudhugger|ass savers|fender|mudguard|saddle bag|frame bag|handlebar bag|bike mount|airtag|garmin edge|fahrradcomputer|rack|bottle cage|light|topeak|bbb front fellow)\b/i;

const KIT_DOMAINS = new Set(["cycling", "coffee", "home_audio", "home_office", "diy"]);

const EXCLUDED_VECTOR_DOMAINS = new Set([
  "wardrobe",
  "reading",
  "cinema",
  "cooking",
  "travel",
  "music",
  "gaming",
]);

const GENERIC_BRANDS = new Set([
  "amazon",
  "apple",
  "generic",
  "unknown",
  "sony",
  "samsung",
  "ikea",
  "google",
  "xiaomi",
  "anker",
  "philips",
  "bosch",
  "lg",
  "hp",
  "dell",
]);

const TITLE_STOPWORDS = new Set([
  "with",
  "from",
  "that",
  "this",
  "your",
  "for",
  "and",
  "the",
  "black",
  "white",
  "grey",
  "gray",
  "blue",
  "green",
  "pro",
  "plus",
  "mini",
  "max",
  "edition",
  "series",
  "pack",
  "world",
  "original",
  "standard",
  "rear",
  "front",
]);

const CAMERA_BODY_RE =
  /\b(sony\s+a7[a-z0-9]*|sony\s+a6\d00|sony\s+fx\d|fujifilm\s+x[-a-z0-9]+|fujifilm\s+gfx|leica\s+[mqsl]\d*|canon\s+eos|nikon\s+z\d*|ricoh\s+gr|hasselblad|camera\s+body)\b/i;
const CAMERA_MOUNT_RE = /\b(lens|tripod|nd\s*filter|filter|flash|speedlight|teleconverter|gimbal|cage)\b/i;
const CAMERA_ACC_RE = /\b(camera\s+(?:strap|bag|sling)|sd\s+card|cfexpress|camera\s+battery|lens\s+cap|peak\s+design\s+leash)\b/i;

const COFFEE_HERO_RE =
  /\b(la\s+marzocco|lelit|rocket\s+espresso|breville|sage\s+barista|gaggia|rancilio|profitec|decent\s+de1|chemex|hario\s+v60|aeropress|moccamaster|espresso\s+machine)\b/i;
const COFFEE_ACC_RE =
  /\b(coffee\s+grinder|espresso\s+grinder|niche\s+zero|df64|comandante|fellow\s+ode|tamper|bottomless\s+portafilter|portafilter|acaia|coffee\s+scale|gooseneck\s+kettle|milk\s+pitcher|wdt\s+tool|dosing\s+funnel|specialty\s+coffee)\b/i;

const OFFICE_HERO_RE =
  /\b(standing\s+desk|studio\s+display|macbook\s+pro|macbook\s+air|mac\s+mini|mac\s+studio|thinkpad|dell\s+ultrasharp|lg\s+ultragear|4k\s+monitor)\b/i;
const OFFICE_MOUNT_RE = /\b(monitor\s+arm|vesa\s+mount|ergotron|webcam|monitor\s+light\s+bar)\b/i;
const OFFICE_ACC_RE =
  /\b(thunderbolt\s+dock|caldigit|mechanical\s+keyboard|ergonomic\s+chair|herman\s+miller|steelcase|mx\s+master|trackpad|desk\s+mat|desk\s+lamp)\b/i;

export function isHeroBicycle(item: Pick<V2ItemRow, "kind" | "subtype" | "title">): boolean {
  if (item.kind !== "product") return false;
  if (CYCLING_ACCESSORY_RE.test(item.title)) return false;
  return item.subtype === "bicycle" || BICYCLE_TITLE_RE.test(item.title);
}

function dot(a: Float32Array, b: Float32Array): number {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i] * b[i];
  return s;
}

function normalizeText(raw: string): string {
  return raw
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function pairKey(a: string, b: string): string {
  return a < b ? `${a}|${b}` : `${b}|${a}`;
}

function escapeRegex(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function selectTargetHeroBike(
  candidate: V2ItemRow,
  heroBikes: V2ItemRow[],
  centeredByItemId: Map<string, Float32Array> | null
): V2ItemRow {
  if (heroBikes.length === 1) return heroBikes[0];

  const personalBikes = heroBikes.filter((b) => b.owner_scope === "personal");
  if (candidate.owner_scope === "personal" && personalBikes.length === 1) {
    return personalBikes[0];
  }

  const candVec = centeredByItemId?.get(candidate.id);
  if (candVec && centeredByItemId) {
    let bestBike: V2ItemRow | null = null;
    let bestScore = -Infinity;
    for (const bike of heroBikes) {
      const bikeVec = centeredByItemId.get(bike.id);
      if (!bikeVec) continue;
      let score = dot(candVec, bikeVec);
      if (bike.owner_scope === candidate.owner_scope) score += 0.08;
      if (bike.owner_scope === "personal") score += 0.05;
      if (score > bestScore) {
        bestScore = score;
        bestBike = bike;
      }
    }
    if (bestBike) return bestBike;
  }

  const sameScope = heroBikes.find((b) => b.owner_scope === candidate.owner_scope);
  if (sameScope) return sameScope;
  return personalBikes[0] ?? heroBikes[0];
}

function runInference(
  db: Database.Database,
  ownerId: string,
  focusItemId: string | null,
  options?: InferEdgesOptions
): InferEdgesResult {
  const items = db
    .prepare(
      `SELECT * FROM items
       WHERE owner_id = ? AND archived_at IS NULL AND is_encrypted = 0`
    )
    .all(ownerId) as V2ItemRow[];

  if (focusItemId && !items.some((i) => i.id === focusItemId)) {
    return {
      scannedItems: 0,
      createdCount: 0,
      skippedExistingOrDismissed: 0,
      byRule: { heroKit: 0, brandCompat: 0, mediaReference: 0, vectorPair: 0, creatorWork: 0 },
    };
  }

  const existingEdges = db
    .prepare(
      `SELECT e.from_item_id, e.to_item_id, e.relation_type, rt.is_symmetric
       FROM item_edges e
       JOIN relation_types rt ON rt.code = e.relation_type
       WHERE e.owner_id = ?`
    )
    .all(ownerId) as Array<{
    from_item_id: string;
    to_item_id: string;
    relation_type: string;
    is_symmetric: number;
  }>;

  const existingTypedKeys = new Set<string>();
  const existingAnyPairs = new Set<string>();
  for (const e of existingEdges) {
    const k =
      e.is_symmetric === 1 && e.from_item_id > e.to_item_id
        ? `${e.to_item_id}|${e.from_item_id}|${e.relation_type}`
        : `${e.from_item_id}|${e.to_item_id}|${e.relation_type}`;
    existingTypedKeys.add(k);
    existingAnyPairs.add(pairKey(e.from_item_id, e.to_item_id));
  }

  const model = options?.model ?? V2_EMBEDDING_MODEL;
  const includeVectorPairing = options?.includeVectorPairing ?? true;
  const vectorThreshold = options?.vectorThreshold ?? 0.52;
  const maxVectorPairsPerItem = options?.maxVectorPairsPerItem ?? 2;

  let vectorSnapshot: ReturnType<typeof getVectorIndex> | null = null;
  try {
    const snap = getVectorIndex(db, model);
    if (snap.count > 0) vectorSnapshot = snap;
  } catch {
    vectorSnapshot = null;
  }

  const byRule = { heroKit: 0, brandCompat: 0, mediaReference: 0, vectorPair: 0, creatorWork: 0 };
  let createdCount = 0;
  let skippedExistingOrDismissed = 0;

  const tryCreate = (
    rule: keyof typeof byRule,
    fromId: string,
    toId: string,
    relationType: string,
    isSymmetric: boolean,
    confidence: number,
    metadata: Record<string, unknown>
  ): void => {
    if (fromId === toId) return;
    if (focusItemId && fromId !== focusItemId && toId !== focusItemId) return;

    const cFrom = isSymmetric && fromId > toId ? toId : fromId;
    const cTo = isSymmetric && fromId > toId ? fromId : toId;
    const typedKey = `${cFrom}|${cTo}|${relationType}`;
    if (existingTypedKeys.has(typedKey)) {
      skippedExistingOrDismissed++;
      return;
    }

    const row = createEdge(db, {
      ownerId,
      fromItemId: cFrom,
      toItemId: cTo,
      relationType,
      origin: "inferred",
      sourceSystem: "infer_edges",
      confidence,
      weight: confidence,
      metadata,
    });
    existingTypedKeys.add(typedKey);
    existingAnyPairs.add(pairKey(cFrom, cTo));

    if (row.origin === "inferred" && row.status === "active") {
      createdCount++;
      byRule[rule]++;
    } else {
      skippedExistingOrDismissed++;
    }
  };

  // Rule 1: Hero-Anchored Cycling Kit
  const heroBikes = items.filter((i) => i.stance === "owned" && isHeroBicycle(i));
  const bikeIdSet = new Set(heroBikes.map((b) => b.id));
  if (heroBikes.length > 0) {
    const cyclingGear = items.filter(
      (i) =>
        i.primary_domain === "cycling" &&
        (i.stance === "owned" || i.stance === "wishlist") &&
        (i.kind === "product" || i.kind === "software") &&
        !isHeroBicycle(i)
    );

    for (const gear of cyclingGear) {
      const targetBike = selectTargetHeroBike(
        gear,
        heroBikes,
        vectorSnapshot ? vectorSnapshot.centeredByItemId : null
      );
      if (gear.kind === "software") {
        tryCreate("heroKit", gear.id, targetBike.id, "USED_WITH", true, 0.78, {
          rule: "hero_kit",
          domain: "cycling",
        });
      } else if (MOUNTABLE_HARDWARE_RE.test(gear.title)) {
        tryCreate("heroKit", gear.id, targetBike.id, "MOUNTED_ON", false, 0.86, {
          rule: "hero_kit",
          domain: "cycling",
        });
      } else {
        tryCreate("heroKit", gear.id, targetBike.id, "ACCESSORY_FOR", false, 0.8, {
          rule: "hero_kit",
          domain: "cycling",
        });
      }
    }
  }

  // Rule 1B: Photography, Coffee/Espresso & Home Office Hero Kits
  const ownedProducts = items.filter(
    (i) => (i.stance === "owned" || i.stance === "wishlist") && i.kind === "product" && i.primary_domain !== "cycling" && !bikeIdSet.has(i.id)
  );
  const ownedOnlyProducts = ownedProducts.filter((i) => i.stance === "owned");

  const cameraHeroes = ownedOnlyProducts.filter(
    (i) => CAMERA_BODY_RE.test(i.title) && !CAMERA_MOUNT_RE.test(i.title) && !CAMERA_ACC_RE.test(i.title)
  );
  if (cameraHeroes.length > 0) {
    const heroCamera = cameraHeroes[0];
    for (const gear of ownedProducts) {
      if (gear.id === heroCamera.id) continue;
      if (CAMERA_MOUNT_RE.test(gear.title)) {
        tryCreate("heroKit", gear.id, heroCamera.id, "MOUNTED_ON", false, 0.85, {
          rule: "hero_kit",
          domain: "photography",
        });
      } else if (CAMERA_ACC_RE.test(gear.title)) {
        tryCreate("heroKit", gear.id, heroCamera.id, "ACCESSORY_FOR", false, 0.8, {
          rule: "hero_kit",
          domain: "photography",
        });
      }
    }
  }

  const coffeeHeroes = ownedOnlyProducts.filter(
    (i) => COFFEE_HERO_RE.test(i.title) && !COFFEE_ACC_RE.test(i.title)
  );
  if (coffeeHeroes.length > 0) {
    const heroBrewer = coffeeHeroes[0];
    for (const gear of ownedProducts) {
      if (gear.id === heroBrewer.id) continue;
      if (COFFEE_ACC_RE.test(gear.title)) {
        const rel = /\b(portafilter|tamper|funnel)\b/i.test(gear.title)
          ? "ACCESSORY_FOR"
          : "USED_WITH";
        tryCreate("heroKit", gear.id, heroBrewer.id, rel, rel === "USED_WITH", 0.82, {
          rule: "hero_kit",
          domain: "coffee",
        });
      }
    }
  }

  const officeHeroes = ownedOnlyProducts.filter(
    (i) => OFFICE_HERO_RE.test(i.title) && !OFFICE_MOUNT_RE.test(i.title) && !OFFICE_ACC_RE.test(i.title)
  );
  if (officeHeroes.length > 0) {
    const heroDesk = officeHeroes[0];
    for (const gear of ownedProducts) {
      if (gear.id === heroDesk.id) continue;
      if (OFFICE_MOUNT_RE.test(gear.title)) {
        tryCreate("heroKit", gear.id, heroDesk.id, "MOUNTED_ON", false, 0.84, {
          rule: "hero_kit",
          domain: "home_office",
        });
      } else if (OFFICE_ACC_RE.test(gear.title)) {
        tryCreate("heroKit", gear.id, heroDesk.id, "USED_WITH", true, 0.8, {
          rule: "hero_kit",
          domain: "home_office",
        });
      }
    }
  }

  // Rule 1C: Creator <-> Works Linking (CREATED_BY, DESIGNED_BY, PRODUCED_BY)
  const creators = items.filter((i) => i.kind === "creator" && normalizeText(i.title).length >= 4);
  if (creators.length > 0) {
    const workItems = items.filter(
      (i) =>
        i.kind === "book" ||
        i.kind === "film" ||
        i.kind === "music" ||
        i.kind === "artwork" ||
        i.kind === "product" ||
        i.kind === "wine"
    );
    for (const creator of creators) {
      const creatorNorm = normalizeText(creator.title);
      for (const work of workItems) {
        let matchedName = work.brand_or_creator ?? "";
        let isDesignWork = false;
        if (work.kind === "product") {
          try {
            const facets = JSON.parse(work.facets_json || "{}") as Record<string, any>;
            if (facets.design && typeof facets.design === "object") {
              isDesignWork = true;
              if (typeof facets.design.designer === "string" && facets.design.designer.trim()) {
                matchedName = facets.design.designer;
              }
            }
          } catch {}
        } else if (work.kind === "wine") {
          try {
            const facets = JSON.parse(work.facets_json || "{}") as Record<string, any>;
            if (typeof facets.winery === "string" && facets.winery.trim()) {
              matchedName = facets.winery;
            }
          } catch {}
        }
        const workCreatorNorm = normalizeText(matchedName);
        if (!workCreatorNorm) continue;
        if (workCreatorNorm === creatorNorm || workCreatorNorm.includes(creatorNorm) || creatorNorm.includes(workCreatorNorm)) {
          const relType = isDesignWork
            ? "DESIGNED_BY"
            : work.kind === "wine"
            ? "PRODUCED_BY"
            : "CREATED_BY";
          tryCreate("creatorWork", work.id, creator.id, relType, false, 0.9, {
            rule: "creator_work",
            creatorTitle: creator.title,
          });
        }
      }
    }
  }

  // Rule 2: Same-Brand Kit Compatibility within kit-oriented domains
  const brandGroups = new Map<string, V2ItemRow[]>();
  for (const item of items) {
    if (
      item.stance !== "owned" ||
      (item.kind !== "product" && item.kind !== "software") ||
      !item.primary_domain ||
      !KIT_DOMAINS.has(item.primary_domain) ||
      bikeIdSet.has(item.id)
    ) {
      continue;
    }
    const brandNorm = normalizeText(item.brand_or_creator ?? "");
    if (brandNorm.length < 3 || GENERIC_BRANDS.has(brandNorm)) continue;
    const key = `${item.primary_domain}|${brandNorm}`;
    const list = brandGroups.get(key) ?? [];
    list.push(item);
    brandGroups.set(key, list);
  }

  for (const [, group] of brandGroups) {
    if (group.length < 2) continue;
    let emittedInGroup = 0;
    for (let i = 0; i < group.length && emittedInGroup < 6; i++) {
      for (let j = i + 1; j < group.length && emittedInGroup < 6; j++) {
        tryCreate("brandCompat", group[i].id, group[j].id, "COMPATIBLE_WITH", true, 0.76, {
          rule: "same_brand_domain",
          brand: group[i].brand_or_creator,
          domain: group[i].primary_domain,
        });
        emittedInGroup++;
      }
    }
  }

  // Rule 3: Media Clip / Non-encrypted Note -> Canonical Item Reference Linking (ABOUT)
  const clips = items.filter((i) => i.kind === "media_clip" || i.kind === "note");
  const refTargets = items.filter(
    (i) =>
      (i.kind === "product" ||
        i.kind === "book" ||
        i.kind === "film" ||
        i.kind === "music" ||
        i.kind === "game" ||
        i.kind === "place" ||
        i.kind === "kit") &&
      (i.stance === "owned" || i.stance === "wishlist" || i.stance === "consumed")
  );

  for (const clip of clips) {
    const clipNorm = normalizeText(`${clip.title} ${clip.summary ?? ""}`);
    if (clipNorm.length < 5) continue;

    for (const target of refTargets) {
      if (clip.id === target.id) continue;
      let matched = false;

      const modelRaw = (target.model ?? "").trim();
      if (modelRaw.length >= 5 && /[a-z]/i.test(modelRaw) && /\d/.test(modelRaw)) {
        const modelRe = new RegExp(`\\b${escapeRegex(normalizeText(modelRaw))}\\b`);
        if (modelRe.test(clipNorm)) {
          matched = true;
        }
      }

      if (!matched) {
        const brandNorm = normalizeText(target.brand_or_creator ?? "");
        if (
          brandNorm.length >= 4 &&
          !GENERIC_BRANDS.has(brandNorm) &&
          new RegExp(`\\b${escapeRegex(brandNorm)}\\b`).test(clipNorm)
        ) {
          const titleTokens = normalizeText(target.title)
            .split(" ")
            .filter((t) => t.length >= 4 && t !== brandNorm && !TITLE_STOPWORDS.has(t));
          if (
            titleTokens.some((tok) => new RegExp(`\\b${escapeRegex(tok)}\\b`).test(clipNorm))
          ) {
            matched = true;
          }
        }
      }

      if (!matched) {
        const titleNorm = normalizeText(target.title);
        const words = titleNorm.split(" ").filter(Boolean);
        if (titleNorm.length >= 8 && words.length >= 2) {
          const titleRe = new RegExp(`\\b${escapeRegex(titleNorm)}\\b`);
          if (titleRe.test(clipNorm)) {
            matched = true;
          }
        }
      }

      if (matched) {
        tryCreate("mediaReference", clip.id, target.id, "ABOUT", false, 0.8, {
          rule: "media_reference",
        });
      }
    }
  }

  // Rule 4: High-Precision Within-Domain Vector Pairing (USED_WITH)
  if (includeVectorPairing && vectorSnapshot) {
    const domainItems = new Map<string, V2ItemRow[]>();
    for (const item of items) {
      if (
        item.stance !== "owned" ||
        (item.kind !== "product" && item.kind !== "software" && item.kind !== "kit") ||
        !item.primary_domain ||
        EXCLUDED_VECTOR_DOMAINS.has(item.primary_domain) ||
        !vectorSnapshot.centeredByItemId.has(item.id)
      ) {
        continue;
      }
      const list = domainItems.get(item.primary_domain) ?? [];
      list.push(item);
      domainItems.set(item.primary_domain, list);
    }

    const addedPerItem = new Map<string, number>();
    for (const [domain, group] of domainItems) {
      if (group.length < 2) continue;
      const candidates: Array<{ a: V2ItemRow; b: V2ItemRow; cos: number }> = [];

      for (let i = 0; i < group.length; i++) {
        const a = group[i];
        const vecA = vectorSnapshot.centeredByItemId.get(a.id)!;
        for (let j = i + 1; j < group.length; j++) {
          const b = group[j];
          if (focusItemId && a.id !== focusItemId && b.id !== focusItemId) continue;
          if (existingAnyPairs.has(pairKey(a.id, b.id))) continue;
          const vecB = vectorSnapshot.centeredByItemId.get(b.id)!;
          const cos = dot(vecA, vecB);
          if (cos >= vectorThreshold) {
            candidates.push({ a, b, cos });
          }
        }
      }

      candidates.sort((x, y) => y.cos - x.cos);
      for (const c of candidates) {
        if (existingAnyPairs.has(pairKey(c.a.id, c.b.id))) continue;
        const countA = addedPerItem.get(c.a.id) ?? 0;
        const countB = addedPerItem.get(c.b.id) ?? 0;
        if (countA >= maxVectorPairsPerItem || countB >= maxVectorPairsPerItem) continue;

        const conf = Math.min(0.85, Number(c.cos.toFixed(3)));
        tryCreate("vectorPair", c.a.id, c.b.id, "USED_WITH", true, conf, {
          rule: "vector_domain_pair",
          domain,
          centeredCos: Number(c.cos.toFixed(4)),
        });
        addedPerItem.set(c.a.id, countA + 1);
        addedPerItem.set(c.b.id, countB + 1);
      }
    }
  }

  return {
    scannedItems: focusItemId ? 1 : items.length,
    createdCount,
    skippedExistingOrDismissed,
    byRule,
  };
}

export function inferEdgesForOwner(
  db: Database.Database,
  ownerId: string,
  options?: InferEdgesOptions
): InferEdgesResult {
  return runInference(db, ownerId, null, options);
}

export function inferEdgesForItem(
  db: Database.Database,
  ownerId: string,
  itemId: string,
  options?: InferEdgesOptions
): InferEdgesResult {
  return runInference(db, ownerId, itemId, options);
}

export function enqueueInferEdgesJob(
  db: Database.Database,
  ownerId: string,
  itemId?: string
): string {
  const id = crypto.randomUUID();
  const dedupeKey = itemId ? `infer:${ownerId}:${itemId}` : `infer:${ownerId}:all`;
  db.prepare(
    `INSERT INTO background_jobs (id, queue_name, dedupe_key, payload_json, status)
     VALUES (?, 'infer_edges', ?, ?, 'QUEUED')
     ON CONFLICT(queue_name, dedupe_key) WHERE dedupe_key IS NOT NULL AND status IN ('QUEUED','PROCESSING')
     DO NOTHING`
  ).run(id, dedupeKey, JSON.stringify({ ownerId, ...(itemId ? { itemId } : {}) }));

  const row = db
    .prepare(
      `SELECT id FROM background_jobs
       WHERE queue_name = 'infer_edges' AND dedupe_key = ? AND status IN ('QUEUED','PROCESSING')
       LIMIT 1`
    )
    .get(dedupeKey) as { id: string } | undefined;
  return row?.id ?? id;
}

export function drainInferEdgesJobs(
  db: Database.Database,
  options?: { limit?: number } & InferEdgesOptions
): { processed: number; failed: number; createdEdges: number } {
  const jobs = db.transaction(() => {
    const rows = db
      .prepare(
        `SELECT id, payload_json, attempts, max_attempts
         FROM background_jobs
         WHERE queue_name = 'infer_edges' AND status = 'QUEUED' AND scheduled_at <= datetime('now')
         ORDER BY scheduled_at ASC
         LIMIT ?`
      )
      .all(options?.limit ?? 25) as Array<{
      id: string;
      payload_json: string;
      attempts: number;
      max_attempts: number;
    }>;
    for (const r of rows) {
      db.prepare(
        `UPDATE background_jobs SET status = 'PROCESSING', locked_at = datetime('now'), attempts = attempts + 1 WHERE id = ?`
      ).run(r.id);
    }
    return rows;
  })();

  let processed = 0;
  let failed = 0;
  let createdEdges = 0;

  for (const job of jobs) {
    try {
      const payload = JSON.parse(job.payload_json) as { ownerId?: string; itemId?: string };
      if (!payload.ownerId) {
        throw new Error("Missing ownerId in infer_edges job payload");
      }
      const res = payload.itemId
        ? inferEdgesForItem(db, payload.ownerId, payload.itemId, options)
        : inferEdgesForOwner(db, payload.ownerId, options);
      createdEdges += res.createdCount;
      db.prepare(
        `UPDATE background_jobs SET status = 'COMPLETED', completed_at = datetime('now'), last_error = NULL WHERE id = ?`
      ).run(job.id);
      processed++;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      db.prepare(
        `UPDATE background_jobs
         SET status = CASE WHEN attempts >= max_attempts THEN 'FAILED' ELSE 'QUEUED' END,
             last_error = ?,
             locked_at = NULL
         WHERE id = ?`
      ).run(msg.slice(0, 500), job.id);
      failed++;
    }
  }

  return { processed, failed, createdEdges };
}
