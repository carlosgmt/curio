import { describe, expect, test, beforeAll } from "bun:test";
import Database from "better-sqlite3";
import { existsSync, unlinkSync } from "fs";
import { migrateV1ToV2 } from "./migrate_v1_to_v2";
import { buildSafeFtsQuery, syncItemToFts } from "../src/db/v2/ddl";
import {
  canViewPublicly,
  projectItemForPublic,
  resolveCollectionItemIds,
  type V2ItemRow,
} from "../src/db/v2/visibility";

const SOURCE_SNAPSHOT = "/tmp/curio-v1-snapshot.db";
const TARGET_V2 = "/tmp/curio-v2-verify.db";

describe("Curio v1 -> v2 snapshot migration", () => {
  beforeAll(() => {
    for (const suffix of ["", "-wal", "-shm"]) {
      if (existsSync(TARGET_V2 + suffix)) unlinkSync(TARGET_V2 + suffix);
    }
  });

  test("migrates all active saves with zero orphans, zero FK errors, and full idempotency", () => {
    const src = new Database(SOURCE_SNAPSHOT, { readonly: true });
    const expectedCount = (src.prepare(`SELECT count(*) c FROM user_saves`).get() as { c: number }).c;
    const expectedOrphans = (
      src
        .prepare(
          `SELECT count(*) c FROM global_entities ge WHERE NOT EXISTS (SELECT 1 FROM user_saves us WHERE us.entity_id = ge.id)`
        )
        .get() as { c: number }
    ).c;
    src.close();

    const first = migrateV1ToV2(SOURCE_SNAPSHOT, TARGET_V2);
    expect(first.items).toBe(expectedCount);
    expect(first.orphansSkipped).toBe(expectedOrphans);

    // Re-run on existing target -> must be 100% idempotent
    const second = migrateV1ToV2(SOURCE_SNAPSHOT, TARGET_V2);
    expect(second.items).toBe(expectedCount);

    const v2 = new Database(TARGET_V2, { readonly: true });
    const fkErrors = v2.pragma("foreign_key_check") as unknown[];
    expect(fkErrors).toHaveLength(0);

    const itemCount = (v2.prepare(`SELECT count(*) c FROM items`).get() as { c: number }).c;
    const obsCount = (v2.prepare(`SELECT count(*) c FROM item_observations`).get() as { c: number }).c;
    const edgeCount = (v2.prepare(`SELECT count(*) c FROM item_edges`).get() as { c: number }).c;
    const identCount = (v2.prepare(`SELECT count(*) c FROM item_identifiers`).get() as { c: number }).c;

    expect(itemCount).toBe(expectedCount);
    expect(obsCount).toBe(first.observations);
    expect(edgeCount).toBe(1409);
    expect(identCount).toBe(first.identifiers);

    // Cannondale bike properly typed and scoped; accessories not misclassified as bicycles
    const bike = v2
      .prepare(`SELECT * FROM items WHERE title LIKE '%Cannondale%'`)
      .get() as V2ItemRow | undefined;
    expect(bike).toBeDefined();
    expect(bike!.kind).toBe("product");
    expect(bike!.subtype).toBe("bicycle");
    expect(bike!.primary_domain).toBe("cycling");
    expect(bike!.stance).toBe("owned");
    expect(bike!.brand_or_creator).toBe("Cannondale");

    for (const accTitle of ["Mudhugger Gravel", "Ass Savers Original", "Crankbrothers Mallet 2 Pedal"]) {
      const acc = v2
        .prepare(`SELECT * FROM items WHERE title LIKE ?`)
        .get(`%${accTitle}%`) as V2ItemRow | undefined;
      expect(acc).toBeDefined();
      expect(acc!.subtype).toBe("cycling_accessory");
    }

    // Komoot World Pack typed as software, no fake physical warranty
    const komoot = v2
      .prepare(`SELECT * FROM items WHERE title LIKE '%Komoot%'`)
      .get() as V2ItemRow | undefined;
    expect(komoot).toBeDefined();
    expect(komoot!.kind).toBe("software");
    expect(komoot!.primary_domain).toBe("cycling");
    expect(komoot!.warranty_until).toBeNull();

    // 0 private/synthetic URLs in items.canonical_url or commerce_offers.offer_url
    const leakedUrls = v2
      .prepare(
        `SELECT count(*) c FROM items
         WHERE canonical_url LIKE '%mail.google.com%'
            OR canonical_url LIKE '%mini.orca-banjo%'
            OR canonical_url LIKE 'curio://%'
            OR canonical_url LIKE '%duckduckgo.com/?q=%'`
      )
      .get() as { c: number };
    expect(leakedUrls.c).toBe(0);

    const leakedOffers = v2
      .prepare(
        `SELECT count(*) c FROM commerce_offers
         WHERE offer_url LIKE '%mail.google.com%'
            OR offer_url LIKE '%mini.orca-banjo%'
            OR offer_url LIKE 'curio://%'`
      )
      .get() as { c: number };
    expect(leakedOffers.c).toBe(0);

    const quarantinedGmail = v2
      .prepare(
        `SELECT count(*) c FROM item_observations
         WHERE is_private_url = 1 AND source_url LIKE '%mail.google.com%'`
      )
      .get() as { c: number };
    expect(quarantinedGmail.c).toBeGreaterThanOrEqual(500);

    // 0 fake $3.99 / $18.99 prices on Letterboxd / Goodreads-only items
    const fakeFilmPrices = v2
      .prepare(
        `SELECT count(*) c FROM items WHERE kind = 'film' AND stance != 'owned' AND price_paid_cents IS NOT NULL`
      )
      .get() as { c: number };
    expect(fakeFilmPrices.c).toBe(0);

    const fakeBookPrices = v2
      .prepare(
        `SELECT count(*) c FROM items WHERE kind = 'book' AND stance != 'owned' AND price_paid_cents = 1899`
      )
      .get() as { c: number };
    expect(fakeBookPrices.c).toBe(0);

    // All 4 merged books have >= 2 observations (purchase_hub + goodreads)
    for (const title of ["Babel", "Yellowface", "Punki: Una historia de amor", "Los asquerosos"]) {
      const obs = v2
        .prepare(
          `SELECT o.source_system FROM item_observations o
           JOIN items i ON i.id = o.item_id
           WHERE i.title = ?`
        )
        .all(title) as Array<{ source_system: string }>;
      const systems = new Set(obs.map((o) => o.source_system));
      expect(systems.has("purchase_hub")).toBe(true);
      expect(systems.has("goodreads")).toBe(true);
    }

    // Closet edges canonical directionality
    const flippedWornIn = v2
      .prepare(
        `SELECT count(*) c FROM item_edges e
         JOIN items f ON f.id = e.from_item_id
         JOIN items t ON t.id = e.to_item_id
         WHERE e.relation_type = 'WORN_IN' AND (f.kind != 'garment' OR t.kind != 'outfit')`
      )
      .get() as { c: number };
    expect(flippedWornIn.c).toBe(0);

    const badSym = v2
      .prepare(
        `SELECT count(*) c FROM item_edges WHERE is_symmetric = 1 AND from_item_id >= to_item_id`
      )
      .get() as { c: number };
    expect(badSym.c).toBe(0);

    // All 6 PUBLIC boards work with board-inherited visibility & zero private leaks
    for (const slug of ["granada", "m-said", "music", "recipes", "wardrobe", "outfits"]) {
      const col = v2.prepare(`SELECT id, visibility FROM collections WHERE slug = ?`).get(slug) as {
        id: string;
        visibility: string;
      };
      expect(col.visibility).toBe("PUBLIC");
      const members = resolveCollectionItemIds(v2, col.id);
      expect(members.length).toBeGreaterThan(0);

      for (const { itemId, curatorNote } of members.slice(0, 10)) {
        const item = v2.prepare(`SELECT * FROM items WHERE id = ?`).get(itemId) as V2ItemRow;
        expect(canViewPublicly(v2, item, null)).toBe(true);
        const projected = projectItemForPublic(v2, item, curatorNote);
        expect(projected).not.toBeNull();
        const serialized = JSON.stringify(projected);
        expect(serialized).not.toContain("mail.google.com");
        expect(serialized).not.toContain("pricePaidCents");
        expect(serialized).not.toContain("inLaundry");
      }
    }

    // Recipes public board specifically excludes the 84 Keep 'idea' stubs
    const recipesCol = v2.prepare(`SELECT id FROM collections WHERE slug = 'recipes'`).get() as { id: string };
    const recipeMembers = resolveCollectionItemIds(v2, recipesCol.id);
    const ideaStuck = v2
      .prepare(
        `SELECT count(*) c FROM items WHERE id IN (${recipeMembers.map(() => "?").join(",")}) AND consumption_state = 'idea'`
      )
      .get(...recipeMembers.map((m) => m.itemId)) as { c: number };
    expect(ideaStuck.c).toBe(0);

    // FTS5 queries including hyphenated model "BSB-141"
    const cannHits = v2
      .prepare(`SELECT item_id FROM item_search_fts WHERE item_search_fts MATCH ?`)
      .all(buildSafeFtsQuery("cannondale")!) as Array<{ item_id: string }>;
    expect(cannHits.some((h) => h.item_id === bike!.id)).toBe(true);

    const bsbHits = v2
      .prepare(`SELECT i.title FROM item_search_fts f JOIN items i ON i.id = f.item_id WHERE item_search_fts MATCH ?`)
      .all(buildSafeFtsQuery("BSB-141")!) as Array<{ title: string }>;
    expect(bsbHits.some((h) => h.title.includes("BSB-141"))).toBe(true);

    v2.close();
  });

  test("excludes is_encrypted=1 rows from item_search_fts and public visibility", () => {
    const v2 = new Database(TARGET_V2);
    const owner = v2.prepare(`SELECT id FROM users LIMIT 1`).get() as { id: string };
    const memoId = "test-encrypted-memo-1";

    v2.prepare(
      `INSERT INTO items (id, owner_id, kind, subtype, title, personal_notes, visibility, is_encrypted)
       VALUES (?, ?, 'note', 'memo', 'Secret SecretVaultToken999', 'enc:v1:deadbeef', 'PRIVATE', 1)
       ON CONFLICT(id) DO UPDATE SET title = excluded.title`
    ).run(memoId, owner.id);
    syncItemToFts(v2, memoId);

    const ftsHits = v2
      .prepare(`SELECT item_id FROM item_search_fts WHERE item_search_fts MATCH ?`)
      .all(buildSafeFtsQuery("SecretVaultToken999")!) as Array<{ item_id: string }>;
    expect(ftsHits).toHaveLength(0);

    const memoRow = v2.prepare(`SELECT * FROM items WHERE id = ?`).get(memoId) as V2ItemRow;
    expect(canViewPublicly(v2, memoRow, null)).toBe(false);
    expect(projectItemForPublic(v2, memoRow)).toBeNull();

    // Clean up test row
    v2.prepare(`DELETE FROM items WHERE id = ?`).run(memoId);
    v2.close();
  });
});
