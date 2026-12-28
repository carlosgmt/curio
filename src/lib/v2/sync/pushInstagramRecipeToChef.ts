import fs from "node:fs";
import path from "node:path";

const DEFAULT_CHEF_BASE_URL = "http://host.docker.internal:8720";
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

const IMAGE_MIME_BY_EXT: Record<string, string> = {
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
};

export function extractInstagramShortcodeFromUrl(url: string | null | undefined): string | null {
  if (!url || typeof url !== "string") return null;
  if (!/instagram\.com/i.test(url)) return null;
  const m = url.match(/\/(?:p|reel|reels|tv)\/([A-Za-z0-9_-]+)/i);
  return m?.[1] ?? null;
}

export interface PushInstagramRecipeInput {
  permalink: string;
  shortcode: string;
  title: string;
  caption?: string | null;
  summary?: string | null;
  authorUsername?: string | null;
  authorFullName?: string | null;
  externalLinks?: string[];
  coverUrl?: string | null;
}

export interface PushInstagramRecipeOptions {
  chefApiUrl?: string;
  mediaBaseDir?: string;
  fetchFn?: typeof fetch;
  timeoutMs?: number;
  skipAi?: boolean;
}

export type PushInstagramRecipeResult =
  | { ok: true; slug: string; deduped: boolean }
  | { ok: false; error: string };

function readArchivedCoverImage(
  mediaBaseDir: string | undefined,
  shortcode: string,
  coverUrl?: string | null
): { image_base64: string; image_mime_type: string } | null {
  if (!mediaBaseDir) return null;
  const safeCode = shortcode.replace(/[^A-Za-z0-9_-]/g, "");
  if (!safeCode) return null;
  const postDir = path.join(/*turbopackIgnore: true*/ mediaBaseDir, safeCode);
  if (!fs.existsSync(postDir)) return null;

  const candidates: string[] = [];
  if (coverUrl && typeof coverUrl === "string") {
    const cleanName = path.basename(coverUrl.split("?")[0] || "");
    if (cleanName && !cleanName.includes("..")) {
      candidates.push(cleanName);
    }
  }
  candidates.push("cover.jpg", "cover.jpeg", "cover.png", "cover.webp", "slide-01.jpg", "slide-01.jpeg", "slide-01.png", "slide-01.webp");

  for (const filename of candidates) {
    const ext = path.extname(filename).toLowerCase();
    const mime = IMAGE_MIME_BY_EXT[ext];
    if (!mime) continue;
    const fullPath = path.join(/*turbopackIgnore: true*/ postDir, filename);
    try {
      const st = fs.statSync(fullPath);
      if (!st.isFile() || st.size <= 0 || st.size > MAX_IMAGE_BYTES) continue;
      const bytes = fs.readFileSync(fullPath);
      return {
        image_base64: bytes.toString("base64"),
        image_mime_type: mime,
      };
    } catch {
      continue;
    }
  }
  return null;
}

export async function pushInstagramRecipeToChef(
  input: PushInstagramRecipeInput,
  opts: PushInstagramRecipeOptions = {}
): Promise<PushInstagramRecipeResult> {
  const chefBaseUrl = (
    opts.chefApiUrl ||
    process.env.CHEF_API_URL ||
    DEFAULT_CHEF_BASE_URL
  ).replace(/\/+$/, "");
  const fetchFn = opts.fetchFn ?? fetch;
  const timeoutMs = opts.timeoutMs ?? 95_000;

  const coverData = readArchivedCoverImage(opts.mediaBaseDir, input.shortcode, input.coverUrl);

  const payload: Record<string, unknown> = {
    permalink: input.permalink,
    shortcode: input.shortcode,
    title: input.title,
    ...(input.caption ? { caption: input.caption } : {}),
    ...(input.summary ? { summary: input.summary } : {}),
    ...(input.authorUsername ? { author_username: input.authorUsername } : {}),
    ...(input.authorFullName ? { author_full_name: input.authorFullName } : {}),
    ...(Array.isArray(input.externalLinks) && input.externalLinks.length > 0
      ? { external_links: input.externalLinks }
      : {}),
    ...(opts.skipAi ? { skip_ai: true } : {}),
    ...(coverData ? coverData : {}),
  };

  try {
    const res = await fetchFn(`${chefBaseUrl}/api/recipes/import-instagram`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(timeoutMs),
    });

    const data = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      deduped?: boolean;
      error?: string;
      recipe?: { slug?: string };
    };

    if (!res.ok || !data?.recipe?.slug) {
      return {
        ok: false,
        error: data?.error || `Chef API returned HTTP ${res.status}`,
      };
    }

    return {
      ok: true,
      slug: String(data.recipe.slug),
      deduped: Boolean(data.deduped),
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}
