"use client";

import React, { useEffect, useMemo, useRef } from "react";
import { Heart, Layers, Plus, Search, X } from "lucide-react";
import type { SmartList } from "@/db";
import { getBoardGlyph, resolveRootBoardForSlug } from "@/components/lists/ListTabsBar";

export interface MobileBoardIndexSheetProps {
  isOpen: boolean;
  onClose: () => void;
  lists: Array<SmartList & { itemCount: number }>;
  activeListSlug: string | null;
  wishlistActive: boolean;
  totalAllSavesCount?: number;
  wishlistCount?: number;
  onSelectList: (slug: string | null) => void;
  onToggleWishlist: () => void;
  onCreateListClick: () => void;
  onOpenCommandPalette: () => void;
}

export function MobileBoardIndexSheet({
  isOpen,
  onClose,
  lists,
  activeListSlug,
  wishlistActive,
  totalAllSavesCount,
  wishlistCount,
  onSelectList,
  onToggleWishlist,
  onCreateListClick,
  onOpenCommandPalette,
}: MobileBoardIndexSheetProps) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const pressedOutsideRef = useRef(false);

  const isPointerOutside = (
    e: React.PointerEvent<HTMLDialogElement>,
    dialog: HTMLDialogElement
  ) => {
    const rect = dialog.getBoundingClientRect();
    return (
      e.clientX < rect.left ||
      e.clientX > rect.right ||
      e.clientY < rect.top ||
      e.clientY > rect.bottom
    );
  };

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (isOpen && !dialog.open) {
      dialog.showModal();
    } else if (!isOpen && dialog.open) {
      dialog.close();
    }
  }, [isOpen]);

  const { rootBoards, childBoards, activeRoot } = useMemo(() => {
    const idSet = new Set(lists.map((l) => l.id));
    const roots = lists.filter((l) => !l.parentId || !idSet.has(l.parentId));
    const root = resolveRootBoardForSlug(lists, activeListSlug);
    const children = root ? lists.filter((l) => l.parentId === root.id) : [];
    return { rootBoards: roots, childBoards: children, activeRoot: root };
  }, [lists, activeListSlug]);

  return (
    <dialog
      ref={dialogRef}
      data-testid="mobile-board-index-sheet"
      aria-labelledby="mobile-board-index-title"
      onClose={onClose}
      onPointerDown={(e) => {
        const dialog = dialogRef.current;
        pressedOutsideRef.current = Boolean(
          dialog && e.target === dialog && isPointerOutside(e, dialog)
        );
      }}
      onPointerUp={(e) => {
        const dialog = dialogRef.current;
        if (
          pressedOutsideRef.current &&
          dialog &&
          e.target === dialog &&
          isPointerOutside(e, dialog)
        ) {
          dialog.close();
        }
        pressedOutsideRef.current = false;
      }}
      className="mt-auto mb-0 sm:my-auto mx-auto w-full max-w-lg rounded-t-2xl sm:rounded-2xl bg-card text-foreground border border-[var(--gallery-hairline)] p-0 shadow-[var(--shadow-float)] backdrop:bg-black/50"
    >
      <div className="px-5 pt-4 pb-3 border-b border-[var(--gallery-hairline)] flex items-center justify-between gap-3">
        <div>
          <h2
            id="mobile-board-index-title"
            className="font-serif-editorial text-lg font-medium text-foreground"
          >
            Curio Archive
          </h2>
          <p className="text-[11px] font-mono text-muted-foreground">
            {rootBoards.length} boards
          </p>
        </div>
        <button
          type="button"
          onClick={() => dialogRef.current?.close()}
          aria-label="Close board index"
          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-mono text-muted-foreground hover:text-foreground hover:bg-secondary/70 transition cursor-pointer"
        >
          <span>Done</span>
          <X className="w-3.5 h-3.5" aria-hidden="true" />
        </button>
      </div>

      <div className="p-5 max-h-[75dvh] overflow-y-auto overscroll-contain space-y-5 pb-[max(1.25rem,env(safe-area-inset-bottom))]">
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => {
              onSelectList(null);
              onClose();
            }}
            className={`flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl border text-left transition-colors cursor-pointer ${
              activeListSlug === null && !wishlistActive
                ? "border-[var(--brand)] bg-[var(--brand-soft)] text-foreground"
                : "border-border bg-card text-foreground hover:border-foreground/30"
            }`}
          >
            <span className="flex items-center gap-2 min-w-0">
              <Layers className="w-4 h-4 text-[var(--brand)] shrink-0" aria-hidden="true" />
              <span className="font-serif-editorial text-base truncate">Stream</span>
            </span>
            {totalAllSavesCount !== undefined && (
              <span className="text-[11px] font-mono tabular-nums text-muted-foreground shrink-0">
                {totalAllSavesCount}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => {
              onToggleWishlist();
              onClose();
            }}
            className={`flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl border text-left transition-colors cursor-pointer ${
              wishlistActive
                ? "border-[var(--brand)] bg-[var(--brand-soft)] text-foreground"
                : "border-border bg-card text-foreground hover:border-foreground/30"
            }`}
          >
            <span className="flex items-center gap-2 min-w-0">
              <Heart
                className={`w-4 h-4 text-[var(--brand)] shrink-0 ${
                  wishlistActive ? "fill-[var(--brand)]" : ""
                }`}
                aria-hidden="true"
              />
              <span className="font-serif-editorial text-base truncate">Wishlist</span>
            </span>
            {wishlistCount !== undefined && (
              <span className="text-[11px] font-mono tabular-nums text-muted-foreground shrink-0">
                {wishlistCount}
              </span>
            )}
          </button>

          {rootBoards.map((board) => {
            const Glyph = getBoardGlyph(board.slug);
            const isActive =
              activeListSlug === board.slug || activeRoot?.id === board.id;
            return (
              <button
                key={board.id}
                type="button"
                onClick={() => {
                  onSelectList(board.slug);
                  onClose();
                }}
                className={`flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl border text-left transition-colors cursor-pointer ${
                  isActive
                    ? "border-[var(--brand)] bg-[var(--brand-soft)] text-foreground"
                    : "border-border bg-card text-foreground hover:border-foreground/30"
                }`}
              >
                <span className="flex items-center gap-2 min-w-0">
                  <Glyph className="w-4 h-4 text-[var(--brand)] shrink-0" aria-hidden="true" />
                  <span className="font-serif-editorial text-base truncate">{board.title}</span>
                </span>
                <span className="text-[11px] font-mono tabular-nums text-muted-foreground shrink-0">
                  {board.itemCount}
                </span>
              </button>
            );
          })}
        </div>

        {activeRoot && childBoards.length > 0 && (
          <div className="space-y-2 pt-2 border-t border-border">
            <div className="text-[10px] font-mono uppercase tracking-[0.12em] text-muted-foreground">
              In {activeRoot.title}
            </div>
            <div className="flex flex-wrap gap-1.5">
              {childBoards.map((sub) => (
                <button
                  key={sub.id}
                  type="button"
                  onClick={() => {
                    onSelectList(sub.slug);
                    onClose();
                  }}
                  className={`inline-flex items-baseline gap-1.5 px-3 py-1.5 rounded-full text-xs font-mono border cursor-pointer ${
                    activeListSlug === sub.slug
                      ? "bg-[var(--brand)] text-[var(--brand-foreground)] border-[var(--brand)]"
                      : "bg-card border-border text-foreground"
                  }`}
                >
                  <span>{sub.title}</span>
                  <span className="text-[10px] opacity-75 tabular-nums">{sub.itemCount}</span>
                </button>
              ))}
            </div>
          </div>
        )}

        <div className="pt-2 border-t border-border flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              onClose();
              onCreateListClick();
            }}
            className="flex-1 inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-mono border border-border bg-card text-foreground cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5 text-[var(--brand)]" aria-hidden="true" />
            <span>New Board</span>
          </button>
          <button
            type="button"
            onClick={() => {
              onClose();
              onOpenCommandPalette();
            }}
            className="flex-1 inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-mono bg-[var(--brand)] text-[var(--brand-foreground)] cursor-pointer"
          >
            <Search className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Quick Jump</span>
          </button>
        </div>
      </div>
    </dialog>
  );
}
