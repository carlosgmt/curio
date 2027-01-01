"use client";

import React from "react";
import type { V2VaultFacetCounts } from "@/lib/v2/api/search";
import type { V2SearchSortMode } from "@/lib/v2/search/service";

export type CurioSearchScopeId =
  | "all"
  | "cellar"
  | "books"
  | "cinema"
  | "art"
  | "places"
  | "closet"
  | "my-stuff"
  | "board";

export interface CurioSearchFilterState {
  scope: CurioSearchScopeId;
  stance: "all" | "owned" | "wishlist" | "saved_ref";
  missingPhoto: boolean;
  memosOnly: boolean;
  includeCloset: boolean;
  includeMyStuff: boolean;
  includeWearLogs: boolean;
  consumptionState: string | null;
  minRating: number | null;
  sort: V2SearchSortMode;
}

export const DEFAULT_CURIO_SEARCH_FILTERS: CurioSearchFilterState = {
  scope: "all",
  stance: "all",
  missingPhoto: false,
  memosOnly: false,
  includeCloset: true,
  includeMyStuff: true,
  includeWearLogs: false,
  consumptionState: null,
  minRating: null,
  sort: "relevance",
};

export interface RoomFacetChip {
  id: string;
  label: string;
  count?: number;
  active: boolean;
  onToggle: () => void;
}

export interface SearchFilterRailProps {
  room?: "home" | "cellar" | "library" | "cinema" | "music" | "art" | "settings";
  filters: CurioSearchFilterState;
  onChange: (next: CurioSearchFilterState) => void;
  facetCounts?: V2VaultFacetCounts | null;
  activeBoardTitle?: string | null;
  activeBoardCount?: number;
  resultCount?: number | null;
  isSearching?: boolean;
  roomFacets?: RoomFacetChip[];
  showCloset?: boolean;
  onToggleCloset?: () => void;
  closetCount?: number | null;
  showMyStuff?: boolean;
  onToggleMyStuff?: () => void;
  myStuffCount?: number | null;
  showWearLogs?: boolean;
  onToggleWearLogs?: () => void;
  wearLogCount?: number | null;
  enableStreamTestIds?: boolean;
  onSwitchToGlobalVaultSearch?: () => void;
  onOpenPlacesMap?: () => void;
  onReset?: () => void;
}

export function SearchFilterRail({
  room = "home",
  filters,
  onChange,
  facetCounts,
  activeBoardTitle,
  activeBoardCount,
  resultCount,
  isSearching = false,
  roomFacets,
  showCloset,
  onToggleCloset,
  closetCount,
  showMyStuff,
  onToggleMyStuff,
  myStuffCount,
  showWearLogs,
  onToggleWearLogs,
  wearLogCount,
  enableStreamTestIds = false,
  onSwitchToGlobalVaultSearch,
  onOpenPlacesMap,
  onReset,
}: SearchFilterRailProps) {
  const patch = (partial: Partial<CurioSearchFilterState>) => {
    onChange({ ...filters, ...partial });
  };

  if (room !== "home") {
    const roomLabel =
      room === "cellar"
        ? "In Cellar"
        : room === "library"
        ? "In Library"
        : room === "cinema"
        ? "In Cinema"
        : room === "music"
        ? "In Music Digest"
        : room === "art"
        ? "In Art Gallery"
        : "In Settings";

    return (
      <div className="flex flex-col justify-between h-full gap-1.5 min-w-0">
        <div className="flex items-center justify-between gap-2 overflow-x-auto whitespace-nowrap no-scrollbar">
          <div className="asp-connected-group shrink-0" role="tablist" aria-label="Search scope">
            <button
              type="button"
              className="asp-connected-btn active"
              aria-selected="true"
            >
              <span>{roomLabel}</span>
              {typeof resultCount === "number" && (
                <span className="font-mono tabular-nums opacity-85">{resultCount}</span>
              )}
            </button>
            {onSwitchToGlobalVaultSearch && (
              <button
                type="button"
                onClick={onSwitchToGlobalVaultSearch}
                className="asp-connected-btn"
                aria-selected="false"
              >
                <span>All Curio</span>
                {facetCounts?.total !== undefined && (
                  <span className="font-mono tabular-nums text-muted-foreground">
                    {facetCounts.total.toLocaleString()}
                  </span>
                )}
              </button>
            )}
          </div>

          {onReset && (
            <button
              type="button"
              onClick={onReset}
              className="px-2.5 py-1 rounded-[10px] bg-secondary text-xs font-mono text-muted-foreground hover:text-foreground transition-colors shrink-0"
            >
              Reset
            </button>
          )}
        </div>

        <div className="curio-row-stagger flex items-center gap-1.5 pt-1.5 border-t border-border overflow-x-auto whitespace-nowrap no-scrollbar">
          {roomFacets && roomFacets.length > 0 ? (
            roomFacets.map((chip) => (
              <button
                key={chip.id}
                type="button"
                onClick={chip.onToggle}
                aria-pressed={chip.active}
                className={`px-2.5 py-0.5 text-xs font-mono transition-all duration-150 shrink-0 ${
                  chip.active
                    ? "rounded-[18px] bg-[var(--brand)] text-[var(--brand-foreground)]"
                    : "rounded-[10px] bg-secondary text-muted-foreground hover:text-foreground"
                }`}
              >
                <span>{chip.label}</span>
                {typeof chip.count === "number" && (
                  <span className="ml-1 tabular-nums opacity-80">{chip.count}</span>
                )}
              </button>
            ))
          ) : (
            <span className="text-xs font-mono text-muted-foreground">
              Live filtering active room stage · Press Esc to close rail
            </span>
          )}
        </div>
      </div>
    );
  }

  const scopes: Array<{ id: CurioSearchScopeId; label: string; count?: number }> = [
    { id: "all", label: "All", count: facetCounts?.total },
    ...(activeBoardTitle
      ? [{ id: "board" as const, label: activeBoardTitle, count: activeBoardCount }]
      : []),
    { id: "cellar", label: "Cellar", count: facetCounts?.byKind?.wine },
    { id: "books", label: "Books", count: facetCounts?.byKind?.book },
    { id: "cinema", label: "Cinema", count: facetCounts?.byKind?.film },
    { id: "art", label: "Art", count: facetCounts?.artPieces ?? facetCounts?.byKind?.artwork },
    { id: "places", label: "Places", count: facetCounts?.byKind?.place },
    { id: "closet", label: "Closet", count: facetCounts?.closet },
    { id: "my-stuff", label: "My Stuff", count: facetCounts?.myStuff },
  ];

  const chipClass = (active: boolean) =>
    `px-2.5 py-0.5 text-xs font-mono transition-all duration-150 shrink-0 ${
      active
        ? "rounded-[18px] bg-[var(--brand)] text-[var(--brand-foreground)]"
        : "rounded-[10px] bg-secondary text-muted-foreground hover:text-foreground"
    }`;

  const sortOptions: Array<{ id: V2SearchSortMode; label: string }> = [
    { id: "relevance", label: "Best" },
    { id: "newest", label: "Newest" },
    { id: "rating", label: "Top Rated" },
    { id: "title", label: "A–Z" },
  ];

  return (
    <div className="flex flex-col justify-between h-full gap-1 min-w-0">
      {/* Row 1: Connected Scope Group + Result Counter */}
      <div className="flex items-center justify-between gap-2 overflow-x-auto whitespace-nowrap no-scrollbar">
        <div className="asp-connected-group shrink-0" role="tablist" aria-label="Vault search scopes">
          {scopes.map((s) => {
            const active = filters.scope === s.id && !filters.memosOnly;
            return (
              <button
                key={s.id}
                type="button"
                role="tab"
                aria-selected={active}
                data-active={active}
                onClick={() =>
                  patch({
                    scope: s.id,
                    memosOnly: false,
                    consumptionState: null,
                    minRating: null,
                  })
                }
                className={`asp-connected-btn${active ? " active" : ""}`}
              >
                <span>{s.label}</span>
                {typeof s.count === "number" && (
                  <span
                    className={`font-mono tabular-nums text-xs ${
                      active ? "opacity-85" : "text-muted-foreground"
                    }`}
                  >
                    {s.count.toLocaleString()}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-2 shrink-0 text-xs font-mono">
          {isSearching ? (
            <span className="text-muted-foreground">Searching...</span>
          ) : typeof resultCount === "number" ? (
            <span className="tabular-nums text-[var(--brand)]">
              {resultCount.toLocaleString()} {resultCount === 1 ? "match" : "matches"}
            </span>
          ) : null}
          {onReset && (
            <button
              type="button"
              onClick={onReset}
              className="px-2 py-0.5 rounded-[10px] bg-secondary text-muted-foreground hover:text-foreground transition-colors"
            >
              Reset
            </button>
          )}
        </div>
      </div>

      {/* Row 2 (+24ms enter stagger): Adaptive Domain Facets, Absorbed Includes, Memos, & Sort */}
      <div className="curio-row-stagger flex items-center justify-between gap-2 pt-1.5 border-t border-border overflow-x-auto whitespace-nowrap no-scrollbar">
        <div className="flex items-center gap-1.5">
          {filters.scope === "books" ? (
            <>
              <button
                type="button"
                onClick={() =>
                  patch({
                    consumptionState:
                      filters.consumptionState === "in_progress" ? null : "in_progress",
                  })
                }
                className={chipClass(filters.consumptionState === "in_progress")}
              >
                Reading{facetCounts ? ` · ${facetCounts.booksReading}` : ""}
              </button>
              <button
                type="button"
                onClick={() =>
                  patch({
                    consumptionState:
                      filters.consumptionState === "consumed" ? null : "consumed",
                  })
                }
                className={chipClass(filters.consumptionState === "consumed")}
              >
                Read{facetCounts ? ` · ${facetCounts.booksFinished}` : ""}
              </button>
              <button
                type="button"
                onClick={() =>
                  patch({ minRating: filters.minRating === 9.5 ? null : 9.5 })
                }
                className={chipClass(filters.minRating === 9.5)}
              >
                5★{facetCounts ? ` · ${facetCounts.booksFiveStar}` : ""}
              </button>
            </>
          ) : filters.scope === "cinema" ? (
            <>
              <button
                type="button"
                onClick={() =>
                  patch({
                    consumptionState:
                      filters.consumptionState === "consumed" ? null : "consumed",
                  })
                }
                className={chipClass(filters.consumptionState === "consumed")}
              >
                Watched{facetCounts ? ` · ${facetCounts.filmsWatched}` : ""}
              </button>
              <button
                type="button"
                onClick={() =>
                  patch({
                    consumptionState:
                      filters.consumptionState === "queued" ? null : "queued",
                  })
                }
                className={chipClass(filters.consumptionState === "queued")}
              >
                Watchlist{facetCounts ? ` · ${facetCounts.filmsWatchlist}` : ""}
              </button>
            </>
          ) : filters.scope === "places" ? (
            <>
              <span className="text-xs font-mono text-muted-foreground">
                Mapped · {facetCounts?.placesMapped ?? 0}
              </span>
              {onOpenPlacesMap && (
                <button
                  type="button"
                  onClick={onOpenPlacesMap}
                  className={chipClass(false)}
                >
                  Open Map →
                </button>
              )}
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={() =>
                  patch({ stance: filters.stance === "owned" ? "all" : "owned" })
                }
                className={chipClass(filters.stance === "owned")}
              >
                Owned{facetCounts ? ` · ${facetCounts.byStance.owned}` : ""}
              </button>
              <button
                type="button"
                onClick={() =>
                  patch({ stance: filters.stance === "wishlist" ? "all" : "wishlist" })
                }
                className={chipClass(filters.stance === "wishlist")}
              >
                Wishlist{facetCounts ? ` · ${facetCounts.byStance.wishlist}` : ""}
              </button>
              <button
                type="button"
                onClick={() => patch({ missingPhoto: !filters.missingPhoto })}
                className={chipClass(filters.missingPhoto)}
              >
                Missing Photo{facetCounts ? ` · ${facetCounts.missingPhoto}` : ""}
              </button>
              {filters.scope === "all" && (
                <>
                  <button
                    type="button"
                    aria-pressed={showCloset ?? filters.includeCloset}
                    onClick={() => {
                      onToggleCloset?.();
                      patch({ includeCloset: !(showCloset ?? filters.includeCloset) });
                    }}
                    className={chipClass(showCloset ?? filters.includeCloset)}
                  >
                    Closet
                    {typeof (closetCount ?? facetCounts?.closet) === "number"
                      ? ` (${closetCount ?? facetCounts?.closet})`
                      : ""}
                  </button>
                  <button
                    type="button"
                    aria-pressed={showMyStuff ?? filters.includeMyStuff}
                    onClick={() => {
                      onToggleMyStuff?.();
                      patch({ includeMyStuff: !(showMyStuff ?? filters.includeMyStuff) });
                    }}
                    className={chipClass(showMyStuff ?? filters.includeMyStuff)}
                  >
                    My Stuff
                    {typeof (myStuffCount ?? facetCounts?.myStuff) === "number"
                      ? ` (${myStuffCount ?? facetCounts?.myStuff})`
                      : ""}
                  </button>
                  <button
                    type="button"
                    data-testid={enableStreamTestIds ? "toggle-wear-logs" : undefined}
                    aria-pressed={showWearLogs ?? filters.includeWearLogs}
                    onClick={() => {
                      onToggleWearLogs?.();
                      patch({
                        includeWearLogs: !(showWearLogs ?? filters.includeWearLogs),
                      });
                    }}
                    className={chipClass(showWearLogs ?? filters.includeWearLogs)}
                  >
                    Wear logs
                    {typeof (wearLogCount ?? facetCounts?.wearLogs) === "number"
                      ? ` (${wearLogCount ?? facetCounts?.wearLogs})`
                      : ""}
                  </button>
                </>
              )}
              <button
                type="button"
                onClick={() => patch({ memosOnly: !filters.memosOnly })}
                className={chipClass(filters.memosOnly)}
                title="Owner-only encrypted & private memos (lexical SQLite search only)"
              >
                Memos{facetCounts ? ` · ${facetCounts.memos}` : ""}
              </button>
            </>
          )}
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {sortOptions.map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => patch({ sort: opt.id })}
              className={chipClass(filters.sort === opt.id)}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
