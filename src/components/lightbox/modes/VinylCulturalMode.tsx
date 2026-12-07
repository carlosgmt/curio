"use client";

import React, { useEffect, useState } from "react";
import { Disc3, Check, ListMusic, Film, AudioLines } from "lucide-react";
import { apiFetch } from "@/lib/apiClient";
import { getDeterministicClothPalette, resolveSameOriginImageUrl } from "@/lib/press/archetypes";
import type { CulturalModeProps } from "./CinemaCulturalMode";
import { CardFooterWaterfall } from "@/components/cards/CardFooterWaterfall";

interface Track {
  number?: string | number;
  title: string;
  duration?: string;
}

type DetailTab = "album" | "pressing" | "notes";

export interface VinylCulturalModeProps extends CulturalModeProps {
  readOnly?: boolean;
  isOwned?: boolean;
  onVinylUpdated?: (patch: { isOwned: boolean }) => void;
  onQuickLink?: (relationType: "SOUNDTRACK_TO" | "PART_OF") => void;
}

export function VinylCulturalMode({
  save,
  entity,
  primarySource,
  creatorAffiliateTags,
  readOnly = false,
  isOwned = false,
  onVinylUpdated,
  onQuickLink,
}: VinylCulturalModeProps) {
  const data = (typeof entity?.coreStructuredData === "object" && entity?.coreStructuredData) || {};
  const ext = (typeof entity?.extendedAttributes === "object" && entity?.extendedAttributes) || {};

  const initialOwned =
    isOwned || ext.stance === "owned" || Boolean((save as any)?.userCustomValues?.owned);
  const [owned, setOwned] = useState(initialOwned);
  const [savingOwned, setSavingOwned] = useState(false);

  const artist = data.artist || entity?.brandOrCreator || null;
  const recordLabel = data.recordLabel || data.label || null;
  const catalogNumber = data.catalogNumber || data.catalogNo || null;
  const releaseYear = data.releaseYear || data.year || null;
  const formatLabel = data.format || null;
  const bpm = typeof data.bpm === "number" && data.bpm > 0 ? `${Math.round(data.bpm)} BPM` : null;
  const isrc = typeof data.isrc === "string" && data.isrc.trim() ? data.isrc.trim() : null;
  const platform = typeof data.platform === "string" && data.platform.trim() ? data.platform.trim() : null;
  const genres: string[] = Array.isArray(data.genres)
    ? data.genres.map((g: unknown) => String(g || "").trim()).filter(Boolean).slice(0, 3)
    : [];

  const isPlaylist =
    data.musicType === "playlist" || (entity?.typePath || "").toLowerCase().endsWith("/playlist");
  const isTrack =
    !isPlaylist &&
    (data.musicType === "track" || (entity?.typePath || "").toLowerCase().endsWith("/song"));

  const durationSec =
    typeof data.durationSec === "number" && data.durationSec > 0 ? data.durationSec : null;
  const durationLabel = durationSec
    ? `${Math.floor(durationSec / 60)}:${String(Math.round(durationSec % 60)).padStart(2, "0")}`
    : null;

  const rawTracks = Array.isArray(data.tracklist)
    ? data.tracklist
    : Array.isArray(data.tracks)
      ? data.tracks
      : [];
  const tracks: Track[] = rawTracks
    .map((item: any, idx: number) => {
      if (typeof item === "string") {
        return { number: `${idx + 1}`, title: item };
      }
      if (item && typeof item === "object") {
        const num =
          item.number ??
          item.position ??
          (typeof item.position === "number" ? String(item.position) : undefined);
        const duration =
          item.duration ??
          (typeof item.durationSec === "number" && item.durationSec > 0
            ? `${Math.floor(item.durationSec / 60)}:${String(Math.round(item.durationSec % 60)).padStart(2, "0")}`
            : undefined);
        return {
          number: num ? String(num) : `${idx + 1}`,
          title: String(item.title || item.name || ""),
          ...(duration ? { duration: String(duration) } : {}),
        };
      }
      return null;
    })
    .filter((t: Track | null): t is Track => Boolean(t && t.title));

  const hasPressingDetails = Boolean(
    recordLabel || catalogNumber || releaseYear || formatLabel || durationLabel || bpm || isrc || platform
  );
  const defaultTab: DetailTab =
    tracks.length > 0 || Boolean(entity?.summary)
      ? "album"
      : hasPressingDetails
        ? "pressing"
        : "album";
  const [activeTab, setActiveTab] = useState<DetailTab>(defaultTab);

  useEffect(() => {
    setOwned(initialOwned);
    setActiveTab(defaultTab);
  }, [save?.id, initialOwned, defaultTab]);

  const handleToggleOwned = async () => {
    if (readOnly || !save?.id || savingOwned) return;
    const nextOwned = !owned;
    setOwned(nextOwned);
    setSavingOwned(true);
    try {
      const res = await apiFetch(`/api/v1/items/${encodeURIComponent(save.id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ stance: nextOwned ? "owned" : "saved_ref" }),
      });
      if (res.ok) {
        onVinylUpdated?.({ isOwned: nextOwned });
      } else {
        setOwned(!nextOwned);
      }
    } catch {
      setOwned(!nextOwned);
    } finally {
      setSavingOwned(false);
    }
  };

  const palette = getDeterministicClothPalette({ save, entity });
  const coverSrc =
    resolveSameOriginImageUrl(entity?.heroImageUrl) || entity?.heroImageUrl || null;
  const kindBadge = isPlaylist ? "Playlist" : isTrack ? "Track" : "Album";
  const personalNotes =
    typeof save?.personalNotes === "string" && save.personalNotes.trim()
      ? save.personalNotes.trim()
      : null;

  const pressingRows = [
    recordLabel ? { label: "Label", value: String(recordLabel) } : null,
    catalogNumber ? { label: "CatNo", value: String(catalogNumber) } : null,
    releaseYear ? { label: "Released", value: String(releaseYear) } : null,
    formatLabel ? { label: "Format", value: String(formatLabel) } : null,
    durationLabel ? { label: "Duration", value: durationLabel } : null,
    bpm ? { label: "Tempo", value: bpm } : null,
    isrc ? { label: "ISRC", value: isrc } : null,
    platform ? { label: "Platform", value: platform } : null,
  ].filter((r): r is { label: string; value: string } => Boolean(r));

  return (
    <div
      data-testid="vinyl-cultural-mode"
      className="flex flex-col h-full bg-card text-foreground rounded-2xl overflow-hidden border border-[var(--gallery-hairline)]"
    >
      {/* Clean Plastic Vinyl Inspired Editorial Header */}
      <div className="p-5 sm:p-6 bg-[var(--well-surface)] border-b border-[var(--gallery-hairline)] flex flex-col sm:flex-row items-center sm:items-end gap-5">
        <div className="w-36 h-36 sm:w-44 sm:h-44 rounded-xl overflow-hidden shadow-[var(--shadow-lift)] border border-[var(--gallery-hairline)] bg-card shrink-0">
          {coverSrc ? (
            <img
              src={coverSrc}
              alt={entity?.title || "Record cover"}
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover"
            />
          ) : (
            <div
              className="w-full h-full p-4 flex flex-col justify-between"
              style={{
                background: `linear-gradient(145deg, ${palette.coverBg} 0%, #141311 100%)`,
                color: palette.coverInk,
              }}
            >
              {isPlaylist ? (
                <ListMusic className="w-6 h-6 opacity-80" aria-hidden="true" />
              ) : isTrack ? (
                <AudioLines className="w-6 h-6 opacity-80" aria-hidden="true" />
              ) : (
                <Disc3 className="w-6 h-6 opacity-80" aria-hidden="true" />
              )}
              <div>
                {artist && (
                  <p className="text-[11px] font-mono opacity-80 truncate">{artist}</p>
                )}
                <p className="text-sm font-serif-editorial font-medium line-clamp-2 leading-snug mt-0.5">
                  {entity?.title}
                </p>
              </div>
            </div>
          )}
        </div>

        <div className="min-w-0 flex-1 text-center sm:text-left space-y-2">
          <div>
            <h3 className="font-serif-editorial text-xl sm:text-2xl font-medium text-foreground leading-tight line-clamp-2">
              {entity?.title || "Untitled Record"}
            </h3>
            {artist && (
              <p className="text-sm text-muted-foreground mt-0.5 truncate">{artist}</p>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-center sm:justify-start gap-1.5 font-mono text-[11px] text-muted-foreground">
            {releaseYear && (
              <span className="px-2 py-0.5 rounded-md bg-card border border-[var(--gallery-hairline)] tabular-nums">
                {releaseYear}
              </span>
            )}
            {genres.map((g) => (
              <span
                key={g}
                className="px-2 py-0.5 rounded-md bg-card border border-[var(--gallery-hairline)]"
              >
                {g}
              </span>
            ))}
            <span className="px-2 py-0.5 rounded-md bg-card border border-[var(--gallery-hairline)]">
              {kindBadge}
            </span>
          </div>
        </div>
      </div>

      {/* Segmented Album / Pressing / Notes Sheet */}
      <div className="p-5 sm:p-6 space-y-4 flex-1 overflow-y-auto flex flex-col justify-between bg-card">
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[var(--gallery-hairline)]">
            <div
              role="tablist"
              aria-label="Music detail tabs"
              className="inline-flex items-center p-0.5 rounded-full bg-[var(--well-surface)] border border-[var(--gallery-hairline)] text-xs font-mono"
            >
              {(
                [
                  { id: "album", label: "Album" },
                  { id: "pressing", label: "Pressing" },
                  { id: "notes", label: "Notes" },
                ] as const
              ).map((tab) => {
                const active = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    data-testid={`vinyl-tab-${tab.id}`}
                    aria-selected={active}
                    onClick={() => setActiveTab(tab.id)}
                    className={`px-3 py-1 rounded-full transition-colors cursor-pointer ${
                      active
                        ? "bg-[var(--brand)] text-[var(--brand-foreground)]"
                        : "text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>

            {!readOnly && save?.id && (
              <button
                type="button"
                data-testid="vinyl-mark-owned-btn"
                disabled={savingOwned}
                onClick={handleToggleOwned}
                className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-mono border transition-colors duration-150 cursor-pointer ${
                  owned
                    ? "bg-[var(--brand)] text-[var(--brand-foreground)] border-transparent"
                    : "bg-[var(--well-surface)] text-foreground border-[var(--gallery-hairline)] hover:border-foreground/30"
                }`}
              >
                <Check className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{owned ? "Vinyl Owned" : "Mark Vinyl Owned"}</span>
              </button>
            )}
          </div>

          {activeTab === "album" && (
            <div className="space-y-4">
              {!readOnly && onQuickLink && (
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    data-testid="vinyl-soundtrack-btn"
                    onClick={() => onQuickLink("SOUNDTRACK_TO")}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium border border-[var(--gallery-hairline)] bg-[var(--well-surface)] text-foreground hover:border-foreground/30 transition-colors duration-150 cursor-pointer"
                  >
                    <Film className="w-3.5 h-3.5 text-muted-foreground" aria-hidden="true" />
                    <span>Soundtrack To</span>
                  </button>
                  {!isPlaylist && (
                    <button
                      type="button"
                      data-testid="vinyl-playlist-btn"
                      onClick={() => onQuickLink("PART_OF")}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium border border-[var(--gallery-hairline)] bg-[var(--well-surface)] text-foreground hover:border-foreground/30 transition-colors duration-150 cursor-pointer"
                    >
                      <ListMusic className="w-3.5 h-3.5 text-muted-foreground" aria-hidden="true" />
                      <span>Add to Playlist</span>
                    </button>
                  )}
                </div>
              )}

              {tracks.length > 0 ? (
                <div>
                  <p className="text-xs font-mono tabular-nums text-muted-foreground mb-2">
                    Tracklist · {tracks.length} tracks
                  </p>
                  <div className="divide-y divide-[var(--gallery-hairline)] border-t border-b border-[var(--gallery-hairline)] max-h-48 overflow-y-auto">
                    {tracks.map((track, i) => (
                      <div
                        key={i}
                        className="flex items-center justify-between py-2 px-1 text-xs"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span className="font-mono tabular-nums text-xs text-[var(--brand)] font-semibold w-5 shrink-0">
                            {track.number || `${i + 1}`}
                          </span>
                          <span className="font-medium text-foreground truncate">
                            {track.title}
                          </span>
                        </div>
                        {track.duration && (
                          <span className="font-mono tabular-nums text-xs text-muted-foreground shrink-0">
                            {track.duration}
                          </span>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              ) : (
                <div className="space-y-2 text-xs text-muted-foreground leading-relaxed">
                  {entity?.summary ? (
                    <p>{entity.summary}</p>
                  ) : (
                    <p>No tracklist recorded yet for this item.</p>
                  )}
                </div>
              )}
            </div>
          )}

          {activeTab === "pressing" && (
            <div>
              {pressingRows.length > 0 ? (
                <div className="divide-y divide-[var(--gallery-hairline)] border-t border-b border-[var(--gallery-hairline)]">
                  {pressingRows.map((row) => (
                    <div
                      key={row.label}
                      className="py-2.5 flex items-baseline justify-between gap-4 text-xs"
                    >
                      <span className="font-mono uppercase tracking-wider text-muted-foreground">
                        {row.label}
                      </span>
                      <span className="font-mono tabular-nums font-medium text-foreground text-right">
                        {row.value}
                      </span>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-muted-foreground py-4">
                  No pressing details recorded yet. Use Enrich Covers &amp; Metadata on the Music board to look up release info.
                </p>
              )}
            </div>
          )}

          {activeTab === "notes" && (
            <div className="space-y-2 text-xs">
              {personalNotes ? (
                <div className="p-3.5 rounded-xl bg-[var(--well-surface)] border border-[var(--gallery-hairline)] text-foreground leading-relaxed whitespace-pre-wrap">
                  {personalNotes}
                </div>
              ) : (
                <p className="text-muted-foreground py-4">
                  No personal listening notes yet. Add notes in the right-hand inspector.
                </p>
              )}
            </div>
          )}
        </div>

        {entity && (
          <div className="pt-3 border-t border-[var(--gallery-hairline)]">
            <CardFooterWaterfall
              entity={entity}
              primarySource={primarySource}
              creatorAffiliateTags={creatorAffiliateTags}
            />
          </div>
        )}
      </div>
    </div>
  );
}
