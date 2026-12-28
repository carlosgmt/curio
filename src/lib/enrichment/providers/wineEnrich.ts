import fs from "fs";
import path from "path";
import { convertBufferToWebp } from "@/lib/media/webp";

export interface WineEnrichInput {
  title: string;
  winery?: string | null;
  vintage?: number | null;
  region?: string | null;
  country?: string | null;
}

export interface WineEnrichResult {
  candidateImageUrls: string[];
  vivinoRating?: number;
  globalScore?: number;
  qualitySource?: string;
  canonicalUrl?: string;
}

const REJECT_IMAGE_RE =
  /(?:\.svg(?:[?#]|$)|favicon|sprite|avatar|logo|icon|badge|banner|pixel|placeholder|1x1|blank|loading)/i;

const PREFERRED_IMAGE_HOSTS_RE =
  /(?:vivino\.com|wine-searcher\.com|bodeboca\.com|decantalo\.com|lavinia\.|provini\.ch|mondovino\.ch|moevenpick-wein\.|movenpick-wein\.|cellartracker\.com|millesima\.|flaschenpost\.ch|vinello\.|vilaviniteca\.|uvinum\.)/i;

function isSafePublicHttpsUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== "https:") return false;
    const host = parsed.hostname.toLowerCase();
    if (
      !host ||
      host === "localhost" ||
      host.endsWith(".local") ||
      host.endsWith(".internal") ||
      host.endsWith(".ts.net") ||
      /^(?:127\.|10\.|192\.168\.|169\.254\.|0\.|::1$)/.test(host) ||
      /^172\.(?:1[6-9]|2\d|3[01])\./.test(host)
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

function rankCandidateImageUrl(url: string): number {
  let score = 0;
  if (/images\.vivino\.com\/thumbs\/.*_pl_/i.test(url)) score += 24;
  else if (/wine-searcher\.com\/images\/labels\//i.test(url)) score += 14;
  else if (/images\.vivino\.com\/thumbs\/.*_pb_/i.test(url)) score += 10;
  if (PREFERRED_IMAGE_HOSTS_RE.test(url)) score += 10;
  if (/\.(?:webp|png|jpe?g)(?:[?#]|$)/i.test(url)) score += 2;
  if (/bottle|wine|label|vino|wein|vin|etiqueta/i.test(url)) score += 3;
  if (/thumb|small|tiny|60x60|100x100|150x150/i.test(url)) score -= 4;
  return score;
}

export async function resolveWineLabelAndQuality(
  input: WineEnrichInput,
  opts?: { tavilyApiKey?: string; fetchFn?: typeof fetch; timeoutMs?: number }
): Promise<WineEnrichResult | null> {
  const apiKey = (opts?.tavilyApiKey ?? process.env.TAVILY_API_KEY ?? "").trim();
  if (!apiKey) return null;

  const fetchFn = opts?.fetchFn ?? fetch;
  const timeoutMs = opts?.timeoutMs ?? 8000;

  const queryParts = [
    input.winery?.trim() || "",
    input.title.trim(),
    input.vintage ? String(input.vintage) : "",
    "wine",
    "vivino OR wine-searcher",
  ].filter(Boolean);
  const query = queryParts.join(" ");

  let data: Record<string, any> | null = null;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetchFn("https://api.tavily.com/search", {
      method: "POST",
      signal: controller.signal,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        api_key: apiKey,
        query,
        max_results: 5,
        include_images: true,
      }),
    });
    if (!res.ok) return null;
    data = (await res.json().catch(() => null)) as Record<string, any> | null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }

  if (!data) return null;

  const results = Array.isArray(data.results) ? data.results : [];
  let vivinoRating: number | undefined;
  let globalScore: number | undefined;
  let canonicalUrl: string | undefined;

  for (const r of results) {
    const url = typeof r?.url === "string" ? r.url : "";
    const text = `${r?.title ?? ""} ${r?.content ?? ""}`;

    if (!canonicalUrl && url && isSafePublicHttpsUrl(url)) {
      if (/(?:vivino\.com|wine-searcher\.com)/i.test(url)) {
        canonicalUrl = url;
      }
    }

    if (vivinoRating === undefined && /(?:vivino\.com|wine-searcher\.com)/i.test(url)) {
      const m = text.match(
        /\b([2-4]\.\d|5\.0)\s*(?:\/\s*5|out of 5|★|stars?|from\s+\d[\d,.]*\s+(?:user\s+)?ratings?)\b/i
      );
      if (m) {
        const val = parseFloat(m[1]);
        if (Number.isFinite(val) && val >= 2.5 && val <= 5.0) {
          vivinoRating = Math.round(val * 10) / 10;
        }
      }
    }

    if (globalScore === undefined) {
      const m100 =
        text.match(/\b(7[5-9]|[89]\d|100)\s*(?:\/\s*100|pts|points)\b/i) ??
        text.match(/(?:critic\s+score|critics?\s+avg|aggregated\s+critic\s+score)\s*[:\-]?\s*(7[5-9]|[89]\d|100)\b/i);
      if (m100) {
        const val = parseInt(m100[1], 10);
        if (Number.isFinite(val) && val >= 75 && val <= 100) {
          globalScore = val;
        }
      }
    }
  }

  const sources: string[] = [];
  if (vivinoRating !== undefined) sources.push("Vivino");
  if (globalScore !== undefined) sources.push("Critics");
  const qualitySource = sources.length > 0 ? sources.join(" · ") : undefined;

  const rawImages: string[] = Array.isArray(data.images)
    ? data.images
        .map((entry: unknown) =>
          typeof entry === "string"
            ? entry.trim()
            : entry && typeof (entry as { url?: unknown }).url === "string"
              ? String((entry as { url: string }).url).trim()
              : ""
        )
        .filter(Boolean)
    : [];

  const uniqueImages = Array.from(new Set(rawImages)).filter(
    (u) => isSafePublicHttpsUrl(u) && !REJECT_IMAGE_RE.test(u)
  );
  uniqueImages.sort((a, b) => rankCandidateImageUrl(b) - rankCandidateImageUrl(a));

  if (
    uniqueImages.length === 0 &&
    vivinoRating === undefined &&
    globalScore === undefined &&
    !canonicalUrl
  ) {
    return null;
  }

  return {
    candidateImageUrls: uniqueImages,
    ...(vivinoRating !== undefined ? { vivinoRating } : {}),
    ...(globalScore !== undefined ? { globalScore } : {}),
    ...(qualitySource ? { qualitySource } : {}),
    ...(canonicalUrl ? { canonicalUrl } : {}),
  };
}

function extFromContentType(ct: string, url: string): string | null {
  const low = ct.toLowerCase();
  if (low.includes("image/webp")) return "webp";
  if (low.includes("image/png")) return "png";
  if (low.includes("image/jpeg") || low.includes("image/jpg")) return "jpg";
  if (low.includes("svg") || low.includes("gif")) return null;
  if (/\.webp(?:[?#]|$)/i.test(url)) return "webp";
  if (/\.png(?:[?#]|$)/i.test(url)) return "png";
  if (/\.jpe?g(?:[?#]|$)/i.test(url)) return "jpg";
  return null;
}

function looksLikePhoneCameraJpeg(buf: Buffer, ext: string): boolean {
  if (ext !== "jpg") return false;
  // Inspect EXIF header window (first 4 KB) for handheld phone camera markers
  const head = buf.subarray(0, Math.min(buf.byteLength, 4096)).toString("latin1");
  return /\b(?:iPhone|SM-G\d|SM-S\d|Pixel\s+\d|SAMSUNG|OnePlus)\b/i.test(head);
}

export async function downloadWineLabelImage(
  candidateUrls: string[],
  destBaseDir: string,
  slug: string,
  opts?: { fetchFn?: typeof fetch; timeoutMs?: number }
): Promise<{ localUrl: string; filePath: string } | null> {
  const fetchFn = opts?.fetchFn ?? fetch;
  const timeoutMs = opts?.timeoutMs ?? 8000;
  const safeSlug = slug.replace(/[^a-z0-9-]+/gi, "-").replace(/^-+|-+$/g, "").slice(0, 88) || "wine";
  const winesDir = path.join(destBaseDir, "wines");

  let fallbackBuf: Uint8Array | null = null;
  let fallbackExt: string | null = null;

  for (const url of candidateUrls.slice(0, 6)) {
    if (!isSafePublicHttpsUrl(url) || REJECT_IMAGE_RE.test(url)) continue;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetchFn(url, {
        signal: controller.signal,
        headers: {
          "User-Agent": "Mozilla/5.0 (compatible; CurioCellar/1.0)",
          Accept: "image/webp,image/png,image/jpeg,*/*;q=0.8",
        },
      });
      if (!res.ok) continue;

      const contentType = res.headers.get("content-type") || "";
      if (!contentType.toLowerCase().startsWith("image/")) continue;
      const ext = extFromContentType(contentType, url);
      if (!ext) continue;

      const buf = Buffer.from(await res.arrayBuffer());
      if (buf.byteLength < 4096 || buf.byteLength > 8_388_608) continue;

      if (looksLikePhoneCameraJpeg(buf, ext)) {
        if (!fallbackBuf) {
          fallbackBuf = buf;
          fallbackExt = ext;
        }
        continue;
      }

      await fs.promises.mkdir(/*turbopackIgnore: true*/ winesDir, { recursive: true });
      let finalBuf: Uint8Array = buf;
      let finalExt = ext;
      if (ext !== "webp") {
        const webpBuf = await convertBufferToWebp(buf, ext, { quality: 85, alphaQuality: 90 });
        if (webpBuf) {
          finalBuf = webpBuf;
          finalExt = "webp";
        }
      }
      const filename = `${safeSlug}-label.${finalExt}`;
      const filePath = path.join(winesDir, filename);
      await fs.promises.writeFile(/*turbopackIgnore: true*/ filePath, finalBuf);

      return {
        localUrl: `/curio/api/v1/media/wines/${filename}`,
        filePath,
      };
    } catch {
      continue;
    } finally {
      clearTimeout(timer);
    }
  }

  if (fallbackBuf && fallbackExt) {
    await fs.promises.mkdir(/*turbopackIgnore: true*/ winesDir, { recursive: true });
    let finalBuf: Uint8Array = fallbackBuf;
    let finalExt = fallbackExt;
    if (fallbackExt !== "webp") {
      const webpBuf = await convertBufferToWebp(Buffer.from(fallbackBuf), fallbackExt, { quality: 85, alphaQuality: 90 });
      if (webpBuf) {
        finalBuf = webpBuf;
        finalExt = "webp";
      }
    }
    const filename = `${safeSlug}-label.${finalExt}`;
    const filePath = path.join(winesDir, filename);
    await fs.promises.writeFile(/*turbopackIgnore: true*/ filePath, finalBuf);
    return {
      localUrl: `/curio/api/v1/media/wines/${filename}`,
      filePath,
    };
  }

  return null;
}
