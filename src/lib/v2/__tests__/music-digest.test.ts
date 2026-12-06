import { describe, expect, it } from "bun:test";
import Database from "better-sqlite3";
import { applyV2Schema } from "@/db/v2/ddl";
import { seedV2Defaults } from "@/db/v2/seeds";
import { DEFAULT_MCP_SCOPES } from "@/lib/mcp/scopeDefs";
import { addItemToCollection, createCollection } from "@/lib/v2/collections/service";
import { createItem } from "@/lib/v2/items/service";
import {
  MusicDigestValidationError,
  handleV2MusicDigestGet,
  handleV2MusicDigestPatch,
  handleV2MusicDigestPost,
} from "@/lib/v2/api/musicDigest";
import {
  handleV2McpMusicDigest,
  resolveV2ItemMcpDomain,
} from "@/lib/v2/mcp/handlers";

function setupMemoryDb(): { db: Database.Database; userId: string } {
  const db = new Database(":memory:");
  applyV2Schema(db, { isMemory: true });
  seedV2Defaults(db);
  const userId = "u-music-test";
  db.prepare(
    `INSERT INTO users (id, email, username, display_name) VALUES (?, ?, ?, ?)`
  ).run(userId, "music@curio.local", "musicfan", "Music Tester");
  return { db, userId };
}

describe("Curio v2 Music Digest integration", () => {
  it("creates PRIVATE music-digest board, leaves PUBLIC music untouched, preserves owned stance, and links CREATED_BY", async () => {
    const { db, userId } = setupMemoryDb();
    try {
      const publicBoard = createCollection(db, userId, {
        title: "Vinyl & Music",
        slug: "music",
        visibility: "PUBLIC",
      });

      const ownedVinyl = createItem(db, {
        ownerId: userId,
        kind: "music",
        subtype: "album",
        title: "In Rainbows",
        brandOrCreator: "Radiohead",
        year: 2007,
        primaryDomain: "music",
        domains: ["music"],
        stance: "owned",
        visibility: "PUBLIC",
        identifiers: [{ namespace: "spotify_album", value: "sp_alb_ir", confidence: 1.0 }],
      });
      addItemToCollection(db, publicBoard.id, ownedVinyl.item.id);

      const postRes = await handleV2MusicDigestPost(db, userId, {
        updated_at: "2026-12-06T06:15:00Z",
        periods: {
          "4w": {
            top_genres: [{ genre: "art rock", weight: 18 }],
            top_artists: [{ name: "Radiohead", genres: ["art rock"], tier: "core", sources: ["spotify", "youtube_music"], weight: 20 }],
            top_albums: [{ title: "In Rainbows", artist: "Radiohead", year: 2007, genres: ["art rock"], spotify_id: "sp_alb_ir", weight: 15 }],
            top_tracks: [{ title: "Weird Fishes/Arpeggi", artist: "Radiohead", album: "In Rainbows", year: 2007, isrc: "GBBLK0700004", spotify_id: "sp_tr_wf", weight: 12 }],
            top_playlists: [{ name: "Late Night Focus", platform: "spotify", track_count: 14, sample_artists: ["Radiohead"] }],
          },
        },
        top_artists: [{ name: "Radiohead", genres: ["art rock"], tier: "core", sources: ["spotify"], spotify_id: "sp_art_rh", weight: 20 }],
        top_albums: [{ title: "In Rainbows", artist: "Radiohead", year: 2007, spotify_id: "sp_alb_ir", weight: 15 }],
        top_tracks: [{ title: "Weird Fishes/Arpeggi", artist: "Radiohead", album: "In Rainbows", year: 2007, isrc: "GBBLK0700004", spotify_id: "sp_tr_wf", weight: 12 }],
        discovery_picks: [{ id: "disc-1", kind: "new_release", artist_name: "The Smile", title: "Cutouts", release_date: "2026-10-04", source: "listenbrainz", reason: "Related to Radiohead" }],
        concerts: [{ id: "conc-1", artist_name: "Radiohead", title: "Radiohead Live", venue: "Hallenstadion", city: "Zurich", country: "CH", event_date: "2026-11-12", source: "ticketmaster" }],
        sources_status: { spotify: { status: "ok" }, youtube_music: { status: "ok" } },
      });

      expect(postRes.boardSlug).toBe("music-digest");
      expect(postRes.artistsUpserted).toBe(1);
      expect(postRes.worksUpserted).toBe(2);
      expect(postRes.edgesLinked).toBeGreaterThanOrEqual(2);

      const privateBoard = db
        .prepare(`SELECT id, visibility, slug FROM collections WHERE owner_id = ? AND slug = 'music-digest'`)
        .get(userId) as { id: string; visibility: string; slug: string };
      expect(privateBoard.visibility).toBe("PRIVATE");

      const publicCount = db
        .prepare(`SELECT count(*) AS c FROM collection_items WHERE collection_id = ?`)
        .get(publicBoard.id) as { c: number };
      expect(publicCount.c).toBe(1);

      const vinylRow = db
        .prepare(`SELECT stance, visibility FROM items WHERE id = ?`)
        .get(ownedVinyl.item.id) as { stance: string; visibility: string };
      expect(vinylRow.stance).toBe("owned");
      expect(vinylRow.visibility).toBe("PUBLIC");

      const obsCount = db
        .prepare(`SELECT count(*) AS c FROM item_observations WHERE item_id = ? AND source_system = 'music_digest'`)
        .get(ownedVinyl.item.id) as { c: number };
      expect(obsCount.c).toBe(1);

      const createdEdges = db
        .prepare(`SELECT count(*) AS c FROM item_edges WHERE from_item_id = ? AND relation_type = 'CREATED_BY'`)
        .get(ownedVinyl.item.id) as { c: number };
      expect(createdEdges.c).toBe(1);
    } finally {
      db.close();
    }
  });

  it("rejects payloads containing kids music with 400 and stores zero kids rows", async () => {
    const { db, userId } = setupMemoryDb();
    try {
      let caught: unknown = null;
      try {
        await handleV2MusicDigestPost(db, userId, {
          top_artists: [{ name: "Cantajuego", is_kids: true }],
          top_tracks: [{ title: "Soy una taza", artist: "Cantajuego" }],
        });
      } catch (err) {
        caught = err;
      }

      expect(caught).toBeInstanceOf(MusicDigestValidationError);
      expect((caught as MusicDigestValidationError).statusCode).toBe(400);

      let caughtNameOnly: unknown = null;
      try {
        await handleV2MusicDigestPost(db, userId, {
          top_artists: [{ name: "Cocomelon Nursery Rhymes" }],
        });
      } catch (err) {
        caughtNameOnly = err;
      }
      expect(caughtNameOnly).toBeInstanceOf(MusicDigestValidationError);

      const itemCount = db.prepare(`SELECT count(*) AS c FROM items`).get() as { c: number };
      expect(itemCount.c).toBe(0);
    } finally {
      db.close();
    }
  });

  it("handles PATCH discovery save & concert interest and preserves statuses across subsequent POST", async () => {
    const { db, userId } = setupMemoryDb();
    try {
      const basePayload = {
        discovery_picks: [
          { id: "disc-1", kind: "similar_artist", artist_name: "Caribou", title: "Caribou", reason: "Matches electronic rotation" },
        ],
        concerts: [
          { id: "conc-1", artist_name: "Caribou", title: "Caribou Live", venue: "X-TRA", city: "Zurich", country: "CH", event_date: "2026-12-18" },
        ],
      };

      await handleV2MusicDigestPost(db, userId, basePayload);
      const savedPatch = await handleV2MusicDigestPatch(db, userId, {
        action: "discovery_status",
        id: "disc-1",
        status: "saved",
      });
      expect(savedPatch.discoveryPicks[0].status).toBe("saved");
      expect(savedPatch.discoveryPicks[0].curioItemId).toBeTruthy();

      const concertPatch = await handleV2MusicDigestPatch(db, userId, {
        action: "concert_status",
        id: "conc-1",
        status: "going",
      });
      expect(concertPatch.concerts[0].status).toBe("going");

      // Re-sync from pipeline with default "new" statuses must preserve user selections
      await handleV2MusicDigestPost(db, userId, basePayload);
      const after = handleV2MusicDigestGet(db, userId);
      expect(after.discoveryPicks[0].status).toBe("saved");
      expect(after.concerts[0].status).toBe("going");
    } finally {
      db.close();
    }
  });

  it("routes creator[musician] to music MCP scope and gates curio_get_music_digest by scopes.music", async () => {
    const { db, userId } = setupMemoryDb();
    try {
      expect(resolveV2ItemMcpDomain({ kind: "creator", subtype: "musician" })).toBe("music");
      expect(resolveV2ItemMcpDomain({ kind: "creator", primaryDomain: "music" })).toBe("music");

      await handleV2MusicDigestPost(db, userId, {
        periods: {
          "4w": {
            top_artists: [{ name: "Boards of Canada" }],
            top_tracks: [{ title: "Roygbiv", artist: "Boards of Canada" }],
            top_playlists: [{ name: "Ambient Commute", platform: "spotify", track_count: 12 }],
          },
        },
        discovery_picks: [{ id: "d1", kind: "new_release", artist_name: "Autechre", title: "NTS" }],
        concerts: [{ id: "c1", artist_name: "Boards of Canada", title: "Rote Fabrik", venue: "Rote Fabrik", city: "Zurich", country: "CH", event_date: "2027-02-01" }],
      });

      const allowed = handleV2McpMusicDigest(db, userId, { period: "4w" }, DEFAULT_MCP_SCOPES);
      expect(allowed.blocked).toBe(false);
      if (!allowed.blocked) {
        expect(allowed.topArtists[0].name).toBe("Boards of Canada");
        expect(allowed.topPlaylists[0].name).toBe("Ambient Commute");
        expect(allowed.discoveryPicks?.length).toBe(1);
        expect(allowed.concerts?.length).toBe(1);
      }

      const locked = handleV2McpMusicDigest(
        db,
        userId,
        { period: "4w" },
        { ...DEFAULT_MCP_SCOPES, music: false }
      );
      expect(locked.blocked).toBe(true);
    } finally {
      db.close();
    }
  });
});
