import crypto from "crypto";
import { mkdir, writeFile } from "fs/promises";
import { join, extname } from "path";
import { NextRequest, NextResponse } from "next/server";
import { sqlite } from "@/db";
import { shouldUseV2 } from "@/db/v2/runtime";
import { requireAuth, AuthError } from "@/lib/auth/service";
import { transcribeAudio, AudioTranscriptionUnavailableError } from "@/lib/ingest/audio";
import {
  computeChildAge,
  extractStructuredQuote,
  handleV2CaptureQuote,
  isMatildaSpeaker,
  resolveQuoteLocation,
  todayIsoDate,
} from "@/lib/v2/api/quotes";

const ALLOWED_AUDIO_EXTS = new Set([".m4a", ".mp3", ".ogg", ".opus", ".wav", ".webm", ".weba", ".aac", ".mp4"]);

function parseOptionalNumber(raw: unknown): number | null {
  if (raw === null || raw === undefined || raw === "") return null;
  const n = typeof raw === "number" ? raw : Number(raw);
  return Number.isFinite(n) ? n : null;
}

function safeAudioExtension(filename?: string | null, mimeType?: string | null): string {
  const fromName = filename ? extname(filename).toLowerCase() : "";
  if (ALLOWED_AUDIO_EXTS.has(fromName)) return fromName;
  const m = (mimeType || "").toLowerCase();
  if (m.includes("mp4") || m.includes("m4a")) return ".m4a";
  if (m.includes("opus")) return ".opus";
  if (m.includes("ogg")) return ".ogg";
  if (m.includes("webm")) return ".webm";
  if (m.includes("mpeg") || m.includes("mp3")) return ".mp3";
  if (m.includes("aac")) return ".aac";
  return ".wav";
}

function capitalizeName(raw?: string | null): string | undefined {
  const s = (raw || "").trim();
  if (!s) return undefined;
  return s.charAt(0).toUpperCase() + s.slice(1);
}

async function archiveQuoteAudio(
  bytes: Buffer,
  ext: string
): Promise<string> {
  const mediaBase = process.env.MEDIA_PATH || join(process.cwd(), "data", "media");
  const quotesDir = join(mediaBase, "quotes");
  await mkdir(quotesDir, { recursive: true });
  const id = crypto.randomUUID().slice(0, 8);
  const filename = `quote-${Date.now()}-${id}${ext}`;
  await writeFile(join(quotesDir, filename), bytes);
  return `/curio/api/v1/media/quotes/${filename}`;
}

export async function POST(req: NextRequest) {
  try {
    const { user } = await requireAuth(req);
    if (!shouldUseV2(sqlite, user.id)) {
      return NextResponse.json({ error: "Quote capture requires Schema v2" }, { status: 400 });
    }

    const contentType = req.headers.get("content-type") || "";
    const defaultCapturedBy = capitalizeName(user.displayName || user.username);

    if (contentType.includes("multipart/form-data")) {
      const formData = await req.formData();
      const audioFile = (formData.get("audio") || formData.get("file")) as File | null;
      const mode = String(formData.get("mode") || "save").trim().toLowerCase();
      const lat = parseOptionalNumber(formData.get("lat"));
      const lng = parseOptionalNumber(formData.get("lng"));
      const explicitLocation = String(formData.get("locationLabel") || "").trim() || null;
      const explicitContext = String(formData.get("context") || "").trim();
      const explicitSpeaker = String(formData.get("speaker") || "").trim();
      const explicitDate = String(formData.get("spokenAt") || "").trim();
      const capturedBy = String(formData.get("capturedBy") || "").trim() || defaultCapturedBy;
      const captureChannel = String(formData.get("captureChannel") || "voice_pwa").trim();
      const languageHint = String(formData.get("language") || "").trim().toLowerCase() || undefined;
      const keepAudioRaw = String(formData.get("keepAudio") || "").trim().toLowerCase();
      const shouldKeepAudio = keepAudioRaw === "1" || keepAudioRaw === "true";

      if (!audioFile || typeof audioFile !== "object" || audioFile.size === 0) {
        return NextResponse.json({ error: "Missing audio file" }, { status: 400 });
      }

      const rawBytes = Buffer.from(await audioFile.arrayBuffer());
      const mimeType = audioFile.type || "audio/webm";
      const result = await transcribeAudio(rawBytes, mimeType, {
        filename: audioFile.name || undefined,
        language: languageHint,
        transcodeM4a: shouldKeepAudio,
        timeoutMs: 45000,
      });

      let audioUrl: string | null = null;
      let audioDurationSec: number | null = null;
      if (shouldKeepAudio) {
        const archiveBytes = result.m4aBuffer ?? rawBytes;
        const archiveExt = result.m4aBuffer ? ".m4a" : safeAudioExtension(audioFile.name, mimeType);
        audioUrl = await archiveQuoteAudio(archiveBytes, archiveExt);
        audioDurationSec = result.durationSeconds ?? null;
      }

      const extracted = await extractStructuredQuote(result.text, {
        nowIso: todayIsoDate(),
      });
      const resolvedLoc = await resolveQuoteLocation({
        lat,
        lng,
        locationLabel: explicitLocation,
        locationHint: extracted.locationHint,
      });

      const speaker = explicitSpeaker || extracted.speaker || "Matilda";
      const spokenAt = /^\d{4}-\d{2}-\d{2}$/.test(explicitDate) ? explicitDate : extracted.spokenAt;
      const context = explicitContext || extracted.context;
      const age = isMatildaSpeaker(speaker) ? computeChildAge(spokenAt) : null;
      const language =
        extracted.language ||
        (result.language === "es" || result.language === "en" || result.language === "de"
          ? result.language
          : undefined);

      if (mode === "extract") {
        return NextResponse.json({
          success: true,
          draft: {
            quoteText: extracted.quoteText,
            context,
            speaker,
            spokenAt,
            ageLabel: age?.ageLabel ?? null,
            locationLabel: resolvedLoc.locationLabel,
            city: resolvedLoc.city ?? null,
            audioUrl,
            audioDurationSec,
            transcriptRaw: result.text,
            language: language ?? null,
          },
        });
      }

      const saved = handleV2CaptureQuote(sqlite, user.id, {
        quoteText: extracted.quoteText,
        context,
        spokenAt,
        speaker,
        locationLabel: resolvedLoc.locationLabel,
        city: resolvedLoc.city,
        audioUrl,
        audioDurationSec,
        transcriptRaw: result.text,
        capturedBy,
        captureChannel,
        language,
      });
      return NextResponse.json(saved.body, { status: 201 });
    }

    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const rawQuoteText = String(body.quoteText || body.text || "").trim();
    if (!rawQuoteText) {
      return NextResponse.json({ error: "quoteText is required" }, { status: 400 });
    }

    const skipExtract = Boolean(body.skipExtract || body.audioUrl);
    const extracted = skipExtract
      ? {
          quoteText: rawQuoteText,
          context: String(body.context || "").trim(),
          speaker: String(body.speaker || "Matilda").trim() || "Matilda",
          spokenAt:
            typeof body.spokenAt === "string" && /^\d{4}-\d{2}-\d{2}$/.test(body.spokenAt)
              ? body.spokenAt
              : todayIsoDate(),
          locationHint: String(body.locationHint || "").trim(),
          language:
            body.language === "es" || body.language === "en" || body.language === "de"
              ? body.language
              : undefined,
        }
      : await extractStructuredQuote(rawQuoteText, { nowIso: todayIsoDate() });

    const resolvedLoc = await resolveQuoteLocation({
      lat: parseOptionalNumber(body.lat),
      lng: parseOptionalNumber(body.lng),
      locationLabel: typeof body.locationLabel === "string" ? body.locationLabel : null,
      locationHint: extracted.locationHint,
    });

    const explicitContext = typeof body.context === "string" && body.context.trim() ? body.context.trim() : "";
    const explicitSpeaker = typeof body.speaker === "string" && body.speaker.trim() ? body.speaker.trim() : "";
    const explicitDate =
      typeof body.spokenAt === "string" && /^\d{4}-\d{2}-\d{2}$/.test(body.spokenAt)
        ? body.spokenAt
        : "";

    const keepAudioAllowed = body.keepAudio !== false;
    const savedAudioUrl =
      keepAudioAllowed && typeof body.audioUrl === "string" && body.audioUrl.trim()
        ? body.audioUrl.trim()
        : null;
    const savedAudioDurationSec = savedAudioUrl ? parseOptionalNumber(body.audioDurationSec) : null;

    const saved = handleV2CaptureQuote(sqlite, user.id, {
      quoteText: skipExtract ? rawQuoteText : extracted.quoteText,
      context: explicitContext || extracted.context,
      spokenAt: explicitDate || extracted.spokenAt,
      speaker: explicitSpeaker || extracted.speaker || "Matilda",
      locationLabel: resolvedLoc.locationLabel,
      city: (typeof body.city === "string" && body.city.trim()) || resolvedLoc.city,
      audioUrl: savedAudioUrl,
      audioDurationSec: savedAudioDurationSec,
      transcriptRaw: typeof body.transcriptRaw === "string" ? body.transcriptRaw : null,
      capturedBy:
        typeof body.capturedBy === "string" && body.capturedBy.trim()
          ? body.capturedBy.trim()
          : defaultCapturedBy,
      captureChannel:
        typeof body.captureChannel === "string" && body.captureChannel.trim()
          ? body.captureChannel.trim()
          : "direct_text",
      language:
        body.language === "es" || body.language === "en" || body.language === "de"
          ? body.language
          : extracted.language,
    });

    return NextResponse.json(saved.body, { status: 201 });
  } catch (err: unknown) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.statusCode });
    }
    if (err instanceof AudioTranscriptionUnavailableError) {
      return NextResponse.json({ error: err.message }, { status: err.statusCode });
    }
    const msg = err instanceof Error ? err.message : "Failed to capture quote";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
