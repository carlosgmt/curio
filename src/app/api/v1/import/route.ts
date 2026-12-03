import { NextRequest, NextResponse } from "next/server";
import { parseLetterboxdCSV } from "@/lib/importers/letterboxd";
import { parseGoodreadsCSV } from "@/lib/importers/goodreads";
import { parseBookmarksHTML, hydrateTopBookmarks } from "@/lib/importers/bookmarks";
import { parseGoogleKeepTakeout, parseGoogleMapsSavedPlaces } from "@/lib/importers/takeout";
import { parseCellarTrackerCSV, parseVivinoCSV } from "@/lib/importers/wines";
import {
  parseExportifyCSV,
  parseSpotifyLibrary,
  parseYouTubeMusicCSV,
} from "@/lib/importers/music";
import { parseBackloggdCSV, parseHltbCSV } from "@/lib/importers/games";
import { parseBrewfile } from "@/lib/importers/software";
import { importInstagramExport } from "@/lib/importers/instagramExport";
import { ingestImportedItems, type AnyImportedItem } from "@/lib/importers/batchIngest";
import { requireAuth, AuthError } from "@/lib/auth/service";
import { sqlite } from "@/db";
import { shouldUseV2 } from "@/db/v2/runtime";
import { handleV2BatchImport, handleV2InstagramImport } from "@/lib/v2/api/capture";

export async function POST(req: NextRequest) {
  try {
    const { user } = await requireAuth(req);
    const body = await req.json();
    const platform = (body.platform || "auto").toLowerCase();
    const rawContent = body.payload || body.csvText || "";

    if (!rawContent || (typeof rawContent !== "string" && !Array.isArray(rawContent))) {
      return NextResponse.json({ error: "Missing or invalid payload / csvText" }, { status: 400 });
    }

    const useV2 = shouldUseV2(sqlite, user.id);

    if (platform === "instagram") {
      const igResult = useV2
        ? await handleV2InstagramImport(sqlite, user.id, rawContent as any)
        : await importInstagramExport(user.id, rawContent as any, {
            hydrateLimit: typeof body.hydrateLimit === "number" ? body.hydrateLimit : 0,
          });
      return NextResponse.json({
        success: true,
        platform: "instagram",
        parsedCount: igResult.parsedCount,
        insertedCount: igResult.createdSaves,
        updatedCount: igResult.updatedSaves,
        boardsCreated: igResult.boardsCreated,
        cacheHitCount: 0,
        errors: [],
      });
    }

    let items: AnyImportedItem[] = [];
    let detectedPlatform = platform;

    // 1. Explicit or auto-detected parsing
    if (platform === "letterboxd") {
      items = parseLetterboxdCSV(String(rawContent));
    } else if (platform === "goodreads") {
      items = parseGoodreadsCSV(String(rawContent));
    } else if (platform === "bookmarks") {
      const parsed = parseBookmarksHTML(String(rawContent));
      items = await hydrateTopBookmarks(parsed, 20);
    } else if (platform === "keep") {
      if (Array.isArray(rawContent)) {
        items = parseGoogleKeepTakeout(rawContent);
      } else {
        items = parseGoogleKeepTakeout([{ name: "keep_import.json", content: String(rawContent) }]);
      }
    } else if (platform === "maps") {
      items = parseGoogleMapsSavedPlaces(String(rawContent), body.format || "auto");
    } else if (platform === "vivino") {
      items = parseVivinoCSV(String(rawContent));
    } else if (platform === "cellartracker") {
      items = parseCellarTrackerCSV(String(rawContent));
    } else if (platform === "exportify") {
      items = parseExportifyCSV(String(rawContent));
    } else if (platform === "youtube_music") {
      items = parseYouTubeMusicCSV(String(rawContent));
    } else if (platform === "spotify") {
      items = parseSpotifyLibrary(typeof rawContent === "string" ? rawContent : JSON.stringify(rawContent));
    } else if (platform === "backloggd") {
      items = parseBackloggdCSV(String(rawContent));
    } else if (platform === "hltb") {
      items = parseHltbCSV(String(rawContent));
    } else if (platform === "brewfile") {
      items = parseBrewfile(String(rawContent));
    } else {
      // Auto-detection engine
      const contentStr = typeof rawContent === "string" ? rawContent : JSON.stringify(rawContent);
      if (
        contentStr.includes("saved_saved_media") ||
        contentStr.includes("saved_collections") ||
        /instagram\.com\/(?:p|reel)\//i.test(contentStr)
      ) {
        const igResult = useV2
          ? await handleV2InstagramImport(sqlite, user.id, rawContent as any)
          : await importInstagramExport(user.id, rawContent as any, {
              hydrateLimit: typeof body.hydrateLimit === "number" ? body.hydrateLimit : 0,
            });
        return NextResponse.json({
          success: true,
          platform: "instagram",
          parsedCount: igResult.parsedCount,
          insertedCount: igResult.createdSaves,
          updatedCount: igResult.updatedSaves,
          boardsCreated: igResult.boardsCreated,
          cacheHitCount: 0,
          errors: [],
        });
      }
      if (contentStr.includes("<DL>") || contentStr.includes("NETSCAPE-Bookmark-file-1")) {
        detectedPlatform = "bookmarks";
        const parsed = parseBookmarksHTML(contentStr);
        items = await hydrateTopBookmarks(parsed, 20);
      } else if (contentStr.includes("Letterboxd URI") || (contentStr.includes("Name") && contentStr.includes("Year"))) {
        detectedPlatform = "letterboxd";
        items = parseLetterboxdCSV(contentStr);
      } else if (contentStr.includes("Goodreads") || contentStr.includes("Book Id") || contentStr.includes("ISBN")) {
        detectedPlatform = "goodreads";
        items = parseGoodreadsCSV(contentStr);
      } else if (contentStr.includes("FeatureCollection") || (contentStr.includes('"features"') && contentStr.includes('"geometry"'))) {
        detectedPlatform = "maps";
        items = parseGoogleMapsSavedPlaces(contentStr, "geojson");
      } else if (contentStr.includes("userEditedTimestampUsec") || contentStr.includes('<div class="note">') || contentStr.includes('"listContent"')) {
        detectedPlatform = "keep";
        items = parseGoogleKeepTakeout([{ name: "takeout.json", content: contentStr }]);
      } else if (contentStr.includes("Google Maps URL") || (contentStr.includes("Address") && contentStr.includes("Place Name"))) {
        detectedPlatform = "maps";
        items = parseGoogleMapsSavedPlaces(contentStr, "csv");
      } else if (contentStr.includes("iWine") && (contentStr.includes("BeginConsume") || contentStr.includes("MasterVarietal"))) {
        detectedPlatform = "cellartracker";
        items = parseCellarTrackerCSV(contentStr);
      } else if (contentStr.includes("Winery") && (contentStr.includes("Regional wine style") || contentStr.includes("Average rating"))) {
        detectedPlatform = "vivino";
        items = parseVivinoCSV(contentStr);
      } else if (contentStr.includes("Track Name") && contentStr.includes("Artist Name(s)")) {
        detectedPlatform = "exportify";
        items = parseExportifyCSV(contentStr);
      } else if (contentStr.includes("Song Title") && (contentStr.includes("Video ID") || contentStr.includes("Playlist"))) {
        detectedPlatform = "youtube_music";
        items = parseYouTubeMusicCSV(contentStr);
      } else if (
        contentStr.includes('"tracks"') &&
        (contentStr.includes("spotify:track:") || contentStr.includes('"trackName"'))
      ) {
        detectedPlatform = "spotify";
        items = parseSpotifyLibrary(contentStr);
      } else if (contentStr.includes("Backloggd URI") || (contentStr.includes("Platforms") && contentStr.includes("Hours Played"))) {
        detectedPlatform = "backloggd";
        items = parseBackloggdCSV(contentStr);
      } else if (contentStr.includes("Main Story") && contentStr.includes("Completionist")) {
        detectedPlatform = "hltb";
        items = parseHltbCSV(contentStr);
      } else if (/^(?:brew|cask|mas)\s+["']/m.test(contentStr)) {
        detectedPlatform = "brewfile";
        items = parseBrewfile(contentStr);
      } else {
        return NextResponse.json(
          {
            error:
              "Could not auto-detect format. Specify platform as 'letterboxd', 'goodreads', 'bookmarks', 'keep', 'maps', 'vivino', 'cellartracker', 'exportify', 'spotify', 'youtube_music', 'backloggd', 'hltb', or 'brewfile'.",
          },
          { status: 400 }
        );
      }
    }

    if (items.length === 0) {
      return NextResponse.json({ error: "No valid records found in payload." }, { status: 400 });
    }

    const result = useV2
      ? await handleV2BatchImport(sqlite, user.id, items)
      : await ingestImportedItems(items, user.id);

    return NextResponse.json({
      success: true,
      platform: detectedPlatform,
      parsedCount: items.length,
      insertedCount: result.insertedCount,
      cacheHitCount: result.cacheHitCount,
      errors: result.errors,
    });
  } catch (error: any) {
    if (error instanceof AuthError) {
      return NextResponse.json({ error: error.message }, { status: error.statusCode });
    }
    console.error("Import processing error:", error);
    return NextResponse.json({ error: error.message || "Failed to process import" }, { status: 500 });
  }
}
