"use client";

import React, { useState, useEffect, useMemo, useRef } from "react";
import {
  Archive,
  Check,
  CheckSquare,
  FolderMinus,
  FolderPlus,
  Heart,
  Link2,
  Loader2,
  Maximize2,
  MoreHorizontal,
  PackageCheck,
  Bookmark,
  Trash2,
} from "lucide-react";
import { wishLabel } from "@/lib/wishlist";
import { canWishlist } from "@/lib/cards/capabilities";
import {
  silhouetteRegistry,
  type CanonicalArchetypeId,
  type SilhouetteDensity,
} from "./registry";
import { resolveArchetypeFromV2 } from "@/lib/v2/projection/archetypeMap";
import { SynapsePill } from "../connections/SynapsePill";
import { AddToListPopover } from "../lists/AddToListPopover";
import type { CandidateFallback } from "./DisambiguationBar";
import type { ConnectedItem } from "@/lib/connections/service";
import { partitionConnections } from "@/lib/connections/classify";
import type { ItemKind } from "@/db/v2/facets";
import type { UserAffiliateTags } from "@/lib/commerce/affiliate";
import { apiFetch } from "@/lib/apiClient";

const MAX_INLINE_PILLS = 2;

export interface CardData {
  save: {
    id: string;
    isPrivateMemo: boolean;
    privateTitle?: string | null;
    wishlist?: boolean | null;
    personalNotes?: string | null;
    userCustomValues?: any;
    candidateFallbacks?: CandidateFallback[] | null;
    typePath?: string | null;
    autoTags?: string[] | null;
    enrichmentStatus?: string | null;
    createdAt: string | Date;
  };
  entity?: {
    id: string;
    title: string;
    summary?: string | null;
    heroImageUrl?: string | null;
    coreType: string;
    typePath?: string | null;
    brandOrCreator?: string | null;
    canonicalUrl: string;
    priceCents?: number | null;
    currency?: string | null;
    ucpSkuId?: string | null;
    coreStructuredData?: any;
    extendedAttributes?: any;
  } | null;
  primarySource?: any;
  connections?: ConnectedItem[];
  creatorAffiliateTags?: UserAffiliateTags | null;
  v2?: {
    kind: ItemKind;
    subtype: string | null;
    silhouette: string;
  };
}

export interface PolymorphicCardProps {
  item: CardData;
  density?: SilhouetteDensity;
  readOnly?: boolean;
  connections?: ConnectedItem[];
  creatorAffiliateTags?: UserAffiliateTags | null;
  onConnect?: (item: CardData) => void;
  onUnlink?: (connectionId: string) => void;
  onSwapped?: (item: CardData) => void;
  onCustomFieldsUpdated?: (saveId: string, customValues: Record<string, unknown>) => void;
  onAddToList?: (saveId: string) => void;
  onCardClick?: (item: CardData) => void;
  onWishToggled?: (saveId: string, wishlist: boolean) => void;
  selectable?: boolean;
  selected?: boolean;
  onToggleSelect?: (saveId: string, shiftKey?: boolean) => void;
  activeBoardId?: string | null;
  activeBoardTitle?: string | null;
  onStartSelect?: (saveId: string) => void;
  onQuickManaged?: () => Promise<void> | void;
}

export function PolymorphicCard({
  item,
  density = "standard",
  readOnly = false,
  connections: propConnections,
  creatorAffiliateTags: propCreatorTags,
  onConnect,
  onUnlink,
  onSwapped,
  onCustomFieldsUpdated,
  onAddToList,
  onCardClick,
  onWishToggled,
  selectable = false,
  selected = false,
  onToggleSelect,
  activeBoardId = null,
  activeBoardTitle = null,
  onStartSelect,
  onQuickManaged,
}: PolymorphicCardProps) {
  const { save, entity, primarySource } = item;
  const effectiveTags = item.creatorAffiliateTags || propCreatorTags;
  const [internalConnections, setInternalConnections] = useState<ConnectedItem[]>(item.connections || []);
  const [isAddToListOpen, setIsAddToListOpen] = useState(false);
  const [showAllInlinePills, setShowAllInlinePills] = useState(false);
  const [isQuickMenuOpen, setIsQuickMenuOpen] = useState(false);
  const [confirmQuickDelete, setConfirmQuickDelete] = useState(false);
  const [quickBusy, setQuickBusy] = useState(false);
  const quickMenuRef = useRef<HTMLDivElement | null>(null);
  const [wished, setWished] = useState(Boolean(item.save.wishlist));
  useEffect(() => setWished(Boolean(item.save.wishlist)), [item.save.wishlist]);
  useEffect(() => {
    setShowAllInlinePills(false);
    setIsQuickMenuOpen(false);
    setConfirmQuickDelete(false);
  }, [save.id]);

  useEffect(() => {
    if (!isQuickMenuOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      if (quickMenuRef.current && !quickMenuRef.current.contains(e.target as Node)) {
        setIsQuickMenuOpen(false);
        setConfirmQuickDelete(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setIsQuickMenuOpen(false);
        setConfirmQuickDelete(false);
      }
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [isQuickMenuOpen]);

  const runQuickAction = async (payload: Record<string, unknown>) => {
    setQuickBusy(true);
    try {
      const res = await apiFetch("/api/v1/saves/bulk", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...payload, saveIds: [save.id] }),
      });
      if (res.ok) {
        setIsQuickMenuOpen(false);
        setConfirmQuickDelete(false);
        await onQuickManaged?.();
      }
    } finally {
      setQuickBusy(false);
    }
  };

  const toggleWish = async (e: React.MouseEvent) => {
    e.stopPropagation();
    const next = !wished;
    setWished(next);
    try {
      const res = await apiFetch(`/api/v1/saves/${item.save.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ wishlist: next }),
      });
      if (!res.ok) throw new Error("wish failed");
      onWishToggled?.(item.save.id, next);
    } catch {
      setWished(!next);
    }
  };

  const isOptimistic = save.enrichmentStatus === "OPTIMISTIC" || save.id.startsWith("optimistic-");

  useEffect(() => {
    if (propConnections !== undefined) {
      setInternalConnections(propConnections);
      return;
    }
    if (item.connections !== undefined) {
      setInternalConnections(item.connections);
      return;
    }
    // Lazy fetch connections if not provided and not private memo / optimistic temp card
    if (save.isPrivateMemo || isOptimistic) return;

    let isMounted = true;
    apiFetch(`/api/v1/connections?saveId=${save.id}`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (isMounted && data?.connections) {
          setInternalConnections(data.connections);
        }
      })
      .catch(() => {});

    return () => {
      isMounted = false;
    };
  }, [save.id, save.isPrivateMemo, isOptimistic, item.connections, propConnections]);

  const displayedConnections = propConnections !== undefined ? propConnections : internalConnections;
  const { wearLinks, curatedPairs } = useMemo(
    () => partitionConnections(displayedConnections),
    [displayedConnections]
  );
  const isCompactOrMicro = density === "compact" || density === "micro";

  const handleUnlink = async (connectionId: string) => {
    try {
      const res = await apiFetch(`/api/v1/connections?connectionId=${connectionId}`, {
        method: "DELETE",
      });
      if (res.ok) {
        setInternalConnections((prev) => prev.filter((c) => c.connectionId !== connectionId));
        onUnlink?.(connectionId);
      }
    } catch (err) {
      console.error("Failed to delete connection:", err);
    }
  };

  const resolveCardArchetype = (): CanonicalArchetypeId => {
    if (save.isPrivateMemo) return "private_memo";

    const v2Kind = (item.v2?.kind ??
      (entity as any)?.extendedAttributes?.v2Kind) as ItemKind | undefined;
    if (v2Kind) {
      const v2Subtype =
        item.v2?.subtype ?? (entity as any)?.extendedAttributes?.v2Subtype ?? null;
      const v2Silhouette =
        item.v2?.silhouette ?? (entity as any)?.extendedAttributes?.v2Silhouette ?? null;
      return resolveArchetypeFromV2(v2Kind, v2Subtype, v2Silhouette);
    }

    if (!entity) return "private_memo";

    const typePath = (entity.typePath || save.typePath || "").toLowerCase().trim();
    const coreType = (entity.coreType || "").toUpperCase();

    if (typePath === "/media/video") return "link";
    if (typePath === "/place") return "place_spot";

    if (typePath) {
      const byPath = silhouetteRegistry.resolveArchetypeFromTypePath(
        typePath,
        save.isPrivateMemo
      );
      if (byPath !== "product" || coreType === "PRODUCT" || !coreType) {
        return byPath;
      }
    }

    switch (coreType) {
      case "LINK":
        return "link";
      case "TRAVEL":
        return "travel";
      case "CREATOR":
        return "creator";
      case "VIDEOGAME":
        return "videogame";
      case "MEDIA":
        return "cinema";
      case "CULINARY":
        return "recipe";
      case "PLACE":
        return "place_spot";
      case "BOOK":
        return "book";
      case "QUOTE":
        return "quote";
      case "MEMO":
        return "private_memo";
      case "VINYL":
        return "vinyl";
      case "ART":
        return "art";
      case "PRODUCT":
      default:
        return "product";
    }
  };

  const renderSilhouette = () => {
    const archetype = resolveCardArchetype();
    const Component = silhouetteRegistry.resolve(archetype, density || "standard");
    const safeEntity =
      entity ||
      ({
        id: save.id,
        title: save.privateTitle || (archetype === "checklist" ? "Checklist" : "Memo"),
        coreType: "NOTE",
        ...(archetype === "checklist" ? { typePath: "/memo/list" } : {}),
        canonicalUrl: "",
      } as any);

    return (
      <Component
        save={save}
        entity={safeEntity}
        primarySource={primarySource}
        creatorAffiliateTags={effectiveTags}
        wearLinkCount={wearLinks.length}
        onSwapped={onSwapped}
        {...(archetype === "quote"
          ? { onQuoteSaved: (id: string, cv: any) => onCustomFieldsUpdated?.(id, cv) }
          : {})}
      />
    );
  };

  return (
    <div
      id={`save-${save.id}`}
      className={`group/curio-card relative flex flex-col h-full transition-all duration-200 ${
        isOptimistic ? "opacity-85 animate-pulse" : ""
      } ${selectable && selected ? "ring-2 ring-[var(--brand)] rounded-xl" : ""}`}
    >
      {/* Multi-select checkbox */}
      {selectable && !isOptimistic && (
        <button
          type="button"
          data-testid="card-select-checkbox"
          aria-pressed={selected}
          aria-label={selected ? "Deselect item" : "Select item"}
          onClick={(e) => {
            e.stopPropagation();
            onToggleSelect?.(save.id, e.shiftKey);
          }}
          className={`absolute top-2.5 left-2.5 z-30 w-6 h-6 rounded-full flex items-center justify-center border shadow-sm transition-colors cursor-pointer ${
            selected
              ? "bg-[var(--brand)] border-[var(--brand)] text-[var(--brand-foreground)]"
              : "bg-card/90 border-border text-transparent hover:border-[var(--brand)]"
          }`}
        >
          <Check className="w-3.5 h-3.5" aria-hidden="true" />
        </button>
      )}

      {/* Optimistic Enrichment Indicator */}
      {isOptimistic && (
        <div
          data-testid="optimistic-enriching-badge"
          className="absolute top-3 left-3 z-30 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-mono font-semibold bg-amber-500/95 text-white shadow-md backdrop-blur-md"
        >
          <Loader2 className="w-3 h-3 animate-spin" />
          <span>Enriching...</span>
        </div>
      )}

      {/* Quick Action Toolbar (Wish + Board + Zero-Connection Pair, hidden at rest on desktop, focusable & tap-accessible) */}
      {!isOptimistic && !readOnly && !isCompactOrMicro && (
        <div
          className={`curio-hover-chrome absolute top-2.5 right-2.5 z-30 flex items-center gap-1.5 ${
            wished ? "!opacity-100 !pointer-events-auto" : ""
          }`}
        >
          {canWishlist(item) && (
            <button
              type="button"
              data-testid="wish-toggle"
              aria-pressed={wished}
              aria-label={
                wished
                  ? "On your wishlist (click to remove)"
                  : wishLabel(entity?.typePath || save.typePath, entity?.coreType)
              }
              onClick={toggleWish}
              className={`inline-flex items-center justify-center sm:justify-start gap-1 w-8 h-8 sm:w-auto sm:h-auto sm:px-2 sm:py-1 rounded-full text-[11px] font-medium backdrop-blur-md shadow-sm border transition-colors duration-150 cursor-pointer ${
                wished
                  ? "bg-[var(--brand)] text-[var(--primary-foreground)] border-[var(--brand)]"
                  : "bg-card/90 text-foreground border-[var(--gallery-hairline)] hover:border-foreground/25"
              }`}
              title={
                wished
                  ? "On your wishlist (click to remove)"
                  : wishLabel(entity?.typePath || save.typePath, entity?.coreType)
              }
            >
              <Heart className={`w-3.5 h-3.5 sm:w-3 sm:h-3 ${wished ? "fill-current" : ""}`} aria-hidden="true" />
              <span className="hidden sm:inline">{wished ? "Wished" : "Wish"}</span>
            </button>
          )}
          {!save.isPrivateMemo && (
            <button
              type="button"
              data-testid="add-to-board-btn"
              aria-label="Add to Curated Board"
              onClick={(e) => {
                e.stopPropagation();
                setIsAddToListOpen(true);
              }}
              className="curio-hover-chrome inline-flex items-center justify-center sm:justify-start gap-1 w-8 h-8 sm:w-auto sm:h-auto sm:px-2.5 sm:py-1 rounded-full text-[11px] font-medium bg-card/95 hover:bg-card text-foreground backdrop-blur-md shadow-sm border border-[var(--gallery-hairline)] transition-all duration-150 cursor-pointer"
              title="Add to Curated Board"
            >
              <FolderPlus className="w-3.5 h-3.5 sm:w-3 sm:h-3 text-muted-foreground" aria-hidden="true" />
              <span className="hidden sm:inline">Board</span>
            </button>
          )}
          {!save.isPrivateMemo && onConnect && curatedPairs.length === 0 && (
            <button
              type="button"
              data-testid="pair-card-btn"
              onClick={(e) => {
                e.stopPropagation();
                onConnect(item);
              }}
              className="curio-hover-chrome inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-medium bg-primary text-primary-foreground shadow-sm transition-colors duration-150 cursor-pointer"
              title="Pair with another save"
            >
              <Link2 className="w-3 h-3" aria-hidden="true" />
              <span>+ Pair</span>
            </button>
          )}
          <div ref={quickMenuRef} className="relative">
            <button
              type="button"
              data-testid="card-quick-manage-btn"
              aria-haspopup="menu"
              aria-expanded={isQuickMenuOpen}
              aria-label="Manage save"
              onClick={(e) => {
                e.stopPropagation();
                setConfirmQuickDelete(false);
                setIsQuickMenuOpen((v) => !v);
              }}
              className="curio-hover-chrome inline-flex items-center justify-center w-8 h-8 sm:w-7 sm:h-7 rounded-full bg-card/95 hover:bg-card text-foreground backdrop-blur-md shadow-sm border border-[var(--gallery-hairline)] transition-colors duration-150 cursor-pointer"
              title="Manage item"
            >
              <MoreHorizontal className="w-3.5 h-3.5" aria-hidden="true" />
            </button>

            {isQuickMenuOpen && (
              <div
                role="menu"
                data-testid="card-quick-manage-menu"
                onClick={(e) => e.stopPropagation()}
                className="absolute right-0 top-full mt-1.5 z-40 w-48 rounded-xl bg-popover border border-border p-1.5 shadow-[var(--shadow-float)] flex flex-col gap-0.5 text-left text-xs font-mono"
              >
                {onCardClick && (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setIsQuickMenuOpen(false);
                      onCardClick(item);
                    }}
                    className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg hover:bg-muted text-foreground transition-colors cursor-pointer"
                  >
                    <Maximize2 className="w-3 h-3 text-muted-foreground" aria-hidden="true" />
                    <span>Open details</span>
                  </button>
                )}

                {onStartSelect && (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setIsQuickMenuOpen(false);
                      onStartSelect(save.id);
                    }}
                    className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg hover:bg-muted text-foreground transition-colors cursor-pointer"
                  >
                    <CheckSquare className="w-3 h-3 text-[var(--brand)]" aria-hidden="true" />
                    <span>Select item</span>
                  </button>
                )}

                {!save.isPrivateMemo && (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setIsQuickMenuOpen(false);
                      setIsAddToListOpen(true);
                    }}
                    className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg hover:bg-muted text-foreground transition-colors cursor-pointer"
                  >
                    <FolderPlus className="w-3 h-3 text-[var(--brand)]" aria-hidden="true" />
                    <span>Add to board…</span>
                  </button>
                )}

                {activeBoardId && (
                  <button
                    type="button"
                    role="menuitem"
                    disabled={quickBusy}
                    onClick={() =>
                      void runQuickAction({
                        action: "remove_from_board",
                        boardId: activeBoardId,
                      })
                    }
                    className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg hover:bg-muted text-foreground transition-colors cursor-pointer disabled:opacity-50"
                  >
                    <FolderMinus className="w-3 h-3 text-muted-foreground" aria-hidden="true" />
                    <span className="truncate">
                      Remove from {activeBoardTitle || "board"}
                    </span>
                  </button>
                )}

                <div className="my-0.5 border-t border-border" />

                <button
                  type="button"
                  role="menuitem"
                  disabled={quickBusy}
                  onClick={() =>
                    void runQuickAction({ action: "set_stance", stance: "owned" })
                  }
                  className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg hover:bg-muted text-foreground transition-colors cursor-pointer disabled:opacity-50"
                >
                  <PackageCheck className="w-3 h-3 text-[var(--brand)]" aria-hidden="true" />
                  <span>Mark Owned</span>
                </button>

                <button
                  type="button"
                  role="menuitem"
                  disabled={quickBusy}
                  onClick={() =>
                    void runQuickAction({ action: "set_stance", stance: "saved_ref" })
                  }
                  className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg hover:bg-muted text-foreground transition-colors cursor-pointer disabled:opacity-50"
                >
                  <Bookmark className="w-3 h-3 text-muted-foreground" aria-hidden="true" />
                  <span>Mark Saved</span>
                </button>

                <button
                  type="button"
                  role="menuitem"
                  disabled={quickBusy}
                  onClick={() => void runQuickAction({ action: "archive" })}
                  className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg hover:bg-muted text-foreground transition-colors cursor-pointer disabled:opacity-50"
                >
                  <Archive className="w-3 h-3 text-muted-foreground" aria-hidden="true" />
                  <span>Archive</span>
                </button>

                {confirmQuickDelete ? (
                  <button
                    type="button"
                    role="menuitem"
                    disabled={quickBusy}
                    onClick={() => void runQuickAction({ action: "delete" })}
                    className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg bg-destructive text-white transition-colors cursor-pointer disabled:opacity-50"
                  >
                    <Trash2 className="w-3 h-3" aria-hidden="true" />
                    <span>Confirm Delete</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    role="menuitem"
                    disabled={quickBusy}
                    onClick={() => setConfirmQuickDelete(true)}
                    className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg hover:bg-destructive/10 text-destructive transition-colors cursor-pointer disabled:opacity-50"
                  >
                    <Trash2 className="w-3 h-3" aria-hidden="true" />
                    <span>Delete</span>
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Silhouette Card Body */}
      <div
        data-card-body="true"
        className={`flex-1 ${selectable || onCardClick ? "cursor-pointer" : ""}`}
        onClick={(e) => {
          if (selectable) {
            onToggleSelect?.(save.id, e.shiftKey);
          } else {
            onCardClick?.(item);
          }
        }}
      >
        {renderSilhouette()}
      </div>

      {/* Curated Synaptic Pairs (shown cleanly only when curated connections exist; zero empty footer chin at rest) */}
      {!isOptimistic &&
        !isCompactOrMicro &&
        curatedPairs.length > 0 &&
        (() => {
          const visibleCurated = showAllInlinePills
            ? curatedPairs
            : curatedPairs.slice(0, MAX_INLINE_PILLS);
          const overflowCount = curatedPairs.length - visibleCurated.length;
          return (
            <div className="mt-2 flex flex-wrap gap-1.5 items-center px-1">
              {visibleCurated.map((conn) => (
                <SynapsePill
                  key={conn.connectionId}
                  connection={conn}
                  onUnlink={!readOnly && (onConnect || onUnlink) ? handleUnlink : undefined}
                  onClick={(targetSaveId) => {
                    const el = document.getElementById(`save-${targetSaveId}`);
                    if (el) {
                      el.scrollIntoView({ behavior: "smooth", block: "center" });
                      el.classList.add("ring-2", "ring-[var(--brand)]", "rounded-xl");
                      setTimeout(() => {
                        el.classList.remove("ring-2", "ring-[var(--brand)]", "rounded-xl");
                      }, 2500);
                    }
                  }}
                />
              ))}
              {overflowCount > 0 && (
                <button
                  type="button"
                  data-testid="synapse-overflow-pill"
                  onClick={(e) => {
                    e.stopPropagation();
                    if (onCardClick) {
                      onCardClick(item);
                    } else {
                      setShowAllInlinePills(true);
                    }
                  }}
                  className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-mono tabular-nums font-medium text-muted-foreground bg-card border border-[var(--gallery-hairline)] hover:text-foreground transition-colors duration-150 cursor-pointer"
                  title={`Show ${overflowCount} more synaptic pairs`}
                >
                  +{overflowCount} more
                </button>
              )}
              {!readOnly && !save.isPrivateMemo && onConnect && (
                <button
                  type="button"
                  data-testid="pair-card-btn"
                  onClick={(e) => {
                    e.stopPropagation();
                    onConnect(item);
                  }}
                  className="curio-hover-chrome inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-medium text-muted-foreground hover:text-foreground border border-dashed border-border transition-colors duration-150 cursor-pointer"
                  title="Add another synaptic connection"
                >
                  <Link2 className="w-2.5 h-2.5" aria-hidden="true" />
                  <span>+ Pair</span>
                </button>
              )}
            </div>
          );
        })()}

      {/* Add To List / Curated Board Popover */}
      {!readOnly && (
        <AddToListPopover
          saveId={save.id}
          isOpen={isAddToListOpen}
          onClose={() => setIsAddToListOpen(false)}
          onListUpdated={() => onAddToList?.(save.id)}
        />
      )}
    </div>
  );
}
