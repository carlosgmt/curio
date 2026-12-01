"use client";

import React, { useState } from "react";
import { ImageOff, Search, X } from "lucide-react";
import type { BoardSortKey } from "@/lib/lists/filterSort";

export interface BoardSearchSortBarProps {
  query: string;
  sortBy: BoardSortKey;
  missingImageOnly: boolean;
  missingImageCount: number;
  onQueryChange: (q: string) => void;
  onSortChange: (sort: BoardSortKey) => void;
  onToggleMissingImageOnly: () => void;
  onReset: () => void;
}

export function BoardSearchSortBar({
  query,
  sortBy,
  missingImageOnly,
  missingImageCount,
  onQueryChange,
  onSortChange,
  onToggleMissingImageOnly,
  onReset,
}: BoardSearchSortBarProps) {
  const isActive = Boolean(query.trim() || sortBy !== "default" || missingImageOnly);
  const [expanded, setExpanded] = useState(false);
  const showPanel = expanded || isActive;

  return (
    <div className="space-y-2">
      <div className="inline-flex items-center gap-2">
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
          <Search className="w-3 h-3" aria-hidden="true" />
          <span>Search &amp; Sort</span>
        </button>
      </div>

      {showPanel && (
        <div
          data-testid="board-search-sort-panel"
          className="flex flex-wrap items-center gap-2 pt-1"
        >
          <div className="relative flex-1 min-w-[180px] sm:flex-initial sm:w-56">
            <Search
              className="w-3.5 h-3.5 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2"
              aria-hidden="true"
            />
            <input
              type="text"
              value={query}
              onChange={(e) => onQueryChange(e.target.value)}
              placeholder="Filter this board..."
              aria-label="Filter this board"
              className="w-full pl-8 pr-7 py-1.5 rounded-full border border-border bg-card text-xs text-foreground focus:outline-none focus:border-[var(--brand)] focus:ring-1 focus:ring-[var(--brand)]/25"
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
            aria-label="Sort board"
            className="px-3 py-1.5 rounded-full border border-border bg-card text-xs font-mono text-foreground focus:outline-none focus:border-[var(--brand)]"
          >
            <option value="default">Sort: Board Order</option>
            <option value="newest">Sort: Newest</option>
            <option value="title">Sort: Title A–Z</option>
            <option value="creator">Sort: Brand / Creator</option>
            <option value="price_asc">Sort: Price Low → High</option>
            <option value="price_desc">Sort: Price High → Low</option>
          </select>

          {missingImageCount > 0 && (
            <button
              type="button"
              data-testid="board-missing-photo-filter"
              aria-pressed={missingImageOnly}
              onClick={onToggleMissingImageOnly}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-mono border transition-colors cursor-pointer ${
                missingImageOnly
                  ? "bg-[var(--brand)] text-[var(--brand-foreground)] border-[var(--brand)]"
                  : "bg-card border-border text-muted-foreground hover:text-foreground"
              }`}
            >
              <ImageOff className="w-3 h-3" aria-hidden="true" />
              <span>Missing photo ({missingImageCount})</span>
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
      )}
    </div>
  );
}
