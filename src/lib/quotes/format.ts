export const DEFAULT_MATILDA_DOB_CLIENT = "2024-06-03";
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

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
