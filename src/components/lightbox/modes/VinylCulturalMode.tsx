"use client";

import React, { useState } from "react";
import { Disc3, Check, ListMusic, Film, AudioLines } from "lucide-react";
import { apiFetch } from "@/lib/apiClient";
import type { CulturalModeProps } from "./CinemaCulturalMode";
import { CardFooterWaterfall } from "@/components/cards/CardFooterWaterfall";

interface Track {
  number?: string | number;
  title: string;
  duration?: string;
}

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

  const initialOwned = isOwned || ext.stance === "owned" || Boolean((save as any)?.userCustomValues?.owned);
  const [owned, setOwned] = useState(initialOwned);
  const [savingOwned, setSavingOwned] = useState(false);

  const artist = data.artist || entity?.brandOrCreator || null;
  const recordLabel = data.recordLabel || data.label || null;
  const catalogNumber = data.catalogNumber || data.catalogNo || null;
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

  return (
    <div
      data-testid="vinyl-cultural-mode"
      className="flex flex-col h-full bg-card text-foreground rounded-2xl overflow-hidden border border-[var(--gallery-hairline)]"
    >
      {/* Physical Turntable Plinth & Cover Sleeve Stage */}
      <div className="relative p-6 sm:p-8 bg-[#181715] text-[#F2EFE9] flex flex-col items-center justify-center overflow-hidden border-b border-[var(--gallery-hairline)]">
        <div className="relative flex items-center justify-center w-full max-w-[300px] h-52 sm:h-56">
          {/* Square Album / Playlist Jacket Sleeve */}
          <div className="relative z-20 w-44 h-44 sm:w-48 sm:h-48 -ml-10 rounded-xl overflow-hidden shadow-2xl border border-white/15 bg-neutral-900 shrink-0">
            {entity?.heroImageUrl ? (
              <img
                src={entity.heroImageUrl}
                alt={entity.title}
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover"
              />
            ) : (
              <div className="w-full h-full bg-gradient-to-br from-[#23211E] via-[#181715] to-[#11100E] p-4 flex flex-col justify-between">
                {isPlaylist ? (
                  <ListMusic className="w-6 h-6 text-[#4CA382]" aria-hidden="true" />
                ) : isTrack ? (
                  <AudioLines className="w-6 h-6 text-[#4CA382]" aria-hidden="true" />
                ) : (
                  <Disc3 className="w-6 h-6 text-[#4CA382]" aria-hidden="true" />
                )}
                <div>
                  {artist && (
                    <p className="text-xs font-mono text-[#A8A196] truncate">{artist}</p>
                  )}
                  <p className="text-sm font-serif-editorial font-medium text-[#F2EFE9] line-clamp-2 leading-snug mt-0.5">
                    {entity?.title}
                  </p>
                </div>
              </div>
            )}
            <div className="absolute inset-0 bg-gradient-to-tr from-black/20 via-transparent to-white/10 pointer-events-none" />
          </div>

          {/* 12" Physical Grooved Vinyl Disc peeking from sleeve */}
          <div
            className="relative z-10 -ml-20 w-44 h-44 sm:w-48 sm:h-48 rounded-full shadow-2xl transition-transform duration-700 ease-out flex items-center justify-center border-4 border-neutral-950 shrink-0 hover:translate-x-3 hover:rotate-6"
            style={{
              background:
                "repeating-radial-gradient(circle at center, #171717 0, #171717 3px, #262626 4px, #0a0a0a 5px, #1f1f1f 7px)",
            }}
          >
            <div className="absolute inset-0 rounded-full bg-gradient-to-tr from-transparent via-white/10 to-transparent pointer-events-none" />
            <div className="relative w-16 h-16 sm:w-20 sm:h-20 rounded-full bg-[#4CA382] text-neutral-950 p-1.5 flex flex-col items-center justify-center text-center shadow-inner overflow-hidden border-2 border-[#E3C16E]">
              {entity?.heroImageUrl ? (
                <>
                  <img
                    src={entity.heroImageUrl}
                    alt={entity.title}
                    referrerPolicy="no-referrer"
                    className="absolute inset-0 w-full h-full object-cover"
                  />
                  <div className="relative z-10 w-3.5 h-3.5 rounded-full bg-neutral-950 border border-white/40 shadow-inner" />
                </>
              ) : (
                <div className="relative z-10 rounded-full p-1 w-full h-full flex flex-col items-center justify-center">
                  <span className="text-[10px] font-medium line-clamp-1">
                    {artist || entity?.title}
                  </span>
                  <div className="w-3.5 h-3.5 rounded-full bg-neutral-950 border border-neutral-800 shadow-inner mt-0.5" />
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Tracklist Inspector, Actions & Pressing Specs */}
      <div className="p-5 sm:p-6 space-y-4 flex-1 overflow-y-auto flex flex-col justify-between bg-card">
        <div className="space-y-4">
          {!readOnly && save?.id && (
            <div className="flex flex-wrap items-center gap-2 pb-3 border-b border-[var(--gallery-hairline)]">
              <button
                type="button"
                data-testid="vinyl-mark-owned-btn"
                disabled={savingOwned}
                onClick={handleToggleOwned}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium border transition-colors duration-150 cursor-pointer ${
                  owned
                    ? "bg-[var(--brand)] text-[var(--brand-foreground)] border-transparent"
                    : "bg-[var(--well-surface)] text-foreground border-[var(--gallery-hairline)] hover:border-foreground/30"
                }`}
              >
                <Check className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{owned ? "Vinyl Owned" : "Mark Vinyl Owned"}</span>
              </button>

              {onQuickLink && (
                <>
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
                </>
              )}
            </div>
          )}

          {tracks.length > 0 ? (
            <div>
              <p className="text-xs font-mono tabular-nums text-muted-foreground mb-2">
                Tracklist · {tracks.length} tracks
              </p>
              <div className="divide-y divide-[var(--gallery-hairline)] border-t border-b border-[var(--gallery-hairline)] max-h-44 overflow-y-auto">
                {tracks.map((track, i) => (
                  <div
                    key={i}
                    className="flex items-center justify-between py-2 px-1 text-xs"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="font-mono tabular-nums text-xs text-[var(--brand)] font-semibold w-5 shrink-0">
                        {track.number || `${i + 1}`}
                      </span>
                      <span className="font-medium text-foreground truncate">{track.title}</span>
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
            <div className="space-y-1.5">
              {isTrack && durationLabel && (
                <p className="text-xs font-mono tabular-nums text-muted-foreground">
                  Duration: <span className="text-foreground font-medium">{durationLabel}</span>
                </p>
              )}
              {entity?.summary ? (
                <p className="text-xs text-muted-foreground leading-relaxed">{entity.summary}</p>
              ) : null}
            </div>
          )}
        </div>

        {(recordLabel || catalogNumber || entity) && (
          <div className="pt-3 border-t border-[var(--gallery-hairline)] space-y-2">
            {(recordLabel || catalogNumber) && (
              <div className="flex items-center justify-between font-mono text-xs text-muted-foreground">
                {recordLabel && (
                  <span>
                    Label: <strong className="text-foreground font-medium">{recordLabel}</strong>
                  </span>
                )}
                {catalogNumber && (
                  <span>
                    Catalog: <strong className="text-foreground font-medium tabular-nums">{catalogNumber}</strong>
                  </span>
                )}
              </div>
            )}

            {entity && (
              <CardFooterWaterfall
                entity={entity}
                primarySource={primarySource}
                creatorAffiliateTags={creatorAffiliateTags}
              />
            )}
          </div>
        )}
      </div>
    </div>
  );
}
