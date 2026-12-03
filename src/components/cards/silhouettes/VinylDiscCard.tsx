"use client";

import React, { useState } from "react";
import { Disc3, ListMusic, AudioLines } from "lucide-react";
import { CardFooterWaterfall, type UserAffiliateTags } from "../CardFooterWaterfall";
import { DisambiguationBar, type CandidateFallback } from "../DisambiguationBar";

export interface SilhouetteCardProps {
  save: {
    id: string;
    isPrivateMemo?: boolean;
    wishlist?: boolean | null;
    personalNotes?: string | null;
    userCustomValues?: any;
    typePath?: string | null;
    candidateFallbacks?: CandidateFallback[] | null;
    createdAt: string | Date;
  };
  entity: {
    id: string;
    title: string;
    summary?: string | null;
    heroImageUrl?: string | null;
    coreType: string;
    typePath?: string | null;
    brandOrCreator?: string | null;
    canonicalUrl: string;
    priceCents?: number | null;
    currency?: string | null;
    ucpSkuId?: string | null;
    coreStructuredData?: any;
    extendedAttributes?: any;
  };
  primarySource?: any;
  creatorAffiliateTags?: UserAffiliateTags | null;
  wearLinkCount?: number;
  onSwapped?: (item: any) => void;
}

function formatDurationSec(sec: unknown): string | null {
  if (typeof sec !== "number" || !Number.isFinite(sec) || sec <= 0) return null;
  const mins = Math.floor(sec / 60);
  const rem = Math.round(sec % 60);
  return `${mins}:${String(rem).padStart(2, "0")}`;
}

export function VinylDiscCard({
  save,
  entity,
  primarySource,
  creatorAffiliateTags,
  onSwapped,
}: SilhouetteCardProps) {
  const [imgError, setImgError] = useState(false);
  const data = (typeof entity.coreStructuredData === "object" && entity.coreStructuredData) || {};
  const artist = data.artist || entity.brandOrCreator || null;
  const releaseYear = data.releaseYear || data.year || null;
  const recordLabel = data.recordLabel || data.label || null;
  const trackCount =
    data.trackCount ||
    (Array.isArray(data.tracklist) ? data.tracklist.length : Array.isArray(data.tracks) ? data.tracks.length : null);
  const durationLabel = formatDurationSec(data.durationSec);
  const bpmLabel = typeof data.bpm === "number" && data.bpm > 0 ? `${Math.round(data.bpm)} bpm` : null;

  const effectiveTypePath = (save.typePath || entity.typePath || "/media/music/album").toLowerCase();
  const isPlaylist =
    effectiveTypePath === "/media/music/playlist" ||
    effectiveTypePath.endsWith("/playlist") ||
    data.musicType === "playlist";
  const isSong =
    !isPlaylist &&
    (effectiveTypePath === "/media/music/song" ||
      effectiveTypePath.endsWith("/song") ||
      effectiveTypePath.endsWith("/track") ||
      data.musicType === "track");

  const kindMeta = isPlaylist
    ? trackCount
      ? `${trackCount} trk · Playlist`
      : "Playlist"
    : isSong
    ? [durationLabel, bpmLabel, "Track"].filter(Boolean).join(" · ")
    : [releaseYear, trackCount ? `${trackCount} trk` : "Album"].filter(Boolean).join(" · ");

  const subline = isSong
    ? [artist, data.album].filter(Boolean).join(" · ")
    : [artist, recordLabel].filter(Boolean).join(" · ");

  const hasCover = Boolean(entity.heroImageUrl) && !imgError;

  const listenUrl =
    (typeof data.externalPlaylistUrl === "string" && data.externalPlaylistUrl) ||
    entity.canonicalUrl ||
    "";
  const utilityLabel = listenUrl.includes("spotify.com")
    ? "Play on Spotify"
    : isPlaylist && listenUrl
    ? "Open Playlist"
    : listenUrl
    ? "Listen"
    : undefined;

  return (
    <div
      data-testid="vinyl-disc-card"
      className="curio-gallery-card group relative flex flex-col justify-between overflow-hidden"
    >
      <div className="p-3.5 sm:p-4 flex flex-col flex-1">
        {/* Clean 1:1 Album / Track / Playlist Sleeve Well */}
        <div className="relative aspect-square w-full rounded-[8px] overflow-hidden bg-[var(--well-surface)] flex items-center justify-center mb-3">
          {hasCover ? (
            <img
              src={entity.heroImageUrl!}
              alt={entity.title}
              referrerPolicy="no-referrer"
              onError={() => setImgError(true)}
              className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.02]"
            />
          ) : (
            <div className="w-full h-full flex flex-col items-center justify-center p-6 text-center bg-[#181715] text-[#F2EFE9]">
              {isPlaylist ? (
                <ListMusic className="w-9 h-9 text-[#4CA382] mb-2" aria-hidden="true" />
              ) : isSong ? (
                <AudioLines className="w-9 h-9 text-[#4CA382] mb-2" aria-hidden="true" />
              ) : (
                <Disc3 className="w-10 h-10 text-[#4CA382] mb-2" aria-hidden="true" />
              )}
              <span className="font-serif-editorial text-sm line-clamp-2">{entity.title}</span>
              {artist && <span className="text-xs text-[#A8A196] mt-1 line-clamp-1">{artist}</span>}
            </div>
          )}
        </div>

        {/* Museum Label */}
        <div className="flex items-baseline justify-between gap-2">
          <div className="min-w-0">
            <h3 className="text-sm sm:text-[15px] font-medium text-foreground leading-snug line-clamp-1">
              {entity.title}
            </h3>
            {subline && (
              <p className="text-xs text-muted-foreground truncate mt-0.5">{subline}</p>
            )}
          </div>
          {kindMeta && (
            <span className="text-xs font-mono tabular-nums text-muted-foreground shrink-0">
              {kindMeta}
            </span>
          )}
        </div>

        {save.candidateFallbacks && save.candidateFallbacks.length > 0 && (
          <div className="mt-2">
            <DisambiguationBar
              saveId={save.id}
              candidates={save.candidateFallbacks}
              onSwapped={() => onSwapped?.(save)}
            />
          </div>
        )}
      </div>

      {/* Hover/Focus-Revealed Waterfall Footer */}
      <div className="curio-hover-footer">
        <CardFooterWaterfall
          entity={{
            ...entity,
            canonicalUrl: listenUrl,
            typePath: effectiveTypePath,
          }}
          primarySource={primarySource}
          creatorAffiliateTags={creatorAffiliateTags}
          customUtilityLabel={utilityLabel}
          isWishlist={Boolean(save.wishlist)}
        />
      </div>
    </div>
  );
}
