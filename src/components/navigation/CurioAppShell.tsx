"use client";

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import { useRouter } from "next/navigation";
import { startAspectTransition } from "@/aspect/react";
import type { SmartList } from "@/db";
import { MobileBoardIndexSheet } from "@/components/lists/MobileBoardIndexSheet";
import { CommandPalette } from "@/components/navigation/CommandPalette";
import {
  computePortalCountsFromVault,
  type ExperiencePortalId,
} from "@/components/navigation/ExperiencesDock";
import { apiFetch } from "@/lib/apiClient";
import type { V2VaultFacetCounts } from "@/lib/v2/api/search";

type ShellListItem = SmartList & { itemCount: number; rolledUpItemCount?: number };

let cachedShellLists: ShellListItem[] | null = null;
let cachedShellFacetCounts: V2VaultFacetCounts | null = null;

interface CurioAppShellContextValue {
  openCommandPalette: () => void;
  closeCommandPalette: () => void;
  isCommandPaletteOpen: boolean;
  openMobileDirectory: (activePortal?: ExperiencePortalId | null) => void;
  closeMobileDirectory: () => void;
  isMobileDirectoryOpen: boolean;
  shellPortalCounts: Partial<Record<ExperiencePortalId, number>>;
  shellFacetCounts: V2VaultFacetCounts | null;
  refreshShellNavMeta: () => Promise<void>;
}

const CurioAppShellContext = createContext<CurioAppShellContextValue>({
  openCommandPalette: () => {},
  closeCommandPalette: () => {},
  isCommandPaletteOpen: false,
  openMobileDirectory: () => {},
  closeMobileDirectory: () => {},
  isMobileDirectoryOpen: false,
  shellPortalCounts: {},
  shellFacetCounts: null,
  refreshShellNavMeta: async () => {},
});

export function useCurioAppShell() {
  return useContext(CurioAppShellContext);
}

export interface CurioAppShellProps {
  children: React.ReactNode;
  lists?: ShellListItem[];
  facetCounts?: V2VaultFacetCounts | null;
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
  facetCounts: propFacetCounts,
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
  const router = useRouter();
  const [isOpen, setIsOpen] = useState(false);
  const [isMobileDirOpen, setIsMobileDirOpen] = useState(false);
  const [mobileDirPortalId, setMobileDirPortalId] =
    useState<ExperiencePortalId | null>(null);
  const [fetchedLists, setFetchedLists] = useState<ShellListItem[]>(
    () => cachedShellLists ?? []
  );
  const [fetchedFacetCounts, setFetchedFacetCounts] =
    useState<V2VaultFacetCounts | null>(() => cachedShellFacetCounts);
  const [hasFetchedNavMeta, setHasFetchedNavMeta] = useState(
    () => cachedShellLists !== null && cachedShellFacetCounts !== null
  );

  useEffect(() => {
    if (propLists && propLists.length > 0) {
      cachedShellLists = propLists;
    }
  }, [propLists]);

  useEffect(() => {
    if (propFacetCounts) {
      cachedShellFacetCounts = propFacetCounts;
    }
  }, [propFacetCounts]);

  const openCommandPalette = useCallback(() => {
    setIsOpen(true);
  }, []);

  const closeCommandPalette = useCallback(() => {
    setIsOpen(false);
  }, []);

  const openMobileDirectory = useCallback(
    (activePortal: ExperiencePortalId | null = null) => {
      setMobileDirPortalId(activePortal);
      setIsMobileDirOpen(true);
    },
    []
  );

  const closeMobileDirectory = useCallback(() => {
    setIsMobileDirOpen(false);
  }, []);

  const refreshShellNavMeta = useCallback(async () => {
    try {
      const [listsRes, searchRes] = await Promise.all([
        apiFetch("/api/v1/lists"),
        apiFetch("/api/v1/search?limit=1"),
      ]);
      if (listsRes.ok) {
        const lData = await listsRes.json();
        if (Array.isArray(lData?.lists)) {
          cachedShellLists = lData.lists;
          setFetchedLists(lData.lists);
        }
      }
      if (searchRes.ok) {
        const sData = await searchRes.json();
        if (sData?.facetCounts) {
          cachedShellFacetCounts = sData.facetCounts;
          setFetchedFacetCounts(sData.facetCounts);
        }
      }
    } catch {
      // Unauthenticated or offline — portals & actions still render cleanly
    } finally {
      setHasFetchedNavMeta(true);
    }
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
    if (hasFetchedNavMeta && (propLists || fetchedLists.length > 0)) return;
    if (propLists && propFacetCounts) return;
    let cancelled = false;
    (async () => {
      await refreshShellNavMeta();
      if (cancelled) return;
    })();
    return () => {
      cancelled = true;
    };
  }, [
    hasFetchedNavMeta,
    propLists,
    propFacetCounts,
    fetchedLists.length,
    refreshShellNavMeta,
  ]);

  const effectiveLists = propLists ?? fetchedLists;
  const effectiveFacetCounts = propFacetCounts ?? fetchedFacetCounts;
  const shellPortalCounts = useMemo(
    () => computePortalCountsFromVault(effectiveLists, effectiveFacetCounts),
    [effectiveLists, effectiveFacetCounts]
  );

  const handleStandaloneSelectList = useCallback(
    (slug: string | null) => {
      if (onSelectList) {
        onSelectList(slug);
        return;
      }
      const href =
        slug === null
          ? "/"
          : slug === "places"
          ? "/?board=places&view=map"
          : `/?board=${encodeURIComponent(slug)}`;
      startAspectTransition(() => {
        router.push(href);
      });
    },
    [onSelectList, router]
  );

  const handleStandaloneWishlist = useCallback(() => {
    if (onToggleWishlist) {
      onToggleWishlist();
      return;
    }
    startAspectTransition(() => {
      router.push("/?wishlist=1");
    });
  }, [onToggleWishlist, router]);

  return (
    <CurioAppShellContext.Provider
      value={{
        openCommandPalette,
        closeCommandPalette,
        isCommandPaletteOpen: isOpen,
        openMobileDirectory,
        closeMobileDirectory,
        isMobileDirectoryOpen: isMobileDirOpen,
        shellPortalCounts,
        shellFacetCounts: effectiveFacetCounts,
        refreshShellNavMeta,
      }}
    >
      {children}
      {isMobileDirOpen && (
        <MobileBoardIndexSheet
          isOpen={isMobileDirOpen}
          onClose={closeMobileDirectory}
          lists={effectiveLists}
          activeListSlug={activeListSlug}
          activePortalId={mobileDirPortalId}
          isStandaloneRoom={true}
          wishlistActive={false}
          totalAllSavesCount={effectiveFacetCounts?.total}
          wishlistCount={effectiveFacetCounts?.byStance?.wishlist}
          portalCounts={shellPortalCounts}
          onSelectList={handleStandaloneSelectList}
          onToggleWishlist={handleStandaloneWishlist}
          onCreateListClick={onCreateBoard}
          onOpenCommandPalette={openCommandPalette}
        />
      )}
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
