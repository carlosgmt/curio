"use client";

import React, { useState } from "react";
import { ImageOff, Search, SlidersHorizontal, X } from "lucide-react";
import {
  countActiveFilters,
  type BoardSortKey,
  type FilterFacets,
  type StanceFilter,
} from "@/lib/lists/filterSort";

export interface BoardSearchSortBarProps {
  query: string;
  sortBy: BoardSortKey;
  missingImageOnly: boolean;
  missingImageCount?: number;
  stance?: StanceFilter;
  kind?: string | null;
  tag?: string | null;
  source?: string | null;
  facets?: FilterFacets;
  mode?: "collapsible" | "inline";
  placeholder?: string;
  defaultSortLabel?: string;
  onQueryChange: (q: string) => void;
  onSortChange: (sort: BoardSortKey) => void;
  onToggleMissingImageOnly: () => void;
  onStanceChange?: (stance: StanceFilter) => void;
  onKindChange?: (kind: string | null) => void;
  onTagChange?: (tag: string | null) => void;
  onSourceChange?: (source: string | null) => void;
  onReset: () => void;
}

const EMPTY_FACETS: FilterFacets = {
  kinds: [],
  tags: [],
  sources: [],
  stanceCounts: { owned: 0, wishlist: 0, saved: 0 },
  missingImageCount: 0,
};

export function BoardSearchSortBar({
  query,
  sortBy,
  missingImageOnly,
  missingImageCount,
  stance = "all",
  kind = null,
  tag = null,
  source = null,
  facets = EMPTY_FACETS,
  mode = "collapsible",
  placeholder = "Filter items, creators, notes, tags...",
  defaultSortLabel = "Board Order",
  onQueryChange,
  onSortChange,
  onToggleMissingImageOnly,
  onStanceChange,
  onKindChange,
  onTagChange,
  onSourceChange,
  onReset,
}: BoardSearchSortBarProps) {
  const effectiveMissingCount = missingImageCount ?? facets.missingImageCount;
  const activeCount = countActiveFilters({
    query,
    sortBy,
    missingImageOnly,
    stance,
    kind,
    tag,
    source,
  });
  const isActive = activeCount > 0;
  const [expanded, setExpanded] = useState(false);
  const showPanel = mode === "inline" || expanded;

  const activeKindLabel = kind
    ? facets.kinds.find((k) => k.id === kind)?.label || kind
    : null;
  const activeSourceLabel = source
    ? facets.sources.find((s) => s.id === source)?.label || source
    : null;

  const stanceOptions: Array<{ id: StanceFilter; label: string; count: number }> = [
    { id: "owned", label: "Owned", count: facets.stanceCounts.owned },
    { id: "wishlist", label: "Wishlist", count: facets.stanceCounts.wishlist },
    { id: "saved", label: "Saved", count: facets.stanceCounts.saved },
  ];
  const visibleStances = stanceOptions.filter((s) => s.count > 0 || stance === s.id);
  const showStances =
    Boolean(onStanceChange) &&
    (visibleStances.length > 1 || (stance !== "all" && visibleStances.length > 0));
  const showKinds =
    Boolean(onKindChange) && (facets.kinds.length >= 2 || Boolean(kind));
  const showSources =
    Boolean(onSourceChange) && (facets.sources.length >= 2 || Boolean(source));
  const showTags = Boolean(onTagChange) && facets.tags.length > 0;

  return (
    <div className={mode === "inline" ? "space-y-3" : "space-y-2"}>
      {mode === "collapsible" && (
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            data-testid="board-search-sort-toggle"
            aria-expanded={showPanel}
            onClick={() => setExpanded((v) => !v)}
            className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-mono border transition-colors duration-150 cursor-pointer ${
              isActive || showPanel
                ? "bg-[var(--brand-soft)] border-[var(--brand)]/40 text-[var(--brand)]"
                : "bg-card border-border text-muted-foreground hover:text-foreground"
            }`}
          >
            <SlidersHorizontal className="w-3 h-3" aria-hidden="true" />
            <span>
              {activeCount > 0 ? `Filter · ${activeCount}` : "Filter & Sort"}
            </span>
          </button>

          {stance !== "all" && onStanceChange && (
            <button
              type="button"
              onClick={() => onStanceChange("all")}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-mono bg-[var(--brand-soft)] border border-[var(--brand)]/35 text-[var(--brand)] cursor-pointer"
            >
              <span>{stance === "owned" ? "Owned" : stance === "wishlist" ? "Wishlist" : "Saved"}</span>
              <X className="w-3 h-3" aria-hidden="true" />
            </button>
          )}

          {activeKindLabel && onKindChange && (
            <button
              type="button"
              onClick={() => onKindChange(null)}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-mono bg-[var(--brand-soft)] border border-[var(--brand)]/35 text-[var(--brand)] cursor-pointer"
            >
              <span>{activeKindLabel}</span>
              <X className="w-3 h-3" aria-hidden="true" />
            </button>
          )}

          {activeSourceLabel && onSourceChange && (
            <button
              type="button"
              onClick={() => onSourceChange(null)}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-mono bg-[var(--brand-soft)] border border-[var(--brand)]/35 text-[var(--brand)] cursor-pointer"
            >
              <span>{activeSourceLabel}</span>
              <X className="w-3 h-3" aria-hidden="true" />
            </button>
          )}

          {tag && onTagChange && (
            <button
              type="button"
              onClick={() => onTagChange(null)}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-mono bg-[var(--brand-soft)] border border-[var(--brand)]/35 text-[var(--brand)] cursor-pointer"
            >
              <span>#{tag}</span>
              <X className="w-3 h-3" aria-hidden="true" />
            </button>
          )}

          {isActive && !showPanel && (
            <button
              type="button"
              onClick={onReset}
              className="px-2 py-1 text-[11px] font-mono text-muted-foreground hover:text-foreground underline underline-offset-4 cursor-pointer"
            >
              Reset
            </button>
          )}
        </div>
      )}

      {showPanel && (
        <div
          data-testid="board-search-sort-panel"
          className={
            mode === "collapsible"
              ? "p-3 rounded-xl bg-card border border-border space-y-2.5 shadow-xs"
              : "space-y-3"
          }
        >
          {/* Row 1: Text Filter + Sort Select + Missing Photo + Reset */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative flex-1 min-w-[180px] sm:w-56">
              <Search
                className="w-3.5 h-3.5 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2"
                aria-hidden="true"
              />
              <input
                type="text"
                value={query}
                onChange={(e) => onQueryChange(e.target.value)}
                placeholder={placeholder}
                aria-label="Filter items"
                className="w-full pl-8 pr-7 py-1.5 rounded-full border border-border bg-background text-xs text-foreground focus:outline-none focus:border-[var(--brand)] focus:ring-1 focus:ring-[var(--brand)]/25"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => onQueryChange("")}
                  aria-label="Clear filter"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground cursor-pointer"
                >
                  <X className="w-3 h-3" aria-hidden="true" />
                </button>
              )}
            </div>

            <select
              value={sortBy}
              onChange={(e) => onSortChange(e.target.value as BoardSortKey)}
              aria-label="Sort items"
              className="px-3 py-1.5 rounded-full border border-border bg-background text-xs font-mono text-foreground focus:outline-none focus:border-[var(--brand)]"
            >
              <option value="default">Sort: {defaultSortLabel}</option>
              <option value="newest">Sort: Newest</option>
              <option value="oldest">Sort: Oldest</option>
              <option value="title">Sort: Title A–Z</option>
              <option value="creator">Sort: Brand / Creator</option>
              <option value="price_asc">Sort: Price Low → High</option>
              <option value="price_desc">Sort: Price High → Low</option>
              <option value="rating_desc">Sort: Highest Rated</option>
            </select>

            {(effectiveMissingCount > 0 || missingImageOnly) && (
              <button
                type="button"
                data-testid="board-missing-photo-filter"
                aria-pressed={missingImageOnly}
                onClick={onToggleMissingImageOnly}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-mono border transition-colors cursor-pointer ${
                  missingImageOnly
                    ? "bg-[var(--brand)] text-[var(--brand-foreground)] border-[var(--brand)]"
                    : "bg-background border-border text-muted-foreground hover:text-foreground"
                }`}
              >
                <ImageOff className="w-3 h-3" aria-hidden="true" />
                <span>Missing photo ({effectiveMissingCount})</span>
              </button>
            )}

            {isActive && (
              <button
                type="button"
                onClick={onReset}
                className="px-2 py-1 text-xs font-mono text-muted-foreground hover:text-foreground underline underline-offset-4 cursor-pointer"
              >
                Reset
              </button>
            )}
          </div>

          {/* Row 2: Stance & Type Facets */}
          {(showStances || showKinds) && (
            <div className="flex flex-wrap items-center gap-1.5">
              {showStances && onStanceChange && (
                <>
                  <button
                    type="button"
                    aria-pressed={stance === "all"}
                    onClick={() => onStanceChange("all")}
                    className={`px-2.5 py-1 rounded-full text-[11px] font-mono border transition-colors cursor-pointer ${
                      stance === "all"
                        ? "bg-[var(--brand)] text-[var(--brand-foreground)] border-[var(--brand)]"
                        : "bg-background border-border text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    All
                  </button>
                  {visibleStances.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      data-testid={`filter-stance-${opt.id}`}
                      aria-pressed={stance === opt.id}
                      onClick={() =>
                        onStanceChange(stance === opt.id ? "all" : opt.id)
                      }
                      className={`inline-flex items-baseline gap-1 px-2.5 py-1 rounded-full text-[11px] font-mono border transition-colors cursor-pointer ${
                        stance === opt.id
                          ? "bg-[var(--brand)] text-[var(--brand-foreground)] border-[var(--brand)]"
                          : "bg-background border-border text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      <span>{opt.label}</span>
                      <span className="opacity-70 tabular-nums">{opt.count}</span>
                    </button>
                  ))}
                </>
              )}

              {showStances && showKinds && (
                <span className="h-3.5 w-px bg-border mx-0.5" aria-hidden="true" />
              )}

              {showKinds &&
                onKindChange &&
                facets.kinds.map((k) => {
                  const active = kind === k.id;
                  return (
                    <button
                      key={k.id}
                      type="button"
                      data-testid={`filter-kind-${k.id}`}
                      aria-pressed={active}
                      onClick={() => onKindChange(active ? null : k.id)}
                      className={`inline-flex items-baseline gap-1 px-2.5 py-1 rounded-full text-[11px] font-mono border transition-colors cursor-pointer ${
                        active
                          ? "bg-[var(--brand)] text-[var(--brand-foreground)] border-[var(--brand)]"
                          : "bg-background border-border text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      <span>{k.label}</span>
                      <span className="opacity-70 tabular-nums">{k.count}</span>
                    </button>
                  );
                })}
            </div>
          )}

          {/* Row 3: Source & Tag Facets */}
          {(showSources || showTags) && (
            <div className="flex items-center gap-1.5 overflow-x-auto scrollbar-none pb-0.5">
              {showSources &&
                onSourceChange &&
                facets.sources.map((s) => {
                  const active = source === s.id;
                  return (
                    <button
                      key={s.id}
                      type="button"
                      data-testid={`filter-source-${s.id}`}
                      aria-pressed={active}
                      onClick={() => onSourceChange(active ? null : s.id)}
                      className={`shrink-0 inline-flex items-baseline gap-1 px-2.5 py-1 rounded-full text-[11px] font-mono border transition-colors cursor-pointer ${
                        active
                          ? "bg-[var(--brand)] text-[var(--brand-foreground)] border-[var(--brand)]"
                          : "bg-background border-border text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      <span>{s.label}</span>
                      <span className="opacity-70 tabular-nums">{s.count}</span>
                    </button>
                  );
                })}

              {showSources && showTags && (
                <span className="h-3.5 w-px bg-border mx-0.5 shrink-0" aria-hidden="true" />
              )}

              {showTags &&
                onTagChange &&
                facets.tags.map((t) => {
                  const active = tag?.toLowerCase() === t.tag.toLowerCase();
                  return (
                    <button
                      key={t.tag}
                      type="button"
                      data-testid={`filter-tag-${t.tag.toLowerCase()}`}
                      aria-pressed={active}
                      onClick={() => onTagChange(active ? null : t.tag)}
                      className={`shrink-0 inline-flex items-baseline gap-1 px-2.5 py-1 rounded-full text-[11px] font-mono border transition-colors cursor-pointer ${
                        active
                          ? "bg-[var(--brand)] text-[var(--brand-foreground)] border-[var(--brand)]"
                          : "bg-background border-border text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      <span>#{t.tag}</span>
                      <span className="opacity-70 tabular-nums">{t.count}</span>
                    </button>
                  );
                })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
