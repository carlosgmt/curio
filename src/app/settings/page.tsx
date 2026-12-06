"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  Bookmark,
  Check,
  Copy,
  DollarSign,
  ExternalLink,
  Globe,
  Layers,
  Loader2,
  Lock,
  LogOut,
  Monitor,
  Moon,
  RefreshCw,
  Shield,
  Sparkles,
  Sun,
} from "lucide-react";
import { CurioLogo } from "@/components/layout/CurioLogo";
import { AffiliateSettingsModal } from "@/components/commerce/AffiliateSettingsModal";
import { ClipperModal } from "@/components/clip/ClipperModal";
import { TypesSettingsModal } from "@/components/types/TypesSettingsModal";
import { apiFetch, getApiUrl } from "@/lib/apiClient";
import {
  ACCENT_PRESETS,
  applyAppearance,
  readAppearance,
  type AccentPreset,
  type ThemeMode,
} from "@/lib/theme/appearance";
import {
  DEFAULT_MCP_SCOPES,
  MCP_DOMAIN_DEFS,
  type McpDomainId,
  type McpScopeMap,
} from "@/lib/mcp/scopeDefs";
import type { SmartList } from "@/db";

type BoardSummary = SmartList & { itemCount: number };

interface UserProfileState {
  id: string;
  username: string;
  displayName?: string | null;
  customDomain?: string | null;
  isPro?: boolean;
}

interface SourceConnectionRow {
  id: string;
  name: string;
  description: string;
  configured: boolean;
  statusLabel: string;
  needsAttention?: boolean;
  lastSyncedAt?: string | null;
  lastError?: string | null;
  externalHref?: string;
  syncEndpoint?: string;
  supportsOrganize?: boolean;
}

function formatTimestamp(iso: string | null | undefined): string {
  if (!iso) return "Never";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "Unknown";
  return d.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export default function SettingsPage() {
  const [loading, setLoading] = useState(true);
  const [user, setUser] = useState<UserProfileState | null>(null);
  const [displayName, setDisplayName] = useState("");
  const [customDomain, setCustomDomain] = useState("");
  const [savingProfile, setSavingProfile] = useState(false);
  const [profileNotice, setProfileNotice] = useState<string | null>(null);

  const [theme, setTheme] = useState<ThemeMode>("system");
  const [accent, setAccent] = useState<AccentPreset>("viridian");

  const [boards, setBoards] = useState<BoardSummary[]>([]);
  const [togglingBoardId, setTogglingBoardId] = useState<string | null>(null);
  const [copiedSlug, setCopiedSlug] = useState<string | null>(null);

  const [sources, setSources] = useState<SourceConnectionRow[]>([]);
  const [syncingSourceId, setSyncingSourceId] = useState<string | null>(null);
  const [sourceNotices, setSourceNotices] = useState<Record<string, string>>({});

  const [mcpScopes, setMcpScopes] = useState<McpScopeMap>({ ...DEFAULT_MCP_SCOPES });
  const [savingMcpId, setSavingMcpId] = useState<string | null>(null);
  const [mcpUpdatedAt, setMcpUpdatedAt] = useState<string | null>(null);
  const [mcpAudit, setMcpAudit] = useState<
    Array<{
      id: string;
      toolName: string;
      domainId: string | null;
      summary: string | null;
      createdAt: string;
    }>
  >([]);

  const [isTypesOpen, setIsTypesOpen] = useState(false);
  const [isClipperOpen, setIsClipperOpen] = useState(false);
  const [isAffiliateOpen, setIsAffiliateOpen] = useState(false);

  const [hygiene, setHygiene] = useState<{
    totalSaves: number;
    missingImages: number;
    placesTotal: number;
    placesMissingCoords: number;
  } | null>(null);
  const [isGeocoding, setIsGeocoding] = useState(false);
  const [geocodeNotice, setGeocodeNotice] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const profileRes = await apiFetch("/api/v1/user/profile");
      if (!profileRes.ok) {
        setUser(null);
        return;
      }
      const profileData = await profileRes.json();
      const loadedUser: UserProfileState | null = profileData?.user || null;
      setUser(loadedUser);
      setDisplayName(loadedUser?.displayName || "");
      setCustomDomain(loadedUser?.customDomain || "");

      if (!loadedUser) return;

      const [
        listsRes,
        mcpRes,
        closetRes,
        purchaseRes,
        chefRes,
        igRes,
        musicDigestRes,
        grRes,
        lbRes,
        faRes,
        hygieneRes,
      ] = await Promise.all([
        apiFetch("/api/v1/lists?syncDefaults=1"),
        apiFetch("/api/v1/mcp/scopes"),
        apiFetch("/api/v1/sync/closet"),
        apiFetch("/api/v1/sync/purchase-hub"),
        apiFetch("/api/v1/sync/chef"),
        apiFetch("/api/v1/sync/instagram"),
        apiFetch("/api/v1/sync/music-digest"),
        apiFetch("/api/v1/library/goodreads-sync"),
        apiFetch("/api/v1/cinema/letterboxd-sync"),
        apiFetch("/api/v1/cinema/filmaffinity-sync"),
        apiFetch("/api/v1/places/geocode"),
      ]);

      if (hygieneRes.ok) {
        const h = await hygieneRes.json().catch(() => null);
        if (h) {
          setHygiene({
            totalSaves: h.totalSaves ?? 0,
            missingImages: h.missingImages ?? 0,
            placesTotal: h.placesTotal ?? 0,
            placesMissingCoords: h.placesMissingCoords ?? 0,
          });
        }
      }

      if (listsRes.ok) {
        const d = await listsRes.json().catch(() => ({}));
        setBoards(Array.isArray(d.lists) ? d.lists : []);
      }

      if (mcpRes.ok) {
        const d = await mcpRes.json().catch(() => ({}));
        if (d.scopes) setMcpScopes(d.scopes);
        if (d.updatedAt !== undefined) setMcpUpdatedAt(d.updatedAt || null);
        if (Array.isArray(d.recentAudit)) setMcpAudit(d.recentAudit);
      }

      const parseJson = async (res: Response): Promise<Record<string, any>> =>
        res.ok ? res.json().catch(() => ({})) : {};

      const [closet, purchase, chef, ig, musicDigest, gr, lb, fa] = await Promise.all([
        parseJson(closetRes),
        parseJson(purchaseRes),
        parseJson(chefRes),
        parseJson(igRes),
        parseJson(musicDigestRes),
        parseJson(grRes),
        parseJson(lbRes),
        parseJson(faRes),
      ]);

      setSources([
        {
          id: "closet",
          name: "Closet",
          description: "Garments, footwear, background-free cutouts, and daily wear logs.",
          configured: Boolean(closet.baseUrl || closet.enabled !== false),
          statusLabel: closet.lastSyncedAt ? "Live" : "Ready",
          lastSyncedAt: closet.lastSyncedAt || null,
          externalHref: "/closet/",
          syncEndpoint: "/api/v1/sync/closet",
        },
        {
          id: "purchase-hub",
          name: "Purchase Hub (My Stuff)",
          description: "Owned products, orders, receipts, and manual documentation.",
          configured: Boolean(purchase.baseUrl || purchase.enabled !== false),
          statusLabel: purchase.lastSyncedAt ? "Live" : "Ready",
          lastSyncedAt: purchase.lastSyncedAt || null,
          externalHref: "/my-stuff/",
          syncEndpoint: "/api/v1/sync/purchase-hub",
        },
        {
          id: "chef",
          name: "Chef UI (Recipes)",
          description: "Culinary recipes, pantry notes, and cookbooks.",
          configured: Boolean(chef.baseUrl || chef.enabled !== false),
          statusLabel: chef.lastSyncedAt ? "Live" : "Ready",
          lastSyncedAt: chef.lastSyncedAt || null,
          externalHref: "/chef/",
          syncEndpoint: "/api/v1/sync/chef",
        },
        {
          id: "instagram",
          name: "Instagram Saves",
          description: "Saved posts, Reels, locations, and topic-organized sub-boards.",
          configured: Boolean(ig.configured),
          needsAttention: ig.authStatus === "expired" || ig.authStatus === "challenge",
          statusLabel:
            ig.authStatus === "expired"
              ? "Session Expired"
              : ig.authStatus === "challenge"
              ? "Challenge Needed"
              : ig.configured
              ? ig.instagramUsername
                ? `@${ig.instagramUsername}`
                : "Connected"
              : "Not Configured",
          lastSyncedAt: ig.lastSyncedAt || null,
          lastError: ig.lastError || null,
          syncEndpoint: "/api/v1/sync/instagram",
          supportsOrganize: true,
        },
        {
          id: "goodreads",
          name: "Goodreads",
          description: "Reading shelf statuses, ratings, reviews, and book metadata.",
          configured: Boolean(gr.configured || gr.goodreadsUserId),
          needsAttention: gr.authStatus === "expired",
          statusLabel: gr.goodreadsUserId
            ? `User ${gr.goodreadsUserId}`
            : gr.configured
            ? "Connected"
            : "Not Configured",
          lastSyncedAt: gr.lastSyncedAt || null,
          lastError: gr.lastError || null,
        },
        {
          id: "letterboxd",
          name: "Letterboxd",
          description: "Watched films, diary logs, star ratings, and watchlist.",
          configured: Boolean(lb.configured),
          statusLabel: lb.letterboxdUsername
            ? `@${lb.letterboxdUsername}`
            : "Not Configured",
          lastSyncedAt: lb.lastSyncedAt || null,
          lastError: lb.lastError || null,
        },
        {
          id: "filmaffinity",
          name: "FilmAffinity",
          description: "FilmAffinity ratings and saved film lists.",
          configured: Boolean(fa.configured),
          statusLabel: fa.filmaffinityUserId
            ? `User ${fa.filmaffinityUserId}`
            : "Not Configured",
          lastSyncedAt: fa.lastSyncedAt || null,
          lastError: fa.lastError || null,
        },
        {
          id: "music-digest",
          name: "Music Connectors (Spotify, YT Music, Discovery & CH Concerts)",
          description:
            "Host-isolated music ingestion feeding your private Music Digest board (kids audio excluded).",
          configured: Boolean(
            musicDigest.lastSyncedAt ||
              (musicDigest.connectorStatus?.status &&
                musicDigest.connectorStatus.status !== "unconfigured")
          ),
          needsAttention: musicDigest.connectorStatus?.status === "expired",
          statusLabel:
            musicDigest.connectorStatus?.status === "expired"
              ? "Auth Expired"
              : [
                  musicDigest.sourcesStatus?.spotify?.status === "ok" ? "Spotify: OK" : "Spotify: Off",
                  musicDigest.sourcesStatus?.youtube_music?.status === "ok" ? "YTM: OK" : "YTM: Off",
                ].join(" · "),
          lastSyncedAt:
            musicDigest.lastSyncedAt ||
            musicDigest.connectorStatus?.lastSyncedAt ||
            null,
          lastError: musicDigest.connectorStatus?.lastError || null,
          externalHref: "/curio/settings/music",
        },
      ]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const initial = readAppearance();
    setTheme(initial.theme);
    setAccent(initial.accent);
    void loadAll();
  }, [loadAll]);

  const handleThemeChange = (nextTheme: ThemeMode) => {
    setTheme(nextTheme);
    applyAppearance(nextTheme, accent);
  };

  const handleAccentChange = (nextAccent: AccentPreset) => {
    setAccent(nextAccent);
    applyAppearance(theme, nextAccent);
  };

  const orderedBoards = useMemo(() => {
    const roots = boards.filter((b) => !b.parentId);
    const childrenByParent = new Map<string, BoardSummary[]>();
    for (const b of boards) {
      if (b.parentId) {
        const list = childrenByParent.get(b.parentId) || [];
        list.push(b);
        childrenByParent.set(b.parentId, list);
      }
    }
    const idSet = new Set(boards.map((b) => b.id));
    const orphans = boards.filter((b) => b.parentId && !idSet.has(b.parentId));
    const flattened: Array<{ board: BoardSummary; depth: number }> = [];
    for (const root of [...roots, ...orphans]) {
      flattened.push({ board: root, depth: 0 });
      for (const child of childrenByParent.get(root.id) || []) {
        flattened.push({ board: child, depth: 1 });
      }
    }
    return flattened;
  }, [boards]);

  const publicCount = boards.filter((b) => b.visibility === "PUBLIC").length;
  const privateCount = boards.length - publicCount;

  const handleToggleBoardVisibility = async (board: BoardSummary) => {
    const nextVisibility = board.visibility === "PUBLIC" ? "PRIVATE" : "PUBLIC";
    setTogglingBoardId(board.id);
    try {
      const res = await apiFetch(`/api/v1/lists/${encodeURIComponent(board.slug)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ visibility: nextVisibility }),
      });
      if (res.ok) {
        setBoards((prev) =>
          prev.map((b) => (b.id === board.id ? { ...b, visibility: nextVisibility } : b))
        );
      }
    } finally {
      setTogglingBoardId(null);
    }
  };

  const handleCopyPublicUrl = async (slug: string) => {
    if (typeof window === "undefined") return;
    const url = `${window.location.origin}${getApiUrl(`/list/${slug}`)}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopiedSlug(slug);
      setTimeout(() => setCopiedSlug((cur) => (cur === slug ? null : cur)), 1600);
    } catch {
      // Ignore clipboard permission errors
    }
  };

  const handleSyncSource = async (source: SourceConnectionRow) => {
    if (!source.syncEndpoint) return;
    setSyncingSourceId(source.id);
    try {
      const res = await apiFetch(source.syncEndpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ force: true }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        const msg =
          typeof data.recordsProcessed === "number"
            ? `Synced ${data.recordsProcessed} items`
            : "Synced successfully";
        setSourceNotices((prev) => ({ ...prev, [source.id]: msg }));
        await loadAll();
      } else {
        setSourceNotices((prev) => ({
          ...prev,
          [source.id]: data.error || "Sync failed",
        }));
      }
    } finally {
      setSyncingSourceId(null);
    }
  };

  const handleOrganizeInstagramTopics = async () => {
    setSyncingSourceId("instagram-organize");
    try {
      const res = await apiFetch("/api/v1/sync/instagram/organize", { method: "POST" });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        const count = Array.isArray(data.topics) ? data.topics.length : 0;
        setSourceNotices((prev) => ({
          ...prev,
          instagram: `Organized into ${count} topic sub-boards`,
        }));
        await loadAll();
      } else {
        setSourceNotices((prev) => ({
          ...prev,
          instagram: data.error || "Organization failed",
        }));
      }
    } finally {
      setSyncingSourceId(null);
    }
  };

  const handleToggleMcp = async (domainId: McpDomainId, nextValue: boolean) => {
    const previous = mcpScopes;
    setMcpScopes((prev) => ({ ...prev, [domainId]: nextValue }));
    setSavingMcpId(domainId);
    try {
      const res = await apiFetch("/api/v1/mcp/scopes", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ scopes: { [domainId]: nextValue } }),
      });
      if (res.ok) {
        const data = await res.json().catch(() => ({}));
        if (data?.scopes) setMcpScopes(data.scopes);
        if (data?.updatedAt) setMcpUpdatedAt(data.updatedAt);
        if (Array.isArray(data?.recentAudit)) setMcpAudit(data.recentAudit);
      } else {
        setMcpScopes(previous);
      }
    } catch {
      setMcpScopes(previous);
    } finally {
      setSavingMcpId(null);
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingProfile(true);
    setProfileNotice(null);
    try {
      const res = await apiFetch("/api/v1/user/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          displayName: displayName.trim() || null,
          customDomain: customDomain.trim() || null,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        if (data.user) setUser(data.user);
        setProfileNotice("Saved profile settings");
      } else {
        setProfileNotice(data.error || "Failed to update profile");
      }
    } finally {
      setSavingProfile(false);
    }
  };

  const handleGeocodePlaces = async () => {
    setIsGeocoding(true);
    setGeocodeNotice(null);
    try {
      const res = await apiFetch("/api/v1/places/geocode", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ limit: 15 }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        setGeocodeNotice(
          `Geocoded ${data.geocoded ?? 0} of ${data.checked ?? 0} places (${data.remaining ?? 0} remaining).`
        );
        await loadAll();
      } else {
        setGeocodeNotice(data.error || "Geocoding failed");
      }
    } finally {
      setIsGeocoding(false);
    }
  };

  const handleLogout = async () => {
    await apiFetch("/api/v1/auth/logout", { method: "POST" });
    if (typeof window !== "undefined") {
      localStorage.removeItem("curio_token");
      window.location.href = getApiUrl("/");
    }
  };

  return (
    <main className="min-h-screen bg-background text-foreground py-8 sm:py-12 px-4 sm:px-6 lg:px-8 pt-[max(1.5rem,env(safe-area-inset-top))] pb-[max(3rem,env(safe-area-inset-bottom))]">
      <div className="max-w-4xl mx-auto space-y-12">
        {/* Masthead */}
        <header className="flex flex-wrap items-center justify-between gap-4 pb-6 border-b border-border">
          <div className="space-y-2">
            <Link
              href="/"
              className="inline-flex items-center gap-1.5 text-xs font-mono text-muted-foreground hover:text-[var(--brand)] transition-colors"
            >
              <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Back to Archive</span>
            </Link>
            <div className="flex items-center gap-3">
              <CurioLogo variant="compact" size={26} />
              <h1 className="font-serif-editorial text-3xl sm:text-4xl font-normal tracking-[-0.02em] text-foreground">
                Settings
              </h1>
            </div>
            <p className="text-sm text-muted-foreground max-w-xl">
              Configure Curio’s reading atmosphere, published board visibility, live sync connectors, and agent scopes.
            </p>
          </div>
          {user && (
            <div className="text-right font-mono text-xs text-muted-foreground">
              <div className="text-foreground font-medium">@{user.username}</div>
              <div>{user.isPro ? "PRO ARCHIVE" : "PERSONAL ARCHIVE"}</div>
            </div>
          )}
        </header>

        {/* Section 1: Appearance (always works, even before auth check settles) */}
        <section aria-labelledby="settings-appearance" className="space-y-6">
          <div className="pb-2 border-b border-border">
            <h2
              id="settings-appearance"
              className="font-serif-editorial text-2xl font-normal text-foreground"
            >
              Appearance
            </h2>
            <p className="text-xs text-muted-foreground mt-1">
              Choose paper or obsidian contrast and your preferred archival accent color.
            </p>
          </div>

          <div className="space-y-6">
            {/* Theme Mode */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <div className="text-sm font-medium text-foreground">Theme Mode</div>
                <div className="text-xs text-muted-foreground">
                  Follow your device setting or lock Curio to Light or Dark.
                </div>
              </div>
              <div
                data-testid="theme-mode-selector"
                className="inline-flex items-center p-1 rounded-full bg-card border border-border self-start sm:self-auto"
              >
                {(
                  [
                    { id: "system", label: "System", icon: Monitor },
                    { id: "light", label: "Light", icon: Sun },
                    { id: "dark", label: "Dark", icon: Moon },
                  ] as const
                ).map((opt) => {
                  const Icon = opt.icon;
                  const active = theme === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      data-testid={`theme-option-${opt.id}`}
                      aria-pressed={active}
                      onClick={() => handleThemeChange(opt.id)}
                      className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-mono transition-colors duration-150 cursor-pointer ${
                        active
                          ? "bg-[var(--brand)] text-[var(--brand-foreground)]"
                          : "text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>{opt.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Color Accents */}
            <div className="space-y-3 pt-2 border-t border-border/60">
              <div>
                <div className="text-sm font-medium text-foreground">Color Accent</div>
                <div className="text-xs text-muted-foreground">
                  Applied across active boards, pins, buttons, and reading progress accents.
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                {ACCENT_PRESETS.map((preset) => {
                  const active = accent === preset.id;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      data-testid={`accent-option-${preset.id}`}
                      aria-pressed={active}
                      onClick={() => handleAccentChange(preset.id)}
                      className={`flex items-start gap-3 p-3.5 rounded-xl border text-left transition-colors duration-150 cursor-pointer ${
                        active
                          ? "border-[var(--brand)] bg-[var(--brand-soft)]"
                          : "border-border bg-card hover:border-foreground/30"
                      }`}
                    >
                      <span className="flex items-center gap-1 pt-0.5 shrink-0" aria-hidden="true">
                        <span
                          className="w-4 h-4 rounded-full border border-black/15"
                          style={{ backgroundColor: preset.lightSwatch }}
                        />
                        <span
                          className="w-4 h-4 rounded-full border border-white/15 -ml-1.5"
                          style={{ backgroundColor: preset.darkSwatch }}
                        />
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-medium text-foreground truncate">
                            {preset.label}
                          </span>
                          {active && (
                            <Check className="w-3.5 h-3.5 text-[var(--brand)] shrink-0" aria-hidden="true" />
                          )}
                        </div>
                        <p className="text-[11px] text-muted-foreground mt-0.5 line-clamp-2">
                          {preset.description}
                        </p>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </section>

        {loading ? (
          <div className="py-12 flex items-center gap-2 text-xs font-mono text-muted-foreground">
            <Loader2 className="w-4 h-4 animate-spin text-[var(--brand)]" />
            <span>Loading boards, connections, and agent scopes...</span>
          </div>
        ) : !user ? (
          <div className="p-6 rounded-xl bg-card border border-border flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h2 className="font-serif-editorial text-xl text-foreground">Sign in required</h2>
              <p className="text-xs text-muted-foreground mt-1">
                Sign in from your Curio archive to manage published boards, sync connections, and MCP scopes.
              </p>
            </div>
            <Link
              href="/"
              className="inline-flex items-center justify-center px-4 py-2 rounded-full text-xs font-mono bg-[var(--brand)] text-[var(--brand-foreground)] shrink-0"
            >
              Open Curio →
            </Link>
          </div>
        ) : (
          <>
            {/* Section 2: Published & Shared Boards */}
            <section aria-labelledby="settings-boards" className="space-y-4">
              <div className="flex flex-wrap items-baseline justify-between gap-2 pb-2 border-b border-border">
                <div>
                  <h2
                    id="settings-boards"
                    className="font-serif-editorial text-2xl font-normal text-foreground"
                  >
                    Published Boards
                  </h2>
                  <p className="text-xs text-muted-foreground mt-1">
                    Control which curated boards are public links versus strictly local-only private vaults.
                  </p>
                </div>
                <span className="text-xs font-mono tabular-nums text-muted-foreground">
                  {publicCount} public · {privateCount} private
                </span>
              </div>

              <div className="divide-y divide-border border-b border-border">
                {orderedBoards.map(({ board, depth }) => {
                  const isPublic = board.visibility === "PUBLIC";
                  const isBusy = togglingBoardId === board.id;
                  return (
                    <div
                      key={board.id}
                      data-testid={`settings-board-${board.slug}`}
                      className={`py-3 flex flex-wrap items-center justify-between gap-3 ${
                        depth > 0 ? "pl-5 bg-muted/20" : ""
                      }`}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <span
                            className={`text-sm ${
                              depth === 0
                                ? "font-serif-editorial text-base font-medium text-foreground"
                                : "font-medium text-foreground"
                            }`}
                          >
                            {depth > 0 ? `↳ ${board.title}` : board.title}
                          </span>
                          <span className="text-[11px] font-mono tabular-nums text-muted-foreground">
                            {board.itemCount}
                          </span>
                          <span
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-mono ${
                              isPublic
                                ? "bg-[var(--brand-soft)] text-[var(--brand)]"
                                : "bg-secondary text-muted-foreground"
                            }`}
                          >
                            {isPublic ? (
                              <Globe className="w-2.5 h-2.5" aria-hidden="true" />
                            ) : (
                              <Lock className="w-2.5 h-2.5" aria-hidden="true" />
                            )}
                            <span>{isPublic ? "Public" : "Private"}</span>
                          </span>
                        </div>
                        <div className="text-[11px] font-mono text-muted-foreground mt-0.5 truncate">
                          /list/{board.slug}
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        {isPublic && (
                          <>
                            <button
                              type="button"
                              onClick={() => void handleCopyPublicUrl(board.slug)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-mono border border-border bg-card text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
                            >
                              {copiedSlug === board.slug ? (
                                <>
                                  <Check className="w-3 h-3 text-[var(--brand)]" />
                                  <span>Copied</span>
                                </>
                              ) : (
                                <>
                                  <Copy className="w-3 h-3" />
                                  <span>Copy Link</span>
                                </>
                              )}
                            </button>
                            <a
                              href={getApiUrl(`/list/${board.slug}`)}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-mono border border-border bg-card text-muted-foreground hover:text-foreground transition-colors"
                            >
                              <span>Open</span>
                              <ExternalLink className="w-3 h-3" aria-hidden="true" />
                            </a>
                          </>
                        )}

                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleToggleBoardVisibility(board)}
                          className={`px-3 py-1 rounded-full text-[11px] font-mono border transition-colors cursor-pointer disabled:opacity-50 ${
                            isPublic
                              ? "border-border bg-card text-foreground hover:border-foreground/40"
                              : "border-[var(--brand)]/40 bg-[var(--brand-soft)] text-[var(--brand)] hover:border-[var(--brand)]"
                          }`}
                        >
                          {isBusy
                            ? "Updating..."
                            : isPublic
                            ? "Make Private"
                            : "Make Public"}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>

            {/* Section 3: Live Connections & Sync Sources */}
            <section aria-labelledby="settings-connections" className="space-y-4">
              <div className="pb-2 border-b border-border">
                <h2
                  id="settings-connections"
                  className="font-serif-editorial text-2xl font-normal text-foreground"
                >
                  Live Connections &amp; Sync Sources
                </h2>
                <p className="text-xs text-muted-foreground mt-1">
                  Connected apps and external feeds streaming into your archive.
                </p>
              </div>

              <div className="divide-y divide-border border-b border-border">
                {sources.map((src) => {
                  const isBusy = syncingSourceId === src.id;
                  const notice = sourceNotices[src.id];
                  return (
                    <div
                      key={src.id}
                      data-testid={`settings-source-${src.id}`}
                      className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                    >
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className={`w-2 h-2 rounded-full shrink-0 ${
                              src.needsAttention
                                ? "bg-amber-500"
                                : src.configured
                                ? "bg-[var(--brand)]"
                                : "bg-muted-foreground/40"
                            }`}
                            aria-hidden="true"
                          />
                          <span className="text-sm font-medium text-foreground">{src.name}</span>
                          <span className="text-[11px] font-mono text-muted-foreground">
                            · {src.statusLabel}
                          </span>
                        </div>
                        <p className="text-xs text-muted-foreground">{src.description}</p>
                        <div className="flex flex-wrap items-center gap-3 text-[11px] font-mono text-muted-foreground/85 tabular-nums">
                          <span>Last synced: {formatTimestamp(src.lastSyncedAt)}</span>
                          {notice && (
                            <span className="text-[var(--brand)] font-medium">{notice}</span>
                          )}
                          {src.lastError && !notice && (
                            <span className="text-destructive truncate max-w-md">{src.lastError}</span>
                          )}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        {src.supportsOrganize && (
                          <button
                            type="button"
                            disabled={syncingSourceId === "instagram-organize"}
                            onClick={() => void handleOrganizeInstagramTopics()}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-mono border border-border bg-card text-foreground hover:border-[var(--brand)]/50 transition-colors cursor-pointer disabled:opacity-50"
                          >
                            <Sparkles className="w-3 h-3 text-[var(--brand)]" aria-hidden="true" />
                            <span>
                              {syncingSourceId === "instagram-organize"
                                ? "Organizing..."
                                : "Organize Topics"}
                            </span>
                          </button>
                        )}

                        {src.syncEndpoint && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleSyncSource(src)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-mono bg-[var(--brand)] text-[var(--brand-foreground)] hover:opacity-90 transition-opacity cursor-pointer disabled:opacity-50"
                          >
                            <RefreshCw
                              className={`w-3 h-3 ${isBusy ? "animate-spin" : ""}`}
                              aria-hidden="true"
                            />
                            <span>{isBusy ? "Syncing..." : "Sync Now"}</span>
                          </button>
                        )}

                        {src.externalHref && (
                          <a
                            href={src.externalHref}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full text-xs font-mono border border-border bg-card text-muted-foreground hover:text-foreground transition-colors"
                          >
                            <span>Open App</span>
                            <ExternalLink className="w-3 h-3" aria-hidden="true" />
                          </a>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>

            {/* Section 4: Modular MCP Agent Access */}
            <section aria-labelledby="settings-mcp" className="space-y-4">
              <div className="flex flex-wrap items-baseline justify-between gap-2 pb-2 border-b border-border">
                <div>
                  <h2
                    id="settings-mcp"
                    className="font-serif-editorial text-2xl font-normal text-foreground"
                  >
                    Modular MCP Agent Access
                  </h2>
                  <p className="text-xs text-muted-foreground mt-1">
                    Decide which archive domains AI agents can read through Curio’s local MCP server.
                  </p>
                </div>
                <span className="inline-flex items-center gap-1.5 text-xs font-mono text-[var(--mcp-scope)] tabular-nums">
                  <Shield className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>
                    {MCP_DOMAIN_DEFS.filter((d) => mcpScopes[d.id]).length} of{" "}
                    {MCP_DOMAIN_DEFS.length} scopes active
                  </span>
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {MCP_DOMAIN_DEFS.map((domain) => {
                  const enabled = Boolean(mcpScopes[domain.id]);
                  const isBusy = savingMcpId === domain.id;
                  return (
                    <button
                      key={domain.id}
                      type="button"
                      role="switch"
                      aria-checked={enabled}
                      disabled={isBusy}
                      onClick={() => void handleToggleMcp(domain.id, !enabled)}
                      className={`flex items-center justify-between gap-3 p-3.5 rounded-xl border text-left transition-colors duration-150 cursor-pointer ${
                        enabled
                          ? "border-[var(--mcp-scope)]/45 bg-[var(--mcp-scope-soft)]"
                          : "border-border bg-card hover:border-foreground/30"
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-medium text-foreground">{domain.label}</div>
                        <div className="text-[11px] text-muted-foreground mt-0.5 line-clamp-1">
                          {domain.description}
                        </div>
                      </div>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-mono shrink-0 ${
                          enabled
                            ? "bg-[var(--mcp-scope)] text-[var(--mcp-scope-foreground)]"
                            : "bg-secondary text-muted-foreground"
                        }`}
                      >
                        {enabled ? "Scoped" : "Locked"}
                      </span>
                    </button>
                  );
                })}
              </div>

              {(mcpUpdatedAt || mcpAudit.length > 0) && (
                <div
                  data-testid="settings-mcp-audit"
                  className="pt-3 border-t border-border/60 space-y-2"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-muted-foreground">
                    <span>Recent MCP Activity</span>
                    {mcpUpdatedAt && (
                      <span className="tabular-nums">
                        Policy updated: {formatTimestamp(mcpUpdatedAt)}
                      </span>
                    )}
                  </div>
                  {mcpAudit.length > 0 && (
                    <div className="divide-y divide-border/60">
                      {mcpAudit.slice(0, 5).map((ev) => (
                        <div
                          key={ev.id}
                          className="py-1.5 flex items-center justify-between gap-2 text-[11px] font-mono"
                        >
                          <span className="text-foreground truncate">
                            {ev.toolName}
                            {ev.summary ? ` · ${ev.summary}` : ""}
                          </span>
                          <span className="text-muted-foreground tabular-nums shrink-0">
                            {formatTimestamp(ev.createdAt)}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </section>

            {/* Section 5: Account & Archive Tools */}
            <section aria-labelledby="settings-account" className="space-y-6">
              <div className="pb-2 border-b border-border">
                <h2
                  id="settings-account"
                  className="font-serif-editorial text-2xl font-normal text-foreground"
                >
                  Account &amp; Archive Tools
                </h2>
              </div>

              <form onSubmit={handleSaveProfile} className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <label className="space-y-1.5">
                  <span className="text-xs font-medium text-foreground block">Display Name</span>
                  <input
                    type="text"
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    placeholder="Your display name"
                    className="w-full px-3.5 py-2 rounded-xl border border-border bg-card text-sm text-foreground focus:outline-none focus:border-[var(--brand)] focus:ring-1 focus:ring-[var(--brand)]/25"
                  />
                </label>

                <label className="space-y-1.5">
                  <span className="text-xs font-medium text-foreground block">Custom Domain</span>
                  <input
                    type="text"
                    value={customDomain}
                    onChange={(e) => setCustomDomain(e.target.value)}
                    placeholder="archive.example.com"
                    className="w-full px-3.5 py-2 rounded-xl border border-border bg-card text-sm font-mono text-foreground focus:outline-none focus:border-[var(--brand)] focus:ring-1 focus:ring-[var(--brand)]/25"
                  />
                </label>

                <div className="sm:col-span-2 flex flex-wrap items-center justify-between gap-3">
                  <div className="text-xs font-mono text-[var(--brand)]">
                    {profileNotice || ""}
                  </div>
                  <button
                    type="submit"
                    disabled={savingProfile}
                    className="px-4 py-2 rounded-full text-xs font-mono bg-[var(--brand)] text-[var(--brand-foreground)] hover:opacity-90 transition-opacity cursor-pointer disabled:opacity-50"
                  >
                    {savingProfile ? "Saving..." : "Save Profile"}
                  </button>
                </div>
              </form>

              {hygiene && (
                <div
                  data-testid="settings-archive-hygiene"
                  className="pt-4 border-t border-border/60 flex flex-wrap items-center justify-between gap-3"
                >
                  <div className="space-y-0.5">
                    <div className="text-xs font-medium text-foreground">Archive Hygiene</div>
                    <div className="text-xs font-mono tabular-nums text-muted-foreground">
                      {hygiene.placesMissingCoords} of {hygiene.placesTotal} places unmapped ·{" "}
                      {hygiene.missingImages} of {hygiene.totalSaves} saves missing photos
                    </div>
                    {geocodeNotice && (
                      <div className="text-xs font-mono text-[var(--brand)]">{geocodeNotice}</div>
                    )}
                  </div>
                  {hygiene.placesMissingCoords > 0 && (
                    <button
                      type="button"
                      disabled={isGeocoding}
                      onClick={() => void handleGeocodePlaces()}
                      className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-mono border border-[var(--brand)]/40 bg-[var(--brand-soft)] text-[var(--brand)] hover:border-[var(--brand)] transition-colors cursor-pointer disabled:opacity-50"
                    >
                      <RefreshCw className={`w-3 h-3 ${isGeocoding ? "animate-spin" : ""}`} />
                      <span>
                        {isGeocoding
                          ? "Geocoding..."
                          : `Geocode Places (${Math.min(15, hygiene.placesMissingCoords)})`}
                      </span>
                    </button>
                  )}
                </div>
              )}

              <div className="pt-4 border-t border-border/60 flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setIsTypesOpen(true)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-mono border border-border bg-card text-foreground hover:border-[var(--brand)]/40 transition-colors cursor-pointer"
                  >
                    <Layers className="w-3.5 h-3.5 text-[var(--brand)]" />
                    <span>Types &amp; Schemas</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsClipperOpen(true)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-mono border border-border bg-card text-foreground hover:border-[var(--brand)]/40 transition-colors cursor-pointer"
                  >
                    <Bookmark className="w-3.5 h-3.5 text-[var(--brand)]" />
                    <span>Web Clipper</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsAffiliateOpen(true)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-mono border border-border bg-card text-foreground hover:border-[var(--brand)]/40 transition-colors cursor-pointer"
                  >
                    <DollarSign className="w-3.5 h-3.5 text-[var(--brand)]" />
                    <span>Affiliate Tags</span>
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => void handleLogout()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-mono border border-destructive/30 text-destructive hover:bg-destructive/10 transition-colors cursor-pointer"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span>Log Out</span>
                </button>
              </div>
            </section>
          </>
        )}
      </div>

      <TypesSettingsModal isOpen={isTypesOpen} onClose={() => setIsTypesOpen(false)} />
      <ClipperModal isOpen={isClipperOpen} onClose={() => setIsClipperOpen(false)} />
      <AffiliateSettingsModal isOpen={isAffiliateOpen} onClose={() => setIsAffiliateOpen(false)} />
    </main>
  );
}
