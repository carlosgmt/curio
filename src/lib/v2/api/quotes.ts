import type Database from "better-sqlite3";
import { createCollection, addItemToCollection, refreshOwnerCollectionCounts } from "@/lib/v2/collections/service";
import { createItem, getItemDetails, updateItem } from "@/lib/v2/items/service";
import { toLegacyCardProjectionFromDetails } from "@/lib/v2/projection/legacyCard";
import { generateJsonCompletion, releaseLocalLlmModel } from "@/lib/llm/client";

export const DEFAULT_MATILDA_DOB = process.env.MATILDA_DOB || "2024-06-03";
const DEFAULT_HOME_LAT = Number(process.env.HOME_LAT || 47.3408);
const DEFAULT_HOME_LNG = Number(process.env.HOME_LNG || 8.5194);
const HOME_RADIUS_METERS = 250;
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export interface QuoteCaptureInput {
  quoteText: string;
  context?: string | null;
  spokenAt?: string | null;
  speaker?: string | null;
  locationLabel?: string | null;
  city?: string | null;
  locationHint?: string | null;
  lat?: number | null;
  lng?: number | null;
  audioUrl?: string | null;
  audioDurationSec?: number | null;
  transcriptRaw?: string | null;
  capturedBy?: string | null;
  captureChannel?: string | null;
  language?: string | null;
}

export interface ExtractedQuoteDraft {
  quoteText: string;
  context: string;
  speaker: string;
  spokenAt: string;
  locationHint: string;
  language?: string;
}

export function isMatildaSpeaker(speaker?: string | null): boolean {
  const s = (speaker || "").trim().toLowerCase();
  return s === "matilda" || s === "m";
}

export function computeChildAge(
  dateIso: string,
  dob: string = DEFAULT_MATILDA_DOB
): { ageLabel: string; ageMonths: number } | null {
  if (!ISO_DATE_RE.test(dateIso) || !ISO_DATE_RE.test(dob)) return null;
  const [by, bm, bd] = dob.split("-").map(Number);
  const [dy, dm, dd] = dateIso.split("-").map(Number);
  if (
    !Number.isFinite(by) ||
    !Number.isFinite(bm) ||
    !Number.isFinite(bd) ||
    !Number.isFinite(dy) ||
    !Number.isFinite(dm) ||
    !Number.isFinite(dd)
  ) {
    return null;
  }
  let months = (dy - by) * 12 + (dm - bm);
  if (dd < bd) months -= 1;
  if (months < 0) return null;
  const years = Math.floor(months / 12);
  const rem = months % 12;
  const ageLabel = years > 0 ? `${years}y ${rem}m` : `${rem}m`;
  return { ageLabel, ageMonths: months };
}

function haversineMeters(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function inferCityFromLabel(label: string): string | undefined {
  const trimmed = label.trim();
  if (!trimmed) return undefined;
  const parts = trimmed.split(/\s*[·,]\s*/).map((p) => p.trim()).filter(Boolean);
  if (parts.length >= 2) return parts[parts.length - 1];
  const lower = trimmed.toLowerCase();
  if (lower.includes("zurich") || lower.includes("zürich") || lower.includes("greencity")) {
    return "Zürich";
  }
  if (lower.includes("madrid") || lower.includes("boadilla")) {
    return lower.includes("boadilla") ? "Boadilla del Monte" : "Madrid";
  }
  if (lower.includes("granada")) return "Granada";
  if (lower.length <= 40) return trimmed;
  return undefined;
}

export async function resolveQuoteLocation(input: {
  lat?: number | null;
  lng?: number | null;
  locationLabel?: string | null;
  locationHint?: string | null;
  fetchFn?: typeof fetch;
}): Promise<{ locationLabel: string; city: string | undefined }> {
  const { lat, lng, locationLabel, locationHint } = input;
  const validCoords =
    typeof lat === "number" &&
    typeof lng === "number" &&
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    lat >= -90 &&
    lat <= 90 &&
    lng >= -180 &&
    lng <= 180 &&
    !(lat === 0 && lng === 0);

  if (validCoords) {
    if (haversineMeters(lat, lng, DEFAULT_HOME_LAT, DEFAULT_HOME_LNG) <= HOME_RADIUS_METERS) {
      return { locationLabel: "Home · Zürich", city: "Zürich" };
    }
    const fetchFn = input.fetchFn ?? fetch;
    try {
      const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${encodeURIComponent(
        String(lat)
      )}&lon=${encodeURIComponent(String(lng))}&zoom=16`;
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 4000);
      const res = await fetchFn(url, {
        headers: { "User-Agent": "Curio/2.1" },
        signal: controller.signal,
      });
      clearTimeout(timer);
      if (res.ok) {
        const data = (await res.json()) as {
          address?: Record<string, string | undefined>;
          name?: string;
        };
        const addr = data?.address || {};
        const city = addr.city || addr.town || addr.village || addr.municipality || undefined;
        const poi =
          addr.amenity ||
          addr.leisure ||
          addr.park ||
          addr.neighbourhood ||
          addr.suburb ||
          addr.quarter ||
          (data.name && !/^\d+$/.test(data.name) ? data.name : undefined);
        const parts = [poi, city].filter((p): p is string => Boolean(p && p.trim()));
        const unique = parts.filter(
          (p, i) => parts.findIndex((q) => q.toLowerCase() === p.toLowerCase()) === i
        );
        if (unique.length > 0) {
          return { locationLabel: unique.join(" · "), city };
        }
      }
    } catch {
      // Fallback below
    }
  }

  const fallback = (locationLabel || locationHint || "").trim();
  if (fallback) {
    return { locationLabel: fallback, city: inferCityFromLabel(fallback) };
  }
  return { locationLabel: "", city: undefined };
}

export function todayIsoDate(now?: Date): string {
  const d = now ?? new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export async function extractStructuredQuote(
  rawText: string,
  opts?: { nowIso?: string; skipLlm?: boolean }
): Promise<ExtractedQuoteDraft> {
  const cleaned = rawText.trim().replace(/^[“"']+|[”"']+$/g, "").trim();
  const nowIso = opts?.nowIso && ISO_DATE_RE.test(opts.nowIso) ? opts.nowIso : todayIsoDate();
  const fallback: ExtractedQuoteDraft = {
    quoteText: cleaned,
    context: "",
    speaker: "Matilda",
    spokenAt: nowIso,
    locationHint: "",
  };

  if (opts?.skipLlm || !cleaned) {
    return fallback;
  }

  const systemPrompt = [
    "You extract a child's spoken quote and metadata from a short voice transcript (Spanish, English, or German).",
    `Today's date is ${nowIso}. Resolve relative dates like "ayer", "yesterday", "gestern", or "el martes" to YYYY-MM-DD.`,
    "CRITICAL: Preserve the child's exact wording, phrasing, and charming mispronunciations verbatim inside quoteText. Do NOT correct grammar or translate.",
    "Return strict JSON with keys:",
    '- "quoteText": string (just the quote itself, without quotes around it)',
    '- "context": string (optional brief situation note mentioned by the parent, e.g. "at bedtime", "" if none)',
    '- "spokenAt": string (YYYY-MM-DD)',
    '- "locationHint": string (general place name mentioned, e.g. "Parque Greencity" or "home", "" if none)',
    '- "speaker": string (default "Matilda")',
    '- "language": "es" | "en" | "de"',
  ].join("\n");

  try {
    const result = await generateJsonCompletion<Record<string, unknown>>(
      `Transcript:\n${rawText.trim()}`,
      systemPrompt,
      { think: false, timeoutMs: 45000, temperature: 0.1 }
    );
    if (!result || typeof result !== "object") {
      return fallback;
    }
    const q = typeof result.quoteText === "string" && result.quoteText.trim()
      ? result.quoteText.trim().replace(/^[“"']+|[”"']+$/g, "").trim()
      : cleaned;
    const rawDate = typeof result.spokenAt === "string" ? result.spokenAt.trim() : "";
    const spokenAt = ISO_DATE_RE.test(rawDate) ? rawDate : nowIso;
    const langRaw = typeof result.language === "string" ? result.language.trim().toLowerCase() : "";
    const language = langRaw === "es" || langRaw === "en" || langRaw === "de" ? langRaw : undefined;
    return {
      quoteText: q,
      context: typeof result.context === "string" ? result.context.trim() : "",
      speaker: typeof result.speaker === "string" && result.speaker.trim() ? result.speaker.trim() : "Matilda",
      spokenAt,
      locationHint: typeof result.locationHint === "string" ? result.locationHint.trim() : "",
      ...(language ? { language } : {}),
    };
  } catch {
    return fallback;
  } finally {
    await releaseLocalLlmModel();
  }
}

export function ensureMSaidCollection(db: Database.Database, ownerId: string): string {
  const existing = db
    .prepare(`SELECT id FROM collections WHERE owner_id = ? AND slug = 'm-said' LIMIT 1`)
    .get(ownerId) as { id: string } | undefined;
  if (existing?.id) return existing.id;

  const created = createCollection(db, ownerId, {
    title: "M said",
    slug: "m-said",
    description: "Matilda quotes and voice memories.",
    visibility: "PRIVATE",
  });
  return created.id;
}

function truncateQuoteTitle(text: string, maxLen = 80): string {
  const t = text.trim().replace(/\s+/g, " ");
  return t.length > maxLen ? `${t.slice(0, maxLen - 1).trimEnd()}…` : t;
}

export function handleV2CaptureQuote(
  db: Database.Database,
  ownerId: string,
  input: QuoteCaptureInput
): {
  status: 201;
  body: {
    status: "created";
    entity_id: string;
    item: ReturnType<typeof createItem>["item"];
    save: ReturnType<typeof toLegacyCardProjectionFromDetails>["save"];
    entity: ReturnType<typeof toLegacyCardProjectionFromDetails>["entity"];
    card: ReturnType<typeof toLegacyCardProjectionFromDetails>;
    sanitizedAck: {
      saved: true;
      id: string;
      age_label: string | null;
      city: string | null;
      board: "m-said";
    };
  };
} {
  const quoteText = input.quoteText.trim().replace(/^[“"']+|[”"']+$/g, "").trim();
  if (!quoteText) {
    throw new Error("Quote text is required");
  }

  const spokenAtRaw = (input.spokenAt || "").trim();
  const spokenAt = ISO_DATE_RE.test(spokenAtRaw) ? spokenAtRaw : todayIsoDate();
  const speaker = (input.speaker || "").trim() || "Matilda";
  const age = isMatildaSpeaker(speaker) ? computeChildAge(spokenAt) : null;
  const locationLabel = (input.locationLabel || input.locationHint || "").trim();
  const city = (input.city || "").trim() || (locationLabel ? inferCityFromLabel(locationLabel) : undefined);
  const context = (input.context || "").trim();
  const capturedBy = (input.capturedBy || "").trim() || undefined;
  const captureChannel = (input.captureChannel || "").trim() || "direct";
  const language =
    input.language === "es" || input.language === "en" || input.language === "de"
      ? input.language
      : undefined;

  const facets: Record<string, unknown> = {
    quoteText,
    speaker,
    spokenAt,
    captureChannel,
    ...(context ? { context } : {}),
    ...(locationLabel ? { locationLabel } : {}),
    ...(city ? { city } : {}),
    ...(age ? { ageLabel: age.ageLabel, ageMonths: age.ageMonths } : {}),
    ...(input.audioUrl ? { audioUrl: input.audioUrl } : {}),
    ...(typeof input.audioDurationSec === "number" && input.audioDurationSec >= 0
      ? { audioDurationSec: input.audioDurationSec }
      : {}),
    ...(input.transcriptRaw ? { transcriptRaw: input.transcriptRaw } : {}),
    ...(capturedBy ? { capturedBy } : {}),
    ...(language ? { language } : {}),
  };

  const title = truncateQuoteTitle(quoteText, 80);
  const details = createItem(db, {
    ownerId,
    kind: "note",
    subtype: "child_quote",
    silhouette: "landscape_label",
    title,
    summary: quoteText,
    brandOrCreator: speaker,
    locationLabel: locationLabel || null,
    personalNotes: context || null,
    stance: "saved_ref",
    ownerScope: "family",
    visibility: "PRIVATE",
    facets,
    tags: isMatildaSpeaker(speaker) ? ["quote", "matilda"] : ["quote"],
    observation: {
      sourceSystem: "curio_quotes",
      ingestionChannel: input.audioUrl ? "audio" : captureChannel === "agent_gateway" ? "mcp" : "manual_form",
      sourceRole: "manual_record",
      rawPayload: {
        speaker,
        spokenAt,
        captureChannel,
        ...(capturedBy ? { capturedBy } : {}),
      },
    },
  });

  const colId = ensureMSaidCollection(db, ownerId);
  addItemToCollection(db, colId, details.item.id);
  refreshOwnerCollectionCounts(db, ownerId);

  const card = toLegacyCardProjectionFromDetails(details);
  return {
    status: 201,
    body: {
      status: "created",
      entity_id: details.item.id,
      item: details.item,
      save: card.save,
      entity: card.entity,
      card,
      sanitizedAck: {
        saved: true,
        id: details.item.id,
        age_label: age?.ageLabel ?? null,
        city: city ?? null,
        board: "m-said",
      },
    },
  };
}

export function handleV2NormalizeExistingMSaid(
  db: Database.Database,
  ownerId: string
): { updatedCount: number; collectionId: string } {
  const col = db
    .prepare(`SELECT id FROM collections WHERE owner_id = ? AND slug = 'm-said' LIMIT 1`)
    .get(ownerId) as { id: string } | undefined;
  const colId = col?.id ?? ensureMSaidCollection(db, ownerId);

  db.prepare(`UPDATE collections SET visibility = 'PRIVATE', updated_at = datetime('now') WHERE id = ?`).run(colId);

  const rows = db
    .prepare(
      `SELECT i.id, i.title, i.brand_or_creator, i.location_label, i.facets_json, i.created_at
       FROM items i
       JOIN collection_items ci ON ci.item_id = i.id
       WHERE ci.collection_id = ? AND i.owner_id = ?`
    )
    .all(colId, ownerId) as Array<{
    id: string;
    title: string;
    brand_or_creator: string | null;
    location_label: string | null;
    facets_json: string | null;
    created_at: string;
  }>;

  let updatedCount = 0;
  for (const row of rows) {
    let existingFacets: Record<string, unknown> = {};
    try {
      existingFacets = row.facets_json ? (JSON.parse(row.facets_json) as Record<string, unknown>) : {};
    } catch {
      existingFacets = {};
    }

    let quoteText =
      typeof existingFacets.quoteText === "string" && existingFacets.quoteText.trim()
        ? existingFacets.quoteText.trim()
        : row.title.trim();
    let spokenAt =
      typeof existingFacets.spokenAt === "string" && ISO_DATE_RE.test(existingFacets.spokenAt)
        ? existingFacets.spokenAt
        : "";

    // Parse "Matilda YYYYMMDD: <quote>"
    const datedMatch = row.title.match(/^Matilda\s+(\d{4})(\d{2})(\d{2})\s*:\s*(.+)$/i);
    if (datedMatch) {
      spokenAt = `${datedMatch[1]}-${datedMatch[2]}-${datedMatch[3]}`;
      quoteText = datedMatch[4].trim();
    }

    // Parse '"<quote>" -M'
    const dashMMatch = quoteText.match(/^[“"']?(.+?)[”"']?\s*-\s*M$/i);
    if (dashMMatch) {
      quoteText = dashMMatch[1].trim();
    }
    quoteText = quoteText.replace(/^[“"']+|[”"']+$/g, "").trim();

    if (!spokenAt) {
      const createdIso = (row.created_at || "").slice(0, 10);
      spokenAt = ISO_DATE_RE.test(createdIso) ? createdIso : todayIsoDate();
    }

    const age = computeChildAge(spokenAt);
    const locationLabel = (row.location_label || (existingFacets.locationLabel as string) || "Zürich").trim();
    const city = (existingFacets.city as string) || inferCityFromLabel(locationLabel) || "Zürich";

    const existingDetails = getItemDetails(db, row.id);
    if (!existingDetails) continue;

    updateItem(db, row.id, ownerId, {
      subtype: "child_quote",
      silhouette: "landscape_label",
      visibility: "PRIVATE",
      ownerScope: "family",
      title: truncateQuoteTitle(quoteText, 80),
      summary: quoteText,
      brandOrCreator: "Matilda",
      locationLabel,
      facetsPatch: {
        quoteText,
        speaker: "Matilda",
        spokenAt,
        locationLabel,
        city,
        ...(age ? { ageLabel: age.ageLabel, ageMonths: age.ageMonths } : {}),
      },
    });
    updatedCount += 1;
  }

  refreshOwnerCollectionCounts(db, ownerId);
  return { updatedCount, collectionId: colId };
}
