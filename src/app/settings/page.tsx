"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  Bookmark,
  Check,
  Copy,
  ExternalLink,
  Globe,
  Loader2,
  Lock,
  LogOut,
  Mic,
  Puzzle,
  RefreshCw,
  Share2,
  Shield,
  Sparkles,
} from "lucide-react";
import { AspectSettingsPanel } from "@/aspect/react";
import { type HarmonyMode } from "@/aspect/core-math";
import { ClipperModal } from "@/components/clip/ClipperModal";
import { CurioAppShell } from "@/components/navigation/CurioAppShell";
import {
  CurioCommandStage,
  type CurioStageMode,
} from "@/components/navigation/CurioCommandStage";
import { apiFetch, getApiUrl } from "@/lib/apiClient";
import {
  applyAspectAppearance,
  CURIO_SEED_PRESETS,
  DEFAULT_HARMONY,
  DEFAULT_SEED_HEX,
  readAspectAppearance,
  type PolarityPreference,
} from "@/lib/theme/appearance";
import {
  DEFAULT_MCP_SCOPES,
  MCP_DOMAIN_DEFS,
  type McpDomainId,
  type McpScopeMap,
} from "@/lib/mcp/scopeDefs";
import type { SmartList } from "@/db";

type BoardSummary = SmartList & {
  itemCount: number;
  rolledUpItemCount?: number;
};

interface UserProfileState {
  id: string;
  username: string;
  displayName?: string | null;
  customDomain?: string | null;
}

interface SourceConnectionRow {
  id: string;
  group: "local" | "external";
  name: string;
  description: string;
  configured: boolean;
  statusLabel: string;
  needsAttention?: boolean;
  lastSyncedAt?: string | null;
  lastError?: string | null;
  externalHref?: string;
  externalLabel?: string;
  internalHref?: string;
  internalLabel?: string;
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
  const [stageMode, setStageMode] = useState<CurioStageMode>("browse");
  const [filterQuery, setFilterQuery] = useState("");

  const [loading, setLoading] = useState(true);
  const [user, setUser] = useState<UserProfileState | null>(null);
  const [displayName, setDisplayName] = useState("");
  const [customDomain, setCustomDomain] = useState("");
  const [savingProfile, setSavingProfile] = useState(false);
  const [profileNotice, setProfileNotice] = useState<string | null>(null);

  const [polarity, setPolarity] = useState<PolarityPreference>("auto");
  const [seedHex, setSeedHex] = useState<string>(DEFAULT_SEED_HEX);
  const [harmony, setHarmony] = useState<HarmonyMode>(DEFAULT_HARMONY);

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

  const [isClipperOpen, setIsClipperOpen] = useState(false);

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

      let loadedHygiene: {
        totalSaves: number;
        missingImages: number;
        placesTotal: number;
        placesMissingCoords: number;
      } | null = null;
      if (hygieneRes.ok) {
        const h = await hygieneRes.json().catch(() => null);
        if (h) {
          loadedHygiene = {
            totalSaves: h.totalSaves ?? 0,
            missingImages: h.missingImages ?? 0,
            placesTotal: h.placesTotal ?? 0,
            placesMissingCoords: h.placesMissingCoords ?? 0,
          };
          setHygiene(loadedHygiene);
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

      const parseJson = async (res: Response): Promise<Record<string, unknown>> =>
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

      const mdConnector = (musicDigest.connectorStatus ?? {}) as Record<string, unknown>;
      const mdSources = (musicDigest.sourcesStatus ?? {}) as Record<
        string,
        Record<string, unknown>
      >;
      const mappedPlaces = loadedHygiene
        ? Math.max(0, loadedHygiene.placesTotal - loadedHygiene.placesMissingCoords)
        : 0;

      setSources([
        {
          id: "closet",
          group: "local",
          name: "Closet",
          description: "Garments, footwear, background-free studio cutouts, and daily wear logs.",
          configured: Boolean(closet.baseUrl || closet.enabled !== false),
          statusLabel: closet.lastSyncedAt ? "Live · Scheduled" : "Ready",
          lastSyncedAt: (closet.lastSyncedAt as string) || null,
          externalHref: "/closet/",
          externalLabel: "Open Closet",
          syncEndpoint: "/api/v1/sync/closet",
        },
        {
          id: "purchase-hub",
          group: "local",
          name: "Purchase Hub (My Stuff)",
          description: "Owned products, orders, warranties, and product manuals.",
          configured: Boolean(purchase.baseUrl || purchase.enabled !== false),
          statusLabel: purchase.lastSyncedAt ? "Live · Scheduled" : "Ready",
          lastSyncedAt: (purchase.lastSyncedAt as string) || null,
          externalHref: "/my-stuff/",
          externalLabel: "Open My Stuff",
          syncEndpoint: "/api/v1/sync/purchase-hub",
        },
        {
          id: "chef",
          group: "local",
          name: "Chef UI (Recipes)",
          description: "Culinary recipes, pantry notes, and cookbooks.",
          configured: Boolean(chef.baseUrl || chef.enabled !== false),
          statusLabel: chef.lastSyncedAt ? "Live · Scheduled" : "Ready",
          lastSyncedAt: (chef.lastSyncedAt as string) || null,
          externalHref: "/chef/",
          externalLabel: "Open Chef",
          syncEndpoint: "/api/v1/sync/chef",
        },
        {
          id: "timeline-geocoder",
          group: "local",
          name: "Timeline Place Geocoder",
          description:
            "Enriches saved Curio places against your local Timeline (:8730) coordinate history before Nominatim fallback.",
          configured: true,
          statusLabel: loadedHygiene
            ? `${mappedPlaces} of ${loadedHygiene.placesTotal} places mapped`
            : "Local Bridge",
          externalHref: "/timeline/",
          externalLabel: "Open Timeline",
        },
        {
          id: "instagram",
          group: "external",
          name: "Instagram Saves",
          description:
            "Locally archived saved posts, Reels, locations, and Gemma-organized topic sub-boards.",
          configured: Boolean(ig.configured),
          needsAttention: ig.authStatus === "expired" || ig.authStatus === "challenge",
          statusLabel:
            ig.authStatus === "expired"
              ? "Session Expired"
              : ig.authStatus === "challenge"
              ? "Challenge Needed"
              : ig.configured
              ? ig.instagramUsername
                ? `@${String(ig.instagramUsername)}`
                : "Connected"
              : "Not Configured",
          lastSyncedAt: (ig.lastSyncedAt as string) || null,
          lastError: (ig.lastError as string) || null,
          syncEndpoint: "/api/v1/sync/instagram",
          supportsOrganize: true,
        },
        {
          id: "goodreads",
          group: "external",
          name: "Goodreads (CSV Import)",
          description:
            "Reading shelf statuses, ratings, reviews, and hardcover spine metadata via Goodreads library CSV export.",
          configured: Boolean(gr.configured || gr.goodreadsUserId || gr.lastSyncedAt),
          needsAttention: gr.authStatus === "expired",
          statusLabel: gr.goodreadsUserId
            ? `User ${String(gr.goodreadsUserId)}`
            : gr.lastSyncedAt
            ? "CSV Imported"
            : "CSV Ready",
          lastSyncedAt: (gr.lastSyncedAt as string) || null,
          lastError: (gr.lastError as string) || null,
          internalHref: "/library",
          internalLabel: "Import CSV in Library",
        },
        {
          id: "letterboxd",
          group: "external",
          name: "Letterboxd",
          description: "Watched films, diary logs, star ratings, and watchlist.",
          configured: Boolean(lb.configured),
          statusLabel: lb.letterboxdUsername
            ? `@${String(lb.letterboxdUsername)}`
            : "Not Configured",
          lastSyncedAt: (lb.lastSyncedAt as string) || null,
          lastError: (lb.lastError as string) || null,
          internalHref: "/cinema",
          internalLabel: "Open Cinema",
        },
        {
          id: "filmaffinity",
          group: "external",
          name: "FilmAffinity",
          description: "FilmAffinity ratings and saved film lists.",
          configured: Boolean(fa.configured),
          statusLabel: fa.filmaffinityUserId
            ? `User ${String(fa.filmaffinityUserId)}`
            : "Not Configured",
          lastSyncedAt: (fa.lastSyncedAt as string) || null,
          lastError: (fa.lastError as string) || null,
          internalHref: "/cinema",
          internalLabel: "Open Cinema",
        },
        {
          id: "music-digest",
          group: "external",
          name: "Music Connectors (Spotify, YT Music, Discovery & CH Concerts)",
          description:
            "Host-isolated music ingestion feeding your private Music Digest room (kids audio excluded).",
          configured: Boolean(
            musicDigest.lastSyncedAt ||
              (mdConnector.status && mdConnector.status !== "unconfigured")
          ),
          needsAttention: mdConnector.status === "expired",
          statusLabel:
            mdConnector.status === "expired"
              ? "Auth Expired"
              : [
                  mdSources.spotify?.status === "ok" ? "Spotify: OK" : "Spotify: Off",
                  mdSources.youtube_music?.status === "ok" ? "YTM: OK" : "YTM: Off",
                ].join(" · "),
          lastSyncedAt:
            (musicDigest.lastSyncedAt as string) ||
            (mdConnector.lastSyncedAt as string) ||
            null,
          lastError: (mdConnector.lastError as string) || null,
          internalHref: "/settings/music",
          internalLabel: "Configure Music",
        },
      ]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const initial = readAspectAppearance();
    setPolarity(initial.polarity);
    setSeedHex(initial.seedHex);
    setHarmony(initial.harmony);
    applyAspectAppearance(initial);
    void loadAll();
  }, [loadAll]);

  const handlePolarityChange = (nextPolarity: PolarityPreference) => {
    setPolarity(nextPolarity);
    applyAspectAppearance({ polarity: nextPolarity, seedHex, harmony });
  };

  const handleSeedChange = (nextSeed: string) => {
    setSeedHex(nextSeed);
    applyAspectAppearance({ polarity, seedHex: nextSeed, harmony });
  };

  const handleHarmonyChange = (nextHarmony: HarmonyMode) => {
    setHarmony(nextHarmony);
    applyAspectAppearance({ polarity, seedHex, harmony: nextHarmony });
  };

  const normalizedFilter = filterQuery.trim().toLowerCase();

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
    if (!normalizedFilter) return flattened;
    return flattened.filter(
      ({ board }) =>
        board.title.toLowerCase().includes(normalizedFilter) ||
        board.slug.toLowerCase().includes(normalizedFilter)
    );
  }, [boards, normalizedFilter]);

  const localBridges = useMemo(
    () =>
      sources.filter(
        (s) =>
          s.group === "local" &&
          (!normalizedFilter ||
            s.name.toLowerCase().includes(normalizedFilter) ||
            s.description.toLowerCase().includes(normalizedFilter))
      ),
    [sources, normalizedFilter]
  );

  const externalFeeds = useMemo(
    () =>
      sources.filter(
        (s) =>
          s.group === "external" &&
          (!normalizedFilter ||
            s.name.toLowerCase().includes(normalizedFilter) ||
            s.description.toLowerCase().includes(normalizedFilter))
      ),
    [sources, normalizedFilter]
  );

  const filteredMcpDefs = useMemo(
    () =>
      MCP_DOMAIN_DEFS.filter(
        (d) =>
          !normalizedFilter ||
          d.label.toLowerCase().includes(normalizedFilter) ||
          d.description.toLowerCase().includes(normalizedFilter)
      ),
    [normalizedFilter]
  );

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

  const renderSourceRow = (src: SourceConnectionRow) => {
    const isBusy = syncingSourceId === src.id;
    const notice = sourceNotices[src.id];
    const isTimelineBridge = src.id === "timeline-geocoder";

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
                  ? "bg-[var(--caution)]"
                  : src.configured
                  ? "bg-[var(--brand)]"
                  : "bg-muted-foreground/40"
              }`}
              aria-hidden="true"
            />
            <span className="text-sm font-medium text-foreground">{src.name}</span>
            <span className="text-xs font-mono text-muted-foreground tabular-nums">
              · {src.statusLabel}
            </span>
          </div>
          <p className="text-xs text-muted-foreground">{src.description}</p>
          <div className="flex flex-wrap items-center gap-3 text-xs font-mono text-muted-foreground/85 tabular-nums">
            {!isTimelineBridge && (
              <span>Last synced: {formatTimestamp(src.lastSyncedAt)}</span>
            )}
            {isTimelineBridge && geocodeNotice && (
              <span className="text-[var(--brand)] font-medium">{geocodeNotice}</span>
            )}
            {notice && (
              <span className="text-[var(--brand)] font-medium">{notice}</span>
            )}
            {src.lastError && !notice && (
              <span className="text-destructive truncate max-w-md">{src.lastError}</span>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {isTimelineBridge && hygiene && hygiene.placesMissingCoords > 0 && (
            <button
              type="button"
              disabled={isGeocoding}
              onClick={() => void handleGeocodePlaces()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[12px] text-xs font-mono bg-[var(--brand-soft)] text-[var(--brand)] hover:opacity-90 transition-opacity cursor-pointer disabled:opacity-50"
            >
              <RefreshCw
                className={`w-3 h-3 ${isGeocoding ? "animate-spin" : ""}`}
                aria-hidden="true"
              />
              <span>
                {isGeocoding
                  ? "Geocoding..."
                  : `Geocode ${Math.min(15, hygiene.placesMissingCoords)} Places`}
              </span>
            </button>
          )}

          {src.supportsOrganize && (
            <button
              type="button"
              disabled={syncingSourceId === "instagram-organize"}
              onClick={() => void handleOrganizeInstagramTopics()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[12px] text-xs font-mono bg-secondary text-foreground hover:bg-card transition-colors cursor-pointer disabled:opacity-50"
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
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[12px] text-xs font-mono bg-[var(--brand)] text-[var(--brand-foreground)] hover:opacity-90 transition-opacity cursor-pointer disabled:opacity-50"
            >
              <RefreshCw
                className={`w-3 h-3 ${isBusy ? "animate-spin" : ""}`}
                aria-hidden="true"
              />
              <span>{isBusy ? "Syncing..." : "Sync Now"}</span>
            </button>
          )}

          {src.internalHref && (
            <Link
              href={src.internalHref}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-[12px] text-xs font-mono bg-secondary text-foreground hover:bg-card transition-colors"
            >
              <span>{src.internalLabel || "Open"}</span>
            </Link>
          )}

          {src.externalHref && (
            <a
              href={src.externalHref}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-[12px] text-xs font-mono bg-secondary text-muted-foreground hover:text-foreground transition-colors"
            >
              <span>{src.externalLabel || "Open App"}</span>
              <ExternalLink className="w-3 h-3" aria-hidden="true" />
            </a>
          )}
        </div>
      </div>
    );
  };

  return (
    <CurioAppShell lists={boards}>
      <div className="min-h-screen bg-background text-foreground pb-[max(3rem,env(safe-area-inset-bottom))]">
        <CurioCommandStage
          room="settings"
          mode={stageMode}
          onModeChange={setStageMode}
          searchQuery={filterQuery}
          onSearchQueryChange={setFilterQuery}
          onItemCaptured={() => void loadAll()}
        />

        <main className="max-w-4xl mx-auto py-8 sm:py-10 px-4 sm:px-6 lg:px-8 space-y-12">
          {/* Masthead */}
          <header className="flex flex-wrap items-end justify-between gap-4 pb-6 border-b border-border">
            <div className="space-y-1.5">
              <h1 className="font-serif-editorial text-3xl sm:text-4xl font-extrabold tracking-[-0.025em] text-foreground">
                Settings &amp; Connections
              </h1>
              <p className="text-sm text-muted-foreground max-w-xl">
                Configure Curio’s planographic atmosphere, local ecosystem bridges, capture surfaces, published boards, and HTTP-scoped agent access.
              </p>
            </div>
            {user && (
              <div className="text-right font-mono text-xs text-muted-foreground">
                <div className="text-foreground font-medium">@{user.username}</div>
                <div>Sovereign Archive</div>
              </div>
            )}
          </header>

          {/* Section 1: Appearance */}
          <section aria-labelledby="settings-appearance" className="space-y-5">
            <div className="pb-2 border-b border-border">
              <h2
                id="settings-appearance"
                className="font-serif-editorial text-2xl font-bold text-foreground"
              >
                Appearance
              </h2>
              <p className="text-xs text-muted-foreground mt-1">
                Choose Warm Limestone, Warm Basalt, or OLED Neon polarity, seed pigment, and OKLCH harmony.
              </p>
            </div>

            <div className="rounded-2xl bg-card p-4 sm:p-5">
              <AspectSettingsPanel
                polarity={polarity}
                onPolarityChange={handlePolarityChange}
                seedHex={seedHex}
                onSeedChange={handleSeedChange}
                harmony={harmony}
                onHarmonyChange={handleHarmonyChange}
                seedPresets={CURIO_SEED_PRESETS}
              />
            </div>
          </section>

          {loading ? (
            <div className="py-12 flex items-center gap-2 text-xs font-mono text-muted-foreground">
              <Loader2 className="w-4 h-4 animate-spin text-[var(--brand)]" />
              <span>Loading bridges, capture surfaces, boards, and agent scopes...</span>
            </div>
          ) : !user ? (
            <div className="p-6 rounded-2xl bg-card flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <h2 className="font-serif-editorial text-xl font-bold text-foreground">
                  Sign in required
                </h2>
                <p className="text-xs text-muted-foreground mt-1">
                  Sign in from your Curio archive to manage bridges, published boards, and MCP scopes.
                </p>
              </div>
              <Link
                href="/"
                className="inline-flex items-center justify-center px-4 py-2 rounded-[12px] text-xs font-mono bg-[var(--brand)] text-[var(--brand-foreground)] shrink-0"
              >
                Open Curio →
              </Link>
            </div>
          ) : (
            <>
              {/* Connections Group 1: Local Ecosystem Bridges */}
              <section aria-labelledby="settings-local-bridges" className="space-y-4">
                <div className="flex flex-wrap items-baseline justify-between gap-2 pb-2 border-b border-border">
                  <div>
                    <h2
                      id="settings-local-bridges"
                      className="font-serif-editorial text-2xl font-bold text-foreground"
                    >
                      Local Ecosystem Bridges
                    </h2>
                    <p className="text-xs text-muted-foreground mt-1">
                      Scheduled Tailnet sibling mini-apps syncing inventory, wardrobe cutouts, recipes, and place coordinates into Curio.
                    </p>
                  </div>
                  <span className="text-xs font-mono text-muted-foreground tabular-nums">
                    Headless cron · vectorized embed drain
                  </span>
                </div>

                <div className="divide-y divide-border border-b border-border">
                  {localBridges.map(renderSourceRow)}
                </div>
              </section>

              {/* Connections Group 2: Scheduled External Feeds */}
              <section aria-labelledby="settings-external-feeds" className="space-y-4">
                <div className="pb-2 border-b border-border">
                  <h2
                    id="settings-external-feeds"
                    className="font-serif-editorial text-2xl font-bold text-foreground"
                  >
                    Scheduled External Feeds
                  </h2>
                  <p className="text-xs text-muted-foreground mt-1">
                    Cultural feeds archived locally with WAL checkpoints so remote CDN links never expire.
                  </p>
                </div>

                <div className="divide-y divide-border border-b border-border">
                  {externalFeeds.map(renderSourceRow)}
                </div>
              </section>

              {/* Connections Group 3: Capture Surfaces */}
              <section aria-labelledby="settings-capture-surfaces" className="space-y-4">
                <div className="pb-2 border-b border-border">
                  <h2
                    id="settings-capture-surfaces"
                    className="font-serif-editorial text-2xl font-bold text-foreground"
                  >
                    Capture Surfaces
                  </h2>
                  <p className="text-xs text-muted-foreground mt-1">
                    Fast entry points routing links, screenshots, and spoken quotes directly into the right room.
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="p-4 rounded-2xl bg-card flex flex-col justify-between gap-3">
                    <div className="space-y-1">
                      <div className="flex items-center gap-2 text-sm font-medium text-foreground">
                        <Puzzle className="w-4 h-4 text-[var(--brand)] shrink-0" aria-hidden="true" />
                        <span>Tailnet Chrome Extension</span>
                      </div>
                      <p className="text-xs text-muted-foreground">
                        1-click browser capture pointed at <span className="font-mono">mini.orca-banjo.ts.net/curio</span> with direct room deep-link confirmation.
                      </p>
                    </div>
                    <div className="text-xs font-mono text-muted-foreground">
                      Load unpacked from <span className="text-foreground">~/Git/curio/extension</span>
                    </div>
                  </div>

                  <div className="p-4 rounded-2xl bg-card flex flex-col justify-between gap-3">
                    <div className="space-y-1">
                      <div className="flex items-center gap-2 text-sm font-medium text-foreground">
                        <Bookmark className="w-4 h-4 text-[var(--brand)] shrink-0" aria-hidden="true" />
                        <span>Universal Web Clipper</span>
                      </div>
                      <p className="text-xs text-muted-foreground">
                        Zero-scrape DOM bookmarklet routing garments to Closet, recipes to Chef, gear to My Stuff, and books or films to Curio rooms.
                      </p>
                    </div>
                    <div>
                      <button
                        type="button"
                        onClick={() => setIsClipperOpen(true)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[12px] text-xs font-mono bg-secondary text-foreground hover:opacity-90 transition-opacity cursor-pointer"
                      >
                        <Bookmark className="w-3.5 h-3.5 text-[var(--brand)]" aria-hidden="true" />
                        <span>Install Bookmarklet</span>
                      </button>
                    </div>
                  </div>

                  <div className="p-4 rounded-2xl bg-card flex flex-col justify-between gap-3">
                    <div className="space-y-1">
                      <div className="flex items-center gap-2 text-sm font-medium text-foreground">
                        <Share2 className="w-4 h-4 text-[var(--brand)] shrink-0" aria-hidden="true" />
                        <span>iOS &amp; Android PWA Share Target</span>
                      </div>
                      <p className="text-xs text-muted-foreground">
                        Install Curio to your phone home screen to share URLs, photos, and quick shortcuts (Wine Cellar, M said, Library, Places Map).
                      </p>
                    </div>
                    <div className="text-xs font-mono text-muted-foreground">
                      Endpoint: <span className="text-foreground">/curio/api/v1/share-target</span>
                    </div>
                  </div>

                  <div className="p-4 rounded-2xl bg-card flex flex-col justify-between gap-3">
                    <div className="space-y-1">
                      <div className="flex items-center gap-2 text-sm font-medium text-foreground">
                        <Mic className="w-4 h-4 text-[var(--brand)] shrink-0" aria-hidden="true" />
                        <span>Voice M said Notebook</span>
                      </div>
                      <p className="text-xs text-muted-foreground">
                        Dedicated mobile voice &amp; text capture writing hard-sealed <span className="font-mono">child_quote</span> entries into the 3D Moleskine notebook.
                      </p>
                    </div>
                    <div>
                      <Link
                        href="/m-said/capture"
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[12px] text-xs font-mono bg-secondary text-foreground hover:opacity-90 transition-opacity"
                      >
                        <Mic className="w-3.5 h-3.5 text-[var(--brand)]" aria-hidden="true" />
                        <span>Open M said Capture →</span>
                      </Link>
                    </div>
                  </div>
                </div>
              </section>

              {/* Connections Group 4: MCP & Agent Access */}
              <section aria-labelledby="settings-mcp" className="space-y-4">
                <div className="flex flex-wrap items-baseline justify-between gap-2 pb-2 border-b border-border">
                  <div>
                    <h2
                      id="settings-mcp"
                      className="font-serif-editorial text-2xl font-bold text-foreground"
                    >
                      MCP &amp; Agent Access
                    </h2>
                    <p className="text-xs text-muted-foreground mt-1">
                      HTTP-proxied <span className="font-mono">curio-mcp</span> and scoped <span className="font-mono">Agent Gateway</span> boundaries. <span className="font-mono">M said</span> quotes and encrypted private memos stay hard-sealed at all times.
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
                  {filteredMcpDefs.map((domain) => {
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
                        className={`flex items-center justify-between gap-3 p-3.5 rounded-2xl text-left transition-colors duration-150 cursor-pointer ${
                          enabled
                            ? "bg-[var(--mcp-scope-soft)]"
                            : "bg-card hover:bg-secondary"
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="text-xs font-medium text-foreground">
                            {domain.label}
                          </div>
                          <div className="text-xs text-muted-foreground mt-0.5 line-clamp-1">
                            {domain.description}
                          </div>
                        </div>
                        <span
                          className={`px-2.5 py-0.5 rounded-full text-xs font-mono shrink-0 ${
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
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono text-muted-foreground">
                      <span>Recent MCP Activity</span>
                      {mcpUpdatedAt && (
                        <span className="tabular-nums">
                          Policy updated: {formatTimestamp(mcpUpdatedAt)}
                        </span>
                      )}
                    </div>
                    {mcpAudit.length > 0 && (
                      <div className="divide-y divide-border/60">
                        {mcpAudit.slice(0, 6).map((ev) => (
                          <div
                            key={ev.id}
                            className="py-1.5 flex items-center justify-between gap-2 text-xs font-mono"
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

              {/* Section 5: Published Boards */}
              <section aria-labelledby="settings-boards" className="space-y-4">
                <div className="flex flex-wrap items-baseline justify-between gap-2 pb-2 border-b border-border">
                  <div>
                    <h2
                      id="settings-boards"
                      className="font-serif-editorial text-2xl font-bold text-foreground"
                    >
                      Published Boards
                    </h2>
                    <p className="text-xs text-muted-foreground mt-1">
                      Control which curated boards serve read-only public links versus strictly local-only private vaults.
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
                    const displayCount =
                      board.rolledUpItemCount !== undefined
                        ? board.rolledUpItemCount
                        : board.itemCount;
                    return (
                      <div
                        key={board.id}
                        data-testid={`settings-board-${board.slug}`}
                        className={`py-3 flex flex-wrap items-center justify-between gap-3 ${
                          depth > 0 ? "pl-5 bg-card/50" : ""
                        }`}
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2">
                            <span
                              className={`text-sm ${
                                depth === 0
                                  ? "font-serif-editorial text-base font-bold text-foreground"
                                  : "font-medium text-foreground"
                              }`}
                            >
                              {depth > 0 ? `↳ ${board.title}` : board.title}
                            </span>
                            <span className="text-xs font-mono tabular-nums text-muted-foreground">
                              {displayCount}
                            </span>
                            <span
                              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-mono ${
                                isPublic
                                  ? "bg-[var(--brand-soft)] text-[var(--brand)]"
                                  : "bg-secondary text-muted-foreground"
                              }`}
                            >
                              {isPublic ? (
                                <Globe className="w-3 h-3" aria-hidden="true" />
                              ) : (
                                <Lock className="w-3 h-3" aria-hidden="true" />
                              )}
                              <span>{isPublic ? "Public" : "Private"}</span>
                            </span>
                          </div>
                          <div className="text-xs font-mono text-muted-foreground mt-0.5 truncate">
                            /list/{board.slug}
                          </div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          {isPublic && (
                            <>
                              <button
                                type="button"
                                onClick={() => void handleCopyPublicUrl(board.slug)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-[10px] text-xs font-mono bg-secondary text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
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
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-[10px] text-xs font-mono bg-secondary text-muted-foreground hover:text-foreground transition-colors"
                              >
                                <span>Open</span>
                                <ExternalLink className="w-3 h-3" aria-hidden="true" />
                              </a>
                            </>
                          )}

                          {board.slug === "m-said" ? (
                            <span className="px-3 py-1 rounded-[10px] text-xs font-mono bg-secondary text-muted-foreground">
                              Hard-sealed
                            </span>
                          ) : (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void handleToggleBoardVisibility(board)}
                              className={`px-3 py-1 rounded-[10px] text-xs font-mono transition-colors cursor-pointer disabled:opacity-50 ${
                                isPublic
                                  ? "bg-secondary text-foreground hover:bg-card"
                                  : "bg-[var(--brand-soft)] text-[var(--brand)] hover:opacity-90"
                              }`}
                            >
                              {isBusy
                                ? "Updating..."
                                : isPublic
                                ? "Make Private"
                                : "Make Public"}
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>

              {/* Section 6: Account & Archive Hygiene */}
              <section aria-labelledby="settings-account" className="space-y-6">
                <div className="pb-2 border-b border-border">
                  <h2
                    id="settings-account"
                    className="font-serif-editorial text-2xl font-bold text-foreground"
                  >
                    Account &amp; Archive Hygiene
                  </h2>
                </div>

                <form onSubmit={handleSaveProfile} className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <label className="space-y-1.5">
                    <span className="text-xs font-medium text-foreground block">
                      Display Name
                    </span>
                    <input
                      type="text"
                      value={displayName}
                      onChange={(e) => setDisplayName(e.target.value)}
                      placeholder="Your display name"
                      className="w-full px-3.5 py-2.5 rounded-xl bg-secondary text-sm text-foreground focus:outline-none focus:bg-card focus:ring-2 focus:ring-[var(--brand)]"
                    />
                  </label>

                  <label className="space-y-1.5">
                    <span className="text-xs font-medium text-foreground block">
                      Custom Domain
                    </span>
                    <input
                      type="text"
                      value={customDomain}
                      onChange={(e) => setCustomDomain(e.target.value)}
                      placeholder="archive.example.com"
                      className="w-full px-3.5 py-2.5 rounded-xl bg-secondary text-sm font-mono text-foreground focus:outline-none focus:bg-card focus:ring-2 focus:ring-[var(--brand)]"
                    />
                  </label>

                  <div className="sm:col-span-2 flex flex-wrap items-center justify-between gap-3">
                    <div className="text-xs font-mono text-[var(--brand)]">
                      {profileNotice || ""}
                    </div>
                    <button
                      type="submit"
                      disabled={savingProfile}
                      className="px-4 py-2 rounded-[12px] text-xs font-mono bg-[var(--brand)] text-[var(--brand-foreground)] hover:opacity-90 transition-opacity cursor-pointer disabled:opacity-50"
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
                      <div className="text-xs font-medium text-foreground">
                        Archive Hygiene
                      </div>
                      <div className="text-xs font-mono tabular-nums text-muted-foreground">
                        {hygiene.placesMissingCoords} of {hygiene.placesTotal} places unmapped ·{" "}
                        {hygiene.missingImages} of {hygiene.totalSaves} saves missing photos
                      </div>
                      {geocodeNotice && (
                        <div className="text-xs font-mono text-[var(--brand)]">
                          {geocodeNotice}
                        </div>
                      )}
                    </div>
                    {hygiene.placesMissingCoords > 0 && (
                      <button
                        type="button"
                        disabled={isGeocoding}
                        onClick={() => void handleGeocodePlaces()}
                        className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-[12px] text-xs font-mono bg-[var(--brand-soft)] text-[var(--brand)] hover:opacity-90 transition-opacity cursor-pointer disabled:opacity-50"
                      >
                        <RefreshCw
                          className={`w-3 h-3 ${isGeocoding ? "animate-spin" : ""}`}
                        />
                        <span>
                          {isGeocoding
                            ? "Geocoding..."
                            : `Geocode Places (${Math.min(15, hygiene.placesMissingCoords)})`}
                        </span>
                      </button>
                    )}
                  </div>
                )}

                <div className="pt-4 border-t border-border/60 flex flex-wrap items-center justify-end gap-3">
                  <button
                    type="button"
                    onClick={() => void handleLogout()}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-[12px] text-xs font-mono bg-secondary text-destructive hover:opacity-90 transition-opacity cursor-pointer"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    <span>Log Out</span>
                  </button>
                </div>
              </section>
            </>
          )}
        </main>

        <ClipperModal isOpen={isClipperOpen} onClose={() => setIsClipperOpen(false)} />
      </div>
    </CurioAppShell>
  );
}
