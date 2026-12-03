/**
 * Creator & Person Specialist Provider
 * Extracts verified biographical metadata: portrait, bio, birth/death years,
 * nationality, creative role (AUTHOR, DIRECTOR, MUSICIAN, ARTIST, DESIGNER,
 * ARCHITECT, WINERY, STUDIO), movements, website, and notable works via Wikipedia REST & Wikidata.
 */

export type CreatorRole =
  | "AUTHOR"
  | "DIRECTOR"
  | "MUSICIAN"
  | "ARTIST"
  | "DESIGNER"
  | "ARCHITECT"
  | "WINERY"
  | "STUDIO"
  | "CREATOR";

export interface ResolvedCreator {
  name: string;
  role: CreatorRole;
  typePath: string;
  coreType: "CREATOR";
  summary?: string;
  portraitUrl?: string | null;
  birthYear?: number;
  deathYear?: number;
  nationality?: string;
  movements?: string[];
  disciplines?: string[];
  websiteUrl?: string;
  bio?: string;
  notableWorks?: string[];
  canonicalExternalId: string;
  canonicalUrl: string;
  coreStructuredData: {
    name: string;
    role: string;
    birthYear?: number;
    deathYear?: number;
    nationality?: string;
    movements?: string[];
    disciplines?: string[];
    websiteUrl?: string;
    bio?: string;
    notableWorks?: string[];
    wikidataUri?: string;
  };
}

function getClaimIds(claims: Record<string, any>, prop: string): string[] {
  const arr = Array.isArray(claims[prop]) ? claims[prop] : [];
  const ids: string[] = [];
  for (const c of arr) {
    const id = c?.mainsnak?.datavalue?.value?.id;
    if (typeof id === "string" && /^Q\d+$/i.test(id)) ids.push(id);
  }
  return ids;
}

async function fetchCreatorWikidataClaims(
  qid: string | undefined,
  fetchFn: typeof fetch,
  timeoutMs: number
): Promise<{
  birthYear?: number;
  deathYear?: number;
  nationality?: string;
  movements?: string[];
  notableWorks?: string[];
  websiteUrl?: string;
}> {
  if (!qid || !/^Q\d+$/i.test(qid.trim())) return {};
  const cleanQid = qid.trim().toUpperCase();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), Math.min(timeoutMs, 2600));
  const headers = {
    "User-Agent": "Curio/3.2 (https://curio.local; creator-resolver)",
    Accept: "application/json",
  };
  try {
    const entRes = await fetchFn(
      `https://www.wikidata.org/w/api.php?action=wbgetentities&ids=${encodeURIComponent(
        cleanQid
      )}&props=claims&format=json`,
      { headers, signal: controller.signal }
    );
    if (!entRes.ok) return {};
    const entJson = await entRes.json();
    const claims = entJson?.entities?.[cleanQid]?.claims || {};

    const p569 = claims.P569?.[0]?.mainsnak?.datavalue?.value?.time;
    const p570 = claims.P570?.[0]?.mainsnak?.datavalue?.value?.time;
    const birthMatch = typeof p569 === "string" ? p569.match(/[+-]?(\d{4})/) : null;
    const deathMatch = typeof p570 === "string" ? p570.match(/[+-]?(\d{4})/) : null;
    const p856 = claims.P856?.[0]?.mainsnak?.datavalue?.value;
    const websiteUrl = typeof p856 === "string" && /^https?:\/\//i.test(p856) ? p856 : undefined;

    const natQids = getClaimIds(claims, "P27").slice(0, 1);
    const movQids = getClaimIds(claims, "P135").slice(0, 3);
    const workQids = getClaimIds(claims, "P800").slice(0, 5);
    const lookupIds = Array.from(new Set([...natQids, ...movQids, ...workQids]));

    const labelMap = new Map<string, string>();
    if (lookupIds.length > 0) {
      const lblRes = await fetchFn(
        `https://www.wikidata.org/w/api.php?action=wbgetentities&ids=${encodeURIComponent(
          lookupIds.join("|")
        )}&props=labels&languages=en&format=json`,
        { headers, signal: controller.signal }
      ).catch(() => null);
      if (lblRes && lblRes.ok) {
        const lblJson = await lblRes.json();
        for (const [k, v] of Object.entries<any>(lblJson?.entities || {})) {
          if (v?.labels?.en?.value) labelMap.set(k, String(v.labels.en.value));
        }
      }
    }

    return {
      ...(birthMatch ? { birthYear: parseInt(birthMatch[1], 10) } : {}),
      ...(deathMatch ? { deathYear: parseInt(deathMatch[1], 10) } : {}),
      ...(natQids.length && labelMap.get(natQids[0]) ? { nationality: labelMap.get(natQids[0]) } : {}),
      ...(movQids.length
        ? { movements: movQids.map((id) => labelMap.get(id)).filter((v): v is string => Boolean(v)) }
        : {}),
      ...(workQids.length
        ? { notableWorks: workQids.map((id) => labelMap.get(id)).filter((v): v is string => Boolean(v)) }
        : {}),
      ...(websiteUrl ? { websiteUrl } : {}),
    };
  } catch {
    return {};
  } finally {
    clearTimeout(timer);
  }
}

export async function resolveCreator(
  query: string,
  options?: { fetchFn?: typeof fetch; timeoutMs?: number; forcedRole?: string }
): Promise<ResolvedCreator | null> {
  const fetchFn = options?.fetchFn ?? fetch;
  const timeoutMs = options?.timeoutMs ?? 4000;

  const trimmed = query.trim();
  if (!trimmed) return null;

  const cleanName = trimmed
    .replace(
      /\b(?:author|writer|director|filmmaker|musician|singer|artist|painter|sculptor|architect|designer|winery|bodega|studio)\b/gi,
      ""
    )
    .trim();

  const titleVariations = [
    cleanName.replace(/\s+/g, "_"),
    trimmed.replace(/\s+/g, "_"),
    `${cleanName.replace(/\s+/g, "_")}_(writer)`,
    `${cleanName.replace(/\s+/g, "_")}_(director)`,
    `${cleanName.replace(/\s+/g, "_")}_(musician)`,
    `${cleanName.replace(/\s+/g, "_")}_(artist)`,
    `${cleanName.replace(/\s+/g, "_")}_(architect)`,
    `${cleanName.replace(/\s+/g, "_")}_(designer)`,
  ];

  let wikiData: any = null;
  let canonicalPageTitle = cleanName;

  for (const pageTitle of titleVariations) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);

      const url = `https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(pageTitle)}`;
      const res = await fetchFn(url, {
        signal: controller.signal,
        headers: {
          "User-Agent": "Curio/3.2 (https://github.com/curio-app; creator-resolver)",
          Accept: "application/json",
        },
      });
      clearTimeout(timer);

      if (res.ok) {
        const data = await res.json();
        if (data.title && data.type !== "disambiguation") {
          wikiData = data;
          canonicalPageTitle = data.titles?.canonical || pageTitle;
          break;
        }
      }
    } catch {
      // Continue next variation
    }
  }

  const name = wikiData?.title ? wikiData.title.replace(/\s*\([^)]+\)$/, "").trim() : trimmed;
  const description = wikiData?.description || "";
  const extract = wikiData?.extract || "";
  const portraitUrl = wikiData?.originalimage?.source || wikiData?.thumbnail?.source || null;

  const fullText = `${description} ${extract}`.toLowerCase();
  const forced = options?.forcedRole?.toUpperCase() as CreatorRole | undefined;
  let role: CreatorRole = "CREATOR";
  let typePath = "/person";

  if (forced && ["AUTHOR", "DIRECTOR", "MUSICIAN", "ARTIST", "DESIGNER", "ARCHITECT", "WINERY", "STUDIO"].includes(forced)) {
    role = forced;
    typePath = `/person/${forced.toLowerCase()}`;
  } else if (/\b(?:architect|architecture studio|arquitecto)\b/i.test(fullText)) {
    role = "ARCHITECT";
    typePath = "/person/architect";
  } else if (/\b(?:industrial designer|furniture designer|fashion designer|graphic designer|product designer|diseñador)\b/i.test(fullText)) {
    role = "DESIGNER";
    typePath = "/person/designer";
  } else if (/\b(?:winery|vineyard estate|wine producer|bodega|negociant)\b/i.test(fullText)) {
    role = "WINERY";
    typePath = "/person/winery";
  } else if (/\b(?:video game developer|game studio|game developer|animation studio|design studio)\b/i.test(fullText)) {
    role = "STUDIO";
    typePath = "/person/studio";
  } else if (/\b(?:filmmaker|film director|movie director|cinema director|screenwriter)\b/i.test(fullText)) {
    role = "DIRECTOR";
    typePath = "/person/director";
  } else if (/\b(?:musician|singer|songwriter|composer|conductor|pianist|guitarist|trumpeter|bassist|drummer|vocalist|band)\b/i.test(fullText)) {
    role = "MUSICIAN";
    typePath = "/person/musician";
  } else if (/\b(?:painter|sculptor|printmaker|illustrator|visual artist|ceramicist|photographer)\b/i.test(fullText)) {
    role = "ARTIST";
    typePath = "/person/artist";
  } else if (/\b(?:author|writer|novelist|poet|playwright|essayist|biographer)\b/i.test(fullText)) {
    role = "AUTHOR";
    typePath = "/person/author";
  }

  let birthYear: number | undefined;
  let deathYear: number | undefined;

  const yearsMatch = description.match(/\b(1[6789]\d\d|20[0-2]\d)\s*[–—\-]\s*(1[6789]\d\d|20[0-2]\d|\b)/);
  if (yearsMatch) {
    birthYear = parseInt(yearsMatch[1], 10);
    if (yearsMatch[2]) deathYear = parseInt(yearsMatch[2], 10);
  } else {
    const singleYear = (description || extract).match(/\bborn\s+(?:in\s+)?(1[6789]\d\d|20[0-2]\d)\b/i);
    if (singleYear) birthYear = parseInt(singleYear[1], 10);
  }

  const nationalityMatch = description.match(
    /\b(English|British|American|French|Spanish|German|Italian|Japanese|Russian|Irish|Scottish|Canadian|Australian|Mexican|Argentine|Brazilian|Swedish|Norwegian|Danish|Dutch|Portuguese|Polish|Greek|Austrian|Swiss|Chinese|Korean|Indian|Finnish|Belgian)\b/i
  );
  let nationality = nationalityMatch ? nationalityMatch[1] : undefined;

  const notableWorks: string[] = [];
  const quotes = extract.match(/"([^"]+)"|'([^']+)'/g);
  if (quotes) {
    quotes.forEach((q: string) => {
      const clean = q.replace(/['"]/g, "").trim();
      if (clean.length > 2 && clean.length < 60 && !notableWorks.includes(clean)) {
        notableWorks.push(clean);
      }
    });
  }

  const wd = await fetchCreatorWikidataClaims(wikiData?.wikibase_item, fetchFn, timeoutMs);
  birthYear = birthYear ?? wd.birthYear;
  deathYear = deathYear ?? wd.deathYear;
  nationality = nationality ?? wd.nationality;
  const mergedWorks = Array.from(new Set([...(wd.notableWorks ?? []), ...notableWorks])).slice(0, 5);

  const canonicalUrl =
    wikiData?.content_urls?.desktop?.page || `https://en.wikipedia.org/wiki/${canonicalPageTitle}`;
  const canonicalExternalId = wikiData?.wikibase_item || `creator:${canonicalPageTitle}`;

  return {
    name,
    role,
    typePath,
    coreType: "CREATOR",
    summary: extract.slice(0, 320) + (extract.length > 320 ? "..." : ""),
    portraitUrl,
    birthYear,
    deathYear,
    nationality,
    ...(wd.movements?.length ? { movements: wd.movements } : {}),
    ...(wd.websiteUrl ? { websiteUrl: wd.websiteUrl } : {}),
    bio: extract,
    notableWorks: mergedWorks,
    canonicalExternalId,
    canonicalUrl,
    coreStructuredData: {
      name,
      role,
      birthYear,
      deathYear,
      nationality,
      ...(wd.movements?.length ? { movements: wd.movements } : {}),
      ...(wd.websiteUrl ? { websiteUrl: wd.websiteUrl } : {}),
      bio: extract,
      notableWorks: mergedWorks,
      wikidataUri: wikiData?.wikibase_item ? `https://www.wikidata.org/wiki/${wikiData.wikibase_item}` : undefined,
    },
  };
}
