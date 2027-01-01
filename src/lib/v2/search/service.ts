import type Database from "better-sqlite3";
import { buildSafeFtsQuery } from "@/db/v2/ddl";
import { resolveCollectionItemIds } from "@/db/v2/visibility";
import {
  V2_EMBEDDING_MODEL,
  V2_SEARCH_THRESHOLDS,
  V2_STAGE1_INSTRUCTION,
  V2_STAGE2_INSTRUCTION,
} from "@/lib/search/v2-constants";
import { renderBrandStrippedConceptText } from "@/lib/search/v2-semantic-doc";
import { createOllamaClient, normalizeVector, type OllamaEmbedClient } from "./ollama";
import { getVectorIndex } from "./vectorIndex";

export type V2SearchSortMode = "relevance" | "newest" | "oldest" | "rating" | "title";

export interface V2SearchFilters {
  kinds?: string[];
  domains?: string[];
  stances?: string[];
  collectionId?: string;
  missingPhoto?: boolean;
  memosOnly?: boolean;
  excludeCloset?: boolean;
  excludeMyStuff?: boolean;
  excludeWearLogs?: boolean;
  consumptionStates?: string[];
  minRating?: number;
}

export interface V2SearchParams {
  ownerId: string;
  query: string;
  limit?: number;
  relatedLimit?: number;
  filters?: V2SearchFilters;
  browseWhenEmpty?: boolean;
  sort?: V2SearchSortMode;
  semantic?: boolean;
  includeEdges?: boolean;
  includeDomainBoost?: boolean;
  model?: string;
  client?: OllamaEmbedClient;
}

export interface V2SearchMatch {
  itemId: string;
  title: string;
  subtitle: string | null;
  kind: string;
  subtype: string | null;
  brandOrCreator: string | null;
  model: string | null;
  primaryDomain: string | null;
  stance: string;
  consumptionState: string | null;
  heroImageUrl: string | null;
  isEncrypted?: boolean;
  score: number;
  ftsRank: number | null;
  semanticCos: number;
  semanticZ: number;
  reasons: string[];
}

export interface V2RelatedMatch {
  itemId: string;
  title: string;
  kind: string;
  subtype: string | null;
  brandOrCreator: string | null;
  primaryDomain: string | null;
  stance: string;
  heroImageUrl: string | null;
  score: number;
  centeredCos: number;
  centeredZ: number;
  prfZ: number;
  edgeType: string | null;
  reasons: string[];
}

export interface V2SearchResponse {
  query: string;
  mode: "hybrid" | "lexical_only";
  anchorItemId: string | null;
  totalDirectMatches?: number;
  directMatches: V2SearchMatch[];
  relatedItems: V2RelatedMatch[];
  timingMs: number;
}

interface CandidateItemRow {
  id: string;
  title: string;
  subtitle: string | null;
  kind: string;
  subtype: string | null;
  brand_or_creator: string | null;
  model: string | null;
  summary: string | null;
  personal_notes?: string | null;
  primary_domain: string | null;
  stance: string;
  consumption_state: string | null;
  rating: number | null;
  is_encrypted: number;
  created_at: string;
  hero_image_url: string | null;
  facets_json: string;
  private_state_json: string;
}

function dot(a: Float32Array, b: Float32Array): number {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i] * b[i];
  return s;
}

function safeJsonParse<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export async function searchV2Items(
  db: Database.Database,
  params: V2SearchParams
): Promise<V2SearchResponse> {
  const t0 = performance.now();
  const query = params.query.trim();
  const limit = params.limit ?? 15;
  const relatedLimit = params.relatedLimit ?? V2_SEARCH_THRESHOLDS.stage2Limit;
  const model = params.model ?? V2_EMBEDDING_MODEL;
  const includeEdges = params.includeEdges ?? true;
  const includeDomainBoost = params.includeDomainBoost ?? true;

  const hasActiveFilters = Boolean(
    params.filters &&
      (params.filters.kinds?.length ||
        params.filters.domains?.length ||
        params.filters.stances?.length ||
        params.filters.collectionId ||
        params.filters.missingPhoto ||
        params.filters.memosOnly ||
        params.filters.excludeCloset ||
        params.filters.excludeMyStuff ||
        params.filters.excludeWearLogs ||
        params.filters.consumptionStates?.length ||
        typeof params.filters.minRating === "number")
  );

  if (!query && !params.browseWhenEmpty && !hasActiveFilters) {
    return {
      query,
      mode: "lexical_only",
      anchorItemId: null,
      totalDirectMatches: 0,
      directMatches: [],
      relatedItems: [],
      timingMs: Math.round(performance.now() - t0),
    };
  }

  const memosOnly = Boolean(params.filters?.memosOnly);

  // Load owner's active candidate pool (strictly non-encrypted unless owner explicitly selects Memos lexical filter)
  const filterClauses: string[] = ["owner_id = ?", "archived_at IS NULL"];
  const filterArgs: unknown[] = [params.ownerId];

  if (memosOnly) {
    filterClauses.push(
      `(is_encrypted = 1 OR (kind = 'note' AND coalesce(subtype, '') IN ('memo', 'private_memo')))`
    );
  } else {
    filterClauses.push("is_encrypted = 0");
  }

  if (params.filters?.kinds && params.filters.kinds.length > 0) {
    filterClauses.push(`kind IN (${params.filters.kinds.map(() => "?").join(",")})`);
    filterArgs.push(...params.filters.kinds);
  }
  if (params.filters?.stances && params.filters.stances.length > 0) {
    filterClauses.push(`stance IN (${params.filters.stances.map(() => "?").join(",")})`);
    filterArgs.push(...params.filters.stances);
  }
  if (params.filters?.consumptionStates && params.filters.consumptionStates.length > 0) {
    filterClauses.push(
      `consumption_state IN (${params.filters.consumptionStates.map(() => "?").join(",")})`
    );
    filterArgs.push(...params.filters.consumptionStates);
  }
  if (typeof params.filters?.minRating === "number") {
    filterClauses.push(`coalesce(rating, 0) >= ?`);
    filterArgs.push(params.filters.minRating);
  }
  if (params.filters?.missingPhoto) {
    filterClauses.push(`(hero_image_url IS NULL OR trim(hero_image_url) = '')`);
  }
  if (params.filters?.excludeCloset) {
    filterClauses.push(`kind NOT IN ('garment', 'outfit')`);
  }
  if (params.filters?.excludeWearLogs) {
    filterClauses.push(`kind != 'outfit'`);
  }
  if (params.filters?.excludeMyStuff) {
    filterClauses.push(`NOT (stance = 'owned' AND kind NOT IN ('garment', 'outfit', 'recipe'))`);
  }
  if (params.filters?.domains && params.filters.domains.length > 0) {
    filterClauses.push(
      `EXISTS (SELECT 1 FROM item_domains d WHERE d.item_id = items.id AND d.domain_slug IN (${params.filters.domains.map(() => "?").join(",")}))`
    );
    filterArgs.push(...params.filters.domains);
  }
  if (params.filters?.collectionId) {
    const members = resolveCollectionItemIds(db, params.filters.collectionId);
    if (members.length === 0) {
      return {
        query,
        mode: "lexical_only",
        anchorItemId: null,
        totalDirectMatches: 0,
        directMatches: [],
        relatedItems: [],
        timingMs: Math.round(performance.now() - t0),
      };
    }
    filterClauses.push(`id IN (${members.map(() => "?").join(",")})`);
    filterArgs.push(...members.map((m) => m.itemId));
  }

  const candidateRows = db
    .prepare(
      `SELECT id, title, subtitle, kind, subtype, brand_or_creator, model, summary, personal_notes,
              primary_domain, stance, consumption_state, rating, is_encrypted, created_at,
              hero_image_url, facets_json, private_state_json
       FROM items
       WHERE ${filterClauses.join(" AND ")}`
    )
    .all(...filterArgs) as CandidateItemRow[];

  if (candidateRows.length === 0) {
    return {
      query,
      mode: "lexical_only",
      anchorItemId: null,
      totalDirectMatches: 0,
      directMatches: [],
      relatedItems: [],
      timingMs: Math.round(performance.now() - t0),
    };
  }

  const sortRows = (rows: CandidateItemRow[], sortMode: V2SearchSortMode): CandidateItemRow[] => {
    const sorted = [...rows];
    if (sortMode === "oldest") {
      sorted.sort((a, b) => a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id));
    } else if (sortMode === "rating") {
      sorted.sort(
        (a, b) =>
          (b.rating ?? -1) - (a.rating ?? -1) || b.created_at.localeCompare(a.created_at)
      );
    } else if (sortMode === "title") {
      sorted.sort((a, b) =>
        a.title.localeCompare(b.title, undefined, { sensitivity: "base" })
      );
    } else {
      sorted.sort((a, b) => b.created_at.localeCompare(a.created_at) || b.id.localeCompare(a.id));
    }
    return sorted;
  };

  // Owner-only Memos mode: pure lexical matching over SQLite rows (NEVER invokes Ollama or vector index)
  if (memosOnly) {
    const tokens = query
      .toLowerCase()
      .split(/\s+/)
      .map((t) => t.trim())
      .filter(Boolean);
    const matchedMemos = candidateRows.filter((r) => {
      if (tokens.length === 0) return true;
      const hay = [r.title, r.subtitle, r.summary, r.personal_notes]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return tokens.every((tok) => hay.includes(tok));
    });
    const ordered = sortRows(matchedMemos, params.sort && params.sort !== "relevance" ? params.sort : "newest");
    const directMatches: V2SearchMatch[] = ordered.slice(0, limit).map((r, idx) => ({
      itemId: r.id,
      title: r.title,
      subtitle: r.subtitle,
      kind: r.kind,
      subtype: r.subtype,
      brandOrCreator: r.brand_or_creator,
      model: r.model,
      primaryDomain: r.primary_domain,
      stance: r.stance,
      consumptionState: r.consumption_state,
      heroImageUrl: r.hero_image_url,
      isEncrypted: r.is_encrypted === 1,
      score: Math.max(0.1, 1 - idx * 0.01),
      ftsRank: tokens.length > 0 ? idx + 1 : null,
      semanticCos: 0,
      semanticZ: 0,
      reasons: ["Private memo"],
    }));
    return {
      query,
      mode: "lexical_only",
      anchorItemId: null,
      totalDirectMatches: matchedMemos.length,
      directMatches,
      relatedItems: [],
      timingMs: Math.round(performance.now() - t0),
    };
  }

  // Empty-query faceted browse (q === "")
  if (!query) {
    const ordered = sortRows(
      candidateRows,
      params.sort && params.sort !== "relevance" ? params.sort : "newest"
    );
    const directMatches: V2SearchMatch[] = ordered.slice(0, limit).map((r, idx) => {
      const reasons: string[] = [];
      if (r.stance === "owned") reasons.push("Owned");
      else if (r.stance === "wishlist") reasons.push("Wishlist");
      if (params.filters?.missingPhoto) reasons.push("Missing photo");
      return {
        itemId: r.id,
        title: r.title,
        subtitle: r.subtitle,
        kind: r.kind,
        subtype: r.subtype,
        brandOrCreator: r.brand_or_creator,
        model: r.model,
        primaryDomain: r.primary_domain,
        stance: r.stance,
        consumptionState: r.consumption_state,
        heroImageUrl: r.hero_image_url,
        isEncrypted: false,
        score: Math.max(0.1, 1 - idx * 0.002),
        ftsRank: null,
        semanticCos: 0,
        semanticZ: 0,
        reasons,
      };
    });
    return {
      query,
      mode: "lexical_only",
      anchorItemId: null,
      totalDirectMatches: candidateRows.length,
      directMatches,
      relatedItems: [],
      timingMs: Math.round(performance.now() - t0),
    };
  }

  const candidateById = new Map(candidateRows.map((r) => [r.id, r]));

  // Stage 1A: Weighted FTS5 BM25
  const ftsQuery = buildSafeFtsQuery(query);
  const ftsRanks = new Map<string, number>();
  if (ftsQuery) {
    const ftsRows = db
      .prepare(
        `SELECT item_id, bm25(item_search_fts, 10.0, 8.0, 6.0, 4.0, 3.5, 2.0, 1.5) AS rank_score
         FROM item_search_fts
         WHERE item_search_fts MATCH ?
         ORDER BY rank_score ASC
         LIMIT 60`
      )
      .all(ftsQuery) as Array<{ item_id: string; rank_score: number }>;

    let rankCounter = 0;
    for (const r of ftsRows) {
      if (!candidateById.has(r.item_id)) continue;
      rankCounter++;
      ftsRanks.set(r.item_id, rankCounter);
    }
  }

  // Stage 1B: Multilingual Vector Search (if enabled and Ollama reachable)
  let mode: "hybrid" | "lexical_only" = "lexical_only";
  const vecIndex = getVectorIndex(db, model);
  const client = params.client ?? createOllamaClient({ timeoutMs: 6000 });
  const vecRanks = new Map<string, { rank: number; cos: number; z: number }>();

  const ownerHasVectors = candidateRows.some((r) => vecIndex.rawByItemId.has(r.id));
  if ((params.semantic ?? true) && ownerHasVectors) {
    try {
      const [qVec] = await client.embedTexts(
        [`Instruct: ${V2_STAGE1_INSTRUCTION}\nQuery: ${query}`],
        { model, keepAlive: "90s", chunkSize: 1 }
      );
      if (qVec) {
        mode = "hybrid";
        const sims: Array<{ id: string; cos: number }> = [];
        let sum = 0;
        for (const r of candidateRows) {
          const v = vecIndex.rawByItemId.get(r.id);
          if (!v) continue;
          const c = dot(qVec, v);
          sims.push({ id: r.id, cos: c });
          sum += c;
        }
        const avg = sum / (sims.length || 1);
        let varSum = 0;
        for (const s of sims) varSum += (s.cos - avg) ** 2;
        const std = Math.sqrt(varSum / (sims.length || 1)) || 1e-6;

        sims.sort((a, b) => b.cos - a.cos);
        sims.forEach((s, idx) => {
          vecRanks.set(s.id, { rank: idx + 1, cos: s.cos, z: (s.cos - avg) / std });
        });
      }
    } catch {
      // Clean degradation to lexical_only — NEVER fall back to char-unigram hashes
      mode = "lexical_only";
    }
  }

  const isSingleToken = query.split(/\s+/).length === 1;
  const minCos = isSingleToken
    ? V2_SEARCH_THRESHOLDS.stage1MinCosSingleToken
    : V2_SEARCH_THRESHOLDS.stage1MinCosMultiToken;
  const minZ = isSingleToken
    ? V2_SEARCH_THRESHOLDS.stage1MinZSingleToken
    : V2_SEARCH_THRESHOLDS.stage1MinZMultiToken;
  const qLower = query.toLowerCase();

  const directAll: V2SearchMatch[] = [];
  for (const r of candidateRows) {
    const ftsRank = ftsRanks.get(r.id) ?? null;
    const vecInfo = vecRanks.get(r.id);
    const cos = vecInfo?.cos ?? 0;
    const z = vecInfo?.z ?? 0;

    const passes =
      mode === "lexical_only"
        ? ftsRank !== null
        : ftsRank !== null || (cos >= minCos && z >= minZ);
    if (!passes) continue;

    const rrfFts = ftsRank !== null ? (1 / (20 + ftsRank)) * 21 : 0;
    const rrfVec = vecInfo ? (1 / (20 + vecInfo.rank)) * 21 : 0;
    const exactBrand = r.brand_or_creator?.toLowerCase() === qLower;
    const titleIncludes = r.title.toLowerCase().includes(qLower);
    const exactBonus = exactBrand || titleIncludes ? 0.25 : 0;
    const ownedPrior = r.stance === "owned" ? 0.05 : 0;

    const score =
      mode === "hybrid"
        ? 0.6 * rrfFts + 0.4 * rrfVec + exactBonus + ownedPrior
        : rrfFts + exactBonus + ownedPrior;

    const reasons: string[] = [];
    if (r.stance === "owned") reasons.push("Owned");
    else if (r.stance === "wishlist") reasons.push("Wishlist");
    if (exactBrand) reasons.push("Exact brand");
    else if (titleIncludes) reasons.push("Title match");
    else if (ftsRank !== null) reasons.push("Keyword match");
    if (mode === "hybrid" && z >= minZ) reasons.push("Semantic match");

    directAll.push({
      itemId: r.id,
      title: r.title,
      subtitle: r.subtitle,
      kind: r.kind,
      subtype: r.subtype,
      brandOrCreator: r.brand_or_creator,
      model: r.model,
      primaryDomain: r.primary_domain,
      stance: r.stance,
      consumptionState: r.consumption_state,
      heroImageUrl: r.hero_image_url,
      score,
      ftsRank,
      semanticCos: cos,
      semanticZ: z,
      reasons,
    });
  }

  if (params.sort && params.sort !== "relevance") {
    const rowMap = new Map(candidateRows.map((r) => [r.id, r]));
    directAll.sort((a, b) => {
      const ra = rowMap.get(a.itemId);
      const rb = rowMap.get(b.itemId);
      if (!ra || !rb) return b.score - a.score;
      if (params.sort === "newest") {
        return rb.created_at.localeCompare(ra.created_at) || b.score - a.score;
      }
      if (params.sort === "oldest") {
        return ra.created_at.localeCompare(rb.created_at) || b.score - a.score;
      }
      if (params.sort === "rating") {
        return (rb.rating ?? -1) - (ra.rating ?? -1) || b.score - a.score;
      }
      if (params.sort === "title") {
        return ra.title.localeCompare(rb.title, undefined, { sensitivity: "base" });
      }
      return b.score - a.score;
    });
  } else {
    directAll.sort((a, b) => b.score - a.score);
  }
  const totalDirectMatches = directAll.length;
  const directMatches = directAll.slice(0, limit);

  // Stage 2: Unlinked Semantic Related-Item Expansion (+ optional graph/domain accelerators)
  const relatedItems: V2RelatedMatch[] = [];
  const top1 = directMatches[0];
  let anchorItemId: string | null = top1 ? top1.itemId : null;

  const canExpand =
    top1 &&
    relatedLimit > 0 &&
    (top1.ftsRank !== null || top1.semanticZ >= V2_SEARCH_THRESHOLDS.anchorMinZ);

  if (canExpand && top1) {
    const directIds = new Set(directAll.map((d) => d.itemId));
    const anchorRow = candidateById.get(top1.itemId)!;

    // Preload tags for anchor Concept-PRF
    const anchorTags = (
      db.prepare(`SELECT tag FROM item_tags WHERE item_id = ?`).all(top1.itemId) as Array<{ tag: string }>
    ).map((t) => t.tag);

    // Optional additive edge signals from top1
    const edgeByOtherId = new Map<string, { relationType: string; label: string }>();
    if (includeEdges) {
      const edgeRows = db
        .prepare(
          `SELECT e.from_item_id, e.to_item_id, e.relation_type, rt.forward_label, rt.inverse_label
           FROM item_edges e
           JOIN relation_types rt ON rt.code = e.relation_type
           WHERE e.status = 'active'
             AND (e.from_item_id = ? OR e.to_item_id = ?)`
        )
        .all(top1.itemId, top1.itemId) as Array<{
        from_item_id: string;
        to_item_id: string;
        relation_type: string;
        forward_label: string;
        inverse_label: string;
      }>;
      for (const er of edgeRows) {
        if (
          er.relation_type === "CO_WORN_WITH" &&
          top1.kind !== "garment" &&
          top1.kind !== "outfit"
        ) {
          continue;
        }
        const isOutgoing = er.from_item_id === top1.itemId;
        const otherId = isOutgoing ? er.to_item_id : er.from_item_id;
        if (!edgeByOtherId.has(otherId)) {
          edgeByOtherId.set(otherId, {
            relationType: er.relation_type,
            label: isOutgoing ? er.forward_label : er.inverse_label,
          });
        }
      }
    }

    // Optional additive specific-collection signals (IDF-filtered: collections <= 80 items)
    const sharedSpecificCollections = new Set<string>();
    if (includeDomainBoost) {
      const colRows = db
        .prepare(
          `SELECT DISTINCT ci2.item_id
           FROM collection_items ci1
           JOIN collections c ON c.id = ci1.collection_id
           JOIN collection_items ci2 ON ci2.collection_id = ci1.collection_id
           WHERE ci1.item_id = ?
             AND ci1.membership_mode = 'include'
             AND ci2.membership_mode = 'include'
             AND ci2.item_id != ?
             AND c.cached_item_count > 0
             AND c.cached_item_count <= 80`
        )
        .all(top1.itemId, top1.itemId) as Array<{ item_id: string }>;
      for (const cr of colRows) sharedSpecificCollections.add(cr.item_id);
    }

    // Unlinked semantic signals (Mean-centered + Brand-stripped Concept-PRF)
    const cenById = new Map<string, number>();
    const prfById = new Map<string, number>();
    let cenAvg = 0;
    let cenStd = 1;
    let prfAvg = 0;
    let prfStd = 1;

    const top1Centered = vecIndex.centeredByItemId.get(top1.itemId);
    if (mode === "hybrid" && top1Centered) {
      // Cluster anchor if top2 is closely aligned in centered space
      let anchorCentered = top1Centered;
      const top2 = directMatches[1];
      if (top2) {
        const top2Centered = vecIndex.centeredByItemId.get(top2.itemId);
        if (top2Centered && dot(top1Centered, top2Centered) >= V2_SEARCH_THRESHOLDS.clusterMergeMinCenteredCos) {
          const sum = new Float32Array(top1Centered.length);
          for (let d = 0; d < sum.length; d++) sum[d] = top1Centered[d] + top2Centered[d];
          anchorCentered = normalizeVector(sum);
        }
      }

      let q2Vec: Float32Array | null = null;
      try {
        const privateState = safeJsonParse<Record<string, unknown>>(anchorRow.private_state_json, {});
        const conceptText = renderBrandStrippedConceptText({
          title: anchorRow.title,
          subtitle: anchorRow.subtitle,
          kind: anchorRow.kind,
          subtype: anchorRow.subtype,
          brandOrCreator: anchorRow.brand_or_creator,
          model: anchorRow.model,
          summary: anchorRow.summary,
          facets: safeJsonParse<Record<string, unknown>>(anchorRow.facets_json, {}),
          tags: anchorTags,
          conceptBlurb: typeof privateState.conceptBlurb === "string" ? privateState.conceptBlurb : null,
        });
        [q2Vec] = await client.embedTexts(
          [`Instruct: ${V2_STAGE2_INSTRUCTION}\nQuery: ${conceptText}`],
          { model, keepAlive: "90s", chunkSize: 1 }
        );
      } catch {
        q2Vec = null;
      }

      let cenSum = 0;
      let cenCount = 0;
      let prfSum = 0;
      let prfCount = 0;

      for (const r of candidateRows) {
        const cVec = vecIndex.centeredByItemId.get(r.id);
        if (cVec) {
          const sCen = dot(anchorCentered, cVec);
          cenById.set(r.id, sCen);
          cenSum += sCen;
          cenCount++;
        }
        if (q2Vec) {
          const rVec = vecIndex.rawByItemId.get(r.id);
          if (rVec) {
            const sPrf = dot(q2Vec, rVec);
            prfById.set(r.id, sPrf);
            prfSum += sPrf;
            prfCount++;
          }
        }
      }

      cenAvg = cenSum / (cenCount || 1);
      prfAvg = prfSum / (prfCount || 1);
      let cenVar = 0;
      let prfVar = 0;
      for (const val of cenById.values()) cenVar += (val - cenAvg) ** 2;
      for (const val of prfById.values()) prfVar += (val - prfAvg) ** 2;
      cenStd = Math.sqrt(cenVar / (cenCount || 1)) || 1e-6;
      prfStd = Math.sqrt(prfVar / (prfCount || 1)) || 1e-6;
    }

    for (const r of candidateRows) {
      if (directIds.has(r.id)) continue;

      const edgeHit = edgeByOtherId.get(r.id) ?? null;
      const sCen = cenById.get(r.id) ?? 0;
      const zCen = cenById.has(r.id) ? (sCen - cenAvg) / cenStd : 0;
      const zPrf = prfById.has(r.id) ? (prfById.get(r.id)! - prfAvg) / prfStd : 0;

      const passesSemantic =
        mode === "hybrid" &&
        ((sCen >= V2_SEARCH_THRESHOLDS.stage2MinCenteredCos &&
          zCen >= V2_SEARCH_THRESHOLDS.stage2MinCenteredZ) ||
          zPrf >= V2_SEARCH_THRESHOLDS.stage2MinPrfZ);

      if (!edgeHit && !passesSemantic) continue;

      const semScore = 0.55 * sCen + 0.45 * Math.max(0, zPrf) / 5.0;
      const edgeBoost = edgeHit ? 0.3 : 0;
      const sameDomain =
        includeDomainBoost &&
        Boolean(top1.primaryDomain && r.primary_domain && top1.primaryDomain === r.primary_domain);
      const domainBoost = sameDomain ? 0.1 : 0;
      const colBoost = sharedSpecificCollections.has(r.id) ? 0.05 : 0;
      const score = semScore + edgeBoost + domainBoost + colBoost;

      const reasons: string[] = [];
      if (edgeHit) reasons.push(edgeHit.label);
      if (sameDomain && r.primary_domain) reasons.push(`Domain: ${r.primary_domain}`);
      if (sharedSpecificCollections.has(r.id)) reasons.push("Shared collection");
      if (passesSemantic && !edgeHit) reasons.push("Semantically related");

      relatedItems.push({
        itemId: r.id,
        title: r.title,
        kind: r.kind,
        subtype: r.subtype,
        brandOrCreator: r.brand_or_creator,
        primaryDomain: r.primary_domain,
        stance: r.stance,
        heroImageUrl: r.hero_image_url,
        score,
        centeredCos: sCen,
        centeredZ: zCen,
        prfZ: zPrf,
        edgeType: edgeHit?.relationType ?? null,
        reasons,
      });
    }

    relatedItems.sort((a, b) => b.score - a.score);
    relatedItems.splice(relatedLimit);
  }

  return {
    query,
    mode,
    anchorItemId,
    totalDirectMatches,
    directMatches,
    relatedItems,
    timingMs: Math.round(performance.now() - t0),
  };
}
