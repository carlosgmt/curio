"use client";

import React, { createContext, useCallback, useContext, useEffect, useState } from "react";
import type { SmartList } from "@/db";
import { CommandPalette } from "@/components/navigation/CommandPalette";
import { apiFetch } from "@/lib/apiClient";

interface CurioAppShellContextValue {
  openCommandPalette: () => void;
  closeCommandPalette: () => void;
  isCommandPaletteOpen: boolean;
}

const CurioAppShellContext = createContext<CurioAppShellContextValue>({
  openCommandPalette: () => {},
  closeCommandPalette: () => {},
  isCommandPaletteOpen: false,
});

export function useCurioAppShell() {
  return useContext(CurioAppShellContext);
}

export interface CurioAppShellProps {
  children: React.ReactNode;
  lists?: Array<SmartList & { itemCount: number }>;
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

export function CurioAppShell({
  children,
  lists: propLists,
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
}: CurioAppShellProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [fetchedLists, setFetchedLists] = useState<Array<SmartList & { itemCount: number }>>([]);
  const [hasFetchedLists, setHasFetchedLists] = useState(false);

  const openCommandPalette = useCallback(() => {
    setIsOpen(true);
  }, []);

  const closeCommandPalette = useCallback(() => {
    setIsOpen(false);
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setIsOpen((prev) => !prev);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  useEffect(() => {
    if (!isOpen || propLists || hasFetchedLists) return;
    let cancelled = false;
    (async () => {
      try {
        const res = await apiFetch("/api/v1/lists");
        if (!res.ok || cancelled) return;
        const data = await res.json();
        if (!cancelled && Array.isArray(data?.lists)) {
          setFetchedLists(data.lists);
        }
      } catch {
        // Unauthenticated or offline — Rooms & Actions still render cleanly
      } finally {
        if (!cancelled) setHasFetchedLists(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [isOpen, propLists, hasFetchedLists]);

  const effectiveLists = propLists ?? fetchedLists;

  return (
    <CurioAppShellContext.Provider
      value={{
        openCommandPalette,
        closeCommandPalette,
        isCommandPaletteOpen: isOpen,
      }}
    >
      {children}
      <CommandPalette
        isOpen={isOpen}
        onClose={closeCommandPalette}
        lists={effectiveLists}
        activeListSlug={activeListSlug}
        isPlacesBoard={isPlacesBoard}
        isMapViewActive={isMapViewActive}
        onSelectList={onSelectList}
        onToggleWishlist={onToggleWishlist}
        onSelectSave={onSelectSave}
        onCreateBoard={onCreateBoard}
        onSyncAll={onSyncAll}
        onToggleMapView={onToggleMapView}
        onOpenExhibition={onOpenExhibition}
        onOpenSettings={onOpenSettings}
      />
    </CurioAppShellContext.Provider>
  );
}
