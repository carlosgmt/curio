"use client";

import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { ArrowLeft, ArrowRight, Eye, Gift, GlassWater, Minus, Plus, Share2, UtensilsCrossed } from "lucide-react";
import {
  compileDuotonePebble,
  compilePastelPebble,
  generateFourierPebble,
  type Polarity,
} from "@/aspect/core-math";
import type { CardData } from "@/components/cards/PolymorphicCard";
import type { CellarWineView, WineAgingClass } from "@/lib/v2/api/cellar";
import { HairlineTickRuler } from "@/components/ui/HairlineTickRuler";
import { createEstateLabelCanvas, resolveBottleSpec } from "@/lib/cellar/bottleSpecs";
import { useResolvedPolarity } from "@/lib/theme/useResolvedPolarity";

const VirtualCellarRack3D = dynamic(() => import("./VirtualCellarRack3D"), {
  ssr: false,
  loading: () => (
    <div className="flex h-[340px] sm:h-[410px] items-center justify-center font-mono text-xs uppercase tracking-widest opacity-60">
      Loading 3D Cellar Rack...
    </div>
  ),
});

export type CellarRackStockFilter = "in_stock" | "empty" | "all";
type AgingRackTab = "all" | WineAgingClass;
type YearBucketId = "all" | "2025-2026" | "2022-2023" | "2021" | "2020" | "2015-2019";

const AGING_LABELS: Record<WineAgingClass, string> = {
  improve: "Will Improve",
  peak: "At Peak",
  fresh: "Drink Fresh",
};

const AGING_DOT_CLASS: Record<WineAgingClass, string> = {
  improve: "bg-amber-600 dark:bg-amber-400",
  peak: "bg-[var(--brand)]",
  fresh: "bg-emerald-600 dark:bg-emerald-400",
};

export function resolveAgingPebbleColor(
  agingClass: WineAgingClass | null | undefined,
  polarity: Polarity
): string {
  if (agingClass === "peak") return polarity === "neon" ? "#2BFF88" : "#38503B";
  if (agingClass === "improve") return polarity === "neon" ? "#FFB703" : "#C88E3E";
  if (agingClass === "fresh") return polarity === "neon" ? "#00E5FF" : "#2D4256";
  return polarity === "neon" ? "#FFB703" : "#C88E3E";
}

const YEAR_BUCKETS: Array<{ id: YearBucketId; label: string; min: number; max: number }> = [
  { id: "2025-2026", label: "2025–2026", min: 2025, max: 2026 },
  { id: "2022-2023", label: "2022–2023", min: 2022, max: 2024 },
  { id: "2021", label: "2021", min: 2021, max: 2021 },
  { id: "2020", label: "2020", min: 2020, max: 2020 },
  { id: "2015-2019", label: "2015–2019", min: 2010, max: 2019 },
];

export function cardDataToCellarWineView(card: CardData): CellarWineView {
  const csd =
    card.entity?.coreStructuredData && typeof card.entity.coreStructuredData === "object"
      ? (card.entity.coreStructuredData as Record<string, any>)
      : {};
  const uv =
    card.save?.userCustomValues && typeof card.save.userCustomValues === "object"
      ? (card.save.userCustomValues as Record<string, any>)
      : {};

  const agingRaw = typeof csd.agingClass === "string" ? csd.agingClass.toLowerCase() : "";
  const agingClass: WineAgingClass | null =
    agingRaw === "improve" || agingRaw === "peak" || agingRaw === "fresh"
      ? agingRaw
      : null;

  const varietals = Array.isArray(csd.varietals)
    ? csd.varietals.filter((v: unknown): v is string => typeof v === "string" && v.trim().length > 0)
    : typeof csd.varietal === "string" && csd.varietal.trim()
      ? [csd.varietal.trim()]
      : [];

  const saveRaw = card.save as unknown as Record<string, any>;
  const entityRaw = (card.entity ?? {}) as Record<string, any>;
  const createdAtStr =
    card.save.createdAt instanceof Date
      ? card.save.createdAt.toISOString()
      : String(card.save.createdAt ?? new Date().toISOString());
  const updatedAtRaw = saveRaw.updatedAt;
  const updatedAtStr =
    updatedAtRaw instanceof Date
      ? updatedAtRaw.toISOString()
      : typeof updatedAtRaw === "string" && updatedAtRaw
        ? updatedAtRaw
        : createdAtStr;

  return {
    id: card.save.id,
    title: card.entity?.title || "Untitled Wine",
    winery:
      (typeof csd.winery === "string" && csd.winery) ||
      (typeof csd.producer === "string" && csd.producer) ||
      card.entity?.brandOrCreator ||
      null,
    vintage:
      typeof csd.vintage === "number"
        ? csd.vintage
        : typeof entityRaw.releaseYear === "number"
          ? entityRaw.releaseYear
          : null,
    country: typeof csd.country === "string" ? csd.country : null,
    region: typeof csd.region === "string" ? csd.region : null,
    appellation: typeof csd.appellation === "string" ? csd.appellation : null,
    varietals,
    colorStyle: typeof csd.colorStyle === "string" ? csd.colorStyle : null,
    qualityTier: typeof csd.qualityTier === "string" ? csd.qualityTier : null,
    agingClass,
    peakWindow: typeof csd.peakWindow === "string" ? csd.peakWindow : null,
    agingNote: typeof csd.agingNote === "string" ? csd.agingNote : null,
    drinkingWindowNote: typeof csd.drinkingWindow === "string" ? csd.drinkingWindow : null,
    servingTempLabel: typeof csd.servingTemp === "string" ? csd.servingTemp : null,
    servingTempC: typeof csd.servingTempC === "number" ? csd.servingTempC : null,
    decantingMinutes: typeof csd.decantingMinutes === "number" ? csd.decantingMinutes : null,
    tastingNotes: Array.isArray(csd.tastingNotes)
      ? csd.tastingNotes.filter((n: unknown): n is string => typeof n === "string")
      : [],
    cellarPairings: Array.isArray(csd.cellarPairings)
      ? csd.cellarPairings.filter((p: unknown): p is string => typeof p === "string")
      : [],
    bottleQty: typeof uv.bottleQty === "number" && uv.bottleQty >= 0 ? uv.bottleQty : 0,
    bottleFormatMl: typeof uv.bottleFormatMl === "number" && uv.bottleFormatMl > 0 ? uv.bottleFormatMl : 750,
    cellarLocation: typeof uv.cellarLocation === "string" && uv.cellarLocation ? uv.cellarLocation : null,
    stance:
      typeof entityRaw.extendedAttributes?.stance === "string" && entityRaw.extendedAttributes.stance
        ? entityRaw.extendedAttributes.stance
        : typeof saveRaw.stance === "string" && saveRaw.stance
          ? saveRaw.stance
          : "owned",
    consumptionState:
      typeof saveRaw.consumptionState === "string" ? saveRaw.consumptionState : null,
    imageUrl: card.entity?.heroImageUrl ?? null,
    tags: Array.isArray(saveRaw.autoTags)
      ? saveRaw.autoTags.filter((t: unknown): t is string => typeof t === "string")
      : Array.isArray(saveRaw.userTags)
        ? saveRaw.userTags.filter((t: unknown): t is string => typeof t === "string")
        : [],
    cellarEvents: Array.isArray(uv.cellarEvents) ? uv.cellarEvents : [],
    tastingLogs: Array.isArray(uv.tastingLogs) ? uv.tastingLogs : [],
    createdAt: createdAtStr,
    updatedAt: updatedAtStr,
    card,
  };
}

function resolveWineEventYear(wine: CellarWineView): number | null {
  const evDate = wine.cellarEvents.find((e) => e.type === "drank" && e.date)?.date;
  if (evDate && /^\d{4}/.test(evDate)) return Number(evDate.slice(0, 4));
  if (typeof wine.vintage === "number") return wine.vintage;
  return null;
}

function WebglFallbackBottle({ wine }: { wine: CellarWineView }) {
  const spec = useMemo(() => resolveBottleSpec(wine), [wine]);
  const dataUrl = useMemo(() => {
    if (typeof document === "undefined" || spec.labelImageUrl) return null;
    try {
      return createEstateLabelCanvas(wine).toDataURL("image/png");
    } catch {
      return null;
    }
  }, [wine, spec.labelImageUrl]);
  const src = spec.labelImageUrl || wine.imageUrl || dataUrl;
  return (
    <div className="h-[340px] sm:h-[410px] flex flex-col items-center justify-center px-6">
      {src && (
        <img
          src={src}
          alt={wine.title}
          className="max-h-[270px] w-auto object-contain rounded-lg"
        />
      )}
    </div>
  );
}

export interface CellarRackLayoutProps {
  wines: CellarWineView[];
  busyWineId?: string | null;
  onSelectWine: (wine: CellarWineView) => void;
  onAdjustBottle?: (wine: CellarWineView, delta: number) => void;
  onOpenEventDialog?: (wine: CellarWineView, type: "drank" | "gifted") => void;
  onShareWine?: (wine: CellarWineView) => void;
  compact?: boolean;
  showStockTabs?: boolean;
}

export function CellarRackLayout({
  wines,
  busyWineId = null,
  onSelectWine,
  onAdjustBottle,
  onOpenEventDialog,
  onShareWine,
  compact = false,
  showStockTabs = false,
}: CellarRackLayoutProps) {
  const [boardStock, setBoardStock] = useState<CellarRackStockFilter>("in_stock");
  const [agingTab, setAgingTab] = useState<AgingRackTab>("all");
  const [yearBucket, setYearBucket] = useState<YearBucketId>("all");
  const [selectedId, setSelectedId] = useState<string | null>(wines[0]?.id ?? null);
  const [webglUnavailable, setWebglUnavailable] = useState(false);
  const polarity = useResolvedPolarity();
  const stageGradId = useId().replace(/[^a-zA-Z0-9_-]/g, "");

  const stageRef = useRef<HTMLDivElement | null>(null);
  const touchStartXRef = useRef<number | null>(null);

  const stockScopedWines = useMemo(() => {
    if (!showStockTabs) return wines;
    if (boardStock === "in_stock") return wines.filter((w) => w.bottleQty > 0);
    if (boardStock === "empty") return wines.filter((w) => w.bottleQty === 0);
    return wines;
  }, [wines, showStockTabs, boardStock]);

  const hasAgingClasses = useMemo(
    () => stockScopedWines.some((w) => w.agingClass !== null),
    [stockScopedWines]
  );

  const agingCounts = useMemo(() => {
    let improve = 0;
    let peak = 0;
    let fresh = 0;
    for (const w of stockScopedWines) {
      if (w.agingClass === "improve") improve++;
      else if (w.agingClass === "peak") peak++;
      else if (w.agingClass === "fresh") fresh++;
    }
    return { all: stockScopedWines.length, improve, peak, fresh };
  }, [stockScopedWines]);

  const yearBucketCounts = useMemo(() => {
    const counts: Record<YearBucketId, number> = {
      all: stockScopedWines.length,
      "2025-2026": 0,
      "2022-2023": 0,
      "2021": 0,
      "2020": 0,
      "2015-2019": 0,
    };
    for (const w of stockScopedWines) {
      const y = resolveWineEventYear(w);
      if (y === null) continue;
      for (const b of YEAR_BUCKETS) {
        if (y >= b.min && y <= b.max) {
          counts[b.id]++;
          break;
        }
      }
    }
    return counts;
  }, [stockScopedWines]);

  const displayedWines = useMemo(() => {
    if (hasAgingClasses) {
      if (agingTab === "all") return stockScopedWines;
      return stockScopedWines.filter((w) => w.agingClass === agingTab);
    }
    if (yearBucket === "all") return stockScopedWines;
    const spec = YEAR_BUCKETS.find((b) => b.id === yearBucket);
    if (!spec) return stockScopedWines;
    return stockScopedWines.filter((w) => {
      const y = resolveWineEventYear(w);
      return y !== null && y >= spec.min && y <= spec.max;
    });
  }, [stockScopedWines, hasAgingClasses, agingTab, yearBucket]);

  const safeIdx = useMemo(() => {
    if (displayedWines.length === 0) return -1;
    if (!selectedId) return 0;
    const found = displayedWines.findIndex((w) => w.id === selectedId);
    return found >= 0 ? found : 0;
  }, [displayedWines, selectedId]);

  const activeWine = safeIdx >= 0 ? displayedWines[safeIdx] : null;

  useEffect(() => {
    if (displayedWines.length > 0 && (!selectedId || !displayedWines.some((w) => w.id === selectedId))) {
      setSelectedId(displayedWines[0].id);
    }
  }, [displayedWines, selectedId]);

  const setActiveByIndex = useCallback(
    (nextIdx: number) => {
      if (displayedWines.length === 0) return;
      const clamped = Math.max(0, Math.min(displayedWines.length - 1, nextIdx));
      setSelectedId(displayedWines[clamped].id);
    },
    [displayedWines]
  );

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLDivElement>) => {
      if (displayedWines.length === 0 || safeIdx < 0) return;
      if (e.key === "ArrowRight") {
        e.preventDefault();
        setActiveByIndex(safeIdx + 1);
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        setActiveByIndex(safeIdx - 1);
      } else if (e.key === "Home") {
        e.preventDefault();
        setActiveByIndex(0);
      } else if (e.key === "End") {
        e.preventDefault();
        setActiveByIndex(displayedWines.length - 1);
      } else if (e.key === "Enter" && activeWine) {
        e.preventDefault();
        onSelectWine(activeWine);
      }
    },
    [displayedWines.length, safeIdx, setActiveByIndex, activeWine, onSelectWine]
  );

  const lastEvent = activeWine?.cellarEvents[0] ?? null;

  const stagePebbles = useMemo(() => {
    if (!activeWine) return null;
    const prevWine = safeIdx > 0 ? displayedWines[safeIdx - 1] : null;
    const nextWine = safeIdx >= 0 && safeIdx < displayedWines.length - 1 ? displayedWines[safeIdx + 1] : null;
    const activeSeed = `${activeWine.id}|${activeWine.title}`;
    const [gStart, gEnd] = compileDuotonePebble(
      [resolveAgingPebbleColor(activeWine.agingClass, polarity)],
      polarity,
      "tonal-1"
    );
    return {
      centerPath: generateFourierPebble({ seed: activeSeed, cx: 400, cy: 185, rx: 112, ry: 122 }).path,
      gStart,
      gEnd,
      leftPath: prevWine
        ? generateFourierPebble({ seed: `${prevWine.id}|${prevWine.title}`, cx: 185, cy: 192, rx: 74, ry: 82 }).path
        : null,
      leftFill: prevWine ? compilePastelPebble(resolveAgingPebbleColor(prevWine.agingClass, polarity), polarity) : null,
      rightPath: nextWine
        ? generateFourierPebble({ seed: `${nextWine.id}|${nextWine.title}`, cx: 615, cy: 192, rx: 74, ry: 82 }).path
        : null,
      rightFill: nextWine ? compilePastelPebble(resolveAgingPebbleColor(nextWine.agingClass, polarity), polarity) : null,
    };
  }, [activeWine, displayedWines, safeIdx, polarity]);

  return (
    <section
      ref={stageRef}
      tabIndex={0}
      onKeyDown={handleKeyDown}
      onTouchStart={(e) => {
        touchStartXRef.current = e.touches[0]?.clientX ?? null;
      }}
      onTouchEnd={(e) => {
        if (touchStartXRef.current === null) return;
        const dx = (e.changedTouches[0]?.clientX ?? touchStartXRef.current) - touchStartXRef.current;
        touchStartXRef.current = null;
        if (Math.abs(dx) >= 36) {
          setActiveByIndex(safeIdx + (dx < 0 ? 1 : -1));
        }
      }}
      aria-label="3D Wine Cellar Rack"
      data-testid="cellar-rack-layout"
      style={{ background: "var(--rack-stage-bg)" }}
      className="relative overflow-hidden rounded-[22px] border border-[var(--gallery-hairline)] text-foreground select-none focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]"
    >
      {/* Top Tier Filter Strip */}
      <div className="relative z-20 flex flex-wrap items-center justify-between gap-2 px-4 sm:px-6 pt-4 pb-2 border-b border-[var(--gallery-hairline)]">
        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Rack shelf tier filter">
          {hasAgingClasses ? (
            (
              [
                { id: "all", label: "All", count: agingCounts.all },
                { id: "improve", label: "Will Improve", count: agingCounts.improve },
                { id: "peak", label: "At Peak", count: agingCounts.peak },
                { id: "fresh", label: "Drink Fresh", count: agingCounts.fresh },
              ] as const
            )
              .filter((t) => t.id === "all" || t.count > 0)
              .map((t) => {
                const active = agingTab === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setAgingTab(t.id)}
                    className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-medium border transition-colors duration-150 cursor-pointer ${
                      active
                        ? "bg-foreground text-background border-transparent"
                        : "bg-card/80 text-muted-foreground border-border hover:text-foreground"
                    }`}
                  >
                    {t.id !== "all" && (
                      <span
                        className={`w-1.5 h-1.5 rounded-full ${
                          active ? "bg-current opacity-85" : AGING_DOT_CLASS[t.id]
                        }`}
                        aria-hidden="true"
                      />
                    )}
                    <span>{t.label}</span>
                    <span className="font-mono tabular-nums opacity-75">{t.count}</span>
                  </button>
                );
              })
          ) : (
            <>
              <button
                type="button"
                aria-pressed={yearBucket === "all"}
                onClick={() => setYearBucket("all")}
                className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-medium border transition-colors duration-150 cursor-pointer ${
                  yearBucket === "all"
                    ? "bg-foreground text-background border-transparent"
                    : "bg-card/80 text-muted-foreground border-border hover:text-foreground"
                }`}
              >
                <span>All Years</span>
                <span className="font-mono tabular-nums opacity-75">{yearBucketCounts.all}</span>
              </button>
              {YEAR_BUCKETS.filter((b) => yearBucketCounts[b.id] > 0).map((b) => {
                const active = yearBucket === b.id;
                return (
                  <button
                    key={b.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setYearBucket(b.id)}
                    className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-medium border transition-colors duration-150 cursor-pointer ${
                      active
                        ? "bg-foreground text-background border-transparent"
                        : "bg-card/80 text-muted-foreground border-border hover:text-foreground"
                    }`}
                  >
                    <span>{b.label}</span>
                    <span className="font-mono tabular-nums opacity-75">{yearBucketCounts[b.id]}</span>
                  </button>
                );
              })}
            </>
          )}
        </div>

        <div className="flex items-center gap-2">
          {showStockTabs && (
            <div className="inline-flex rounded-full border border-border bg-card/85 p-0.5 text-xs">
              {(
                [
                  { id: "in_stock", label: `In Stock (${wines.filter((w) => w.bottleQty > 0).length})` },
                  { id: "empty", label: `Drunk (${wines.filter((w) => w.bottleQty === 0).length})` },
                  { id: "all", label: `All (${wines.length})` },
                ] as const
              ).map((tab) => {
                const active = boardStock === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => {
                      setBoardStock(tab.id);
                      setAgingTab("all");
                      setYearBucket("all");
                    }}
                    className={`px-2.5 py-1 rounded-full font-medium transition-colors duration-150 cursor-pointer ${
                      active ? "bg-[var(--brand)] text-[var(--brand-foreground)]" : "text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>
          )}

          <span className="hidden sm:inline-block font-mono tabular-nums text-xs text-muted-foreground">
            {displayedWines.length > 0 ? `${safeIdx + 1} / ${displayedWines.length}` : "0 / 0"}
          </span>
        </div>
      </div>

      {/* Main Planar-3D WebGL Bottle Stage with Organic Fourier Maturity Pebbles */}
      <div className="relative overflow-hidden">
        {stagePebbles && (
          <div className="pointer-events-none absolute inset-0 z-0 flex items-center justify-center" aria-hidden="true">
            <svg
              viewBox="0 0 800 380"
              preserveAspectRatio="xMidYMid meet"
              className="w-full h-full max-w-4xl"
            >
              <defs>
                <linearGradient id={`${stageGradId}-active`} x1="0" y1="0" x2="1" y2="1">
                  <stop offset="0%" stopColor={stagePebbles.gStart} />
                  <stop offset="100%" stopColor={stagePebbles.gEnd} />
                </linearGradient>
              </defs>
              {stagePebbles.leftPath && stagePebbles.leftFill && (
                <path d={stagePebbles.leftPath} fill={stagePebbles.leftFill} opacity={0.62} stroke="none" />
              )}
              {stagePebbles.rightPath && stagePebbles.rightFill && (
                <path d={stagePebbles.rightPath} fill={stagePebbles.rightFill} opacity={0.62} stroke="none" />
              )}
              <path
                d={stagePebbles.centerPath}
                fill={`url(#${stageGradId}-active)`}
                stroke="none"
              />
            </svg>
            <div className="asp-horizon-line absolute inset-x-6 bottom-[12%] h-px border-t border-[var(--sys-hairline)]" />
          </div>
        )}
        <div className="relative z-10">
          {displayedWines.length === 0 ? (
            <div className="flex h-[320px] items-center justify-center text-xs text-muted-foreground">
              No bottles in this rack filter.
            </div>
          ) : webglUnavailable && activeWine ? (
            <WebglFallbackBottle wine={activeWine} />
          ) : (
            <VirtualCellarRack3D
              wines={displayedWines}
              activeIndex={safeIdx}
              onSelectIndex={setActiveByIndex}
              onActivateActiveItem={(idx) => {
                const target = displayedWines[idx];
                if (target) onSelectWine(target);
              }}
              onWebglUnavailable={() => setWebglUnavailable(true)}
              compact={compact}
            />
          )}
        </div>

        {/* Left & Right Stage Navigation Chevrons */}
        {safeIdx > 0 && (
          <button
            type="button"
            onClick={() => setActiveByIndex(safeIdx - 1)}
            aria-label="Previous bottle"
            className="hidden sm:flex items-center justify-center absolute left-3 top-1/2 -translate-y-1/2 z-20 w-9 h-9 rounded-full border border-border bg-card text-foreground hover:border-[var(--brand)] transition-colors duration-150 cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
        )}
        {safeIdx >= 0 && safeIdx < displayedWines.length - 1 && (
          <button
            type="button"
            onClick={() => setActiveByIndex(safeIdx + 1)}
            aria-label="Next bottle"
            className="hidden sm:flex items-center justify-center absolute right-3 top-1/2 -translate-y-1/2 z-20 w-9 h-9 rounded-full border border-border bg-card text-foreground hover:border-[var(--brand)] transition-colors duration-150 cursor-pointer"
          >
            <ArrowRight className="w-4 h-4" />
          </button>
        )}
      </div>

      {/* Flush Sommelier Museum Dock & Hairline Scrubber */}
      {activeWine && (
        <div
          data-testid="rack-active-strip"
          className="relative z-20 px-4 sm:px-6 pt-3 pb-4 border-t border-[var(--gallery-hairline)] bg-card space-y-3"
        >
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="min-w-0 flex-1 space-y-1">
              <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
                {activeWine.winery && (
                  <span className="text-xs font-mono uppercase tracking-wider text-muted-foreground">
                    {activeWine.winery}
                  </span>
                )}
                <h3 className="font-serif-editorial text-xl sm:text-2xl font-bold leading-tight text-foreground">
                  {activeWine.title}
                </h3>
                {activeWine.vintage && (
                  <span className="font-mono font-semibold text-base tabular-nums text-[var(--brand)]">
                    {activeWine.vintage}
                  </span>
                )}
                {activeWine.agingClass && (
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full border border-[var(--gallery-hairline)] bg-[var(--well-surface)] text-xs text-foreground">
                    <span
                      className={`w-1.5 h-1.5 rounded-full ${AGING_DOT_CLASS[activeWine.agingClass]}`}
                      aria-hidden="true"
                    />
                    <span>
                      {AGING_LABELS[activeWine.agingClass]}
                      {activeWine.peakWindow ? ` · ${activeWine.peakWindow}` : ""}
                    </span>
                  </span>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                {(activeWine.region || activeWine.country) && (
                  <span>
                    {[activeWine.region, activeWine.country].filter(Boolean).join(", ")}
                  </span>
                )}
                {activeWine.cellarPairings.length > 0 && (
                  <span className="inline-flex items-center gap-1">
                    <UtensilsCrossed className="w-3 h-3 text-[var(--brand)] shrink-0" aria-hidden="true" />
                    <span>{activeWine.cellarPairings.slice(0, 2).join(" · ")}</span>
                  </span>
                )}
                {lastEvent && (
                  <span className="font-mono text-xs text-foreground/80">
                    {lastEvent.type === "drank" ? "Drank" : "Gifted"} {lastEvent.date}
                    {lastEvent.note ? ` · ${lastEvent.note}` : ""}
                  </span>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-1.5 shrink-0">
              {onAdjustBottle && (
                <div className="inline-flex items-center rounded-full border border-border bg-[var(--well-surface)]">
                  <button
                    type="button"
                    disabled={busyWineId === activeWine.id || activeWine.bottleQty <= 0}
                    onClick={() => onAdjustBottle(activeWine, -1)}
                    aria-label={`Decrease bottles for ${activeWine.title}`}
                    className="p-1.5 text-muted-foreground hover:text-foreground disabled:opacity-35 cursor-pointer"
                  >
                    <Minus className="w-3 h-3" />
                  </button>
                  <span className="px-2 text-xs font-mono tabular-nums font-medium">
                    {activeWine.bottleQty} btl
                  </span>
                  <button
                    type="button"
                    disabled={busyWineId === activeWine.id}
                    onClick={() => onAdjustBottle(activeWine, 1)}
                    aria-label={`Increase bottles for ${activeWine.title}`}
                    className="p-1.5 text-muted-foreground hover:text-foreground disabled:opacity-35 cursor-pointer"
                  >
                    <Plus className="w-3 h-3" />
                  </button>
                </div>
              )}

              {onOpenEventDialog && (
                <>
                  <button
                    type="button"
                    onClick={() => onOpenEventDialog(activeWine, "drank")}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-medium border border-border bg-card hover:border-[var(--brand)] hover:text-[var(--brand)] transition-colors duration-150 cursor-pointer"
                  >
                    <GlassWater className="w-3 h-3" aria-hidden="true" />
                    <span>Drank</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onOpenEventDialog(activeWine, "gifted")}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-medium border border-border bg-card hover:border-[var(--brand)] hover:text-[var(--brand)] transition-colors duration-150 cursor-pointer"
                  >
                    <Gift className="w-3 h-3" aria-hidden="true" />
                    <span>Gifted</span>
                  </button>
                </>
              )}

              {onShareWine && (
                <button
                  type="button"
                  onClick={() => onShareWine(activeWine)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-medium border border-[var(--gallery-hairline)] bg-card hover:border-[var(--brand)] hover:text-[var(--brand)] transition-colors duration-150 cursor-pointer"
                >
                  <Share2 className="w-3 h-3" aria-hidden="true" />
                  <span>Share</span>
                </button>
              )}

              <button
                type="button"
                data-testid="rack-open-sommelier"
                onClick={() => onSelectWine(activeWine)}
                className="inline-flex items-center gap-1 px-3 py-1 rounded-full text-xs font-medium bg-[var(--brand)] text-[var(--brand-foreground)] hover:opacity-90 transition-opacity duration-150 cursor-pointer"
              >
                <Eye className="w-3 h-3" aria-hidden="true" />
                <span>Open Sommelier →</span>
              </button>
            </div>
          </div>

          {displayedWines.length > 1 && (
            <HairlineTickRuler
              total={displayedWines.length}
              activeIndex={safeIdx}
              onChange={setActiveByIndex}
              ruleColor="var(--gallery-hairline)"
              tickColor="var(--line-strong)"
              ariaLabel="Scrub Wine Cellar Rack"
            />
          )}
        </div>
      )}
    </section>
  );
}
