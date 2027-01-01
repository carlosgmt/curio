"use client";

import React, { useEffect, useMemo, useRef } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ExternalLink, Heart, Layers, Plus, Search, X } from "lucide-react";
import type { SmartList } from "@/db";
import { MicroPebbleBadge, startAspectTransition } from "@/aspect/react";
import {
  getBoardGlyph,
  RETIRED_FLAT_ROOM_TAB_SLUGS,
  resolveRootBoardForSlug,
} from "@/components/lists/ListTabsBar";
import {
  EXPERIENCE_PORTALS,
  resolveHomepageDjHref,
  SIBLING_LAUNCHERS,
  type ExperiencePortalId,
} from "@/components/navigation/ExperiencesDock";

export interface MobileBoardIndexSheetProps {
  isOpen: boolean;
  onClose: () => void;
  lists: Array<SmartList & { itemCount: number; rolledUpItemCount?: number }>;
  activeListSlug: string | null;
  activePortalId?: ExperiencePortalId | null;
  isStandaloneRoom?: boolean;
  wishlistActive: boolean;
  totalAllSavesCount?: number;
  wishlistCount?: number;
  portalCounts?: Partial<Record<ExperiencePortalId, number>>;
  onSelectList: (slug: string | null) => void;
  onToggleWishlist: () => void;
  onCreateListClick?: () => void;
  onOpenCommandPalette: () => void;
}

export function MobileBoardIndexSheet({
  isOpen,
  onClose,
  lists,
  activeListSlug,
  activePortalId = null,
  isStandaloneRoom = false,
  wishlistActive,
  totalAllSavesCount,
  wishlistCount,
  portalCounts = {},
  onSelectList,
  onToggleWishlist,
  onCreateListClick,
  onOpenCommandPalette,
}: MobileBoardIndexSheetProps) {
  const router = useRouter();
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
    const roots = lists.filter(
      (l) =>
        (!l.parentId || !idSet.has(l.parentId)) &&
        !RETIRED_FLAT_ROOM_TAB_SLUGS.has(l.slug.toLowerCase())
    );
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
      className="asp-dialog mt-auto mb-0 sm:my-auto mx-auto w-full max-w-lg rounded-t-2xl sm:rounded-2xl bg-card text-foreground p-0"
    >
      <div className="px-5 pt-4 pb-3 border-b border-border flex items-center justify-between gap-3">
        <div>
          <h2
            id="mobile-board-index-title"
            className="font-serif-editorial text-lg font-bold tracking-[-0.02em] text-foreground"
          >
            Curio Directory
          </h2>
          <p className="text-xs font-mono text-muted-foreground">
            Specialized rooms, sibling apps &amp; curated boards
          </p>
        </div>
        <button
          type="button"
          onClick={() => dialogRef.current?.close()}
          aria-label="Close directory"
          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-[10px] text-xs font-mono bg-secondary text-foreground transition-colors"
        >
          <span>Done</span>
          <X className="w-3.5 h-3.5" aria-hidden="true" />
        </button>
      </div>

      <div className="p-5 max-h-[78dvh] overflow-y-auto overscroll-contain space-y-5 pb-[max(1.25rem,env(safe-area-inset-bottom))]">
        {/* 3x2 Fourier Pebble Specialized Room Portals */}
        <div className="space-y-2">
          <h3 className="text-xs font-semibold text-muted-foreground">
            Experiences
          </h3>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
            {EXPERIENCE_PORTALS.map((portal) => {
              const count = portalCounts[portal.id];
              const isPortalActive = activePortalId === portal.id;
              return (
                <Link
                  key={portal.id}
                  href={portal.href}
                  aria-current={isPortalActive ? "page" : undefined}
                  onClick={(e) => {
                    e.preventDefault();
                    onClose();
                    if (portal.id === "places") {
                      onSelectList("places");
                      return;
                    }
                    if (portal.id === "m-said") {
                      onSelectList("m-said");
                      return;
                    }
                    if (isPortalActive) return;
                    startAspectTransition(() => {
                      router.push(portal.href);
                    });
                  }}
                  className={`flex items-center justify-between gap-2 px-3 py-2.5 rounded-[14px] hover:opacity-90 transition-all duration-150 ${
                    isPortalActive
                      ? "bg-[var(--brand)] text-[var(--brand-foreground)]"
                      : "bg-secondary text-foreground"
                  }`}
                >
                  <span className="flex items-center gap-2 min-w-0">
                    <MicroPebbleBadge
                      seed={portal.seed}
                      hex={portal.hex}
                      glyph={portal.glyph}
                      size={22}
                    />
                    <span className="text-xs font-semibold truncate">
                      {portal.shortLabel}
                    </span>
                  </span>
                  {typeof count === "number" && (
                    <span
                      className={`text-xs font-mono tabular-nums shrink-0 ${
                        isPortalActive ? "opacity-85" : "text-muted-foreground"
                      }`}
                    >
                      {count}
                    </span>
                  )}
                </Link>
              );
            })}
          </div>
        </div>

        {/* Sibling Mini-App Launchers */}
        <div className="flex flex-wrap items-center gap-1.5 pt-3 border-t border-border">
          {SIBLING_LAUNCHERS.map((sib) => {
            const href = sib.id === "dj" ? resolveHomepageDjHref() : sib.href;
            return (
              <a
                key={sib.id}
                href={href}
                target="_blank"
                rel="noopener noreferrer"
                onClick={onClose}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-[10px] bg-secondary text-xs font-mono text-foreground"
              >
                <span>{sib.label}</span>
                <ExternalLink className="w-3 h-3 text-muted-foreground" aria-hidden="true" />
              </a>
            );
          })}
        </div>

        {/* Archive Boards with Exact Rolled-Up Counts */}
        <div className="space-y-2 pt-3 border-t border-border">
          <h3 className="text-xs font-semibold text-muted-foreground">
            Archive Boards
          </h3>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => {
                onSelectList(null);
                onClose();
              }}
              className={`flex items-center justify-between gap-2 px-3 py-2.5 rounded-[14px] text-left transition-colors ${
                !isStandaloneRoom &&
                !activePortalId &&
                activeListSlug === null &&
                !wishlistActive
                  ? "bg-[var(--brand)] text-[var(--brand-foreground)]"
                  : "bg-secondary text-foreground"
              }`}
            >
              <span className="flex items-center gap-2 min-w-0">
                <Layers className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span className="text-xs font-semibold truncate">Stream</span>
              </span>
              {totalAllSavesCount !== undefined && (
                <span className="text-xs font-mono tabular-nums opacity-80 shrink-0">
                  {totalAllSavesCount.toLocaleString()}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => {
                onToggleWishlist();
                onClose();
              }}
              className={`flex items-center justify-between gap-2 px-3 py-2.5 rounded-[14px] text-left transition-colors ${
                wishlistActive
                  ? "bg-[var(--brand)] text-[var(--brand-foreground)]"
                  : "bg-secondary text-foreground"
              }`}
            >
              <span className="flex items-center gap-2 min-w-0">
                <Heart className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span className="text-xs font-semibold truncate">Wishlist</span>
              </span>
              {wishlistCount !== undefined && (
                <span className="text-xs font-mono tabular-nums opacity-80 shrink-0">
                  {wishlistCount.toLocaleString()}
                </span>
              )}
            </button>

            {rootBoards.map((board) => {
              const Glyph = getBoardGlyph(board.slug);
              const isActive =
                activeListSlug === board.slug || activeRoot?.id === board.id;
              const count = board.rolledUpItemCount ?? board.itemCount;
              return (
                <button
                  key={board.id}
                  type="button"
                  onClick={() => {
                    onSelectList(board.slug);
                    onClose();
                  }}
                  className={`flex items-center justify-between gap-2 px-3 py-2.5 rounded-[14px] text-left transition-colors ${
                    isActive
                      ? "bg-[var(--brand)] text-[var(--brand-foreground)]"
                      : "bg-secondary text-foreground"
                  }`}
                >
                  <span className="flex items-center gap-2 min-w-0">
                    <Glyph className="w-4 h-4 shrink-0" aria-hidden="true" />
                    <span className="text-xs font-semibold truncate">
                      {board.title}
                    </span>
                  </span>
                  <span className="text-xs font-mono tabular-nums opacity-80 shrink-0">
                    {count.toLocaleString()}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {activeRoot && childBoards.length > 0 && (
          <div className="space-y-2 pt-3 border-t border-border">
            <h3 className="text-xs font-semibold text-muted-foreground">
              In {activeRoot.title}
            </h3>
            <div className="flex flex-wrap gap-1.5">
              {childBoards.map((sub) => {
                const active = activeListSlug === sub.slug;
                return (
                  <button
                    key={sub.id}
                    type="button"
                    onClick={() => {
                      onSelectList(sub.slug);
                      onClose();
                    }}
                    className={`inline-flex items-baseline gap-1.5 px-3 py-1.5 text-xs font-mono transition-all ${
                      active
                        ? "rounded-[18px] bg-[var(--brand)] text-[var(--brand-foreground)]"
                        : "rounded-[10px] bg-secondary text-foreground"
                    }`}
                  >
                    <span>{sub.title}</span>
                    <span className="text-xs opacity-75 tabular-nums">
                      {sub.itemCount}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        <div className="pt-3 border-t border-border flex items-center gap-2">
          {onCreateListClick && (
            <button
              type="button"
              onClick={() => {
                onClose();
                onCreateListClick();
              }}
              className="flex-1 inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 rounded-[12px] text-xs font-mono bg-secondary text-foreground"
            >
              <Plus className="w-3.5 h-3.5 text-[var(--brand)]" aria-hidden="true" />
              <span>New Board</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              onClose();
              onOpenCommandPalette();
            }}
            className="flex-1 inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 rounded-[12px] text-xs font-mono bg-[var(--brand)] text-[var(--brand-foreground)]"
          >
            <Search className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Teleport (⌘K)</span>
          </button>
        </div>
      </div>
    </dialog>
  );
}
