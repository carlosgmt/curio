import type { UniversalClipPayload } from "@/lib/clip/protocol";

export interface ResolvedSoftware {
  title: string;
  developer?: string;
  platform?: string;
  platforms?: string[];
  licenseType?: string;
  billingCycle?: "monthly" | "annual" | "one_time" | "free" | "open_source";
  category?: string;
  openSourceRepoUrl?: string;
  pricingModel?: "free" | "freemium" | "paid" | "subscription" | "open_source";
  heroImageUrl?: string | null;
  summary?: string;
  typePath: "/product/software";
  coreType: "PRODUCT";
  canonicalExternalId: string;
  canonicalUrl: string;
  githubRepo?: string;
  appstoreId?: string;
  bundleId?: string;
  homebrewCask?: string;
}

const SOFTWARE_HOSTS_RE =
  /(?:^|\.)(?:github\.com|apps\.apple\.com|itunes\.apple\.com|formulae\.brew\.sh|brew\.sh|setapp\.com|raycast\.com|linear\.app|figma\.com|notion\.so|obsidian\.md|1password\.com)$/i;

export function isSoftwareHost(url: string): boolean {
  try {
    const hostname = new URL(url).hostname.toLowerCase();
    return SOFTWARE_HOSTS_RE.test(hostname);
  } catch {
    return false;
  }
}

export function extractGitHubRepoSlug(url: string): string | undefined {
  const m = url.match(/github\.com\/([a-z0-9_.-]+\/[a-z0-9_.-]+)/i);
  if (!m) return undefined;
  const slug = m[1].replace(/\.git$/i, "");
  const [owner] = slug.split("/");
  if (["features", "explore", "topics", "marketplace", "sponsors", "settings"].includes(owner.toLowerCase())) {
    return undefined;
  }
  return slug;
}

export function extractAppStoreId(url: string): string | undefined {
  const m = url.match(/(?:apps|itunes)\.apple\.com\/[^?#]*\/id(\d+)/i);
  return m?.[1];
}

export function extractHomebrewCask(url: string): string | undefined {
  const m = url.match(/formulae\.brew\.sh\/cask\/([a-z0-9._+-]+)/i);
  return m?.[1];
}

export function extractSoftwareFromClip(clip: UniversalClipPayload): {
  githubRepo?: string;
  appstoreId?: string;
  homebrewCask?: string;
  openSourceRepoUrl?: string;
  platforms?: string[];
  pricingModel?: ResolvedSoftware["pricingModel"];
} {
  const githubRepo = extractGitHubRepoSlug(clip.url);
  const appstoreId = extractAppStoreId(clip.url);
  const homebrewCask = extractHomebrewCask(clip.url);
  const text = `${clip.name || ""} ${clip.description || ""}`.toLowerCase();
  const platforms: string[] = [];
  if (homebrewCask || /macos|mac app|apps\.apple\.com\/.*mac/i.test(clip.url + " " + text)) platforms.push("macOS");
  if (/ios|iphone|ipad/i.test(text)) platforms.push("iOS");
  if (/linux/i.test(text)) platforms.push("Linux");
  if (/windows/i.test(text)) platforms.push("Windows");
  if (/web\s*app|browser|saas/i.test(text)) platforms.push("Web");

  let pricingModel: ResolvedSoftware["pricingModel"] | undefined;
  if (githubRepo || /open source|mit license|apache license|gpl/i.test(text)) {
    pricingModel = "open_source";
  } else if (/monthly|\/mo|annual|\/yr|subscription/i.test(text)) {
    pricingModel = "subscription";
  } else if (/\bfree\b/i.test(text)) {
    pricingModel = "free";
  }

  return {
    githubRepo,
    appstoreId,
    homebrewCask,
    ...(githubRepo ? { openSourceRepoUrl: `https://github.com/${githubRepo}` } : {}),
    ...(platforms.length > 0 ? { platforms: Array.from(new Set(platforms)) } : {}),
    ...(pricingModel ? { pricingModel } : {}),
  };
}

async function resolveFromGitHub(
  repoSlug: string,
  fetchFn: typeof fetch,
  signal: AbortSignal
): Promise<ResolvedSoftware | null> {
  const res = await fetchFn(`https://api.github.com/repos/${repoSlug}`, {
    signal,
    headers: {
      "User-Agent": "Curio/3.2 (https://curio.local; software-resolver)",
      Accept: "application/vnd.github+json",
    },
  });
  if (!res.ok) return null;
  const repo = await res.json();
  if (!repo?.full_name) return null;

  return {
    title: String(repo.name || repoSlug.split("/")[1]),
    developer: repo.owner?.login ? String(repo.owner.login) : undefined,
    licenseType: repo.license?.spdx_id ? String(repo.license.spdx_id) : undefined,
    billingCycle: "open_source",
    category: repo.language ? String(repo.language) : "Open Source",
    openSourceRepoUrl: repo.html_url || `https://github.com/${repo.full_name}`,
    pricingModel: "open_source",
    heroImageUrl: repo.owner?.avatar_url || null,
    summary: repo.description ? String(repo.description) : undefined,
    typePath: "/product/software",
    coreType: "PRODUCT",
    canonicalExternalId: `github:${repo.full_name}`,
    canonicalUrl: repo.homepage && String(repo.homepage).startsWith("http")
      ? String(repo.homepage)
      : repo.html_url || `https://github.com/${repo.full_name}`,
    githubRepo: String(repo.full_name),
  };
}

async function resolveFromAppStore(
  queryOrId: { id?: string; term?: string },
  fetchFn: typeof fetch,
  signal: AbortSignal
): Promise<ResolvedSoftware | null> {
  const url = queryOrId.id
    ? `https://itunes.apple.com/lookup?id=${encodeURIComponent(queryOrId.id)}`
    : `https://itunes.apple.com/search?entity=macSoftware,software&limit=3&term=${encodeURIComponent(
        queryOrId.term || ""
      )}`;
  const res = await fetchFn(url, { signal });
  if (!res.ok) return null;
  const data = await res.json();
  const app = Array.isArray(data?.results) ? data.results[0] : null;
  if (!app?.trackName) return null;

  const isMac = app.kind === "mac-software" || app.wrapperType === "software" && String(app.trackViewUrl || "").includes("mt=12");
  const platforms: string[] = [];
  if (isMac) platforms.push("macOS");
  if (Array.isArray(app.supportedDevices) && app.supportedDevices.some((d: string) => /iPhone|iPad/i.test(d))) {
    platforms.push("iOS");
  }
  if (platforms.length === 0) platforms.push("Apple");

  const price = typeof app.price === "number" ? app.price : 0;
  return {
    title: String(app.trackName),
    developer: app.artistName ? String(app.artistName) : undefined,
    platform: platforms[0],
    platforms,
    category: app.primaryGenreName ? String(app.primaryGenreName) : undefined,
    pricingModel: price === 0 ? "free" : "paid",
    billingCycle: price === 0 ? "free" : "one_time",
    heroImageUrl: app.artworkUrl512 || app.artworkUrl100 || null,
    summary: app.description ? String(app.description).slice(0, 320) : undefined,
    typePath: "/product/software",
    coreType: "PRODUCT",
    canonicalExternalId: `appstore:${app.trackId}`,
    canonicalUrl: app.trackViewUrl || "",
    appstoreId: app.trackId ? String(app.trackId) : undefined,
    bundleId: app.bundleId ? String(app.bundleId) : undefined,
  };
}

async function resolveFromHomebrewCask(
  token: string,
  fetchFn: typeof fetch,
  signal: AbortSignal
): Promise<ResolvedSoftware | null> {
  const clean = token.toLowerCase().replace(/[^a-z0-9._+-]/g, "");
  if (!clean) return null;
  const res = await fetchFn(`https://formulae.brew.sh/api/cask/${encodeURIComponent(clean)}.json`, {
    signal,
  });
  if (!res.ok) return null;
  const cask = await res.json();
  if (!cask?.token) return null;

  return {
    title: Array.isArray(cask.name) && cask.name[0] ? String(cask.name[0]) : String(cask.token),
    platform: "macOS",
    platforms: ["macOS"],
    category: "Desktop App",
    summary: cask.desc ? String(cask.desc) : undefined,
    typePath: "/product/software",
    coreType: "PRODUCT",
    canonicalExternalId: `brew:cask:${cask.token}`,
    canonicalUrl: cask.homepage || `https://formulae.brew.sh/cask/${cask.token}`,
    homebrewCask: String(cask.token),
  };
}

/**
 * Resolves software/apps via GitHub REST API, Apple App Store Lookup API, or Homebrew Cask API.
 */
export async function resolveSoftware(
  queryOrUrl: string,
  options?: {
    fetchFn?: typeof fetch;
    timeoutMs?: number;
  }
): Promise<ResolvedSoftware | null> {
  const fetchFn = options?.fetchFn ?? fetch;
  const timeoutMs = options?.timeoutMs ?? 6000;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const githubRepo = extractGitHubRepoSlug(queryOrUrl);
    if (githubRepo) {
      const gh = await resolveFromGitHub(githubRepo, fetchFn, controller.signal).catch(() => null);
      if (gh) return gh;
    }

    const appId = extractAppStoreId(queryOrUrl);
    if (appId) {
      const app = await resolveFromAppStore({ id: appId }, fetchFn, controller.signal).catch(() => null);
      if (app) return app;
    }

    const caskToken = extractHomebrewCask(queryOrUrl);
    if (caskToken) {
      const brew = await resolveFromHomebrewCask(caskToken, fetchFn, controller.signal).catch(() => null);
      if (brew) return brew;
    }

    const cleanQuery = queryOrUrl.replace(/^https?:\/\/[^\s]+/i, "").trim() || queryOrUrl.trim();
    if (/^[a-z0-9-]+$/i.test(cleanQuery) && !cleanQuery.includes(" ")) {
      const brew = await resolveFromHomebrewCask(cleanQuery, fetchFn, controller.signal).catch(() => null);
      if (brew) return brew;
    }

    const appSearch = await resolveFromAppStore({ term: cleanQuery }, fetchFn, controller.signal).catch(() => null);
    if (appSearch) return appSearch;
  } finally {
    clearTimeout(timer);
  }
  return null;
}
