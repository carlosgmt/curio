export const V2_EMBEDDING_MODEL = "qwen3-embedding:0.6b";
export const V2_EMBEDDING_DIMS = 1024;
export const V2_EMBEDDING_CHUNK_SIZE = 32;

export const V2_STAGE1_INSTRUCTION =
  "Given a personal vault search query in any language, retrieve directly matching items, brands, models, or categories.";

export const V2_STAGE2_INSTRUCTION =
  "Given an item's category and use case, retrieve complementary accessories, compatible gear, and related items from the same activity or interest.";

/**
 * Thresholds calibrated against qwen3-embedding:0.6b on live Curio v2 snapshot.
 * Stage 1 dual gate prevents single-word non-existent queries (e.g. "xylophone", "zqxjv")
 * from surfacing phonetic/anisotropy noise.
 */
export const V2_SEARCH_THRESHOLDS = {
  // Stage 1 pure-vector gate (when fts_hit === false)
  stage1MinCosSingleToken: 0.50,
  stage1MinZSingleToken: 2.8,
  stage1MinCosMultiToken: 0.45,
  stage1MinZMultiToken: 2.3,

  // Stage 1 anchor trigger for Stage 2 expansion
  anchorMinZ: 3.0,
  clusterMergeMinCenteredCos: 0.45,

  // Stage 2 unlinked semantic expansion gate
  stage2MinCenteredCos: 0.24,
  stage2MinCenteredZ: 2.2,
  stage2MinPrfZ: 2.8,
  stage2Limit: 12,
} as const;
