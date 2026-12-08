"use client";

import React, { useId, useMemo, useRef, useState } from "react";
import { Eye, Gift, GlassWater, Minus, Plus, UtensilsCrossed } from "lucide-react";
import type { CellarWineView, WineAgingClass } from "@/lib/v2/api/cellar";

export type RackGroupBy = "aging" | "style" | "country";

export interface CellarRackLayoutProps {
  wines: CellarWineView[];
  busyWineId: string | null;
  onSelectWine: (wine: CellarWineView) => void;
  onAdjustBottle: (wine: CellarWineView, delta: number) => void;
  onOpenEventDialog: (wine: CellarWineView, type: "drank" | "gifted") => void;
}

interface RackBucket {
  id: string;
  title: string;
  subtitle: string;
  dotClass?: string;
  wines: CellarWineView[];
}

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

const STYLE_BUCKETS: Array<{ key: string; title: string; subtitle: string }> = [
  { key: "sparkling", title: "Sparkling & Champagne", subtitle: "Fine perlage and celebratory bottles" },
  { key: "white", title: "White", subtitle: "Crisp mineral and barrel-aged whites" },
  { key: "rose", title: "Rosé", subtitle: "Vibrant dry pink pours" },
  { key: "orange", title: "Orange & Skin-Contact", subtitle: "Textural amber and amphora wines" },
  { key: "red", title: "Red", subtitle: "Cellar reds and daily table bottles" },
  { key: "dessert", title: "Sweet & Dessert", subtitle: "Late harvest and sweet aromatic cuvées" },
  { key: "other", title: "Other Styles", subtitle: "Mixed or uncategorized cuvées" },
];

function normalizeStyleKey(colorStyle: string | null | undefined): string {
  const s = (colorStyle ?? "").trim().toLowerCase();
  if (!s) return "other";
  if (s.includes("sparkling") || s.includes("champagne") || s.includes("prosecco") || s.includes("cava")) {
    return "sparkling";
  }
  if (s.includes("orange") || s.includes("skin-contact")) return "orange";
  if (s.includes("ros")) return "rose";
  if (s.includes("sweet") || s.includes("dessert")) return "dessert";
  if (s.includes("white")) return "white";
  if (s.includes("red")) return "red";
  return "other";
}

function resolveGlassTint(colorStyle: string | null | undefined): string {
  const key = normalizeStyleKey(colorStyle);
  if (key === "white" || key === "sparkling") {
    return "color-mix(in srgb, var(--brand) 26%, var(--foreground) 74%)";
  }
  if (key === "rose") {
    return "color-mix(in srgb, var(--caution) 24%, var(--foreground) 76%)";
  }
  if (key === "orange" || key === "dessert") {
    return "color-mix(in srgb, var(--caution) 36%, var(--foreground) 64%)";
  }
  return "color-mix(in srgb, var(--foreground) 84%, var(--background) 16%)";
}

function RackEndBracket({
  side,
  gradientId,
}: {
  side: "left" | "right";
  gradientId: string;
}) {
  const isRight = side === "right";
  const tiltDeg = isRight ? -20 : 20;
  return (
    <div
      aria-hidden="true"
      className={`hidden sm:block pointer-events-none shrink-0 self-end w-10 h-[174px] mb-1 z-[5] ${
        isRight ? "-ml-2" : "-mr-2"
      }`}
      style={{
        transform: `translateZ(6px) rotateY(${tiltDeg}deg)${isRight ? " scaleX(-1)" : ""}`,
        transformOrigin: isRight ? "right bottom" : "left bottom",
      }}
    >
      <svg
        viewBox="0 0 48 180"
        fill="none"
        className="w-full h-full drop-shadow-[0_6px_10px_rgba(0,0,0,0.22)]"
      >
        <path
          d="M8 24 C10 18, 16 16, 20 22 L28 48 C34 68, 36 108, 38 148 L44 156 C46 160, 42 166, 36 166 L10 160 C5 158, 4 152, 6 146 C12 122, 13 88, 10 56 Z"
          fill={`url(#${gradientId})`}
          stroke="var(--rack-metal-hi)"
          strokeWidth="1.25"
        />
        <path
          d="M15 44 C20 74, 21 112, 18 144 L29 148 C30 112, 28 74, 22 48 Z"
          fill="var(--well-surface)"
          fillOpacity="0.45"
        />
        <circle cx="14" cy="24" r="2.6" fill="var(--rack-metal-hi)" stroke="var(--rack-metal-lo)" strokeWidth="0.9" />
        <circle cx="38" cy="158" r="2.6" fill="var(--rack-metal-hi)" stroke="var(--rack-metal-lo)" strokeWidth="0.9" />
        <circle cx="10" cy="153" r="2.2" fill="var(--rack-metal-hi)" stroke="var(--rack-metal-lo)" strokeWidth="0.9" />
      </svg>
    </div>
  );
}

function HistoricalBottleSilhouette({ wine }: { wine: CellarWineView }) {
  const tint = resolveGlassTint(wine.colorStyle);
  return (
    <div className="relative w-full h-full flex items-end justify-center select-none pointer-events-none px-1.5">
      <svg
        viewBox="0 0 84 210"
        className="w-full h-full overflow-visible"
        aria-hidden="true"
      >
        {/* Foil capsule & neck */}
        <path
          d="M35 8 C35 5, 49 5, 49 8 L49 34 L35 34 Z"
          fill="var(--rack-metal-lo)"
        />
        <rect x="33.5" y="10" width="17" height="3.5" rx="1.5" fill="var(--rack-metal-hi)" />
        {/* Bottle body */}
        <path
          d="M35 34 L35 52 C35 66, 17 75, 17 94 L17 195 C17 201, 22 204, 28 204 L56 204 C62 204, 67 201, 67 195 L67 94 C67 75, 49 66, 49 52 L49 34 Z"
          fill={tint}
          stroke="var(--rack-metal-hi)"
          strokeOpacity="0.45"
          strokeWidth="1.2"
        />
        {/* Specular vertical glass highlight */}
        <path
          d="M24 94 L24 192"
          stroke="white"
          strokeOpacity="0.18"
          strokeWidth="2.5"
          strokeLinecap="round"
        />
      </svg>
      {/* Clean typographic front label band */}
      <div
        className="absolute left-1/2 -translate-x-1/2 bottom-[22%] w-[56%] px-1.5 py-2 rounded-[3px] border border-[var(--gallery-hairline)] bg-[var(--card)] text-[var(--foreground)] text-center shadow-sm"
      >
        {wine.winery && (
          <p className="text-[8px] font-mono uppercase tracking-wider text-[var(--muted-foreground)] truncate leading-tight">
            {wine.winery}
          </p>
        )}
        <p className="font-serif-editorial text-[10px] font-medium leading-tight line-clamp-2 mt-0.5">
          {wine.title}
        </p>
        <p className="text-[8px] font-mono tabular-nums text-[var(--brand)] mt-0.5 leading-none">
          {wine.vintage ?? "NV"}
        </p>
      </div>
    </div>
  );
}

function RackTierRow({
  bucket,
  activeWineId,
  onActivateWine,
  onSelectWine,
}: {
  bucket: RackBucket;
  activeWineId: string | null;
  onActivateWine: (wineId: string) => void;
  onSelectWine: (wine: CellarWineView) => void;
}) {
  const assemblyRef = useRef<HTMLDivElement | null>(null);
  const gradId = useId().replace(/:/g, "");
  const totalBottles = bucket.wines.reduce((sum, w) => sum + Math.max(0, w.bottleQty), 0);

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === "touch" || !assemblyRef.current) return;
    const rect = e.currentTarget.getBoundingClientRect();
    if (rect.width <= 0) return;
    const ratio = (e.clientX - rect.left) / rect.width - 0.5;
    const deg = Math.max(-4, Math.min(4, ratio * 8));
    assemblyRef.current.style.setProperty("--rack-tilt-y", `${deg.toFixed(2)}deg`);
  };

  const handlePointerLeave = () => {
    if (!assemblyRef.current) return;
    assemblyRef.current.style.setProperty("--rack-tilt-y", "0deg");
  };

  return (
    <section aria-label={bucket.title} className="space-y-2.5">
      {/* Flush Editorial Tier Header */}
      <div className="flex flex-wrap items-baseline justify-between gap-2 px-1">
        <div className="flex items-center gap-2 min-w-0">
          {bucket.dotClass && (
            <span className={`w-2 h-2 rounded-full shrink-0 ${bucket.dotClass}`} aria-hidden="true" />
          )}
          <h2 className="font-serif-editorial text-lg sm:text-xl font-medium text-foreground truncate">
            {bucket.title}
          </h2>
          <span className="text-xs font-mono tabular-nums text-muted-foreground shrink-0">
            {totalBottles} btl · {bucket.wines.length} {bucket.wines.length === 1 ? "label" : "labels"}
          </span>
        </div>
        <p className="text-xs text-muted-foreground hidden sm:block">{bucket.subtitle}</p>
      </div>

      {/* 3D Presentation Rack Stage */}
      <div
        onPointerMove={handlePointerMove}
        onPointerLeave={handlePointerLeave}
        className="cellar-rack-stage rounded-2xl border border-[var(--gallery-hairline)] overflow-x-auto"
      >
        <svg className="sr-only" width="0" height="0" aria-hidden="true">
          <defs>
            <linearGradient id={gradId} x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="var(--rack-metal-hi)" />
              <stop offset="52%" stopColor="var(--rack-metal-mid)" />
              <stop offset="100%" stopColor="var(--rack-metal-lo)" />
            </linearGradient>
          </defs>
        </svg>

        <div
          ref={assemblyRef}
          className="cellar-rack-assembly min-w-max mx-auto px-6 sm:px-10 pt-10 pb-8 relative flex items-end justify-center"
        >
          {/* Rear Neck Support Rail (z-[1], behind necks in 3D space) */}
          <div
            aria-hidden="true"
            className="cellar-rack-rail absolute left-8 right-8 sm:left-14 sm:right-14 top-[39%] h-2.5 rounded-full z-[1] pointer-events-none"
            style={{ transform: "translateZ(-26px)" }}
          />

          <RackEndBracket side="left" gradientId={gradId} />

          {/* Bottles Row (no z-index stacking context so z-30 lifted slots rise above z-20 front heel rail) */}
          <div className="flex items-end justify-center gap-1 sm:gap-2 px-1 sm:px-3">
            {bucket.wines.map((wine) => {
              const isActive = activeWineId === wine.id;
              const isEmpty = wine.bottleQty === 0;
              const extraCopies = wine.bottleQty > 1 ? Math.min(2, wine.bottleQty - 1) : 0;

              return (
                <button
                  key={wine.id}
                  type="button"
                  data-testid={`rack-bottle-${wine.id}`}
                  data-lifted={isActive ? "true" : "false"}
                  aria-label={`${wine.title}${wine.vintage ? ` ${wine.vintage}` : ""}, ${wine.bottleQty} bottle${wine.bottleQty === 1 ? "" : "s"}`}
                  onMouseEnter={() => onActivateWine(wine.id)}
                  onFocus={() => onActivateWine(wine.id)}
                  onClick={() => {
                    const isTouchOnly =
                      typeof window !== "undefined" &&
                      window.matchMedia("(hover: none)").matches;
                    if (isTouchOnly && !isActive) {
                      onActivateWine(wine.id);
                      return;
                    }
                    onSelectWine(wine);
                  }}
                  className={`cellar-rack-slot relative group shrink-0 w-[86px] sm:w-[102px] md:w-[112px] h-[196px] sm:h-[224px] flex flex-col items-center justify-end focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)] rounded-xl cursor-pointer ${
                    isActive ? "z-30" : "z-10"
                  } ${isEmpty ? "opacity-75" : ""}`}
                >
                  {/* Multi-bottle depth silhouettes for bottleQty > 1 */}
                  {wine.imageUrl && extraCopies >= 2 && (
                    <img
                      src={wine.imageUrl}
                      alt=""
                      aria-hidden="true"
                      loading="lazy"
                      className="absolute inset-0 w-full h-full object-contain translate-x-3 -translate-y-2 opacity-15 brightness-75 select-none pointer-events-none"
                    />
                  )}
                  {wine.imageUrl && extraCopies >= 1 && (
                    <img
                      src={wine.imageUrl}
                      alt=""
                      aria-hidden="true"
                      loading="lazy"
                      className="absolute inset-0 w-full h-full object-contain translate-x-1.5 -translate-y-1 opacity-30 brightness-75 select-none pointer-events-none"
                    />
                  )}

                  {/* Primary Bottle Cutout or Historical Silhouette */}
                  <div className="relative w-full h-full">
                    {wine.imageUrl ? (
                      <img
                        src={wine.imageUrl}
                        alt={wine.title}
                        loading="lazy"
                        className="w-full h-full object-contain select-none pointer-events-none"
                      />
                    ) : (
                      <HistoricalBottleSilhouette wine={wine} />
                    )}

                    {wine.bottleQty > 1 && (
                      <span
                        className="absolute right-1.5 bottom-6 px-1.5 py-0.5 rounded-full text-[10px] font-mono tabular-nums font-medium bg-card/90 text-foreground border border-border shadow-sm"
                      >
                        ×{wine.bottleQty}
                      </span>
                    )}
                  </div>

                  {/* Resting Vintage + Aging Dot tucked cleanly along heel */}
                  <span
                    className={`mt-1 inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[10px] font-mono tabular-nums transition-colors duration-150 ${
                      isActive
                        ? "bg-[var(--brand)] text-[var(--brand-foreground)] font-medium"
                        : "text-muted-foreground"
                    }`}
                  >
                    {wine.agingClass && !isActive && (
                      <span
                        className={`w-1.5 h-1.5 rounded-full ${AGING_DOT_CLASS[wine.agingClass]}`}
                        aria-hidden="true"
                      />
                    )}
                    <span>{wine.vintage ?? "NV"}</span>
                  </span>
                </button>
              );
            })}
          </div>

          <RackEndBracket side="right" gradientId={gradId} />

          {/* Front Heel Retention Rail (z-20, in front of resting bottles at z-10, behind lifted z-30) */}
          <div
            aria-hidden="true"
            className="cellar-rack-rail absolute left-8 right-8 sm:left-14 sm:right-14 bottom-10 h-3 rounded-full z-20 pointer-events-none"
            style={{ transform: "translateZ(18px)" }}
          />
        </div>
      </div>
    </section>
  );
}

export function CellarRackLayout({
  wines,
  busyWineId,
  onSelectWine,
  onAdjustBottle,
  onOpenEventDialog,
}: CellarRackLayoutProps) {
  const [groupBy, setGroupBy] = useState<RackGroupBy>("aging");
  const [selectedWineId, setSelectedWineId] = useState<string | null>(wines[0]?.id ?? null);

  const buckets = useMemo<RackBucket[]>(() => {
    if (wines.length === 0) return [];

    if (groupBy === "aging") {
      const improve = wines.filter((w) => w.agingClass === "improve");
      const peak = wines.filter((w) => w.agingClass === "peak");
      const fresh = wines.filter((w) => w.agingClass === "fresh");
      const archive = wines.filter((w) => !w.agingClass);
      return [
        {
          id: "improve",
          title: "Lay Down · Will Improve",
          subtitle: "Cellar to develop complexity",
          dotClass: AGING_DOT_CLASS.improve,
          wines: improve,
        },
        {
          id: "peak",
          title: "Ready Now · At Peak",
          subtitle: "In optimal drinking window",
          dotClass: AGING_DOT_CLASS.peak,
          wines: peak,
        },
        {
          id: "fresh",
          title: "Drink Fresh",
          subtitle: "Best enjoyed young and vibrant",
          dotClass: AGING_DOT_CLASS.fresh,
          wines: fresh,
        },
        {
          id: "archive",
          title: "Archive & Tasting History",
          subtitle: "Past pours logged from your cellar journal",
          wines: archive,
        },
      ].filter((b) => b.wines.length > 0);
    }

    if (groupBy === "style") {
      const map = new Map<string, CellarWineView[]>();
      for (const w of wines) {
        const key = normalizeStyleKey(w.colorStyle);
        const list = map.get(key) ?? [];
        list.push(w);
        map.set(key, list);
      }
      return STYLE_BUCKETS.map((spec) => ({
        id: spec.key,
        title: spec.title,
        subtitle: spec.subtitle,
        wines: map.get(spec.key) ?? [],
      })).filter((b) => b.wines.length > 0);
    }

    const byCountry = new Map<string, CellarWineView[]>();
    for (const w of wines) {
      const country = w.country?.trim() || "Other Origins";
      const list = byCountry.get(country) ?? [];
      list.push(w);
      byCountry.set(country, list);
    }
    return Array.from(byCountry.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([country, list]) => ({
        id: `country-${country}`,
        title: country,
        subtitle: "Regional shelf grouping",
        wines: list,
      }));
  }, [wines, groupBy]);

  const orderedWines = useMemo(() => buckets.flatMap((b) => b.wines), [buckets]);

  const activeWine = useMemo(() => {
    if (orderedWines.length === 0) return null;
    if (selectedWineId) {
      const match = orderedWines.find((w) => w.id === selectedWineId);
      if (match) return match;
    }
    return orderedWines[0];
  }, [orderedWines, selectedWineId]);

  const activeWineId = activeWine?.id ?? null;

  return (
    <div data-testid="cellar-rack-layout" className="space-y-6">
      {/* Flush Grouping Control Bar + Active Bottle Sommelier Strip */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3 pb-4 border-b border-[var(--gallery-hairline)]">
        <div
          className="inline-flex rounded-full border border-border bg-card p-0.5 text-xs self-start shrink-0"
          role="group"
          aria-label="Group cellar racks by"
        >
          {(
            [
              { id: "aging", label: "By Aging" },
              { id: "style", label: "By Style" },
              { id: "country", label: "By Country" },
            ] as const
          ).map((opt) => {
            const active = groupBy === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                aria-pressed={active}
                onClick={() => setGroupBy(opt.id)}
                className={`px-3 py-1 rounded-full font-medium transition-colors duration-150 cursor-pointer ${
                  active
                    ? "bg-foreground text-background"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>

        {activeWine && (
          <div
            data-testid="rack-active-strip"
            className="flex flex-wrap items-center justify-between gap-3 flex-1 min-w-0 lg:pl-4 lg:border-l lg:border-[var(--gallery-hairline)]"
          >
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2 flex-wrap">
                {activeWine.winery && (
                  <span className="text-xs text-muted-foreground truncate max-w-[180px]">
                    {activeWine.winery}
                  </span>
                )}
                <span className="font-serif-editorial text-base font-medium text-foreground truncate">
                  {activeWine.title}
                </span>
                {activeWine.vintage && (
                  <span className="font-mono tabular-nums text-xs text-[var(--brand)] font-medium">
                    {activeWine.vintage}
                  </span>
                )}
                {activeWine.agingClass && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full border border-[var(--gallery-hairline)] bg-[var(--well-surface)] text-[11px] text-foreground/85">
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
              {activeWine.cellarPairings.length > 0 && (
                <p className="text-[11px] text-muted-foreground mt-0.5 flex items-center gap-1 truncate">
                  <UtensilsCrossed className="w-3 h-3 shrink-0 text-[var(--brand)]" aria-hidden="true" />
                  <span className="truncate">{activeWine.cellarPairings.slice(0, 2).join(" · ")}</span>
                </p>
              )}
            </div>

            <div className="flex items-center gap-1.5 shrink-0 flex-wrap">
              <div className="inline-flex items-center rounded-full border border-[var(--gallery-hairline)] bg-[var(--well-surface)]">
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

              <button
                type="button"
                onClick={() => onOpenEventDialog(activeWine, "drank")}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-medium border border-[var(--gallery-hairline)] bg-card hover:border-[var(--brand)] hover:text-[var(--brand)] transition-colors duration-150 cursor-pointer"
              >
                <GlassWater className="w-3 h-3" aria-hidden="true" />
                <span>Drank</span>
              </button>

              <button
                type="button"
                onClick={() => onOpenEventDialog(activeWine, "gifted")}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-medium border border-[var(--gallery-hairline)] bg-card hover:border-[var(--brand)] hover:text-[var(--brand)] transition-colors duration-150 cursor-pointer"
              >
                <Gift className="w-3 h-3" aria-hidden="true" />
                <span>Gifted</span>
              </button>

              <button
                type="button"
                onClick={() => onSelectWine(activeWine)}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-medium bg-[var(--brand)] text-[var(--brand-foreground)] hover:opacity-90 transition-opacity duration-150 cursor-pointer"
              >
                <Eye className="w-3 h-3" aria-hidden="true" />
                <span>Inspect</span>
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Stacked 3D Racks */}
      <div className="space-y-8">
        {buckets.map((bucket) => (
          <RackTierRow
            key={bucket.id}
            bucket={bucket}
            activeWineId={activeWineId}
            onActivateWine={setSelectedWineId}
            onSelectWine={onSelectWine}
          />
        ))}
      </div>
    </div>
  );
}
