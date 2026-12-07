"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, Disc3, AudioLines, ListMusic } from "lucide-react";
import type { CardData } from "@/components/cards/PolymorphicCard";
import { HairlineTickRuler } from "@/components/ui/HairlineTickRuler";
import {
  formatSpineMeta,
  getDeterministicClothPalette,
  resolveSameOriginImageUrl,
} from "@/lib/press/archetypes";

export interface VinylCrateLayoutProps {
  items: CardData[];
  onOpenObject: (card: CardData, presentation?: "standard" | "press") => void;
  shelfLabel?: string;
  compact?: boolean;
}

type MusicKind = "album" | "track" | "playlist";

function resolveMusicKind(card: CardData): MusicKind {
  const csd =
    card.entity?.coreStructuredData && typeof card.entity.coreStructuredData === "object"
      ? (card.entity.coreStructuredData as Record<string, any>)
      : {};
  const ext =
    card.entity?.extendedAttributes && typeof card.entity.extendedAttributes === "object"
      ? (card.entity.extendedAttributes as Record<string, any>)
      : {};
  const v2Sub = typeof ext.v2Subtype === "string" ? ext.v2Subtype.toLowerCase() : "";
  const mType = typeof csd.musicType === "string" ? csd.musicType.toLowerCase() : "";
  const tp = String(card.entity?.typePath || card.save?.typePath || "").toLowerCase();

  if (v2Sub === "playlist" || mType === "playlist" || tp.endsWith("/playlist")) {
    return "playlist";
  }
  if (v2Sub === "track" || mType === "track" || tp.endsWith("/song")) {
    return "track";
  }
  return "album";
}

const CRATE_WINDOW = 28;

export function VinylCrateLayout({
  items,
  onOpenObject,
  shelfLabel = "CURIO VINYL CRATE",
  compact = false,
}: VinylCrateLayoutProps) {
  const [typeFilter, setTypeFilter] = useState<"ALL" | "album" | "track">("ALL");
  const [spread, setSpread] = useState<number>(74);
  const [selectedId, setSelectedId] = useState<string | null>(items[0]?.save.id ?? null);

  const stageRef = useRef<HTMLDivElement | null>(null);
  const activeButtonRef = useRef<HTMLButtonElement | null>(null);
  const pinchStartDistRef = useRef<number | null>(null);
  const pinchStartSpreadRef = useRef<number>(74);
  const lastClickedProgrammaticRef = useRef<boolean>(false);

  const counts = useMemo(() => {
    let albums = 0;
    let tracks = 0;
    for (const it of items) {
      if (resolveMusicKind(it) === "track") tracks++;
      else albums++;
    }
    return { total: items.length, albums, tracks };
  }, [items]);

  const filteredItems = useMemo(() => {
    if (typeFilter === "ALL") return items;
    return items.filter((it) => {
      const k = resolveMusicKind(it);
      return typeFilter === "track" ? k === "track" : k !== "track";
    });
  }, [items, typeFilter]);

  const safeIdx = useMemo(() => {
    if (filteredItems.length === 0) return -1;
    if (!selectedId) return 0;
    const found = filteredItems.findIndex((it) => it.save.id === selectedId);
    return found >= 0 ? found : 0;
  }, [filteredItems, selectedId]);

  const activeCard = safeIdx >= 0 ? filteredItems[safeIdx] : null;
  const activeMeta = useMemo(
    () => (activeCard ? formatSpineMeta(activeCard) : null),
    [activeCard]
  );

  const setActiveByIndex = useCallback(
    (nextIdx: number) => {
      if (filteredItems.length === 0) return;
      const clamped = Math.max(0, Math.min(filteredItems.length - 1, nextIdx));
      lastClickedProgrammaticRef.current = true;
      setSelectedId(filteredItems[clamped].save.id);
    },
    [filteredItems]
  );

  useEffect(() => {
    if (!lastClickedProgrammaticRef.current) return;
    lastClickedProgrammaticRef.current = false;
    activeButtonRef.current?.scrollIntoView({
      behavior: "smooth",
      inline: "center",
      block: "nearest",
    });
  }, [safeIdx]);

  const visibleSlice = useMemo(() => {
    if (safeIdx < 0) return [];
    const start = Math.max(0, safeIdx - CRATE_WINDOW);
    const end = Math.min(filteredItems.length - 1, safeIdx + CRATE_WINDOW);
    const out: Array<{ card: CardData; index: number }> = [];
    for (let i = start; i <= end; i++) {
      out.push({ card: filteredItems[i], index: i });
    }
    return out;
  }, [filteredItems, safeIdx]);

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLDivElement>) => {
      if (filteredItems.length === 0 || safeIdx < 0) return;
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
        setActiveByIndex(filteredItems.length - 1);
      } else if (e.key === "Enter" && activeCard) {
        e.preventDefault();
        onOpenObject(activeCard, "standard");
      }
    },
    [filteredItems.length, safeIdx, setActiveByIndex, activeCard, onOpenObject]
  );

  const handleTouchStart = useCallback(
    (e: React.TouchEvent<HTMLDivElement>) => {
      if (e.touches.length === 2) {
        const dx = e.touches[0].clientX - e.touches[1].clientX;
        const dy = e.touches[0].clientY - e.touches[1].clientY;
        pinchStartDistRef.current = Math.hypot(dx, dy);
        pinchStartSpreadRef.current = spread;
      }
    },
    [spread]
  );

  const handleTouchMove = useCallback((e: React.TouchEvent<HTMLDivElement>) => {
    if (e.touches.length === 2 && pinchStartDistRef.current !== null) {
      const dx = e.touches[0].clientX - e.touches[1].clientX;
      const dy = e.touches[0].clientY - e.touches[1].clientY;
      const dist = Math.hypot(dx, dy);
      const delta = dist - pinchStartDistRef.current;
      const next = Math.max(0, Math.min(100, Math.round(pinchStartSpreadRef.current + delta * 0.65)));
      setSpread(next);
    }
  }, []);

  const handleTouchEnd = useCallback(() => {
    pinchStartDistRef.current = null;
  }, []);

  if (items.length === 0) {
    return (
      <div className="rounded-2xl border border-border bg-card px-6 py-16 text-center">
        <p className="font-serif-editorial text-xl text-muted-foreground">
          No records in this crate yet.
        </p>
      </div>
    );
  }

  const t = spread / 100;
  const isTightSpines = spread <= 22;
  const gapPx = -2 + t * 20;
  const angleDeg = 82 - t * 62;

  const activeCsd =
    activeCard?.entity?.coreStructuredData &&
    typeof activeCard.entity.coreStructuredData === "object"
      ? (activeCard.entity.coreStructuredData as Record<string, any>)
      : {};
  const activeExt =
    activeCard?.entity?.extendedAttributes &&
    typeof activeCard.entity.extendedAttributes === "object"
      ? (activeCard.entity.extendedAttributes as Record<string, any>)
      : {};
  const activeKind = activeCard ? resolveMusicKind(activeCard) : "album";
  const activeYear = activeCsd.releaseYear || activeCsd.year || null;
  const activeLabel = activeCsd.recordLabel || activeCsd.label || null;
  const activeStance = typeof activeExt.stance === "string" ? activeExt.stance : null;

  return (
    <section
      ref={stageRef}
      tabIndex={0}
      role="region"
      data-testid="vinyl-crate-layout"
      aria-label={`${shelfLabel}`}
      onKeyDown={handleKeyDown}
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={handleTouchEnd}
      className="relative w-full overflow-hidden rounded-2xl border border-border bg-card text-foreground outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand)] shadow-[var(--shadow-rest)]"
    >
      {/* Top Minimal Ledger & Filter Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 px-4 sm:px-6 py-3.5 border-b border-border bg-[var(--well-surface)] text-xs">
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          <span className="font-mono text-[11px] uppercase tracking-[0.14em] text-muted-foreground truncate">
            {shelfLabel}
          </span>

          {counts.albums > 0 && counts.tracks > 0 && (
            <div className="inline-flex items-center gap-1 ml-1 font-mono text-[11px]">
              {(
                [
                  { id: "ALL", label: "All", count: counts.total },
                  { id: "album", label: "Albums", count: counts.albums },
                  { id: "track", label: "Tracks", count: counts.tracks },
                ] as const
              ).map((pill) => {
                const active = typeFilter === pill.id;
                return (
                  <button
                    key={pill.id}
                    type="button"
                    data-testid={`crate-filter-${pill.id.toLowerCase()}`}
                    aria-pressed={active}
                    onClick={() => setTypeFilter(pill.id)}
                    className={`inline-flex items-baseline gap-1 px-2.5 py-0.5 rounded-full border transition-colors cursor-pointer ${
                      active
                        ? "bg-[var(--brand)] text-[var(--brand-foreground)] border-[var(--brand)]"
                        : "bg-card text-muted-foreground border-border hover:text-foreground"
                    }`}
                  >
                    <span>{pill.label}</span>
                    <span className="text-[10px] opacity-75 tabular-nums">{pill.count}</span>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-3 font-mono text-[11px] ml-auto">
          <div className="inline-flex items-center p-0.5 rounded-full bg-card border border-border">
            <button
              type="button"
              data-testid="crate-mode-spines"
              aria-pressed={isTightSpines}
              onClick={() => setSpread(0)}
              className={`px-2.5 py-0.5 rounded-full transition-colors cursor-pointer ${
                isTightSpines
                  ? "bg-[var(--brand)] text-[var(--brand-foreground)]"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              Spines
            </button>
            <button
              type="button"
              data-testid="crate-mode-fan"
              aria-pressed={!isTightSpines}
              onClick={() => setSpread(76)}
              className={`px-2.5 py-0.5 rounded-full transition-colors cursor-pointer ${
                !isTightSpines
                  ? "bg-[var(--brand)] text-[var(--brand-foreground)]"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              Fan
            </button>
          </div>

          <label className="hidden sm:inline-flex items-center gap-2 text-muted-foreground">
            <span>Spread</span>
            <input
              type="range"
              aria-label="Crate spread"
              data-testid="crate-spread-slider"
              min={0}
              max={100}
              value={spread}
              onChange={(e) => setSpread(Number(e.target.value))}
              className="w-24 accent-[var(--brand)] cursor-pointer"
            />
          </label>

          <span className="tabular-nums text-muted-foreground">
            {filteredItems.length > 0 ? `${String(safeIdx + 1).padStart(2, "0")} / ${String(filteredItems.length).padStart(2, "0")}` : "00 / 00"}
          </span>
        </div>
      </div>

      {/* 3D CSS Perspective Spine Rack / Crate Fan Stage */}
      <div
        className="relative px-4 sm:px-6 py-6 bg-[var(--well-surface)] overflow-x-auto scrollbar-none"
        style={{ perspective: "1200px", perspectiveOrigin: "50% 44%" }}
      >
        <div
          className={`flex items-end justify-start sm:justify-center min-w-max mx-auto ${
            compact ? "min-h-[195px]" : "min-h-[225px]"
          } px-6`}
        >
          {visibleSlice.map(({ card, index }) => {
            const isAct = index === safeIdx;
            const kind = resolveMusicKind(card);
            const isTrack = kind === "track";
            const baseH = compact ? 156 : 184;
            const h = isTrack ? Math.round(baseH * 0.88) : baseH;
            const rot = isAct && t > 0.25 ? 0 : index <= safeIdx ? -angleDeg : -angleDeg + 5;
            const shiftZ = isAct ? 28 : 0;
            const liftY = isAct ? -10 : 0;
            const marginSide = isAct && t > 0.2 ? 18 : gapPx;
            const coverOpacity = t < 0.08 ? 0 : Math.min(1, t * 1.45);
            const widthPx = Math.round(22 + t * (compact ? 114 : 134));

            const palette = getDeterministicClothPalette(card);
            const csd =
              card.entity?.coreStructuredData && typeof card.entity.coreStructuredData === "object"
                ? (card.entity.coreStructuredData as Record<string, any>)
                : {};
            const year = csd.releaseYear || csd.year || null;
            const artist = card.entity?.brandOrCreator || csd.artist || null;
            const title = card.save?.privateTitle || card.entity?.title || "Untitled";
            const coverSrc =
              resolveSameOriginImageUrl(card.entity?.heroImageUrl) ||
              card.entity?.heroImageUrl ||
              null;

            return (
              <button
                key={card.save.id}
                ref={isAct ? activeButtonRef : null}
                type="button"
                data-testid={`crate-record-${index}`}
                aria-current={isAct ? "true" : undefined}
                onClick={() => {
                  if (isAct) {
                    onOpenObject(card, "standard");
                  } else {
                    setSelectedId(card.save.id);
                    if (spread < 28) setSpread(76);
                  }
                }}
                style={{
                  height: `${h}px`,
                  width: `${widthPx}px`,
                  marginInline: `${marginSide}px`,
                  transform: `translateY(${liftY}px) translateZ(${shiftZ}px) rotateY(${rot}deg)`,
                  zIndex: isAct ? 30 : Math.max(1, 24 - Math.abs(index - safeIdx)),
                  transformStyle: "preserve-3d",
                  transition:
                    "transform 260ms cubic-bezier(0.23, 1, 0.32, 1), margin 260ms cubic-bezier(0.23, 1, 0.32, 1), width 260ms cubic-bezier(0.23, 1, 0.32, 1)",
                }}
                className="relative shrink-0 text-left rounded-[3px] cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand)]"
                title={artist ? `${title} — ${artist}` : title}
              >
                <div
                  className={`flex h-full w-full rounded-[3px] overflow-hidden shadow-md border ${
                    isAct ? "ring-2 ring-[var(--brand)] border-[var(--brand)]/60" : "border-black/20 dark:border-white/15"
                  }`}
                  style={{ backgroundColor: palette.coverBg }}
                >
                  {/* Printed Vinyl Spine Edge */}
                  <div
                    className="w-[22px] shrink-0 h-full flex items-center justify-between py-2 px-0.5 select-none border-r border-white/15 font-mono text-[10px]"
                    style={{
                      backgroundColor: palette.coverBg,
                      color: palette.coverInk,
                      writingMode: "vertical-rl",
                      textOrientation: "mixed",
                    }}
                  >
                    <span className="truncate max-h-[140px] leading-none tracking-tight font-medium">
                      {title}
                    </span>
                  </div>

                  {/* Sleeve Front Artwork or Minimal Editorial Jacket */}
                  <div
                    className="relative flex-1 h-full overflow-hidden transition-opacity duration-200"
                    style={{ opacity: coverOpacity }}
                  >
                    {coverSrc ? (
                      <img
                        src={coverSrc}
                        alt={title}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <div
                        className="w-full h-full p-2.5 flex flex-col justify-between"
                        style={{
                          background: `linear-gradient(145deg, ${palette.coverBg} 0%, #141311 100%)`,
                          color: palette.coverInk,
                        }}
                      >
                        <div className="flex items-center justify-between gap-1 font-mono text-[10px] opacity-80">
                          <span>{year || ""}</span>
                          <span>{kind === "track" ? "7\"" : kind === "playlist" ? "PL" : "LP"}</span>
                        </div>
                        <div className="flex items-center justify-center my-auto opacity-30">
                          {kind === "track" ? (
                            <AudioLines className="w-6 h-6" aria-hidden="true" />
                          ) : kind === "playlist" ? (
                            <ListMusic className="w-6 h-6" aria-hidden="true" />
                          ) : (
                            <Disc3 className="w-6 h-6" aria-hidden="true" />
                          )}
                        </div>
                        <div>
                          <div className="font-serif-editorial text-xs font-medium leading-tight line-clamp-2">
                            {title}
                          </div>
                          {artist && (
                            <div className="font-mono text-[10px] opacity-75 truncate mt-0.5">
                              {artist}
                            </div>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Bottom Focus Bar & Hairline Scrubber */}
      {activeCard && activeMeta && (
        <div className="px-4 sm:px-6 pt-3.5 pb-4 border-t border-border bg-card space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0 flex-1">
              <div className="flex items-baseline gap-2 flex-wrap">
                <h3 className="font-serif-editorial text-lg sm:text-xl font-medium text-foreground leading-snug truncate">
                  {activeMeta.title}
                </h3>
                {activeKind === "track" && (
                  <span className="px-1.5 py-0.5 rounded font-mono text-[10px] bg-[var(--well-surface)] border border-border text-muted-foreground">
                    Track
                  </span>
                )}
              </div>
              <p className="text-xs font-mono text-muted-foreground truncate mt-0.5">
                {[
                  activeMeta.creator,
                  activeYear,
                  activeLabel,
                  activeStance === "owned" ? "Owned" : activeMeta.isWishlist ? "Wishlist" : null,
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </p>
            </div>

            <div className="flex items-center gap-2 font-mono text-xs shrink-0">
              <button
                type="button"
                aria-label="Previous record"
                disabled={safeIdx <= 0}
                onClick={() => setActiveByIndex(safeIdx - 1)}
                className="p-1.5 rounded-full border border-border bg-card text-foreground hover:border-[var(--brand)]/50 disabled:opacity-35 cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
              <button
                type="button"
                aria-label="Next record"
                disabled={safeIdx >= filteredItems.length - 1}
                onClick={() => setActiveByIndex(safeIdx + 1)}
                className="p-1.5 rounded-full border border-border bg-card text-foreground hover:border-[var(--brand)]/50 disabled:opacity-35 cursor-pointer"
              >
                <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
              <button
                type="button"
                data-testid="vinyl-crate-open-sleeve"
                onClick={() => onOpenObject(activeCard, "standard")}
                className="px-3 py-1.5 rounded-full bg-[var(--brand)] text-[var(--brand-foreground)] hover:opacity-90 transition-opacity cursor-pointer"
              >
                Open Sleeve →
              </button>
            </div>
          </div>

          <HairlineTickRuler
            total={filteredItems.length}
            activeIndex={safeIdx}
            onChange={setActiveByIndex}
            ariaLabel="Scrub vinyl crate"
            accentColor="var(--brand)"
            ruleColor="var(--border)"
            tickColor="var(--muted-foreground)"
          />
        </div>
      )}
    </section>
  );
}
