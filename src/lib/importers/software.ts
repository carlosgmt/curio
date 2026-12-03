import { isSoftwareHost } from "../enrichment/providers/software";

export interface ImportedSoftware {
  source: "brewfile" | "bookmarks";
  coreType: "PRODUCT";
  typePath: "/product/software";
  title: string;
  platform?: string;
  platforms?: string[];
  pricingModel?: "free" | "freemium" | "paid" | "subscription" | "open_source";
  billingCycle?: "monthly" | "annual" | "one_time" | "free" | "open_source";
  homebrewCask?: string;
  appstoreId?: string;
  githubRepo?: string;
  openSourceRepoUrl?: string;
  canonicalUrl?: string;
  canonicalExternalId: string;
  tags: string[];
}

/**
 * Parses macOS `Brewfile` (`brew "..."`, `cask "..."`, `mas "...", id: 12345`) into owned software items.
 */
export function parseBrewfile(content: string): ImportedSoftware[] {
  const lines = content.split(/\r?\n/);
  const items: ImportedSoftware[] = [];

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;

    const caskMatch = line.match(/^cask\s+["']([^"']+)["']/);
    if (caskMatch) {
      const token = caskMatch[1].trim();
      const shortName = token.split("/").pop() || token;
      items.push({
        source: "brewfile",
        coreType: "PRODUCT",
        typePath: "/product/software",
        title: shortName,
        platform: "macOS",
        platforms: ["macOS"],
        homebrewCask: shortName,
        canonicalUrl: `https://formulae.brew.sh/cask/${encodeURIComponent(shortName)}`,
        canonicalExternalId: `brew:cask:${shortName}`,
        tags: ["software", "macos", "homebrew"],
      });
      continue;
    }

    const brewMatch = line.match(/^brew\s+["']([^"']+)["']/);
    if (brewMatch) {
      const formula = brewMatch[1].trim();
      const shortName = formula.split("/").pop() || formula;
      items.push({
        source: "brewfile",
        coreType: "PRODUCT",
        typePath: "/product/software",
        title: shortName,
        platform: "macOS",
        platforms: ["macOS", "Linux"],
        pricingModel: "open_source",
        billingCycle: "open_source",
        canonicalUrl: `https://formulae.brew.sh/formula/${encodeURIComponent(shortName)}`,
        canonicalExternalId: `brew:formula:${shortName}`,
        tags: ["software", "cli", "homebrew"],
      });
      continue;
    }

    const masMatch = line.match(/^mas\s+["']([^"']+)["']\s*,\s*id:\s*(\d+)/);
    if (masMatch) {
      const title = masMatch[1].trim();
      const id = masMatch[2].trim();
      items.push({
        source: "brewfile",
        coreType: "PRODUCT",
        typePath: "/product/software",
        title,
        platform: "macOS",
        platforms: ["macOS"],
        appstoreId: id,
        canonicalUrl: `https://apps.apple.com/app/id${id}`,
        canonicalExternalId: `appstore:${id}`,
        tags: ["software", "macos", "appstore"],
      });
    }
  }

  return items;
}

export function classifySoftwareBookmark(url: string, title: string): ImportedSoftware | null {
  if (!isSoftwareHost(url)) return null;
  const cleanTitle = title.trim() || url;
  const ghMatch = url.match(/github\.com\/([a-z0-9_.-]+\/[a-z0-9_.-]+)/i);
  const githubRepo = ghMatch?.[1]?.replace(/\.git$/i, "");
  return {
    source: "bookmarks",
    coreType: "PRODUCT",
    typePath: "/product/software",
    title: cleanTitle,
    ...(githubRepo ? { githubRepo, openSourceRepoUrl: `https://github.com/${githubRepo}`, pricingModel: "open_source" as const } : {}),
    canonicalUrl: url,
    canonicalExternalId: githubRepo ? `github:${githubRepo}` : `software:${url}`,
    tags: ["software", "bookmark"],
  };
}
