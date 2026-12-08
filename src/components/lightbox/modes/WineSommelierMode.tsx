"use client";

import React, { useState, useEffect } from "react";
import {
  Wine,
  Thermometer,
  Clock,
  Calendar,
  MapPin,
  UtensilsCrossed,
  Play,
  Pause,
  RotateCcw,
  Plus,
  Minus,
  Gift,
  GlassWater,
  Sparkles,
} from "lucide-react";
import { apiFetch } from "@/lib/apiClient";
import type { CulturalModeProps } from "./CinemaCulturalMode";

export interface TastingLogEntry {
  date: string;
  note: string;
  score?: number;
}

export interface CellarEventEntry {
  id: string;
  type: "drank" | "gifted";
  date: string;
  note?: string;
  score?: number;
  recipient?: string;
  recipeSlug?: string;
  recipeTitle?: string;
}

export interface WineSommelierModeProps extends CulturalModeProps {
  readOnly?: boolean;
  onWineUpdated?: (patch: {
    bottleQty?: number;
    tastingLogs?: TastingLogEntry[];
    cellarEvents?: CellarEventEntry[];
  }) => void;
  onQuickLink?: (relationType: "PAIRS_WITH" | "CONSUMED_AT") => void;
}

export function WineSommelierMode({
  save,
  entity,
  readOnly = false,
  onWineUpdated,
  onQuickLink,
}: WineSommelierModeProps) {
  const data = (typeof entity?.coreStructuredData === "object" && entity?.coreStructuredData) || {};
  const userVals = (typeof save?.userCustomValues === "object" && save?.userCustomValues) || {};

  const producer = data.winery || data.producer || entity?.brandOrCreator || null;
  const cuvee = data.cuvee || entity?.title || null;
  const vintage = data.vintage || data.releaseYear || null;
  const appellation = data.appellation || null;
  const region = data.region
    ? data.country
      ? `${data.region}, ${data.country}`
      : data.region
    : data.country || null;
  const varietal =
    data.varietal ||
    (Array.isArray(data.varietals) && data.varietals.length > 0 ? data.varietals.join(", ") : null);
  const colorStyle = typeof data.colorStyle === "string" && data.colorStyle ? data.colorStyle : null;
  const abv = typeof data.abv === "number" ? `${data.abv}% ABV` : null;

  // Sommelier Tasting Radar Specs — only when explicitly supplied
  const explicitRadar =
    data.tastingRadar && typeof data.tastingRadar === "object"
      ? data.tastingRadar
      : data.tannin !== undefined ||
          data.acidity !== undefined ||
          data.body !== undefined ||
          data.fruit !== undefined ||
          data.minerality !== undefined ||
          data.oak !== undefined
        ? {
            ...(data.tannin !== undefined ? { tannin: data.tannin } : {}),
            ...(data.acidity !== undefined ? { acidity: data.acidity } : {}),
            ...(data.body !== undefined ? { body: data.body } : {}),
            ...(data.fruit !== undefined ? { fruit: data.fruit } : {}),
            ...(data.minerality !== undefined ? { minerality: data.minerality } : {}),
            ...(data.oak !== undefined ? { oak: data.oak } : {}),
          }
        : null;

  const tastingNotes: string[] = Array.isArray(data.tastingNotes)
    ? data.tastingNotes.filter((n: unknown): n is string => typeof n === "string" && n.trim().length > 0)
    : [];

  // Temperature, Decanting & Cellaring
  const servingTemp =
    data.servingTemp ||
    (typeof data.servingTempC === "number" ? `${data.servingTempC}°C` : null);
  const decantingMinutes =
    typeof data.decantingMinutes === "number" && data.decantingMinutes > 0
      ? data.decantingMinutes
      : null;
  const drinkingWindow =
    data.drinkingWindow ||
    (data.drinkingWindowFrom || data.drinkingWindowTo
      ? [data.drinkingWindowFrom, data.drinkingWindowTo].filter(Boolean).join(" – ")
      : null);
  const terroir = data.terroir || null;
  const pairings: string[] = Array.isArray(data.cellarPairings)
    ? data.cellarPairings.filter((p: unknown): p is string => typeof p === "string" && p.trim().length > 0)
    : [];

  const agingClass =
    data.agingClass === "improve" || data.agingClass === "peak" || data.agingClass === "fresh"
      ? data.agingClass
      : null;
  const peakWindow = typeof data.peakWindow === "string" && data.peakWindow ? data.peakWindow : null;
  const agingNote = typeof data.agingNote === "string" && data.agingNote ? data.agingNote : null;
  const qualityTier = typeof data.qualityTier === "string" && data.qualityTier ? data.qualityTier : null;

  // Cellar Inventory & Tasting Logs (owner-only state)
  const initialBottleQty =
    typeof userVals.bottleQty === "number" && userVals.bottleQty >= 0 ? userVals.bottleQty : 0;
  const initialLogs: TastingLogEntry[] = Array.isArray(userVals.tastingLogs)
    ? userVals.tastingLogs.filter((l: any) => l && typeof l.note === "string")
    : [];
  const initialEvents: CellarEventEntry[] = Array.isArray(userVals.cellarEvents)
    ? userVals.cellarEvents.filter(
        (ev: any) => ev && typeof ev.id === "string" && (ev.type === "drank" || ev.type === "gifted")
      )
    : [];

  const [bottleQty, setBottleQty] = useState<number>(initialBottleQty);
  const [tastingLogs, setTastingLogs] = useState<TastingLogEntry[]>(initialLogs);
  const [cellarEvents, setCellarEvents] = useState<CellarEventEntry[]>(initialEvents);
  const [isSavingState, setIsSavingState] = useState(false);
  const [activeActionMode, setActiveActionMode] = useState<"none" | "tasting" | "drank" | "gifted">("none");
  const [logNote, setLogNote] = useState("");
  const [logScore, setLogScore] = useState("");
  const [eventDate, setEventDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [eventRecipient, setEventRecipient] = useState("");
  const [eventRecipeTitle, setEventRecipeTitle] = useState("");

  useEffect(() => {
    setBottleQty(initialBottleQty);
  }, [initialBottleQty, save?.id]);

  useEffect(() => {
    setTastingLogs(initialLogs);
    setCellarEvents(initialEvents);
    setActiveActionMode("none");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [save?.id]);

  // Interactive Decanting Timer
  const [secondsRemaining, setSecondsRemaining] = useState((decantingMinutes ?? 0) * 60);
  const [timerRunning, setTimerRunning] = useState(false);

  useEffect(() => {
    setTimerRunning(false);
    setSecondsRemaining((decantingMinutes ?? 0) * 60);
  }, [decantingMinutes]);

  useEffect(() => {
    let interval: ReturnType<typeof setInterval> | null = null;
    if (timerRunning && secondsRemaining > 0) {
      interval = setInterval(() => {
        setSecondsRemaining((prev) => Math.max(0, prev - 1));
      }, 1000);
    } else if (secondsRemaining === 0) {
      setTimerRunning(false);
    }
    return () => {
      if (interval) clearInterval(interval);
    };
  }, [timerRunning, secondsRemaining]);

  const formatTimer = (secs: number) => {
    const mins = Math.floor(secs / 60);
    const s = secs % 60;
    return `${mins.toString().padStart(2, "0")}:${s.toString().padStart(2, "0")}`;
  };

  const persistWinePrivateState = async (patch: {
    bottleQty?: number;
    tastingLogs?: TastingLogEntry[];
  }) => {
    if (!save?.id || readOnly) return;
    setIsSavingState(true);
    try {
      const res = await apiFetch(`/api/v1/items/${encodeURIComponent(save.id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...(patch.bottleQty !== undefined && patch.bottleQty > 0 ? { stance: "owned" } : {}),
          privateStatePatch: patch,
        }),
      });
      if (res.ok) {
        onWineUpdated?.(patch);
      }
    } finally {
      setIsSavingState(false);
    }
  };

  const handleAdjustBottles = async (delta: number) => {
    const nextQty = Math.max(0, bottleQty + delta);
    setBottleQty(nextQty);
    await persistWinePrivateState({ bottleQty: nextQty });
  };

  const handleAddTastingLog = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = logNote.trim();
    if (!trimmed) return;
    const scoreNum = logScore.trim() ? Number(logScore) : undefined;
    const nextEntry: TastingLogEntry = {
      date: new Date().toISOString().slice(0, 10),
      note: trimmed,
      ...(typeof scoreNum === "number" && Number.isFinite(scoreNum) && scoreNum >= 0 && scoreNum <= 10
        ? { score: scoreNum }
        : {}),
    };
    const nextLogs = [nextEntry, ...tastingLogs];
    setTastingLogs(nextLogs);
    setLogNote("");
    setLogScore("");
    setActiveActionMode("none");
    await persistWinePrivateState({ tastingLogs: nextLogs });
  };

  const handleLogCellarEvent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!save?.id || readOnly || (activeActionMode !== "drank" && activeActionMode !== "gifted")) return;
    setIsSavingState(true);
    try {
      const scoreNum = logScore.trim() ? Number(logScore) : undefined;
      const res = await apiFetch(`/api/v1/cellar/${encodeURIComponent(save.id)}/events`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type: activeActionMode,
          date: eventDate || new Date().toISOString().slice(0, 10),
          ...(logNote.trim() ? { note: logNote.trim() } : {}),
          ...(activeActionMode === "drank" && typeof scoreNum === "number" && Number.isFinite(scoreNum)
            ? { score: scoreNum }
            : {}),
          ...(activeActionMode === "gifted" && eventRecipient.trim()
            ? { recipient: eventRecipient.trim() }
            : {}),
          ...(activeActionMode === "drank" && eventRecipeTitle.trim()
            ? { recipeTitle: eventRecipeTitle.trim() }
            : {}),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.wine) {
        setBottleQty(data.wine.bottleQty);
        setCellarEvents(data.wine.cellarEvents ?? []);
        setTastingLogs(data.wine.tastingLogs ?? []);
        setLogNote("");
        setLogScore("");
        setEventRecipient("");
        setEventRecipeTitle("");
        setActiveActionMode("none");
        onWineUpdated?.({
          bottleQty: data.wine.bottleQty,
          cellarEvents: data.wine.cellarEvents ?? [],
          tastingLogs: data.wine.tastingLogs ?? [],
        });
      }
    } finally {
      setIsSavingState(false);
    }
  };

  const handleUndoCellarEvent = async (eventId: string) => {
    if (!save?.id || readOnly || isSavingState) return;
    setIsSavingState(true);
    try {
      const res = await apiFetch(
        `/api/v1/cellar/${encodeURIComponent(save.id)}/events?eventId=${encodeURIComponent(eventId)}&restoreQty=true`,
        { method: "DELETE" }
      );
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.wine) {
        setBottleQty(data.wine.bottleQty);
        setCellarEvents(data.wine.cellarEvents ?? []);
        onWineUpdated?.({
          bottleQty: data.wine.bottleQty,
          cellarEvents: data.wine.cellarEvents ?? [],
        });
      }
    } finally {
      setIsSavingState(false);
    }
  };

  const metaLine = [appellation, region, colorStyle, abv].filter(Boolean).join(" · ");

  return (
    <div
      data-testid="wine-sommelier-mode"
      className="flex flex-col h-full bg-card text-foreground rounded-2xl overflow-y-auto border border-[var(--gallery-hairline)] p-5 sm:p-6 space-y-5"
    >
      {/* Header Crest */}
      <div className="flex items-start justify-between gap-4 pb-4 border-b border-[var(--gallery-hairline)]">
        <div className="min-w-0">
          {producer && (
            <p className="text-xs font-mono text-muted-foreground mb-1 truncate">
              {producer}
            </p>
          )}
          {(cuvee || vintage) && (
            <div className="flex items-baseline gap-2.5 flex-wrap">
              {cuvee && (
                <h2 className="font-serif-editorial text-2xl font-medium tracking-tight text-foreground leading-snug">
                  {cuvee}
                </h2>
              )}
              {vintage && (
                <span className="font-serif italic text-lg tabular-nums text-[var(--brand)] font-semibold">
                  {vintage}
                </span>
              )}
            </div>
          )}
          {metaLine && (
            <div className="flex items-center gap-1.5 text-xs text-muted-foreground font-mono mt-1.5">
              <MapPin className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>{metaLine}</span>
            </div>
          )}
        </div>

        <div className="w-10 h-10 rounded-full bg-[var(--well-surface)] border border-[var(--gallery-hairline)] flex items-center justify-center text-[var(--brand)] shrink-0">
          <Wine className="w-4 h-4" aria-hidden="true" />
        </div>
      </div>

      {/* Owner Cellar Stepper & Quick Actions */}
      {!readOnly && (
        <div className="flex flex-wrap items-center justify-between gap-3 py-1">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-xs text-muted-foreground">Cellar stock</span>
            <div className="inline-flex items-center rounded-full border border-[var(--gallery-hairline)] bg-[var(--well-surface)]">
              <button
                type="button"
                data-testid="wine-bottle-decrement"
                disabled={isSavingState || bottleQty <= 0}
                onClick={() => handleAdjustBottles(-1)}
                aria-label="Decrease bottle count"
                className="px-2.5 py-1 text-muted-foreground hover:text-foreground disabled:opacity-40 transition-colors duration-150 cursor-pointer"
              >
                <Minus className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
              <span
                data-testid="wine-bottle-count"
                className="px-2 text-xs font-mono tabular-nums font-medium text-foreground"
              >
                {bottleQty} btl
              </span>
              <button
                type="button"
                data-testid="wine-bottle-increment"
                disabled={isSavingState}
                onClick={() => handleAdjustBottles(1)}
                aria-label="Increase bottle count"
                className="px-2.5 py-1 text-muted-foreground hover:text-foreground disabled:opacity-40 transition-colors duration-150 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </div>
            {typeof userVals.cellarLocation === "string" && userVals.cellarLocation.trim() && (
              <span className="text-xs font-mono text-muted-foreground">
                · {userVals.cellarLocation.trim()}
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              data-testid="wine-mark-drank-toggle"
              onClick={() =>
                setActiveActionMode((v) => (v === "drank" ? "none" : "drank"))
              }
              className="inline-flex items-center gap-1 px-3 py-1 rounded-full text-xs font-medium bg-[var(--well-surface)] border border-[var(--gallery-hairline)] text-foreground hover:border-[var(--brand)] transition-colors duration-150 cursor-pointer"
            >
              <GlassWater className="w-3 h-3 text-[var(--brand)]" aria-hidden="true" />
              <span>{activeActionMode === "drank" ? "Cancel" : "Mark Drank"}</span>
            </button>
            <button
              type="button"
              data-testid="wine-mark-gifted-toggle"
              onClick={() =>
                setActiveActionMode((v) => (v === "gifted" ? "none" : "gifted"))
              }
              className="inline-flex items-center gap-1 px-3 py-1 rounded-full text-xs font-medium bg-[var(--well-surface)] border border-[var(--gallery-hairline)] text-foreground hover:border-[var(--brand)] transition-colors duration-150 cursor-pointer"
            >
              <Gift className="w-3 h-3 text-[var(--brand)]" aria-hidden="true" />
              <span>{activeActionMode === "gifted" ? "Cancel" : "Mark Gifted"}</span>
            </button>
            <button
              type="button"
              data-testid="wine-log-tasting-toggle"
              onClick={() =>
                setActiveActionMode((v) => (v === "tasting" ? "none" : "tasting"))
              }
              className="px-3 py-1 rounded-full text-xs font-medium bg-[var(--well-surface)] border border-[var(--gallery-hairline)] text-foreground hover:border-[var(--line-strong)] transition-colors duration-150 cursor-pointer"
            >
              {activeActionMode === "tasting" ? "Cancel note" : "Log tasting"}
            </button>
            {onQuickLink && (
              <>
                <button
                  type="button"
                  onClick={() => onQuickLink("PAIRS_WITH")}
                  className="px-3 py-1 rounded-full text-xs font-medium bg-[var(--well-surface)] border border-[var(--gallery-hairline)] text-foreground hover:border-[var(--line-strong)] transition-colors duration-150 cursor-pointer"
                >
                  Pair recipe
                </button>
                <button
                  type="button"
                  onClick={() => onQuickLink("CONSUMED_AT")}
                  className="px-3 py-1 rounded-full text-xs font-medium bg-[var(--well-surface)] border border-[var(--gallery-hairline)] text-foreground hover:border-[var(--line-strong)] transition-colors duration-150 cursor-pointer"
                >
                  Link place
                </button>
              </>
            )}
          </div>
        </div>
      )}

      {!readOnly && activeActionMode === "tasting" && (
        <form
          onSubmit={handleAddTastingLog}
          className="pt-3 border-t border-[var(--gallery-hairline)] space-y-2.5"
        >
          <div className="flex flex-col sm:flex-row gap-2">
            <input
              type="text"
              value={logNote}
              onChange={(e) => setLogNote(e.target.value)}
              placeholder="Aromas, palate, vintage impression..."
              className="flex-1 px-3 py-1.5 rounded-lg bg-[var(--well-surface)] border border-[var(--gallery-hairline)] text-xs text-foreground focus:outline-none focus:border-[var(--brand)]"
            />
            <input
              type="number"
              step="0.5"
              min="0"
              max="10"
              value={logScore}
              onChange={(e) => setLogScore(e.target.value)}
              placeholder="Score /10"
              className="w-24 px-3 py-1.5 rounded-lg bg-[var(--well-surface)] border border-[var(--gallery-hairline)] text-xs font-mono tabular-nums text-foreground focus:outline-none focus:border-[var(--brand)]"
            />
            <button
              type="submit"
              disabled={isSavingState || !logNote.trim()}
              className="px-3.5 py-1.5 rounded-lg text-xs font-medium bg-[var(--brand)] text-[var(--brand-foreground)] disabled:opacity-45 cursor-pointer"
            >
              Save note
            </button>
          </div>
        </form>
      )}

      {!readOnly && (activeActionMode === "drank" || activeActionMode === "gifted") && (
        <form
          onSubmit={handleLogCellarEvent}
          className="pt-3 border-t border-[var(--gallery-hairline)] space-y-2.5"
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <input
              type="date"
              required
              value={eventDate}
              onChange={(e) => setEventDate(e.target.value)}
              className="px-3 py-1.5 rounded-lg bg-[var(--well-surface)] border border-[var(--gallery-hairline)] text-xs font-mono text-foreground"
            />
            {activeActionMode === "gifted" ? (
              <input
                type="text"
                value={eventRecipient}
                onChange={(e) => setEventRecipient(e.target.value)}
                placeholder="Recipient name..."
                className="px-3 py-1.5 rounded-lg bg-[var(--well-surface)] border border-[var(--gallery-hairline)] text-xs text-foreground"
              />
            ) : (
              <input
                type="text"
                value={eventRecipeTitle}
                onChange={(e) => setEventRecipeTitle(e.target.value)}
                placeholder="Paired dish / occasion recipe..."
                className="px-3 py-1.5 rounded-lg bg-[var(--well-surface)] border border-[var(--gallery-hairline)] text-xs text-foreground"
              />
            )}
          </div>
          <div className="flex flex-col sm:flex-row gap-2">
            <input
              type="text"
              value={logNote}
              onChange={(e) => setLogNote(e.target.value)}
              placeholder={
                activeActionMode === "drank"
                  ? "Occasion & tasting impression..."
                  : "Gift occasion note..."
              }
              className="flex-1 px-3 py-1.5 rounded-lg bg-[var(--well-surface)] border border-[var(--gallery-hairline)] text-xs text-foreground"
            />
            {activeActionMode === "drank" && (
              <input
                type="number"
                step="0.5"
                min="0"
                max="10"
                value={logScore}
                onChange={(e) => setLogScore(e.target.value)}
                placeholder="/10"
                className="w-20 px-3 py-1.5 rounded-lg bg-[var(--well-surface)] border border-[var(--gallery-hairline)] text-xs font-mono tabular-nums text-foreground"
              />
            )}
            <button
              type="submit"
              disabled={isSavingState}
              className="px-3.5 py-1.5 rounded-lg text-xs font-medium bg-[var(--brand)] text-[var(--brand-foreground)] disabled:opacity-45 cursor-pointer"
            >
              {activeActionMode === "drank" ? "Record Drank (-1 btl)" : "Record Gifted (-1 btl)"}
            </button>
          </div>
        </form>
      )}

      {/* Honest Aging Potential Section */}
      {(agingClass || peakWindow || agingNote || qualityTier) && (
        <div
          data-testid="wine-aging-potential"
          className="pt-4 border-t border-[var(--gallery-hairline)] space-y-1.5"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-foreground">
              <Sparkles className="w-3.5 h-3.5 text-[var(--brand)]" aria-hidden="true" />
              <span>
                {agingClass === "improve"
                  ? "Will Improve in Bottle"
                  : agingClass === "peak"
                    ? "At Peak Now"
                    : agingClass === "fresh"
                      ? "Drink Fresh"
                      : "Aging Guidance"}
              </span>
            </span>
            <span className="text-xs font-mono tabular-nums text-muted-foreground">
              {[peakWindow, qualityTier].filter(Boolean).join(" · ")}
            </span>
          </div>
          {agingNote && (
            <p className="text-xs text-foreground/85 leading-relaxed">{agingNote}</p>
          )}
        </div>
      )}

      {/* Sommelier Tasting Radar & Notes */}
      {(explicitRadar || varietal || tastingNotes.length > 0) && (
        <div className="pt-4 border-t border-[var(--gallery-hairline)] space-y-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-foreground">
              {explicitRadar ? "Sommelier Tasting Radar" : "Varietal & Tasting Profile"}
            </span>
            {varietal && (
              <span className="text-xs font-mono text-muted-foreground">{varietal}</span>
            )}
          </div>

          {explicitRadar && (
            <div data-testid="tasting-radar-grid" className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              {Object.entries(explicitRadar).map(([metric, score]) => (
                <div key={metric} className="p-2.5 rounded-lg bg-[var(--well-surface)]">
                  <div className="flex justify-between items-center text-[11px] font-mono text-muted-foreground mb-1.5">
                    <span className="capitalize">{metric}</span>
                    <span className="text-[var(--brand)] font-semibold tabular-nums">
                      {String(score)}/10
                    </span>
                  </div>
                  <div className="w-full h-1.5 rounded-full bg-background overflow-hidden">
                    <div
                      data-testid={`radar-bar-${metric}`}
                      className="h-full bg-[var(--brand)] rounded-full transition-all duration-150"
                      style={{ width: `${Math.min(100, Math.max(0, (Number(score) / 10) * 100))}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}

          {tastingNotes.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {tastingNotes.map((note, idx) => (
                <span
                  key={idx}
                  className="px-2.5 py-0.5 rounded-full bg-[var(--well-surface)] border border-[var(--gallery-hairline)] text-[11px] text-muted-foreground"
                >
                  {note}
                </span>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Sommelier Service Telemetry: Temp, Decant, Window */}
      {(servingTemp || decantingMinutes !== null || drinkingWindow) && (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-4 border-t border-[var(--gallery-hairline)]">
          {servingTemp && (
            <div data-testid="serving-temperature" className="p-3 rounded-lg bg-[var(--well-surface)]">
              <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground mb-1.5">
                <Thermometer className="w-3.5 h-3.5 text-[var(--brand)]" aria-hidden="true" />
                <span>Serving Temp</span>
              </div>
              <div className="font-mono tabular-nums text-sm font-semibold text-foreground">
                {servingTemp}
              </div>
            </div>
          )}

          {decantingMinutes !== null && (
            <div data-testid="decanting-guide" className="p-3 rounded-lg bg-[var(--well-surface)]">
              <div className="flex items-center justify-between mb-1.5">
                <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                  <Clock className="w-3.5 h-3.5 text-[var(--brand)]" aria-hidden="true" />
                  <span>Decanting Guide</span>
                </div>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => setTimerRunning(!timerRunning)}
                    className="p-1 rounded bg-background hover:bg-muted text-foreground transition-colors duration-150 cursor-pointer"
                    title={timerRunning ? "Pause timer" : "Start timer"}
                  >
                    {timerRunning ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setTimerRunning(false);
                      setSecondsRemaining(decantingMinutes * 60);
                    }}
                    className="p-1 rounded bg-background hover:bg-muted text-foreground transition-colors duration-150 cursor-pointer"
                    title="Reset timer"
                  >
                    <RotateCcw className="w-3 h-3" />
                  </button>
                </div>
              </div>
              <div className="font-mono tabular-nums text-base font-semibold text-[var(--brand)]">
                {formatTimer(secondsRemaining)}
              </div>
              <span className="text-[11px] text-muted-foreground block mt-0.5 tabular-nums">
                Recommended: {decantingMinutes} mins
              </span>
            </div>
          )}

          {drinkingWindow && (
            <div data-testid="drinking-window" className="p-3 rounded-lg bg-[var(--well-surface)]">
              <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground mb-1.5">
                <Calendar className="w-3.5 h-3.5 text-[var(--brand)]" aria-hidden="true" />
                <span>Cellar Window</span>
              </div>
              <div className="font-mono tabular-nums text-sm font-semibold text-foreground">
                {drinkingWindow}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Terroir & Weather Notes */}
      {terroir && (
        <div className="pt-4 border-t border-[var(--gallery-hairline)] text-xs">
          <span className="text-[11px] font-medium text-muted-foreground block mb-1">
            Terroir Profile
          </span>
          <p className="text-foreground/90 leading-relaxed font-serif-editorial text-sm italic">
            {terroir}
          </p>
        </div>
      )}

      {/* Owner Cellar Journal & Tasting Log History */}
      {!readOnly && (cellarEvents.length > 0 || tastingLogs.length > 0) && (
        <div data-testid="wine-tasting-logs" className="pt-4 border-t border-[var(--gallery-hairline)] space-y-2.5">
          <span className="text-[11px] font-medium text-muted-foreground block">
            Cellar Journal
          </span>
          {cellarEvents.length > 0 && (
            <div className="space-y-2">
              {cellarEvents.map((ev) => (
                <div
                  key={ev.id}
                  className="text-xs flex items-start justify-between gap-3 py-1 border-b border-[var(--gallery-hairline)] last:border-b-0"
                >
                  <div className="space-y-0.5 min-w-0">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="px-2 py-0.5 rounded-full bg-[var(--well-surface)] border border-[var(--gallery-hairline)] text-[10px] font-mono uppercase">
                        {ev.type}
                      </span>
                      <span className="text-[11px] font-mono tabular-nums text-muted-foreground">
                        {ev.date}
                      </span>
                      {ev.recipient && (
                        <span className="text-xs text-foreground font-medium">
                          → {ev.recipient}
                        </span>
                      )}
                      {ev.recipeTitle && (
                        <span className="text-xs text-[var(--brand)]">
                          · {ev.recipeTitle}
                        </span>
                      )}
                      {ev.score !== undefined && (
                        <span className="text-[11px] font-mono tabular-nums text-[var(--brand)] font-semibold">
                          {ev.score}/10
                        </span>
                      )}
                    </div>
                    {ev.note && (
                      <p className="font-serif-editorial text-sm text-foreground">{ev.note}</p>
                    )}
                  </div>
                  <button
                    type="button"
                    disabled={isSavingState}
                    onClick={() => handleUndoCellarEvent(ev.id)}
                    className="text-[11px] font-mono text-muted-foreground hover:text-foreground cursor-pointer shrink-0"
                    title="Undo event and restore +1 bottle"
                  >
                    Undo
                  </button>
                </div>
              ))}
            </div>
          )}
          {tastingLogs.length > 0 && cellarEvents.length === 0 && (
            <div className="space-y-2">
              {tastingLogs.map((log, idx) => (
                <div key={idx} className="text-xs flex items-baseline justify-between gap-3">
                  <p className="font-serif-editorial text-sm text-foreground">{log.note}</p>
                  <span className="text-[11px] font-mono tabular-nums text-muted-foreground shrink-0">
                    {[log.score !== undefined ? `${log.score}/10` : null, log.date].filter(Boolean).join(" · ")}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Cellar Pairing Suggestions */}
      {pairings.length > 0 && (
        <div data-testid="cellar-pairings" className="pt-4 border-t border-[var(--gallery-hairline)] space-y-2">
          <div className="flex items-center gap-1.5 text-xs font-medium text-foreground">
            <UtensilsCrossed className="w-3.5 h-3.5 text-[var(--brand)]" aria-hidden="true" />
            <span>Cellar Gastronomic Pairings</span>
          </div>
          <ul className="space-y-1 text-xs text-muted-foreground">
            {pairings.map((pairing: string, idx: number) => (
              <li key={idx} className="py-0.5 text-foreground/90">
                {pairing}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
