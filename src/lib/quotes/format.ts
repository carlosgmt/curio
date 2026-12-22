import type { CardData } from "@/components/cards/PolymorphicCard";

export const DEFAULT_MATILDA_DOB_CLIENT = "2024-06-03";
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export interface NormalizedQuoteEntry {
  card: CardData;
  id: string;
  text: string;
  speaker: string;
  spokenAt: string;
  ageLabel: string | null;
  locationLabel: string;
  context: string;
  audioUrl: string | null;
  audioDurationSec: number | null;
  capturedBy: string | null;
  captureChannel: string | null;
  chapterKey: string;
  chapterLabel: string;
}

export function isMatildaSpeakerClient(speaker?: string | null): boolean {
  const s = (speaker || "").trim().toLowerCase();
  return s === "matilda" || s === "m";
}

export function computeQuoteAgeLabel(
  dateIso?: string | null,
  dob: string = DEFAULT_MATILDA_DOB_CLIENT
): string | null {
  if (!dateIso || !ISO_DATE_RE.test(dateIso) || !ISO_DATE_RE.test(dob)) return null;
  const [by, bm, bd] = dob.split("-").map(Number);
  const [dy, dm, dd] = dateIso.split("-").map(Number);
  let months = (dy - by) * 12 + (dm - bm);
  if (dd < bd) months -= 1;
  if (months < 0) return null;
  const years = Math.floor(months / 12);
  const rem = months % 12;
  return years > 0 ? `${years}y ${rem}m` : `${rem}m`;
}

export function formatQuoteDateShort(raw?: string | null): string {
  if (!raw) return "";
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(raw.trim());
  if (!m) return raw;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  if (Number.isNaN(d.getTime())) return raw;
  return d.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

export function formatQuoteMonthYear(raw?: string | null): string {
  if (!raw) return "Undated";
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(raw.trim());
  if (!m) return raw;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, 1);
  if (Number.isNaN(d.getTime())) return raw;
  return d.toLocaleDateString("en-US", {
    month: "short",
    year: "numeric",
  });
}

export function formatAudioTime(seconds?: number | null): string {
  if (typeof seconds !== "number" || !Number.isFinite(seconds) || seconds < 0) {
    return "0:00";
  }
  const whole = Math.floor(seconds);
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
}

export function todayLocalIsoDate(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export function normalizeQuoteCard(card: CardData): NormalizedQuoteEntry {
  const custom = (typeof card.save.userCustomValues === "object" && card.save.userCustomValues) || {};
  const structured = (typeof card.entity?.coreStructuredData === "object" && card.entity?.coreStructuredData) || {};

  const text = String(
    custom.text ||
      custom.quoteText ||
      structured.quoteText ||
      card.entity?.summary ||
      card.save.personalNotes ||
      card.entity?.title ||
      ""
  );
  const speaker = String(
    custom.author ||
      custom.speaker ||
      structured.speaker ||
      card.entity?.brandOrCreator ||
      "Matilda"
  );
  const rawDate = String(
    custom.date ||
      custom.spokenAt ||
      structured.spokenAt ||
      (typeof card.save.createdAt === "string"
        ? card.save.createdAt.slice(0, 10)
        : new Date(card.save.createdAt).toISOString().slice(0, 10))
  );
  const spokenAt = rawDate.slice(0, 10);
  const ageLabel =
    (typeof custom.ageLabel === "string" && custom.ageLabel) ||
    (typeof structured.ageLabel === "string" && structured.ageLabel) ||
    (isMatildaSpeakerClient(speaker) ? computeQuoteAgeLabel(spokenAt) : null);

  const locationLabel = String(custom.location || structured.locationLabel || "");
  const context = String(
    custom.context ||
      structured.context ||
      (card.save.personalNotes && card.save.personalNotes !== text ? card.save.personalNotes : "") ||
      ""
  );
  const audioUrl =
    typeof custom.audioUrl === "string"
      ? custom.audioUrl
      : typeof structured.audioUrl === "string"
      ? structured.audioUrl
      : null;
  const audioDurationSec =
    typeof custom.audioDurationSec === "number"
      ? custom.audioDurationSec
      : typeof structured.audioDurationSec === "number"
      ? structured.audioDurationSec
      : null;
  const capturedBy =
    typeof custom.capturedBy === "string"
      ? custom.capturedBy
      : typeof structured.capturedBy === "string"
      ? structured.capturedBy
      : null;
  const captureChannel =
    typeof custom.captureChannel === "string"
      ? custom.captureChannel
      : typeof structured.captureChannel === "string"
      ? structured.captureChannel
      : null;

  const monthKey = /^\d{4}-\d{2}/.test(spokenAt) ? spokenAt.slice(0, 7) : "undated";
  const monthLabel = formatQuoteMonthYear(spokenAt);
  const chapterLabel = [ageLabel, monthLabel].filter(Boolean).join(" · ");

  return {
    card,
    id: card.save.id,
    text,
    speaker,
    spokenAt,
    ageLabel,
    locationLabel,
    context,
    audioUrl,
    audioDurationSec,
    capturedBy,
    captureChannel,
    chapterKey: `${monthKey}|${ageLabel || ""}`,
    chapterLabel,
  };
}

export function formatQuoteCopyText(entry: NormalizedQuoteEntry): string {
  const parts = [entry.speaker, entry.ageLabel, formatQuoteDateShort(entry.spokenAt)]
    .filter(Boolean)
    .join(" · ");
  const tail = [entry.context, entry.locationLabel].filter(Boolean).join(" · ");
  return `"${entry.text}"\n— ${parts}${tail ? `\n${tail}` : ""}`;
}
