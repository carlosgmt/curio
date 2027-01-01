import type Database from "better-sqlite3";
import type { CollectionQuerySpec } from "@/db/v2/facets";
import { getLocalLlmConfig, isLocalLlmDisabled } from "@/lib/llm/client";
import {
  addItemToCollection,
  createCollection,
  refreshOwnerCollectionCounts,
  updateCollection,
  type CollectionRow,
} from "@/lib/v2/collections/service";
import { checkpointWalAfterSync } from "@/lib/v2/collections/defaults";
import { scheduleDebouncedV2Drain } from "@/lib/v2/jobs/drainer";

export type V2InstagramTopicSlug =
  | "instagram-watches"
  | "instagram-places"
  | "instagram-style"
  | "instagram-art"
  | "instagram-objects"
  | "instagram-food"
  | "instagram-culture";

export interface V2InstagramTopicDefinition {
  slug: V2InstagramTopicSlug;
  title: string;
  description: string;
  querySpec?: CollectionQuerySpec;
}

export const V2_INSTAGRAM_TOPIC_DEFINITIONS: V2InstagramTopicDefinition[] = [
  {
    slug: "instagram-watches",
    title: "Watches",
    description: "Saved horology, watch references, and strap inspiration.",
    querySpec: { sources: ["instagram"], kinds: ["product"], subtypes: ["watch"] },
  },
  {
    slug: "instagram-places",
    title: "Places",
    description: "Restaurants, cafes, hotels, and stops saved from Instagram.",
    querySpec: { sources: ["instagram"], kinds: ["place"] },
  },
  {
    slug: "instagram-style",
    title: "Style & Gear",
    description: "Menswear, garments, footwear, and outfit references.",
    querySpec: { sources: ["instagram"], kinds: ["garment", "outfit"] },
  },
  {
    slug: "instagram-art",
    title: "Art & Visuals",
    description: "Photography, design objects, illustrations, and visual inspiration.",
    querySpec: { sources: ["instagram"], kinds: ["artwork"] },
  },
  {
    slug: "instagram-objects",
    title: "Objects & Tech",
    description: "Products, home objects, and electronics.",
  },
  {
    slug: "instagram-food",
    title: "Food & Drink",
    description: "Recipes, wine, coffee, and culinary saves.",
    querySpec: { sources: ["instagram"], kinds: ["recipe", "wine"] },
  },
  {
    slug: "instagram-culture",
    title: "Culture & Notes",
    description: "Quotes, links, books, films, and music saved from Instagram.",
    querySpec: {
      sources: ["instagram"],
      kinds: ["book", "film", "music", "game", "note", "creator"],
    },
  },
];

const ALLOWED_TOPIC_SLUGS = new Set<V2InstagramTopicSlug>(
  V2_INSTAGRAM_TOPIC_DEFINITIONS.map((d) => d.slug)
);

export interface OrganizedTopicSummary {
  slug: string;
  title: string;
  count: number;
}

interface InstagramItemRow {
  id: string;
  kind: string;
  subtype: string | null;
  title: string;
  summary: string | null;
  brand_or_creator: string | null;
  facets_json: string;
  tags_csv: string | null;
}

function classifyInstagramRowDeterministic(
  row: InstagramItemRow
): { slug: V2InstagramTopicSlug | null; ambiguous: boolean } {
  const kind = row.kind;
  const subtype = (row.subtype ?? "").toLowerCase();
  const tags = (row.tags_csv ?? "")
    .toLowerCase()
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  const probe = `${row.title} ${row.summary ?? ""} ${tags.join(" ")}`.toLowerCase();

  if (kind === "place") {
    return { slug: "instagram-places", ambiguous: false };
  }
  if (kind === "garment" || kind === "outfit" || (kind === "product" && subtype === "garment")) {
    return { slug: "instagram-style", ambiguous: false };
  }
  if (kind === "recipe" || kind === "wine" || (kind === "product" && subtype === "beverage")) {
    return { slug: "instagram-food", ambiguous: false };
  }
  if (kind === "product" && subtype === "watch") {
    return { slug: "instagram-watches", ambiguous: false };
  }
  if (
    kind === "book" ||
    kind === "film" ||
    kind === "music" ||
    kind === "game" ||
    kind === "note" ||
    kind === "creator" ||
    (kind === "media_clip" && subtype === "link")
  ) {
    return { slug: "instagram-culture", ambiguous: false };
  }
  if (kind === "artwork") {
    return { slug: "instagram-art", ambiguous: false };
  }
  if (kind === "product" || kind === "software" || kind === "kit") {
    if (/\b(watch|horology|caliber|rolex|omega|seiko|cartier|tudor)\b/.test(probe)) {
      return { slug: "instagram-watches", ambiguous: false };
    }
    return { slug: "instagram-objects", ambiguous: false };
  }

  // Media clips: check strong keyword signals first before marking ambiguous for LLM
  if (/\b(watch|horology|caliber|rolex|omega|seiko|cartier|tudor)\b/.test(probe)) {
    return { slug: "instagram-watches", ambiguous: false };
  }
  if (/\b(restaurant|cafe|café|hotel|bistro|bar|granada|madrid|zurich|zürich|barcelona|travel)\b/.test(probe)) {
    return { slug: "instagram-places", ambiguous: false };
  }
  if (/\b(outfit|menswear|streetwear|jacket|coat|sneaker|boots|trousers|selvedge|lookbook)\b/.test(probe)) {
    return { slug: "instagram-style", ambiguous: false };
  }
  if (/\b(recipe|receta|ingredients|ingredientes|wine|vino|espresso|coffee|pasta|baking)\b/.test(probe)) {
    return { slug: "instagram-food", ambiguous: false };
  }
  if (/\b(book|novel|film|movie|cinema|vinyl|album|quote|philosophy)\b/.test(probe)) {
    return { slug: "instagram-culture", ambiguous: false };
  }

  return {
    slug: subtype === "image" || subtype === "photo" ? "instagram-art" : null,
    ambiguous: true,
  };
}

async function classifyBatchWithOllamaChat(
  items: InstagramItemRow[],
  opts?: {
    fetchFn?: typeof fetch;
    ollamaBaseUrl?: string;
    model?: string;
    timeoutMs?: number;
  }
): Promise<Map<string, V2InstagramTopicSlug>> {
  const out = new Map<string, V2InstagramTopicSlug>();
  if (items.length === 0) return out;

  const fetchFn = opts?.fetchFn ?? fetch;
  if (isLocalLlmDisabled(fetchFn) && !opts?.ollamaBaseUrl) {
    return out;
  }

  const cfg = getLocalLlmConfig();
  const ollamaRoot = (opts?.ollamaBaseUrl ?? cfg.baseUrl)
    .replace(/\/v1\/?$/, "")
    .replace(/\/+$/, "");
  const model = opts?.model ?? cfg.model ?? "gemma4:12b-it-qat";
  const timeoutMs = opts?.timeoutMs ?? 25000;

  let attemptedModelLoad = false;
  try {
    const compactPayload = items.map((it) => ({
      id: it.id,
      title: it.title.slice(0, 120),
      creator: (it.brand_or_creator ?? "").slice(0, 60),
      summary: (it.summary ?? "").slice(0, 200),
      tags: (it.tags_csv ?? "").slice(0, 120),
    }));

    const systemPrompt = `Classify each Instagram saved post into its best topic slug.
Allowed topic slugs:
- "instagram-watches" (watches, horology, straps)
- "instagram-places" (restaurants, cafes, hotels, cities, travel spots)
- "instagram-style" (menswear, garments, shoes, outfits)
- "instagram-art" (photography, visual art, architecture, graphic design, illustrations)
- "instagram-objects" (gadgets, home objects, furniture, industrial design, tools, software)
- "instagram-food" (recipes, cooking, wine, coffee, drinks)
- "instagram-culture" (books, films, music, quotes, essays, games)
Return strict JSON: {"assignments":[{"id":"<item id>","topic":"<allowed slug>"}]}`;

    attemptedModelLoad = true;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetchFn(`${ollamaRoot}/api/chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          model,
          stream: false,
          think: false,
          format: "json",
          messages: [
            { role: "system", content: systemPrompt },
            { role: "user", content: JSON.stringify(compactPayload) },
          ],
          options: { temperature: 0.1 },
        }),
        signal: controller.signal,
      });

      if (res.ok) {
        const data = (await res.json().catch(() => null)) as any;
        const rawContent: string | undefined =
          data?.message?.content ?? data?.choices?.[0]?.message?.content;
        if (typeof rawContent === "string") {
          const cleaned = rawContent
            .replace(/^```json\s*/i, "")
            .replace(/\s*```$/, "")
            .trim();
          const parsed = JSON.parse(cleaned) as {
            assignments?: Array<{ id?: string; topic?: string }>;
          };
          for (const entry of parsed.assignments ?? []) {
            if (
              typeof entry?.id === "string" &&
              typeof entry?.topic === "string" &&
              ALLOWED_TOPIC_SLUGS.has(entry.topic as V2InstagramTopicSlug)
            ) {
              out.set(entry.id, entry.topic as V2InstagramTopicSlug);
            }
          }
        }
      }
    } finally {
      clearTimeout(timer);
    }
  } catch {
    // Graceful fallback to deterministic buckets when Ollama is unreachable
  } finally {
    if (attemptedModelLoad) {
      try {
        await fetchFn(`${ollamaRoot}/api/chat`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            model,
            messages: [],
            stream: false,
            think: false,
            keep_alive: 0,
          }),
          signal: AbortSignal.timeout(3000),
        });
      } catch {
        // Non-fatal release
      }
    }
  }

  return out;
}

export async function handleV2OrganizeInstagramTopics(
  db: Database.Database,
  ownerId: string,
  opts?: {
    fetchFn?: typeof fetch;
    ollamaBaseUrl?: string;
    model?: string;
    maxLlmItems?: number;
  }
): Promise<{
  ensured: number;
  classifiedWithLlm: number;
  topics: OrganizedTopicSummary[];
}> {
  const igItems = db
    .prepare(
      `SELECT
         i.id,
         i.kind,
         i.subtype,
         i.title,
         i.summary,
         i.brand_or_creator,
         i.facets_json,
         (SELECT group_concat(t.tag, ',') FROM item_tags t WHERE t.item_id = i.id) AS tags_csv
       FROM items i
       WHERE i.owner_id = ?
         AND i.archived_at IS NULL
         AND i.is_encrypted = 0
         AND (
           EXISTS (
             SELECT 1 FROM item_observations o
             WHERE o.item_id = i.id
               AND o.source_system = 'instagram'
               AND o.deleted_upstream_at IS NULL
           )
           OR EXISTS (
             SELECT 1 FROM item_tags t
             WHERE t.item_id = i.id AND lower(t.tag) = 'instagram'
           )
         )
       ORDER BY i.created_at DESC`
    )
    .all(ownerId) as InstagramItemRow[];

  if (igItems.length === 0) {
    return { ensured: 0, classifiedWithLlm: 0, topics: [] };
  }

  let igRoot = db
    .prepare(`SELECT * FROM collections WHERE owner_id = ? AND slug = 'instagram-saves' LIMIT 1`)
    .get(ownerId) as CollectionRow | undefined;

  if (!igRoot) {
    igRoot = createCollection(db, ownerId, {
      title: "Instagram Saves",
      slug: "instagram-saves",
      description: "Saved visual references, places, recipes, and notes from Instagram.",
      visibility: "PRIVATE",
      querySpec: { sources: ["instagram"] },
    });
  }

  const existingTopicCols = db
    .prepare(`SELECT * FROM collections WHERE owner_id = ? AND slug LIKE 'instagram-%'`)
    .all(ownerId) as CollectionRow[];
  const colBySlug = new Map<string, CollectionRow>(
    existingTopicCols.map((c) => [c.slug, c])
  );

  // Check items already manually/previously linked to a specific instagram-* topic board
  const alreadyAssignedIds = new Set<string>();
  const topicIds = existingTopicCols
    .filter((c) => ALLOWED_TOPIC_SLUGS.has(c.slug as V2InstagramTopicSlug))
    .map((c) => c.id);
  if (topicIds.length > 0) {
    const ph = topicIds.map(() => "?").join(",");
    const existingLinks = db
      .prepare(
        `SELECT item_id, c.slug
         FROM collection_items ci
         JOIN collections c ON c.id = ci.collection_id
         WHERE ci.collection_id IN (${ph}) AND ci.membership_mode = 'include'`
      )
      .all(...topicIds) as Array<{ item_id: string; slug: string }>;
    for (const r of existingLinks) {
      alreadyAssignedIds.add(r.item_id);
    }
  }

  const bucketItems = new Map<V2InstagramTopicSlug, Set<string>>();
  for (const def of V2_INSTAGRAM_TOPIC_DEFINITIONS) {
    bucketItems.set(def.slug, new Set());
  }

  const ambiguousRows: InstagramItemRow[] = [];
  const fallbackSlugByItem = new Map<string, V2InstagramTopicSlug | null>();

  for (const row of igItems) {
    const det = classifyInstagramRowDeterministic(row);
    if (!det.ambiguous && det.slug) {
      bucketItems.get(det.slug)?.add(row.id);
    } else {
      fallbackSlugByItem.set(row.id, det.slug);
      if (!alreadyAssignedIds.has(row.id)) {
        ambiguousRows.push(row);
      } else if (det.slug) {
        bucketItems.get(det.slug)?.add(row.id);
      }
    }
  }

  const maxLlmItems = Math.max(0, opts?.maxLlmItems ?? 24);
  const llmBatch = ambiguousRows.slice(0, maxLlmItems);
  const llmMap = await classifyBatchWithOllamaChat(llmBatch, {
    fetchFn: opts?.fetchFn,
    ollamaBaseUrl: opts?.ollamaBaseUrl,
    model: opts?.model,
  });

  let classifiedWithLlm = 0;
  for (const row of ambiguousRows) {
    const chosen = llmMap.get(row.id) ?? fallbackSlugByItem.get(row.id) ?? "instagram-art";
    if (llmMap.has(row.id)) {
      classifiedWithLlm++;
    }
    bucketItems.get(chosen)?.add(row.id);
  }

  // Also include pre-existing collection_items links in bucket counts
  if (topicIds.length > 0) {
    const ph = topicIds.map(() => "?").join(",");
    const existingLinks = db
      .prepare(
        `SELECT ci.item_id, c.slug
         FROM collection_items ci
         JOIN collections c ON c.id = ci.collection_id
         JOIN items i ON i.id = ci.item_id
         WHERE ci.collection_id IN (${ph})
           AND ci.membership_mode = 'include'
           AND i.archived_at IS NULL`
      )
      .all(...topicIds) as Array<{ item_id: string; slug: V2InstagramTopicSlug }>;
    for (const link of existingLinks) {
      bucketItems.get(link.slug)?.add(link.item_id);
    }
  }

  let ensured = 0;
  const topics: OrganizedTopicSummary[] = [];

  for (let idx = 0; idx < V2_INSTAGRAM_TOPIC_DEFINITIONS.length; idx++) {
    const def = V2_INSTAGRAM_TOPIC_DEFINITIONS[idx];
    const matchedIds = bucketItems.get(def.slug) ?? new Set<string>();
    if (matchedIds.size === 0) continue;

    let col = colBySlug.get(def.slug);
    const desiredSpecJson = def.querySpec ? JSON.stringify(def.querySpec) : null;

    if (!col) {
      col = createCollection(db, ownerId, {
        title: def.title,
        slug: def.slug,
        description: def.description,
        parentId: igRoot.id,
        positionIndex: idx,
        visibility: "PRIVATE",
        querySpec: def.querySpec ?? null,
      });
      colBySlug.set(def.slug, col);
      ensured++;
    } else if (
      col.parent_id !== igRoot.id ||
      (col.query_spec_json ?? null) !== desiredSpecJson
    ) {
      const updated = updateCollection(db, col.id, ownerId, {
        parentId: igRoot.id,
        querySpec: def.querySpec ?? null,
      });
      if (updated) {
        col = updated;
        colBySlug.set(def.slug, updated);
      }
      ensured++;
    }

    for (const itemId of matchedIds) {
      addItemToCollection(db, col.id, itemId);
    }

    topics.push({
      slug: def.slug,
      title: def.title,
      count: matchedIds.size,
    });
  }

  refreshOwnerCollectionCounts(db, ownerId);
  checkpointWalAfterSync(db);
  scheduleDebouncedV2Drain(db);

  return {
    ensured,
    classifiedWithLlm,
    topics,
  };
}
