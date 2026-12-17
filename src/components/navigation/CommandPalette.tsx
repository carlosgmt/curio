"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Compass,
  Heart,
  Layers,
  Loader2,
  Map as MapIcon,
  Maximize2,
  Monitor,
  Moon,
  Plus,
  RefreshCw,
  Search,
  Settings,
  Sun,
  X,
  Zap,
} from "lucide-react";
import type { SmartList } from "@/db";
import { getBoardGlyph } from "@/components/lists/ListTabsBar";
import { apiFetch } from "@/lib/apiClient";
import {
  applyAspectAppearance,
  type PolarityPreference,
} from "@/lib/theme/appearance";

export interface CommandPaletteProps {
  isOpen: boolean;
  onClose: () => void;
  lists: Array<SmartList & { itemCount: number }>;
  activeListSlug: string | null;
  isPlacesBoard: boolean;
  isMapViewActive: boolean;
  onSelectList: (slug: string | null) => void;
  onToggleWishlist: () => void;
  onSelectSave: (saveId: string) => void;
  onCreateBoard: () => void;
  onSyncAll: () => void;
  onToggleMapView?: () => void;
  onOpenExhibition?: () => void;
  onOpenSettings: () => void;
}

interface PaletteEntry {
  id: string;
  section: "Boards" | "Archive Matches" | "Actions";
  label: string;
  subtitle?: string;
  count?: number;
  heroImageUrl?: string | null;
  icon: React.ReactNode;
  onSelect: () => void;
}

interface RemoteSearchMatch {
  saveId: string;
  title: string;
  subtitle: string | null;
  heroImageUrl: string | null;
}

export function CommandPalette({
  isOpen,
  onClose,
  lists,
  activeListSlug,
  isPlacesBoard,
  isMapViewActive,
  onSelectList,
  onToggleWishlist,
  onSelectSave,
  onCreateBoard,
  onSyncAll,
  onToggleMapView,
  onOpenExhibition,
  onOpenSettings,
}: CommandPaletteProps) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const pressedOutsideRef = useRef(false);

  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const [searching, setSearching] = useState(false);
  const [remoteMatches, setRemoteMatches] = useState<RemoteSearchMatch[]>([]);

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
      setQuery("");
      setActiveIndex(0);
      setRemoteMatches([]);
      requestAnimationFrame(() => inputRef.current?.focus());
    } else if (!isOpen && dialog.open) {
      dialog.close();
    }
  }, [isOpen]);

  // Debounced live archive search for >= 2 characters
  useEffect(() => {
    if (!isOpen) return;
    const trimmed = query.trim();
    if (trimmed.length < 2) {
      setRemoteMatches([]);
      setSearching(false);
      return;
    }

    let cancelled = false;
    setSearching(true);
    const timer = setTimeout(async () => {
      try {
        const res = await apiFetch(
          `/api/v1/search?q=${encodeURIComponent(trimmed)}&semantic=true&limit=6`
        );
        if (!res.ok || cancelled) return;
        const data = await res.json().catch(() => ({}));
        if (cancelled) return;

        if (Array.isArray(data.directMatches) && data.directMatches.length > 0) {
          setRemoteMatches(
            data.directMatches.slice(0, 6).map((m: any) => ({
              saveId: m.itemId,
              title: m.title || "Untitled",
              subtitle: m.subtitle || m.kind || null,
              heroImageUrl: m.heroImageUrl || null,
            }))
          );
        } else if (Array.isArray(data.results)) {
          setRemoteMatches(
            data.results.slice(0, 6).map((r: any) => ({
              saveId: r.saveId,
              title: r.title || "Untitled",
              subtitle: r.typePath || r.summary || null,
              heroImageUrl: r.heroImageUrl || null,
            }))
          );
        } else {
          setRemoteMatches([]);
        }
      } catch {
        if (!cancelled) setRemoteMatches([]);
      } finally {
        if (!cancelled) setSearching(false);
      }
    }, 200);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [isOpen, query]);

  const boardParentTitles = useMemo(() => {
    const byId = new Map(lists.map((l) => [l.id, l.title]));
    return byId;
  }, [lists]);

  const entries = useMemo<PaletteEntry[]>(() => {
    const q = query.trim().toLowerCase();
    const out: PaletteEntry[] = [];

    const boardEntries: PaletteEntry[] = [
      {
        id: "board:stream",
        section: "Boards",
        label: "Stream",
        subtitle: activeListSlug === null ? "Active view" : "All saves",
        icon: <Layers className="w-4 h-4 text-[var(--brand)]" aria-hidden="true" />,
        onSelect: () => {
          onSelectList(null);
          onClose();
        },
      },
      {
        id: "board:wishlist",
        section: "Boards",
        label: "Wishlist",
        subtitle: "Saved items wanted or unread/unwatched",
        icon: <Heart className="w-4 h-4 text-[var(--brand)]" aria-hidden="true" />,
        onSelect: () => {
          onToggleWishlist();
          onClose();
        },
      },
      ...lists.map((b) => {
        const Glyph = getBoardGlyph(b.slug);
        const parentTitle = b.parentId ? boardParentTitles.get(b.parentId) : null;
        return {
          id: `board:${b.slug}`,
          section: "Boards" as const,
          label: parentTitle ? `${parentTitle} · ${b.title}` : b.title,
          subtitle: b.slug,
          count: b.itemCount,
          icon: <Glyph className="w-4 h-4 text-[var(--brand)]" aria-hidden="true" />,
          onSelect: () => {
            onSelectList(b.slug);
            onClose();
          },
        };
      }),
    ];

    const filteredBoards = q
      ? boardEntries.filter(
          (e) =>
            e.label.toLowerCase().includes(q) ||
            (e.subtitle && e.subtitle.toLowerCase().includes(q))
        )
      : boardEntries.slice(0, 8);

    out.push(...filteredBoards);

    for (const match of remoteMatches) {
      out.push({
        id: `item:${match.saveId}`,
        section: "Archive Matches",
        label: match.title,
        subtitle: match.subtitle || undefined,
        heroImageUrl: match.heroImageUrl,
        icon: <Compass className="w-4 h-4 text-muted-foreground" aria-hidden="true" />,
        onSelect: () => {
          onClose();
          onSelectSave(match.saveId);
        },
      });
    }

    const setTheme = (polarity: PolarityPreference) => {
      applyAspectAppearance({ polarity });
      onClose();
    };

    const actionEntries: PaletteEntry[] = [
      ...(isPlacesBoard && onToggleMapView
        ? [
            {
              id: "action:toggle-map",
              section: "Actions" as const,
              label: isMapViewActive ? "Switch Places to Cards View" : "Switch Places to Map View",
              subtitle: "Current board",
              icon: <MapIcon className="w-4 h-4 text-[var(--brand)]" aria-hidden="true" />,
              onSelect: () => {
                onToggleMapView();
                onClose();
              },
            },
          ]
        : []),
      {
        id: "action:settings",
        section: "Actions",
        label: "Open Settings",
        subtitle: "Appearance, published boards, sync sources & MCP scopes",
        icon: <Settings className="w-4 h-4 text-[var(--brand)]" aria-hidden="true" />,
        onSelect: () => {
          onClose();
          onOpenSettings();
        },
      },
      {
        id: "action:sync-all",
        section: "Actions",
        label: "Sync All Sources",
        subtitle: "Closet, Purchase Hub, Chef & feeds",
        icon: <RefreshCw className="w-4 h-4 text-[var(--brand)]" aria-hidden="true" />,
        onSelect: () => {
          onClose();
          onSyncAll();
        },
      },
      {
        id: "action:new-board",
        section: "Actions",
        label: "Create New Board",
        subtitle: "Add a curated collection",
        icon: <Plus className="w-4 h-4 text-[var(--brand)]" aria-hidden="true" />,
        onSelect: () => {
          onClose();
          onCreateBoard();
        },
      },
      ...(onOpenExhibition
        ? [
            {
              id: "action:exhibition",
              section: "Actions" as const,
              label: "Open Exhibition Mode",
              subtitle: "Full-screen deck",
              icon: <Maximize2 className="w-4 h-4 text-[var(--brand)]" aria-hidden="true" />,
              onSelect: () => {
                onClose();
                onOpenExhibition();
              },
            },
          ]
        : []),
      {
        id: "action:theme-light",
        section: "Actions",
        label: "Theme: Light Litho",
        icon: <Sun className="w-4 h-4 text-muted-foreground" aria-hidden="true" />,
        onSelect: () => setTheme("light"),
      },
      {
        id: "action:theme-dark",
        section: "Actions",
        label: "Theme: Dark Basalt",
        icon: <Moon className="w-4 h-4 text-muted-foreground" aria-hidden="true" />,
        onSelect: () => setTheme("dark"),
      },
      {
        id: "action:theme-neon",
        section: "Actions",
        label: "Theme: Neon OLED",
        icon: <Zap className="w-4 h-4 text-muted-foreground" aria-hidden="true" />,
        onSelect: () => setTheme("neon"),
      },
      {
        id: "action:theme-system",
        section: "Actions",
        label: "Theme: Auto (System)",
        icon: <Monitor className="w-4 h-4 text-muted-foreground" aria-hidden="true" />,
        onSelect: () => setTheme("auto"),
      },
    ];

    const filteredActions = q
      ? actionEntries.filter(
          (e) =>
            e.label.toLowerCase().includes(q) ||
            (e.subtitle && e.subtitle.toLowerCase().includes(q))
        )
      : actionEntries.slice(0, 5);

    out.push(...filteredActions);

    return out;
  }, [
    query,
    lists,
    boardParentTitles,
    activeListSlug,
    remoteMatches,
    isPlacesBoard,
    isMapViewActive,
    onSelectList,
    onToggleWishlist,
    onSelectSave,
    onCreateBoard,
    onSyncAll,
    onToggleMapView,
    onOpenExhibition,
    onOpenSettings,
    onClose,
  ]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query, remoteMatches.length]);

  const safeActiveIndex = entries.length > 0 ? Math.min(activeIndex, entries.length - 1) : -1;

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (entries.length === 0) return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActiveIndex((prev) => (prev + 1) % entries.length);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActiveIndex((prev) => (prev - 1 + entries.length) % entries.length);
    } else if (e.key === "Enter" && safeActiveIndex >= 0) {
      e.preventDefault();
      entries[safeActiveIndex].onSelect();
    }
  };

  let lastRenderedSection: string | null = null;

  return (
    <dialog
      ref={dialogRef}
      data-testid="command-palette"
      aria-label="Command Palette"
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
      className="mt-12 sm:mt-20 mb-auto mx-auto w-[calc(100%-1.5rem)] max-w-xl rounded-2xl bg-card text-foreground border border-[var(--gallery-hairline)] p-0 backdrop:bg-black/60"
    >
      <div className="flex items-center gap-2.5 px-4 py-3 border-b border-border">
        <Search className="w-4 h-4 text-[var(--brand)] shrink-0" aria-hidden="true" />
        <input
          ref={inputRef}
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder="Jump to board, saved item, or action..."
          aria-label="Jump to board, saved item, or action"
          className="flex-1 bg-transparent text-sm text-foreground placeholder:text-muted-foreground focus:outline-none"
        />
        {searching && <Loader2 className="w-3.5 h-3.5 animate-spin text-muted-foreground" />}
        <button
          type="button"
          onClick={() => dialogRef.current?.close()}
          aria-label="Close command palette"
          className="p-1 rounded-lg text-muted-foreground hover:text-foreground hover:bg-secondary/60 transition cursor-pointer"
        >
          <X className="w-4 h-4" aria-hidden="true" />
        </button>
      </div>

      <div className="max-h-[60dvh] overflow-y-auto overscroll-contain py-2">
        {entries.length === 0 ? (
          <div className="py-10 text-center text-xs font-mono text-muted-foreground">
            {searching ? "Searching archive..." : "No matching boards, saves, or actions."}
          </div>
        ) : (
          entries.map((entry, idx) => {
            const showHeader = entry.section !== lastRenderedSection;
            lastRenderedSection = entry.section;
            const isHighlighted = idx === safeActiveIndex;

            return (
              <React.Fragment key={entry.id}>
                {showHeader && (
                  <div className="px-4 pt-2.5 pb-1 text-xs font-mono uppercase tracking-[0.12em] text-muted-foreground">
                    {entry.section}
                  </div>
                )}
                <button
                  type="button"
                  onMouseEnter={() => setActiveIndex(idx)}
                  onClick={entry.onSelect}
                  className={`w-full px-4 py-2 flex items-center justify-between gap-3 text-left transition-colors cursor-pointer ${
                    isHighlighted
                      ? "bg-[var(--brand-soft)] text-foreground"
                      : "text-foreground hover:bg-secondary/50"
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    {entry.heroImageUrl ? (
                      <img
                        src={entry.heroImageUrl}
                        alt=""
                        className="w-7 h-7 rounded-md object-cover shrink-0 border border-border"
                      />
                    ) : (
                      <span className="w-7 h-7 rounded-md bg-secondary/70 flex items-center justify-center shrink-0">
                        {entry.icon}
                      </span>
                    )}
                    <div className="min-w-0">
                      <div className="text-sm font-medium truncate">{entry.label}</div>
                      {entry.subtitle && (
                        <div className="text-xs font-mono text-muted-foreground truncate">
                          {entry.subtitle}
                        </div>
                      )}
                    </div>
                  </div>
                  {entry.count !== undefined && (
                    <span className="text-[11px] font-mono tabular-nums text-muted-foreground shrink-0">
                      {entry.count}
                    </span>
                  )}
                </button>
              </React.Fragment>
            );
          })
        )}
      </div>

      <div className="px-4 py-2 border-t border-border flex items-center justify-between text-[10px] font-mono text-muted-foreground">
        <span>↑↓ navigate · ↵ open</span>
        <span>esc close</span>
      </div>
    </dialog>
  );
}
