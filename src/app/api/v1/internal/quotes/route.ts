import { NextRequest, NextResponse } from "next/server";
import { sqlite } from "@/db";
import { shouldUseV2 } from "@/db/v2/runtime";
import { resolvePrimaryCurioOwnerId, verifyInternalCellarAuth } from "@/lib/v2/api/internalAuth";
import { handleV2CaptureQuote } from "@/lib/v2/api/quotes";

function capitalizePrincipal(raw: string): string {
  const s = raw.trim();
  if (!s) return "Unknown";
  return s.charAt(0).toUpperCase() + s.slice(1);
}

export async function POST(req: NextRequest) {
  const auth = verifyInternalCellarAuth(req);
  if (!auth.ok) return auth.response;

  const ownerId = resolvePrimaryCurioOwnerId(sqlite);
  if (!ownerId || !shouldUseV2(sqlite, ownerId)) {
    return NextResponse.json({ error: "curio_v2_unavailable" }, { status: 503 });
  }

  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body || typeof body !== "object") {
    return NextResponse.json({ error: "invalid_json" }, { status: 400 });
  }

  const quoteText = String(body.quote_text || "").trim();
  if (!quoteText || quoteText.length > 1000) {
    return NextResponse.json({ error: "invalid_quote_text" }, { status: 400 });
  }

  const context = typeof body.context === "string" ? body.context.trim().slice(0, 400) : "";
  const rawDate = typeof body.spoken_at === "string" ? body.spoken_at.trim() : "";
  const spokenAt = /^\d{4}-\d{2}-\d{2}$/.test(rawDate) ? rawDate : undefined;
  const locationHint =
    typeof body.location_hint === "string" ? body.location_hint.trim().slice(0, 120) : "";
  const speaker =
    typeof body.speaker === "string" && body.speaker.trim()
      ? body.speaker.trim().slice(0, 60)
      : "Matilda";
  const rawLang = typeof body.language === "string" ? body.language.trim().toLowerCase() : "";
  const language = rawLang === "es" || rawLang === "en" || rawLang === "de" ? rawLang : undefined;

  const result = handleV2CaptureQuote(sqlite, ownerId, {
    quoteText,
    context,
    spokenAt,
    speaker,
    locationHint,
    capturedBy: capitalizePrincipal(auth.context.principal),
    captureChannel: "agent_gateway",
    language,
  });

  // Strictly sanitized write-only ack — never echoes raw GPS or street address
  return NextResponse.json(result.body.sanitizedAck, { status: 201 });
}
