"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Compass,
  Heart,
  Layers,
  Loader2,
  Map as MapIcon,
  Maximize2,
  Plus,
  RefreshCw,
  Search,
  Settings,
  X,
} from "lucide-react";
import type { SmartList } from "@/db";
import { MicroPebbleBadge, startAspectTransition } from "@/aspect/react";
import { Kbd } from "@/components/ui/kbd";
import { getBoardGlyph } from "@/components/lists/ListTabsBar";
import { EXPERIENCE_PORTALS } from "@/components/navigation/ExperiencesDock";
import { apiFetch } from "@/lib/apiClient";

export interface CommandPaletteProps {
  isOpen: boolean;
  onClose: () => void;
  lists: Array<SmartList & { itemCount: number }>;
  activeListSlug?: string | null;
  isPlacesBoard?: boolean;
  isMapViewActive?: boolean;
  onSelectList?: (slug: string | null) => void;
  onToggleWishlist?: () => void;
  onSelectSave?: (saveId: string) => void;
  onCreateBoard?: () => void;
  onSyncAll?: () => void;
  onToggleMapView?: () => void;
  onOpenExhibition?: () => void;
  onOpenSettings?: () => void;
}

interface PaletteEntry {
  id: string;
  section: "Rooms" | "Boards" | "Archive Matches" | "Actions";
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

const RETIRED_FLAT_ROOM_SLUGS = new Set([
  "cellar",
  "wine-cellar",
  "books",
  "films",
  "music",
  "music-digest",
]);

export function CommandPalette({
  isOpen,
  onClose,
  lists,
  activeListSlug = null,
  isPlacesBoard = false,
  isMapViewActive = false,
  onSelectList,
  onToggleWishlist,
  onSelectSave,
  onCreateBoard,
  onSyncAll,
  onToggleMapView,
  onOpenExhibition,
  onOpenSettings,
}: CommandPaletteProps) {
  const router = useRouter();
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
            data.directMatches.slice(0, 6).map((m: Record<string, unknown>) => ({
              saveId: String(m.itemId || ""),
              title: String(m.title || "Untitled"),
              subtitle: (m.subtitle as string) || (m.kind as string) || null,
              heroImageUrl: (m.heroImageUrl as string) || null,
            }))
          );
        } else if (Array.isArray(data.results)) {
          setRemoteMatches(
            data.results.slice(0, 6).map((r: Record<string, unknown>) => ({
              saveId: String(r.saveId || ""),
              title: String(r.title || "Untitled"),
              subtitle: (r.typePath as string) || (r.summary as string) || null,
              heroImageUrl: (r.heroImageUrl as string) || null,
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
    return new Map(lists.map((l) => [l.id, l.title]));
  }, [lists]);

  const navigateTo = (href: string) => {
    onClose();
    startAspectTransition(() => {
      router.push(href);
    });
  };

  const entries = useMemo<PaletteEntry[]>(() => {
    const q = query.trim().toLowerCase();
    const out: PaletteEntry[] = [];

    const roomEntries: PaletteEntry[] = EXPERIENCE_PORTALS.map((portal) => ({
      id: `room:${portal.id}`,
      section: "Rooms",
      label: portal.label,
      subtitle: portal.href,
      icon: (
        <MicroPebbleBadge
          seed={portal.seed}
          hex={portal.hex}
          glyph={portal.glyph}
          size={22}
        />
      ),
      onSelect: () => navigateTo(portal.href),
    }));

    const filteredRooms = q
      ? roomEntries.filter(
          (e) =>
            e.label.toLowerCase().includes(q) ||
            (e.subtitle && e.subtitle.toLowerCase().includes(q))
        )
      : roomEntries;
    out.push(...filteredRooms);

    const boardEntries: PaletteEntry[] = [
      {
        id: "board:stream",
        section: "Boards",
        label: "Vault Stream",
        subtitle: activeListSlug === null ? "Active view" : "All saves",
        icon: <Layers className="w-4 h-4 text-[var(--brand)]" aria-hidden="true" />,
        onSelect: () => {
          if (onSelectList) {
            onSelectList(null);
            onClose();
          } else {
            navigateTo("/");
          }
        },
      },
      {
        id: "board:wishlist",
        section: "Boards",
        label: "Wishlist",
        subtitle: "Saved items wanted or unread/unwatched",
        icon: <Heart className="w-4 h-4 text-[var(--brand)]" aria-hidden="true" />,
        onSelect: () => {
          if (onToggleWishlist) {
            onToggleWishlist();
            onClose();
          } else {
            navigateTo("/?wishlist=1");
          }
        },
      },
      ...lists
        .filter((b) => !RETIRED_FLAT_ROOM_SLUGS.has(b.slug))
        .map((b) => {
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
              if (onSelectList) {
                onSelectList(b.slug);
                onClose();
              } else {
                navigateTo(`/?board=${encodeURIComponent(b.slug)}`);
              }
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
      : boardEntries.slice(0, 6);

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
          if (onSelectSave) {
            onSelectSave(match.saveId);
          } else {
            router.push(`/card/${match.saveId}`);
          }
        },
      });
    }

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
          if (onOpenSettings) {
            onOpenSettings();
          } else {
            router.push("/settings");
          }
        },
      },
      ...(onSyncAll
        ? [
            {
              id: "action:sync-all",
              section: "Actions" as const,
              label: "Sync All Sources",
              subtitle: "Closet, Purchase Hub, Chef & feeds",
              icon: <RefreshCw className="w-4 h-4 text-[var(--brand)]" aria-hidden="true" />,
              onSelect: () => {
                onClose();
                onSyncAll();
              },
            },
          ]
        : []),
      ...(onCreateBoard
        ? [
            {
              id: "action:new-board",
              section: "Actions" as const,
              label: "Create New Board",
              subtitle: "Add a curated collection",
              icon: <Plus className="w-4 h-4 text-[var(--brand)]" aria-hidden="true" />,
              onSelect: () => {
                onClose();
                onCreateBoard();
              },
            },
          ]
        : []),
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
    router,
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
      className="asp-dialog mt-12 sm:mt-20 mb-auto mx-auto w-[calc(100%-1.5rem)] max-w-xl p-0"
    >
      <div className="asp-cmd-panel">
        <div className="asp-cmd-input-row">
          <Search className="w-4 h-4 text-[var(--brand)] shrink-0" aria-hidden="true" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="Teleport to room, board, saved item, or action..."
            aria-label="Teleport to room, board, saved item, or action"
            className="asp-cmd-input"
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

        <div className="asp-cmd-list max-h-[60dvh] overflow-y-auto overscroll-contain">
          {entries.length === 0 ? (
            <div className="py-10 text-center text-xs font-mono text-muted-foreground">
              {searching ? "Searching archive..." : "No matching rooms, boards, or saves."}
            </div>
          ) : (
            entries.map((entry, idx) => {
              const showHeader = entry.section !== lastRenderedSection;
              lastRenderedSection = entry.section;
              const isHighlighted = idx === safeActiveIndex;

              return (
                <React.Fragment key={entry.id}>
                  {showHeader && (
                    <div className="asp-cmd-group px-2 pt-2.5 pb-1 text-xs uppercase tracking-[0.12em]">
                      {entry.section}
                    </div>
                  )}
                  <button
                    type="button"
                    onMouseEnter={() => setActiveIndex(idx)}
                    onClick={entry.onSelect}
                    className={`asp-cmd-item${isHighlighted ? " asp-cmd-item--active" : ""}`}
                  >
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
                    <div className="asp-cmd-item-main">
                      <div className="text-sm font-medium truncate">{entry.label}</div>
                      {entry.subtitle && (
                        <div className="text-xs font-mono text-muted-foreground truncate">
                          {entry.subtitle}
                        </div>
                      )}
                    </div>
                    {entry.count !== undefined && (
                      <span className="text-xs font-mono tabular-nums text-muted-foreground shrink-0">
                        {entry.count}
                      </span>
                    )}
                  </button>
                </React.Fragment>
              );
            })
          )}
        </div>

        <div className="px-4 py-2 border-t border-border flex items-center justify-between gap-2 text-xs font-mono text-muted-foreground">
          <span className="inline-flex items-center gap-1.5">
            <Kbd>↑</Kbd>
            <Kbd>↓</Kbd>
            <span>navigate</span>
            <Kbd>↵</Kbd>
            <span>open</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <Kbd>esc</Kbd>
            <span>close</span>
          </span>
        </div>
      </div>
    </dialog>
  );
}
