import { and, eq } from "drizzle-orm";
import { db, globalEntities, smartLists, userSaves } from "@/db";
import { matchesAutoRules, type AutoRulesConfig } from "@/lib/lists/service";

export interface InstagramTopicDefinition {
  slug: string;
  title: string;
  description: string;
  typePathPrefixes: string[];
  excludeTypePathPrefixes?: string[];
}

export const INSTAGRAM_TOPIC_DEFINITIONS: InstagramTopicDefinition[] = [
  {
    slug: "instagram-watches",
    title: "Watches",
    description: "Saved horology, watch references, and strap inspiration.",
    typePathPrefixes: ["/product/watch"],
  },
  {
    slug: "instagram-places",
    title: "Places",
    description: "Restaurants, cafes, hotels, and stops saved from Instagram.",
    typePathPrefixes: ["/place"],
  },
  {
    slug: "instagram-style",
    title: "Style & Gear",
    description: "Menswear, garments, footwear, and outfit references.",
    typePathPrefixes: ["/product/garment", "/style"],
  },
  {
    slug: "instagram-art",
    title: "Art & Visuals",
    description: "Photography, design objects, illustrations, and visual inspiration.",
    typePathPrefixes: ["/product/art", "/media/image", "/media/photo"],
  },
  {
    slug: "instagram-objects",
    title: "Objects & Tech",
    description: "Products, home objects, and electronics.",
    typePathPrefixes: ["/product"],
    excludeTypePathPrefixes: [
      "/product/watch",
      "/product/garment",
      "/product/art",
      "/product/book",
      "/product/beverage",
    ],
  },
  {
    slug: "instagram-food",
    title: "Food & Drink",
    description: "Recipes, wine, coffee, and culinary saves.",
    typePathPrefixes: ["/culinary", "/product/beverage"],
  },
  {
    slug: "instagram-culture",
    title: "Culture & Notes",
    description: "Quotes, links, books, films, and music saved from Instagram.",
    typePathPrefixes: ["/quote", "/link", "/media/film", "/product/book", "/media/music"],
  },
];

export interface OrganizedTopicSummary {
  slug: string;
  title: string;
  count: number;
}

/**
 * Ensures topic sub-boards under `instagram-saves` for any canonical topic that matches >= 1 Instagram save.
 * Idempotent: updates autoRules/parentId if already present and skips empty topics to avoid clutter.
 */
export async function ensureInstagramTopicSubBoards(userId: string): Promise<{
  ensured: number;
  topics: OrganizedTopicSummary[];
}> {
  const [igRoot] = await db
    .select()
    .from(smartLists)
    .where(and(eq(smartLists.userId, userId), eq(smartLists.slug, "instagram-saves")))
    .limit(1);

  if (!igRoot) {
    return { ensured: 0, topics: [] };
  }

  const rows = await db
    .select({ save: userSaves, entity: globalEntities })
    .from(userSaves)
    .leftJoin(globalEntities, eq(userSaves.entityId, globalEntities.id))
    .where(and(eq(userSaves.userId, userId), eq(userSaves.isPrivateMemo, false)));

  const existingBoards = await db
    .select()
    .from(smartLists)
    .where(eq(smartLists.userId, userId));
  const bySlug = new Map(existingBoards.map((b) => [b.slug, b]));

  const topics: OrganizedTopicSummary[] = [];
  let ensured = 0;

  for (let i = 0; i < INSTAGRAM_TOPIC_DEFINITIONS.length; i++) {
    const def = INSTAGRAM_TOPIC_DEFINITIONS[i];
    const autoRules: AutoRulesConfig = {
      tagsInclude: ["instagram"],
      typePathPrefixes: def.typePathPrefixes,
      ...(def.excludeTypePathPrefixes?.length
        ? { excludeTypePathPrefixes: def.excludeTypePathPrefixes }
        : {}),
    };

    const count = rows.reduce(
      (acc, row) => (matchesAutoRules(autoRules, row, def.slug) ? acc + 1 : acc),
      0
    );

    if (count === 0) {
      continue;
    }

    topics.push({ slug: def.slug, title: def.title, count });

    const existing = bySlug.get(def.slug);
    if (existing) {
      const currentRules = JSON.stringify(existing.autoRules ?? null);
      const nextRules = JSON.stringify(autoRules);
      if (existing.parentId !== igRoot.id || currentRules !== nextRules) {
        await db
          .update(smartLists)
          .set({
            parentId: igRoot.id,
            autoRules,
          })
          .where(eq(smartLists.id, existing.id));
        ensured++;
      }
    } else {
      await db.insert(smartLists).values({
        userId,
        parentId: igRoot.id,
        positionIndex: i,
        title: def.title,
        slug: def.slug,
        description: def.description,
        autoRules,
        visibility: "PRIVATE",
      });
      ensured++;
    }
  }

  return { ensured, topics };
}
