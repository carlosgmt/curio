"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  Calendar,
  Check,
  Disc3,
  ExternalLink,
  Loader2,
  Music2,
  RefreshCw,
  Sparkles,
  X,
} from "lucide-react";
import { compilePastelPebble, generateFourierPebble } from "@/aspect/core-math";
import { TonalBarChart } from "@/aspect/react";
import { apiFetch } from "@/lib/apiClient";
import { CurioLogo } from "@/components/layout/CurioLogo";
import { useResolvedPolarity } from "@/lib/theme/useResolvedPolarity";

const ALBUM_STAGE_SEEDS = ["#C88E3E", "#235161", "#38503B"] as const;

type PeriodKey = "4w" | "6m" | "all";
type ActiveTab = "digest" | "discovery" | "concerts";

interface GenreItem {
  genre: string;
  weight: number;
}

interface ArtistItem {
  name: string;
  genres?: string[];
  tier?: string;
  sources?: string[];
  weight?: number;
}

interface AlbumItem {
  title: string;
  artist: string;
  year?: number | null;
  genres?: string[];
  weight?: number;
}

interface TrackItem {
  title: string;
  artist: string;
  album?: string | null;
  year?: number | null;
  genres?: string[];
  weight?: number;
}

interface PlaylistItem {
  name: string;
  platform?: string;
  track_count?: number;
  sample_artists?: string[];
}

interface PeriodBucket {
  top_genres?: GenreItem[];
  top_artists?: ArtistItem[];
  top_albums?: AlbumItem[];
  top_tracks?: TrackItem[];
  top_playlists?: PlaylistItem[];
}

interface DiscoveryPick {
  id: string;
  kind: string;
  artist_name: string;
  title: string;
  release_date?: string | null;
  genres?: string[];
  reason?: string;
  source?: string;
  url?: string | null;
  status: "new" | "saved" | "dismissed";
  curioItemId?: string | null;
}

interface ConcertItem {
  id: string;
  artist_name: string;
  title: string;
  venue: string;
  city: string;
  country: string;
  event_date: string;
  url?: string | null;
  source?: string;
  status: "new" | "interested" | "going" | "dismissed";
}

interface ConnectorStatus {
  status: string;
  lastSyncedAt?: string | null;
  lastError?: string | null;
}

interface MusicDigestApiResponse {
  success: boolean;
  connectorStatus?: ConnectorStatus;
  updatedAt?: string | null;
  lastSyncedAt?: string | null;
  boardSlug?: string;
  periods?: Record<string, PeriodBucket>;
  discoveryPicks?: DiscoveryPick[];
  concerts?: ConcertItem[];
  sourcesStatus?: Record<string, unknown>;
}

const PERIOD_LABELS: Record<PeriodKey, string> = {
  "4w": "4 Weeks",
  "6m": "6 Months",
  all: "All Time",
};

function formatDateDisplay(raw?: string | null): string {
  if (!raw) return "Never";
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return raw;
  return d.toLocaleDateString("en-CH", {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

function formatKindLabel(kind: string): string {
  if (kind === "new_release") return "New release";
  if (kind === "similar_artist") return "Similar artist";
  if (kind === "recommended_track") return "Track pick";
  if (kind === "editorial_pick") return "Editorial pick";
  return kind.replace(/_/g, " ");
}

export function MusicDigestView() {
  const [data, setData] = useState<MusicDigestApiResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [unauthenticated, setUnauthenticated] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [tab, setTab] = useState<ActiveTab>("digest");
  const [period, setPeriod] = useState<PeriodKey>("4w");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [showDismissed, setShowDismissed] = useState(false);

  const loadDigest = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await apiFetch("/api/v1/sync/music-digest");
      if (res.status === 401) {
        setUnauthenticated(true);
        setData(null);
        return;
      }
      const json = (await res.json().catch(() => null)) as
        | (MusicDigestApiResponse & { error?: string })
        | null;
      if (!res.ok || !json) {
        setErrorMsg(json?.error || "Could not load music digest.");
        return;
      }
      setUnauthenticated(false);
      setData(json);
    } catch {
      setErrorMsg("Network error loading music digest.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadDigest();
  }, [loadDigest]);

  const handlePatchDiscovery = async (
    id: string,
    status: "new" | "saved" | "dismissed"
  ) => {
    setBusyId(id);
    try {
      const res = await apiFetch("/api/v1/sync/music-digest", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "discovery_status", id, status }),
      });
      const json = await res.json().catch(() => null);
      if (res.ok && json?.discoveryPicks) {
        setData((prev) =>
          prev ? { ...prev, discoveryPicks: json.discoveryPicks } : prev
        );
      }
    } finally {
      setBusyId(null);
    }
  };

  const handlePatchConcert = async (
    id: string,
    status: "new" | "interested" | "going" | "dismissed"
  ) => {
    setBusyId(id);
    try {
      const res = await apiFetch("/api/v1/sync/music-digest", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "concert_status", id, status }),
      });
      const json = await res.json().catch(() => null);
      if (res.ok && json?.concerts) {
        setData((prev) => (prev ? { ...prev, concerts: json.concerts } : prev));
      }
    } finally {
      setBusyId(null);
    }
  };

  const activePeriodBucket = useMemo<PeriodBucket>(() => {
    const periods = data?.periods ?? {};
    return periods[period] ?? periods["all"] ?? {};
  }, [data, period]);

  const visibleDiscovery = useMemo(() => {
    const picks = data?.discoveryPicks ?? [];
    return showDismissed ? picks : picks.filter((p) => p.status !== "dismissed");
  }, [data, showDismissed]);

  const visibleConcerts = useMemo(() => {
    const concerts = data?.concerts ?? [];
    const filtered = showDismissed
      ? concerts
      : concerts.filter((c) => c.status !== "dismissed");
    return [...filtered].sort((a, b) =>
      (a.event_date || "9999-99-99").localeCompare(b.event_date || "9999-99-99")
    );
  }, [data, showDismissed]);

  const activeDiscoveryCount = (data?.discoveryPicks ?? []).filter(
    (p) => p.status !== "dismissed"
  ).length;
  const activeConcertCount = (data?.concerts ?? []).filter(
    (c) => c.status !== "dismissed"
  ).length;

  const polarity = useResolvedPolarity();
  const isAuthExpired = data?.connectorStatus?.status === "expired";

  return (
    <div className="min-h-screen bg-background text-foreground selection:bg-[var(--brand-soft)] selection:text-foreground">
      <header className="sticky top-0 z-30 border-b border-border bg-background">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <Link
              href="/"
              className="inline-flex items-center gap-1.5 text-xs font-mono text-muted-foreground hover:text-foreground transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand)] rounded"
            >
              <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Archive</span>
            </Link>
            <span className="text-border" aria-hidden="true">
              /
            </span>
            <CurioLogo size={24} />
            <span className="text-sm font-medium text-foreground truncate">
              Music Digest
            </span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <span className="hidden sm:inline text-xs font-mono tabular-nums text-muted-foreground">
              Synced {formatDateDisplay(data?.lastSyncedAt || data?.updatedAt)}
            </span>
            <button
              type="button"
              onClick={() => void loadDigest()}
              disabled={loading}
              className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-mono border border-border bg-card text-foreground hover:border-[var(--brand)]/50 transition-colors duration-150 cursor-pointer disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand)]"
            >
              <RefreshCw
                className={`w-3 h-3 ${loading ? "animate-spin" : ""}`}
                aria-hidden="true"
              />
              <span>Refresh</span>
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-5xl mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-8">
        <section className="space-y-2 pb-6 border-b border-border">
          <div className="flex flex-wrap items-baseline justify-between gap-3">
            <h1 className="font-serif-editorial text-3xl sm:text-4xl font-extrabold tracking-tight text-foreground">
              Personal Music Digest
            </h1>
            <Link
              href="/settings/music"
              className="text-xs font-mono text-muted-foreground hover:text-foreground transition-colors duration-150"
            >
              Connector settings →
            </Link>
          </div>
          <p className="text-sm text-muted-foreground max-w-2xl">
            Clean Spotify and YouTube Music listening profile with kids audio quarantined outside Curio, paired with periodic discovery picks and Zürich / Switzerland live dates.
          </p>
          {isAuthExpired && (
            <p className="text-xs font-mono text-amber-600 dark:text-amber-400 pt-1">
              Attention: one source token expired — re-run music_auth.py in terminal to resume ingestion.
            </p>
          )}
        </section>

        {loading ? (
          <div className="py-16 flex items-center gap-2 text-xs font-mono text-muted-foreground">
            <Loader2 className="w-4 h-4 animate-spin text-[var(--brand)]" />
            <span>Loading music digest...</span>
          </div>
        ) : unauthenticated ? (
          <div className="py-10 border-b border-border flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1">
              <h2 className="font-serif-editorial text-xl font-bold text-foreground">
                Sign in required
              </h2>
              <p className="text-sm text-muted-foreground">
                Sign in from your Curio archive to view your private music digest, discovery queue, and concert tracker.
              </p>
            </div>
            <Link
              href="/"
              className="inline-flex items-center justify-center px-4 py-2 rounded-full text-xs font-mono bg-[var(--brand)] text-[var(--brand-foreground)] shrink-0"
            >
              Open Curio →
            </Link>
          </div>
        ) : errorMsg ? (
          <div className="py-8 border-b border-border text-sm text-destructive">
            {errorMsg}
          </div>
        ) : (
          <>
            <nav
              aria-label="Music sections"
              className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-3"
            >
              <div className="flex flex-wrap items-center gap-2" role="tablist">
                <button
                  type="button"
                  role="tab"
                  aria-selected={tab === "digest"}
                  onClick={() => setTab("digest")}
                  className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-mono transition-colors duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand)] ${
                    tab === "digest"
                      ? "bg-[var(--brand)] text-[var(--brand-foreground)]"
                      : "bg-card text-muted-foreground border border-border hover:text-foreground"
                  }`}
                >
                  <Disc3 className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Taste Digest</span>
                </button>

                <button
                  type="button"
                  role="tab"
                  aria-selected={tab === "discovery"}
                  onClick={() => setTab("discovery")}
                  className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-mono transition-colors duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand)] ${
                    tab === "discovery"
                      ? "bg-[var(--brand)] text-[var(--brand-foreground)]"
                      : "bg-card text-muted-foreground border border-border hover:text-foreground"
                  }`}
                >
                  <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Discovery</span>
                  <span className="tabular-nums opacity-80">
                    {activeDiscoveryCount}
                  </span>
                </button>

                <button
                  type="button"
                  role="tab"
                  aria-selected={tab === "concerts"}
                  onClick={() => setTab("concerts")}
                  className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-mono transition-colors duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand)] ${
                    tab === "concerts"
                      ? "bg-[var(--brand)] text-[var(--brand-foreground)]"
                      : "bg-card text-muted-foreground border border-border hover:text-foreground"
                  }`}
                >
                  <Calendar className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Concerts (Zürich &amp; CH)</span>
                  <span className="tabular-nums opacity-80">
                    {activeConcertCount}
                  </span>
                </button>
              </div>

              {tab === "digest" ? (
                <div className="flex items-center gap-1.5" aria-label="Time period">
                  {(["4w", "6m", "all"] as PeriodKey[]).map((key) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setPeriod(key)}
                      className={`px-2.5 py-1 rounded-full text-xs font-mono transition-colors duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand)] ${
                        period === key
                          ? "bg-[var(--brand-soft)] text-[var(--brand)] border border-[var(--brand)]/40"
                          : "text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      {PERIOD_LABELS[key]}
                    </button>
                  ))}
                </div>
              ) : (
                <label className="inline-flex items-center gap-2 text-xs font-mono text-muted-foreground cursor-pointer">
                  <input
                    type="checkbox"
                    checked={showDismissed}
                    onChange={(e) => setShowDismissed(e.target.checked)}
                    className="rounded border-border"
                  />
                  <span>Show dismissed</span>
                </label>
              )}
            </nav>

            {tab === "digest" && (
              <div className="space-y-10">
                {(activePeriodBucket.top_genres?.length ?? 0) > 0 && (
                  <section className="space-y-4">
                    <h2 className="font-serif-editorial text-xl font-bold text-foreground">
                      Top Genres
                    </h2>
                    <TonalBarChart
                      title="Top Genres"
                      subtitle={PERIOD_LABELS[period]}
                      tone="tint"
                      categories={(activePeriodBucket.top_genres ?? []).slice(0, 6).map((g) => g.genre)}
                      series={[
                        {
                          label: "Weight",
                          values: (activePeriodBucket.top_genres ?? []).slice(0, 6).map((g) => Math.round(g.weight)),
                        },
                      ]}
                      height={176}
                    />
                    <div className="flex flex-wrap gap-2">
                      {(activePeriodBucket.top_genres ?? []).map((g) => (
                        <span
                          key={g.genre}
                          className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-mono bg-secondary text-foreground"
                        >
                          <span>{g.genre}</span>
                          <span className="text-muted-foreground tabular-nums">
                            {Math.round(g.weight)}
                          </span>
                        </span>
                      ))}
                    </div>
                  </section>
                )}

                <div className="grid grid-cols-1 lg:grid-cols-2 gap-10">
                  <section className="space-y-3">
                    <div className="flex items-baseline justify-between border-b border-border pb-2">
                      <h2 className="font-serif-editorial text-xl font-bold text-foreground">
                        Top Artists
                      </h2>
                      <span className="text-xs font-mono tabular-nums text-muted-foreground">
                        {(activePeriodBucket.top_artists ?? []).length}
                      </span>
                    </div>
                    {(activePeriodBucket.top_artists?.length ?? 0) === 0 ? (
                      <p className="text-sm text-muted-foreground py-4">
                        No clean artist plays recorded for this window yet.
                      </p>
                    ) : (
                      <ol className="divide-y divide-border border-b border-border">
                        {(activePeriodBucket.top_artists ?? [])
                          .slice(0, 50)
                          .map((artist, idx) => (
                            <li
                              key={`${artist.name}-${idx}`}
                              className="py-2.5 flex items-baseline justify-between gap-3"
                            >
                              <div className="min-w-0">
                                <div className="flex items-baseline gap-2.5">
                                  <span className="text-xs font-mono tabular-nums text-muted-foreground w-5 shrink-0">
                                    {idx + 1}.
                                  </span>
                                  <span className="text-sm font-medium text-foreground truncate">
                                    {artist.name}
                                  </span>
                                </div>
                                {(artist.genres?.length ?? 0) > 0 && (
                                  <p className="text-xs text-muted-foreground pl-7 truncate">
                                    {(artist.genres ?? []).slice(0, 3).join(" · ")}
                                  </p>
                                )}
                              </div>
                              <div className="flex items-center gap-2 shrink-0 text-xs font-mono text-muted-foreground">
                                {(artist.sources ?? []).length > 0 && (
                                  <span>{(artist.sources ?? []).join("+")}</span>
                                )}
                                {artist.tier && <span>· {artist.tier}</span>}
                              </div>
                            </li>
                          ))}
                      </ol>
                    )}
                  </section>

                  <section className="space-y-3">
                    <div className="flex items-baseline justify-between border-b border-border pb-2">
                      <h2 className="font-serif-editorial text-xl font-bold text-foreground">
                        Top Albums
                      </h2>
                      <span className="text-xs font-mono tabular-nums text-muted-foreground">
                        {(activePeriodBucket.top_albums ?? []).length}
                      </span>
                    </div>
                    {(activePeriodBucket.top_albums?.length ?? 0) === 0 ? (
                      <p className="text-sm text-muted-foreground py-4">
                        No clean album listening aggregated for this window yet.
                      </p>
                    ) : (
                      <div className="space-y-4">
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                          {(activePeriodBucket.top_albums ?? []).slice(0, 3).map((album, idx) => {
                            const pebble = generateFourierPebble({
                              seed: `${album.title}|${album.artist}|${idx}`,
                              cx: 70,
                              cy: 48,
                              rx: 44,
                              ry: 38,
                            }).path;
                            const fill = compilePastelPebble(
                              ALBUM_STAGE_SEEDS[idx % ALBUM_STAGE_SEEDS.length],
                              polarity
                            );
                            return (
                              <div
                                key={`featured-${album.title}-${album.artist}-${idx}`}
                                className="rounded-xl bg-card p-3 flex flex-col justify-between gap-2"
                              >
                                <div className="relative h-24 flex items-center justify-center">
                                  <svg viewBox="0 0 140 96" className="w-full h-full" aria-hidden="true">
                                    <path d={pebble} fill={fill} stroke="none" />
                                    <circle cx="80" cy="48" r="24" fill="var(--sys-ink)" />
                                    <circle cx="80" cy="48" r="8" fill="var(--p-300, #C6B28B)" />
                                    <circle cx="80" cy="48" r="2.2" fill="var(--sys-ground)" />
                                    <rect
                                      x="30"
                                      y="22"
                                      width="46"
                                      height="52"
                                      rx="3"
                                      fill="var(--sys-ground)"
                                      stroke="var(--sys-hairline)"
                                      strokeWidth="1"
                                    />
                                    <text
                                      x="53"
                                      y="52"
                                      textAnchor="middle"
                                      fill="var(--sys-ink)"
                                      fontSize="12"
                                      fontWeight="700"
                                      fontFamily="JetBrains Mono, monospace"
                                    >
                                      0{idx + 1}
                                    </text>
                                  </svg>
                                </div>
                                <div className="min-w-0">
                                  <div className="text-sm font-bold text-foreground truncate">
                                    {album.title}
                                  </div>
                                  <div className="text-xs text-muted-foreground truncate">
                                    {album.artist}
                                    {album.year ? ` · ${album.year}` : ""}
                                  </div>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                        {(activePeriodBucket.top_albums ?? []).length > 3 && (
                          <ol className="divide-y divide-border border-b border-border">
                            {(activePeriodBucket.top_albums ?? [])
                              .slice(3, 30)
                              .map((album, idx) => (
                                <li
                                  key={`${album.title}-${album.artist}-${idx + 3}`}
                                  className="py-2.5 flex items-baseline justify-between gap-3"
                                >
                                  <div className="min-w-0">
                                    <div className="flex items-baseline gap-2.5">
                                      <span className="text-xs font-mono tabular-nums text-muted-foreground w-5 shrink-0">
                                        {idx + 4}.
                                      </span>
                                      <span className="text-sm font-medium text-foreground truncate">
                                        {album.title}
                                      </span>
                                    </div>
                                    <p className="text-xs text-muted-foreground pl-7 truncate">
                                      {album.artist}
                                    </p>
                                  </div>
                                  {album.year && (
                                    <span className="text-xs font-mono tabular-nums text-muted-foreground shrink-0">
                                      {album.year}
                                    </span>
                                  )}
                                </li>
                              ))}
                          </ol>
                        )}
                      </div>
                    )}
                  </section>

                  <section className="space-y-3">
                    <div className="flex items-baseline justify-between border-b border-border pb-2">
                      <h2 className="font-serif-editorial text-xl font-bold text-foreground">
                        Top Tracks
                      </h2>
                      <span className="text-xs font-mono tabular-nums text-muted-foreground">
                        {(activePeriodBucket.top_tracks ?? []).length}
                      </span>
                    </div>
                    {(activePeriodBucket.top_tracks?.length ?? 0) === 0 ? (
                      <p className="text-sm text-muted-foreground py-4">
                        No clean tracks recorded for this period yet.
                      </p>
                    ) : (
                      <ol className="divide-y divide-border border-b border-border">
                        {(activePeriodBucket.top_tracks ?? [])
                          .slice(0, 50)
                          .map((track, idx) => (
                            <li
                              key={`${track.title}-${track.artist}-${idx}`}
                              className="py-2.5 flex items-baseline justify-between gap-3"
                            >
                              <div className="min-w-0">
                                <div className="flex items-baseline gap-2.5">
                                  <span className="text-xs font-mono tabular-nums text-muted-foreground w-5 shrink-0">
                                    {idx + 1}.
                                  </span>
                                  <span className="text-sm font-medium text-foreground truncate">
                                    {track.title}
                                  </span>
                                </div>
                                <p className="text-xs text-muted-foreground pl-7 truncate">
                                  {track.artist}
                                  {track.album ? ` · ${track.album}` : ""}
                                </p>
                              </div>
                              {track.year && (
                                <span className="text-xs font-mono tabular-nums text-muted-foreground shrink-0">
                                  {track.year}
                                </span>
                              )}
                            </li>
                          ))}
                      </ol>
                    )}
                  </section>

                  <section className="space-y-3">
                    <div className="flex items-baseline justify-between border-b border-border pb-2">
                      <h2 className="font-serif-editorial text-xl font-bold text-foreground">
                        Clean Playlists
                      </h2>
                      <span className="text-xs font-mono tabular-nums text-muted-foreground">
                        {(activePeriodBucket.top_playlists ?? []).length}
                      </span>
                    </div>
                    {(activePeriodBucket.top_playlists?.length ?? 0) === 0 ? (
                      <p className="text-sm text-muted-foreground py-4">
                        No non-kids playlists synced yet.
                      </p>
                    ) : (
                      <ul className="divide-y divide-border border-b border-border">
                        {(activePeriodBucket.top_playlists ?? [])
                          .slice(0, 30)
                          .map((pl, idx) => (
                            <li
                              key={`${pl.name}-${idx}`}
                              className="py-2.5 flex items-baseline justify-between gap-3"
                            >
                              <div className="min-w-0">
                                <p className="text-sm font-medium text-foreground truncate">
                                  {pl.name}
                                </p>
                                {(pl.sample_artists?.length ?? 0) > 0 && (
                                  <p className="text-xs text-muted-foreground truncate">
                                    {(pl.sample_artists ?? []).slice(0, 4).join(", ")}
                                  </p>
                                )}
                              </div>
                              <div className="text-xs font-mono tabular-nums text-muted-foreground shrink-0">
                                {pl.platform ? `${pl.platform} · ` : ""}
                                {pl.track_count ?? 0} tracks
                              </div>
                            </li>
                          ))}
                      </ul>
                    )}
                  </section>
                </div>
              </div>
            )}

            {tab === "discovery" && (
              <section className="space-y-4">
                <div className="flex items-baseline justify-between border-b border-border pb-2">
                  <h2 className="font-serif-editorial text-2xl font-bold text-foreground">
                    Discovery Queue
                  </h2>
                  <span className="text-xs font-mono tabular-nums text-muted-foreground">
                    {visibleDiscovery.length} shown
                  </span>
                </div>

                {visibleDiscovery.length === 0 ? (
                  <div className="py-10 text-sm text-muted-foreground flex items-center gap-2">
                    <Music2 className="w-4 h-4" aria-hidden="true" />
                    <span>
                      No active discovery picks right now. The daily pipeline refreshes ListenBrainz, Spotify artist releases, and MusicBrainz recommendations.
                    </span>
                  </div>
                ) : (
                  <ul className="divide-y divide-border border-b border-border">
                    {visibleDiscovery.map((pick) => {
                      const isBusy = busyId === pick.id;
                      const isSaved = pick.status === "saved";
                      return (
                        <li
                          key={pick.id}
                          className="py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                        >
                          <div className="min-w-0 space-y-1">
                            <div className="flex flex-wrap items-baseline gap-2">
                              <span className="text-sm font-medium text-foreground">
                                {pick.title}
                              </span>
                              <span className="text-xs text-muted-foreground">
                                by {pick.artist_name}
                              </span>
                              <span className="text-xs font-mono text-muted-foreground">
                                · {formatKindLabel(pick.kind)}
                              </span>
                              {pick.release_date && (
                                <span className="text-xs font-mono tabular-nums text-muted-foreground">
                                  · {pick.release_date}
                                </span>
                              )}
                            </div>
                            {pick.reason && (
                              <p className="text-xs text-muted-foreground">
                                {pick.reason}
                              </p>
                            )}
                            <div className="flex flex-wrap items-center gap-3 text-xs font-mono text-muted-foreground">
                              {pick.source && <span>Source: {pick.source}</span>}
                              {(pick.genres?.length ?? 0) > 0 && (
                                <span>
                                  · {(pick.genres ?? []).slice(0, 3).join(", ")}
                                </span>
                              )}
                              {pick.url && (
                                <a
                                  href={pick.url}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="inline-flex items-center gap-1 text-[var(--brand)] hover:underline"
                                >
                                  <span>Read source</span>
                                  <ExternalLink className="w-3 h-3" aria-hidden="true" />
                                </a>
                              )}
                              <a
                                href={`https://open.spotify.com/search/${encodeURIComponent(
                                  `${pick.artist_name} ${pick.title}`.trim()
                                )}`}
                                target="_blank"
                                rel="noreferrer"
                                className="inline-flex items-center gap-1 text-foreground/80 hover:text-foreground hover:underline"
                              >
                                <span>Spotify</span>
                                <ExternalLink className="w-3 h-3" aria-hidden="true" />
                              </a>
                            </div>
                          </div>

                          <div className="flex items-center gap-2 shrink-0">
                            <button
                              type="button"
                              disabled={isBusy || isSaved}
                              onClick={() => void handlePatchDiscovery(pick.id, "saved")}
                              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-mono transition-colors duration-150 cursor-pointer disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand)] ${
                                isSaved
                                  ? "bg-[var(--brand-soft)] text-[var(--brand)] border border-[var(--brand)]/40"
                                  : "bg-[var(--brand)] text-[var(--brand-foreground)] hover:opacity-90"
                              }`}
                            >
                              <Check className="w-3 h-3" aria-hidden="true" />
                              <span>{isSaved ? "Saved" : "Save to Curio"}</span>
                            </button>

                            {pick.status !== "dismissed" ? (
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() =>
                                  void handlePatchDiscovery(pick.id, "dismissed")
                                }
                                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full text-xs font-mono border border-border bg-card text-muted-foreground hover:text-foreground transition-colors duration-150 cursor-pointer disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand)]"
                              >
                                <X className="w-3 h-3" aria-hidden="true" />
                                <span>Dismiss</span>
                              </button>
                            ) : (
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() =>
                                  void handlePatchDiscovery(pick.id, "new")
                                }
                                className="px-3 py-1.5 rounded-full text-xs font-mono border border-border bg-card text-foreground cursor-pointer disabled:opacity-50"
                              >
                                Restore
                              </button>
                            )}
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </section>
            )}

            {tab === "concerts" && (
              <section className="space-y-4">
                <div className="flex items-baseline justify-between border-b border-border pb-2">
                  <h2 className="font-serif-editorial text-2xl font-bold text-foreground">
                    Upcoming Shows in Zürich &amp; Switzerland
                  </h2>
                  <span className="text-xs font-mono tabular-nums text-muted-foreground">
                    {visibleConcerts.length} events
                  </span>
                </div>

                {visibleConcerts.length === 0 ? (
                  <p className="py-10 text-sm text-muted-foreground">
                    No matching upcoming Swiss shows found yet for your clean top artists and discovery picks.
                  </p>
                ) : (
                  <ul className="divide-y divide-border border-b border-border">
                    {visibleConcerts.map((concert) => {
                      const isBusy = busyId === concert.id;
                      return (
                        <li
                          key={concert.id}
                          className="py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                        >
                          <div className="min-w-0 space-y-1">
                            <div className="flex flex-wrap items-baseline gap-2.5">
                              <span className="text-xs font-mono tabular-nums text-[var(--brand)]">
                                {concert.event_date || "TBA"}
                              </span>
                              <span className="text-sm font-medium text-foreground">
                                {concert.artist_name}
                              </span>
                              {concert.title && concert.title !== concert.artist_name && (
                                <span className="text-xs text-muted-foreground">
                                  — {concert.title}
                                </span>
                              )}
                            </div>
                            <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                              <span>
                                {[concert.venue, concert.city, concert.country]
                                  .filter(Boolean)
                                  .join(" · ")}
                              </span>
                              {concert.source && (
                                <span className="text-xs font-mono">
                                  ({concert.source})
                                </span>
                              )}
                              {concert.url && (
                                <a
                                  href={concert.url}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="inline-flex items-center gap-1 text-xs font-mono text-[var(--brand)] hover:underline"
                                >
                                  <span>Tickets</span>
                                  <ExternalLink className="w-3 h-3" aria-hidden="true" />
                                </a>
                              )}
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                            {(["interested", "going"] as const).map((st) => {
                              const active = concert.status === st;
                              return (
                                <button
                                  key={st}
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() =>
                                    void handlePatchConcert(
                                      concert.id,
                                      active ? "new" : st
                                    )
                                  }
                                  className={`px-3 py-1.5 rounded-full text-xs font-mono transition-colors duration-150 cursor-pointer disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand)] ${
                                    active
                                      ? "bg-[var(--brand)] text-[var(--brand-foreground)]"
                                      : "border border-border bg-card text-foreground hover:border-[var(--brand)]/50"
                                  }`}
                                >
                                  {st === "interested" ? "Interested" : "Going"}
                                </button>
                              );
                            })}
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() =>
                                void handlePatchConcert(
                                  concert.id,
                                  concert.status === "dismissed" ? "new" : "dismissed"
                                )
                              }
                              className="px-3 py-1.5 rounded-full text-xs font-mono border border-border bg-card text-muted-foreground hover:text-foreground transition-colors duration-150 cursor-pointer disabled:opacity-50"
                            >
                              {concert.status === "dismissed" ? "Restore" : "Dismiss"}
                            </button>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </section>
            )}
          </>
        )}
      </main>
    </div>
  );
}
