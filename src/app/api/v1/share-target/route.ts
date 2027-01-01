import { NextRequest, NextResponse } from "next/server";
import {
  executeIngestionCascade,
  generateEntityKey,
} from "@/lib/ingest/cascade";
import { AuthError, requireAuth } from "@/lib/auth/service";
import { db, userSaves, globalEntities, sqlite } from "@/db";
import { shouldUseV2 } from "@/db/v2/runtime";
import { eq } from "drizzle-orm";
import crypto from "crypto";
import { writeFile, mkdir } from "fs/promises";
import { join, extname } from "path";
import { convertBufferToWebp } from "@/lib/media/webp";
import {
  handleV2OmniboxCapture,
  handleV2ShareImageCapture,
} from "@/lib/v2/api/capture";
import {
  extractStructuredQuote,
  handleV2CaptureQuote,
  resolveQuoteLocation,
  todayIsoDate,
} from "@/lib/v2/api/quotes";
import { transcribeAudio } from "@/lib/ingest/audio";

const AUDIO_SHARE_EXTS = new Set([".opus", ".ogg", ".m4a", ".mp3", ".wav", ".webm", ".weba", ".aac"]);

function isAudioUpload(file: File | null): file is File {
  if (!file || typeof file !== "object" || file.size <= 0) return false;
  if ((file.type || "").toLowerCase().startsWith("audio/")) return true;
  const ext = extname(file.name || "").toLowerCase();
  return AUDIO_SHARE_EXTS.has(ext);
}

/**
 * Extracts the first http/https URL from a shared text string, returning both the URL
 * and any surrounding commentary as personal notes.
 */
function extractUrlAndNotesFromSharedText(rawText: string): {
  extractedUrl: string | null;
  surroundingNotes: string | null;
} {
  const trimmed = rawText.trim();
  const urlMatch = trimmed.match(/https?:\/\/[^\s<>"]+/i);
  if (!urlMatch) {
    return { extractedUrl: null, surroundingNotes: null };
  }
  const extractedUrl = urlMatch[0].replace(/[.,;!?)]+$/, "");
  const remaining = trimmed.replace(urlMatch[0], "").replace(/\s+/g, " ").trim();
  return {
    extractedUrl,
    surroundingNotes: remaining.length > 0 ? remaining : null,
  };
}

export async function POST(req: NextRequest) {
  const wantsJson =
    req.headers.get("accept")?.includes("application/json") ||
    req.headers.get("x-requested-with") === "Omnibox";
  const hasBasePath = req.url.includes("/curio/");
  const redirectPrefix = hasBasePath ? "/curio" : "";

  try {
    const { user } = await requireAuth(req);
    const contentType = req.headers.get("content-type") || "";

    let title = "";
    let text = "";
    let url = "";
    let uploadedImageUrl: string | null = null;
    let sharedAudioFile: File | null = null;
    let shouldKeepSharedAudio = false;

    if (contentType.includes("multipart/form-data")) {
      const formData = await req.formData();
      title = ((formData.get("title") as string) || "").trim();
      text = ((formData.get("text") as string) || "").trim();
      url = ((formData.get("url") as string) || "").trim();
      shouldKeepSharedAudio = String(formData.get("keepAudio") || "").trim() === "1";
      const audioCandidate = (formData.get("audio") || formData.get("file")) as File | null;
      const imageCandidate = (formData.get("image") || formData.get("file")) as File | null;

      if (isAudioUpload(audioCandidate)) {
        sharedAudioFile = audioCandidate;
      } else if (imageCandidate && typeof imageCandidate === "object" && imageCandidate.size > 0) {
      // Handle persistent image upload into MEDIA_PATH (/data/media in Docker)
        try {
          const mediaDir = process.env.MEDIA_PATH || join(process.cwd(), "data", "media");
          await mkdir(mediaDir, { recursive: true });
          const rawName = (imageCandidate.name || "image.jpg").replace(/[^a-zA-Z0-9_.-]/g, "_");
          const rawExt = (rawName.split(".").pop() || "jpg").toLowerCase();
          const stem = rawName.replace(/\.[^.]+$/, "") || "image";
          const bytes = Buffer.from(await imageCandidate.arrayBuffer());
          const webpBuf = rawExt === "webp" ? bytes : await convertBufferToWebp(bytes, rawExt, { quality: 85, alphaQuality: 90 });
          const finalBuf = webpBuf ?? bytes;
          const filename = webpBuf ? `share-${Date.now()}-${stem}.webp` : `share-${Date.now()}-${rawName}`;
          await writeFile(join(/*turbopackIgnore: true*/ mediaDir, filename), finalBuf);
          uploadedImageUrl = `/curio/api/v1/media/${filename}`;
        } catch {
          // Non-fatal fallback
        }
      }
    } else {
      const body = await req.json().catch(() => ({}));
      title = (body.title || "").trim();
      text = (body.text || "").trim();
      url = (body.url || "").trim();
    }

    // If URL field wasn't explicitly set, check if shared text embeds a URL (standard iOS/Android behavior)
    let surroundingNotes: string | null = null;
    if (!url && text) {
      const extracted = extractUrlAndNotesFromSharedText(text);
      if (extracted.extractedUrl) {
        url = extracted.extractedUrl;
        surroundingNotes = extracted.surroundingNotes || (title ? title : null);
      }
    } else if (url && text && text !== url) {
      surroundingNotes = text;
    }

    const useV2 = shouldUseV2(sqlite, user.id);

    // Shared audio file (e.g. WhatsApp .opus/.ogg voice note -> Curio "M said")
    if (sharedAudioFile && useV2) {
      const rawBytes = Buffer.from(await sharedAudioFile.arrayBuffer());
      const mimeType = sharedAudioFile.type || "audio/ogg";
      const result = await transcribeAudio(rawBytes, mimeType, {
        filename: sharedAudioFile.name || "voice.opus",
        transcodeM4a: shouldKeepSharedAudio,
        timeoutMs: 45000,
      });

      let audioUrl: string | null = null;
      let audioDurationSec: number | null = null;
      if (shouldKeepSharedAudio) {
        const mediaBase = process.env.MEDIA_PATH || join(process.cwd(), "data", "media");
        const quotesDir = join(mediaBase, "quotes");
        await mkdir(quotesDir, { recursive: true });
        const fileExt = result.m4aBuffer
          ? ".m4a"
          : AUDIO_SHARE_EXTS.has(extname(sharedAudioFile.name || "").toLowerCase())
          ? extname(sharedAudioFile.name).toLowerCase()
          : ".opus";
        const filename = `quote-${Date.now()}-${crypto.randomUUID().slice(0, 8)}${fileExt}`;
        await writeFile(join(quotesDir, filename), result.m4aBuffer ?? rawBytes);
        audioUrl = `/curio/api/v1/media/quotes/${filename}`;
        audioDurationSec = result.durationSeconds ?? null;
      }

      const extracted = await extractStructuredQuote(result.text, { nowIso: todayIsoDate() });
      const resolvedLoc = await resolveQuoteLocation({ locationHint: extracted.locationHint });
      const saved = handleV2CaptureQuote(sqlite, user.id, {
        quoteText: extracted.quoteText,
        context: text || extracted.context,
        spokenAt: extracted.spokenAt,
        speaker: extracted.speaker || "Matilda",
        locationLabel: resolvedLoc.locationLabel,
        city: resolvedLoc.city,
        audioUrl,
        audioDurationSec,
        transcriptRaw: result.text,
        capturedBy: user.displayName || user.username,
        captureChannel: "whatsapp_share",
        language: extracted.language,
      });

      if (wantsJson) {
        return NextResponse.json(saved.body, { status: 201 });
      }
      return new Response(null, {
        status: 303,
        headers: {
          Location: `${redirectPrefix}/?board=m-said&shared=quote`,
        },
      });
    }

    // Pure image share / clipboard image paste -> create a first-class /media/image PhotoCard
    if (uploadedImageUrl && !url && (!text || text === "Pasted Image" || text === "Shared Image")) {
      const photoTitle =
        title && title !== "Pasted Image" && title !== "Shared Image"
          ? title
          : title || "Captured Photograph";

      if (useV2) {
        const res = handleV2ShareImageCapture(sqlite, user.id, {
          title: photoTitle,
          uploadedImageUrl,
          username: user.username,
          notes: surroundingNotes || null,
        });
        if (wantsJson) {
          return NextResponse.json(res.body, { status: 201 });
        }
        return new Response(null, {
          status: 303,
          headers: {
            Location: `${redirectPrefix}/?shared=success`,
          },
        });
      }

      const canonicalUrl = `https://curio.local${uploadedImageUrl}`;
      const { urlHash, entityKey } = generateEntityKey(canonicalUrl, photoTitle);

      const [photoEntity] = await db
        .insert(globalEntities)
        .values({
          urlHash,
          entityKey,
          canonicalUrl,
          coreType: "MEDIA",
          typePath: "/media/image",
          title: photoTitle,
          summary: surroundingNotes || "Captured visual inspiration",
          heroImageUrl: uploadedImageUrl,
          brandOrCreator: `@${user.username}`,
          coreStructuredData: {
            title: photoTitle,
            imageUrl: uploadedImageUrl,
            photographer: `@${user.username}`,
            capturedAt: new Date().toISOString(),
          },
          extendedAttributes: {},
        })
        .returning();

      const [photoSave] = await db
        .insert(userSaves)
        .values({
          userId: user.id,
          entityId: photoEntity.id,
          typePath: "/media/image",
          isPrivateMemo: false,
          personalNotes: surroundingNotes || null,
          userCustomValues: {},
          candidateFallbacks: [],
          autoTags: ["photo", "image"],
          enrichmentStatus: "ENRICHED",
          visibility: "PRIVATE",
        })
        .returning();

      if (wantsJson) {
        return NextResponse.json(
          {
            status: "created",
            is_private_memo: false,
            entity_id: photoEntity.id,
            save: photoSave,
            entity: photoEntity,
            candidate_fallbacks: [],
          },
          { status: 201 }
        );
      }

      return new Response(null, {
        status: 303,
        headers: {
          Location: `${redirectPrefix}/?shared=success`,
        },
      });
    }

    const input = url || text || title || (uploadedImageUrl ? "Shared Image" : "Shared Item");

    if (input.trim()) {
      if (useV2) {
        const capRes = await handleV2OmniboxCapture(sqlite, user.id, {
          input: input.trim(),
        });
        const itemId = (capRes.body.entity as any)?.id || (capRes.body.save as any)?.id;
        if (itemId) {
          if (surroundingNotes) {
            const curNotes = String((capRes.body.save as any)?.personalNotes || "");
            const merged = [curNotes, surroundingNotes].filter(Boolean).join("\n").trim();
            if (merged && merged !== curNotes) {
              sqlite
                .prepare(`UPDATE items SET personal_notes = ? WHERE id = ? AND owner_id = ?`)
                .run(merged, itemId, user.id);
            }
          }
          if (uploadedImageUrl && !(capRes.body.entity as any)?.heroImageUrl) {
            sqlite
              .prepare(`UPDATE items SET hero_image_url = ? WHERE id = ? AND owner_id = ?`)
              .run(uploadedImageUrl, itemId, user.id);
          }
        }
        if (wantsJson) {
          return NextResponse.json(capRes.body, { status: 201 });
        }
        return new Response(null, {
          status: 303,
          headers: {
            Location: `${redirectPrefix}/?shared=success`,
          },
        });
      }

      const res = await executeIngestionCascade({
        input: input.trim(),
        userId: user.id,
        skipLocalLlm: true,
      });

      if (res.save && (res.status === "created" || Boolean(url))) {
        const mergedNotes = [res.save.personalNotes, surroundingNotes]
          .filter(Boolean)
          .join("\n")
          .trim();

        if (mergedNotes && mergedNotes !== res.save.personalNotes) {
          await db
            .update(userSaves)
            .set({ personalNotes: mergedNotes })
            .where(eq(userSaves.id, res.save.id))
            .catch(() => {});
          res.save.personalNotes = mergedNotes;
        }

        if (res.status === "created" && uploadedImageUrl && res.entity && !res.entity.heroImageUrl) {
          await db
            .update(globalEntities)
            .set({ heroImageUrl: uploadedImageUrl })
            .where(eq(globalEntities.id, res.entity.id))
            .catch(() => {});
          res.entity.heroImageUrl = uploadedImageUrl;
        }
      }

      if (wantsJson) {
        return NextResponse.json(res, { status: 201 });
      }
    }

    return new Response(null, {
      status: 303,
      headers: {
        Location: `${redirectPrefix}/?shared=success`,
      },
    });
  } catch (err: any) {
    if (err instanceof AuthError) {
      if (wantsJson) {
        return NextResponse.json({ error: err.message }, { status: err.statusCode });
      }
      return new Response(null, {
        status: 303,
        headers: {
          Location: `${redirectPrefix}/?auth=required`,
        },
      });
    }
    if (wantsJson) {
      return NextResponse.json({ error: err.message || "Share target error" }, { status: 500 });
    }
    return new Response(null, {
      status: 303,
      headers: {
        Location: `${redirectPrefix}/?shared=error&msg=${encodeURIComponent(err.message)}`,
      },
    });
  }
}
