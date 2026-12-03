import { describe, expect, it } from "bun:test";
import Database from "better-sqlite3";
import { mkdtempSync, rmSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { applyV2Schema } from "@/db/v2/ddl";
import { seedV2Defaults } from "@/db/v2/seeds";
import { handleV2BatchImport, handleV2ClipCapture, handleV2OmniboxCapture } from "@/lib/v2/api/capture";
import { resolveMusicBrainz } from "@/lib/enrichment/providers/music";
import {
  parseExportifyCSV,
  parseSpotifyLibrary,
  parseYouTubeMusicCSV,
} from "@/lib/importers/music";
import { handleSyncDiscogsCollection } from "@/lib/v2/sync/discogs";
import { extractGameFromClip, isGameHost, resolveGame } from "@/lib/enrichment/providers/games";
import { parseBackloggdCSV, parseHltbCSV } from "@/lib/importers/games";
import { handleSyncSteamLibrary } from "@/lib/v2/sync/steam";
import { extractSoftwareFromClip, isSoftwareHost, resolveSoftware } from "@/lib/enrichment/providers/software";
import { classifySoftwareBookmark, parseBrewfile } from "@/lib/importers/software";
import {
  applyScroogeSubscriptionsToSoftwareItems,
  readScroogeSoftwareSubscriptions,
} from "@/lib/v2/sync/scroogeSoftware";
import { resolveArchetypeFromV2 } from "@/lib/v2/projection/archetypeMap";
import { silhouetteRegistry } from "@/components/cards/registry";
import { VinylDiscCard } from "@/components/cards/silhouettes/VinylDiscCard";
import { VinylCulturalMode } from "@/components/lightbox/modes/VinylCulturalMode";
import { GameCulturalMode } from "@/components/lightbox/modes/GameCulturalMode";
import { SoftwareAppCard } from "@/components/cards/silhouettes/SoftwareAppCard";

const NOW = "2026-12-03T12:00:00.000Z";

function asFetch(fn: (input: RequestInfo | URL) => Promise<Response>): typeof fetch {
  return fn as unknown as typeof fetch;
}

function setupMemoryDb(): { db: Database.Database; userId: string } {
  const db = new Database(":memory:");
  applyV2Schema(db, { isMemory: true });
  seedV2Defaults(db);
  const userId = "u-phase8";
  db.prepare(`INSERT INTO users (id, email, username, display_name) VALUES (?, ?, ?, ?)`).run(
    userId,
    "p8@curio.local",
    "p8collector",
    "Phase 8 Collector"
  );
  return { db, userId };
}

describe("Phase 8 Wave 2 Verticals (Music, Video Games, Software & Apps)", () => {
  it("8A Music: removes fabricated defaults, resolves tracks via MusicBrainz recording, imports Exportify/YT Music/Spotify, and syncs Discogs", async () => {
    const emptyFetch = asFetch(async () => new Response("{}", { status: 404 }));
    const fallbackMusic = await resolveMusicBrainz("Obscure Bootleg Session", { fetchFn: emptyFetch });
    expect(fallbackMusic).not.toBeNull();
    expect(fallbackMusic!.priceCents).toBeNull();
    expect((fallbackMusic!.coreStructuredData as any).rpm).toBeUndefined();
    expect(fallbackMusic!.recordLabel).toBeUndefined();
    expect(fallbackMusic!.canonicalUrl).toBe("");
    expect(fallbackMusic!.artist).not.toBe("Various Artists");

    const trackFetch = asFetch(async (input) => {
      const url = String(input);
      if (url.includes("musicbrainz.org/ws/2/recording")) {
        return new Response(
          JSON.stringify({
            recordings: [
              {
                id: "rec-1234",
                title: "Everything In Its Right Place",
                length: 251000,
                isrcs: ["GBAYE0000816"],
                "artist-credit": [{ artist: { name: "Radiohead" } }],
                releases: [{ id: "rel-kida", title: "Kid A", date: "2000-10-02" }],
              },
            ],
          }),
          { status: 200 }
        );
      }
      return new Response("{}", { status: 404 });
    });

    const trackRes = await resolveMusicBrainz("Everything In Its Right Place", {
      subType: "song",
      creatorHint: "Radiohead",
      fetchFn: trackFetch,
    });
    expect(trackRes?.coreStructuredData.musicType).toBe("track");
    expect(trackRes?.coreStructuredData.isrc).toBe("GBAYE0000816");
    expect(trackRes?.coreStructuredData.durationSec).toBe(251);
    expect(trackRes?.canonicalUrl).toBe("https://musicbrainz.org/recording/rec-1234");

    const exportifyCsv = [
      "Track URI,Track Name,Artist Name(s),Album Name,Album Release Date,Duration (ms),Genres,ISRC",
      "spotify:track:6v3KW9Front,All My Friends,LCD Soundsystem,Sound of Silver,2007-03-12,457000,\"indie rock,electronic\",US4GE0700001",
    ].join("\n");
    const ytCsv = [
      "Video ID,Song Title,Artist Name,Album Title,Duration",
      "ytVid99,Teardrop,Massive Attack,Mezzanine,330",
    ].join("\n");
    const spotifyJson = JSON.stringify({
      playlists: [
        {
          name: "Sunday Morning Espresso",
          items: [{ track: { trackName: "Avril 14th", artistName: "Aphex Twin" } }],
        },
      ],
    });

    const musicItems = [
      ...parseExportifyCSV(exportifyCsv),
      ...parseYouTubeMusicCSV(ytCsv),
      ...parseSpotifyLibrary(spotifyJson),
    ];
    expect(musicItems).toHaveLength(3);

    const { db, userId } = setupMemoryDb();
    try {
      const imp = await handleV2BatchImport(db, userId, musicItems);
      expect(imp.insertedCount).toBe(3);

      const discogsFetch = asFetch(async () =>
        new Response(
          JSON.stringify({
            pagination: { pages: 1 },
            releases: [
              {
                id: 987654,
                date_added: "2025-11-01T10:00:00Z",
                basic_information: {
                  id: 987654,
                  title: "Kind of Blue",
                  year: 1959,
                  artists: [{ name: "Miles Davis" }],
                  labels: [{ name: "Columbia", catno: "CL 1355" }],
                  formats: [{ name: "Vinyl", descriptions: ["LP", "Album"] }],
                  genres: ["Jazz"],
                },
              },
            ],
          }),
          { status: 200 }
        )
      );

      const discogsRes = await handleSyncDiscogsCollection(db, userId, {
        username: "curiofan",
        fetchFn: discogsFetch,
      });
      expect(discogsRes.createdCount).toBe(1);

      const musicRows = db
        .prepare(`SELECT kind, subtype, stance, facets_json FROM items WHERE owner_id = ? AND kind = 'music'`)
        .all(userId) as Array<{ kind: string; subtype: string; stance: string; facets_json: string }>;
      expect(musicRows).toHaveLength(4);
      const playlistRow = musicRows.find((r) => r.subtype === "playlist");
      expect(playlistRow).toBeDefined();
      expect(JSON.parse(playlistRow!.facets_json).tracklist).toHaveLength(1);
      const vinylRow = musicRows.find((r) => r.subtype === "album");
      expect(vinylRow?.stance).toBe("owned");
      expect(JSON.parse(vinylRow!.facets_json).catalogNo).toBe("CL 1355");
    } finally {
      db.close();
    }

    const trackCardHtml = renderToStaticMarkup(
      React.createElement(VinylDiscCard, {
        save: { id: "m-1", createdAt: NOW, typePath: "/media/music/song" },
        entity: {
          id: "m-1",
          title: "All My Friends",
          coreType: "MEDIA",
          brandOrCreator: "LCD Soundsystem",
          canonicalUrl: "https://open.spotify.com/track/6v3KW9Front",
          coreStructuredData: {
            musicType: "track",
            album: "Sound of Silver",
            durationSec: 457,
            bpm: 142,
          },
        },
      })
    );
    expect(trackCardHtml).toContain("7:37");
    expect(trackCardHtml).toContain("142 bpm");

    const modeHtml = renderToStaticMarkup(
      React.createElement(VinylCulturalMode, {
        save: { id: "m-2" },
        entity: {
          id: "m-2",
          title: "Kind of Blue",
          coreStructuredData: { artist: "Miles Davis", label: "Columbia", catalogNo: "CL 1355" },
        },
        readOnly: false,
        onQuickLink: () => {},
      })
    );
    expect(modeHtml).toContain('data-testid="vinyl-cultural-mode"');
    expect(modeHtml).toContain('data-testid="vinyl-mark-owned-btn"');
    expect(modeHtml).toContain('data-testid="vinyl-playlist-btn"');
  });

  it("8B Video Games: detects Steam URLs, resolves Steam/RAWG metadata, imports Backloggd/HLTB, syncs Steam library, and renders GameCulturalMode", async () => {
    expect(isGameHost("https://store.steampowered.com/app/367520/Hollow_Knight/")).toBe(true);
    expect(isGameHost("https://www.backloggd.com/games/hades/")).toBe(true);
    expect(isGameHost("https://github.com/team/repo")).toBe(false);

    const gameClip = extractGameFromClip({
      url: "https://store.steampowered.com/app/367520/Hollow_Knight/",
      name: "Hollow Knight on Steam",
      brand: "Team Cherry",
      description: "2017 hand-drawn action adventure for PC and Nintendo Switch",
    });
    expect(gameClip.steamAppId).toBe("367520");
    expect(gameClip.platforms).toContain("PC");
    expect(gameClip.platforms).toContain("Nintendo Switch");

    const steamFetch = asFetch(async (input) => {
      const url = String(input);
      if (url.includes("storesearch")) {
        return new Response(JSON.stringify({ items: [{ id: 367520 }] }), { status: 200 });
      }
      if (url.includes("appdetails")) {
        return new Response(
          JSON.stringify({
            "367520": {
              success: true,
              data: {
                name: "Hollow Knight",
                developers: ["Team Cherry"],
                publishers: ["Team Cherry"],
                platforms: { windows: true, mac: true, linux: true },
                genres: [{ description: "Action" }, { description: "Indie" }],
                metacritic: { score: 87 },
                release_date: { date: "24 Feb, 2017" },
                header_image: "https://cdn.steam/hollow.jpg",
              },
            },
          }),
          { status: 200 }
        );
      }
      return new Response("{}", { status: 404 });
    });

    const resolved = await resolveGame("Hollow Knight", { fetchFn: steamFetch });
    expect(resolved?.steamAppId).toBe("367520");
    expect(resolved?.metacriticScore).toBe(87);
    expect(resolved?.platforms).toContain("macOS");

    const backloggdCsv = [
      "Title,Platforms,Status,Rating,Hours Played,Release Date",
      "Baldur's Gate 3,\"PC, PS5\",Playing,4.5,84,2023",
    ].join("\n");
    const hltbCsv = [
      "Game,Platform,Status,Main Story,Playtime",
      "Celeste,Nintendo Switch,Completed,8.5,14",
    ].join("\n");
    const importedGames = [...parseBackloggdCSV(backloggdCsv), ...parseHltbCSV(hltbCsv)];
    expect(importedGames).toHaveLength(2);

    const { db, userId } = setupMemoryDb();
    try {
      const imp = await handleV2BatchImport(db, userId, importedGames);
      expect(imp.insertedCount).toBe(2);

      const omGame = await handleV2OmniboxCapture(
        db,
        userId,
        {
          input: "Hollow Knight",
          forcedTypePath: "/media/videogame",
          targetCandidate: { title: "Hollow Knight", typePath: "/media/videogame" },
        },
        { fetchFn: steamFetch }
      );
      expect(omGame.status).toBe(201);

      const libraryFetch = asFetch(async () =>
        new Response(
          JSON.stringify({
            response: {
              games: [{ appid: 1145360, name: "Hades", playtime_forever: 3120 }],
            },
          }),
          { status: 200 }
        )
      );
      const steamSync = await handleSyncSteamLibrary(db, userId, {
        steamId: "76561198000000000",
        apiKey: "test-key",
        fetchFn: libraryFetch,
      });
      expect(steamSync.createdCount).toBe(1);

      const hadesRow = db
        .prepare(`SELECT stance, consumption_state, private_state_json FROM items WHERE owner_id = ? AND title = 'Hades'`)
        .get(userId) as { stance: string; consumption_state: string; private_state_json: string };
      expect(hadesRow.stance).toBe("owned");
      expect(hadesRow.consumption_state).toBe("in_progress");
      expect(JSON.parse(hadesRow.private_state_json).hoursPlayed).toBe(52);
    } finally {
      db.close();
    }

    const modeHtml = renderToStaticMarkup(
      React.createElement(GameCulturalMode, {
        save: { id: "g-1", userCustomValues: { playStatus: "in_progress", hoursPlayed: 52, ownedPlatform: "Steam" } },
        entity: {
          title: "Hollow Knight",
          brandOrCreator: "Team Cherry",
          coreStructuredData: {
            platforms: ["PC", "macOS"],
            genres: ["Action", "Indie"],
            estimatedHoursMain: 27,
            metacriticScore: 87,
          },
        },
        onQuickLink: () => {},
      })
    );
    expect(modeHtml).toContain('data-testid="game-cultural-mode"');
    expect(modeHtml).toContain('data-testid="game-metacritic"');
    expect(modeHtml).toContain("87");
    expect(modeHtml).toContain('data-testid="game-status-in_progress"');
    expect(modeHtml).toContain('data-testid="game-link-hardware-btn"');
  });

  it("8C Software & Apps: resolves GitHub/AppStore/Homebrew, imports Brewfiles, reads Scrooge read-only, and dispatches software_app silhouette", async () => {
    expect(isSoftwareHost("https://github.com/obsidianmd/obsidian-releases")).toBe(true);
    expect(isSoftwareHost("https://apps.apple.com/us/app/things-3/id904280696")).toBe(true);
    expect(isSoftwareHost("https://formulae.brew.sh/cask/raycast")).toBe(true);

    const swClip = extractSoftwareFromClip({
      url: "https://github.com/oven-sh/bun",
      name: "Bun",
    });
    expect(swClip.githubRepo).toBe("oven-sh/bun");
    expect(swClip.pricingModel).toBe("open_source");

    const swFetch = asFetch(async (input) => {
      const url = String(input);
      if (url.includes("api.github.com/repos/oven-sh/bun")) {
        return new Response(
          JSON.stringify({
            full_name: "oven-sh/bun",
            name: "bun",
            owner: { login: "oven-sh", avatar_url: "https://avatars.gh/oven.png" },
            license: { spdx_id: "MIT" },
            language: "Zig",
            html_url: "https://github.com/oven-sh/bun",
            homepage: "https://bun.sh",
            description: "Incredibly fast JavaScript runtime",
          }),
          { status: 200 }
        );
      }
      if (url.includes("formulae.brew.sh/api/cask/raycast")) {
        return new Response(
          JSON.stringify({
            token: "raycast",
            name: ["Raycast"],
            desc: "Control your tools with a few keystrokes",
            homepage: "https://www.raycast.com",
          }),
          { status: 200 }
        );
      }
      return new Response("{}", { status: 404 });
    });

    const ghRes = await resolveSoftware("https://github.com/oven-sh/bun", { fetchFn: swFetch });
    expect(ghRes?.licenseType).toBe("MIT");
    expect(ghRes?.githubRepo).toBe("oven-sh/bun");

    const brewRes = await resolveSoftware("https://formulae.brew.sh/cask/raycast", { fetchFn: swFetch });
    expect(brewRes?.title).toBe("Raycast");
    expect(brewRes?.platforms).toContain("macOS");

    const brewfile = [
      '# Workstation tools',
      'brew "ripgrep"',
      'cask "raycast"',
      'mas "Things 3", id: 904280696',
    ].join("\n");
    const parsedBrew = parseBrewfile(brewfile);
    expect(parsedBrew).toHaveLength(3);
    expect(parsedBrew[1].homebrewCask).toBe("raycast");
    expect(parsedBrew[2].appstoreId).toBe("904280696");
    expect(classifySoftwareBookmark("https://github.com/oven-sh/bun", "Bun")?.githubRepo).toBe("oven-sh/bun");

    // Verify Scrooge read-only helper + absent path safety
    expect(readScroogeSoftwareSubscriptions("/tmp/does-not-exist-scrooge.db")).toEqual([]);
    const tmpDir = mkdtempSync(join(tmpdir(), "curio-scrooge-"));
    const scroogeDbPath = join(tmpDir, "scrooge.db");
    const { db, userId } = setupMemoryDb();
    try {
      const sdb = new Database(scroogeDbPath);
      sdb.exec(
        `CREATE TABLE recurring_expenses (id TEXT PRIMARY KEY, merchant TEXT, amount_cents INTEGER, currency TEXT, cadence TEXT, next_date TEXT);`
      );
      sdb.prepare(
        `INSERT INTO recurring_expenses (id, merchant, amount_cents, currency, cadence, next_date) VALUES (?, ?, ?, ?, ?, ?)`
      ).run("r-1", "Raycast", 800, "USD", "monthly", "2027-01-05");
      sdb.close();

      await handleV2BatchImport(db, userId, parsedBrew);
      const subs = readScroogeSoftwareSubscriptions(scroogeDbPath);
      expect(subs).toHaveLength(1);
      const applied = applyScroogeSubscriptionsToSoftwareItems(db, userId, subs);
      expect(applied.matchedCount).toBe(1);

      const rayRow = db
        .prepare(`SELECT facets_json, private_state_json FROM items WHERE owner_id = ? AND title = 'raycast'`)
        .get(userId) as { facets_json: string; private_state_json: string };
      expect(JSON.parse(rayRow.facets_json).billingCycle).toBe("monthly");
      expect(JSON.parse(rayRow.private_state_json).renewalDate).toBe("2027-01-05");
    } finally {
      db.close();
      rmSync(tmpDir, { recursive: true, force: true });
    }

    // Registry & archetype dispatch
    expect(resolveArchetypeFromV2("software", "app")).toBe("software_app");
    expect(silhouetteRegistry.resolveArchetypeFromTypePath("/product/software", false)).toBe("software_app");
    const CardComp = silhouetteRegistry.resolve("software_app", "standard");
    expect(CardComp).toBe(SoftwareAppCard);

    const cardHtml = renderToStaticMarkup(
      React.createElement(SoftwareAppCard, {
        save: { id: "sw-1", createdAt: NOW, userCustomValues: { renewalDate: "2027-01-05" } },
        entity: {
          id: "sw-1",
          title: "Raycast",
          coreType: "PRODUCT",
          typePath: "/product/software",
          canonicalUrl: "https://www.raycast.com",
          coreStructuredData: {
            platforms: ["macOS"],
            pricingModel: "subscription",
            billingCycle: "monthly",
          },
        },
      })
    );
    expect(cardHtml).toContain('data-testid="software-app-card"');
    expect(cardHtml).toContain("macOS");
    expect(cardHtml).toContain("2027-01-05");
  });
});
