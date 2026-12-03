"use client";

import React, { useState } from "react";
import { Eye, Sparkles, Landmark, Maximize2, Frame } from "lucide-react";
import { apiFetch } from "@/lib/apiClient";
import type { CulturalModeProps } from "./CinemaCulturalMode";

export interface GalleryPlateModeProps extends CulturalModeProps {
  readOnly?: boolean;
  onArtworkUpdated?: (patch: { seenInPerson: boolean }) => void;
  onArtistLinked?: (artistId: string, artistTitle: string) => void;
  onQuickLink?: (relationType: "EXHIBITED_AT" | "CONSUMED_AT") => void;
}

function isSafeImageUrl(url: unknown): url is string {
  if (typeof url !== "string") return false;
  const trimmed = url.trim();
  return trimmed.startsWith("https://") || trimmed.startsWith("http://") || trimmed.startsWith("/");
}

export function GalleryPlateMode({
  save,
  entity,
  readOnly = false,
  onArtworkUpdated,
  onArtistLinked,
  onQuickLink,
}: GalleryPlateModeProps) {
  const data = (typeof entity?.coreStructuredData === "object" && entity?.coreStructuredData) || {};
  const userVals = (typeof save?.userCustomValues === "object" && save?.userCustomValues) || {};

  const title = entity?.title || save?.privateTitle || "Untitled Work";
  const artist =
    (typeof data.artist === "string" && data.artist) ||
    entity?.brandOrCreator ||
    null;
  const yearCreated =
    (typeof data.yearCreated === "string" && data.yearCreated) ||
    (typeof data.yearCreated === "number" ? String(data.yearCreated) : null) ||
    (typeof data.releaseYear === "number" ? String(data.releaseYear) : null);
  const medium = typeof data.medium === "string" ? data.medium : null;
  const dimensionsCm = typeof data.dimensionsCm === "string" ? data.dimensionsCm : null;
  const movement = typeof data.movement === "string" ? data.movement : null;
  const collectionOrMuseum =
    typeof data.collectionOrMuseum === "string" ? data.collectionOrMuseum : null;
  const accessionNumber =
    typeof data.accessionNumber === "string" ? data.accessionNumber : null;

  const iiifImageUrl = isSafeImageUrl(data.iiifImageUrl) ? data.iiifImageUrl : null;
  const standardHeroUrl = isSafeImageUrl(entity?.heroImageUrl) ? entity!.heroImageUrl! : null;
  const canToggleIiif = Boolean(iiifImageUrl && iiifImageUrl !== standardHeroUrl);

  const [useIiif, setUseIiif] = useState(Boolean(iiifImageUrl && !standardHeroUrl));
  const activeImageUrl = useIiif && iiifImageUrl ? iiifImageUrl : standardHeroUrl || iiifImageUrl;

  const initialSeen = Boolean(userVals.seenInPerson);
  const [seenInPerson, setSeenInPerson] = useState(initialSeen);
  const [isUpdatingSeen, setIsUpdatingSeen] = useState(false);

  const [isLinkingArtist, setIsLinkingArtist] = useState(false);
  const [artistStatusMsg, setArtistStatusMsg] = useState<string | null>(null);

  const handleToggleSeenInPerson = async () => {
    if (readOnly || !save?.id || isUpdatingSeen) return;
    const nextSeen = !seenInPerson;
    setSeenInPerson(nextSeen);
    setIsUpdatingSeen(true);
    try {
      const res = await apiFetch(`/api/v1/items/${encodeURIComponent(save.id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          consumptionState: nextSeen ? "consumed" : "idea",
        }),
      });
      if (res.ok) {
        onArtworkUpdated?.({ seenInPerson: nextSeen });
      } else {
        setSeenInPerson(!nextSeen);
      }
    } catch {
      setSeenInPerson(!nextSeen);
    } finally {
      setIsUpdatingSeen(false);
    }
  };

  const handleCreateOrLinkArtist = async () => {
    if (readOnly || !save?.id || !artist || isLinkingArtist) return;
    setIsLinkingArtist(true);
    setArtistStatusMsg(null);
    try {
      const captureRes = await apiFetch("/api/v1/capture", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          input: artist,
          forcedTypePath: "/person/artist",
        }),
      });
      const captureData = await captureRes.json().catch(() => null);
      const artistId =
        captureData?.entity_id || captureData?.entity?.id || captureData?.save?.id || null;
      if (!captureRes.ok || !artistId) {
        setArtistStatusMsg("Could not create artist profile.");
        return;
      }

      const edgeRes = await apiFetch("/api/v1/edges", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sourceItemId: save.id,
          targetItemId: artistId,
          relationType: "CREATED_BY",
        }),
      });
      if (edgeRes.ok) {
        setArtistStatusMsg(`Linked to ${artist}`);
        onArtistLinked?.(artistId, artist);
      } else {
        setArtistStatusMsg("Profile ready; link failed.");
      }
    } catch {
      setArtistStatusMsg("Network error linking artist.");
    } finally {
      setIsLinkingArtist(false);
    }
  };

  return (
    <div
      data-testid="gallery-plate-mode"
      className="h-full w-full flex flex-col justify-between bg-[var(--well-surface)] text-foreground p-6 sm:p-8 select-text overflow-y-auto"
    >
      {/* Framed Museum Plate */}
      <div className="flex-1 flex flex-col items-center justify-center min-h-[260px] py-2">
        {activeImageUrl ? (
          <div className="relative max-w-full flex flex-col items-center">
            <div className="p-3 sm:p-4 bg-card border border-[var(--gallery-hairline)] shadow-sm">
              <img
                src={activeImageUrl}
                alt={title}
                data-testid="gallery-plate-image"
                className="max-h-[420px] w-auto object-contain"
              />
            </div>
            {canToggleIiif && (
              <button
                type="button"
                data-testid="iiif-toggle-btn"
                onClick={() => setUseIiif((v) => !v)}
                className="mt-3 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-mono tabular-nums border border-[var(--gallery-hairline)] bg-card text-muted-foreground hover:text-foreground transition-colors duration-150 cursor-pointer"
              >
                <Maximize2 className="w-3 h-3" aria-hidden="true" />
                <span>{useIiif ? "IIIF High-Res Active" : "Switch to IIIF High-Res"}</span>
              </button>
            )}
          </div>
        ) : (
          <div className="w-full max-w-xs aspect-[4/3] bg-card border border-[var(--gallery-hairline)] flex flex-col items-center justify-center p-6 text-center text-muted-foreground gap-2">
            <Frame className="w-7 h-7 opacity-40" aria-hidden="true" />
            <span className="font-serif-editorial italic text-sm">Plate image unavailable</span>
          </div>
        )}
      </div>

      {/* Museum Wall Placard */}
      <div className="mt-6 pt-5 border-t border-[var(--gallery-hairline)] space-y-3">
        <div className="space-y-1">
          <h3 className="font-serif-editorial text-xl sm:text-2xl font-medium tracking-tight leading-snug">
            {title}
          </h3>
          {(artist || yearCreated) && (
            <p className="text-sm text-muted-foreground">
              {artist && <span className="font-medium text-foreground">{artist}</span>}
              {artist && yearCreated && <span className="mx-1.5">·</span>}
              {yearCreated && <span className="font-mono tabular-nums">{yearCreated}</span>}
            </p>
          )}
        </div>

        {(medium || dimensionsCm || movement || collectionOrMuseum || accessionNumber) && (
          <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-2 text-xs pt-2 border-t border-[var(--gallery-hairline)]">
            {medium && (
              <div>
                <dt className="text-muted-foreground">Medium</dt>
                <dd className="text-foreground font-medium">{medium}</dd>
              </div>
            )}
            {dimensionsCm && (
              <div>
                <dt className="text-muted-foreground">Dimensions</dt>
                <dd className="text-foreground font-mono tabular-nums">{dimensionsCm}</dd>
              </div>
            )}
            {movement && (
              <div>
                <dt className="text-muted-foreground">Movement</dt>
                <dd className="text-foreground font-medium">{movement}</dd>
              </div>
            )}
            {collectionOrMuseum && (
              <div>
                <dt className="text-muted-foreground">Collection</dt>
                <dd className="text-foreground font-medium">{collectionOrMuseum}</dd>
              </div>
            )}
            {accessionNumber && (
              <div className="sm:col-span-2">
                <dt className="text-muted-foreground">Accession Number</dt>
                <dd className="text-foreground font-mono tabular-nums">{accessionNumber}</dd>
              </div>
            )}
          </dl>
        )}

        {!readOnly && (
          <div className="pt-3 border-t border-[var(--gallery-hairline)] flex flex-wrap items-center gap-2">
            <button
              type="button"
              data-testid="seen-in-person-btn"
              disabled={isUpdatingSeen}
              onClick={handleToggleSeenInPerson}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium border transition-colors duration-150 cursor-pointer ${
                seenInPerson
                  ? "bg-[var(--brand)] text-[var(--brand-foreground)] border-transparent"
                  : "bg-card text-foreground border-[var(--gallery-hairline)] hover:border-foreground/30"
              }`}
            >
              <Eye className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{seenInPerson ? "Seen in Person" : "Mark Seen in Person"}</span>
            </button>

            {artist && (
              <button
                type="button"
                data-testid="link-artist-profile-btn"
                disabled={isLinkingArtist}
                onClick={handleCreateOrLinkArtist}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium border border-[var(--gallery-hairline)] bg-card text-foreground hover:border-foreground/30 transition-colors duration-150 cursor-pointer disabled:opacity-60"
              >
                <Sparkles className="w-3.5 h-3.5 text-[var(--brand)]" aria-hidden="true" />
                <span>{isLinkingArtist ? "Linking Artist..." : "Artist Profile"}</span>
              </button>
            )}

            {onQuickLink && (
              <button
                type="button"
                data-testid="exhibited-at-btn"
                onClick={() => onQuickLink("EXHIBITED_AT")}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium border border-[var(--gallery-hairline)] bg-card text-muted-foreground hover:text-foreground transition-colors duration-150 cursor-pointer"
              >
                <Landmark className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Exhibited At</span>
              </button>
            )}

            {artistStatusMsg && (
              <span className="text-[11px] font-mono text-muted-foreground ml-1">
                {artistStatusMsg}
              </span>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
