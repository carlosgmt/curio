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

export const RETIRED_FLAT_ROOM_TAB_SLUGS = new Set([
  "cellar",
  "wine-cellar",
  "books",
  "films",
  "music",
  "music-digest",
]);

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
  lists: Array<SmartList & { itemCount: number; rolledUpItemCount?: number }>;
  activeListSlug: string | null;
  totalAllSavesCount?: number;
  onSelectList: (slug: string | null) => void;
  onCreateListClick: () => void;
  wishlistActive?: boolean;
  wishlistCount?: number;
  onToggleWishlist?: () => void;
  inlineInStage?: boolean;
  trailingControls?: React.ReactNode;
}

export function resolveRootBoardForSlug(
  lists: Array<SmartList & { itemCount: number; rolledUpItemCount?: number }>,
  activeSlug: string | null
): (SmartList & { itemCount: number; rolledUpItemCount?: number }) | null {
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
  inlineInStage = false,
  trailingControls,
}: ListTabsBarProps) {
  const { childCountMap, rolledUpCountMap } = React.useMemo(() => {
    const childMap = new Map<string, number>();
    const childrenByParent = new Map<
      string,
      Array<SmartList & { itemCount: number; rolledUpItemCount?: number }>
    >();
    for (const l of lists) {
      if (l.parentId) {
        childMap.set(l.parentId, (childMap.get(l.parentId) || 0) + 1);
        const arr = childrenByParent.get(l.parentId) || [];
        arr.push(l);
        childrenByParent.set(l.parentId, arr);
      }
    }
    const memo = new Map<string, number>();
    const computeTotal = (
      board: SmartList & { itemCount: number; rolledUpItemCount?: number },
      seen: Set<string>
    ): number => {
      if (typeof board.rolledUpItemCount === "number") {
        memo.set(board.id, board.rolledUpItemCount);
        return board.rolledUpItemCount;
      }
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
      const sum = kids.length > 0 && ownCount >= kidsSum ? ownCount : ownCount + kidsSum;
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

  const displayLists = React.useMemo(() => {
    const idSet = new Set(lists.map((l) => l.id));
    return lists.filter(
      (l) =>
        (!l.parentId || !idSet.has(l.parentId)) &&
        !RETIRED_FLAT_ROOM_TAB_SLUGS.has(l.slug.toLowerCase())
    );
  }, [lists]);

  if (inlineInStage) {
    return (
      <nav
        aria-label="Top-level boards"
        className="hidden md:flex items-center justify-between gap-3 min-w-0"
      >
        <div className="flex items-center gap-3 overflow-x-auto whitespace-nowrap no-scrollbar min-w-0">
          <button
            type="button"
            onClick={() => onSelectList(null)}
            className={`inline-flex items-center gap-1.5 text-xs transition-colors duration-150 shrink-0 ${
              activeListSlug === null && !wishlistActive
                ? "font-semibold text-foreground"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            <span>Stream</span>
            {totalAllSavesCount !== undefined && (
              <span
                className={`font-mono tabular-nums text-xs ${
                  activeListSlug === null && !wishlistActive
                    ? "text-[var(--brand)]"
                    : "text-muted-foreground"
                }`}
              >
                {totalAllSavesCount.toLocaleString()}
              </span>
            )}
          </button>

          {onToggleWishlist && (
            <button
              type="button"
              data-testid="wishlist-filter"
              onClick={onToggleWishlist}
              className={`inline-flex items-center gap-1.5 text-xs transition-colors duration-150 shrink-0 ${
                wishlistActive
                  ? "font-semibold text-foreground"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              <span>Wishlist</span>
              {wishlistCount !== undefined && (
                <span
                  className={`font-mono tabular-nums text-xs ${
                    wishlistActive ? "text-[var(--brand)]" : "text-muted-foreground"
                  }`}
                >
                  {wishlistCount.toLocaleString()}
                </span>
              )}
            </button>
          )}

          {displayLists.map((list) => {
            const isActive =
              activeListSlug === list.slug || activeRootBoard?.id === list.id;
            const count = rolledUpCountMap.get(list.id) ?? list.itemCount;
            return (
              <button
                key={list.id}
                type="button"
                onClick={() => onSelectList(list.slug)}
                className={`inline-flex items-center gap-1.5 text-xs transition-colors duration-150 shrink-0 ${
                  isActive
                    ? "font-semibold text-foreground"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                <span>{list.title}</span>
                <span
                  className={`font-mono tabular-nums text-xs ${
                    isActive ? "text-[var(--brand)]" : "text-muted-foreground"
                  }`}
                >
                  {count.toLocaleString()}
                </span>
              </button>
            );
          })}

          <button
            type="button"
            onClick={onCreateListClick}
            className="inline-flex items-center gap-1 text-xs font-mono text-muted-foreground hover:text-[var(--brand)] transition-colors shrink-0"
          >
            <Plus className="w-3 h-3" aria-hidden="true" />
            <span>Board</span>
          </button>
        </div>

        {trailingControls && (
          <div className="flex items-center gap-2 shrink-0">{trailingControls}</div>
        )}
      </nav>
    );
  }

  return (
    <nav
      aria-label="Top-level boards"
      className="hidden md:flex items-center gap-5 overflow-x-auto border-b border-border pb-2 mb-5 scrollbar-none"
    >
      <button
        type="button"
        onClick={() => onSelectList(null)}
        className={`inline-flex items-center gap-1.5 text-xs whitespace-nowrap transition-colors duration-150 shrink-0 ${
          activeListSlug === null && !wishlistActive
            ? "text-foreground font-semibold"
            : "text-muted-foreground hover:text-foreground"
        }`}
      >
        <Layers className="w-3.5 h-3.5 text-[var(--brand)]" aria-hidden="true" />
        <span>Stream</span>
        {totalAllSavesCount !== undefined && (
          <span className="text-xs font-mono tabular-nums text-muted-foreground">
            {totalAllSavesCount.toLocaleString()}
          </span>
        )}
      </button>

      {onToggleWishlist && (
        <button
          type="button"
          data-testid="wishlist-filter"
          onClick={onToggleWishlist}
          className={`inline-flex items-center gap-1.5 text-xs whitespace-nowrap transition-colors duration-150 shrink-0 ${
            wishlistActive
              ? "text-foreground font-semibold"
              : "text-muted-foreground hover:text-foreground"
          }`}
        >
          <Heart className="w-3.5 h-3.5 text-[var(--brand)]" aria-hidden="true" />
          <span>Wishlist</span>
          {wishlistCount !== undefined && (
            <span className="text-xs font-mono tabular-nums text-muted-foreground">
              {wishlistCount.toLocaleString()}
            </span>
          )}
        </button>
      )}

      {displayLists.map((list) => {
        const isActive =
          activeListSlug === list.slug || activeRootBoard?.id === list.id;
        const subBoardCount = childCountMap.get(list.id) || 0;
        const BoardGlyph = getBoardGlyph(list.slug);
        const count = rolledUpCountMap.get(list.id) ?? list.itemCount;

        return (
          <button
            key={list.id}
            type="button"
            onClick={() => onSelectList(list.slug)}
            className={`inline-flex items-center gap-1.5 text-xs whitespace-nowrap transition-colors duration-150 shrink-0 ${
              isActive
                ? "text-foreground font-semibold"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            <BoardGlyph className="w-3.5 h-3.5 text-[var(--brand)]" aria-hidden="true" />
            <span>{list.title}</span>
            <span className="text-xs font-mono tabular-nums text-muted-foreground">
              {count.toLocaleString()}
              {subBoardCount > 0 ? ` (+${subBoardCount})` : ""}
            </span>
          </button>
        );
      })}

      <button
        type="button"
        onClick={onCreateListClick}
        className="inline-flex items-center gap-1 ml-auto text-xs font-mono whitespace-nowrap text-muted-foreground hover:text-[var(--brand)] transition-colors shrink-0"
      >
        <Plus className="w-3 h-3" aria-hidden="true" />
        <span>New Board</span>
      </button>

      {trailingControls}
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
      className="flex flex-wrap items-center justify-between gap-2 pb-3 mb-4 border-b border-border"
    >
      <div className="flex items-center gap-1.5 overflow-x-auto scrollbar-none py-0.5">
        {subBoards.length > 0 && (
          <div className="asp-connected-group">
            <button
              type="button"
              onClick={() => onSelectList(rootBoard.slug)}
              className={`asp-connected-btn${
                activeListSlug === rootBoard.slug ? " active" : ""
              }`}
            >
              <span>All {rootBoard.title}</span>
            </button>

            {subBoards.map((sub) => {
              const isSubActive = activeListSlug === sub.slug;
              return (
                <button
                  key={sub.id}
                  type="button"
                  onClick={() => onSelectList(sub.slug)}
                  className={`asp-connected-btn${isSubActive ? " active" : ""}`}
                >
                  <span>{sub.title}</span>
                  <span className="text-xs font-mono tabular-nums opacity-80">
                    {sub.itemCount}
                  </span>
                </button>
              );
            })}
          </div>
        )}

        {onAddSubBoard && (
          <button
            type="button"
            onClick={onAddSubBoard}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-[10px] text-xs font-mono text-muted-foreground hover:text-foreground bg-secondary transition-colors shrink-0"
          >
            <Plus className="w-3 h-3" aria-hidden="true" />
            <span>Sub-Board</span>
          </button>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2 ml-auto">
        <span
          className={`inline-flex items-center gap-1 text-xs font-mono ${
            isPublic ? "text-[var(--brand)]" : "text-muted-foreground"
          }`}
        >
          {isPublic ? (
            <>
              <Globe className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Shared · Editorial</span>
            </>
          ) : (
            <>
              <Lock className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Private · Local Vault</span>
            </>
          )}
        </span>
        {rightActions}
      </div>
    </div>
  );
}
