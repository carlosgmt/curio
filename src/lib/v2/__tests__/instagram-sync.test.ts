import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import Database from "better-sqlite3";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { applyV2Schema } from "@/db/v2/ddl";
import { seedV2Defaults } from "@/db/v2/seeds";
import {
  clearInstagramAuthRecord,
  getInstagramAuthRecord,
  setInstagramAuthRecord,
} from "@/lib/sync/instagramAuthStore";
import { InstagramAuthExpiredError } from "@/lib/sync/instagramClient";
import { handleV2InstagramPost } from "@/lib/v2/api/verticals";
import { captureV2Item } from "@/lib/v2/ingest/capture";
import { getItemDetails, updateItem } from "@/lib/v2/items/service";
import { toLegacyCardProjectionFromDetails } from "@/lib/v2/projection/legacyCard";

function setupMemoryDb(): { db: Database.Database; ownerId: string } {
  const db = new Database(":memory:");
  applyV2Schema(db, { isMemory: true });
  seedV2Defaults(db);
  const ownerId = `owner-ig-v2-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  db.prepare(
    `INSERT INTO users (id, email, username, display_name) VALUES (?, ?, ?, ?)`
  ).run(ownerId, `${ownerId}@test.local`, "ig_tester", "IG Tester");
  return { db, ownerId };
}

function makeRawSavedFeedResponse(items: unknown[], moreAvailable = false, nextMaxId: string | null = null) {
  return {
    items,
    more_available: moreAvailable,
    next_max_id: nextMaxId,
  };
}

describe("Curio v2 Instagram Sync Pipeline", () => {
  let db: Database.Database;
  let ownerId: string;
  let tmpMediaDir: string;
  const prevLlmDisabled = process.env.LOCAL_LLM_DISABLED;

  beforeEach(() => {
    process.env.LOCAL_LLM_DISABLED = "1";
    const s = setupMemoryDb();
    db = s.db;
    ownerId = s.ownerId;
    tmpMediaDir = fs.mkdtempSync(path.join(os.tmpdir(), "curio-ig-v2-"));
  });

  afterEach(() => {
    clearInstagramAuthRecord(ownerId);
    fs.rmSync(tmpMediaDir, { recursive: true, force: true });
    if (prevLlmDisabled === undefined) {
      delete process.env.LOCAL_LLM_DISABLED;
    } else {
      process.env.LOCAL_LLM_DISABLED = prevLlmDisabled;
    }
  });

  test("archives media locally, classifies with strict facets, persists offers & cookie rotation, and projects to legacyCard", async () => {
    setInstagramAuthRecord(ownerId, {
      cookie: "sessionid=old_tok; csrftoken=old_csrf",
      igUsername: "carlos_ig",
    });

    const feedPayload = makeRawSavedFeedResponse([
      {
        media: {
          pk: "1001",
          code: "REC_REEL_1",
          media_type: 2,
          product_type: "clips",
          user: { username: "chef_uno", full_name: "Chef Uno" },
          caption: { text: "Crispy chickpea recipe with ingredients and salsa https://example.org/recipes/chickpea?utm_source=ig" },
          image_versions2: { candidates: [{ url: "https://cdn.test/rec-cover.jpg", width: 800, height: 800 }] },
          video_versions: [{ url: "https://cdn.test/rec-video.mp4", width: 720, height: 1280 }],
          saved_collection_ids: [],
        },
      },
      {
        media: {
          pk: "1002",
          code: "PLC_POST_2",
          media_type: 1,
          user: { username: "travel_dos", full_name: "Travel Dos" },
          caption: { text: "Hidden cafe in Madrid" },
          location: {
            name: "Cafe Jardin",
            city: "Madrid, Spain",
            address: "Calle Mayor 1",
            lat: 40.4168,
            lng: -3.7038,
          },
          image_versions2: { candidates: [{ url: "https://cdn.test/place-cover.jpg", width: 800, height: 800 }] },
          saved_collection_ids: [],
        },
      },
    ]);

    const fetchFn = (async (input: string | URL) => {
      const url = String(input);
      if (url.includes("/collections/list/")) {
        return new Response("<html>not found</html>", { status: 404 });
      }
      if (url.includes("/feed/saved/posts/")) {
        const headers = new Headers({ "content-type": "application/json" });
        headers.append("set-cookie", "sessionid=rotated_tok; Path=/; HttpOnly");
        headers.append("set-cookie", "csrftoken=new_csrf; Path=/");
        return new Response(JSON.stringify(feedPayload), { status: 200, headers });
      }
      if (url.endsWith(".mp4")) {
        return new Response(new Uint8Array([0, 0, 0, 24, 102, 116, 121, 112]), {
          status: 200,
          headers: { "content-type": "video/mp4" },
        });
      }
      return new Response(new Uint8Array([0xff, 0xd8, 0xff, 0xd9]), {
        status: 200,
        headers: { "content-type": "image/jpeg" },
      });
    }) as typeof fetch;

    const res = await handleV2InstagramPost(
      db,
      ownerId,
      { force: true, incremental: true },
      {
        fetchFn,
        mediaFetchFn: fetchFn,
        delayFn: async () => {},
        mediaBaseDir: tmpMediaDir,
      }
    );

    expect(res.status).toBe(200);
    expect(res.body.createdSaves).toBe(2);
    expect((res.body.meta as any).mediaArchivedCount).toBe(2);

    // Media files written atomically to isolated temp archive
    expect(fs.existsSync(path.join(tmpMediaDir, "REC_REEL_1", "cover.jpg"))).toBe(true);
    expect(fs.existsSync(path.join(tmpMediaDir, "REC_REEL_1", "video.mp4"))).toBe(true);
    expect(fs.existsSync(path.join(tmpMediaDir, "PLC_POST_2", "cover.jpg"))).toBe(true);

    // Recipe classified with tags & archived video projection
    const recRow = db
      .prepare(
        `SELECT i.* FROM items i
         JOIN item_identifiers idf ON idf.item_id = i.id
         WHERE idf.owner_id = ? AND idf.namespace = 'ig_shortcode' AND idf.value = 'REC_REEL_1'`
      )
      .get(ownerId) as { id: string; kind: string; hero_image_url: string };
    expect(recRow.kind).toBe("recipe");
    expect(recRow.hero_image_url).toBe("/curio/api/v1/media/instagram/REC_REEL_1/cover.jpg");

    const recDetails = getItemDetails(db, recRow.id)!;
    expect(recDetails.tags.map((t) => t.tag)).toContain("instagram");
    expect(recDetails.tags.map((t) => t.tag)).toContain("recipe");
    expect(recDetails.offers.some((o) => o.offer_url === "https://example.org/recipes/chickpea")).toBe(true);

    const card = toLegacyCardProjectionFromDetails(recDetails);
    const igExt = (card.entity?.extendedAttributes as Record<string, any>)?.instagram;
    expect(igExt?.videoUrl).toBe("/curio/api/v1/media/instagram/REC_REEL_1/video.mp4");

    // Place classified with strict location facets
    const placeRow = db
      .prepare(
        `SELECT i.* FROM items i
         JOIN item_identifiers idf ON idf.item_id = i.id
         WHERE idf.owner_id = ? AND idf.namespace = 'ig_shortcode' AND idf.value = 'PLC_POST_2'`
      )
      .get(ownerId) as { kind: string; facets_json: string };
    expect(placeRow.kind).toBe("place");
    const placeFacets = JSON.parse(placeRow.facets_json);
    expect(placeFacets.lat).toBe(40.4168);
    expect(placeFacets.lng).toBe(-3.7038);

    // Smart collection cached count updated
    const board = db
      .prepare(`SELECT cached_item_count FROM collections WHERE owner_id = ? AND slug = 'instagram-saves'`)
      .get(ownerId) as { cached_item_count: number };
    expect(board.cached_item_count).toBe(2);

    // Set-Cookie rotation persisted
    const rotated = getInstagramAuthRecord(ownerId);
    expect(rotated?.cookie).toContain("sessionid=rotated_tok");
    expect(rotated?.cookie).toContain("csrftoken=new_csrf");
  });

  test("second incremental sync stops early and preserves manual item edits", async () => {
    setInstagramAuthRecord(ownerId, { cookie: "sessionid=tok" });

    const page1Payload = makeRawSavedFeedResponse(
      [
        {
          media: {
            pk: "2001",
            code: "KNOWN_1",
            media_type: 1,
            user: { username: "author_a" },
            caption: { text: "Quiet architecture spot" },
            image_versions2: { candidates: [{ url: "https://cdn.test/a.jpg" }] },
          },
        },
      ],
      true,
      "cursor_page_2"
    );

    let feedCalls = 0;
    const fetchFn = (async (input: string | URL) => {
      const url = String(input);
      if (url.includes("/collections/list/")) return new Response("", { status: 404 });
      if (url.includes("/feed/saved/posts/")) {
        feedCalls++;
        return new Response(JSON.stringify(page1Payload), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }
      return new Response(new Uint8Array([1, 2, 3, 4]), { status: 200 });
    }) as typeof fetch;

    const first = await handleV2InstagramPost(
      db,
      ownerId,
      { maxPages: 1 },
      { fetchFn, mediaFetchFn: fetchFn, delayFn: async () => {}, mediaBaseDir: tmpMediaDir }
    );
    expect(first.body.createdSaves).toBe(1);
    expect(feedCalls).toBe(1);

    const itemRow = db
      .prepare(`SELECT item_id FROM item_identifiers WHERE owner_id = ? AND value = 'KNOWN_1'`)
      .get(ownerId) as { item_id: string };
    updateItem(db, itemRow.item_id, ownerId, { title: "Curated Custom Title" }, { source: "manual" });

    feedCalls = 0;
    const second = await handleV2InstagramPost(
      db,
      ownerId,
      { maxPages: 5, incremental: true },
      { fetchFn, mediaFetchFn: fetchFn, delayFn: async () => {}, mediaBaseDir: tmpMediaDir }
    );

    expect(second.status).toBe(200);
    expect(second.body.createdSaves).toBe(0);
    expect((second.body.meta as any).stoppedEarly).toBe(true);
    expect((second.body.meta as any).mediaArchivedCount).toBe(0);
    expect(feedCalls).toBe(1); // Stopped on page 1 without fetching page 2

    const after = getItemDetails(db, itemRow.item_id)!;
    expect(after.item.title).toBe("Curated Custom Title");
  });

  test("repairs prior stub items that had expiring fbcdn thumbnails and zero tags", async () => {
    setInstagramAuthRecord(ownerId, { cookie: "sessionid=tok" });

    const stub = await captureV2Item(db, {
      ownerId,
      channel: "sync",
      sourceSystem: "instagram",
      externalId: "STUB1",
      kind: "media_clip",
      subtype: "social_post",
      silhouette: "art_frame",
      title: "Unclassified caption...",
      heroImageUrl: "https://instagram.fzrh2-2.fna.fbcdn.net/v/expired.jpg",
      canonicalUrl: "https://www.instagram.com/reel/STUB1/",
      sourceUrl: "https://www.instagram.com/reel/STUB1/",
      identifiers: [{ namespace: "ig_shortcode", value: "STUB1" }],
      facets: { platform: "instagram", authorHandle: "cook" },
      tags: [],
    });

    const fetchFn = (async (input: string | URL) => {
      const url = String(input);
      if (url.includes("/collections/list/")) return new Response("", { status: 404 });
      if (url.includes("/feed/saved/posts/")) {
        return new Response(
          JSON.stringify(
            makeRawSavedFeedResponse([
              {
                media: {
                  pk: "3001",
                  code: "STUB1",
                  media_type: 2,
                  product_type: "clips",
                  user: { username: "cook", full_name: "Chef Cook" },
                  caption: { text: "Quick garlic pasta receta con ingredientes" },
                  image_versions2: { candidates: [{ url: "https://cdn.test/stub-cover.jpg" }] },
                  video_versions: [{ url: "https://cdn.test/stub-video.mp4" }],
                },
              },
            ])
          ),
          { status: 200, headers: { "content-type": "application/json" } }
        );
      }
      if (url.endsWith(".mp4")) {
        return new Response(new Uint8Array([0, 0, 0, 24, 102, 116, 121, 112]), {
          status: 200,
          headers: { "content-type": "video/mp4" },
        });
      }
      return new Response(new Uint8Array([0xff, 0xd8, 0xff, 0xd9]), {
        status: 200,
        headers: { "content-type": "image/jpeg" },
      });
    }) as typeof fetch;

    const res = await handleV2InstagramPost(
      db,
      ownerId,
      { incremental: true },
      { fetchFn, mediaFetchFn: fetchFn, delayFn: async () => {}, mediaBaseDir: tmpMediaDir }
    );

    expect(res.status).toBe(200);
    expect(res.body.repairedSaves).toBe(1);
    const repaired = getItemDetails(db, stub.details.item.id)!;
    expect(repaired.item.kind).toBe("recipe");
    expect(repaired.item.hero_image_url).toBe("/curio/api/v1/media/instagram/STUB1/cover.jpg");
    expect(repaired.tags.map((t) => t.tag)).toContain("instagram");
    expect(repaired.tags.map((t) => t.tag)).toContain("recipe");

    const obsState = JSON.parse(repaired.observations[0].source_state_json);
    expect(obsState.videoUrl).toBe("/curio/api/v1/media/instagram/STUB1/video.mp4");
  });

  test("records expired connector state when Instagram returns 401", async () => {
    setInstagramAuthRecord(ownerId, { cookie: "sessionid=dead" });

    const fetchFn = (async (input: string | URL) => {
      const url = String(input);
      if (url.includes("/collections/list/")) return new Response("", { status: 404 });
      return new Response(JSON.stringify({ message: "login_required" }), { status: 401 });
    }) as typeof fetch;

    await expect(
      handleV2InstagramPost(
        db,
        ownerId,
        {},
        { fetchFn, delayFn: async () => {}, mediaBaseDir: tmpMediaDir }
      )
    ).rejects.toThrow(InstagramAuthExpiredError);

    const conn = db
      .prepare(`SELECT status, last_error FROM sync_connectors WHERE owner_id = ? AND source_system = 'instagram'`)
      .get(ownerId) as { status: string; last_error: string | null };
    expect(conn.status).toBe("expired");
    expect(conn.last_error).toBeTruthy();
  });

  test("auto-pushes only genuine Instagram recipes to Chef with permalink + archived cover image and avoids duplicate re-pushes", async () => {
    setInstagramAuthRecord(ownerId, { cookie: "sessionid=tok_recipe_push" });

    const chefCalls: Array<{ url: string; body: Record<string, any> }> = [];
    const chefFetchFn = (async (input: string | URL | Request, init?: RequestInit) => {
      const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, any>) : {};
      chefCalls.push({ url: String(input), body });
      return new Response(
        JSON.stringify({
          ok: true,
          deduped: false,
          recipe: { slug: "spicy-chickpea-stew" },
        }),
        { status: 201, headers: { "Content-Type": "application/json" } }
      );
    }) as typeof fetch;

    const feedPayload = makeRawSavedFeedResponse([
      {
        media: {
          pk: "3001",
          code: "IGREC1",
          media_type: 1,
          user: { username: "cook_daily", full_name: "Cook Daily" },
          caption: { text: "Easy chickpea recipe with ingredients: 400g chickpeas, 2 tbsp olive oil, garlic." },
          image_versions2: { candidates: [{ url: "https://cdn.test/igrec1.jpg", width: 800, height: 800 }] },
          saved_collection_ids: [],
        },
      },
      {
        media: {
          pk: "3002",
          code: "IGREST2",
          media_type: 1,
          user: { username: "madrid_food", full_name: "Madrid Food" },
          caption: { text: "Top 2 restaurants in Madrid for pasta and wine!" },
          image_versions2: { candidates: [{ url: "https://cdn.test/igrest2.jpg", width: 800, height: 800 }] },
          saved_collection_ids: [],
        },
      },
    ]);

    const fetchFn = (async (input: string | URL) => {
      const url = String(input);
      if (url.includes("/collections/list/")) return new Response("", { status: 404 });
      if (url.includes("/feed/saved/posts/")) {
        return new Response(JSON.stringify(feedPayload), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }
      return new Response(new Uint8Array([0xff, 0xd8, 0xff, 0xd9]), {
        status: 200,
        headers: { "content-type": "image/jpeg" },
      });
    }) as typeof fetch;

    const first = await handleV2InstagramPost(
      db,
      ownerId,
      { incremental: false },
      {
        fetchFn,
        mediaFetchFn: fetchFn,
        delayFn: async () => {},
        mediaBaseDir: tmpMediaDir,
        pushRecipesToChef: true,
        chefApiUrl: "http://chef.test",
        chefFetchFn,
      }
    );

    expect(first.status).toBe(200);
    expect((first.body.meta as any).recipesPushedToChef).toBe(1);
    expect(chefCalls).toHaveLength(1);
    expect(chefCalls[0].url).toBe("http://chef.test/api/recipes/import-instagram");
    expect(chefCalls[0].body.permalink).toBe("https://www.instagram.com/p/IGREC1/");
    expect(chefCalls[0].body.image_mime_type).toBe("image/jpeg");
    expect(typeof chefCalls[0].body.image_base64).toBe("string");

    // Verify chef_slug identifier & chefSyncedSlug persisted in observation state
    const identRow = db
      .prepare(`SELECT value FROM item_identifiers WHERE owner_id = ? AND namespace = 'chef_slug' LIMIT 1`)
      .get(ownerId) as { value: string } | undefined;
    expect(identRow?.value).toBe("spicy-chickpea-stew");

    // Re-run sync: must NOT push the same recipe again
    const second = await handleV2InstagramPost(
      db,
      ownerId,
      { incremental: false },
      {
        fetchFn,
        mediaFetchFn: fetchFn,
        delayFn: async () => {},
        mediaBaseDir: tmpMediaDir,
        pushRecipesToChef: true,
        chefApiUrl: "http://chef.test",
        chefFetchFn,
      }
    );
    expect(second.status).toBe(200);
    expect((second.body.meta as any).recipesPushedToChef).toBe(0);
    expect(chefCalls).toHaveLength(1);
  });
});
