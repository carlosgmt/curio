/**
 * Artwork & Museum Specialist Provider
 * Queries The Metropolitan Museum of Art Collection API, Art Institute of Chicago API (IIIF),
 * and Wikidata / Wikimedia Commons without fabricated fallback metadata.
 */

export interface ResolvedArtwork {
  title: string;
  artist?: string;
  yearCreated?: string;
  medium?: string;
  dimensionsCm?: string;
  movement?: string;
  collectionOrMuseum?: string;
  accessionNumber?: string;
  iiifImageUrl?: string;
  heroImageUrl?: string | null;
  summary?: string;
  typePath: "/product/art";
  coreType: "ART";
  canonicalExternalId: string;
  canonicalUrl: string;
  metObjectId?: string;
  aicId?: string;
  wikidataQid?: string;
}

function getClaimEntityIds(claims: Record<string, any>, prop: string): string[] {
  const arr = Array.isArray(claims[prop]) ? claims[prop] : [];
  const ids: string[] = [];
  for (const c of arr) {
    const id = c?.mainsnak?.datavalue?.value?.id;
    if (typeof id === "string" && /^Q\d+$/i.test(id)) ids.push(id);
  }
  return ids;
}

async function resolveFromMet(
  query: string,
  fetchFn: typeof fetch,
  signal: AbortSignal
): Promise<ResolvedArtwork | null> {
  const searchUrl = `https://collectionapi.metmuseum.org/public/collection/v1/search?hasImages=true&q=${encodeURIComponent(
    query
  )}`;
  const searchRes = await fetchFn(searchUrl, { signal });
  if (!searchRes.ok) return null;
  const searchJson = await searchRes.json();
  const ids: number[] = Array.isArray(searchJson?.objectIDs) ? searchJson.objectIDs.slice(0, 5) : [];
  if (ids.length === 0) return null;

  for (const objId of ids) {
    const objRes = await fetchFn(
      `https://collectionapi.metmuseum.org/public/collection/v1/objects/${objId}`,
      { signal }
    ).catch(() => null);
    if (!objRes || !objRes.ok) continue;
    const obj = await objRes.json();
    if (!obj?.title) continue;
    const heroImageUrl = obj.primaryImageSmall || obj.primaryImage || null;
    if (!heroImageUrl && ids.length > 1) continue;

    return {
      title: String(obj.title),
      artist: obj.artistDisplayName ? String(obj.artistDisplayName) : undefined,
      yearCreated: obj.objectDate ? String(obj.objectDate) : undefined,
      medium: obj.medium ? String(obj.medium) : undefined,
      dimensionsCm: obj.dimensions ? String(obj.dimensions) : undefined,
      movement: obj.classification ? String(obj.classification) : undefined,
      collectionOrMuseum: "The Metropolitan Museum of Art",
      accessionNumber: obj.accessionNumber ? String(obj.accessionNumber) : undefined,
      heroImageUrl,
      summary: [obj.artistDisplayName, obj.objectDate, obj.medium, "The Metropolitan Museum of Art"]
        .filter(Boolean)
        .join(" · "),
      typePath: "/product/art",
      coreType: "ART",
      canonicalExternalId: `met:${objId}`,
      canonicalUrl: obj.objectURL || `https://www.metmuseum.org/art/collection/search/${objId}`,
      metObjectId: String(objId),
    };
  }
  return null;
}

async function resolveFromArtic(
  query: string,
  fetchFn: typeof fetch,
  signal: AbortSignal
): Promise<ResolvedArtwork | null> {
  const url = `https://api.artic.edu/api/v1/artworks/search?q=${encodeURIComponent(
    query
  )}&limit=3&fields=id,title,artist_title,date_display,medium_display,dimensions,image_id,style_title,main_reference_number`;
  const res = await fetchFn(url, { signal });
  if (!res.ok) return null;
  const json = await res.json();
  const rows: any[] = Array.isArray(json?.data) ? json.data : [];
  const best = rows.find((r) => r?.image_id) ?? rows[0];
  if (!best?.id || !best?.title) return null;

  const iiifUrl = best.image_id
    ? `https://www.artic.edu/iiif/2/${best.image_id}/full/843,/0/default.jpg`
    : undefined;

  return {
    title: String(best.title),
    artist: best.artist_title ? String(best.artist_title) : undefined,
    yearCreated: best.date_display ? String(best.date_display) : undefined,
    medium: best.medium_display ? String(best.medium_display) : undefined,
    dimensionsCm: best.dimensions ? String(best.dimensions) : undefined,
    movement: best.style_title ? String(best.style_title) : undefined,
    collectionOrMuseum: "Art Institute of Chicago",
    accessionNumber: best.main_reference_number ? String(best.main_reference_number) : undefined,
    ...(iiifUrl ? { iiifImageUrl: iiifUrl } : {}),
    heroImageUrl: iiifUrl ?? null,
    summary: [best.artist_title, best.date_display, best.medium_display, "Art Institute of Chicago"]
      .filter(Boolean)
      .join(" · "),
    typePath: "/product/art",
    coreType: "ART",
    canonicalExternalId: `aic:${best.id}`,
    canonicalUrl: `https://www.artic.edu/artworks/${best.id}`,
    aicId: String(best.id),
  };
}

async function resolveFromWikidata(
  query: string,
  qidHint: string | undefined,
  fetchFn: typeof fetch,
  signal: AbortSignal
): Promise<ResolvedArtwork | null> {
  const headers = {
    "User-Agent": "Curio/3.2 (https://curio.local; artwork-resolver)",
    Accept: "application/json",
  };
  let qid = qidHint?.match(/Q\d+/i)?.[0]?.toUpperCase();
  let searchSnippet: string | undefined;

  if (!qid) {
    const searchUrl = `https://www.wikidata.org/w/api.php?action=wbsearchentities&search=${encodeURIComponent(
      query
    )}&language=en&uselang=en&format=json&limit=5`;
    const sRes = await fetchFn(searchUrl, { headers, signal });
    if (!sRes.ok) return null;
    const sJson = await sRes.json();
    const hit =
      (sJson?.search || []).find((c: any) =>
        /\b(?:painting|sculpture|artwork|fresco|drawing|print|installation|photograph|mural)\b/i.test(
          `${c.description || ""}`
        )
      ) ?? sJson?.search?.[0];
    if (!hit?.id) return null;
    qid = String(hit.id).toUpperCase();
    searchSnippet = hit.description;
  }

  const entUrl = `https://www.wikidata.org/w/api.php?action=wbgetentities&ids=${encodeURIComponent(
    qid
  )}&props=claims|labels|descriptions&languages=en&format=json`;
  const entRes = await fetchFn(entUrl, { headers, signal });
  if (!entRes.ok) return null;
  const entJson = await entRes.json();
  const entity = entJson?.entities?.[qid];
  if (!entity) return null;

  const claims = entity.claims || {};
  const artistQids = getClaimEntityIds(claims, "P170").slice(0, 2);
  const collectionQids = [...getClaimEntityIds(claims, "P195"), ...getClaimEntityIds(claims, "P276")].slice(0, 2);
  const materialQids = getClaimEntityIds(claims, "P186").slice(0, 2);
  const movementQids = getClaimEntityIds(claims, "P135").slice(0, 1);

  const related = Array.from(new Set([...artistQids, ...collectionQids, ...materialQids, ...movementQids]));
  const labelMap = new Map<string, string>();
  if (related.length > 0) {
    const lRes = await fetchFn(
      `https://www.wikidata.org/w/api.php?action=wbgetentities&ids=${encodeURIComponent(
        related.join("|")
      )}&props=labels&languages=en&format=json`,
      { headers, signal }
    ).catch(() => null);
    if (lRes && lRes.ok) {
      const lJson = await lRes.json();
      for (const [k, v] of Object.entries<any>(lJson?.entities || {})) {
        if (v?.labels?.en?.value) labelMap.set(k, String(v.labels.en.value));
      }
    }
  }

  const p571Time = claims.P571?.[0]?.mainsnak?.datavalue?.value?.time;
  const yMatch = typeof p571Time === "string" ? p571Time.match(/[+-]?(\d{4})/) : null;
  const p18File = claims.P18?.[0]?.mainsnak?.datavalue?.value;
  const heroImageUrl =
    typeof p18File === "string" && p18File.trim()
      ? `https://commons.wikimedia.org/wiki/Special:FilePath/${encodeURIComponent(p18File.trim())}?width=800`
      : null;
  const accessionNumber = claims.P217?.[0]?.mainsnak?.datavalue?.value;

  const title = entity.labels?.en?.value || query;
  const artist = artistQids.map((id) => labelMap.get(id)).filter(Boolean).join(", ") || undefined;
  const collectionOrMuseum =
    collectionQids.map((id) => labelMap.get(id)).find(Boolean) || undefined;
  const medium = materialQids.map((id) => labelMap.get(id)).filter(Boolean).join(", ") || undefined;
  const movement = movementQids.map((id) => labelMap.get(id)).filter(Boolean)[0] || undefined;

  return {
    title,
    ...(artist ? { artist } : {}),
    ...(yMatch ? { yearCreated: yMatch[1] } : {}),
    ...(medium ? { medium } : {}),
    ...(movement ? { movement } : {}),
    ...(collectionOrMuseum ? { collectionOrMuseum } : {}),
    ...(typeof accessionNumber === "string" ? { accessionNumber } : {}),
    heroImageUrl,
    summary: entity.descriptions?.en?.value || searchSnippet,
    typePath: "/product/art",
    coreType: "ART",
    canonicalExternalId: `wikidata:${qid}`,
    canonicalUrl: `https://www.wikidata.org/wiki/${qid}`,
    wikidataQid: qid,
  };
}

async function searchFromMet(
  query: string,
  limit: number,
  fetchFn: typeof fetch,
  signal: AbortSignal
): Promise<ResolvedArtwork[]> {
  const searchUrl = `https://collectionapi.metmuseum.org/public/collection/v1/search?hasImages=true&q=${encodeURIComponent(
    query
  )}`;
  const searchRes = await fetchFn(searchUrl, { signal });
  if (!searchRes.ok) return [];
  const searchJson = await searchRes.json();
  const ids: number[] = Array.isArray(searchJson?.objectIDs)
    ? searchJson.objectIDs.slice(0, Math.max(limit, 4))
    : [];
  if (ids.length === 0) return [];

  const results: ResolvedArtwork[] = [];
  for (const objId of ids) {
    if (results.length >= limit) break;
    const objRes = await fetchFn(
      `https://collectionapi.metmuseum.org/public/collection/v1/objects/${objId}`,
      { signal }
    ).catch(() => null);
    if (!objRes || !objRes.ok) continue;
    const obj = await objRes.json();
    if (!obj?.title) continue;
    const heroImageUrl = obj.primaryImageSmall || obj.primaryImage || null;
    results.push({
      title: String(obj.title),
      artist: obj.artistDisplayName ? String(obj.artistDisplayName) : undefined,
      yearCreated: obj.objectDate ? String(obj.objectDate) : undefined,
      medium: obj.medium ? String(obj.medium) : undefined,
      dimensionsCm: obj.dimensions ? String(obj.dimensions) : undefined,
      movement: obj.classification ? String(obj.classification) : undefined,
      collectionOrMuseum: "The Metropolitan Museum of Art",
      accessionNumber: obj.accessionNumber ? String(obj.accessionNumber) : undefined,
      heroImageUrl,
      summary: [obj.artistDisplayName, obj.objectDate, obj.medium, "The Metropolitan Museum of Art"]
        .filter(Boolean)
        .join(" · "),
      typePath: "/product/art",
      coreType: "ART",
      canonicalExternalId: `met:${objId}`,
      canonicalUrl: obj.objectURL || `https://www.metmuseum.org/art/collection/search/${objId}`,
      metObjectId: String(objId),
    });
  }
  return results;
}

async function searchFromArtic(
  query: string,
  limit: number,
  fetchFn: typeof fetch,
  signal: AbortSignal
): Promise<ResolvedArtwork[]> {
  const url = `https://api.artic.edu/api/v1/artworks/search?q=${encodeURIComponent(
    query
  )}&limit=${Math.max(limit, 3)}&fields=id,title,artist_title,date_display,medium_display,dimensions,image_id,style_title,main_reference_number`;
  const res = await fetchFn(url, { signal });
  if (!res.ok) return [];
  const json = await res.json();
  const rows: any[] = Array.isArray(json?.data) ? json.data : [];
  const out: ResolvedArtwork[] = [];
  for (const best of rows) {
    if (out.length >= limit) break;
    if (!best?.id || !best?.title) continue;
    const iiifUrl = best.image_id
      ? `https://www.artic.edu/iiif/2/${best.image_id}/full/843,/0/default.jpg`
      : undefined;
    out.push({
      title: String(best.title),
      artist: best.artist_title ? String(best.artist_title) : undefined,
      yearCreated: best.date_display ? String(best.date_display) : undefined,
      medium: best.medium_display ? String(best.medium_display) : undefined,
      dimensionsCm: best.dimensions ? String(best.dimensions) : undefined,
      movement: best.style_title ? String(best.style_title) : undefined,
      collectionOrMuseum: "Art Institute of Chicago",
      accessionNumber: best.main_reference_number ? String(best.main_reference_number) : undefined,
      ...(iiifUrl ? { iiifImageUrl: iiifUrl } : {}),
      heroImageUrl: iiifUrl ?? null,
      summary: [best.artist_title, best.date_display, best.medium_display, "Art Institute of Chicago"]
        .filter(Boolean)
        .join(" · "),
      typePath: "/product/art",
      coreType: "ART",
      canonicalExternalId: `aic:${best.id}`,
      canonicalUrl: `https://www.artic.edu/artworks/${best.id}`,
      aicId: String(best.id),
    });
  }
  return out;
}

export async function searchArtworks(
  query: string,
  options?: {
    limit?: number;
    fetchFn?: typeof fetch;
    timeoutMs?: number;
  }
): Promise<ResolvedArtwork[]> {
  const cleanQuery = query.trim();
  if (!cleanQuery) return [];
  const limit = Math.max(1, Math.min(options?.limit ?? 6, 10));
  const fetchFn = options?.fetchFn ?? fetch;
  const timeoutMs = options?.timeoutMs ?? 5000;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const [met, artic] = await Promise.all([
      searchFromMet(cleanQuery, 3, fetchFn, controller.signal).catch(() => []),
      searchFromArtic(cleanQuery, 3, fetchFn, controller.signal).catch(() => []),
    ]);
    const combined: ResolvedArtwork[] = [];
    const seen = new Set<string>();
    for (const item of [...met, ...artic]) {
      const key = `${item.title.trim().toLowerCase()}|${(item.artist ?? "").trim().toLowerCase()}`;
      if (seen.has(key)) continue;
      seen.add(key);
      combined.push(item);
      if (combined.length >= limit) break;
    }
    if (combined.length === 0) {
      const wiki = await resolveFromWikidata(cleanQuery, undefined, fetchFn, controller.signal).catch(() => null);
      if (wiki) combined.push(wiki);
    }
    return combined;
  } finally {
    clearTimeout(timer);
  }
}

export async function resolveArtwork(
  query: string,
  options?: {
    artistHint?: string | null;
    wikidataUriHint?: string | null;
    fetchFn?: typeof fetch;
    timeoutMs?: number;
  }
): Promise<ResolvedArtwork | null> {
  const cleanQuery = options?.artistHint ? `${query} ${options.artistHint}`.trim() : query.trim();
  if (!cleanQuery) return null;

  const fetchFn = options?.fetchFn ?? fetch;
  const timeoutMs = options?.timeoutMs ?? 4500;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const met = await resolveFromMet(cleanQuery, fetchFn, controller.signal).catch(() => null);
    if (met) return met;

    const artic = await resolveFromArtic(cleanQuery, fetchFn, controller.signal).catch(() => null);
    if (artic) return artic;

    const wiki = await resolveFromWikidata(
      query.trim(),
      options?.wikidataUriHint ?? undefined,
      fetchFn,
      controller.signal
    ).catch(() => null);
    if (wiki) return wiki;

    return null;
  } finally {
    clearTimeout(timer);
  }
}
