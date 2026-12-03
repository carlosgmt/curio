"use client";

import React, { useState } from "react";
import { Gamepad2, Clock, Link2, Check } from "lucide-react";
import { apiFetch } from "@/lib/apiClient";
import type { CulturalModeProps } from "./CinemaCulturalMode";

export type GamePlayStatus = "queued" | "in_progress" | "consumed";

export interface GameCulturalModeProps extends CulturalModeProps {
  readOnly?: boolean;
  onGameUpdated?: (patch: {
    playStatus?: GamePlayStatus;
    hoursPlayed?: number | null;
    ownedPlatform?: string | null;
  }) => void;
  onQuickLink?: (relationType: "USED_WITH") => void;
}

const STATUS_OPTIONS: Array<{ value: GamePlayStatus; label: string }> = [
  { value: "queued", label: "Queued" },
  { value: "in_progress", label: "Playing" },
  { value: "consumed", label: "Completed" },
];

export function GameCulturalMode({
  save,
  entity,
  readOnly = false,
  onGameUpdated,
  onQuickLink,
}: GameCulturalModeProps) {
  const data = (typeof entity?.coreStructuredData === "object" && entity?.coreStructuredData) || {};
  const userVals = (typeof save?.userCustomValues === "object" && save?.userCustomValues) || {};

  const title = entity?.title || save?.privateTitle || "Untitled Game";
  const developer =
    (typeof data.developer === "string" && data.developer) || entity?.brandOrCreator || null;
  const publisher =
    typeof data.publisher === "string" && data.publisher !== developer ? data.publisher : null;
  const releaseYear = data.releaseYear || data.year || null;
  const genres: string[] = Array.isArray(data.genres) ? data.genres.map(String).filter(Boolean) : [];
  const platforms: string[] = Array.isArray(data.platforms)
    ? data.platforms.map(String).filter(Boolean)
    : [];
  const estimatedHoursMain =
    typeof data.estimatedHoursMain === "number" && data.estimatedHoursMain > 0
      ? data.estimatedHoursMain
      : null;
  const metacriticScore =
    typeof data.metacriticScore === "number" && data.metacriticScore > 0
      ? data.metacriticScore
      : null;

  const initialStatus: GamePlayStatus =
    userVals.playStatus === "consumed" || userVals.playStatus === "in_progress" || userVals.playStatus === "queued"
      ? userVals.playStatus
      : "queued";
  const [playStatus, setPlayStatus] = useState<GamePlayStatus>(initialStatus);
  const [hoursInput, setHoursInput] = useState(
    typeof userVals.hoursPlayed === "number" ? String(userVals.hoursPlayed) : ""
  );
  const [platformInput, setPlatformInput] = useState(
    typeof userVals.ownedPlatform === "string" ? userVals.ownedPlatform : platforms[0] || ""
  );
  const [isSaving, setIsSaving] = useState(false);
  const [savedFlag, setSavedFlag] = useState(false);

  const handleStatusChange = async (nextStatus: GamePlayStatus) => {
    if (readOnly || !save?.id || isSaving) return;
    const prev = playStatus;
    setPlayStatus(nextStatus);
    setIsSaving(true);
    try {
      const res = await apiFetch(`/api/v1/items/${encodeURIComponent(save.id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ consumptionState: nextStatus }),
      });
      if (res.ok) {
        onGameUpdated?.({ playStatus: nextStatus });
      } else {
        setPlayStatus(prev);
      }
    } catch {
      setPlayStatus(prev);
    } finally {
      setIsSaving(false);
    }
  };

  const handleSaveTelemetry = async (e: React.FormEvent) => {
    e.preventDefault();
    if (readOnly || !save?.id || isSaving) return;
    const parsedHours = hoursInput.trim() === "" ? null : Number(hoursInput.trim());
    if (parsedHours !== null && (!Number.isFinite(parsedHours) || parsedHours < 0)) return;
    const cleanPlatform = platformInput.trim() || null;

    setIsSaving(true);
    setSavedFlag(false);
    try {
      const res = await apiFetch(`/api/v1/items/${encodeURIComponent(save.id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          privateStatePatch: {
            hoursPlayed: parsedHours,
            ownedPlatform: cleanPlatform,
          },
        }),
      });
      if (res.ok) {
        setSavedFlag(true);
        onGameUpdated?.({ hoursPlayed: parsedHours, ownedPlatform: cleanPlatform });
      }
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div
      data-testid="game-cultural-mode"
      className="h-full w-full flex flex-col justify-between bg-[var(--well-surface)] text-foreground p-6 sm:p-8 overflow-y-auto select-text space-y-5"
    >
      {/* Box Cover & Key Info */}
      <div className="space-y-4">
        <div className="relative aspect-video w-full max-w-md mx-auto rounded-lg overflow-hidden bg-card border border-[var(--gallery-hairline)] flex items-center justify-center">
          {entity?.heroImageUrl ? (
            <img
              src={entity.heroImageUrl}
              alt={title}
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover"
            />
          ) : (
            <div className="flex flex-col items-center justify-center p-6 text-center text-muted-foreground gap-2">
              <Gamepad2 className="w-8 h-8 opacity-40" aria-hidden="true" />
              <span className="font-serif-editorial text-sm">{title}</span>
            </div>
          )}
        </div>

        <div className="pt-4 border-t border-[var(--gallery-hairline)] flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="font-serif-editorial text-xl sm:text-2xl font-medium tracking-tight leading-snug">
              {title}
            </h2>
            {(developer || publisher || releaseYear) && (
              <p className="text-xs text-muted-foreground mt-1">
                {[developer, publisher, releaseYear].filter(Boolean).join(" · ")}
              </p>
            )}
          </div>
          {metacriticScore !== null && (
            <span
              data-testid="game-metacritic"
              className="px-2.5 py-1 rounded text-xs font-mono tabular-nums font-semibold bg-card border border-[var(--gallery-hairline)] text-[var(--brand)] shrink-0"
            >
              {metacriticScore}
            </span>
          )}
        </div>

        {(platforms.length > 0 || genres.length > 0 || estimatedHoursMain !== null) && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-3 border-t border-[var(--gallery-hairline)] text-xs">
            {platforms.length > 0 && (
              <div>
                <span className="block text-muted-foreground">Platforms</span>
                <span className="font-medium text-foreground">{platforms.join(", ")}</span>
              </div>
            )}
            {genres.length > 0 && (
              <div>
                <span className="block text-muted-foreground">Genres</span>
                <span className="font-medium text-foreground">{genres.slice(0, 4).join(", ")}</span>
              </div>
            )}
            {estimatedHoursMain !== null && (
              <div className="flex items-center gap-1.5 font-mono tabular-nums text-muted-foreground">
                <Clock className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Main Story ~{estimatedHoursMain}h</span>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Owner Play Status, Hours Log & Hardware Link */}
      {!readOnly && save?.id && (
        <div className="pt-4 border-t border-[var(--gallery-hairline)] space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div
              role="group"
              aria-label="Play status"
              className="inline-flex rounded-full border border-[var(--gallery-hairline)] bg-card p-0.5"
            >
              {STATUS_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  data-testid={`game-status-${opt.value}`}
                  disabled={isSaving}
                  onClick={() => handleStatusChange(opt.value)}
                  className={`px-3 py-1 rounded-full text-xs font-medium transition-colors duration-150 cursor-pointer ${
                    playStatus === opt.value
                      ? "bg-[var(--brand)] text-[var(--brand-foreground)]"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            {onQuickLink && (
              <button
                type="button"
                data-testid="game-link-hardware-btn"
                onClick={() => onQuickLink("USED_WITH")}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium border border-[var(--gallery-hairline)] bg-card text-foreground hover:border-foreground/30 transition-colors duration-150 cursor-pointer"
              >
                <Link2 className="w-3.5 h-3.5 text-muted-foreground" aria-hidden="true" />
                <span>Link Hardware</span>
              </button>
            )}
          </div>

          <form
            data-testid="game-telemetry-form"
            onSubmit={handleSaveTelemetry}
            className="flex flex-wrap items-center gap-2 text-xs"
          >
            <input
              type="number"
              min="0"
              step="0.5"
              value={hoursInput}
              onChange={(e) => setHoursInput(e.target.value)}
              placeholder="Hours played"
              aria-label="Hours played"
              className="w-28 px-2.5 py-1.5 rounded-md bg-card border border-[var(--gallery-hairline)] text-foreground font-mono tabular-nums focus:outline-none focus-visible:ring-1 focus-visible:ring-[var(--brand)]"
            />
            <input
              type="text"
              value={platformInput}
              onChange={(e) => setPlatformInput(e.target.value)}
              placeholder="Owned platform (e.g. Steam, PS5)"
              aria-label="Owned platform"
              className="flex-1 min-w-[140px] px-2.5 py-1.5 rounded-md bg-card border border-[var(--gallery-hairline)] text-foreground focus:outline-none focus-visible:ring-1 focus-visible:ring-[var(--brand)]"
            />
            <button
              type="submit"
              disabled={isSaving}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full text-xs font-medium bg-[var(--brand)] text-[var(--brand-foreground)] hover:opacity-90 transition-opacity duration-150 cursor-pointer"
            >
              {savedFlag && <Check className="w-3 h-3" aria-hidden="true" />}
              <span>{savedFlag ? "Saved" : "Save Log"}</span>
            </button>
          </form>
        </div>
      )}
    </div>
  );
}
