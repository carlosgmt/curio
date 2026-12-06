"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  Check,
  Copy,
  Loader2,
  RefreshCw,
} from "lucide-react";
import { apiFetch } from "@/lib/apiClient";
import { CurioLogo } from "@/components/layout/CurioLogo";

interface SourceTelemetry {
  status?: string;
  configured?: boolean;
  recent_inserted?: number;
  history_inserted?: number;
  total_listens_archived?: number;
  playlists?: number;
  saved_tracks?: number;
  followed_artists?: number;
  library_artists?: number;
  picks_count?: number;
  events_count?: number;
  providers?: Record<string, boolean>;
  error?: string;
  updated_at?: string;
}

interface LocalArchiveStats {
  raw_listens?: number;
  raw_playlists?: number;
  clean_artists?: number;
  clean_tracks?: number;
}

interface QuarantinedCounts {
  playlists?: number;
  artists?: number;
  tracks?: number;
}

interface MusicDigestStatusResponse {
  success: boolean;
  lastSyncedAt?: string | null;
  updatedAt?: string | null;
  boardSlug?: string;
  sourcesStatus?: {
    spotify?: SourceTelemetry;
    youtube_music?: SourceTelemetry;
    discovery?: SourceTelemetry;
    concerts?: SourceTelemetry;
    quarantined_counts?: QuarantinedCounts;
    local_archive?: LocalArchiveStats;
  };
}

const COMMANDS = {
  onboard: "~/Git/mini/scripts/music/onboard_music.sh",
  ytm: "~/Utilities/venvs/music/bin/python ~/Git/mini/scripts/music/music_auth.py ytmusic",
  lastfm: "python3 ~/Utilities/Scripts/secret_helper.py set LASTFM_API_KEY --scope music",
  ticketmaster: "python3 ~/Utilities/Scripts/secret_helper.py set TICKETMASTER_API_KEY --scope music",
  allowExample:
    '~/Utilities/venvs/music/bin/python ~/Git/mini/scripts/music_pipeline.py allow artist "<Artist Name>"',
} as const;

function formatTimestamp(raw?: string | null): string {
  if (!raw) return "Never";
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return raw;
  return d.toLocaleString("en-CH", {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function statusMeta(st?: SourceTelemetry): {
  label: string;
  dotClass: string;
} {
  const s = st?.status ?? "unconfigured";
  if (s === "expired") {
    return { label: "Auth Expired", dotClass: "bg-amber-500" };
  }
  if (s === "error") {
    return { label: "Error", dotClass: "bg-destructive" };
  }
  if (st?.configured || s === "ok") {
    return { label: "Connected", dotClass: "bg-[var(--brand)]" };
  }
  return { label: "Not Configured", dotClass: "bg-muted-foreground/40" };
}

export function MusicConnectorsSettingsView() {
  const [data, setData] = useState<MusicDigestStatusResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [unauthenticated, setUnauthenticated] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const loadStatus = useCallback(async () => {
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
        | (MusicDigestStatusResponse & { error?: string })
        | null;
      if (!res.ok || !json) {
        setErrorMsg(json?.error || "Failed to load music connector telemetry.");
        return;
      }
      setUnauthenticated(false);
      setData(json);
    } catch {
      setErrorMsg("Network error loading music connectors.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadStatus();
  }, [loadStatus]);

  const handleCopy = async (id: string, cmd: string) => {
    try {
      await navigator.clipboard.writeText(cmd);
      setCopiedId(id);
      setTimeout(() => {
        setCopiedId((prev) => (prev === id ? null : prev));
      }, 1800);
    } catch {
      // Clipboard unavailable in insecure context
    }
  };

  const ss = data?.sourcesStatus ?? {};
  const spotify = ss.spotify;
  const ytm = ss.youtube_music;
  const discovery = ss.discovery;
  const concerts = ss.concerts;
  const archive = ss.local_archive ?? {};
  const quarantined = ss.quarantined_counts ?? {};

  const connectors = [
    {
      id: "spotify",
      name: "Spotify Web API (Read-Only)",
      description:
        "Fetches top artists & tracks (4w/6m/all), recent plays, up to 1,000 liked tracks, 500 followed artists, and full paginated playlists into the local archive.",
      telemetry: spotify,
      metrics: [
        `Archived plays: ${spotify?.total_listens_archived ?? 0}`,
        `Playlists: ${spotify?.playlists ?? 0}`,
        `Liked tracks: ${spotify?.saved_tracks ?? 0}`,
        `Followed artists: ${spotify?.followed_artists ?? 0}`,
      ],
      commandId: "onboard",
      commandLabel: "Run onboarding / re-auth script",
      command: COMMANDS.onboard,
    },
    {
      id: "youtube_music",
      name: "YouTube Music (Browser Auth)",
      description:
        "Reads play history, liked songs, library tracks, artists, and playlists via host-only ytmusicapi headers while excluding YouTube Music links from external discovery.",
      telemetry: ytm,
      metrics: [
        `Archived plays: ${ytm?.total_listens_archived ?? 0}`,
        `Playlists: ${ytm?.playlists ?? 0}`,
        `Saved tracks: ${ytm?.saved_tracks ?? 0}`,
        `Artists: ${ytm?.library_artists ?? 0}`,
      ],
      commandId: "ytm",
      commandLabel: "Connect YT Music headers in terminal",
      command: COMMANDS.ytm,
    },
    {
      id: "discovery",
      name: "Music Discovery Feeds",
      description:
        "Combines ListenBrainz fresh releases & radio, Spotify per-artist releases, weekly editorial search (Pitchfork, Stereogum, Rockdelux, AllMusic, Bandcamp), and optional Last.fm.",
      telemetry: discovery,
      metrics: [
        `Active picks: ${discovery?.picks_count ?? 0}`,
        `Editorial Tavily: ${discovery?.providers?.editorial_tavily ? "Active" : "Off"}`,
        `ListenBrainz: ${discovery?.providers?.listenbrainz === false ? "Off" : "Active"}`,
        `Last.fm: ${discovery?.providers?.lastfm ? "Active" : "Optional"}`,
      ],
      commandId: "lastfm",
      commandLabel: "Optional: add Last.fm API key",
      command: COMMANDS.lastfm,
    },
    {
      id: "concerts",
      name: "Concert Monitor (Zürich & Switzerland)",
      description:
        "Matches upcoming Swiss dates against clean artists & discovery picks via MusicBrainz Events, weekly Zürich venue Tavily sweeps, and optional Ticketmaster CH (no push alerts).",
      telemetry: concerts,
      metrics: [
        `Matched events: ${concerts?.events_count ?? 0}`,
        `MusicBrainz: ${concerts?.providers?.musicbrainz === false ? "Off" : "Active"}`,
        `Zürich Venues: ${concerts?.providers?.tavily_zurich ? "Active" : "Off"}`,
        `Ticketmaster CH: ${concerts?.providers?.ticketmaster_ch ? "Active" : "Optional"}`,
      ],
      commandId: "ticketmaster",
      commandLabel: "Optional: add Ticketmaster CH key",
      command: COMMANDS.ticketmaster,
    },
  ];

  return (
    <div className="min-h-screen bg-background text-foreground selection:bg-[var(--brand-soft)] selection:text-foreground">
      <header className="sticky top-0 z-30 border-b border-border bg-background/95 backdrop-blur-sm">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <Link
              href="/settings"
              className="inline-flex items-center gap-1.5 text-xs font-mono text-muted-foreground hover:text-foreground transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand)] rounded"
            >
              <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Settings</span>
            </Link>
            <span className="text-border" aria-hidden="true">
              /
            </span>
            <CurioLogo size={24} />
            <span className="text-sm font-medium text-foreground truncate">
              Music Connectors
            </span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <Link
              href="/music"
              className="px-3 py-1 rounded-full text-xs font-mono border border-border bg-card text-foreground hover:border-[var(--brand)]/50 transition-colors duration-150"
            >
              Music Digest →
            </Link>
            <button
              type="button"
              onClick={() => void loadStatus()}
              disabled={loading}
              className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-mono border border-border bg-card text-foreground hover:border-[var(--brand)]/50 transition-colors duration-150 cursor-pointer disabled:opacity-50"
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

      <main className="max-w-4xl mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-10">
        <section className="space-y-2 pb-6 border-b border-border">
          <h1 className="font-serif-editorial text-3xl sm:text-4xl font-normal tracking-tight text-foreground">
            Music Data Connectors
          </h1>
          <p className="text-sm text-muted-foreground max-w-2xl">
            Host-isolated ingestion sources feeding your single private Music Digest board. OAuth tokens and browser headers stay exclusively on the Mac Mini host and never enter the Curio container.
          </p>
          <p className="text-xs font-mono tabular-nums text-muted-foreground">
            Last sync: {formatTimestamp(data?.lastSyncedAt || data?.updatedAt)} · Schedule: Daily 06:15 (LaunchAgent)
          </p>
        </section>

        {loading ? (
          <div className="py-12 flex items-center gap-2 text-xs font-mono text-muted-foreground">
            <Loader2 className="w-4 h-4 animate-spin text-[var(--brand)]" />
            <span>Loading connector telemetry...</span>
          </div>
        ) : unauthenticated ? (
          <div className="py-10 border-b border-border flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1">
              <h2 className="font-serif-editorial text-xl text-foreground">
                Sign in required
              </h2>
              <p className="text-sm text-muted-foreground">
                Sign in from your Curio archive to view your music data-collection connectors.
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
            <section className="space-y-3">
              <div className="flex items-baseline justify-between border-b border-border pb-2">
                <h2 className="font-serif-editorial text-2xl font-normal text-foreground">
                  Local Staging Archive &amp; Quarantine
                </h2>
                <span className="text-xs font-mono text-muted-foreground">
                  Board: {data?.boardSlug || "music-digest"}
                </span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 py-3 border-b border-border">
                <div>
                  <div className="text-lg font-mono tabular-nums text-foreground">
                    {archive.raw_listens ?? spotify?.total_listens_archived ?? 0}
                  </div>
                  <div className="text-xs text-muted-foreground">
                    Archived plays
                  </div>
                </div>
                <div>
                  <div className="text-lg font-mono tabular-nums text-foreground">
                    {archive.raw_playlists ?? spotify?.playlists ?? 0}
                  </div>
                  <div className="text-xs text-muted-foreground">
                    Synced playlists
                  </div>
                </div>
                <div>
                  <div className="text-lg font-mono tabular-nums text-foreground">
                    {archive.clean_artists ?? 0} / {archive.clean_tracks ?? 0}
                  </div>
                  <div className="text-xs text-muted-foreground">
                    Clean artists / tracks
                  </div>
                </div>
                <div>
                  <div className="text-lg font-mono tabular-nums text-foreground">
                    {quarantined.playlists ?? 0}p · {quarantined.artists ?? 0}a · {quarantined.tracks ?? 0}t
                  </div>
                  <div className="text-xs text-muted-foreground">
                    Quarantined kids items
                  </div>
                </div>
              </div>
            </section>

            <section className="space-y-3">
              <div className="pb-2 border-b border-border">
                <h2 className="font-serif-editorial text-2xl font-normal text-foreground">
                  Collection Sources
                </h2>
              </div>
              <div className="divide-y divide-border border-b border-border">
                {connectors.map((c) => {
                  const st = statusMeta(c.telemetry);
                  const isCopied = copiedId === c.id;
                  return (
                    <div key={c.id} className="py-5 space-y-3">
                      <div className="flex flex-wrap items-baseline justify-between gap-3">
                        <div className="flex items-center gap-2.5">
                          <span
                            className={`w-2 h-2 rounded-full shrink-0 ${st.dotClass}`}
                            aria-hidden="true"
                          />
                          <h3 className="text-base font-medium text-foreground">
                            {c.name}
                          </h3>
                          <span className="text-xs font-mono text-muted-foreground">
                            · {st.label}
                          </span>
                        </div>
                        {c.telemetry?.error && (
                          <span className="text-xs font-mono text-destructive">
                            {c.telemetry.error}
                          </span>
                        )}
                      </div>

                      <p className="text-sm text-muted-foreground">
                        {c.description}
                      </p>

                      <div className="flex flex-wrap gap-x-5 gap-y-1 text-xs font-mono tabular-nums text-muted-foreground">
                        {c.metrics.map((m) => (
                          <span key={m}>{m}</span>
                        ))}
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                        <code className="text-xs font-mono text-foreground/90 bg-muted/40 px-2.5 py-1 rounded">
                          {c.command}
                        </code>
                        <button
                          type="button"
                          onClick={() => void handleCopy(c.id, c.command)}
                          className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-mono border border-border bg-card text-muted-foreground hover:text-foreground transition-colors duration-150 cursor-pointer shrink-0"
                        >
                          {isCopied ? (
                            <>
                              <Check className="w-3 h-3 text-[var(--brand)]" />
                              <span>Copied</span>
                            </>
                          ) : (
                            <>
                              <Copy className="w-3 h-3" />
                              <span>{c.commandLabel}</span>
                            </>
                          )}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>

            <section className="space-y-2 pb-4 border-b border-border">
              <h2 className="font-serif-editorial text-xl font-normal text-foreground">
                Manual Kids Quarantine Overrides
              </h2>
              <p className="text-sm text-muted-foreground">
                Quarantined kids songs never leave the Mac Mini staging database. Allow or block an artist, track, or playlist anytime via terminal:
              </p>
              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <code className="text-xs font-mono text-foreground/90 bg-muted/40 px-2.5 py-1 rounded">
                  {COMMANDS.allowExample}
                </code>
                <button
                  type="button"
                  onClick={() => void handleCopy("override", COMMANDS.allowExample)}
                  className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-mono border border-border bg-card text-muted-foreground hover:text-foreground transition-colors duration-150 cursor-pointer shrink-0"
                >
                  {copiedId === "override" ? (
                    <>
                      <Check className="w-3 h-3 text-[var(--brand)]" />
                      <span>Copied</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3 h-3" />
                      <span>Copy override command</span>
                    </>
                  )}
                </button>
              </div>
            </section>
          </>
        )}
      </main>
    </div>
  );
}
