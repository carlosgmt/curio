import type Database from "better-sqlite3";
import type { ItemKind } from "@/db/v2/facets";
import { mapV2KindToLegacy } from "@/lib/v2/projection/legacyCard";
import type { OllamaEmbedClient } from "@/lib/v2/search/ollama";
import { searchV2Items, type V2SearchFilters } from "@/lib/v2/search/service";

function splitCsvParam(raw: string | null): string[] | undefined {
  if (!raw) return undefined;
  const parts = raw
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  return parts.length > 0 ? parts : undefined;
}

export async function executeV2SearchApi(
  db: Database.Database,
  ownerId: string,
  searchParams: URLSearchParams,
  options?: { client?: OllamaEmbedClient }
) {
  const query = searchParams.get("q") || "";
  const isSemanticParam = searchParams.get("semantic");
  const limitParam = parseInt(searchParams.get("limit") || "15", 10);
  const limit = Number.isNaN(limitParam) ? 15 : Math.min(100, Math.max(1, limitParam));

  const relatedParam = parseInt(searchParams.get("relatedLimit") || "10", 10);
  const relatedLimit = Number.isNaN(relatedParam) ? 10 : Math.min(30, Math.max(0, relatedParam));

  const filters: V2SearchFilters = {};
  const kinds = splitCsvParam(searchParams.get("kind"));
  const domains = splitCsvParam(searchParams.get("domain"));
  const stances = splitCsvParam(searchParams.get("stance"));
  const collectionId = searchParams.get("collectionId")?.trim();
  if (kinds) filters.kinds = kinds;
  if (domains) filters.domains = domains;
  if (stances) filters.stances = stances;
  if (collectionId) filters.collectionId = collectionId;

  const v2 = await searchV2Items(db, {
    ownerId,
    query,
    limit,
    relatedLimit,
    semantic: isSemanticParam !== "false",
    filters: Object.keys(filters).length > 0 ? filters : undefined,
    client: options?.client,
  });

  const legacyDirect = v2.directMatches.map((m) => {
    const legacy = mapV2KindToLegacy(m.kind as ItemKind, m.subtype);
    return {
      saveId: m.itemId,
      title: m.title,
      summary: m.subtitle ?? m.brandOrCreator ?? null,
      heroImageUrl: m.heroImageUrl,
      typePath: legacy.typePath,
      coreType: legacy.coreType,
      isPrivateMemo: false,
      score: m.score,
      semanticScore: Math.max(0, m.semanticCos),
      lexicalScore: m.ftsRank !== null ? 1 : 0,
      kind: m.kind,
      subtype: m.subtype,
      stance: m.stance,
      primaryDomain: m.primaryDomain,
      reasons: m.reasons,
      matchGroup: "direct" as const,
    };
  });

  const legacyRelated = v2.relatedItems.map((r) => {
    const legacy = mapV2KindToLegacy(r.kind as ItemKind, r.subtype);
    return {
      saveId: r.itemId,
      title: r.title,
      summary: r.brandOrCreator ?? null,
      heroImageUrl: r.heroImageUrl,
      typePath: legacy.typePath,
      coreType: legacy.coreType,
      isPrivateMemo: false,
      score: r.score,
      semanticScore: Math.max(0, r.centeredCos),
      lexicalScore: 0,
      kind: r.kind,
      subtype: r.subtype,
      stance: r.stance,
      primaryDomain: r.primaryDomain,
      edgeType: r.edgeType,
      reasons: r.reasons,
      matchGroup: "related" as const,
    };
  });

  const results = [...legacyDirect, ...legacyRelated];

  return {
    success: true,
    schemaVersion: 2 as const,
    query: v2.query,
    mode: v2.mode,
    anchorItemId: v2.anchorItemId,
    directMatches: v2.directMatches,
    relatedItems: v2.relatedItems,
    timingMs: v2.timingMs,
    count: results.length,
    results,
  };
}
