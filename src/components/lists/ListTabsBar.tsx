"use client";

import React from "react";
import {
  Plus,
  Heart,
  Lock,
  Globe,
  Compass,
  BookOpen,
  Film,
  Disc3,
  Utensils,
  Shirt,
  Package,
  Camera,
  Gamepad2,
  Quote,
  Layers,
  Folder,
  type LucideIcon,
} from "lucide-react";
import type { SmartList } from "@/db";

export function getBoardGlyph(slug: string): LucideIcon {
  const s = slug.toLowerCase();
  if (s === "places" || s === "granada" || s.startsWith("places-")) return Compass;
  if (s === "books" || s.startsWith("books-")) return BookOpen;
  if (s === "films" || s.startsWith("films-")) return Film;
  if (s === "music" || s.startsWith("music-")) return Disc3;
  if (s === "recipes" || s.startsWith("recipes-")) return Utensils;
  if (s === "closet" || s === "wardrobe" || s === "outfits") return Shirt;
  if (s === "my-stuff" || s.startsWith("my-stuff-")) return Package;
  if (s === "instagram-saves" || s.startsWith("instagram-")) return Camera;
  if (s === "games") return Gamepad2;
  if (s === "m-said") return Quote;
  return Folder;
}

export interface ListTabsBarProps {
  lists: Array<SmartList & { itemCount: number }>;
  activeListSlug: string | null; // null = Stream
  totalAllSavesCount?: number;
  onSelectList: (slug: string | null) => void;
  onCreateListClick: () => void;
  wishlistActive?: boolean;
  wishlistCount?: number;
  onToggleWishlist?: () => void;
}

export function resolveRootBoardForSlug(
  lists: Array<SmartList & { itemCount: number }>,
  activeSlug: string | null
): (SmartList & { itemCount: number }) | null {
  if (!activeSlug) return null;
  const byId = new Map(lists.map((l) => [l.id, l]));
  let current = lists.find((l) => l.slug === activeSlug) || null;
  if (!current) return null;
  const visited = new Set<string>();
  while (current.parentId && !visited.has(current.id)) {
    visited.add(current.id);
    const parent = byId.get(current.parentId);
    if (!parent) break;
    current = parent;
  }
  return current;
}

export function ListTabsBar({
  lists,
  activeListSlug,
  totalAllSavesCount,
  onSelectList,
  onCreateListClick,
  wishlistActive = false,
  wishlistCount,
  onToggleWishlist,
}: ListTabsBarProps) {
  // Map child board count and rolled-up descendant item counts per parent board
  const { childCountMap, rolledUpCountMap } = React.useMemo(() => {
    const childMap = new Map<string, number>();
    const childrenByParent = new Map<string, Array<SmartList & { itemCount: number }>>();
    for (const l of lists) {
      if (l.parentId) {
        childMap.set(l.parentId, (childMap.get(l.parentId) || 0) + 1);
        const arr = childrenByParent.get(l.parentId) || [];
        arr.push(l);
        childrenByParent.set(l.parentId, arr);
      }
    }
    const memo = new Map<string, number>();
    const computeTotal = (board: SmartList & { itemCount: number }, seen: Set<string>): number => {
      if (memo.has(board.id)) return memo.get(board.id)!;
      if (seen.has(board.id)) return board.itemCount || 0;
      const nextSeen = new Set(seen);
      nextSeen.add(board.id);
      const kids = childrenByParent.get(board.id) || [];
      let kidsSum = 0;
      for (const k of kids) {
        kidsSum += computeTotal(k, nextSeen);
      }
      const ownCount = board.itemCount || 0;
      const sum = board.autoRules ? Math.max(ownCount, kidsSum) : ownCount + kidsSum;
      memo.set(board.id, sum);
      return sum;
    };
    for (const l of lists) {
      computeTotal(l, new Set());
    }
    return { childCountMap: childMap, rolledUpCountMap: memo };
  }, [lists]);

  const activeRootBoard = React.useMemo(
    () => resolveRootBoardForSlug(lists, activeListSlug),
    [lists, activeListSlug]
  );

  // Level A shows only top-level root boards (sub-boards appear in Level B SubBoardsBar).
  // Orphans whose parentId isn't in `lists` are surfaced cleanly as fallback roots.
  const displayLists = React.useMemo(() => {
    const idSet = new Set(lists.map((l) => l.id));
    return lists.filter((l) => !l.parentId || !idSet.has(l.parentId));
  }, [lists]);

  return (
    <nav
      aria-label="Top-level boards"
      className="flex items-center gap-6 sm:gap-8 overflow-x-auto border-b border-border pb-0 mb-5 scrollbar-none"
    >
      {/* "Stream" Root Tab */}
      <button
        type="button"
        onClick={() => onSelectList(null)}
        className={`group inline-flex items-center gap-2 pb-3 -mb-px font-serif-editorial text-[17px] sm:text-[19px] leading-none tracking-[-0.015em] whitespace-nowrap border-b-2 transition-colors duration-150 cursor-pointer shrink-0 ${
          activeListSlug === null && !wishlistActive
            ? "border-[var(--brand)] text-foreground font-medium"
            : "border-transparent text-muted-foreground hover:text-foreground"
        }`}
      >
        <Layers
          strokeWidth={1.5}
          className={`w-[15px] h-[15px] shrink-0 transition-colors ${
            activeListSlug === null && !wishlistActive
              ? "text-[var(--brand)]"
              : "text-muted-foreground/75 group-hover:text-foreground"
          }`}
          aria-hidden="true"
        />
        <span>Stream</span>
        {totalAllSavesCount !== undefined && (
          <sup
            className={`text-[10px] font-mono tabular-nums -translate-y-1.5 transition-colors ${
              activeListSlug === null && !wishlistActive
                ? "text-[var(--brand)] font-medium"
                : "text-muted-foreground/70"
            }`}
          >
            {totalAllSavesCount}
          </sup>
        )}
      </button>

      {/* Wishlist filter */}
      {onToggleWishlist && (
        <button
          type="button"
          data-testid="wishlist-filter"
          onClick={onToggleWishlist}
          className={`group inline-flex items-center gap-2 pb-3 -mb-px font-serif-editorial text-[17px] sm:text-[19px] leading-none tracking-[-0.015em] whitespace-nowrap border-b-2 transition-colors duration-150 cursor-pointer shrink-0 ${
            wishlistActive
              ? "border-[var(--brand)] text-foreground font-medium"
              : "border-transparent text-muted-foreground hover:text-foreground"
          }`}
        >
          <Heart
            strokeWidth={1.5}
            className={`w-[15px] h-[15px] shrink-0 transition-colors ${
              wishlistActive
                ? "fill-[var(--brand)] text-[var(--brand)]"
                : "text-muted-foreground/75 group-hover:text-foreground"
            }`}
            aria-hidden="true"
          />
          <span>Wishlist</span>
          {wishlistCount !== undefined && (
            <sup
              className={`text-[10px] font-mono tabular-nums -translate-y-1.5 transition-colors ${
                wishlistActive
                  ? "text-[var(--brand)] font-medium"
                  : "text-muted-foreground/70"
              }`}
            >
              {wishlistCount}
            </sup>
          )}
        </button>
      )}

      {/* User Curated Root Boards */}
      {displayLists.map((list) => {
        const isActive =
          activeListSlug === list.slug || activeRootBoard?.id === list.id;
        const subBoardCount = childCountMap.get(list.id) || 0;
        const BoardGlyph = getBoardGlyph(list.slug);

        return (
          <button
            key={list.id}
            type="button"
            onClick={() => onSelectList(list.slug)}
            className={`group inline-flex items-center gap-2 pb-3 -mb-px font-serif-editorial text-[17px] sm:text-[19px] leading-none tracking-[-0.015em] whitespace-nowrap border-b-2 transition-colors duration-150 cursor-pointer shrink-0 ${
              isActive
                ? "border-[var(--brand)] text-foreground font-medium"
                : "border-transparent text-muted-foreground hover:text-foreground"
            }`}
          >
            <BoardGlyph
              strokeWidth={1.5}
              className={`w-[15px] h-[15px] shrink-0 transition-colors ${
                isActive
                  ? "text-[var(--brand)]"
                  : "text-muted-foreground/75 group-hover:text-foreground"
              }`}
              aria-hidden="true"
            />
            <span>{list.title}</span>

            <sup
              className={`inline-flex items-baseline gap-1 text-[10px] font-mono tabular-nums -translate-y-1.5 transition-colors ${
                isActive
                  ? "text-[var(--brand)] font-medium"
                  : "text-muted-foreground/70"
              }`}
            >
              <span>{rolledUpCountMap.get(list.id) ?? list.itemCount}</span>
              {subBoardCount > 0 && (
                <span
                  className="text-[9px] opacity-75"
                  title={`${subBoardCount} sub-boards`}
                >
                  +{subBoardCount}
                </span>
              )}
            </sup>
          </button>
        );
      })}

      {/* "+ New Board" Button */}
      <button
        type="button"
        onClick={onCreateListClick}
        className="inline-flex items-center gap-1 pb-3 -mb-px ml-auto text-xs font-mono whitespace-nowrap text-muted-foreground hover:text-[var(--brand)] border-b-2 border-transparent transition-colors duration-150 cursor-pointer shrink-0"
      >
        <Plus className="w-3 h-3" aria-hidden="true" />
        <span>New Board</span>
      </button>
    </nav>
  );
}

export interface SubBoardsBarProps {
  rootBoard: SmartList & { itemCount: number };
  subBoards: Array<SmartList & { itemCount: number }>;
  activeListSlug: string;
  isPublic?: boolean;
  onSelectList: (slug: string) => void;
  onAddSubBoard?: () => void;
  rightActions?: React.ReactNode;
}

/**
 * Level B: Sub-boards of the selected top-level board + contextual board tools & 3-state exposure cue.
 */
export function SubBoardsBar({
  rootBoard,
  subBoards,
  activeListSlug,
  isPublic = false,
  onSelectList,
  onAddSubBoard,
  rightActions,
}: SubBoardsBarProps) {
  return (
    <div
      data-testid="sub-boards-bar"
      className="flex flex-wrap items-center justify-between gap-2 pb-3 mb-4 border-b border-border/70"
    >
      <div className="flex items-center gap-1.5 overflow-x-auto scrollbar-none py-0.5">
        {subBoards.length > 0 && (
          <>
            <button
              type="button"
              onClick={() => onSelectList(rootBoard.slug)}
              className={`px-3 py-1 rounded-full text-xs font-mono whitespace-nowrap transition-colors duration-150 cursor-pointer border ${
                activeListSlug === rootBoard.slug
                  ? "bg-[var(--brand)] text-[var(--brand-foreground)] border-[var(--brand)]"
                  : "bg-card text-muted-foreground border-border hover:text-foreground"
              }`}
            >
              All {rootBoard.title}
            </button>

            {subBoards.map((sub) => {
              const isSubActive = activeListSlug === sub.slug;
              return (
                <button
                  key={sub.id}
                  type="button"
                  onClick={() => onSelectList(sub.slug)}
                  className={`inline-flex items-baseline gap-1.5 px-3 py-1 rounded-full text-xs font-mono whitespace-nowrap transition-colors duration-150 cursor-pointer border ${
                    isSubActive
                      ? "bg-[var(--brand)] text-[var(--brand-foreground)] border-[var(--brand)]"
                      : "bg-card text-muted-foreground border-border hover:text-foreground"
                  }`}
                >
                  <span>{sub.title}</span>
                  <span className="text-[10px] tabular-nums opacity-75">
                    {sub.itemCount}
                  </span>
                </button>
              );
            })}
          </>
        )}

        {onAddSubBoard && (
          <button
            type="button"
            onClick={onAddSubBoard}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-mono text-muted-foreground hover:text-[var(--brand)] border border-dashed border-border hover:border-[var(--brand)]/50 transition-colors cursor-pointer shrink-0"
          >
            <Plus className="w-3 h-3" aria-hidden="true" />
            <span>Sub-Board</span>
          </button>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2 ml-auto">
        <span
          className={`inline-flex items-center gap-1 text-[11px] font-mono ${
            isPublic ? "text-[var(--brand)]" : "text-muted-foreground"
          }`}
        >
          {isPublic ? (
            <>
              <Globe className="w-3 h-3" aria-hidden="true" />
              <span>Shared · Editorial</span>
            </>
          ) : (
            <>
              <Lock className="w-3 h-3" aria-hidden="true" />
              <span>Private · Local Vault</span>
            </>
          )}
        </span>
        {rightActions}
      </div>
    </div>
  );
}
