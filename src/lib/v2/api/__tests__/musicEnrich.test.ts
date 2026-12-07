import { afterEach, describe, expect, it } from "bun:test";
import Database from "better-sqlite3";
import { applyV2Schema } from "@/db/v2/ddl";
import { seedV2Defaults } from "@/db/v2/seeds";
import { handleV2EnrichMusicPost } from "@/lib/v2/api/musicEnrich";
import { createItem, getItemDetails } from "@/lib/v2/items/service";

const openDbs: Database.Database[] = [];

function setupTestDb() {
  const db = new Database(":memory:");
  openDbs.push(db);
  applyV2Schema(db, { isMemory: true });
  seedV2Defaults(db);

  const ownerId = "owner-music-enrich";
  db.prepare(`INSERT INTO users (id, email, username) VALUES (?, ?, ?)`).run(
    ownerId,
    "music@test.local",
    "musicuser"
  );

  return { db, ownerId };
}

afterEach(() => {
  while (openDbs.length > 0) {
    const db = openDbs.pop();
    try {
      db?.close();
    } catch {
      // ignore
    }
  }
});

describe("v2 handleV2EnrichMusicPost", () => {
  it("enriches unenriched music album and track items and persists strict facets", async () => {
    const { db, ownerId } = setupTestDb();

    const albumItem = createItem(db, {
      ownerId,
      kind: "music",
      subtype: "album",
      title: "Discovery",
      brandOrCreator: "Daft Punk",
    });

    const trackItem = createItem(db, {
      ownerId,
      kind: "music",
      subtype: "track",
      title: "Midnight City",
      brandOrCreator: "M83",
    });

    const alreadyComplete = createItem(db, {
      ownerId,
      kind: "music",
      subtype: "album",
      title: "Random Access Memories",
      brandOrCreator: "Daft Punk",
      heroImageUrl: "https://example.com/ram.jpg",
      facets: {
        label: "Columbia",
        musicType: "album",
        genres: ["Electronic"],
      },
    });

    const fakeFetch = (async (input: RequestInfo | URL) => {
      const url = typeof input === "string" ? input : input.toString();

      if (url.includes("itunes.apple.com/search")) {
        if (url.includes("Midnight")) {
          return new Response(
            JSON.stringify({
              results: [
                {
                  collectionId: 9001,
                  trackName: "Midnight City",
                  artistName: "M83",
                  collectionName: "Hurry Up, We're Dreaming",
                  artworkUrl100: "https://is1-ssl.mzstatic.com/image/thumb/100x100bb.jpg",
                  releaseDate: "2011-10-18T07:00:00Z",
                  primaryGenreName: "Alternative",
                  trackTimeMillis: 244000,
                },
              ],
            }),
            { status: 200 }
          );
        }

        return new Response(
          JSON.stringify({
            results: [
              {
                collectionId: 5001,
                collectionName: "Discovery",
                artistName: "Daft Punk",
                artworkUrl100: "https://is1-ssl.mzstatic.com/image/thumb/100x100bb.jpg",
                releaseDate: "2001-03-12T08:00:00Z",
                primaryGenreName: "Electronic",
                trackCount: 2,
              },
            ],
          }),
          { status: 200 }
        );
      }

      if (url.includes("itunes.apple.com/lookup?id=5001")) {
        return new Response(
          JSON.stringify({
            results: [
              { wrapperType: "collection", collectionId: 5001, collectionName: "Discovery" },
              { wrapperType: "track", kind: "song", trackNumber: 1, trackName: "One More Time", trackTimeMillis: 320000, previewUrl: "https://preview.invalid/1" },
              { wrapperType: "track", kind: "song", trackNumber: 2, trackName: "Aerodynamic", trackTimeMillis: 212000, previewUrl: "https://preview.invalid/2" },
            ],
          }),
          { status: 200 }
        );
      }

      if (url.includes("musicbrainz.org/ws/2/release")) {
        return new Response(
          JSON.stringify({
            releases: [
              {
                id: "mb-rel-1",
                title: "Discovery",
                date: "2001-03-12",
                "artist-credit": [{ name: "Daft Punk", artist: { name: "Daft Punk" } }],
                "label-info": [{ label: { name: "Virgin Records" } }],
                media: [{ format: "Vinyl", "track-count": 14 }],
                "cover-art-archive": { front: true },
                tags: [{ name: "french house" }, { name: "electronic" }],
              },
            ],
          }),
          { status: 200 }
        );
      }

      if (url.includes("musicbrainz.org/ws/2/recording")) {
        return new Response(
          JSON.stringify({
            recordings: [
              {
                id: "mb-rec-1",
                title: "Midnight City",
                length: 244000,
                isrcs: ["US4551100101"],
                "artist-credit": [{ name: "M83", artist: { name: "M83" } }],
                releases: [
                  {
                    id: "mb-rel-2",
                    title: "Hurry Up, We're Dreaming",
                    date: "2011-10-18",
                    "label-info": [{ label: { name: "Mute" } }],
                  },
                ],
                tags: [{ name: "synthpop" }],
              },
            ],
          }),
          { status: 200 }
        );
      }

      if (url.includes("coverartarchive.org")) {
        return new Response(
          JSON.stringify({
            images: [{ front: true, image: "https://coverartarchive.org/release/mb-rel-1/front.jpg" }],
          }),
          { status: 200 }
        );
      }

      return new Response("{}", { status: 404 });
    }) as unknown as typeof fetch;

    const result = await handleV2EnrichMusicPost(db, ownerId, {
      limit: 10,
      fetchFn: fakeFetch,
      delayMs: 0,
    });

    expect(result.success).toBe(true);
    expect(result.totalChecked).toBe(2);
    expect(result.enrichedCount).toBe(2);
    expect(result.remaining).toBe(0);
    expect(result.updatedIds).toContain(albumItem.item.id);
    expect(result.updatedIds).toContain(trackItem.item.id);
    expect(result.updatedIds).not.toContain(alreadyComplete.item.id);

    const updatedAlbum = getItemDetails(db, albumItem.item.id)!;
    expect(updatedAlbum.item.hero_image_url).toBe("https://is1-ssl.mzstatic.com/image/thumb/600x600bb.jpg");
    expect(updatedAlbum.item.year).toBe(2001);
    const albumFacets = JSON.parse(updatedAlbum.item.facets_json || "{}");
    expect(albumFacets.label).toBe("Virgin Records");
    expect(albumFacets.tracklist).toEqual([
      { position: 1, title: "One More Time", durationSec: 320 },
      { position: 2, title: "Aerodynamic", durationSec: 212 },
    ]);

    const updatedTrack = getItemDetails(db, trackItem.item.id)!;
    expect(updatedTrack.item.hero_image_url).toBe("https://is1-ssl.mzstatic.com/image/thumb/600x600bb.jpg");
    expect(updatedTrack.item.year).toBe(2011);
    const trackFacets = JSON.parse(updatedTrack.item.facets_json || "{}");
    expect(trackFacets.isrc).toBe("US4551100101");
    expect(trackFacets.durationSec).toBe(244);
    expect(trackFacets.genres).toEqual(["Alternative"]);
    expect(trackFacets.musicType).toBe("track");
  });
});
