"use client";

import React, { useState, useEffect, useMemo, useRef, useCallback } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { PolymorphicCard, type CardData } from "@/components/cards/PolymorphicCard";
import { ImporterModal } from "@/components/importers/ImporterModal";
import { PairingModal } from "@/components/connections/PairingModal";
import { ListTabsBar, SubBoardsBar, resolveRootBoardForSlug } from "@/components/lists/ListTabsBar";
import { CreateListModal } from "@/components/lists/CreateListModal";
import { SectionGroupView } from "@/components/lists/SectionGroupView";
import { BoardSearchSortBar } from "@/components/lists/BoardSearchSortBar";
import { BulkSelectionBar } from "@/components/lists/BulkSelectionBar";
import { MobileBoardIndexSheet } from "@/components/lists/MobileBoardIndexSheet";
import { BoardFilterSheet } from "@/components/lists/BoardFilterSheet";
import { BoardExhibitionModal } from "@/components/lists/BoardExhibitionModal";
import { CardLightboxModal } from "@/components/lightbox/CardLightboxModal";
import { TypeBuilderModal } from "@/components/shapeshift/TypeBuilderModal";
import { AuthModal } from "@/components/auth/AuthModal";
import { OnboardingModal } from "@/components/onboarding/OnboardingModal";
import { UserNav } from "@/components/layout/UserNav";
import { CurioLogo } from "@/components/layout/CurioLogo";
import { McpVaultSheet } from "@/components/mcp/McpVaultSheet";
import { CurioAppShell } from "@/components/navigation/CurioAppShell";
import {
  CurioCommandStage,
  type CurioStageMode,
} from "@/components/navigation/CurioCommandStage";
import type { ExperiencePortalId, ExperiencePortalSpec } from "@/components/navigation/ExperiencesDock";
import {
  DEFAULT_CURIO_SEARCH_FILTERS,
  type CurioSearchFilterState,
} from "@/components/navigation/SearchFilterRail";
import { PwaInstallAction } from "@/components/pwa/PwaInstallAction";
import {
  CurioShareModal,
  type CurioShareTarget,
} from "@/components/share/CurioShareModal";
import type { V2VaultFacetCounts } from "@/lib/v2/api/search";
import { CurioLandingVitrine } from "@/components/landing/CurioLandingVitrine";
import { PullToRefresh } from "@/components/pwa/PullToRefresh";
import { QuoteCaptureWidget } from "@/components/quotes/QuoteCaptureWidget";
import { QuoteCarouselView } from "@/components/quotes/QuoteCarouselView";
import { QuoteTimelineView } from "@/components/quotes/QuoteTimelineView";
import { MoleskineNotebook3D } from "@/components/quotes/MoleskineNotebook3D";
import { apiFetch, getApiUrl } from "@/lib/apiClient";
import type { SmartList } from "@/db";
import type { ListWithSections } from "@/lib/lists/service";
import {
  extractTypeInfo,
  buildNewTypeAutoRules,
  isTypeCoveredByBoards,
  type TypePromptInfo,
} from "@/lib/lists/promptRules";
import { MasonryLayout, GridLayout, TimelineLayout, ShelfLayout, PosterWallLayout } from "@/components/layout";
import { type LayoutEngineType } from "@/components/layout/ViewModeSwitcher";
import {
  resolveAutomaticBoardLayout,
  supportsMapToggle,
  supportsMediaStageToggle,
  type MediaPreferredLayout,
  type PlacesPreferredLayout,
} from "@/lib/layout/boardViews";
import {
  buildCurioUrlSearch,
  parseCurioUrlState,
  resolveDedicatedRoomRedirect,
  type CurioUrlViewMode,
} from "@/lib/navigation/urlState";
import {
  countActiveFilters,
  countMissingImages,
  extractFilterFacets,
  filterAndSortBoardItems,
  type BoardSortKey,
  type StanceFilter,
} from "@/lib/lists/filterSort";
import { findOnThisDayMemories } from "@/lib/layout/timelineMemories";
import {
  DEFAULT_MCP_SCOPES,
  MCP_DOMAIN_DEFS,
  resolveBoardMcpDomain,
  type McpDomainId,
  type McpScopeMap,
} from "@/lib/mcp/scopeDefs";
import { wishLabel } from "@/lib/wishlist";
import type { SilhouetteDensity } from "@/components/cards/registry";
import {
  Sparkles,
  Layers,
  Upload,
  X,
  RefreshCw,
  Pencil,
  Loader2,
  Shirt,
  Package,
  BookOpen,
  Film,
  Plus,
  Search,
  CheckCircle2,
  Clock,
  ShoppingBag,
  Repeat,
  Maximize2,
  SlidersHorizontal,
  Lock,
  Heart,
  Settings,
  Share2,
  CheckSquare,
  ChevronDown,
  Calendar,
} from "lucide-react";
import { LogBookModal } from "@/components/library/LogBookModal";
import {
  GoodreadsSyncModal,
  type GoodreadsSyncStatusInfo,
} from "@/components/library/GoodreadsSyncModal";
import { OpenBook3DModal } from "@/components/library/OpenBook3DModal";
import { LogFilmModal } from "@/components/cinema/LogFilmModal";
import {
  LetterboxdSyncModal,
  type LetterboxdSyncStatusInfo,
} from "@/components/cinema/LetterboxdSyncModal";
import {
  FilmAffinitySyncModal,
  type FilmAffinitySyncStatusInfo,
} from "@/components/cinema/FilmAffinitySyncModal";
import {
  InstagramSyncModal,
  type InstagramSyncStatusInfo,
} from "@/components/instagram/InstagramSyncModal";
import { FilmDetailModal } from "@/components/cinema/FilmDetailModal";
import {
  compareLibraryBooks,
  computeLibraryStats,
  formatBookSourceLabel,
  toLibraryBookView,
  type BookSortKey,
  type LibraryBookView,
} from "@/lib/books/library";
import {
  findDuplicateBookGroups,
  isTravelGuideOrStudyBook,
  sanitizeGoodreadsNote,
} from "@/lib/books/identity";
import { computeCinemaStats, toFilmView, type FilmView } from "@/lib/cinema/library";

function isLetterboxdFilmView(f: FilmView): boolean {
  if (f.letterboxdTags.length > 0) return true;
  if (f.canonicalUrl?.toLowerCase().includes("letterboxd.com")) return true;
  const tags = Array.isArray(f.card.save.autoTags) ? f.card.save.autoTags : [];
  return tags.some((t) => String(t).toLowerCase() === "letterboxd");
}

export default function Home() {
  const [items, setItems] = useState<CardData[]>([]);
  const [streamTotalCount, setStreamTotalCount] = useState<number | null>(null);
  const [vaultTotalCount, setVaultTotalCount] = useState<number | null>(null);
  const [wishlistCount, setWishlistCount] = useState<number | null>(null);
  const [wearLogCount, setWearLogCount] = useState<number | null>(null);
  const [closetCount, setClosetCount] = useState<number | null>(null);
  const [myStuffCount, setMyStuffCount] = useState<number | null>(null);
  const [showWearLogs, setShowWearLogs] = useState(false);
  const [showCloset, setShowCloset] = useState(false);
  const [showMyStuff, setShowMyStuff] = useState(false);
  const [isSyncingAll, setIsSyncingAll] = useState(false);
  const [prefsHydrated, setPrefsHydrated] = useState(false);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [authLoading, setAuthLoading] = useState(true);
  const [isImporterOpen, setIsImporterOpen] = useState(false);
  const [pairingCard, setPairingCard] = useState<CardData | null>(null);
  const [isPairingOpen, setIsPairingOpen] = useState(false);
  const [lists, setLists] = useState<Array<SmartList & { itemCount: number }>>([]);
  const [activeListSlug, setActiveListSlug] = useState<string | null>(null);
  const [activeListDetails, setActiveListDetails] = useState<ListWithSections | null>(null);
  const [isCreateListOpen, setIsCreateListOpen] = useState(false);
  const [editingBoard, setEditingBoard] = useState<SmartList | null>(null);
  const [createListParentId, setCreateListParentId] = useState<string | null>(null);
  const [isTypeBuilderOpen, setIsTypeBuilderOpen] = useState(false);
  const [selectedCard, setSelectedCard] = useState<CardData | null>(null);
  const [user, setUser] = useState<any>(null);
  const [isAuthOpen, setIsAuthOpen] = useState(false);
  const [authTab, setAuthTab] = useState<"login" | "register">("login");
  const [isOnboardingOpen, setIsOnboardingOpen] = useState(false);
  const [dismissedOnboarding, setDismissedOnboarding] = useState(true);
  const [wishOnly, setWishOnly] = useState(false);
  const [layoutEngine, setLayoutEngine] = useState<LayoutEngineType>("masonry");
  const [mSaidViewMode, setMSaidViewMode] = useState<"moleskine" | "carousel" | "timeline" | "grid">("moleskine");
  useEffect(() => {
    try {
      const saved = window.localStorage.getItem("curio_msaid_view");
      if (saved === "moleskine" || saved === "carousel" || saved === "timeline" || saved === "grid") {
        setMSaidViewMode(saved);
      }
    } catch {
      // ignore storage errors
    }
  }, []);
  const setAndPersistMSaidView = useCallback((mode: "moleskine" | "carousel" | "timeline" | "grid") => {
    setMSaidViewMode(mode);
    try {
      window.localStorage.setItem("curio_msaid_view", mode);
    } catch {
      // ignore
    }
  }, []);
  const [lightboxPresentation, setLightboxPresentation] = useState<"standard" | "press">("standard");
  const [cardDensity, setCardDensity] = useState<SilhouetteDensity>("standard");
  const [newTypePrompt, setNewTypePrompt] = useState<TypePromptInfo | null>(null);
  const [garmentCategoryFilter, setGarmentCategoryFilter] = useState<string>("ALL");
  const [garmentSeasonFilter, setGarmentSeasonFilter] = useState<string>("ALL");
  const [isSyncingCloset, setIsSyncingCloset] = useState(false);
  const [isSyncingPurchaseHub, setIsSyncingPurchaseHub] = useState(false);
  const [isSyncingChef, setIsSyncingChef] = useState(false);
  const [isLogBookOpen, setIsLogBookOpen] = useState(false);
  const [isGoodreadsSyncOpen, setIsGoodreadsSyncOpen] = useState(false);
  const [goodreadsStatus, setGoodreadsStatus] =
    useState<GoodreadsSyncStatusInfo | null>(null);
  const [isLogFilmOpen, setIsLogFilmOpen] = useState(false);
  const [isLetterboxdSyncOpen, setIsLetterboxdSyncOpen] = useState(false);
  const [letterboxdStatus, setLetterboxdStatus] =
    useState<LetterboxdSyncStatusInfo | null>(null);
  const [isFilmAffinitySyncOpen, setIsFilmAffinitySyncOpen] = useState(false);
  const [filmaffinityStatus, setFilmaffinityStatus] =
    useState<FilmAffinitySyncStatusInfo | null>(null);
  const [isInstagramSyncOpen, setIsInstagramSyncOpen] = useState(false);
  const [instagramStatus, setInstagramStatus] =
    useState<InstagramSyncStatusInfo | null>(null);
  const [bookSubFilter, setBookSubFilter] = useState<
    "ALL" | "MY_STUFF" | "GOODREADS" | "MANUAL" | "FINISHED" | "NOT_READ" | "READING" | "WANT_TO_READ"
  >("ALL");
  const [bookAuthorFilter, setBookAuthorFilter] = useState<string | null>(null);
  const [bookTagFilter, setBookTagFilter] = useState<string | null>(null);
  const [bookSearchQuery, setBookSearchQuery] = useState("");
  const [bookSortBy, setBookSortBy] = useState<BookSortKey>("dateAdded");
  const [isDedupingBooks, setIsDedupingBooks] = useState(false);
  const [isEnrichingBooks, setIsEnrichingBooks] = useState(false);
  const [booksBannerMsg, setBooksBannerMsg] = useState<string | null>(null);
  const [openBookSaveId, setOpenBookSaveId] = useState<string | null>(null);
  const [filmSubFilter, setFilmSubFilter] = useState<
    "ALL" | "LETTERBOXD" | "FILMAFFINITY" | "WATCHED" | "WATCHLIST" | "REWATCH" | "OWNED"
  >("ALL");
  const [filmDirectorFilter, setFilmDirectorFilter] = useState<string | null>(null);
  const [filmGenreFilter, setFilmGenreFilter] = useState<string | null>(null);
  const [filmTagFilter, setFilmTagFilter] = useState<string | null>(null);
  const [filmSearchQuery, setFilmSearchQuery] = useState("");
  const [filmSortBy, setFilmSortBy] = useState<"recent" | "dateWatched" | "rating" | "title" | "year">("recent");
  const [isEnrichingFilms, setIsEnrichingFilms] = useState(false);
  const [filmsBannerMsg, setFilmsBannerMsg] = useState<string | null>(null);
  const [isEnrichingMusic, setIsEnrichingMusic] = useState(false);
  const [musicBannerMsg, setMusicBannerMsg] = useState<string | null>(null);
  const [openFilmSaveId, setOpenFilmSaveId] = useState<string | null>(null);
  const [isMobileFilterOpen, setIsMobileFilterOpen] = useState(false);
  const [isExhibitionOpen, setIsExhibitionOpen] = useState(false);
  const [shareTarget, setShareTarget] = useState<CurioShareTarget | null>(null);
  const [mobileBarHidden, setMobileBarHidden] = useState(false);
  const lastScrollYRef = useRef(0);
  const loadMoreSentinelRef = useRef<HTMLDivElement | null>(null);
  const fetchSeqRef = useRef(0);

  useEffect(() => {
    const onScroll = () => {
      const maxScroll = Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
      const y = Math.max(0, Math.min(window.scrollY, maxScroll));
      const delta = y - lastScrollYRef.current;
      if (y <= 48) {
        setMobileBarHidden(false);
      } else if (delta > 8 && y > 64) {
        setMobileBarHidden(true);
      } else if (delta < -6) {
        setMobileBarHidden(false);
      }
      lastScrollYRef.current = y;
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  const GARMENT_CATEGORIES = [
    { id: "ALL", label: "All Items" },
    { id: "FOOTWEAR", label: "Footwear" },
    { id: "TOPS", label: "Tops" },
    { id: "BOTTOMS", label: "Bottoms" },
    { id: "OUTERWEAR", label: "Outerwear" },
  ];

  const GARMENT_SEASONS = [
    { id: "ALL", label: "All Seasons" },
    { id: "SPRING_SUMMER", label: "Spring / Summer" },
    { id: "AUTUMN_WINTER", label: "Autumn / Winter" },
  ];

  const [mediaViewByBoard, setMediaViewByBoard] = useState<Record<string, MediaPreferredLayout>>({});
  const [mapViewByBoard, setMapViewByBoard] = useState<Record<string, PlacesPreferredLayout>>({});
  const [streamViewMode, setStreamViewMode] = useState<"stream" | "timeline">("stream");
  const [boardWishOnly, setBoardWishOnly] = useState(false);
  const [mcpScopes, setMcpScopes] = useState<McpScopeMap>({ ...DEFAULT_MCP_SCOPES });
  const [isMcpSheetOpen, setIsMcpSheetOpen] = useState(false);
  const [isSavingMcp, setIsSavingMcp] = useState(false);
  const [showBoardActionsMenu, setShowBoardActionsMenu] = useState(false);
  const [showBoardExtras, setShowBoardExtras] = useState(false);
  const [isOrganizingIg, setIsOrganizingIg] = useState(false);
  const [isGeocodingPlaces, setIsGeocodingPlaces] = useState(false);
  const [boardSearchQuery, setBoardSearchQuery] = useState("");
  const [boardSortBy, setBoardSortBy] = useState<BoardSortKey>("default");
  const [boardMissingImgOnly, setBoardMissingImgOnly] = useState(false);
  const [filterStance, setFilterStance] = useState<StanceFilter>("all");
  const [filterKind, setFilterKind] = useState<string | null>(null);
  const [filterTag, setFilterTag] = useState<string | null>(null);
  const [filterSource, setFilterSource] = useState<string | null>(null);
  const [isSelectMode, setIsSelectMode] = useState(false);
  const [selectedSaveIds, setSelectedSaveIds] = useState<Set<string>>(() => new Set());
  const lastSelectedSaveIdRef = useRef<string | null>(null);
  const visibleSelectOrderRef = useRef<string[]>([]);
  const [isMobileBoardIndexOpen, setIsMobileBoardIndexOpen] = useState(false);
  const [stageMode, setStageMode] = useState<CurioStageMode>("browse");
  const [stageSearchQuery, setStageSearchQuery] = useState("");
  const [stageSearchFilters, setStageSearchFilters] = useState<CurioSearchFilterState>(
    DEFAULT_CURIO_SEARCH_FILTERS
  );
  const [stageSearchCards, setStageSearchCards] = useState<CardData[]>([]);
  const [stageSearchTotal, setStageSearchTotal] = useState<number | null>(null);
  const [isStageSearching, setIsStageSearching] = useState(false);
  const [vaultFacetCounts, setVaultFacetCounts] = useState<V2VaultFacetCounts | null>(null);
  const hasBootstrappedVaultFacetsRef = useRef(false);
  const [lightboxHopHistory, setLightboxHopHistory] = useState<
    Array<{ id: string; title: string }>
  >([]);
  const router = useRouter();
  const didSyncDefaultsRef = useRef(false);
  const urlHydratedRef = useRef(false);
  const isApplyingPopstateRef = useRef(false);
  const lastPushedUrlSigRef = useRef<{
    board: string | null;
    wishlist: boolean;
    item: string | null;
  }>({ board: null, wishlist: false, item: null });

  // Sync dismissal of "Bring in your collections" banner & stream inventory filter preferences
  useEffect(() => {
    if (typeof window !== "undefined") {
      const isDismissed = localStorage.getItem("curio_dismissed_bring_collections") === "true";
      setDismissedOnboarding(isDismissed);
      setShowWearLogs(localStorage.getItem("curio_show_wear_logs") === "true");
      setShowCloset(localStorage.getItem("curio_show_closet") === "true");
      setShowMyStuff(localStorage.getItem("curio_show_my_stuff") === "true");
      try {
        const rawMedia = localStorage.getItem("curio_media_view_by_board");
        if (rawMedia) {
          const parsed = JSON.parse(rawMedia);
          if (parsed && typeof parsed === "object") {
            setMediaViewByBoard(parsed);
          }
        }
        const rawMap = localStorage.getItem("curio_map_view_by_board");
        if (rawMap) {
          const parsed = JSON.parse(rawMap);
          if (parsed && typeof parsed === "object") {
            setMapViewByBoard(parsed);
          }
        }
        if (localStorage.getItem("curio_stream_view_mode") === "timeline") {
          setStreamViewMode("timeline");
        }
      } catch {
        // Ignore malformed preference
      }
    }
    setPrefsHydrated(true);
  }, []);

  const handleMediaViewChange = useCallback((boardSlug: string, next: MediaPreferredLayout) => {
    setMediaViewByBoard((prev) => {
      const updated = { ...prev, [boardSlug]: next };
      if (typeof window !== "undefined") {
        localStorage.setItem("curio_media_view_by_board", JSON.stringify(updated));
      }
      return updated;
    });
  }, []);

  const handleMapViewChange = useCallback((boardSlug: string, next: PlacesPreferredLayout) => {
    setMapViewByBoard((prev) => {
      const updated = { ...prev, [boardSlug]: next };
      if (typeof window !== "undefined") {
        localStorage.setItem("curio_map_view_by_board", JSON.stringify(updated));
      }
      return updated;
    });
  }, []);

  const handleStreamViewChange = useCallback((next: "stream" | "timeline") => {
    setStreamViewMode(next);
    if (typeof window !== "undefined") {
      localStorage.setItem("curio_stream_view_mode", next);
    }
  }, []);

  const handleToggleMcpDomain = useCallback(async (domainId: McpDomainId, nextValue: boolean) => {
    let previousScopes: McpScopeMap | null = null;
    setMcpScopes((prev) => {
      previousScopes = prev;
      return { ...prev, [domainId]: nextValue };
    });
    setIsSavingMcp(true);
    try {
      const res = await apiFetch("/api/v1/mcp/scopes", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ scopes: { [domainId]: nextValue } }),
      });
      if (res.ok) {
        const data = await res.json();
        if (data?.scopes) setMcpScopes(data.scopes);
      } else if (previousScopes) {
        setMcpScopes(previousScopes);
      }
    } catch {
      if (previousScopes) setMcpScopes(previousScopes);
    } finally {
      setIsSavingMcp(false);
    }
  }, []);

  const handleToggleWearLogs = () => {
    setShowWearLogs((prev) => {
      const next = !prev;
      if (typeof window !== "undefined") {
        localStorage.setItem("curio_show_wear_logs", next ? "true" : "false");
      }
      return next;
    });
  };

  const handleToggleCloset = () => {
    setShowCloset((prev) => {
      const next = !prev;
      if (typeof window !== "undefined") {
        localStorage.setItem("curio_show_closet", next ? "true" : "false");
      }
      return next;
    });
  };

  const handleToggleMyStuff = () => {
    setShowMyStuff((prev) => {
      const next = !prev;
      if (typeof window !== "undefined") {
        localStorage.setItem("curio_show_my_stuff", next ? "true" : "false");
      }
      return next;
    });
  };

  const handleDismissBringCollections = () => {
    setDismissedOnboarding(true);
    if (typeof window !== "undefined") {
      localStorage.setItem("curio_dismissed_bring_collections", "true");
    }
  };

  const handleCreateListForPrompt = async (typeInfo: TypePromptInfo) => {
    try {
      const listTitle = typeInfo.listTitle;
      const autoRules = buildNewTypeAutoRules(typeInfo);
      const res = await apiFetch("/api/v1/lists", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: listTitle,
          description: `Curated collection for ${typeInfo.name}`,
          visibility: "PUBLIC",
          autoRules,
        }),
      });
      if (res.ok) {
        const data = await res.json();
        await fetchLists();
        if (data.list?.slug) {
          setActiveListSlug(data.list.slug);
        }
      }
    } catch (err) {
      console.error("Failed to create list for type:", err);
    } finally {
      setNewTypePrompt(null);
    }
  };

  const fetchCurrentUser = async () => {
    try {
      const res = await apiFetch("/api/v1/auth/me");
      if (res.ok) {
        const data = await res.json();
        if (typeof window !== "undefined" && typeof data.token === "string" && data.token) {
          localStorage.setItem("curio_token", data.token);
        }
        setUser(data.user);
      } else {
        if (res.status === 401 && typeof window !== "undefined") {
          localStorage.removeItem("curio_token");
        }
        setUser(null);
      }
    } catch (err) {
      console.error("Failed to check auth status:", err);
      setUser(null);
    } finally {
      setAuthLoading(false);
    }
  };

  const fetchItems = useCallback(
    async (opts?: {
      reset?: boolean;
      wishlist?: boolean;
      includeWearLogs?: boolean;
      showCloset?: boolean;
      showMyStuff?: boolean;
      cursor?: string | null;
    }) => {
      const reset = opts?.reset ?? true;
      const seq = reset ? ++fetchSeqRef.current : fetchSeqRef.current;
      const wishlistFlag = opts?.wishlist ?? wishOnly;
      const includeWearFlag = opts?.includeWearLogs ?? showWearLogs;
      const includeClosetFlag = opts?.showCloset ?? showCloset;
      const includeMyStuffFlag = opts?.showMyStuff ?? showMyStuff;
      const cursorParam = !reset && opts?.cursor ? `&cursor=${encodeURIComponent(opts.cursor)}` : "";
      const wishParam = wishlistFlag ? "&wishlist=true" : "";
      const wearLogsParam = !wishlistFlag && includeWearFlag ? "&includeWearLogs=true" : "";
      const closetParam = !wishlistFlag && !includeClosetFlag ? "&excludeCloset=true" : "";
      const myStuffParam = !wishlistFlag && !includeMyStuffFlag ? "&excludeMyStuff=true" : "";
      if (!reset) setLoadingMore(true);

      try {
        const res = await apiFetch(
          `/api/v1/capture?limit=50${wishParam}${wearLogsParam}${closetParam}${myStuffParam}${cursorParam}`
        );
        if (res.ok) {
          const data = await res.json();
          if (seq !== fetchSeqRef.current) {
            return;
          }
          const fetched: CardData[] = data.saves || [];
          if (typeof data.totalCount === "number") {
            setStreamTotalCount(data.totalCount);
          }
          if (typeof data.vaultTotalCount === "number") {
            setVaultTotalCount(data.vaultTotalCount);
          }
          if (typeof data.wishlistCount === "number") {
            setWishlistCount(data.wishlistCount);
          }
          if (typeof data.wearLogCount === "number") {
            setWearLogCount(data.wearLogCount);
          }
          if (typeof data.closetCount === "number") {
            setClosetCount(data.closetCount);
          }
          if (typeof data.myStuffCount === "number") {
            setMyStuffCount(data.myStuffCount);
          }
          setNextCursor(data.nextCursor ?? null);

          if (reset) {
            setItems((prev) => {
              const optimistic = prev.filter((it) => it.save.id.startsWith("optimistic-"));
              const fetchedIds = new Set(fetched.map((f) => f.save.id));
              return [...optimistic.filter((o) => !fetchedIds.has(o.save.id)), ...fetched];
            });
          } else {
            setItems((prev) => {
              const existingIds = new Set(prev.map((p) => p.save.id));
              return [...prev, ...fetched.filter((f) => !existingIds.has(f.save.id))];
            });
          }
        }
      } catch (err) {
        console.error("Failed to load items:", err);
      } finally {
        if (seq === fetchSeqRef.current) {
          setLoading(false);
        }
        if (!reset) {
          setLoadingMore(false);
        }
      }
    },
    [wishOnly, showWearLogs, showCloset, showMyStuff]
  );

  const fetchLists = useCallback(async (forceSyncDefaults = false) => {
    try {
      const shouldSyncDefaults = forceSyncDefaults || !didSyncDefaultsRef.current;
      didSyncDefaultsRef.current = true;
      const endpoint = shouldSyncDefaults ? "/api/v1/lists?syncDefaults=1" : "/api/v1/lists";
      const res = await apiFetch(endpoint);
      if (res.ok) {
        const data = await res.json();
        setLists(data.lists || []);
      }
    } catch (err) {
      console.error("Failed to load lists:", err);
    }
  }, []);

  const refreshActiveBoard = useCallback(async (slugOverride?: string | null) => {
    const targetSlug = slugOverride !== undefined ? slugOverride : activeListSlug;
    if (!targetSlug) return;
    try {
      const res = await apiFetch(`/api/v1/lists/${targetSlug}`);
      if (res.ok) {
        const data = await res.json();
        if (data?.list) {
          setActiveListDetails(data);
        }
      }
    } catch (err) {
      console.error("Failed to refresh board details:", err);
    }
  }, [activeListSlug]);

  const triggerAllSourcesSync = useCallback(async () => {
    setIsSyncingAll(true);
    try {
      await apiFetch("/api/v1/sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ force: true }),
      });
      await Promise.all([
        fetchItems({ reset: true, wishlist: wishOnly }),
        fetchLists(),
        refreshActiveBoard(),
      ]);
    } catch {
      // Non-fatal if background source is offline
    } finally {
      setIsSyncingAll(false);
    }
  }, [fetchItems, fetchLists, refreshActiveBoard, wishOnly]);

  const triggerClosetSync = useCallback(
    async (force: boolean = false) => {
      if (force) setIsSyncingCloset(true);
      try {
        const res = await apiFetch("/api/v1/sync/closet", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ force, ifStaleMs: 300_000 }),
        });
        if (!res.ok) return;
        const data = await res.json();
        const didChange = Boolean(data?.synced);
        if (didChange) {
          await Promise.all([
            fetchItems({ reset: true, wishlist: wishOnly }),
            fetchLists(),
            refreshActiveBoard(),
          ]);
        }
      } catch {
        // Non-fatal if closet-ui is offline
      } finally {
        if (force) setIsSyncingCloset(false);
      }
    },
    [fetchItems, fetchLists, refreshActiveBoard, wishOnly]
  );

  const triggerPurchaseHubSync = useCallback(
    async (force: boolean = false) => {
      if (force) setIsSyncingPurchaseHub(true);
      try {
        const res = await apiFetch("/api/v1/sync/purchase-hub", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ force, ifStaleMs: 300_000 }),
        });
        if (!res.ok) return;
        const data = await res.json();
        const didChange = Boolean(data?.synced);
        if (didChange) {
          await Promise.all([
            fetchItems({ reset: true, wishlist: wishOnly }),
            fetchLists(),
            refreshActiveBoard(),
          ]);
        }
      } catch {
        // Non-fatal if purchase-hub is offline
      } finally {
        if (force) setIsSyncingPurchaseHub(false);
      }
    },
    [fetchItems, fetchLists, refreshActiveBoard, wishOnly]
  );

  const triggerChefSync = useCallback(
    async (force: boolean = false) => {
      if (force) setIsSyncingChef(true);
      try {
        const res = await apiFetch("/api/v1/sync/chef", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ force, ifStaleMs: 300_000 }),
        });
        if (!res.ok) return;
        const data = await res.json();
        const didChange = Boolean(data?.synced);
        if (didChange) {
          await Promise.all([
            fetchItems({ reset: true, wishlist: wishOnly }),
            fetchLists(),
            refreshActiveBoard(),
          ]);
        }
      } catch {
        // Non-fatal if chef-ui is offline
      } finally {
        if (force) setIsSyncingChef(false);
      }
    },
    [fetchItems, fetchLists, refreshActiveBoard, wishOnly]
  );

  const triggerBackgroundFeedSyncIfStale = async (force: boolean = false) => {
    try {
      const statusRes = await apiFetch("/api/v1/sync/feeds");
      if (!statusRes.ok) return;
      const status = await statusRes.json();
      const hasFeeds = Boolean(status.letterboxdUsername || status.goodreadsUserId);
      if (hasFeeds && (force || status.isStale)) {
        const syncRes = await apiFetch("/api/v1/sync/feeds", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({}),
        });
        if (syncRes.ok) {
          await fetchItems({ reset: true });
        }
      }
    } catch {
      // Non-fatal background sync check
    }
  };

  useEffect(() => {
    fetchCurrentUser();
    fetchLists();
    triggerBackgroundFeedSyncIfStale(false);
  }, [fetchLists]);

  useEffect(() => {
    if (!prefsHydrated) return;
    fetchItems({ reset: true, wishlist: wishOnly });
  }, [prefsHydrated, wishOnly, fetchItems]);

  // Automatic Closet, Purchase Hub & Chef <-> Curio background sync on session start + tab focus
  useEffect(() => {
    if (!user) return;
    triggerClosetSync(false);
    triggerPurchaseHubSync(false);
    triggerChefSync(false);
    const onVisibility = () => {
      if (document.visibilityState === "visible") {
        triggerClosetSync(false);
        triggerPurchaseHubSync(false);
        triggerChefSync(false);
      }
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, [user, triggerClosetSync, triggerPurchaseHubSync, triggerChefSync]);

  // Load Modular MCP domain scopes when user session initializes
  useEffect(() => {
    if (!user) return;
    let mounted = true;
    apiFetch("/api/v1/mcp/scopes")
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (mounted && data?.scopes) {
          setMcpScopes(data.scopes);
        }
      })
      .catch(() => {});
    return () => {
      mounted = false;
    };
  }, [user]);

  // Infinite scroll observer for main feed
  useEffect(() => {
    if (activeListSlug !== null || !nextCursor || loadingMore) return;
    const node = loadMoreSentinelRef.current;
    if (!node || typeof IntersectionObserver === "undefined") return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting && nextCursor && !loadingMore) {
          fetchItems({ reset: false, wishlist: wishOnly, cursor: nextCursor });
        }
      },
      { rootMargin: "400px" }
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [activeListSlug, nextCursor, loadingMore, wishOnly, fetchItems]);

  useEffect(() => {
    if (!activeListSlug) {
      setActiveListDetails(null);
      return;
    }
    let isMounted = true;
    apiFetch(`/api/v1/lists/${activeListSlug}`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (isMounted && data?.list) {
          setActiveListDetails(data);
        }
      })
      .catch((err) => console.error("Failed to load list details:", err));

    return () => {
      isMounted = false;
    };
  }, [activeListSlug]);

  const activeBoardContext = useMemo(() => {
    if (!activeListSlug) return null;
    const board = activeListDetails?.list || lists.find((l) => l.slug === activeListSlug);
    if (!board) return null;
    return {
      id: board.id,
      slug: board.slug,
      title: board.title,
      coreType: board.autoRules?.coreType,
      typePathPrefix: board.autoRules?.typePathPrefix,
    };
  }, [activeListSlug, activeListDetails, lists]);

  const isMyStuffDescendant = Boolean(
    activeListSlug &&
      (activeListSlug === "my-stuff" ||
        activeListSlug.startsWith("my-stuff-") ||
        (activeListDetails?.list.slug === activeListSlug &&
          activeListDetails.ancestors?.some((a) => a.slug === "my-stuff")))
  );

  const isRecipesDescendant = Boolean(
    activeListSlug &&
      (activeListSlug === "recipes" ||
        activeListSlug.startsWith("recipes-") ||
        (activeListDetails?.list.slug === activeListSlug &&
          activeListDetails.ancestors?.some((a) => a.slug === "recipes")))
  );

  const isInstagramDescendant = Boolean(
    activeListSlug &&
      (activeListSlug === "instagram-saves" ||
        activeListSlug.startsWith("instagram-saves-") ||
        (activeListDetails?.list.slug === activeListSlug &&
          activeListDetails.ancestors?.some((a) => a.slug === "instagram-saves")))
  );

  const isClosetDescendant = Boolean(
    activeListSlug &&
      (activeListSlug === "closet" ||
        activeListSlug === "wardrobe" ||
        activeListSlug === "outfits" ||
        activeListSlug.startsWith("closet-") ||
        (activeListDetails?.list.slug === activeListSlug &&
          activeListDetails.ancestors?.some((a) => a.slug === "closet")))
  );

  const isPlacesDescendant = Boolean(
    activeListSlug &&
      (activeListSlug === "places" ||
        activeListSlug === "granada" ||
        activeListSlug.startsWith("places-") ||
        (activeListDetails?.list.slug === activeListSlug &&
          activeListDetails.ancestors?.some((a) => a.slug === "places")))
  );

  const resetFacetedFilters = useCallback(() => {
    setBoardSearchQuery("");
    setBoardSortBy("default");
    setBoardMissingImgOnly(false);
    setFilterStance("all");
    setFilterKind(null);
    setFilterTag(null);
    setFilterSource(null);
  }, []);

  useEffect(() => {
    setBoardWishOnly(false);
    setShowBoardActionsMenu(false);
    setShowBoardExtras(false);
    setMusicBannerMsg(null);
    resetFacetedFilters();
    setIsSelectMode(false);
    setSelectedSaveIds(new Set());
    lastSelectedSaveIdRef.current = null;
  }, [activeListSlug, resetFacetedFilters]);

  const handleEnrichMusic = useCallback(async () => {
    setShowBoardActionsMenu(false);
    setIsMobileFilterOpen(false);
    setIsEnrichingMusic(true);
    setMusicBannerMsg(null);
    try {
      const res = await apiFetch("/api/v1/music/enrich", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ limit: 30 }),
      });
      const d = await res.json().catch(() => ({}));
      if (res.ok) {
        const rem =
          typeof d.remaining === "number" && d.remaining > 0
            ? ` (${d.remaining} remaining — run again for next batch)`
            : "";
        setMusicBannerMsg(
          `Enriched ${d.enrichedCount ?? 0} of ${d.totalChecked ?? 0} records with covers & metadata${rem}.`
        );
        await Promise.all([
          fetchItems({ reset: true }),
          fetchLists(),
          refreshActiveBoard("music"),
        ]);
      } else {
        setMusicBannerMsg(d.error || "Failed to enrich music metadata.");
      }
    } finally {
      setIsEnrichingMusic(false);
    }
  }, [fetchItems, fetchLists, refreshActiveBoard]);

  useEffect(() => {
    setIsSelectMode(false);
    setSelectedSaveIds(new Set());
    lastSelectedSaveIdRef.current = null;
  }, [wishOnly]);

  const toggleSelectedSaveId = useCallback((saveId: string, shiftKey?: boolean) => {
    setSelectedSaveIds((prev) => {
      const next = new Set(prev);
      const anchor = lastSelectedSaveIdRef.current;
      const order = visibleSelectOrderRef.current;

      if (shiftKey && anchor && anchor !== saveId && order.length > 0) {
        const aIdx = order.indexOf(anchor);
        const bIdx = order.indexOf(saveId);
        if (aIdx >= 0 && bIdx >= 0) {
          const [start, end] = aIdx < bIdx ? [aIdx, bIdx] : [bIdx, aIdx];
          for (let i = start; i <= end; i++) {
            next.add(order[i]);
          }
          lastSelectedSaveIdRef.current = saveId;
          return next;
        }
      }

      if (next.has(saveId)) next.delete(saveId);
      else next.add(saveId);
      lastSelectedSaveIdRef.current = saveId;
      return next;
    });
  }, []);

  const handleStartSelectItem = useCallback((saveId: string) => {
    setIsSelectMode(true);
    setSelectedSaveIds(new Set([saveId]));
    lastSelectedSaveIdRef.current = saveId;
  }, []);

  const handleQuickManagedRefresh = useCallback(async () => {
    await Promise.all([
      fetchItems({ reset: true, wishlist: wishOnly }),
      fetchLists(),
      ...(activeListSlug ? [refreshActiveBoard(activeListSlug)] : []),
    ]);
  }, [wishOnly, activeListSlug]);

  useEffect(() => {
    if (!prefsHydrated) return;
    if (activeListSlug === null && streamViewMode === "timeline") {
      setLayoutEngine("timeline");
      return;
    }
    const preferredMediaView: MediaPreferredLayout =
      activeListSlug && mediaViewByBoard[activeListSlug] === "grid" ? "grid" : "stage";
    const preferredMapView: PlacesPreferredLayout =
      activeListSlug && mapViewByBoard[activeListSlug] === "map" ? "map" : "cards";
    setLayoutEngine(
      resolveAutomaticBoardLayout({
        slug: activeListSlug,
        wishOnly,
        isMyStuffDescendant,
        isClosetDescendant,
        isPlacesDescendant,
        preferredMediaView,
        preferredMapView,
      })
    );
  }, [
    prefsHydrated,
    activeListSlug,
    wishOnly,
    isMyStuffDescendant,
    isClosetDescendant,
    isPlacesDescendant,
    mediaViewByBoard,
    mapViewByBoard,
    streamViewMode,
  ]);

  const handleOptimisticStart = useCallback((tempCard: CardData) => {
    setItems((prev) => [tempCard, ...prev]);
    setVaultTotalCount((prev) => (prev !== null ? prev + 1 : null));
    setStreamTotalCount((prev) => (prev !== null ? prev + 1 : null));
  }, []);

  const handleOptimisticSettle = useCallback(
    (tempId: string, result: any | null) => {
      if (!result || !result.save) {
        setItems((prev) => prev.filter((it) => it.save.id !== tempId));
        setVaultTotalCount((prev) => (prev !== null ? Math.max(0, prev - 1) : null));
        setStreamTotalCount((prev) => (prev !== null ? Math.max(0, prev - 1) : null));
        return;
      }

      if (result.status !== "created") {
        setVaultTotalCount((prev) => (prev !== null ? Math.max(0, prev - 1) : null));
        setStreamTotalCount((prev) => (prev !== null ? Math.max(0, prev - 1) : null));
      }

      const settledCard: CardData = {
        save: result.save,
        entity: result.entity,
        primarySource: result.primary_source,
        connections: result.connections ?? [],
      };

      setItems((prev) => {
        const withoutTemp = prev.filter((it) => it.save.id !== tempId);
        const existingIdx = withoutTemp.findIndex((it) => it.save.id === settledCard.save.id);
        if (existingIdx >= 0) {
          const next = [...withoutTemp];
          next[existingIdx] = settledCard;
          return next;
        }
        return [settledCard, ...withoutTemp];
      });
    },
    []
  );

  const handleSelectExistingSave = useCallback(
    async (saveId: string) => {
      const inFeed = items.find((it) => it.save.id === saveId);
      if (inFeed) {
        setSelectedCard(inFeed);
        return;
      }
      const inBoard = activeListDetails?.sections
        ?.flatMap((s) => s.items)
        .find((it) => it.save.id === saveId);
      if (inBoard) {
        setSelectedCard({
          save: inBoard.save,
          entity: inBoard.entity,
          connections: inBoard.connections ?? [],
        });
        return;
      }
      try {
        const res = await apiFetch(`/api/v1/saves/${encodeURIComponent(saveId)}`);
        if (res.ok) {
          const data = await res.json();
          if (data?.save) {
            setSelectedCard({
              save: data.save,
              entity: data.entity,
              connections: data.connections,
            });
          }
        }
      } catch (err) {
        console.error("Failed to open save in lightbox:", err);
      }
    },
    [items, activeListDetails]
  );

  const selectBoardOrRedirect = useCallback(
    (slug: string | null) => {
      const roomTarget = resolveDedicatedRoomRedirect(slug);
      if (roomTarget) {
        router.push(roomTarget);
        return;
      }
      setWishOnly(false);
      setActiveListSlug(slug);
    },
    [router]
  );

  // Hydrate board, view, wishlist, stage mode/query, and open item from URL on mount + sync browser Back/Forward
  useEffect(() => {
    if (!prefsHydrated || urlHydratedRef.current || typeof window === "undefined") return;
    const parsed = parseCurioUrlState(window.location.search);
    const roomRedirect = resolveDedicatedRoomRedirect(parsed.board);
    if (roomRedirect) {
      urlHydratedRef.current = true;
      router.replace(roomRedirect);
      return;
    }
    lastPushedUrlSigRef.current = {
      board: parsed.board,
      wishlist: parsed.wishlist,
      item: parsed.item,
    };
    if (parsed.mode) {
      setStageMode(parsed.mode);
    }
    if (parsed.q) {
      setStageSearchQuery(parsed.q);
      if (!parsed.mode) setStageMode("search");
    }
    if (parsed.board) {
      setWishOnly(false);
      setActiveListSlug(parsed.board);
      if (parsed.view === "map" || parsed.view === "cards") {
        handleMapViewChange(parsed.board, parsed.view);
      } else if (parsed.view === "grid" || parsed.view === "stage") {
        handleMediaViewChange(parsed.board, parsed.view);
      }
    } else if (parsed.wishlist) {
      setActiveListSlug(null);
      setWishOnly(true);
    } else if (parsed.view === "timeline") {
      handleStreamViewChange("timeline");
    }
    urlHydratedRef.current = true;
    if (parsed.item) {
      void handleSelectExistingSave(parsed.item);
    }
  }, [
    prefsHydrated,
    router,
    handleMapViewChange,
    handleMediaViewChange,
    handleStreamViewChange,
    handleSelectExistingSave,
  ]);

  const activeUrlViewMode = useMemo<CurioUrlViewMode | null>(() => {
    if (!activeListSlug) {
      return streamViewMode === "timeline" ? "timeline" : null;
    }
    if (supportsMapToggle(activeListSlug, isPlacesDescendant)) {
      return (mapViewByBoard[activeListSlug] ?? "cards") === "map" ? "map" : null;
    }
    if (supportsMediaStageToggle(activeListSlug)) {
      return mediaViewByBoard[activeListSlug] === "grid" ? "grid" : null;
    }
    return null;
  }, [
    activeListSlug,
    isPlacesDescendant,
    mapViewByBoard,
    mediaViewByBoard,
    streamViewMode,
  ]);

  useEffect(() => {
    if (
      !urlHydratedRef.current ||
      isApplyingPopstateRef.current ||
      typeof window === "undefined" ||
      !user
    ) {
      return;
    }
    const itemId = selectedCard?.save.id || null;
    const nextSearch = buildCurioUrlSearch({
      board: activeListSlug,
      wishlist: wishOnly,
      view: activeUrlViewMode,
      item: itemId,
      mode: stageMode !== "browse" ? stageMode : null,
      q: stageSearchQuery.trim() || null,
    });
    if (nextSearch === window.location.search) return;

    const prevSig = lastPushedUrlSigRef.current;
    const structuralChange =
      prevSig.board !== activeListSlug ||
      prevSig.wishlist !== wishOnly ||
      prevSig.item !== itemId;
    const nextUrl = `${window.location.pathname}${nextSearch}`;

    if (structuralChange) {
      window.history.pushState(null, "", nextUrl);
      lastPushedUrlSigRef.current = {
        board: activeListSlug,
        wishlist: wishOnly,
        item: itemId,
      };
    } else {
      window.history.replaceState(null, "", nextUrl);
    }
  }, [
    user,
    activeListSlug,
    wishOnly,
    activeUrlViewMode,
    selectedCard?.save.id,
    stageMode,
    stageSearchQuery,
  ]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const onPopState = () => {
      isApplyingPopstateRef.current = true;
      const parsed = parseCurioUrlState(window.location.search);
      const roomRedirect = resolveDedicatedRoomRedirect(parsed.board);
      if (roomRedirect) {
        router.replace(roomRedirect);
        isApplyingPopstateRef.current = false;
        return;
      }
      lastPushedUrlSigRef.current = {
        board: parsed.board,
        wishlist: parsed.wishlist,
        item: parsed.item,
      };
      setStageMode(parsed.mode ?? (parsed.q ? "search" : "browse"));
      setStageSearchQuery(parsed.q ?? "");
      if (parsed.board) {
        setWishOnly(false);
        setActiveListSlug(parsed.board);
        if (parsed.view === "map" || parsed.view === "cards") {
          handleMapViewChange(parsed.board, parsed.view);
        } else if (parsed.view === "grid" || parsed.view === "stage") {
          handleMediaViewChange(parsed.board, parsed.view);
        }
      } else {
        setActiveListSlug(null);
        setWishOnly(parsed.wishlist);
        if (parsed.view === "timeline") {
          handleStreamViewChange("timeline");
        } else if (parsed.view === "cards" || parsed.view === null) {
          handleStreamViewChange("stream");
        }
      }
      setLightboxHopHistory([]);
      if (!parsed.item) {
        setSelectedCard(null);
      } else {
        void handleSelectExistingSave(parsed.item);
      }
      queueMicrotask(() => {
        isApplyingPopstateRef.current = false;
      });
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, [handleMapViewChange, handleMediaViewChange, handleSelectExistingSave]);

  const hasStageSearchCriteria = useMemo(() => {
    const f = stageSearchFilters;
    return (
      stageSearchQuery.trim().length > 0 ||
      f.scope !== "all" ||
      f.stance !== "all" ||
      f.missingPhoto ||
      f.memosOnly ||
      Boolean(f.consumptionState) ||
      f.minRating !== null ||
      f.sort !== "relevance"
    );
  }, [stageSearchQuery, stageSearchFilters]);

  const isVaultSearchActive = hasStageSearchCriteria;

  // Hydrated full-vault search (includeCards=1 across all 1,776 items + server facetCounts)
  useEffect(() => {
    if (!user) return;
    if (!isVaultSearchActive) {
      if (hasBootstrappedVaultFacetsRef.current || vaultFacetCounts !== null) {
        return;
      }
      hasBootstrappedVaultFacetsRef.current = true;
    }

    let cancelled = false;
    const searchingVault = isVaultSearchActive;
    const delayMs = stageSearchQuery.trim().length > 0 ? 150 : 0;
    const timer = setTimeout(async () => {
      if (cancelled || typeof window === "undefined") return;
      if (searchingVault) setIsStageSearching(true);
      try {
        const sp = new URLSearchParams();
        sp.set("includeCards", "1");
        sp.set("limit", searchingVault ? "120" : "1");
        if (stageSearchQuery.trim()) sp.set("q", stageSearchQuery.trim());
        if (stageSearchFilters.sort !== "relevance") {
          sp.set("sort", stageSearchFilters.sort);
        }

        const f = stageSearchFilters;
        if (f.memosOnly) {
          sp.set("memos", "1");
        } else {
          if (f.scope === "cellar") sp.set("kind", "wine");
          else if (f.scope === "books") sp.set("kind", "book");
          else if (f.scope === "cinema") sp.set("kind", "film");
          else if (f.scope === "art") sp.set("kind", "artwork");
          else if (f.scope === "places") sp.set("kind", "place");
          else if (f.scope === "closet") sp.set("kind", "garment,outfit");
          else if (f.scope === "my-stuff") {
            sp.set("stance", "owned");
            sp.set("excludeCloset", "1");
          } else if (f.scope === "board" && activeBoardContext?.id) {
            sp.set("collectionId", activeBoardContext.id);
          } else {
            if (!showCloset) sp.set("excludeCloset", "1");
            else if (!showWearLogs) sp.set("excludeWearLogs", "1");
            if (!showMyStuff) sp.set("excludeMyStuff", "1");
          }

          if (f.stance !== "all" && f.scope !== "my-stuff") {
            sp.set("stance", f.stance);
          }
          if (f.missingPhoto) sp.set("missingPhoto", "1");
          if (f.consumptionState) sp.set("consumptionState", f.consumptionState);
          if (f.minRating !== null) sp.set("minRating", String(f.minRating));
        }

        const res = await apiFetch(`/api/v1/search?${sp.toString()}`);
        if (!res.ok || cancelled || typeof window === "undefined") return;
        const data = await res.json();
        if (cancelled || typeof window === "undefined") return;
        if (data?.facetCounts) {
          setVaultFacetCounts(data.facetCounts as V2VaultFacetCounts);
        }
        if (searchingVault) {
          setStageSearchCards(Array.isArray(data?.cards) ? data.cards : []);
          setStageSearchTotal(
            typeof data?.totalDirectMatches === "number"
              ? data.totalDirectMatches
              : Array.isArray(data?.cards)
              ? data.cards.length
              : 0
          );
        }
      } catch {
        // Non-fatal fallback
      } finally {
        if (searchingVault && !cancelled && typeof window !== "undefined") {
          setIsStageSearching(false);
        }
      }
    }, delayMs);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [
    user,
    isVaultSearchActive,
    stageSearchQuery,
    stageSearchFilters,
    showCloset,
    showWearLogs,
    showMyStuff,
    activeBoardContext?.id,
    vaultFacetCounts,
  ]);

  const removeConnectionInPlace = useCallback((connectionId: string) => {
    setItems((prev) =>
      prev.map((it) =>
        it.connections
          ? {
              ...it,
              connections: it.connections.filter((c) => c.connectionId !== connectionId),
            }
          : it
      )
    );
    setSelectedCard((prev) =>
      prev
        ? {
            ...prev,
            connections: (prev.connections || []).filter((c) => c.connectionId !== connectionId),
          }
        : null
    );
    setActiveListDetails((prev) => {
      if (!prev) return prev;
      const stripFromSections = (secs: typeof prev.sections) =>
        secs.map((sec) => ({
          ...sec,
          items: sec.items.map((item) =>
            item.connections
              ? {
                  ...item,
                  connections: item.connections.filter((c) => c.connectionId !== connectionId),
                }
              : item
          ),
        }));
      return {
        ...prev,
        sections: stripFromSections(prev.sections),
        children: prev.children?.map((child) => ({
          ...child,
          sections: child.sections ? stripFromSections(child.sections) : child.sections,
        })),
      };
    });
  }, []);

  const pairableCards = useMemo(() => {
    const byId = new Map<string, CardData>();
    if (activeListDetails) {
      for (const sec of activeListDetails.sections || []) {
        for (const row of sec.items || []) {
          if (!row.save.isPrivateMemo && !row.save.id.startsWith("optimistic-")) {
            byId.set(row.save.id, {
              save: row.save,
              entity: row.entity,
              connections: row.connections,
            });
          }
        }
      }
      for (const child of activeListDetails.children || []) {
        for (const sec of child.sections || []) {
          for (const row of sec.items || []) {
            if (!row.save.isPrivateMemo && !row.save.id.startsWith("optimistic-")) {
              byId.set(row.save.id, {
                save: row.save,
                entity: row.entity,
                connections: row.connections,
              });
            }
          }
        }
      }
    }
    for (const card of items) {
      if (
        !card.save.isPrivateMemo &&
        card.save.enrichmentStatus !== "OPTIMISTIC" &&
        !card.save.id.startsWith("optimistic-") &&
        !byId.has(card.save.id)
      ) {
        byId.set(card.save.id, card);
      }
    }
    return Array.from(byId.values());
  }, [activeListDetails, items]);

  const handleCaptured = (result: any) => {
    if (result.save) {
      const newCard: CardData = {
        save: result.save,
        entity: result.entity,
        primarySource: result.primary_source,
        connections: result.connections ?? [],
      };
      setItems((prev) => {
        const existingIdx = prev.findIndex((it) => it.save.id === newCard.save.id);
        if (existingIdx >= 0) {
          const next = [...prev];
          next[existingIdx] = newCard;
          return next;
        }
        return [newCard, ...prev];
      });

      // Update board size counters & active board view in real time
      fetchLists();
      if (activeListSlug) {
        refreshActiveBoard(activeListSlug);
      }

      // Check if this is the first time adding a genuinely new card on this type
      const isNewCreation = !result.status || result.status === "created";
      const typeInfo = isNewCreation ? extractTypeInfo(newCard) : null;
      if (typeInfo && typeof window !== "undefined") {
        try {
          const promptedRaw = localStorage.getItem("curio_prompted_type_lists");
          const prompted: string[] = promptedRaw ? JSON.parse(promptedRaw) : [];
          if (!prompted.includes(typeInfo.key)) {
            const alreadyHadType = items.some((it) => {
              if (it.save.id === newCard.save.id || it.save.id.startsWith("optimistic-")) {
                return false;
              }
              const t = extractTypeInfo(it);
              return t && t.key === typeInfo.key;
            });
            const listExists = isTypeCoveredByBoards(typeInfo, lists);

            if (!alreadyHadType && !listExists) {
              localStorage.setItem("curio_prompted_type_lists", JSON.stringify([...prompted, typeInfo.key]));
              setNewTypePrompt(typeInfo);
            }
          }
        } catch (e) {
          console.error("Failed to check type prompt state:", e);
        }
      }
    }
  };

  const baseVisibleItems = useMemo(
    () => (wishOnly ? items.filter((it) => it.save.wishlist) : items),
    [wishOnly, items]
  );

  const streamFilterFacets = useMemo(
    () => extractFilterFacets(baseVisibleItems),
    [baseVisibleItems]
  );

  const hasActiveFacetFilter =
    countActiveFilters({
      query: boardSearchQuery,
      sortBy: boardSortBy,
      missingImageOnly: boardMissingImgOnly,
      stance: filterStance,
      kind: filterKind,
      tag: filterTag,
      source: filterSource,
    }) > 0;

  const visibleItems = useMemo(() => {
    if (activeListSlug !== null || !hasActiveFacetFilter) {
      return baseVisibleItems;
    }
    return filterAndSortBoardItems(baseVisibleItems, {
      query: boardSearchQuery,
      sortBy: boardSortBy,
      missingImageOnly: boardMissingImgOnly,
      stance: filterStance,
      kind: filterKind,
      tag: filterTag,
      source: filterSource,
    });
  }, [
    activeListSlug,
    hasActiveFacetFilter,
    baseVisibleItems,
    boardSearchQuery,
    boardSortBy,
    boardMissingImgOnly,
    filterStance,
    filterKind,
    filterTag,
    filterSource,
  ]);

  const onThisDayMemories = useMemo(
    () => (activeListSlug === null && streamViewMode === "timeline" ? findOnThisDayMemories(visibleItems) : []),
    [activeListSlug, streamViewMode, visibleItems]
  );

  const openCardOrBook = useCallback(
    (card: CardData, presentation?: "standard" | "press") => {
      const isBookCard =
        card.entity?.coreType === "BOOK" || card.save.typePath === "/product/book";
      if (isBookCard && presentation !== "press") {
        setOpenBookSaveId(card.save.id);
        return;
      }
      const isFilmCard =
        card.save.typePath === "/media/film" || card.entity?.typePath === "/media/film";
      if (isFilmCard && presentation !== "press") {
        setOpenFilmSaveId(card.save.id);
        return;
      }
      setLightboxPresentation(presentation || "standard");
      setLightboxHopHistory([]);
      setSelectedCard(card);
    },
    []
  );

  const booksBoardData = useMemo(() => {
    if (activeListSlug !== "books" || !activeListDetails?.sections) {
      return null;
    }
    const rawPairs: Array<{ save: any; entity: any; card: CardData; view: LibraryBookView }> = [];
    for (const sec of activeListDetails.sections) {
      for (const it of sec.items) {
        const cardData: CardData = {
          save: it.save,
          entity: it.entity,
          connections: it.connections,
        };
        const view = toLibraryBookView(it.save, it.entity);
        view.card = cardData;
        rawPairs.push({ save: it.save, entity: it.entity, card: cardData, view });
      }
    }
    const views = rawPairs.map((p) => p.view);
    const stats = computeLibraryStats(views);
    const goodreadsCount = views.filter((b) => b.sources.includes("GOODREADS")).length;
    const myStuffBookCount = views.filter((b) => b.sources.includes("MY_STUFF")).length;
    const manualCount = views.filter((b) => b.sources.includes("MANUAL")).length;
    const dupGroups = findDuplicateBookGroups(rawPairs);
    const duplicateCount = dupGroups.reduce((acc, g) => acc + g.length - 1, 0);
    const hygieneIssueCount = rawPairs.filter(({ save, entity }) => {
      const title = (save.privateTitle || entity?.title || "").trim();
      const probe = `${title} ${entity?.brandOrCreator || ""} ${(save.autoTags || []).join(" ")}`;
      if (isTravelGuideOrStudyBook(probe)) return true;
      const sanitized = sanitizeGoodreadsNote(save.personalNotes);
      if ((save.personalNotes || null) !== sanitized) return true;
      const tags = Array.isArray(save.autoTags) ? save.autoTags : [];
      return tags.some((t: string) => String(t).toLowerCase() === "[edit]");
    }).length;
    const missingMetadataCount = views.filter(
      (b) => !b.coverUrl || !b.pageCount || b.author === "Unknown Author"
    ).length;

    const bySaveId = new Map<string, LibraryBookView>();
    for (const v of views) bySaveId.set(v.saveId, v);

    return {
      views,
      bySaveId,
      stats,
      goodreadsCount,
      myStuffBookCount,
      manualCount,
      duplicateCount,
      hygieneIssueCount,
      missingMetadataCount,
    };
  }, [activeListSlug, activeListDetails]);

  const filmsBoardData = useMemo(() => {
    if (activeListSlug !== "films" || !activeListDetails?.sections) {
      return null;
    }
    const views: FilmView[] = [];
    const bySaveId = new Map<string, FilmView>();
    for (const sec of activeListDetails.sections) {
      for (const it of sec.items) {
        const cardData: CardData = {
          save: it.save,
          entity: it.entity,
          connections: it.connections,
        };
        const view = toFilmView(it.save, it.entity);
        view.card = cardData;
        views.push(view);
        bySaveId.set(view.saveId, view);
      }
    }
    const stats = computeCinemaStats(views);
    const letterboxdCount = views.filter(isLetterboxdFilmView).length;
    const filmaffinityCount = views.filter((f) => f.sources.includes("FILMAFFINITY")).length;
    const rewatchCount = views.filter((f) => f.rewatch).length;
    const missingFilmMetadataCount = views.filter(
      (f) =>
        !f.posterUrl ||
        !f.director ||
        f.director === "Unknown Director" ||
        /\band\s+(?:written|produced|edited|starring)\b/i.test(f.director) ||
        f.genres.length === 0
    ).length;

    return {
      views,
      bySaveId,
      stats,
      letterboxdCount,
      filmaffinityCount,
      rewatchCount,
      missingFilmMetadataCount,
    };
  }, [activeListSlug, activeListDetails]);

  const unfilteredBoardSections = useMemo(() => {
    if (!activeListDetails?.sections) return [];
    if (activeListSlug === "books" && booksBoardData) {
      const q = bookSearchQuery.trim().toLowerCase();
      const authorNorm = bookAuthorFilter?.trim().toLowerCase() || null;
      return activeListDetails.sections
        .map((section) => {
          const filtered = section.items.filter((item) => {
            const view = booksBoardData.bySaveId.get(item.save.id);
            if (!view) return false;
            if (bookSubFilter === "MY_STUFF" && !view.sources.includes("MY_STUFF")) return false;
            if (bookSubFilter === "GOODREADS" && !view.sources.includes("GOODREADS")) return false;
            if (bookSubFilter === "MANUAL" && !view.sources.includes("MANUAL")) return false;
            if (bookSubFilter === "FINISHED" && view.readingStatus !== "FINISHED") return false;
            if (bookSubFilter === "NOT_READ" && view.readingStatus === "FINISHED") return false;
            if (bookSubFilter === "READING" && view.readingStatus !== "READING") return false;
            if (bookSubFilter === "WANT_TO_READ" && view.readingStatus !== "WANT_TO_READ") return false;
            if (
              authorNorm &&
              view.author.toLowerCase() !== authorNorm &&
              !view.author.toLowerCase().includes(authorNorm)
            ) {
              return false;
            }
            if (
              bookTagFilter &&
              !view.tags.some((t) => t.toLowerCase() === bookTagFilter.toLowerCase())
            ) {
              return false;
            }
            if (q) {
              const hay = `${view.title} ${view.author} ${view.personalNotes || ""} ${view.sources
                .map(formatBookSourceLabel)
                .join(" ")} ${view.tags.join(" ")}`.toLowerCase();
              if (!hay.includes(q)) return false;
            }
            return true;
          });

          const sorted = [...filtered];
          sorted.sort((ia, ib) => {
            const a = booksBoardData.bySaveId.get(ia.save.id)!;
            const b = booksBoardData.bySaveId.get(ib.save.id)!;
            return compareLibraryBooks(a, b, bookSortBy);
          });
          return { ...section, items: sorted };
        })
        .filter((section) => section.items.length > 0);
    }

    if (activeListSlug === "films" && filmsBoardData) {
      const q = filmSearchQuery.trim().toLowerCase();
      const dirNorm = filmDirectorFilter?.trim().toLowerCase() || null;
      const genreNorm = filmGenreFilter?.trim().toLowerCase() || null;
      return activeListDetails.sections
        .map((section) => {
          const filtered = section.items.filter((item) => {
            const view = filmsBoardData.bySaveId.get(item.save.id);
            if (!view) return false;
            if (filmSubFilter === "LETTERBOXD" && !isLetterboxdFilmView(view)) return false;
            if (filmSubFilter === "FILMAFFINITY" && !view.sources.includes("FILMAFFINITY")) return false;
            if (filmSubFilter === "WATCHED" && view.watchStatus !== "WATCHED") return false;
            if (filmSubFilter === "WATCHLIST" && view.watchStatus !== "WATCHLIST") return false;
            if (filmSubFilter === "REWATCH" && !view.rewatch) return false;
            if (filmSubFilter === "OWNED" && !view.isOwned) return false;
            if (
              dirNorm &&
              view.director.toLowerCase() !== dirNorm &&
              !view.director.toLowerCase().includes(dirNorm)
            ) {
              return false;
            }
            if (
              genreNorm &&
              !view.genres.some((g) => g.toLowerCase() === genreNorm)
            ) {
              return false;
            }
            if (
              filmTagFilter &&
              !view.tags.some((t) => t.toLowerCase() === filmTagFilter.toLowerCase())
            ) {
              return false;
            }
            if (q) {
              const hay = `${view.title} ${view.director} ${view.genres.join(" ")} ${view.personalNotes || ""} ${view.tags.join(
                " "
              )}`.toLowerCase();
              if (!hay.includes(q)) return false;
            }
            return true;
          });

          const sorted = [...filtered];
          if (filmSortBy !== "recent") {
            sorted.sort((ia, ib) => {
              const a = filmsBoardData.bySaveId.get(ia.save.id)!;
              const b = filmsBoardData.bySaveId.get(ib.save.id)!;
              if (filmSortBy === "rating") return (b.rating ?? 0) - (a.rating ?? 0);
              if (filmSortBy === "title") return a.title.localeCompare(b.title);
              if (filmSortBy === "year") return (b.releaseYear ?? 0) - (a.releaseYear ?? 0);
              if (filmSortBy === "dateWatched") {
                return (b.dateWatched || "").localeCompare(a.dateWatched || "");
              }
              return 0;
            });
          }
          return { ...section, items: sorted };
        })
        .filter((section) => section.items.length > 0);
    }

    if (activeListSlug !== "wardrobe") return activeListDetails.sections;

    if (garmentCategoryFilter === "ALL" && garmentSeasonFilter === "ALL") {
      return activeListDetails.sections;
    }

    return activeListDetails.sections
      .map((section) => ({
        ...section,
        items: section.items.filter((item) => {
          const structured: any = item.entity?.coreStructuredData || {};
          const custom: any = item.save?.userCustomValues || {};
          const tags: string[] = (item.save?.autoTags || []).map((t: string) => t.toLowerCase());

          if (garmentCategoryFilter !== "ALL") {
            const itemCat = (structured.category || custom.category || "").toLowerCase();
            const targetCat = garmentCategoryFilter.toLowerCase();
            const matchesCategory = itemCat === targetCat || tags.includes(targetCat);
            if (!matchesCategory) return false;
          }

          if (garmentSeasonFilter !== "ALL") {
            const itemSeason = (structured.season || custom.season || "").toLowerCase();
            if (garmentSeasonFilter === "SPRING_SUMMER") {
              const matches =
                itemSeason.includes("spring") ||
                itemSeason.includes("summer") ||
                tags.includes("spring") ||
                tags.includes("summer");
              if (!matches) return false;
            } else if (garmentSeasonFilter === "AUTUMN_WINTER") {
              const matches =
                itemSeason.includes("autumn") ||
                itemSeason.includes("winter") ||
                itemSeason.includes("fall") ||
                tags.includes("autumn") ||
                tags.includes("winter") ||
                tags.includes("fall");
              if (!matches) return false;
            }
          }

          return true;
        }),
      }))
      .filter((section) => section.items.length > 0);
  }, [
    activeListDetails,
    activeListSlug,
    garmentCategoryFilter,
    garmentSeasonFilter,
    booksBoardData,
    bookSubFilter,
    bookAuthorFilter,
    bookTagFilter,
    bookSearchQuery,
    bookSortBy,
    filmsBoardData,
    filmSubFilter,
    filmDirectorFilter,
    filmGenreFilter,
    filmTagFilter,
    filmSearchQuery,
    filmSortBy,
  ]);

  const boardFilterFacets = useMemo(
    () =>
      unfilteredBoardSections.length > 0
        ? extractFilterFacets(unfilteredBoardSections.flatMap((s) => s.items))
        : extractFilterFacets([]),
    [unfilteredBoardSections]
  );

  const boardMissingImageCount = boardFilterFacets.missingImageCount;

  const displayedBoardSections = useMemo(() => {
    let base = unfilteredBoardSections;
    if (boardWishOnly) {
      base = base
        .map((sec) => ({
          ...sec,
          items: sec.items.filter((it) => Boolean(it.save?.wishlist)),
        }))
        .filter((sec) => sec.items.length > 0);
    }
    if (
      activeListSlug !== "books" &&
      activeListSlug !== "films" &&
      hasActiveFacetFilter
    ) {
      base = base
        .map((sec) => ({
          ...sec,
          items: filterAndSortBoardItems(sec.items, {
            query: boardSearchQuery,
            sortBy: boardSortBy,
            missingImageOnly: boardMissingImgOnly,
            stance: filterStance,
            kind: filterKind,
            tag: filterTag,
            source: filterSource,
          }),
        }))
        .filter((sec) => sec.items.length > 0);
    }
    return base;
  }, [
    unfilteredBoardSections,
    boardWishOnly,
    activeListSlug,
    hasActiveFacetFilter,
    boardSearchQuery,
    boardSortBy,
    boardMissingImgOnly,
    filterStance,
    filterKind,
    filterTag,
    filterSource,
  ]);

  const orderedBookViews = useMemo(() => {
    if (activeListSlug === "books" && booksBoardData) {
      return displayedBoardSections.flatMap((sec) =>
        sec.items
          .map((it) => booksBoardData.bySaveId.get(it.save.id))
          .filter((v): v is LibraryBookView => Boolean(v))
      );
    }
    return items
      .filter((it) => it.entity?.coreType === "BOOK" || it.save.typePath === "/product/book")
      .map((it) => toLibraryBookView(it.save as any, it.entity as any));
  }, [activeListSlug, booksBoardData, displayedBoardSections, items]);

  const openBookIdx = useMemo(
    () =>
      openBookSaveId
        ? orderedBookViews.findIndex((b) => b.saveId === openBookSaveId)
        : -1,
    [orderedBookViews, openBookSaveId]
  );

  const openBookView = useMemo(() => {
    if (!openBookSaveId) return null;
    if (openBookIdx >= 0) return orderedBookViews[openBookIdx];
    const fromBooks = booksBoardData?.bySaveId.get(openBookSaveId);
    if (fromBooks) return fromBooks;
    const fromFeed = items.find((it) => it.save.id === openBookSaveId);
    if (fromFeed) {
      const v = toLibraryBookView(fromFeed.save as any, fromFeed.entity as any);
      v.card = fromFeed;
      return v;
    }
    return null;
  }, [openBookSaveId, openBookIdx, orderedBookViews, booksBoardData, items]);

  const orderedFilmViews = useMemo(() => {
    if (activeListSlug === "films" && filmsBoardData) {
      return displayedBoardSections.flatMap((sec) =>
        sec.items
          .map((it) => filmsBoardData.bySaveId.get(it.save.id))
          .filter((v): v is FilmView => Boolean(v))
      );
    }
    return items
      .filter((it) => it.save.typePath === "/media/film" || it.entity?.typePath === "/media/film")
      .map((it) => toFilmView(it.save as any, it.entity as any));
  }, [activeListSlug, filmsBoardData, displayedBoardSections, items]);

  const openFilmIdx = useMemo(
    () =>
      openFilmSaveId
        ? orderedFilmViews.findIndex((f) => f.saveId === openFilmSaveId)
        : -1,
    [orderedFilmViews, openFilmSaveId]
  );

  const openFilmView = useMemo(() => {
    if (!openFilmSaveId) return null;
    if (openFilmIdx >= 0) return orderedFilmViews[openFilmIdx];
    const fromFilms = filmsBoardData?.bySaveId.get(openFilmSaveId);
    if (fromFilms) return fromFilms;
    const fromFeed = items.find((it) => it.save.id === openFilmSaveId);
    if (fromFeed) {
      const v = toFilmView(fromFeed.save as any, fromFeed.entity as any);
      v.card = fromFeed;
      return v;
    }
    return null;
  }, [openFilmSaveId, openFilmIdx, orderedFilmViews, filmsBoardData, items]);

  const portalCounts = useMemo<Partial<Record<ExperiencePortalId, number>>>(() => {
    const bySlug = new Map(lists.map((l) => [l.slug.toLowerCase(), l.itemCount]));
    return {
      cellar:
        vaultFacetCounts?.byKind?.wine ??
        bySlug.get("cellar") ??
        bySlug.get("wine-cellar"),
      library: vaultFacetCounts?.byKind?.book ?? bySlug.get("books"),
      cinema: vaultFacetCounts?.byKind?.film ?? bySlug.get("films"),
      music:
        vaultFacetCounts?.byKind?.music ??
        bySlug.get("music") ??
        bySlug.get("music-digest"),
      art: vaultFacetCounts?.artPieces ?? bySlug.get("art"),
      places: vaultFacetCounts?.byKind?.place ?? bySlug.get("places"),
      "m-said": bySlug.get("m-said"),
    };
  }, [vaultFacetCounts, lists]);

  const activeListMeta = useMemo(
    () => (activeListSlug ? lists.find((l) => l.slug === activeListSlug) ?? null : null),
    [lists, activeListSlug]
  );

  if (authLoading) {
    return (
      <div className="min-h-screen bg-background text-foreground flex flex-col items-center justify-center p-6 text-center">
        <div className="w-10 h-10 rounded-2xl bg-[var(--brand)] text-[var(--brand-foreground)] flex items-center justify-center font-serif-editorial font-bold text-xl animate-pulse">
          C
        </div>
        <p className="mt-3 text-xs font-mono uppercase tracking-widest text-muted-foreground">
          Loading Curio...
        </p>
      </div>
    );
  }

  if (!user) {
    return (
      <>
        <CurioLandingVitrine
          onOpenAuth={(tab) => {
            setAuthTab(tab || "login");
            setIsAuthOpen(true);
          }}
        />

        {/* Authentication Modal */}
        <AuthModal
          isOpen={isAuthOpen}
          defaultTab={authTab}
          onClose={() => setIsAuthOpen(false)}
          onSuccess={(authenticatedUser, token) => {
            if (typeof window !== "undefined" && token) {
              localStorage.setItem("curio_token", token);
            }
            setUser(authenticatedUser);
            setIsAuthOpen(false);
            fetchItems({ reset: true });
            fetchLists();
          }}
        />

        {/* Onboarding Modal */}
        <OnboardingModal
          isOpen={isOnboardingOpen}
          initialUser={user}
          onClose={() => setIsOnboardingOpen(false)}
          onComplete={(completedUser) => {
            setUser(completedUser);
            fetchItems({ reset: true });
            fetchLists();
          }}
        />
      </>
    );
  }

  const renderFeedCard = (item: CardData) => (
    <PolymorphicCard
      key={item.save.id}
      item={item}
      density={cardDensity}
      selectable={isSelectMode}
      selected={selectedSaveIds.has(item.save.id)}
      onToggleSelect={toggleSelectedSaveId}
      onStartSelect={handleStartSelectItem}
      onQuickManaged={handleQuickManagedRefresh}
      onCardClick={(card) => {
        openCardOrBook(card);
      }}
      onConnect={(card) => {
        setPairingCard(card);
        setIsPairingOpen(true);
      }}
      onSwapped={() => fetchItems({ reset: true })}
      onUnlink={(connectionId) => {
        removeConnectionInPlace(connectionId);
        fetchItems({ reset: true });
      }}
      onAddToList={() => {
        fetchLists();
        if (activeListSlug) refreshActiveBoard(activeListSlug);
      }}
      onWishToggled={(id, w) => {
        setItems((prev) =>
          prev.map((it) => (it.save.id === id ? { ...it, save: { ...it.save, wishlist: w } } : it))
        );
        setWishlistCount((prev) =>
          prev !== null ? Math.max(0, prev + (w ? 1 : -1)) : null
        );
      }}
      onCustomFieldsUpdated={(saveId, updatedValues) => {
        setItems((prev) =>
          prev.map((it) =>
            it.save.id === saveId
              ? {
                  ...it,
                  save: {
                    ...it.save,
                    userCustomValues: updatedValues,
                  },
                }
              : it
          )
        );
      }}
    />
  );

  const displayedTotalSaves = vaultTotalCount ?? items.length;
  const displayedStreamTotal = streamTotalCount ?? displayedTotalSaves;
  const displayedWishlistCount = wishlistCount ?? items.filter((it) => it.save.wishlist).length;
  const hiddenWearLogCount = !wishOnly && !showWearLogs ? wearLogCount ?? 0 : 0;
  const hiddenClosetCount = !wishOnly && !showCloset ? closetCount ?? 0 : 0;

  const exhibitionItems: CardData[] = isVaultSearchActive
    ? stageSearchCards
    : activeListSlug !== null && activeListDetails
    ? displayedBoardSections.flatMap((sec) => sec.items as unknown as CardData[])
    : visibleItems;
  visibleSelectOrderRef.current = exhibitionItems.map((it) => it.save.id);

  const activeBoardRolledUpCount =
    activeListMeta?.itemCount ??
    activeListDetails?.itemCount ??
    undefined;

  const activePortalId: ExperiencePortalId | null =
    activeListSlug === "m-said"
      ? "m-said"
      : isPlacesDescendant
      ? "places"
      : null;

  const triggerGlobalCommandPalette = () => {
    if (typeof window !== "undefined") {
      window.dispatchEvent(
        new KeyboardEvent("keydown", { key: "k", metaKey: true, bubbles: true })
      );
    }
  };

  const row2TrailingControls = (
    <div className="flex items-center gap-1.5 font-mono text-xs">
      {activeListSlug === null && !wishOnly && (
        <div
          data-testid="stream-timeline-toggle"
          className="inline-flex items-center gap-1"
        >
          {(["stream", "timeline"] as const).map((m) => {
            const active = streamViewMode === m;
            return (
              <button
                key={m}
                type="button"
                aria-pressed={active}
                onClick={() => handleStreamViewChange(m)}
                className={`px-2 py-0.5 transition-all duration-150 ${
                  active
                    ? "rounded-[16px] bg-[var(--brand)] text-[var(--brand-foreground)]"
                    : "rounded-[8px] text-muted-foreground hover:text-foreground"
                }`}
              >
                {m === "timeline" ? "Timeline" : "Stream"}
              </button>
            );
          })}
        </div>
      )}

      {activeListSlug && supportsMapToggle(activeListSlug, isPlacesDescendant) && (
        <div
          data-testid="places-cards-map-toggle"
          className="inline-flex items-center gap-1"
        >
          {(["cards", "map"] as const).map((m) => {
            const active = (mapViewByBoard[activeListSlug] ?? "cards") === m;
            return (
              <button
                key={m}
                type="button"
                aria-pressed={active}
                onClick={() => handleMapViewChange(activeListSlug, m)}
                className={`px-2 py-0.5 transition-all duration-150 ${
                  active
                    ? "rounded-[16px] bg-[var(--brand)] text-[var(--brand-foreground)]"
                    : "rounded-[8px] text-muted-foreground hover:text-foreground"
                }`}
              >
                {m === "map" ? "Map" : "Cards"}
              </button>
            );
          })}
        </div>
      )}

      {activeListSlug === "m-said" && (
        <div className="inline-flex items-center gap-1">
          {(
            [
              { id: "moleskine", label: "Moleskine" },
              { id: "carousel", label: "Deck" },
              { id: "timeline", label: "Timeline" },
              { id: "grid", label: "Grid" },
            ] as const
          ).map((v) => {
            const active = mSaidViewMode === v.id;
            return (
              <button
                key={v.id}
                type="button"
                aria-pressed={active}
                onClick={() => setAndPersistMSaidView(v.id)}
                className={`px-2 py-0.5 transition-all duration-150 ${
                  active
                    ? "rounded-[16px] bg-[var(--brand)] text-[var(--brand-foreground)]"
                    : "rounded-[8px] text-muted-foreground hover:text-foreground"
                }`}
              >
                {v.label}
              </button>
            );
          })}
          <Link
            href="/m-said/capture"
            className="px-2 py-0.5 rounded-[8px] bg-secondary text-foreground hover:opacity-90"
          >
            Voice →
          </Link>
        </div>
      )}

      <button
        type="button"
        data-testid="toggle-select-mode"
        aria-pressed={isSelectMode}
        onClick={() => {
          setIsSelectMode((v) => !v);
          setSelectedSaveIds(new Set());
        }}
        className={`px-2 py-0.5 transition-all duration-150 ${
          isSelectMode
            ? "rounded-[16px] bg-[var(--brand)] text-[var(--brand-foreground)]"
            : "rounded-[8px] text-muted-foreground hover:text-foreground"
        }`}
      >
        {isSelectMode ? "Done" : "Select"}
      </button>
    </div>
  );

  return (
    <CurioAppShell
      lists={lists}
      activeListSlug={activeListSlug}
      isPlacesBoard={supportsMapToggle(activeListSlug, isPlacesDescendant)}
      isMapViewActive={layoutEngine === "map"}
      onSelectList={selectBoardOrRedirect}
      onToggleWishlist={() => {
        setActiveListSlug(null);
        setWishOnly(true);
      }}
      onSelectSave={(saveId) => {
        setLightboxHopHistory([]);
        void handleSelectExistingSave(saveId);
      }}
      onCreateBoard={() => {
        setEditingBoard(null);
        setCreateListParentId(activeListDetails?.list.id || null);
        setIsCreateListOpen(true);
      }}
      onSyncAll={() => void triggerAllSourcesSync()}
      onToggleMapView={
        activeListSlug && supportsMapToggle(activeListSlug, isPlacesDescendant)
          ? () =>
              handleMapViewChange(
                activeListSlug,
                (mapViewByBoard[activeListSlug] ?? "cards") === "map" ? "cards" : "map"
              )
          : undefined
      }
      onOpenExhibition={
        exhibitionItems.length > 0 ? () => setIsExhibitionOpen(true) : undefined
      }
      onOpenSettings={() => router.push("/settings")}
    >
    <PullToRefresh
      disabled={Boolean(selectedCard) || Boolean(openBookView) || Boolean(openFilmView) || isImporterOpen || isPairingOpen || isCreateListOpen || isTypeBuilderOpen || isAuthOpen || isOnboardingOpen || isLogBookOpen || isGoodreadsSyncOpen || isLogFilmOpen || isLetterboxdSyncOpen || isFilmAffinitySyncOpen || isInstagramSyncOpen}
      onRefresh={() =>
        Promise.all([
          fetchItems({ reset: true, wishlist: wishOnly }),
          fetchLists(),
          refreshActiveBoard(),
          triggerClosetSync(false),
          triggerPurchaseHubSync(false),
          triggerChefSync(false),
          triggerBackgroundFeedSyncIfStale(false),
        ])
      }
    >
    <div className="min-h-screen bg-background text-foreground pb-[max(2rem,env(safe-area-inset-bottom))]">
      <CurioCommandStage
        room="home"
        mode={stageMode}
        onModeChange={setStageMode}
        searchQuery={stageSearchQuery}
        onSearchQueryChange={setStageSearchQuery}
        searchFilters={stageSearchFilters}
        onSearchFiltersChange={setStageSearchFilters}
        facetCounts={vaultFacetCounts}
        portalCounts={portalCounts}
        activePortalId={activePortalId}
        onSelectPortal={(portal: ExperiencePortalSpec) => {
          if (portal.id === "places") {
            setWishOnly(false);
            setActiveListSlug("places");
            handleMapViewChange("places", "map");
            setStageMode("browse");
            return true;
          }
          if (portal.id === "m-said") {
            setWishOnly(false);
            setActiveListSlug("m-said");
            setStageMode("browse");
            return true;
          }
          return false;
        }}
        activeBoardContext={activeBoardContext}
        activeBoardCount={activeBoardRolledUpCount}
        mobileBoardLabel={
          activeListDetails
            ? activeListDetails.list.title
            : wishOnly
            ? "Wishlist"
            : "Curio"
        }
        mobileBoardCount={
          activeListSlug
            ? activeBoardRolledUpCount
            : wishOnly
            ? displayedWishlistCount
            : vaultFacetCounts?.total ?? displayedTotalSaves
        }
        onOpenMobileDirectory={() => setIsMobileBoardIndexOpen(true)}
        searchResultCount={
          isVaultSearchActive ? stageSearchTotal : vaultFacetCounts?.total ?? null
        }
        isSearching={isStageSearching}
        showCloset={showCloset}
        onToggleCloset={handleToggleCloset}
        closetCount={closetCount}
        showMyStuff={showMyStuff}
        onToggleMyStuff={handleToggleMyStuff}
        myStuffCount={myStuffCount}
        showWearLogs={showWearLogs}
        onToggleWearLogs={handleToggleWearLogs}
        wearLogCount={wearLogCount}
        onSelectExistingSave={handleSelectExistingSave}
        onOpenPlacesMap={() => {
          setStageMode("browse");
          setWishOnly(false);
          setActiveListSlug("places");
          handleMapViewChange("places", "map");
        }}
        onItemCaptured={({ response }) => {
          handleCaptured(response);
          if (!response || !("save" in response)) {
            void fetchItems({ reset: true, wishlist: wishOnly });
            void fetchLists();
            if (activeListSlug) void refreshActiveBoard(activeListSlug);
          }
        }}
        trailingActionsSlot={
          <div className="flex items-center gap-1.5 shrink-0">
            <PwaInstallAction appName="Curio" compact />
            <button
              type="button"
              onClick={() => setIsMobileFilterOpen(true)}
              aria-label="Filter & Tools"
              className="md:hidden p-2 rounded-[12px] bg-secondary text-muted-foreground hover:text-foreground"
            >
              <SlidersHorizontal className="w-4 h-4" aria-hidden="true" />
            </button>
            <div className="hidden md:flex items-center gap-1.5">
              <button
                type="button"
                data-testid="mcp-vault-trigger"
                onClick={() => setIsMcpSheetOpen(true)}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-[12px] text-xs font-mono bg-[var(--mcp-scope-soft)] text-[var(--mcp-scope)] tabular-nums"
                title="Configure Modular MCP Agent Access Scopes"
              >
                <Lock className="w-3 h-3" aria-hidden="true" />
                <span>MCP · {MCP_DOMAIN_DEFS.filter((d) => mcpScopes[d.id]).length}</span>
              </button>
              <UserNav
                user={user}
                onOpenAuth={(tab = "login") => {
                  setAuthTab(tab);
                  setIsAuthOpen(true);
                }}
                onOpenOnboarding={() => setIsOnboardingOpen(true)}
                onOpenImporter={() => setIsImporterOpen(true)}
                onLogout={async () => {
                  await apiFetch("/api/v1/auth/logout", { method: "POST" });
                  if (typeof window !== "undefined") {
                    localStorage.removeItem("curio_token");
                  }
                  setUser(null);
                  setItems([]);
                  setLists([]);
                }}
              />
            </div>
          </div>
        }
        browseRow2Slot={
          <ListTabsBar
            inlineInStage
            lists={lists}
            activeListSlug={activeListSlug}
            totalAllSavesCount={vaultFacetCounts?.total ?? displayedTotalSaves}
            onSelectList={selectBoardOrRedirect}
            wishlistActive={wishOnly}
            wishlistCount={displayedWishlistCount}
            onToggleWishlist={() => {
              setActiveListSlug(null);
              setWishOnly((v) => !v);
            }}
            onCreateListClick={() => {
              setEditingBoard(null);
              setCreateListParentId(activeListDetails?.list.id || null);
              setIsCreateListOpen(true);
            }}
            trailingControls={row2TrailingControls}
          />
        }
      />

      <main className="py-5 sm:py-7 px-4 sm:px-6 lg:px-8 pl-[max(1rem,env(safe-area-inset-left))] pr-[max(1rem,env(safe-area-inset-right))]">
        {/* Mobile M said view switches + Voice Capture CTA (<768px) */}
        {activeListSlug === "m-said" && !isVaultSearchActive && (
          <div className="md:hidden max-w-6xl mx-auto mb-4 flex items-center justify-between gap-2 overflow-x-auto whitespace-nowrap no-scrollbar">
            <div className="asp-connected-group">
              {(
                [
                  { id: "moleskine", label: "Moleskine" },
                  { id: "carousel", label: "Deck" },
                  { id: "timeline", label: "Timeline" },
                  { id: "grid", label: "Grid" },
                ] as const
              ).map((v) => {
                const active = mSaidViewMode === v.id;
                return (
                  <button
                    key={v.id}
                    type="button"
                    onClick={() => setAndPersistMSaidView(v.id)}
                    className={`asp-connected-btn${active ? " active" : ""}`}
                  >
                    {v.label}
                  </button>
                );
              })}
            </div>
            <Link
              href="/m-said/capture"
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-[12px] bg-[var(--brand)] text-[var(--brand-foreground)] text-xs font-mono shrink-0"
            >
              <span>Voice Capture →</span>
            </Link>
          </div>
        )}

      {/* Optional Onboarding / Bring in your collections Banner */}
      {user && !user.onboardingCompleted && !dismissedOnboarding && (
        <div className="max-w-6xl mx-auto mb-6 p-4 rounded-xl bg-card flex flex-col sm:flex-row items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-lg bg-[var(--brand-soft)] flex items-center justify-center shrink-0">
              <Sparkles className="w-4 h-4 text-[var(--brand)]" />
            </div>
            <div>
              <h3 className="text-xs font-semibold text-foreground">
                Bring in your collections
              </h3>
              <p className="text-xs text-muted-foreground">
                Seed your taste graph with starter boards or import from Letterboxd, Goodreads, and bookmarks.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setIsOnboardingOpen(true)}
              className="px-3.5 py-1.5 rounded-[12px] bg-[var(--brand)] text-[var(--brand-foreground)] text-xs font-mono hover:opacity-90 transition-opacity cursor-pointer"
            >
              Get Started →
            </button>
            <button
              type="button"
              onClick={handleDismissBringCollections}
              className="p-1.5 rounded-lg text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
              title="Dismiss"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      <div className="max-w-6xl mx-auto">
        {isVaultSearchActive ? (
          <section data-testid="vault-hydrated-search-results" className="space-y-4">
            {isStageSearching && stageSearchCards.length === 0 ? (
              <div className="py-16 text-center text-xs font-mono text-muted-foreground">
                Searching full archive...
              </div>
            ) : stageSearchCards.length === 0 ? (
              <div className="py-16 px-6 rounded-2xl bg-card text-center space-y-3">
                <p className="text-sm font-medium text-foreground">
                  No matching items in the selected scope.
                </p>
                <p className="text-xs text-muted-foreground">
                  Switch scope to All or reset active facets in the search rail above.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setStageSearchQuery("");
                    setStageSearchFilters(DEFAULT_CURIO_SEARCH_FILTERS);
                  }}
                  className="px-3.5 py-1.5 rounded-[12px] bg-[var(--brand)] text-[var(--brand-foreground)] text-xs font-mono"
                >
                  Reset Search &amp; Facets
                </button>
              </div>
            ) : (
              <MasonryLayout items={stageSearchCards} renderItem={renderFeedCard} />
            )}
          </section>
        ) : activeListSlug !== null ? (
          <div>
            {/* Level B: Sub-Boards Bar + Board Controls + 3-State Exposure Cue */}
            {(() => {
              const activeRootBoard =
                resolveRootBoardForSlug(lists, activeListSlug) ||
                (activeListDetails ? { ...activeListDetails.list, itemCount: activeListDetails.itemCount } : null);
              const rootSubBoards = activeRootBoard
                ? lists.filter((l) => l.parentId === activeRootBoard.id)
                : [];
              const boardMcpDomain = resolveBoardMcpDomain(activeListSlug);
              const isBoardMcpExposed = Boolean(boardMcpDomain && mcpScopes[boardMcpDomain]);
              const mediaMode: MediaPreferredLayout =
                mediaViewByBoard[activeListSlug] === "grid" ? "grid" : "stage";
              const activeWishText =
                activeListSlug === "books"
                  ? "Want to read"
                  : activeListSlug === "films"
                  ? "Want to watch"
                  : activeListSlug === "music"
                  ? "Want to listen"
                  : isRecipesDescendant
                  ? "Want to cook"
                  : isPlacesDescendant || activeListSlug === "instagram-places"
                  ? "Want to visit"
                  : wishLabel(activeBoardContext?.typePathPrefix, activeBoardContext?.coreType);

              const hasMenuActions = Boolean(activeListDetails);
              const boardRightActions = activeListDetails ? (
                <div className="hidden md:flex items-center gap-1.5 relative">
                  {boardMcpDomain && (
                    <button
                      type="button"
                      data-testid="level-b-mcp-toggle"
                      aria-pressed={isBoardMcpExposed}
                      disabled={isSavingMcp}
                      onClick={() =>
                        void handleToggleMcpDomain(boardMcpDomain, !isBoardMcpExposed)
                      }
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-mono border transition-colors cursor-pointer disabled:opacity-50 ${
                        isBoardMcpExposed
                          ? "border-[var(--mcp-scope)]/45 bg-[var(--mcp-scope-soft)] text-[var(--mcp-scope)] hover:border-[var(--mcp-scope)]/70"
                          : "border-border bg-card text-muted-foreground hover:text-foreground"
                      }`}
                      title={
                        isBoardMcpExposed
                          ? "Agents can read this domain — click to lock"
                          : "Agents cannot read this domain — click to scope"
                      }
                    >
                      <span
                        className={`w-1.5 h-1.5 rounded-full ${
                          isBoardMcpExposed ? "bg-[var(--mcp-scope)]" : "bg-muted-foreground/40"
                        }`}
                        aria-hidden="true"
                      />
                      <span>{isBoardMcpExposed ? "MCP · Scoped" : "MCP · Locked"}</span>
                    </button>
                  )}

                  {activeListSlug === "books" && (
                    <>
                      <button
                        type="button"
                        onClick={() => setIsLogBookOpen(true)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-mono bg-[var(--brand)] text-[var(--brand-foreground)] hover:opacity-90 transition-opacity cursor-pointer"
                      >
                        <Plus className="w-3 h-3" />
                        <span>Log Read Book</span>
                      </button>
                      <a
                        href="/curio/library"
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-mono border border-border bg-card text-foreground hover:border-[var(--brand)]/50 transition-colors"
                      >
                        <span>Open Library →</span>
                      </a>
                    </>
                  )}

                  {activeListSlug === "films" && (
                    <>
                      <button
                        type="button"
                        onClick={() => setIsLogFilmOpen(true)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-mono bg-[var(--brand)] text-[var(--brand-foreground)] hover:opacity-90 transition-opacity cursor-pointer"
                      >
                        <Plus className="w-3 h-3" />
                        <span>Log Film</span>
                      </button>
                      <a
                        href="/curio/cinema"
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-mono border border-border bg-card text-foreground hover:border-[var(--brand)]/50 transition-colors"
                      >
                        <span>Open Cinema →</span>
                      </a>
                    </>
                  )}

                  {(activeListSlug === "music" || activeListSlug === "music-digest") && (
                    <a
                      href="/curio/music"
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-mono border border-border bg-card text-foreground hover:border-[var(--brand)]/50 transition-colors"
                    >
                      <span>Music Digest →</span>
                    </a>
                  )}

                  {(activeListSlug === "cellar" || activeListSlug === "wine-cellar") && (
                    <a
                      href="/curio/cellar"
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-mono border border-border bg-card text-foreground hover:border-[var(--brand)]/50 transition-colors"
                    >
                      <span>Open Cellar →</span>
                    </a>
                  )}

                  {activeListSlug === "art" && (
                    <a
                      href="/curio/art"
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-mono border border-border bg-card text-foreground hover:border-[var(--brand)]/50 transition-colors"
                    >
                      <span>Open Art Gallery →</span>
                    </a>
                  )}

                  {activeListSlug === "m-said" && (
                    <>
                      <div className="inline-flex items-center p-0.5 rounded-full border border-border bg-secondary">
                        <button
                          type="button"
                          onClick={() => setAndPersistMSaidView("moleskine")}
                          className={`px-2.5 py-0.5 rounded-full text-xs font-mono cursor-pointer transition-colors ${
                            mSaidViewMode === "moleskine"
                              ? "bg-primary text-primary-foreground"
                              : "text-muted-foreground hover:text-foreground"
                          }`}
                        >
                          Moleskine
                        </button>
                        <button
                          type="button"
                          onClick={() => setAndPersistMSaidView("carousel")}
                          className={`px-2.5 py-0.5 rounded-full text-xs font-mono cursor-pointer transition-colors ${
                            mSaidViewMode === "carousel"
                              ? "bg-primary text-primary-foreground"
                              : "text-muted-foreground hover:text-foreground"
                          }`}
                        >
                          Deck
                        </button>
                        <button
                          type="button"
                          onClick={() => setAndPersistMSaidView("timeline")}
                          className={`px-2.5 py-0.5 rounded-full text-xs font-mono cursor-pointer transition-colors ${
                            mSaidViewMode === "timeline"
                              ? "bg-primary text-primary-foreground"
                              : "text-muted-foreground hover:text-foreground"
                          }`}
                        >
                          Timeline
                        </button>
                        <button
                          type="button"
                          onClick={() => setAndPersistMSaidView("grid")}
                          className={`px-2.5 py-0.5 rounded-full text-xs font-mono cursor-pointer transition-colors ${
                            mSaidViewMode === "grid"
                              ? "bg-primary text-primary-foreground"
                              : "text-muted-foreground hover:text-foreground"
                          }`}
                        >
                          Grid
                        </button>
                      </div>
                      <a
                        href="/curio/m-said/capture"
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-mono border border-border bg-card text-foreground hover:border-[var(--brand)]/50 transition-colors"
                      >
                        <span>Voice Capture →</span>
                      </a>
                    </>
                  )}

                  {activeListSlug !== "m-said" && (
                    <button
                      type="button"
                      data-testid="share-board-btn"
                      onClick={() => {
                        const leadHero =
                          activeListDetails.sections
                            ?.flatMap((sec) => sec.items)
                            .find(
                              (it) =>
                                !it.save.isPrivateMemo &&
                                Boolean(it.entity?.heroImageUrl)
                            )?.entity?.heroImageUrl || null;
                        setShareTarget({
                          app: "curio_board",
                          ref: activeListDetails.list.slug,
                          title: activeListDetails.list.title,
                          subtitle:
                            typeof activeBoardRolledUpCount === "number"
                              ? `${activeBoardRolledUpCount} curated items`
                              : null,
                          kicker: "CURATED BOARD",
                          summary: activeListDetails.list.description || null,
                          imageUrl: leadHero,
                        });
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-mono bg-card border border-border hover:text-foreground text-muted-foreground transition-colors cursor-pointer"
                    >
                      <Share2 className="w-3 h-3" aria-hidden="true" />
                      <span>Share</span>
                    </button>
                  )}

                  {hasMenuActions && (
                    <div className="relative">
                      <button
                        type="button"
                        aria-expanded={showBoardActionsMenu}
                        onClick={() => setShowBoardActionsMenu((v) => !v)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-mono bg-card border border-border hover:text-foreground text-muted-foreground transition-colors cursor-pointer"
                      >
                        <SlidersHorizontal className="w-3 h-3" aria-hidden="true" />
                        <span>Tools</span>
                      </button>

                      {showBoardActionsMenu && (
                        <div className="absolute right-0 top-full mt-1.5 z-40 w-56 rounded-xl bg-popover border border-border p-1.5 flex flex-col gap-0.5 text-left text-xs font-mono">
                          {(activeListSlug === "closet" ||
                            activeListSlug === "wardrobe" ||
                            activeListSlug === "outfits" ||
                            Boolean(activeListDetails.ancestors?.some((a) => a.slug === "closet"))) && (
                            <>
                              <button
                                type="button"
                                onClick={() => {
                                  setShowBoardActionsMenu(false);
                                  void triggerClosetSync(true);
                                }}
                                disabled={isSyncingCloset}
                                className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg hover:bg-muted text-foreground transition-colors cursor-pointer disabled:opacity-50"
                              >
                                <RefreshCw className={`w-3 h-3 text-[var(--brand)] ${isSyncingCloset ? "animate-spin" : ""}`} />
                                <span>{isSyncingCloset ? "Syncing Closet..." : "Sync Closet"}</span>
                              </button>
                              <a
                                href={`/closet/#${activeListSlug === "outfits" ? "outfits" : "closet"}`}
                                target="_blank"
                                rel="noreferrer"
                                onClick={() => setShowBoardActionsMenu(false)}
                                className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg hover:bg-muted text-foreground transition-colors"
                              >
                                <span>Open Closet</span>
                                <span className="text-muted-foreground">↗</span>
                              </a>
                            </>
                          )}

                          {activeListSlug === "books" && (
                            <>
                              {booksBoardData && (booksBoardData.duplicateCount > 0 || booksBoardData.hygieneIssueCount > 0) && (
                                <button
                                  type="button"
                                  data-testid="fix-book-duplicates-btn"
                                  disabled={isDedupingBooks}
                                  onClick={async () => {
                                    setShowBoardActionsMenu(false);
                                    setIsDedupingBooks(true);
                                    setBooksBannerMsg(null);
                                    try {
                                      const res = await apiFetch("/api/v1/library/deduplicate", {
                                        method: "POST",
                                        headers: { "Content-Type": "application/json" },
                                        body: JSON.stringify({}),
                                      });
                                      const d = await res.json().catch(() => ({}));
                                      if (res.ok) {
                                        const parts: string[] = [];
                                        if (d.mergedSavesRemoved > 0) {
                                          parts.push(`merged ${d.mergedSavesRemoved} duplicates`);
                                        }
                                        if (d.cleanedNotesCount > 0) {
                                          parts.push(`cleaned ${d.cleanedNotesCount} Goodreads notes/tags`);
                                        }
                                        if (d.reclassifiedReferenceCount > 0) {
                                          parts.push(`moved ${d.reclassifiedReferenceCount} travel/study books to My Stuff`);
                                        }
                                        setBooksBannerMsg(
                                          parts.length > 0
                                            ? `Library cleaned: ${parts.join(", ")}.`
                                            : "Library is already clean."
                                        );
                                        await Promise.all([
                                          fetchItems({ reset: true }),
                                          fetchLists(),
                                          refreshActiveBoard("books"),
                                        ]);
                                      }
                                    } finally {
                                      setIsDedupingBooks(false);
                                    }
                                  }}
                                  className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg hover:bg-muted text-foreground transition-colors cursor-pointer disabled:opacity-50"
                                >
                                  {isDedupingBooks && <Loader2 className="w-3 h-3 animate-spin" />}
                                  <span>
                                    Clean &amp; Dedupe ({booksBoardData.duplicateCount + booksBoardData.hygieneIssueCount})
                                  </span>
                                </button>
                              )}
                              {booksBoardData && booksBoardData.missingMetadataCount > 0 && (
                                <button
                                  type="button"
                                  disabled={isEnrichingBooks}
                                  onClick={async () => {
                                    setShowBoardActionsMenu(false);
                                    setIsEnrichingBooks(true);
                                    setBooksBannerMsg(null);
                                    try {
                                      const res = await apiFetch("/api/v1/library/enrich", { method: "POST" });
                                      const d = await res.json().catch(() => ({}));
                                      if (res.ok) {
                                        setBooksBannerMsg(
                                          `Enriched ${d.enrichedCount ?? 0} of ${d.totalChecked ?? 0} books with covers, authors, and summaries.`
                                        );
                                        await Promise.all([
                                          fetchItems({ reset: true }),
                                          refreshActiveBoard("books"),
                                        ]);
                                      }
                                    } finally {
                                      setIsEnrichingBooks(false);
                                    }
                                  }}
                                  className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg hover:bg-muted text-foreground transition-colors cursor-pointer disabled:opacity-50"
                                >
                                  {isEnrichingBooks ? (
                                    <Loader2 className="w-3 h-3 animate-spin" />
                                  ) : (
                                    <Sparkles className="w-3 h-3 text-[var(--brand)]" />
                                  )}
                                  <span>Enrich Covers ({booksBoardData.missingMetadataCount})</span>
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => {
                                  setShowBoardActionsMenu(false);
                                  apiFetch("/api/v1/library/goodreads-sync")
                                    .then((r) => (r.ok ? r.json() : null))
                                    .then((d) => {
                                      if (d) setGoodreadsStatus(d);
                                    })
                                    .catch(() => {});
                                  setIsGoodreadsSyncOpen(true);
                                }}
                                className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg hover:bg-muted text-foreground transition-colors cursor-pointer"
                              >
                                <RefreshCw className="w-3 h-3 text-[var(--brand)]" />
                                <span>Sync Goodreads</span>
                              </button>
                            </>
                          )}

                          {activeListSlug === "films" && (
                            <>
                              {filmsBoardData && filmsBoardData.missingFilmMetadataCount > 0 && (
                                <button
                                  type="button"
                                  disabled={isEnrichingFilms}
                                  onClick={async () => {
                                    setShowBoardActionsMenu(false);
                                    setIsEnrichingFilms(true);
                                    setFilmsBannerMsg(null);
                                    try {
                                      const res = await apiFetch("/api/v1/cinema/enrich", { method: "POST" });
                                      const d = await res.json().catch(() => ({}));
                                      if (res.ok) {
                                        setFilmsBannerMsg(
                                          `Enriched ${d.enrichedCount ?? 0} of ${d.totalChecked ?? 0} films with directors, genres, and posters.`
                                        );
                                        await Promise.all([
                                          fetchItems({ reset: true }),
                                          fetchLists(),
                                          refreshActiveBoard("films"),
                                        ]);
                                      }
                                    } finally {
                                      setIsEnrichingFilms(false);
                                    }
                                  }}
                                  className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg hover:bg-muted text-foreground transition-colors cursor-pointer disabled:opacity-50"
                                >
                                  {isEnrichingFilms ? (
                                    <Loader2 className="w-3 h-3 animate-spin" />
                                  ) : (
                                    <Sparkles className="w-3 h-3 text-[var(--brand)]" />
                                  )}
                                  <span>Enrich Films ({filmsBoardData.missingFilmMetadataCount})</span>
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => {
                                  setShowBoardActionsMenu(false);
                                  apiFetch("/api/v1/cinema/letterboxd-sync")
                                    .then((r) => (r.ok ? r.json() : null))
                                    .then((d) => {
                                      if (d) setLetterboxdStatus(d);
                                    })
                                    .catch(() => {});
                                  setIsLetterboxdSyncOpen(true);
                                }}
                                className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg hover:bg-muted text-foreground transition-colors cursor-pointer"
                              >
                                <RefreshCw className="w-3 h-3 text-[var(--brand)]" />
                                <span>Sync Letterboxd</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setShowBoardActionsMenu(false);
                                  apiFetch("/api/v1/cinema/filmaffinity-sync")
                                    .then((r) => (r.ok ? r.json() : null))
                                    .then((d) => {
                                      if (d) setFilmaffinityStatus(d);
                                    })
                                    .catch(() => {});
                                  setIsFilmAffinitySyncOpen(true);
                                }}
                                className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg hover:bg-muted text-foreground transition-colors cursor-pointer"
                              >
                                <Film className="w-3 h-3 text-[var(--brand)]" />
                                <span>Sync FilmAffinity</span>
                              </button>
                            </>
                          )}

                          {activeListSlug === "music" && (
                            <button
                              type="button"
                              data-testid="enrich-music-btn"
                              disabled={isEnrichingMusic}
                              onClick={() => void handleEnrichMusic()}
                              className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg hover:bg-muted text-foreground transition-colors cursor-pointer disabled:opacity-50"
                            >
                              {isEnrichingMusic ? (
                                <Loader2 className="w-3 h-3 animate-spin" />
                              ) : (
                                <Sparkles className="w-3 h-3 text-[var(--brand)]" />
                              )}
                              <span>{isEnrichingMusic ? "Enriching Music..." : "Enrich Covers & Metadata"}</span>
                            </button>
                          )}

                          {isMyStuffDescendant && (
                            <>
                              <button
                                type="button"
                                data-testid="sync-purchase-hub-btn"
                                onClick={() => {
                                  setShowBoardActionsMenu(false);
                                  void triggerPurchaseHubSync(true);
                                }}
                                disabled={isSyncingPurchaseHub}
                                className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg hover:bg-muted text-foreground transition-colors cursor-pointer disabled:opacity-50"
                              >
                                <RefreshCw className={`w-3 h-3 text-[var(--brand)] ${isSyncingPurchaseHub ? "animate-spin" : ""}`} />
                                <span>{isSyncingPurchaseHub ? "Syncing My Stuff..." : "Sync My Stuff"}</span>
                              </button>
                              <a
                                href="/my-stuff/"
                                target="_blank"
                                rel="noreferrer"
                                onClick={() => setShowBoardActionsMenu(false)}
                                className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg hover:bg-muted text-foreground transition-colors"
                              >
                                <span>Open Purchase Hub</span>
                                <span className="text-muted-foreground">↗</span>
                              </a>
                            </>
                          )}

                          {isRecipesDescendant && (
                            <>
                              <button
                                type="button"
                                data-testid="sync-chef-btn"
                                onClick={() => {
                                  setShowBoardActionsMenu(false);
                                  void triggerChefSync(true);
                                }}
                                disabled={isSyncingChef}
                                className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg hover:bg-muted text-foreground transition-colors cursor-pointer disabled:opacity-50"
                              >
                                <RefreshCw className={`w-3 h-3 text-[var(--brand)] ${isSyncingChef ? "animate-spin" : ""}`} />
                                <span>{isSyncingChef ? "Syncing Chef..." : "Sync Chef"}</span>
                              </button>
                              <a
                                href="/chef/"
                                target="_blank"
                                rel="noreferrer"
                                onClick={() => setShowBoardActionsMenu(false)}
                                className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg hover:bg-muted text-foreground transition-colors"
                              >
                                <span>Open Chef</span>
                                <span className="text-muted-foreground">↗</span>
                              </a>
                            </>
                          )}

                          {isInstagramDescendant && (
                            <>
                              <button
                                type="button"
                                data-testid="organize-instagram-topics-btn"
                                disabled={isOrganizingIg}
                                onClick={async () => {
                                  setShowBoardActionsMenu(false);
                                  setIsOrganizingIg(true);
                                  try {
                                    const res = await apiFetch("/api/v1/sync/instagram/organize", {
                                      method: "POST",
                                    });
                                    if (res.ok) {
                                      await Promise.all([
                                        fetchLists(true),
                                        refreshActiveBoard(activeListSlug),
                                      ]);
                                    }
                                  } finally {
                                    setIsOrganizingIg(false);
                                  }
                                }}
                                className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg hover:bg-muted text-foreground transition-colors cursor-pointer disabled:opacity-50"
                              >
                                <Sparkles className={`w-3 h-3 text-[var(--brand)] ${isOrganizingIg ? "animate-pulse" : ""}`} />
                                <span>{isOrganizingIg ? "Organizing Topics..." : "Organize by Topic"}</span>
                              </button>
                              <button
                                type="button"
                                data-testid="sync-instagram-btn"
                                onClick={() => {
                                  setShowBoardActionsMenu(false);
                                  apiFetch("/api/v1/sync/instagram")
                                    .then((r) => (r.ok ? r.json() : null))
                                    .then((d) => {
                                      if (d) setInstagramStatus(d);
                                    })
                                    .catch(() => {});
                                  setIsInstagramSyncOpen(true);
                                }}
                                className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg hover:bg-muted text-foreground transition-colors cursor-pointer"
                              >
                                <RefreshCw className="w-3 h-3 text-[var(--brand)]" />
                                <span>Sync Instagram</span>
                                {(instagramStatus?.authStatus === "expired" ||
                                  instagramStatus?.authStatus === "challenge") && (
                                  <span className="w-2 h-2 rounded-full bg-amber-500 ml-auto" title="Session refresh needed" />
                                )}
                              </button>
                            </>
                          )}

                          {isPlacesDescendant && (
                            <button
                              type="button"
                              data-testid="geocode-places-btn"
                              disabled={isGeocodingPlaces}
                              onClick={async () => {
                                setShowBoardActionsMenu(false);
                                setIsGeocodingPlaces(true);
                                try {
                                  const res = await apiFetch("/api/v1/places/geocode", {
                                    method: "POST",
                                    headers: { "Content-Type": "application/json" },
                                    body: JSON.stringify({ limit: 15 }),
                                  });
                                  if (res.ok) {
                                    await Promise.all([
                                      fetchItems({ reset: true }),
                                      refreshActiveBoard(activeListSlug),
                                    ]);
                                  }
                                } finally {
                                  setIsGeocodingPlaces(false);
                                }
                              }}
                              className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg hover:bg-muted text-foreground transition-colors cursor-pointer disabled:opacity-50"
                            >
                              <Sparkles
                                className={`w-3 h-3 text-[var(--brand)] ${
                                  isGeocodingPlaces ? "animate-pulse" : ""
                                }`}
                              />
                              <span>
                                {isGeocodingPlaces ? "Geocoding Places..." : "Geocode Missing Places"}
                              </span>
                            </button>
                          )}

                          <div className="my-1 border-t border-border" />

                          <button
                            type="button"
                            onClick={() => {
                              setShowBoardActionsMenu(false);
                              setEditingBoard(activeListDetails.list);
                              setIsCreateListOpen(true);
                            }}
                            className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg hover:bg-muted text-foreground transition-colors cursor-pointer"
                          >
                            <Pencil className="w-3 h-3 text-muted-foreground" />
                            <span>Edit Board</span>
                          </button>

                          {activeListDetails.list.visibility === "PUBLIC" && (
                            <a
                              href={getApiUrl(`/list/${activeListDetails.list.slug}`)}
                              target="_blank"
                              rel="noreferrer"
                              onClick={() => setShowBoardActionsMenu(false)}
                              className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg hover:bg-muted text-foreground transition-colors"
                            >
                              <span>View Public Board</span>
                              <span className="text-muted-foreground">↗</span>
                            </a>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              ) : null;

              return (
                <>
                  {activeRootBoard && (
                    <div className={rootSubBoards.length > 0 ? "" : "hidden md:block"}>
                      <SubBoardsBar
                        rootBoard={activeRootBoard}
                        subBoards={rootSubBoards}
                        activeListSlug={activeListSlug}
                        isPublic={activeListDetails?.list.visibility === "PUBLIC"}
                        onSelectList={(slug) => {
                          setWishOnly(false);
                          setActiveListSlug(slug);
                        }}
                        onAddSubBoard={() => {
                          setEditingBoard(null);
                          setCreateListParentId(activeListDetails?.list.id || activeRootBoard.id);
                          setIsCreateListOpen(true);
                        }}
                        rightActions={boardRightActions}
                      />
                    </div>
                  )}

                  {activeListDetails?.list.description &&
                    !/^Curated collection for /i.test(activeListDetails.list.description) && (
                      <p className="text-xs sm:text-sm font-serif italic text-muted-foreground -mt-1 mb-4 max-w-2xl">
                        {activeListDetails.list.description}
                      </p>
                    )}

                  {/* Level C (Generic & Music Boards): Want-to filter, Search/Sort, Select & View toggle */}
                  {activeListSlug !== "books" && activeListSlug !== "films" && (
                    <div className="flex flex-wrap items-start justify-between gap-2 mb-4">
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          data-testid="toggle-board-wish"
                          aria-pressed={boardWishOnly}
                          onClick={() => setBoardWishOnly((v) => !v)}
                          className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-mono border transition-colors duration-150 cursor-pointer ${
                            boardWishOnly
                              ? "bg-[var(--brand)] text-[var(--brand-foreground)] border-[var(--brand)]"
                              : "bg-card border-border text-muted-foreground hover:text-foreground"
                          }`}
                        >
                          <Heart
                            className={`w-3 h-3 ${boardWishOnly ? "fill-current" : ""}`}
                            aria-hidden="true"
                          />
                          <span>{activeWishText}</span>
                        </button>

                        <button
                          type="button"
                          data-testid="toggle-board-select-mode"
                          aria-pressed={isSelectMode}
                          onClick={() => {
                            setIsSelectMode((v) => !v);
                            setSelectedSaveIds(new Set());
                          }}
                          className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-mono border transition-colors duration-150 cursor-pointer ${
                            isSelectMode
                              ? "bg-[var(--brand)] text-[var(--brand-foreground)] border-[var(--brand)]"
                              : "bg-card border-border text-muted-foreground hover:text-foreground"
                          }`}
                        >
                          <CheckSquare className="w-3 h-3" aria-hidden="true" />
                          <span>{isSelectMode ? "Done" : "Select"}</span>
                        </button>

                        <BoardSearchSortBar
                          query={boardSearchQuery}
                          sortBy={boardSortBy}
                          missingImageOnly={boardMissingImgOnly}
                          missingImageCount={boardMissingImageCount}
                          stance={filterStance}
                          kind={filterKind}
                          tag={filterTag}
                          source={filterSource}
                          facets={boardFilterFacets}
                          onQueryChange={setBoardSearchQuery}
                          onSortChange={setBoardSortBy}
                          onToggleMissingImageOnly={() => setBoardMissingImgOnly((v) => !v)}
                          onStanceChange={setFilterStance}
                          onKindChange={setFilterKind}
                          onTagChange={setFilterTag}
                          onSourceChange={setFilterSource}
                          onReset={resetFacetedFilters}
                        />
                      </div>

                      {supportsMapToggle(activeListSlug, isPlacesDescendant) && (
                        <div
                          data-testid="places-cards-map-toggle"
                          className="inline-flex items-center p-0.5 rounded-full bg-card border border-border text-xs font-mono"
                        >
                          {(["cards", "map"] as const).map((mode) => {
                            const active = (mapViewByBoard[activeListSlug] ?? "cards") === mode;
                            return (
                              <button
                                key={mode}
                                type="button"
                                aria-pressed={active}
                                onClick={() => handleMapViewChange(activeListSlug, mode)}
                                className={`px-3 py-1 rounded-full transition-colors duration-150 cursor-pointer ${
                                  active
                                    ? "bg-[var(--brand)] text-[var(--brand-foreground)]"
                                    : "text-muted-foreground hover:text-foreground"
                                }`}
                              >
                                {mode === "map" ? "Map" : "Cards"}
                              </button>
                            );
                          })}
                        </div>
                      )}

                      {supportsMediaStageToggle(activeListSlug) && (
                        <div
                          data-testid="media-stage-grid-toggle"
                          className="inline-flex items-center p-0.5 rounded-full bg-card border border-border text-xs font-mono"
                        >
                          {(["stage", "grid"] as const).map((mode) => {
                            const active = mediaMode === mode;
                            return (
                              <button
                                key={mode}
                                type="button"
                                aria-pressed={active}
                                onClick={() => handleMediaViewChange(activeListSlug, mode)}
                                className={`px-3 py-1 rounded-full transition-colors duration-150 cursor-pointer ${
                                  active
                                    ? "bg-[var(--brand)] text-[var(--brand-foreground)]"
                                    : "text-muted-foreground hover:text-foreground"
                                }`}
                              >
                                {mode === "stage"
                                  ? activeListSlug === "films"
                                    ? "Poster Wall"
                                    : activeListSlug === "music"
                                    ? "Vinyl Crate"
                                    : activeListSlug === "cellar" || activeListSlug === "wine-cellar"
                                    ? "3D Rack"
                                    : "Press Stage"
                                  : "2D Grid"}
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  )}
                </>
              );
            })()}

            {activeListSlug === "music" && musicBannerMsg && (
              <div className="mb-4 flex items-center justify-between gap-2 px-4 py-2 rounded-2xl bg-[var(--brand-soft)] border border-[var(--brand)]/30 text-xs font-mono text-foreground">
                <span>{musicBannerMsg}</span>
                <button
                  type="button"
                  onClick={() => setMusicBannerMsg(null)}
                  className="text-muted-foreground hover:text-foreground cursor-pointer"
                >
                  Dismiss
                </button>
              </div>
            )}

            {/* Books Sub-Board Filter Bar & Telemetry (when on Books board) */}
            {activeListSlug === "books" && booksBoardData && (
              <div className="mb-4 space-y-2.5" data-testid="books-subboard-filters">
                {booksBannerMsg && (
                  <div className="flex items-center justify-between gap-2 px-4 py-2 rounded-2xl bg-[var(--brand-soft)] border border-[var(--brand)]/30 text-xs font-mono text-foreground">
                    <span>{booksBannerMsg}</span>
                    <button
                      type="button"
                      onClick={() => setBooksBannerMsg(null)}
                      className="text-muted-foreground hover:text-foreground cursor-pointer"
                    >
                      Dismiss
                    </button>
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 overflow-x-auto scrollbar-none flex-nowrap min-w-0 flex-1 py-0.5">
                    {(
                      [
                        { id: "ALL", label: "All", count: booksBoardData.stats.total },
                        { id: "FINISHED", label: "Read", count: booksBoardData.stats.finishedCount, icon: CheckCircle2 },
                        {
                          id: "NOT_READ",
                          label: "Not Read",
                          count: Math.max(0, booksBoardData.stats.total - booksBoardData.stats.finishedCount),
                        },
                        { id: "READING", label: "Reading", count: booksBoardData.stats.readingCount, icon: BookOpen },
                        { id: "WANT_TO_READ", label: "Want to Read", count: booksBoardData.stats.wantToReadCount, icon: Clock },
                        { id: "GOODREADS", label: "Goodreads", count: booksBoardData.goodreadsCount },
                        { id: "MY_STUFF", label: "My Stuff", count: booksBoardData.myStuffBookCount, icon: ShoppingBag },
                        ...(booksBoardData.manualCount > 0
                          ? [{ id: "MANUAL" as const, label: "Manual", count: booksBoardData.manualCount }]
                          : []),
                      ] as Array<{
                        id: typeof bookSubFilter;
                        label: string;
                        count: number;
                        icon?: React.ComponentType<{ className?: string }>;
                      }>
                    ).map((f) => {
                      const active = bookSubFilter === f.id;
                      const Icon = f.icon ?? null;
                      return (
                        <button
                          key={f.id}
                          type="button"
                          data-testid={`books-filter-${f.id.toLowerCase()}`}
                          onClick={() => setBookSubFilter(f.id)}
                          className={`shrink-0 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-mono border transition cursor-pointer ${
                            active
                              ? "bg-[var(--brand)] text-[var(--brand-foreground)] border-[var(--brand)]"
                              : "bg-card border-border text-muted-foreground hover:text-foreground hover:border-foreground/30"
                          }`}
                        >
                          {Icon && <Icon className="w-3 h-3" />}
                          <span>{f.label}</span>
                          <span className="opacity-70 tabular-nums">{f.count}</span>
                        </button>
                      );
                    })}
                    {bookAuthorFilter && (
                      <button
                        type="button"
                        onClick={() => setBookAuthorFilter(null)}
                        className="shrink-0 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-mono bg-[var(--brand-soft)] border border-[var(--brand)]/35 text-[var(--brand)] cursor-pointer"
                      >
                        <span>Author: {bookAuthorFilter}</span>
                        <X className="w-3 h-3" />
                      </button>
                    )}
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      aria-expanded={showBoardExtras}
                      onClick={() => setShowBoardExtras((v) => !v)}
                      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-mono border transition cursor-pointer ${
                        showBoardExtras || bookSearchQuery.trim() || bookTagFilter || bookSortBy !== "dateAdded"
                          ? "bg-[var(--brand-soft)] border-[var(--brand)]/40 text-[var(--brand)]"
                          : "bg-card border-border text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      <Search className="w-3 h-3" aria-hidden="true" />
                      <span>Search &amp; Stats</span>
                    </button>

                    <div
                      data-testid="media-stage-grid-toggle"
                      className="inline-flex items-center p-0.5 rounded-full bg-card border border-border text-xs font-mono"
                    >
                      {(["stage", "grid"] as const).map((mode) => {
                        const active = (mediaViewByBoard["books"] ?? "stage") === mode;
                        return (
                          <button
                            key={mode}
                            type="button"
                            aria-pressed={active}
                            onClick={() => handleMediaViewChange("books", mode)}
                            className={`px-2.5 py-1 rounded-full transition-colors duration-150 cursor-pointer ${
                              active
                                ? "bg-[var(--brand)] text-[var(--brand-foreground)]"
                                : "text-muted-foreground hover:text-foreground"
                            }`}
                          >
                            {mode === "stage" ? "Press Stage" : "2D Grid"}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>

                {showBoardExtras && (
                  <div className="space-y-3 pt-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <div className="relative flex-1 sm:flex-initial sm:w-56">
                        <Search className="w-3.5 h-3.5 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
                        <input
                          type="text"
                          value={bookSearchQuery}
                          onChange={(e) => setBookSearchQuery(e.target.value)}
                          placeholder="Search books, authors, notes..."
                          className="w-full pl-8 pr-3 py-1.5 rounded-full border border-border bg-card text-xs text-foreground focus:outline-none focus:border-[var(--brand)] focus:ring-1 focus:ring-[var(--brand)]/25"
                        />
                      </div>
                      <select
                        value={bookSortBy}
                        onChange={(e) => setBookSortBy(e.target.value as BookSortKey)}
                        aria-label="Sort books"
                        className="px-3 py-1.5 rounded-full border border-border bg-card text-xs font-mono text-foreground focus:outline-none focus:border-[var(--brand)]"
                      >
                        <option value="dateAdded">Sort: Date Added</option>
                        <option value="author">Sort: Author (A–Z)</option>
                        <option value="title">Sort: Title (A–Z)</option>
                        <option value="read">Sort: Read Status</option>
                        <option value="dateRead">Sort: Date Read</option>
                        <option value="rating">Sort: Highest Rated</option>
                        <option value="pages">Sort: Page Count</option>
                      </select>
                    </div>

                    {/* Goodreads & Personal Labels Bar */}
                    {booksBoardData.stats.tagCounts.length > 0 && (
                      <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
                        <button
                          type="button"
                          onClick={() => setBookTagFilter(null)}
                          className={`shrink-0 px-2.5 py-1 rounded-full text-xs font-mono border transition cursor-pointer ${
                            bookTagFilter === null
                              ? "bg-[var(--brand)] text-[var(--brand-foreground)] border-[var(--brand)]"
                              : "bg-card border-border text-muted-foreground hover:text-foreground"
                          }`}
                        >
                          All Labels
                        </button>
                        {booksBoardData.stats.tagCounts.map((t) => (
                          <button
                            key={t.tag}
                            type="button"
                            onClick={() =>
                              setBookTagFilter((cur) => (cur === t.tag ? null : t.tag))
                            }
                            className={`shrink-0 inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-mono border transition cursor-pointer ${
                              bookTagFilter?.toLowerCase() === t.tag.toLowerCase()
                                ? "bg-[var(--brand)] text-[var(--brand-foreground)] border-[var(--brand)]"
                                : "bg-card border-border text-muted-foreground hover:text-foreground"
                            }`}
                          >
                            <span>#{t.tag}</span>
                            <span className="opacity-65 tabular-nums">{t.count}</span>
                          </button>
                        ))}
                      </div>
                    )}

                    {/* Compact Flush Reading Metrics Strip */}
                    <div className="grid grid-cols-2 sm:grid-cols-5 border-y border-border divide-y sm:divide-y-0 sm:divide-x divide-border text-left">
                      {[
                        { label: "Volumes", value: booksBoardData.stats.total },
                        { label: "Owned", value: booksBoardData.stats.ownedCount },
                        { label: "Read", value: booksBoardData.stats.finishedCount },
                        { label: "Pages Read", value: booksBoardData.stats.totalPagesRead.toLocaleString() },
                        {
                          label: "Avg Rating",
                          value: booksBoardData.stats.avgRating !== null ? `${booksBoardData.stats.avgRating} ★` : "—",
                        },
                      ].map((m) => (
                        <div key={m.label} className="py-2.5 px-3.5">
                          <div className="font-mono text-xs uppercase tracking-[0.12em] text-muted-foreground">
                            {m.label}
                          </div>
                          <div className="font-mono text-base sm:text-lg tabular-nums font-medium text-foreground">
                            {m.value}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Films Sub-Board Filter Bar & Telemetry (when on Films board) */}
            {activeListSlug === "films" && filmsBoardData && (
              <div className="mb-4 space-y-2.5" data-testid="films-subboard-filters">
                {filmsBannerMsg && (
                  <div className="flex items-center justify-between gap-2 px-4 py-2 rounded-2xl bg-[var(--brand-soft)] border border-[var(--brand)]/30 text-xs font-mono text-foreground">
                    <span>{filmsBannerMsg}</span>
                    <button
                      type="button"
                      onClick={() => setFilmsBannerMsg(null)}
                      className="text-muted-foreground hover:text-foreground cursor-pointer"
                    >
                      Dismiss
                    </button>
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 overflow-x-auto scrollbar-none flex-nowrap min-w-0 flex-1 py-0.5">
                    {(
                      [
                        { id: "ALL", label: "All", count: filmsBoardData.stats.total },
                        { id: "WATCHED", label: "Watched", count: filmsBoardData.stats.watchedCount, icon: CheckCircle2 },
                        { id: "WATCHLIST", label: "Want to Watch", count: filmsBoardData.stats.watchlistCount, icon: Clock },
                        { id: "REWATCH", label: "Rewatches", count: filmsBoardData.rewatchCount, icon: Repeat },
                        { id: "LETTERBOXD", label: "Letterboxd", count: filmsBoardData.letterboxdCount },
                        { id: "FILMAFFINITY", label: "FilmAffinity", count: filmsBoardData.filmaffinityCount },
                        { id: "OWNED", label: "Owned", count: filmsBoardData.stats.ownedCount, icon: ShoppingBag },
                      ] as const
                    ).map((f) => {
                      const active = filmSubFilter === f.id;
                      const Icon = "icon" in f ? f.icon : null;
                      return (
                        <button
                          key={f.id}
                          type="button"
                          data-testid={`films-filter-${f.id.toLowerCase()}`}
                          onClick={() => setFilmSubFilter(f.id)}
                          className={`shrink-0 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-mono border transition cursor-pointer ${
                            active
                              ? "bg-[var(--brand)] text-[var(--brand-foreground)] border-[var(--brand)]"
                              : "bg-card border-border text-muted-foreground hover:text-foreground hover:border-foreground/30"
                          }`}
                        >
                          {Icon && <Icon className="w-3 h-3" />}
                          <span>{f.label}</span>
                          <span className="opacity-70 tabular-nums">{f.count}</span>
                        </button>
                      );
                    })}
                    {filmDirectorFilter && (
                      <button
                        type="button"
                        onClick={() => setFilmDirectorFilter(null)}
                        className="shrink-0 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-mono bg-[var(--brand-soft)] border border-[var(--brand)]/35 text-[var(--brand)] cursor-pointer"
                      >
                        <span>Director: {filmDirectorFilter}</span>
                        <X className="w-3 h-3" />
                      </button>
                    )}
                    {filmGenreFilter && (
                      <button
                        type="button"
                        onClick={() => setFilmGenreFilter(null)}
                        className="shrink-0 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-mono bg-[var(--brand-soft)] border border-[var(--brand)]/35 text-[var(--brand)] cursor-pointer"
                      >
                        <span>Genre: {filmGenreFilter}</span>
                        <X className="w-3 h-3" />
                      </button>
                    )}
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      aria-expanded={showBoardExtras}
                      onClick={() => setShowBoardExtras((v) => !v)}
                      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-mono border transition cursor-pointer ${
                        showBoardExtras || filmSearchQuery.trim() || filmTagFilter || filmSortBy !== "recent"
                          ? "bg-[var(--brand-soft)] border-[var(--brand)]/40 text-[var(--brand)]"
                          : "bg-card border-border text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      <Search className="w-3 h-3" aria-hidden="true" />
                      <span>Search &amp; Stats</span>
                    </button>

                    <div
                      data-testid="media-stage-grid-toggle"
                      className="inline-flex items-center p-0.5 rounded-full bg-card border border-border text-xs font-mono"
                    >
                      {(["stage", "grid"] as const).map((mode) => {
                        const active = (mediaViewByBoard["films"] ?? "stage") === mode;
                        return (
                          <button
                            key={mode}
                            type="button"
                            aria-pressed={active}
                            onClick={() => handleMediaViewChange("films", mode)}
                            className={`px-2.5 py-1 rounded-full transition-colors duration-150 cursor-pointer ${
                              active
                                ? "bg-[var(--brand)] text-[var(--brand-foreground)]"
                                : "text-muted-foreground hover:text-foreground"
                            }`}
                          >
                            {mode === "stage" ? "Poster Wall" : "2D Grid"}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>

                {showBoardExtras && (
                  <div className="space-y-3 pt-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <div className="relative flex-1 sm:flex-initial sm:w-56">
                        <Search className="w-3.5 h-3.5 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
                        <input
                          type="text"
                          value={filmSearchQuery}
                          onChange={(e) => setFilmSearchQuery(e.target.value)}
                          placeholder="Search films, directors, notes..."
                          className="w-full pl-8 pr-3 py-1.5 rounded-full border border-border bg-card text-xs text-foreground focus:outline-none focus:border-[var(--brand)] focus:ring-1 focus:ring-[var(--brand)]/25"
                        />
                      </div>
                      <select
                        value={filmSortBy}
                        onChange={(e) => setFilmSortBy(e.target.value as any)}
                        className="px-3 py-1.5 rounded-full border border-border bg-card text-xs font-mono text-foreground focus:outline-none focus:border-[var(--brand)]"
                      >
                        <option value="recent">Sort: Board Order</option>
                        <option value="dateWatched">Sort: Date Watched</option>
                        <option value="rating">Sort: Highest Rated</option>
                        <option value="title">Sort: Title A–Z</option>
                        <option value="year">Sort: Release Year</option>
                      </select>
                    </div>

                    {filmsBoardData.stats.genreCounts.length > 0 && (
                      <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
                        <button
                          type="button"
                          onClick={() => setFilmGenreFilter(null)}
                          className={`shrink-0 px-2.5 py-1 rounded-full text-xs font-mono border transition cursor-pointer ${
                            filmGenreFilter === null
                              ? "bg-[var(--brand)] text-[var(--brand-foreground)] border-[var(--brand)]"
                              : "bg-card border-border text-muted-foreground hover:text-foreground"
                          }`}
                        >
                          All Genres
                        </button>
                        {filmsBoardData.stats.genreCounts.map((g) => (
                          <button
                            key={g.genre}
                            type="button"
                            onClick={() =>
                              setFilmGenreFilter((cur) => (cur === g.genre ? null : g.genre))
                            }
                            className={`shrink-0 inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-mono border transition cursor-pointer ${
                              filmGenreFilter?.toLowerCase() === g.genre.toLowerCase()
                                ? "bg-[var(--brand)] text-[var(--brand-foreground)] border-[var(--brand)]"
                                : "bg-card border-border text-muted-foreground hover:text-foreground"
                            }`}
                          >
                            <span>{g.genre}</span>
                            <span className="opacity-65 tabular-nums">{g.count}</span>
                          </button>
                        ))}
                      </div>
                    )}

                    {filmsBoardData.stats.tagCounts.length > 0 && (
                      <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
                        <button
                          type="button"
                          onClick={() => setFilmTagFilter(null)}
                          className={`shrink-0 px-2.5 py-1 rounded-full text-xs font-mono border transition cursor-pointer ${
                            filmTagFilter === null
                              ? "bg-[var(--brand)] text-[var(--brand-foreground)] border-[var(--brand)]"
                              : "bg-card border-border text-muted-foreground hover:text-foreground"
                          }`}
                        >
                          All Labels
                        </button>
                        {filmsBoardData.stats.tagCounts.map((t) => (
                          <button
                            key={t.tag}
                            type="button"
                            onClick={() =>
                              setFilmTagFilter((cur) => (cur === t.tag ? null : t.tag))
                            }
                            className={`shrink-0 inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-mono border transition cursor-pointer ${
                              filmTagFilter?.toLowerCase() === t.tag.toLowerCase()
                                ? "bg-[var(--brand)] text-[var(--brand-foreground)] border-[var(--brand)]"
                                : "bg-card border-border text-muted-foreground hover:text-foreground"
                            }`}
                          >
                            <span>#{t.tag}</span>
                            <span className="opacity-65 tabular-nums">{t.count}</span>
                          </button>
                        ))}
                      </div>
                    )}

                    {/* Compact Flush Cinema Metrics Strip */}
                    <div className="grid grid-cols-2 sm:grid-cols-5 border-y border-border divide-y sm:divide-y-0 sm:divide-x divide-border text-left">
                      {[
                        { label: "Films", value: filmsBoardData.stats.total },
                        { label: "Watched", value: filmsBoardData.stats.watchedCount },
                        { label: "Want to Watch", value: filmsBoardData.stats.watchlistCount },
                        { label: "Hours", value: filmsBoardData.stats.totalHoursWatched },
                        {
                          label: "Avg Rating",
                          value: filmsBoardData.stats.avgRating !== null ? `${filmsBoardData.stats.avgRating} ★` : "—",
                        },
                      ].map((m) => (
                        <div key={m.label} className="py-2.5 px-3.5">
                          <div className="font-mono text-xs uppercase tracking-[0.12em] text-muted-foreground">
                            {m.label}
                          </div>
                          <div className="font-mono text-base sm:text-lg tabular-nums font-medium text-foreground">
                            {m.value}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Garment Characteristic Filter Bar (when on Wardrobe board) */}
            {activeListSlug === "wardrobe" && (
              <div className="mb-6 flex flex-wrap items-center gap-3">
                <div className="flex flex-wrap items-center gap-1 p-1 bg-card border border-border rounded-2xl">
                  {GARMENT_CATEGORIES.map((cat) => (
                    <button
                      key={cat.id}
                      onClick={() => setGarmentCategoryFilter(cat.id)}
                      className={`px-3 py-1.5 rounded-xl text-xs font-mono uppercase tracking-wider transition ${
                        garmentCategoryFilter === cat.id
                          ? "bg-[var(--brand)] text-[var(--brand-foreground)] font-bold"
                          : "text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      {cat.label}
                    </button>
                  ))}
                </div>

                <div className="flex flex-wrap items-center gap-1 p-1 bg-card border border-border rounded-2xl">
                  {GARMENT_SEASONS.map((season) => (
                    <button
                      key={season.id}
                      onClick={() => setGarmentSeasonFilter(season.id)}
                      className={`px-3 py-1.5 rounded-xl text-xs font-mono uppercase tracking-wider transition ${
                        garmentSeasonFilter === season.id
                          ? "bg-[var(--brand)] text-[var(--brand-foreground)] font-bold"
                          : "text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      {season.label}
                    </button>
                  ))}
                </div>

                {(garmentCategoryFilter !== "ALL" || garmentSeasonFilter !== "ALL") && (
                  <button
                    onClick={() => {
                      setGarmentCategoryFilter("ALL");
                      setGarmentSeasonFilter("ALL");
                    }}
                    className="text-xs text-neutral-400 hover:text-neutral-700 dark:hover:text-neutral-200 underline underline-offset-4 px-2"
                  >
                    Reset filters
                  </button>
                )}
              </div>
            )}

            {activeListSlug === "m-said" && activeListDetails && (
              <div className="mb-4">
                <QuoteCaptureWidget
                  variant="inline"
                  onCaptured={() => {
                    void refreshActiveBoard("m-said");
                    void fetchLists();
                  }}
                />
              </div>
            )}

            {/* Section Group View */}
            {activeListDetails ? (
              activeListSlug === "m-said" && mSaidViewMode === "moleskine" ? (
                <MoleskineNotebook3D
                  items={displayedBoardSections.flatMap((s) => s.items)}
                  onQuoteSaved={() => {
                    void refreshActiveBoard("m-said");
                    void fetchLists();
                  }}
                  onCardClick={(card) => openCardOrBook(card, "standard")}
                />
              ) : activeListSlug === "m-said" && mSaidViewMode === "carousel" ? (
                <QuoteCarouselView
                  items={displayedBoardSections.flatMap((s) => s.items)}
                  onQuoteSaved={() => {
                    void refreshActiveBoard("m-said");
                    void fetchLists();
                  }}
                  onCardClick={(card) => openCardOrBook(card, "standard")}
                />
              ) : activeListSlug === "m-said" && mSaidViewMode === "timeline" ? (
                <QuoteTimelineView
                  items={displayedBoardSections.flatMap((s) => s.items)}
                  onQuoteSaved={() => {
                    void refreshActiveBoard("m-said");
                    void fetchLists();
                  }}
                  onCardClick={(card) => openCardOrBook(card, "standard")}
                />
              ) : (displayedBoardSections.length > 0 || (activeListDetails.children && activeListDetails.children.length > 0)) ? (
                <SectionGroupView
                  sections={displayedBoardSections}
                  childrenBoards={activeListDetails.children}
                  layout={layoutEngine}
                  density={cardDensity}
                  selectable={isSelectMode}
                  selectedSaveIds={selectedSaveIds}
                  onToggleSelect={toggleSelectedSaveId}
                  activeBoardId={activeListDetails.list.id}
                  activeBoardTitle={activeListDetails.list.title}
                  onStartSelect={handleStartSelectItem}
                  onQuickManaged={handleQuickManagedRefresh}
                  hideSubBoardsFooter={true}
                  hideShelfBuckets={
                    (activeListSlug === "books" ||
                      activeListSlug === "films" ||
                      activeListSlug === "music" ||
                      activeListSlug === "cellar" ||
                      activeListSlug === "wine-cellar") &&
                    !(activeListDetails.children && activeListDetails.children.length > 0)
                  }
                  shelfLabelOverride={
                    activeListSlug === "books" && bookAuthorFilter
                      ? `AUTHOR · ${bookAuthorFilter.toUpperCase()}`
                      : activeListSlug === "books"
                      ? "PERSONAL LIBRARY"
                      : activeListSlug === "music"
                      ? "CURIO VINYL CRATE"
                      : activeListSlug === "cellar" || activeListSlug === "wine-cellar"
                      ? "WINE CELLAR"
                      : undefined
                  }
                  galleryLabelOverride={
                    activeListSlug === "films" && filmDirectorFilter
                      ? `DIRECTOR · ${filmDirectorFilter.toUpperCase()}`
                      : activeListSlug === "films" && filmGenreFilter
                      ? `GENRE · ${filmGenreFilter.toUpperCase()}`
                      : activeListSlug === "films"
                      ? "PERSONAL CINEMA POSTERS"
                      : undefined
                  }
                  onSelectCreator={
                    activeListSlug === "books"
                      ? (creator) => {
                          setBookAuthorFilter(creator);
                          setBookSubFilter("ALL");
                        }
                      : undefined
                  }
                  onSelectDirector={
                    activeListSlug === "films"
                      ? (director) => {
                          setFilmDirectorFilter(director);
                          setFilmSubFilter("ALL");
                        }
                      : undefined
                  }
                  onSelectGenre={
                    activeListSlug === "films"
                      ? (genre) => {
                          setFilmGenreFilter(genre);
                          setFilmSubFilter("ALL");
                        }
                      : undefined
                  }
                  onSelectBoard={(slug) => {
                    setWishOnly(false);
                    setActiveListSlug(slug);
                  }}
                  onAddSubBoard={() => {
                    setEditingBoard(null);
                    setCreateListParentId(activeListDetails.list.id);
                    setIsCreateListOpen(true);
                  }}
                  onConnect={(card) => {
                    setPairingCard(card);
                    setIsPairingOpen(true);
                  }}
                  onSwapped={() => {
                    fetchItems({ reset: true });
                    fetchLists();
                    refreshActiveBoard(activeListSlug);
                  }}
                  onUnlink={(connectionId) => {
                    removeConnectionInPlace(connectionId);
                    fetchItems({ reset: true });
                    fetchLists();
                    refreshActiveBoard(activeListSlug);
                  }}
                  onAddToList={() => {
                    fetchLists();
                    refreshActiveBoard(activeListSlug);
                  }}
                  onCardClick={(card, presentation) => {
                    openCardOrBook(card, presentation);
                  }}
                />
              ) : (
                <div className="text-center py-20 border border-dashed border-border rounded-2xl bg-card/40 p-8">
                  <p className="text-foreground font-medium text-sm mb-1">
                    {activeListSlug === "wardrobe" && (garmentCategoryFilter !== "ALL" || garmentSeasonFilter !== "ALL")
                      ? "No garments match the selected filters."
                      : activeListSlug === "books" && (bookSubFilter !== "ALL" || bookAuthorFilter || bookTagFilter || bookSearchQuery.trim())
                      ? "No books match the selected filters."
                      : activeListSlug === "films" && (filmSubFilter !== "ALL" || filmDirectorFilter || filmGenreFilter || filmTagFilter || filmSearchQuery.trim())
                      ? "No films match the selected filters."
                      : hasActiveFacetFilter || boardWishOnly
                      ? "No items on this board match the active filters."
                      : "This board is currently empty."}
                  </p>
                  <p className="text-neutral-400 text-xs max-w-sm mx-auto mb-4">
                    {activeListSlug === "wardrobe" && (garmentCategoryFilter !== "ALL" || garmentSeasonFilter !== "ALL")
                      ? "Try selecting a different category or season combination."
                      : (activeListSlug === "books" && (bookSubFilter !== "ALL" || bookAuthorFilter || bookTagFilter || bookSearchQuery.trim())) ||
                        (activeListSlug === "films" && (filmSubFilter !== "ALL" || filmDirectorFilter || filmGenreFilter || filmTagFilter || filmSearchQuery.trim())) ||
                        hasActiveFacetFilter ||
                        boardWishOnly
                      ? "Clear or adjust the active filters to view the full board."
                      : "Capture an item above while viewing this board, or click Board on any card."}
                  </p>
                  {(hasActiveFacetFilter || boardWishOnly) &&
                    activeListSlug !== "books" &&
                    activeListSlug !== "films" && (
                      <button
                        type="button"
                        onClick={() => {
                          setBoardWishOnly(false);
                          resetFacetedFilters();
                        }}
                        className="px-4 py-2 rounded-full text-xs font-mono bg-[var(--brand)] text-[var(--brand-foreground)] transition cursor-pointer"
                      >
                        Reset Board Filters
                      </button>
                    )}
                  {activeListSlug === "wardrobe" && (garmentCategoryFilter !== "ALL" || garmentSeasonFilter !== "ALL") && (
                    <button
                      onClick={() => {
                        setGarmentCategoryFilter("ALL");
                        setGarmentSeasonFilter("ALL");
                      }}
                      className="px-4 py-2 rounded-xl text-xs font-semibold bg-neutral-900 dark:bg-neutral-100 text-white dark:text-neutral-950 transition"
                    >
                      Clear Filters
                    </button>
                  )}
                  {activeListSlug === "books" && (bookSubFilter !== "ALL" || bookAuthorFilter || bookTagFilter || bookSearchQuery.trim()) && (
                    <button
                      onClick={() => {
                        setBookSubFilter("ALL");
                        setBookAuthorFilter(null);
                        setBookTagFilter(null);
                        setBookSearchQuery("");
                      }}
                      className="px-4 py-2 rounded-xl text-xs font-semibold bg-neutral-900 dark:bg-neutral-100 text-white dark:text-neutral-950 transition cursor-pointer"
                    >
                      Clear Book Filters
                    </button>
                  )}
                  {activeListSlug === "films" && (filmSubFilter !== "ALL" || filmDirectorFilter || filmGenreFilter || filmTagFilter || filmSearchQuery.trim()) && (
                    <button
                      onClick={() => {
                        setFilmSubFilter("ALL");
                        setFilmDirectorFilter(null);
                        setFilmGenreFilter(null);
                        setFilmTagFilter(null);
                        setFilmSearchQuery("");
                      }}
                      className="px-4 py-2 rounded-xl text-xs font-semibold bg-neutral-900 dark:bg-neutral-100 text-white dark:text-neutral-950 transition cursor-pointer"
                    >
                      Clear Film Filters
                    </button>
                  )}
                </div>
              )
            ) : (
              <div className="text-center py-20 text-neutral-400 text-sm">
                Loading board...
              </div>
            )}
          </div>
        ) : (
          <div>
            {/* Feed Layout Engines */}
            {loading ? (
              <div className="text-center py-20 text-neutral-400 text-sm">
                Loading your collections...
              </div>
            ) : visibleItems.length === 0 ? (
              <div className="text-center py-20 border border-dashed border-border rounded-2xl bg-card/40 p-8">
                <p className="text-foreground font-medium text-sm mb-1">
                  {hasActiveFacetFilter
                    ? "No items match the active filters."
                    : wishOnly
                    ? "Your wishlist is empty. Tap the heart on any card."
                    : hiddenWearLogCount > 0
                    ? `Your ${hiddenWearLogCount} daily ${
                        hiddenWearLogCount === 1 ? "wear log is" : "wear logs are"
                      } tucked in Outfits.`
                    : "No items in your collections yet."}
                </p>
                <p className="text-neutral-400 text-xs max-w-sm mx-auto">
                  {hasActiveFacetFilter
                    ? "Reset or loosen a filter pill above to see more of your stream."
                    : hiddenWearLogCount > 0
                    ? "Capture a new save above, browse your Outfits board, or include wear logs in this stream."
                    : "Capture a new thought above or import a CSV export from Letterboxd or Goodreads to seed your library."}
                </p>
                {hasActiveFacetFilter && (
                  <div className="mt-4">
                    <button
                      type="button"
                      onClick={resetFacetedFilters}
                      className="px-4 py-1.5 rounded-full text-xs font-mono bg-[var(--brand)] text-[var(--brand-foreground)] transition cursor-pointer"
                    >
                      Reset Filters
                    </button>
                  </div>
                )}
                {hiddenWearLogCount > 0 && (
                  <div className="mt-4 flex items-center justify-center gap-2">
                    <button
                      type="button"
                      onClick={handleToggleWearLogs}
                      className="px-3.5 py-1.5 rounded-xl text-xs font-semibold bg-neutral-900 text-white dark:bg-white dark:text-neutral-900 transition cursor-pointer"
                    >
                      Include wear logs
                    </button>
                    {lists.some((l) => l.slug === "outfits") && (
                      <button
                        type="button"
                        onClick={() => setActiveListSlug("outfits")}
                        className="px-3.5 py-1.5 rounded-xl text-xs font-semibold border border-neutral-300 dark:border-neutral-700 text-neutral-700 dark:text-neutral-300 transition cursor-pointer"
                      >
                        Open Outfits
                      </button>
                    )}
                  </div>
                )}
              </div>
            ) : (
              <div>
                {layoutEngine === "masonry" && (
                  <MasonryLayout items={visibleItems} renderItem={renderFeedCard} />
                )}

                {layoutEngine === "grid" && (
                  <GridLayout items={visibleItems} renderItem={renderFeedCard} />
                )}

                {layoutEngine === "timeline" && (
                  <div className="space-y-6">
                    {activeListSlug === null && onThisDayMemories.length > 0 && (
                      <section
                        data-testid="on-this-day-strip"
                        className="border-b border-border pb-5 space-y-3"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-1.5 text-xs font-mono uppercase tracking-[0.12em] text-[var(--brand)]">
                            <Calendar className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>On This Day</span>
                          </span>
                          <span className="text-xs font-mono tabular-nums text-muted-foreground">
                            {onThisDayMemories.length} {onThisDayMemories.length === 1 ? "memory" : "memories"}
                          </span>
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                          {onThisDayMemories.map(({ card, yearsAgo, eventDate }) => {
                            const title = card.save.privateTitle || card.entity?.title || "Saved Memory";
                            return (
                              <button
                                key={card.save.id}
                                type="button"
                                onClick={() => openCardOrBook(card)}
                                className="flex items-center gap-3 p-2.5 rounded-xl border border-border bg-card hover:border-[var(--brand)]/50 text-left transition-colors cursor-pointer"
                              >
                                {card.entity?.heroImageUrl && (
                                  <img
                                    src={card.entity.heroImageUrl}
                                    alt={title}
                                    className="w-11 h-11 rounded-lg object-cover shrink-0 border border-border"
                                  />
                                )}
                                <div className="min-w-0 flex-1">
                                  <div className="text-xs font-mono tabular-nums text-[var(--brand)]">
                                    {yearsAgo} {yearsAgo === 1 ? "year" : "years"} ago ·{" "}
                                    {eventDate.toLocaleDateString(undefined, {
                                      month: "short",
                                      day: "numeric",
                                    })}
                                  </div>
                                  <div className="font-serif-editorial text-sm font-medium text-foreground truncate">
                                    {title}
                                  </div>
                                </div>
                              </button>
                            );
                          })}
                        </div>
                      </section>
                    )}
                    <TimelineLayout items={visibleItems} renderItem={renderFeedCard} />
                  </div>
                )}

                {layoutEngine === "shelf" && (
                  <ShelfLayout
                    items={visibleItems}
                    onOpenObject={(card, presentation) => {
                      openCardOrBook(card, presentation);
                    }}
                  />
                )}

                {layoutEngine === "posters" && (
                  <PosterWallLayout
                    items={visibleItems}
                    onOpenObject={(card, presentation) => {
                      openCardOrBook(card, presentation);
                    }}
                  />
                )}

                {/* Infinite Scroll Sentinel & Load More Fallback */}
                {nextCursor && (
                  <div ref={loadMoreSentinelRef} className="mt-10 flex justify-center py-4">
                    <button
                      type="button"
                      onClick={() =>
                        fetchItems({ reset: false, wishlist: wishOnly, cursor: nextCursor })
                      }
                      disabled={loadingMore}
                      className="inline-flex items-center gap-2 px-5 py-2.5 rounded-2xl text-xs font-semibold bg-card text-foreground hover:bg-secondary transition-colors cursor-pointer disabled:opacity-50"
                    >
                      {loadingMore && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                      <span>{loadingMore ? "Loading more..." : "Load more saves"}</span>
                    </button>
                  </div>
                )}

                {activeListSlug === null && !wishOnly && hiddenWearLogCount > 0 && (
                  <p className="mt-8 text-center text-xs font-mono tabular-nums text-muted-foreground">
                    {hiddenWearLogCount}{" "}
                    {hiddenWearLogCount === 1 ? "wear log" : "wear logs"} tucked in Outfits
                  </p>
                )}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Day-0 Cold-Start Importer Modal */}
      <ImporterModal
        isOpen={isImporterOpen}
        onClose={() => setIsImporterOpen(false)}
        onOpenInstagramSync={() => {
          apiFetch("/api/v1/sync/instagram")
            .then((r) => (r.ok ? r.json() : null))
            .then((d) => {
              if (d) setInstagramStatus(d);
            })
            .catch(() => {});
          setIsInstagramSyncOpen(true);
        }}
        onImported={() => {
          setIsImporterOpen(false);
          fetchItems({ reset: true });
          fetchLists();
        }}
      />

      <OpenBook3DModal
        book={openBookView}
        isOpen={Boolean(openBookView)}
        hasPrev={openBookIdx > 0}
        hasNext={openBookIdx >= 0 && openBookIdx < orderedBookViews.length - 1}
        onSelectAuthor={(author) => {
          setBookAuthorFilter(author);
          setBookSubFilter("ALL");
          setActiveListSlug("books");
        }}
        onPrev={() => {
          if (openBookIdx > 0) setOpenBookSaveId(orderedBookViews[openBookIdx - 1].saveId);
        }}
        onNext={() => {
          if (openBookIdx >= 0 && openBookIdx < orderedBookViews.length - 1) {
            setOpenBookSaveId(orderedBookViews[openBookIdx + 1].saveId);
          }
        }}
        onClose={() => setOpenBookSaveId(null)}
        onUpdated={() => {
          fetchItems({ reset: true });
          fetchLists();
          if (activeListSlug) refreshActiveBoard(activeListSlug);
        }}
        onOpenFullDossier={(book) => {
          setOpenBookSaveId(null);
          setLightboxPresentation("standard");
          setSelectedCard(book.card);
        }}
      />

      <FilmDetailModal
        film={openFilmView}
        isOpen={Boolean(openFilmView)}
        hasPrev={openFilmIdx > 0}
        hasNext={openFilmIdx >= 0 && openFilmIdx < orderedFilmViews.length - 1}
        onSelectDirector={(dir) => {
          setFilmDirectorFilter(dir);
          setFilmSubFilter("ALL");
          setActiveListSlug("films");
        }}
        onSelectGenre={(genre) => {
          setFilmGenreFilter(genre);
          setFilmSubFilter("ALL");
          setActiveListSlug("films");
        }}
        onPrev={() => {
          if (openFilmIdx > 0) setOpenFilmSaveId(orderedFilmViews[openFilmIdx - 1].saveId);
        }}
        onNext={() => {
          if (openFilmIdx >= 0 && openFilmIdx < orderedFilmViews.length - 1) {
            setOpenFilmSaveId(orderedFilmViews[openFilmIdx + 1].saveId);
          }
        }}
        onClose={() => setOpenFilmSaveId(null)}
        onUpdated={() => {
          fetchItems({ reset: true });
          fetchLists();
          if (activeListSlug) refreshActiveBoard(activeListSlug);
        }}
        onOpenFullDossier={(film) => {
          setOpenFilmSaveId(null);
          setLightboxPresentation("standard");
          setSelectedCard(film.card);
        }}
      />

      <LogBookModal
        isOpen={isLogBookOpen}
        onClose={() => setIsLogBookOpen(false)}
        onSaved={() => {
          fetchItems({ reset: true });
          fetchLists();
          if (activeListSlug) refreshActiveBoard(activeListSlug);
        }}
      />

      <GoodreadsSyncModal
        isOpen={isGoodreadsSyncOpen}
        status={goodreadsStatus}
        onClose={() => setIsGoodreadsSyncOpen(false)}
        onSynced={() => {
          fetchItems({ reset: true });
          fetchLists();
          if (activeListSlug) refreshActiveBoard(activeListSlug);
        }}
      />

      <LogFilmModal
        isOpen={isLogFilmOpen}
        onClose={() => setIsLogFilmOpen(false)}
        onSaved={() => {
          fetchItems({ reset: true });
          fetchLists();
          if (activeListSlug) refreshActiveBoard(activeListSlug);
        }}
      />

      <LetterboxdSyncModal
        isOpen={isLetterboxdSyncOpen}
        status={letterboxdStatus}
        onClose={() => setIsLetterboxdSyncOpen(false)}
        onSynced={() => {
          fetchItems({ reset: true });
          fetchLists();
          if (activeListSlug) refreshActiveBoard(activeListSlug);
        }}
      />

      <FilmAffinitySyncModal
        isOpen={isFilmAffinitySyncOpen}
        status={filmaffinityStatus}
        onClose={() => setIsFilmAffinitySyncOpen(false)}
        onSynced={() => {
          fetchItems({ reset: true });
          fetchLists();
          if (activeListSlug) refreshActiveBoard(activeListSlug);
        }}
      />

      <InstagramSyncModal
        isOpen={isInstagramSyncOpen}
        status={instagramStatus}
        onClose={() => setIsInstagramSyncOpen(false)}
        onSynced={() => {
          apiFetch("/api/v1/sync/instagram")
            .then((r) => (r.ok ? r.json() : null))
            .then((d) => {
              if (d) setInstagramStatus(d);
            })
            .catch(() => {});
          fetchItems({ reset: true });
          fetchLists();
          if (activeListSlug) refreshActiveBoard(activeListSlug);
        }}
      />

      {/* Synaptic Memory Edge Pairing Modal */}
      <PairingModal
        sourceCard={pairingCard}
        availableCards={pairableCards}
        isOpen={isPairingOpen}
        onClose={() => {
          setIsPairingOpen(false);
          setPairingCard(null);
        }}
        onPaired={() => {
          fetchItems({ reset: true });
          if (activeListSlug) refreshActiveBoard(activeListSlug);
          if (selectedCard) {
            const targetId = selectedCard.save.id;
            apiFetch(`/api/v1/connections?saveId=${encodeURIComponent(targetId)}`)
              .then((res) => (res.ok ? res.json() : null))
              .then((data) => {
                if (Array.isArray(data?.connections)) {
                  setSelectedCard((prev) =>
                    prev && prev.save.id === targetId
                      ? { ...prev, connections: data.connections }
                      : prev
                  );
                }
              })
              .catch(() => {});
          }
        }}
      />

      {/* Curated Board Creation / Edit Modal */}
      <CreateListModal
        isOpen={isCreateListOpen}
        editingBoard={editingBoard}
        defaultParentId={createListParentId}
        availableBoards={lists.map((l) => ({ id: l.id, title: l.title }))}
        onClose={() => {
          setIsCreateListOpen(false);
          setEditingBoard(null);
          setCreateListParentId(null);
        }}
        onCreated={(newList) => {
          fetchLists();
          setActiveListSlug(newList.slug);
        }}
        onUpdated={(updatedList) => {
          fetchLists();
          refreshActiveBoard(updatedList.slug);
        }}
        onDeleted={(deletedSlug) => {
          fetchLists();
          if (activeListSlug === deletedSlug) {
            setActiveListSlug(null);
            setActiveListDetails(null);
          }
        }}
      />

      {/* Curio Learns Type Builder Modal */}
      <TypeBuilderModal
        isOpen={isTypeBuilderOpen}
        onClose={() => setIsTypeBuilderOpen(false)}
        onTypeCreated={() => {
          fetchItems({ reset: true });
          fetchLists();
        }}
      />

      {/* Deep Inspection & Cultural Mode Lightbox */}
      {(() => {
        const lightboxIdx = selectedCard
          ? exhibitionItems.findIndex((it) => it.save.id === selectedCard.save.id)
          : -1;
        const canStepPrev = lightboxIdx > 0;
        const canStepNext = lightboxIdx >= 0 && lightboxIdx < exhibitionItems.length - 1;
        return (
          <CardLightboxModal
            card={selectedCard}
            isOpen={Boolean(selectedCard)}
            initialPresentation={lightboxPresentation}
            suppressEscape={isPairingOpen}
            creatorAffiliateTags={user?.affiliateTags}
            hasPrev={canStepPrev}
            hasNext={canStepNext}
            positionLabel={
              lightboxIdx >= 0 ? `${lightboxIdx + 1} / ${exhibitionItems.length}` : null
            }
            onPrev={() => {
              if (canStepPrev) {
                setLightboxHopHistory([]);
                setSelectedCard(exhibitionItems[lightboxIdx - 1]);
              }
            }}
            onNext={() => {
              if (canStepNext) {
                setLightboxHopHistory([]);
                setSelectedCard(exhibitionItems[lightboxIdx + 1]);
              }
            }}
            hopHistory={lightboxHopHistory}
            onSelectConnectedSave={(targetSaveId) => {
              if (selectedCard) {
                const label =
                  selectedCard.save.privateTitle ||
                  selectedCard.entity?.title ||
                  "Previous";
                setLightboxHopHistory((prev) => [
                  ...prev.slice(-7),
                  { id: selectedCard.save.id, title: label },
                ]);
              }
              void handleSelectExistingSave(targetSaveId);
            }}
            onHopBack={(targetSaveId) => {
              setLightboxHopHistory((prev) => prev.slice(0, -1));
              void handleSelectExistingSave(targetSaveId);
            }}
            onClose={() => {
              setSelectedCard(null);
              setLightboxPresentation("standard");
              setLightboxHopHistory([]);
            }}
        onConnect={
          selectedCard && !selectedCard.save.isPrivateMemo
            ? (card) => {
                setPairingCard(card);
                setIsPairingOpen(true);
              }
            : undefined
        }
        onUnlink={(connectionId) => {
          removeConnectionInPlace(connectionId);
          fetchItems({ reset: true });
          if (activeListSlug) refreshActiveBoard(activeListSlug);
        }}
        onCardUpdated={(updatedSave, updatedEntity) => {
          fetchItems({ reset: true });
          fetchLists();
          if (activeListSlug) refreshActiveBoard(activeListSlug);
          setSelectedCard((prev) =>
            prev && prev.save.id === updatedSave?.id
              ? {
                  ...prev,
                  save: {
                    ...prev.save,
                    ...updatedSave,
                  },
                  ...(updatedEntity !== undefined
                    ? {
                        entity: updatedEntity
                          ? { ...(prev.entity || {}), ...updatedEntity }
                          : prev.entity,
                      }
                    : {}),
                }
              : prev
          );
        }}
        onNavigateToBoard={(slug) => {
          setSelectedCard(null);
          setWishOnly(false);
          setActiveListSlug(slug);
        }}
        onCardDeleted={() => {
          setSelectedCard(null);
          fetchItems({ reset: true });
          fetchLists();
          if (activeListSlug) refreshActiveBoard(activeListSlug);
        }}
        onListUpdated={() => {
          fetchLists();
          if (activeListSlug) refreshActiveBoard(activeListSlug);
        }}
      />
        );
      })()}

      {/* Authentication Modal */}
      <AuthModal
        isOpen={isAuthOpen}
        defaultTab={authTab}
        onClose={() => setIsAuthOpen(false)}
        onSuccess={(authenticatedUser, token) => {
          if (typeof window !== "undefined" && token) {
            localStorage.setItem("curio_token", token);
          }
          setUser(authenticatedUser);
          setIsAuthOpen(false);
          fetchItems({ reset: true });
          fetchLists();
        }}
      />

      {/* 5-Step Onboarding Modal */}
      <OnboardingModal
        isOpen={isOnboardingOpen}
        initialUser={user}
        onClose={() => setIsOnboardingOpen(false)}
        onComplete={(completedUser) => {
          setUser(completedUser);
          fetchItems({ reset: true });
          fetchLists();
        }}
      />

      {/* Floating Dismissable Prompt: Create List for New Type */}
      {newTypePrompt && (
        <div className="fixed bottom-[max(1.5rem,env(safe-area-inset-bottom))] left-4 right-4 sm:left-auto sm:right-6 z-50 sm:max-w-sm p-4 rounded-3xl bg-card border border-border animate-in slide-in-from-bottom-5 duration-300">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-2xl bg-[var(--brand-soft)] border border-border flex items-center justify-center text-[var(--brand)] shrink-0">
                <Sparkles className="w-4 h-4" />
              </div>
              <div>
                <h4 className="text-xs font-bold text-foreground">
                  New type added: {newTypePrompt.name}
                </h4>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Would you like to create a dedicated list for your {newTypePrompt.name} saves?
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setNewTypePrompt(null)}
              className="text-neutral-400 hover:text-neutral-600 dark:hover:text-neutral-200 p-1 cursor-pointer transition"
              title="Dismiss"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="mt-3 flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => setNewTypePrompt(null)}
              className="px-2.5 py-1 text-xs text-neutral-500 hover:text-neutral-700 dark:hover:text-neutral-300 cursor-pointer transition"
            >
              Not now
            </button>
            <button
              type="button"
              onClick={() => handleCreateListForPrompt(newTypePrompt)}
              className="px-3 py-1.5 rounded-xl bg-[var(--brand)] text-[var(--brand-foreground)] text-xs font-semibold hover:opacity-90 transition-opacity cursor-pointer"
            >
              Create &ldquo;{newTypePrompt.listTitle}&rdquo; List
            </button>
          </div>
        </div>
      )}
      {/* Mobile Filter & Stream Controls Sheet */}
      <BoardFilterSheet
        isOpen={isMobileFilterOpen}
        onClose={() => setIsMobileFilterOpen(false)}
        title={activeListDetails ? activeListDetails.list.title : "Collections & Filters"}
        subtitle={
          activeListDetails
            ? `${activeListDetails.itemCount} items`
            : `${displayedStreamTotal} saves`
        }
      >
        <div className="space-y-4">
          {activeListSlug && supportsMapToggle(activeListSlug, isPlacesDescendant) && (
            <div className="flex items-center justify-between gap-2 pb-3 border-b border-border">
              <span className="font-mono text-xs uppercase tracking-wider text-muted-foreground">
                Place View
              </span>
              <div className="inline-flex items-center p-0.5 rounded-full bg-card border border-border text-xs font-mono">
                {(["cards", "map"] as const).map((mode) => {
                  const active = (mapViewByBoard[activeListSlug] ?? "cards") === mode;
                  return (
                    <button
                      key={mode}
                      type="button"
                      onClick={() => handleMapViewChange(activeListSlug, mode)}
                      className={`px-2.5 py-1 rounded-full transition-colors cursor-pointer ${
                        active
                          ? "bg-[var(--brand)] text-[var(--brand-foreground)]"
                          : "text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      {mode === "map" ? "Map" : "Cards"}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {activeListSlug && supportsMediaStageToggle(activeListSlug) && (
            <div className="flex items-center justify-between gap-2 pb-3 border-b border-border">
              <span className="font-mono text-xs uppercase tracking-wider text-muted-foreground">
                Media Display
              </span>
              <div className="inline-flex items-center p-0.5 rounded-full bg-card border border-border text-xs font-mono">
                {(["stage", "grid"] as const).map((mode) => {
                  const active = (mediaViewByBoard[activeListSlug] ?? "stage") === mode;
                  const stageText =
                    activeListSlug === "films"
                      ? "Poster Wall"
                      : activeListSlug === "music"
                      ? "Vinyl Crate"
                      : activeListSlug === "cellar" || activeListSlug === "wine-cellar"
                      ? "3D Rack"
                      : "Press Stage";
                  return (
                    <button
                      key={mode}
                      type="button"
                      onClick={() => handleMediaViewChange(activeListSlug, mode)}
                      className={`px-2.5 py-1 rounded-full transition-colors cursor-pointer ${
                        active
                          ? "bg-[var(--brand)] text-[var(--brand-foreground)]"
                          : "text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      {mode === "stage" ? stageText : "2D Grid"}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {(activeListSlug === null || (activeListSlug !== "books" && activeListSlug !== "films")) && (
            <div className="pb-3 border-b border-border space-y-2">
              <span className="font-mono text-xs uppercase tracking-wider text-muted-foreground block">
                Filter &amp; Sort
              </span>
              <BoardSearchSortBar
                mode="inline"
                query={boardSearchQuery}
                sortBy={boardSortBy}
                missingImageOnly={boardMissingImgOnly}
                stance={filterStance}
                kind={filterKind}
                tag={filterTag}
                source={filterSource}
                facets={activeListSlug === null ? streamFilterFacets : boardFilterFacets}
                defaultSortLabel={activeListSlug === null ? "Newest" : "Board Order"}
                placeholder={activeListSlug === null ? "Filter stream..." : "Filter this board..."}
                onQueryChange={setBoardSearchQuery}
                onSortChange={setBoardSortBy}
                onToggleMissingImageOnly={() => setBoardMissingImgOnly((v) => !v)}
                onStanceChange={setFilterStance}
                onKindChange={setFilterKind}
                onTagChange={setFilterTag}
                onSourceChange={setFilterSource}
                onReset={resetFacetedFilters}
              />
            </div>
          )}

          {activeListSlug === null && (
            <div className="flex items-center justify-between gap-2 pb-3 border-b border-border">
              <span className="font-mono text-xs uppercase tracking-wider text-muted-foreground">
                Stream Lens
              </span>
              <div className="inline-flex items-center p-0.5 rounded-full bg-card border border-border text-xs font-mono">
                {(["stream", "timeline"] as const).map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => handleStreamViewChange(mode)}
                    className={`px-2.5 py-1 rounded-full transition-colors cursor-pointer ${
                      streamViewMode === mode
                        ? "bg-[var(--brand)] text-[var(--brand-foreground)]"
                        : "text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    {mode === "timeline" ? "Timeline" : "Stream"}
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="flex items-center justify-between gap-2 pb-3 border-b border-border">
            <span className="font-mono text-xs uppercase tracking-wider text-muted-foreground">
              Bulk Curation
            </span>
            <button
              type="button"
              onClick={() => {
                setIsMobileFilterOpen(false);
                setIsSelectMode((v) => !v);
                setSelectedSaveIds(new Set());
              }}
              className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-mono border cursor-pointer ${
                isSelectMode
                  ? "bg-[var(--brand)] text-[var(--brand-foreground)] border-[var(--brand)]"
                  : "bg-card border-border text-foreground"
              }`}
            >
              <CheckSquare className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{isSelectMode ? "Exit Select Mode" : "Select Items"}</span>
            </button>
          </div>

          {activeListSlug === null && !wishOnly && (
            <div className="flex flex-wrap gap-2">
              {((closetCount ?? 0) > 0 || showCloset) && (
                <button
                  type="button"
                  onClick={handleToggleCloset}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-mono border cursor-pointer ${
                    showCloset
                      ? "bg-[var(--brand)] text-[var(--brand-foreground)] border-[var(--brand)]"
                      : "bg-card border-border text-muted-foreground"
                  }`}
                >
                  <Shirt className="w-3.5 h-3.5" />
                  <span>Closet{typeof closetCount === "number" ? ` (${closetCount})` : ""}</span>
                </button>
              )}
              {((myStuffCount ?? 0) > 0 || showMyStuff) && (
                <button
                  type="button"
                  onClick={handleToggleMyStuff}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-mono border cursor-pointer ${
                    showMyStuff
                      ? "bg-[var(--brand)] text-[var(--brand-foreground)] border-[var(--brand)]"
                      : "bg-card border-border text-muted-foreground"
                  }`}
                >
                  <Package className="w-3.5 h-3.5" />
                  <span>My Stuff{typeof myStuffCount === "number" ? ` (${myStuffCount})` : ""}</span>
                </button>
              )}
              {((wearLogCount ?? 0) > 0 || showWearLogs) && (
                <button
                  type="button"
                  onClick={handleToggleWearLogs}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-mono border cursor-pointer ${
                    showWearLogs
                      ? "bg-[var(--brand)] text-[var(--brand-foreground)] border-[var(--brand)]"
                      : "bg-card border-border text-muted-foreground"
                  }`}
                >
                  <Shirt className="w-3.5 h-3.5" />
                  <span>Wear logs{typeof wearLogCount === "number" ? ` (${wearLogCount})` : ""}</span>
                </button>
              )}
            </div>
          )}

          {activeListDetails && (
            <div className="flex flex-wrap gap-2">
              {activeListSlug === "books" && (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      setIsMobileFilterOpen(false);
                      setIsLogBookOpen(true);
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-mono bg-[var(--brand)] text-[var(--brand-foreground)] cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Log Read Book</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setIsMobileFilterOpen(false);
                      setIsGoodreadsSyncOpen(true);
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-mono bg-card border border-border text-foreground cursor-pointer"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>Sync Goodreads</span>
                  </button>
                </>
              )}
              {activeListSlug === "films" && (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      setIsMobileFilterOpen(false);
                      setIsLogFilmOpen(true);
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-mono bg-[var(--brand)] text-[var(--brand-foreground)] cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Log Film</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setIsMobileFilterOpen(false);
                      setIsLetterboxdSyncOpen(true);
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-mono bg-card border border-border text-foreground cursor-pointer"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>Sync Letterboxd</span>
                  </button>
                </>
              )}
              {activeListSlug === "music" && (
                <button
                  type="button"
                  disabled={isEnrichingMusic}
                  onClick={() => void handleEnrichMusic()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-mono bg-card border border-border text-foreground cursor-pointer disabled:opacity-50"
                >
                  {isEnrichingMusic ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Sparkles className="w-3.5 h-3.5 text-[var(--brand)]" />
                  )}
                  <span>{isEnrichingMusic ? "Enriching Music..." : "Enrich Covers & Metadata"}</span>
                </button>
              )}
              {isClosetDescendant && (
                <button
                  type="button"
                  onClick={() => {
                    setIsMobileFilterOpen(false);
                    void triggerClosetSync(true);
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-mono bg-card border border-border text-foreground cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>Sync Closet</span>
                </button>
              )}
              {isMyStuffDescendant && (
                <button
                  type="button"
                  onClick={() => {
                    setIsMobileFilterOpen(false);
                    void triggerPurchaseHubSync(true);
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-mono bg-card border border-border text-foreground cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>Sync My Stuff</span>
                </button>
              )}
              {isRecipesDescendant && (
                <button
                  type="button"
                  onClick={() => {
                    setIsMobileFilterOpen(false);
                    void triggerChefSync(true);
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-mono bg-card border border-border text-foreground cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>Sync Chef</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setIsMobileFilterOpen(false);
                  setEditingBoard(activeListDetails.list);
                  setIsCreateListOpen(true);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-mono bg-card border border-border text-foreground cursor-pointer"
              >
                <Pencil className="w-3.5 h-3.5" />
                <span>Edit Board</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setIsMobileFilterOpen(false);
                  setEditingBoard(null);
                  setCreateListParentId(activeListDetails.list.id);
                  setIsCreateListOpen(true);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-mono bg-card border border-border text-foreground cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Sub-Board</span>
              </button>
            </div>
          )}

          {user && (
            <button
              type="button"
              onClick={() => {
                setIsMobileFilterOpen(false);
                void triggerAllSourcesSync();
              }}
              disabled={isSyncingAll}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl text-xs font-mono bg-card border border-border text-foreground cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isSyncingAll ? "animate-spin" : ""}`} />
              <span>{isSyncingAll ? "Syncing All Sources..." : "Sync All Sources"}</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => {
              setIsMobileFilterOpen(false);
              setIsMcpSheetOpen(true);
            }}
            className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl text-xs font-mono border border-[var(--mcp-scope)]/40 bg-[var(--mcp-scope-soft)] text-[var(--mcp-scope)] cursor-pointer"
          >
            <span className="w-1.5 h-1.5 rounded-full bg-[var(--mcp-scope)]" aria-hidden="true" />
            <Lock className="w-3.5 h-3.5" />
            <span>
              MCP · {MCP_DOMAIN_DEFS.filter((d) => mcpScopes[d.id]).length} Scopes
            </span>
          </button>

          <Link
            href="/settings"
            onClick={() => setIsMobileFilterOpen(false)}
            className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl text-xs font-mono bg-card border border-border text-foreground hover:border-[var(--brand)]/40 transition-colors"
          >
            <Settings className="w-3.5 h-3.5 text-[var(--brand)]" />
            <span>Settings · Appearance &amp; Boards</span>
          </Link>

          <button
            type="button"
            onClick={() => {
              setIsMobileFilterOpen(false);
              triggerGlobalCommandPalette();
            }}
            className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl text-xs font-mono bg-card border border-border text-foreground hover:border-[var(--brand)]/40 transition-colors cursor-pointer"
          >
            <Search className="w-3.5 h-3.5 text-[var(--brand)]" />
            <span>Quick Jump · Boards &amp; Items</span>
          </button>

          {exhibitionItems.length > 0 && (
            <button
              type="button"
              onClick={() => {
                setIsMobileFilterOpen(false);
                setIsExhibitionOpen(true);
              }}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-xs font-mono bg-[var(--brand)] text-[var(--brand-foreground)] cursor-pointer"
            >
              <Maximize2 className="w-3.5 h-3.5" />
              <span>Open Exhibition Mode</span>
            </button>
          )}
        </div>
      </BoardFilterSheet>

      <McpVaultSheet
        isOpen={isMcpSheetOpen}
        scopes={mcpScopes}
        saving={isSavingMcp}
        onToggleDomain={handleToggleMcpDomain}
        onClose={() => setIsMcpSheetOpen(false)}
      />

      <BulkSelectionBar
        selectedIds={Array.from(selectedSaveIds)}
        totalVisibleCount={exhibitionItems.length}
        boards={lists}
        activeBoardId={activeListDetails?.list.id || null}
        activeBoardTitle={activeListDetails?.list.title || null}
        availableTags={(activeListSlug ? boardFilterFacets : streamFilterFacets).tags.map(
          (t) => t.tag
        )}
        onSelectAll={() =>
          setSelectedSaveIds(new Set(exhibitionItems.map((it) => it.save.id)))
        }
        onClearSelection={() => {
          setSelectedSaveIds(new Set());
          setIsSelectMode(false);
        }}
        onComplete={async () => {
          setSelectedSaveIds(new Set());
          setIsSelectMode(false);
          await Promise.all([
            fetchItems({ reset: true, wishlist: wishOnly }),
            fetchLists(),
            ...(activeListSlug ? [refreshActiveBoard(activeListSlug)] : []),
          ]);
        }}
      />

      <MobileBoardIndexSheet
        isOpen={isMobileBoardIndexOpen}
        onClose={() => setIsMobileBoardIndexOpen(false)}
        lists={lists}
        activeListSlug={activeListSlug}
        wishlistActive={wishOnly}
        totalAllSavesCount={vaultFacetCounts?.total ?? displayedTotalSaves}
        wishlistCount={displayedWishlistCount}
        portalCounts={portalCounts}
        onSelectList={selectBoardOrRedirect}
        onToggleWishlist={() => {
          setActiveListSlug(null);
          setWishOnly(true);
        }}
        onCreateListClick={() => {
          setEditingBoard(null);
          setCreateListParentId(activeListDetails?.list.id || null);
          setIsCreateListOpen(true);
        }}
        onOpenCommandPalette={triggerGlobalCommandPalette}
      />

      {/* Immersive Mobile & Desktop Scroll-Snap Exhibition Deck */}
      <BoardExhibitionModal
        isOpen={isExhibitionOpen}
        items={exhibitionItems}
        boardTitle={activeListDetails ? activeListDetails.list.title : wishOnly ? "Wishlist" : "Curio Stream"}
        onClose={() => setIsExhibitionOpen(false)}
        onInspectCard={(card) => {
          setIsExhibitionOpen(false);
          openCardOrBook(card, "standard");
        }}
        onWishToggled={(saveId, wishlist) => {
          setItems((prev) =>
            prev.map((it) => (it.save.id === saveId ? { ...it, save: { ...it.save, wishlist } } : it))
          );
        }}
      />

      <CurioShareModal
        target={shareTarget}
        onClose={() => setShareTarget(null)}
      />
      </main>
    </div>
    </PullToRefresh>
    </CurioAppShell>
  );
}
