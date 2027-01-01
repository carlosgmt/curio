"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ChevronDown,
  Command,
  ExternalLink,
  Image as ImageIcon,
  Loader2,
  Mic,
  MicOff,
  Plus,
  Search,
  Settings,
  X,
} from "lucide-react";
import { MicroPebbleBadge, startAspectTransition } from "@/aspect/react";
import { CurioLogo } from "@/components/layout/CurioLogo";
import { useCurioAppShell } from "@/components/navigation/CurioAppShell";
import {
  EXPERIENCE_PORTALS,
  ExperiencesDock,
  resolveHomepageDjHref,
  type ExperiencePortalId,
  type ExperiencePortalSpec,
} from "@/components/navigation/ExperiencesDock";
import {
  QUICK_ADD_DOMAINS,
  QuickAddRail,
  type QuickAddDomainId,
  type QuickAddLookupCandidate,
  type QuickAddStance,
} from "@/components/navigation/QuickAddRail";
import {
  DEFAULT_CURIO_SEARCH_FILTERS,
  SearchFilterRail,
  type CurioSearchFilterState,
  type RoomFacetChip,
} from "@/components/navigation/SearchFilterRail";
import type { ActiveBoardContext } from "@/components/shapeshift/Omnibox";
import { apiFetch } from "@/lib/apiClient";
import type { V2VaultFacetCounts } from "@/lib/v2/api/search";

export type CurioStageMode = "browse" | "search" | "add";
export type CurioStageRoom =
  | "home"
  | "cellar"
  | "library"
  | "cinema"
  | "music"
  | "art"
  | "settings";

export interface CurioCommandStageProps {
  room?: CurioStageRoom;
  mode?: CurioStageMode;
  onModeChange?: (mode: CurioStageMode) => void;
  searchQuery?: string;
  onSearchQueryChange?: (q: string) => void;
  searchFilters?: CurioSearchFilterState;
  onSearchFiltersChange?: (filters: CurioSearchFilterState) => void;
  facetCounts?: V2VaultFacetCounts | null;
  portalCounts?: Partial<Record<ExperiencePortalId, number>>;
  activePortalId?: ExperiencePortalId | null;
  isVaultActive?: boolean;
  vaultCount?: number;
  onSelectVault?: () => boolean | void;
  onSelectPortal?: (portal: ExperiencePortalSpec) => boolean | void;
  activeBoardContext?: ActiveBoardContext | null;
  activeBoardCount?: number;
  mobileBoardLabel?: string;
  mobileBoardCount?: number;
  onOpenMobileDirectory?: () => void;
  searchResultCount?: number | null;
  isSearching?: boolean;
  roomFacets?: RoomFacetChip[];
  showCloset?: boolean;
  onToggleCloset?: () => void;
  closetCount?: number | null;
  showMyStuff?: boolean;
  onToggleMyStuff?: () => void;
  myStuffCount?: number | null;
  showWearLogs?: boolean;
  onToggleWearLogs?: () => void;
  wearLogCount?: number | null;
  browseRow2Slot?: React.ReactNode;
  trailingActionsSlot?: React.ReactNode;
  onItemCaptured?: (payload: {
    domain: QuickAddDomainId;
    response: Record<string, unknown>;
  }) => void;
  onSelectExistingSave?: (saveId: string) => void;
  onOpenPlacesMap?: () => void;
}

function defaultAddDomainForRoom(room: CurioStageRoom): QuickAddDomainId {
  if (room === "cellar") return "wine";
  if (room === "library") return "book";
  if (room === "cinema") return "film";
  if (room === "art") return "art";
  // /curio/music is strictly read-only; N defaults to Auto / URL general vault capture
  return "auto";
}

function parseWineDraft(raw: string): { title: string; vintage?: number } {
  const trimmed = raw.trim();
  const trailing = trimmed.match(/^(.*?)\s+\b(19\d{2}|20[0-4]\d)\b$/);
  if (trailing && trailing[1].trim().length >= 2) {
    return { title: trailing[1].trim(), vintage: Number(trailing[2]) };
  }
  const leading = trimmed.match(/^\b(19\d{2}|20[0-4]\d)\b\s+(.+)$/);
  if (leading && leading[2].trim().length >= 2) {
    return { title: leading[2].trim(), vintage: Number(leading[1]) };
  }
  return { title: trimmed };
}

function isEditableElement(el: Element | null): boolean {
  if (!el) return false;
  const tag = el.tagName;
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
  return Boolean((el as HTMLElement).isContentEditable);
}

function hasOpenModalOrMenu(): boolean {
  if (typeof document === "undefined") return false;
  return Boolean(
    document.querySelector('dialog[open], [role="dialog"], [role="menu"]')
  );
}

export function CurioCommandStage({
  room = "home",
  mode: controlledMode,
  onModeChange,
  searchQuery: controlledSearchQuery,
  onSearchQueryChange,
  searchFilters: controlledFilters,
  onSearchFiltersChange,
  facetCounts,
  portalCounts,
  activePortalId = null,
  isVaultActive,
  vaultCount,
  onSelectVault,
  onSelectPortal,
  activeBoardContext = null,
  activeBoardCount,
  mobileBoardLabel = "Stream",
  mobileBoardCount,
  onOpenMobileDirectory,
  searchResultCount = null,
  isSearching = false,
  roomFacets,
  showCloset,
  onToggleCloset,
  closetCount,
  showMyStuff,
  onToggleMyStuff,
  myStuffCount,
  showWearLogs,
  onToggleWearLogs,
  wearLogCount,
  browseRow2Slot,
  trailingActionsSlot,
  onItemCaptured,
  onSelectExistingSave,
  onOpenPlacesMap,
}: CurioCommandStageProps) {
  const router = useRouter();
  const {
    openCommandPalette,
    openMobileDirectory,
    shellPortalCounts,
    shellFacetCounts,
    refreshShellNavMeta,
  } = useCurioAppShell();
  const inputRef = useRef<HTMLInputElement | null>(null);
  const stageRef = useRef<HTMLElement | null>(null);

  const [uncontrolledMode, setUncontrolledMode] = useState<CurioStageMode>("browse");
  const mode = controlledMode ?? uncontrolledMode;
  const setMode = useCallback(
    (next: CurioStageMode) => {
      if (controlledMode === undefined) {
        setUncontrolledMode(next);
      }
      onModeChange?.(next);
    },
    [controlledMode, onModeChange]
  );

  const [uncontrolledSearch, setUncontrolledSearch] = useState("");
  const searchValue = controlledSearchQuery ?? uncontrolledSearch;
  const setSearchValue = useCallback(
    (next: string) => {
      if (controlledSearchQuery === undefined) {
        setUncontrolledSearch(next);
      }
      onSearchQueryChange?.(next);
    },
    [controlledSearchQuery, onSearchQueryChange]
  );

  const [uncontrolledFilters, setUncontrolledFilters] =
    useState<CurioSearchFilterState>(DEFAULT_CURIO_SEARCH_FILTERS);
  const filters = controlledFilters ?? uncontrolledFilters;
  const setFilters = useCallback(
    (next: CurioSearchFilterState) => {
      if (controlledFilters === undefined) {
        setUncontrolledFilters(next);
      }
      onSearchFiltersChange?.(next);
    },
    [controlledFilters, onSearchFiltersChange]
  );

  const [addDraft, setAddDraft] = useState("");
  const [addDomain, setAddDomain] = useState<QuickAddDomainId>(() =>
    defaultAddDomainForRoom(room)
  );
  const [addStance, setAddStance] = useState<QuickAddStance>("saved_ref");
  const [candidates, setCandidates] = useState<QuickAddLookupCandidate[]>([]);
  const [activeCandidateIdx, setActiveCandidateIdx] = useState(-1);
  const [isLookingUp, setIsLookingUp] = useState(false);
  const [isSubmittingAdd, setIsSubmittingAdd] = useState(false);
  const isSubmittingRef = useRef(false);
  const isMountedRef = useRef(true);
  const statusClearTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [addStatusMessage, setAddStatusMessage] = useState<string | null>(null);
  const [addErrorMessage, setAddErrorMessage] = useState<string | null>(null);

  const [speechSupported, setSpeechSupported] = useState(false);
  const [isDictating, setIsDictating] = useState(false);
  const speechRef = useRef<{ stop: () => void } | null>(null);

  useEffect(() => {
    setAddDomain(defaultAddDomainForRoom(room));
  }, [room]);

  useEffect(() => {
    if (typeof window !== "undefined") {
      const w = window as unknown as {
        SpeechRecognition?: unknown;
        webkitSpeechRecognition?: unknown;
      };
      setSpeechSupported(Boolean(w.SpeechRecognition || w.webkitSpeechRecognition));
    }
    return () => {
      isMountedRef.current = false;
      if (statusClearTimerRef.current !== null) {
        clearTimeout(statusClearTimerRef.current);
      }
      try {
        speechRef.current?.stop();
      } catch {
        // ignore
      }
    };
  }, []);

  const inputValue =
    mode === "add" || (mode === "browse" && addDraft.length > 0)
      ? addDraft
      : searchValue;

  const focusInput = useCallback(() => {
    requestAnimationFrame(() => {
      inputRef.current?.focus();
    });
  }, []);

  const switchMode = useCallback(
    (next: CurioStageMode, shouldFocus = false) => {
      setAddErrorMessage(null);
      if (next !== "add") {
        setCandidates([]);
        setActiveCandidateIdx(-1);
      } else {
        setAddDomain((prev) => prev || defaultAddDomainForRoom(room));
      }
      setMode(next);
      if (shouldFocus) {
        focusInput();
      }
    },
    [room, setMode, focusInput]
  );

  // Debounced candidate lookup in Add mode (anchored overlay sheet — zero tray height change)
  useEffect(() => {
    if (mode !== "add") {
      setCandidates([]);
      setActiveCandidateIdx(-1);
      setIsLookingUp(false);
      return;
    }

    const q = addDraft.trim();
    if (
      q.length < 2 ||
      addDomain === "memo" ||
      addDomain === "msaid" ||
      addDomain === "wine" ||
      /^https?:\/\//i.test(q)
    ) {
      setCandidates([]);
      setActiveCandidateIdx(-1);
      setIsLookingUp(false);
      return;
    }

    let cancelled = false;
    const timer = window.setTimeout(async () => {
      setIsLookingUp(true);
      try {
        if (addDomain === "book") {
          const res = await apiFetch(
            `/api/v1/library/lookup?q=${encodeURIComponent(q)}`
          );
          if (!res.ok || cancelled) return;
          const data = await res.json();
          if (cancelled) return;
          const list = Array.isArray(data?.candidates) ? data.candidates : [];
          setCandidates(
            list.slice(0, 5).map((c: Record<string, unknown>, idx: number) => ({
              id: `book-${idx}-${String(c.isbn || c.title || idx)}`,
              title: String(c.title || ""),
              subtitle: [c.author, c.releaseYear || c.year].filter(Boolean).join(" · "),
              year:
                typeof c.releaseYear === "number"
                  ? c.releaseYear
                  : typeof c.year === "number"
                  ? c.year
                  : null,
              imageUrl: typeof c.coverUrl === "string" ? c.coverUrl : null,
              badge: "Book",
              payload: c,
            }))
          );
          setActiveCandidateIdx(-1);
        } else if (addDomain === "film") {
          const res = await apiFetch(
            `/api/v1/cinema/lookup?q=${encodeURIComponent(q)}`
          );
          if (!res.ok || cancelled) return;
          const data = await res.json();
          if (cancelled) return;
          const list = Array.isArray(data?.candidates) ? data.candidates : [];
          setCandidates(
            list.slice(0, 5).map((c: Record<string, unknown>, idx: number) => ({
              id: `film-${idx}-${String(c.tmdbId || c.title || idx)}`,
              title: String(c.title || ""),
              subtitle: [c.director, c.releaseYear].filter(Boolean).join(" · "),
              year: typeof c.releaseYear === "number" ? c.releaseYear : null,
              imageUrl: typeof c.posterUrl === "string" ? c.posterUrl : null,
              badge: "Film",
              payload: c,
            }))
          );
          setActiveCandidateIdx(-1);
        } else if (addDomain === "art") {
          const res = await apiFetch(
            `/api/v1/art/lookup?q=${encodeURIComponent(q)}`
          );
          if (!res.ok || cancelled) return;
          const data = await res.json();
          if (cancelled) return;
          const list = Array.isArray(data?.candidates) ? data.candidates : [];
          setCandidates(
            list.slice(0, 5).map((c: Record<string, unknown>, idx: number) => ({
              id: `art-${idx}-${String(c.canonicalExternalId || c.title || idx)}`,
              title: String(c.title || ""),
              subtitle: [c.artist, c.yearCreated, c.collectionOrMuseum].filter(Boolean).join(" · "),
              imageUrl: typeof c.heroImageUrl === "string" ? c.heroImageUrl : null,
              badge: "Art",
              payload: c,
            }))
          );
          setActiveCandidateIdx(-1);
        } else {
          const res = await apiFetch(
            `/api/v1/capture/suggest?q=${encodeURIComponent(q)}`
          );
          if (!res.ok || cancelled) return;
          const data = await res.json();
          if (cancelled) return;
          const list = Array.isArray(data?.suggestions) ? data.suggestions : [];
          setCandidates(
            list.slice(0, 5).map((s: Record<string, unknown>, idx: number) => ({
              id: `sug-${idx}-${String(s.saveId || s.canonicalUrl || idx)}`,
              title: String(s.title || ""),
              subtitle: typeof s.subtitle === "string" ? s.subtitle : null,
              imageUrl: typeof s.heroImageUrl === "string" ? s.heroImageUrl : null,
              badge: typeof s.badgeLabel === "string" ? s.badgeLabel : null,
              isExistingSave: Boolean(s.isExistingSave),
              existingSaveId: typeof s.saveId === "string" ? s.saveId : null,
              payload: s,
            }))
          );
          setActiveCandidateIdx(-1);
        }
      } catch {
        if (!cancelled) setCandidates([]);
      } finally {
        if (!cancelled) setIsLookingUp(false);
      }
    }, 220);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [mode, addDraft, addDomain]);

  const commitQuickAdd = useCallback(
    async (chosenCandidate?: QuickAddLookupCandidate | null) => {
      if (isSubmittingRef.current) return;
      if (chosenCandidate?.isExistingSave && chosenCandidate.existingSaveId) {
        setCandidates([]);
        setAddDraft("");
        if (onSelectExistingSave) {
          onSelectExistingSave(chosenCandidate.existingSaveId);
        } else {
          router.push(`/card/${chosenCandidate.existingSaveId}`);
        }
        return;
      }

      const rawText = (chosenCandidate?.title || addDraft).trim();
      if (!rawText) {
        if (addDomain === "msaid") {
          router.push("/m-said/capture");
          return;
        }
        setAddErrorMessage("Enter a title or URL first.");
        return;
      }

      isSubmittingRef.current = true;
      setIsSubmittingAdd(true);
      setAddErrorMessage(null);
      setAddStatusMessage(null);

      try {
        let res: Response;
        if (addDomain === "wine") {
          const parsed = parseWineDraft(rawText);
          res = await apiFetch("/api/v1/cellar", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              title: parsed.title,
              ...(parsed.vintage ? { vintage: parsed.vintage } : {}),
              bottleQty: addStance === "wishlist" ? 0 : 1,
            }),
          });
        } else if (addDomain === "book") {
          const p = chosenCandidate?.payload ?? {};
          const readingStatus =
            addStance === "wishlist"
              ? "WANT_TO_READ"
              : addStance === "owned"
              ? "READING"
              : "FINISHED";
          res = await apiFetch("/api/v1/library/books", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              title: (typeof p.title === "string" && p.title.trim()) || rawText,
              author: typeof p.author === "string" ? p.author : undefined,
              isbn: typeof p.isbn === "string" ? p.isbn : undefined,
              pageCount: typeof p.pageCount === "number" ? p.pageCount : undefined,
              publisher: typeof p.publisher === "string" ? p.publisher : undefined,
              year:
                typeof p.releaseYear === "number"
                  ? p.releaseYear
                  : typeof p.year === "number"
                  ? p.year
                  : undefined,
              coverUrl: typeof p.coverUrl === "string" ? p.coverUrl : undefined,
              summary: typeof p.summary === "string" ? p.summary : undefined,
              canonicalUrl:
                typeof p.canonicalUrl === "string" ? p.canonicalUrl : undefined,
              readingStatus,
              bookSource: addStance === "owned" ? "OWNED" : "READ_ONLINE",
            }),
          });
        } else if (addDomain === "film") {
          const p = chosenCandidate?.payload ?? {};
          const watchStatus =
            addStance === "wishlist" ? "WATCHLIST" : "WATCHED";
          res = await apiFetch("/api/v1/cinema/films", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              title: (typeof p.title === "string" && p.title.trim()) || rawText,
              director: typeof p.director === "string" ? p.director : undefined,
              releaseYear:
                typeof p.releaseYear === "number" ? p.releaseYear : undefined,
              runtimeMinutes:
                typeof p.runtimeMinutes === "number"
                  ? p.runtimeMinutes
                  : undefined,
              posterUrl: typeof p.posterUrl === "string" ? p.posterUrl : undefined,
              summary: typeof p.summary === "string" ? p.summary : undefined,
              canonicalUrl:
                typeof p.canonicalUrl === "string" ? p.canonicalUrl : undefined,
              tmdbId:
                p.tmdbId !== undefined && p.tmdbId !== null
                  ? String(p.tmdbId)
                  : undefined,
              watchStatus,
              isOwned: addStance === "owned",
            }),
          });
        } else if (addDomain === "art") {
          const p = chosenCandidate?.payload ?? {};
          const parts = !chosenCandidate ? rawText.split(/\s+[—–-]\s+/) : [];
          const parsedArtist =
            typeof p.artist === "string" && p.artist.trim()
              ? p.artist.trim()
              : parts.length >= 2
              ? parts[0].trim()
              : undefined;
          const parsedTitle =
            typeof p.title === "string" && p.title.trim()
              ? p.title.trim()
              : parts.length >= 2
              ? parts.slice(1).join(" — ").trim()
              : rawText;
          res = await apiFetch("/api/v1/art", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              title: parsedTitle,
              artist: parsedArtist,
              yearCreated: typeof p.yearCreated === "string" ? p.yearCreated : undefined,
              medium: typeof p.medium === "string" ? p.medium : undefined,
              dimensionsCm: typeof p.dimensionsCm === "string" ? p.dimensionsCm : undefined,
              movement: typeof p.movement === "string" ? p.movement : undefined,
              collectionOrMuseum:
                typeof p.collectionOrMuseum === "string" ? p.collectionOrMuseum : undefined,
              accessionNumber:
                typeof p.accessionNumber === "string" ? p.accessionNumber : undefined,
              iiifImageUrl: typeof p.iiifImageUrl === "string" ? p.iiifImageUrl : undefined,
              heroImageUrl: typeof p.heroImageUrl === "string" ? p.heroImageUrl : undefined,
              canonicalUrl: typeof p.canonicalUrl === "string" ? p.canonicalUrl : undefined,
              metObjectId: typeof p.metObjectId === "string" ? p.metObjectId : undefined,
              aicId: typeof p.aicId === "string" ? p.aicId : undefined,
              wikidataQid: typeof p.wikidataQid === "string" ? p.wikidataQid : undefined,
              stance: addStance,
            }),
          });
        } else if (addDomain === "msaid") {
          res = await apiFetch("/api/v1/capture/quote", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              quoteText: rawText,
              captureChannel: "command_stage",
            }),
          });
        } else {
          const p = chosenCandidate?.payload ?? {};
          const isMemo = addDomain === "memo";
          const isPlace = addDomain === "place";
          const targetInput =
            (typeof p.canonicalUrl === "string" && p.canonicalUrl) || rawText;
          res = await apiFetch("/api/v1/capture", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              input: targetInput,
              isPrivateMemo: isMemo,
              stance: isMemo ? "none" : addStance,
              wishlist: !isMemo && addStance === "wishlist",
              ...(isPlace
                ? {
                    boardContext: {
                      slug: "places",
                      title: "Places",
                      coreType: "PLACE",
                      typePathPrefix: "/place",
                    },
                  }
                : activeBoardContext && !isMemo
                ? {
                    listId: activeBoardContext.id,
                    boardContext: {
                      slug: activeBoardContext.slug,
                      title: activeBoardContext.title,
                      coreType: activeBoardContext.coreType,
                      typePathPrefix: activeBoardContext.typePathPrefix,
                    },
                  }
                : {}),
            }),
          });
        }

        const data = (await res.json().catch(() => ({}))) as Record<
          string,
          unknown
        >;
        if (!res.ok) {
          throw new Error(
            (typeof data.error === "string" && data.error) || "Failed to save item"
          );
        }

        if (!isMountedRef.current || typeof window === "undefined") return;
        setAddDraft("");
        setCandidates([]);
        setActiveCandidateIdx(-1);
        setAddStatusMessage(`Saved "${rawText.slice(0, 36)}"`);
        onItemCaptured?.({ domain: addDomain, response: data });
        void refreshShellNavMeta();
        if (statusClearTimerRef.current !== null) {
          clearTimeout(statusClearTimerRef.current);
        }
        statusClearTimerRef.current = setTimeout(() => {
          if (isMountedRef.current && typeof window !== "undefined") {
            setAddStatusMessage(null);
          }
        }, 3200);
      } catch (err: unknown) {
        if (isMountedRef.current && typeof window !== "undefined") {
          setAddErrorMessage(
            err instanceof Error ? err.message : "Failed to save item"
          );
        }
      } finally {
        isSubmittingRef.current = false;
        if (isMountedRef.current && typeof window !== "undefined") {
          setIsSubmittingAdd(false);
        }
      }
    },
    [
      addDraft,
      addDomain,
      addStance,
      activeBoardContext,
      onItemCaptured,
      onSelectExistingSave,
      refreshShellNavMeta,
      router,
    ]
  );

  const handlePaste = useCallback(
    async (e: React.ClipboardEvent<HTMLInputElement>) => {
      const items = e.clipboardData?.items;
      if (!items) return;
      for (let i = 0; i < items.length; i++) {
        const item = items[i];
        if (item.type.startsWith("image/")) {
          e.preventDefault();
          const file = item.getAsFile();
          if (!file) return;
          if (mode !== "add") {
            setMode("add");
            setAddDomain("auto");
          }
          setIsSubmittingAdd(true);
          setAddErrorMessage(null);
          try {
            const formData = new FormData();
            formData.append("file", file);
            const upRes = await apiFetch("/api/v1/upload/image", {
              method: "POST",
              body: formData,
            });
            const upData = await upRes.json().catch(() => ({}));
            if (!upRes.ok || !upData?.imageUrl) {
              throw new Error(upData?.error || "Image upload failed");
            }
            const capRes = await apiFetch("/api/v1/capture", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                input: "Pasted Image",
                heroImageUrl: upData.imageUrl,
                forcedTypePath: "/media/image",
                stance: addStance,
                wishlist: addStance === "wishlist",
              }),
            });
            const capData = await capRes.json().catch(() => ({}));
            if (!capRes.ok) {
              throw new Error(capData?.error || "Image capture failed");
            }
            setAddStatusMessage("Saved pasted image");
            onItemCaptured?.({ domain: "auto", response: capData });
          } catch (err: unknown) {
            setAddErrorMessage(
              err instanceof Error ? err.message : "Failed to save image"
            );
          } finally {
            setIsSubmittingAdd(false);
          }
          return;
        }
      }
    },
    [mode, setMode, addStance, onItemCaptured]
  );

  const toggleDictation = useCallback(() => {
    if (typeof window === "undefined") return;
    if (isDictating && speechRef.current) {
      speechRef.current.stop();
      setIsDictating(false);
      return;
    }
    const w = window as unknown as {
      SpeechRecognition?: new () => {
        continuous: boolean;
        interimResults: boolean;
        onresult: ((ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
        onend: (() => void) | null;
        onerror: (() => void) | null;
        start: () => void;
        stop: () => void;
      };
      webkitSpeechRecognition?: new () => {
        continuous: boolean;
        interimResults: boolean;
        onresult: ((ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
        onend: (() => void) | null;
        onerror: (() => void) | null;
        start: () => void;
        stop: () => void;
      };
    };
    const Ctor = w.SpeechRecognition || w.webkitSpeechRecognition;
    if (!Ctor) return;
    const rec = new Ctor();
    rec.continuous = false;
    rec.interimResults = false;
    rec.onresult = (ev) => {
      const transcript = ev.results?.[0]?.[0]?.transcript?.trim();
      if (!transcript) return;
      if (mode === "add") {
        setAddDraft((prev) => (prev ? `${prev} ${transcript}` : transcript));
      } else {
        if (mode === "browse") setMode("search");
        setSearchValue(searchValue ? `${searchValue} ${transcript}` : transcript);
      }
    };
    rec.onend = () => setIsDictating(false);
    rec.onerror = () => setIsDictating(false);
    speechRef.current = rec;
    setIsDictating(true);
    rec.start();
  }, [isDictating, mode, setMode, searchValue, setSearchValue]);

  // Guarded global keyboard & 2-step Escape stack
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;
      if (hasOpenModalOrMenu()) return;

      // Alt+1..7 switches Quick-Add domain composer when in add mode (never bare digits)
      if (mode === "add" && e.altKey && !e.metaKey && !e.ctrlKey) {
        const hit = QUICK_ADD_DOMAINS.find((d) => d.altKey === e.key);
        if (hit) {
          e.preventDefault();
          setAddDomain(hit.id);
          focusInput();
          return;
        }
      }

      if (e.key === "Escape") {
        // Step 1: close transient lookup candidate sheet first
        if (mode === "add" && candidates.length > 0) {
          e.preventDefault();
          setCandidates([]);
          setActiveCandidateIdx(-1);
          return;
        }
        // Step 2: return to Browse (keeping active search filters intact as tonal chips)
        if (mode !== "browse") {
          e.preventDefault();
          inputRef.current?.blur();
          switchMode("browse", false);
          return;
        }
      }

      if (isEditableElement(document.activeElement)) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;

      if (e.key === "/") {
        e.preventDefault();
        switchMode("search", true);
      } else if (e.key === "n" || e.key === "N") {
        e.preventDefault();
        switchMode("add", true);
      }
    };

    const onGlobalPaste = (e: ClipboardEvent) => {
      if (e.defaultPrevented || hasOpenModalOrMenu()) return;
      if (isEditableElement(document.activeElement)) return;
      const text = e.clipboardData?.getData("text/plain")?.trim();
      if (text && /^https?:\/\//i.test(text)) {
        e.preventDefault();
        setAddDomain("auto");
        setAddDraft(text);
        switchMode("add", true);
      }
    };

    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("paste", onGlobalPaste);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("paste", onGlobalPaste);
    };
  }, [mode, candidates.length, switchMode, focusInput]);

  const handleInputChange = (raw: string) => {
    // Prefix tokens (/wine , /book , /film , /place , /msaid , /memo , /url ) enter or switch Quick-Add composer
    for (const d of QUICK_ADD_DOMAINS) {
      if (raw.toLowerCase().startsWith(`${d.token} `)) {
        const rest = raw.slice(d.token.length + 1);
        setAddDomain(d.id);
        setAddDraft(rest);
        if (mode !== "add") {
          setMode("add");
        }
        return;
      }
    }

    if (mode === "add") {
      setAddDraft(raw);
      setAddErrorMessage(null);
    } else if (
      mode === "browse" &&
      typeof document !== "undefined" &&
      document.activeElement !== inputRef.current
    ) {
      setAddDraft(raw);
      setAddErrorMessage(null);
    } else {
      if (mode === "browse" && raw.trim().length > 0) {
        setMode("search");
      }
      setSearchValue(raw);
    }
  };

  const handleInputKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (mode === "add" || (mode === "browse" && addDraft.trim().length > 0)) {
      if (candidates.length > 0) {
        if (e.key === "ArrowDown") {
          e.preventDefault();
          setActiveCandidateIdx((prev) => (prev + 1) % candidates.length);
          return;
        }
        if (e.key === "ArrowUp") {
          e.preventDefault();
          setActiveCandidateIdx(
            (prev) => (prev - 1 + candidates.length) % candidates.length
          );
          return;
        }
      }
      if (e.key === "Enter") {
        e.preventDefault();
        const chosen =
          activeCandidateIdx >= 0 ? candidates[activeCandidateIdx] : null;
        void commitQuickAdd(chosen);
      }
    }
  };

  const handleFormSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (mode === "add" || (mode === "browse" && addDraft.trim().length > 0)) {
      const chosen =
        activeCandidateIdx >= 0 ? candidates[activeCandidateIdx] : null;
      void commitQuickAdd(chosen);
    }
  };

  const activeAddSpec =
    QUICK_ADD_DOMAINS.find((d) => d.id === addDomain) ?? QUICK_ADD_DOMAINS[0];

  const resolvedFacetCounts = facetCounts ?? shellFacetCounts;
  const resolvedPortalCounts = portalCounts ?? shellPortalCounts;
  const resolvedActivePortalId: ExperiencePortalId | null =
    activePortalId ??
    (room !== "home" && room !== "settings" ? room : null);
  const resolvedVaultCount = vaultCount ?? resolvedFacetCounts?.total;
  const resolvedIsVaultActive =
    isVaultActive ??
    (room === "home" &&
      resolvedActivePortalId === null &&
      activeBoardContext === null);

  const roomMeta = useMemo(() => {
    if (room === "home") {
      if (!resolvedActivePortalId) return null;
      const homePortal = EXPERIENCE_PORTALS.find(
        (p) => p.id === resolvedActivePortalId
      );
      return homePortal
        ? {
            label: homePortal.shortLabel,
            hex: homePortal.hex,
            glyph: homePortal.glyph,
            seed: homePortal.seed,
          }
        : null;
    }
    if (room === "settings") {
      return {
        label: "Settings",
        hex: "#C88E3E",
        glyph: "settings" as const,
        seed: "curio-room-settings",
      };
    }
    const portal = EXPERIENCE_PORTALS.find((p) => p.id === room);
    return portal
      ? {
          label: portal.label,
          hex: portal.hex,
          glyph: portal.glyph,
          seed: portal.seed,
        }
      : null;
  }, [room, resolvedActivePortalId]);

  const placeholderText = useMemo(() => {
    if (mode === "add") return activeAddSpec.placeholder;
    if (room === "cellar") return "Press / to filter wines, or N to add a bottle...";
    if (room === "library")
      return "Press / to filter 3D book spines live, or N to log a book...";
    if (room === "cinema")
      return "Press / to filter 3D cinema posters live, or N to log a film...";
    if (room === "music")
      return "Press / to filter artists, albums & concerts, or N to save to Curio...";
    if (room === "art")
      return "Press / to filter artworks, prints & artists, or N to add a piece...";
    if (room === "settings")
      return "Press / to filter settings & connectors, or ⌘K to teleport...";
    const totalLabel =
      resolvedFacetCounts?.total !== undefined
        ? `${resolvedFacetCounts.total.toLocaleString()} items`
        : "archive";
    return `Press / to search ${totalLabel}, or N to add (try /wine, /book, /memo)...`;
  }, [mode, activeAddSpec.placeholder, room, resolvedFacetCounts?.total]);

  const hasNonDefaultFilters =
    filters.scope !== "all" ||
    filters.stance !== "all" ||
    filters.missingPhoto ||
    filters.memosOnly ||
    Boolean(filters.consumptionState) ||
    filters.minRating !== null ||
    filters.sort !== "relevance" ||
    searchValue.trim().length > 0;

  const handleResetSearch = () => {
    setSearchValue("");
    setFilters(DEFAULT_CURIO_SEARCH_FILTERS);
  };

  const handleSwitchToGlobalSearch = () => {
    const q = searchValue.trim();
    const target = q ? `/?mode=search&q=${encodeURIComponent(q)}` : "/?mode=search";
    startAspectTransition(() => {
      router.push(target);
    });
  };

  return (
    <header
      ref={stageRef}
      data-testid="curio-command-stage"
      data-stage-room={room}
      data-stage-mode={mode}
      className="sticky top-0 z-30 bg-background border-b border-border"
    >
      <div className="max-w-[1600px] mx-auto relative">
        {/* Row 0: Single Persistent Entry Bar (48px mobile / 56px desktop) with ONE mounted <input> */}
        <div className="h-12 md:h-[56px] px-3 sm:px-4 flex items-center gap-2 sm:gap-3">
          {/* Mobile (<768px): Single sticky Curio Directory trigger across ALL rooms (single wordmark instance per breakpoint) */}
          <button
            type="button"
            onClick={() => {
              if (onOpenMobileDirectory) {
                onOpenMobileDirectory();
              } else {
                openMobileDirectory(resolvedActivePortalId);
              }
            }}
            aria-label="Open Curio directory"
            data-testid="mobile-directory-trigger"
            className="md:hidden inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-[12px] bg-secondary text-foreground text-xs font-semibold shrink-0"
          >
            {roomMeta && (
              <MicroPebbleBadge
                seed={roomMeta.seed}
                hex={roomMeta.hex}
                glyph={roomMeta.glyph}
                size={18}
              />
            )}
            <span className="truncate max-w-[104px]">
              {room === "home"
                ? mobileBoardLabel
                : roomMeta?.label ?? mobileBoardLabel}
            </span>
            {(() => {
              const count =
                room === "home"
                  ? mobileBoardCount
                  : resolvedActivePortalId
                  ? resolvedPortalCounts[resolvedActivePortalId]
                  : undefined;
              return typeof count === "number" ? (
                <span className="font-mono tabular-nums text-muted-foreground">
                  {count.toLocaleString()}
                </span>
              ) : null;
            })()}
            <ChevronDown
              className="w-3.5 h-3.5 text-muted-foreground"
              aria-hidden="true"
            />
          </button>

          {/* Desktop (>=768px): Single fixed Curio wordmark across ALL rooms */}
          <Link
            href="/"
            onClick={(e) => {
              if (
                e.metaKey ||
                e.ctrlKey ||
                e.shiftKey ||
                e.altKey ||
                e.button !== 0
              ) {
                return;
              }
              if (room === "home") {
                if (mode !== "browse") {
                  e.preventDefault();
                  switchMode("browse", false);
                  return;
                }
                if (onSelectVault) {
                  const handled = onSelectVault();
                  if (handled === true) {
                    e.preventDefault();
                  }
                }
                return;
              }
              e.preventDefault();
              startAspectTransition(() => {
                router.push("/");
              });
            }}
            className="hidden md:inline-flex items-center shrink-0"
            aria-label="Curio Home"
          >
            <CurioLogo variant="full" size={24} />
          </Link>

          {/* Single Continuously Mounted <input> across Browse | Search | Add */}
          <form
            onSubmit={handleFormSubmit}
            className="asp-omnibox flex-1 min-w-0 py-1.5 px-3"
          >
            <span
              className="relative w-3.5 h-3.5 shrink-0 inline-flex items-center justify-center"
              aria-hidden="true"
            >
              <Search
                className={`curio-omni-icon absolute inset-0 w-3.5 h-3.5 text-muted-foreground ${
                  mode === "add" ? "opacity-0" : "opacity-100"
                }`}
              />
              <Plus
                className={`curio-omni-icon absolute inset-0 w-3.5 h-3.5 text-[var(--brand)] ${
                  mode === "add" ? "opacity-100" : "opacity-0"
                }`}
              />
            </span>
            <input
              ref={inputRef}
              type="text"
              value={inputValue}
              data-testid="stage-omni-input"
              aria-label="Capture or command"
              placeholder={placeholderText}
              onFocus={() => {
                if (mode === "browse" && addDraft.length === 0) {
                  setMode("search");
                }
              }}
              onChange={(e) => handleInputChange(e.target.value)}
              onKeyDown={handleInputKeyDown}
              onPaste={(e) => void handlePaste(e)}
              className="w-full min-w-0 bg-transparent border-none outline-none text-xs text-foreground placeholder:text-muted-foreground"
            />

            {inputValue.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  if (mode === "add" || addDraft.length > 0) {
                    setAddDraft("");
                    setCandidates([]);
                  } else {
                    setSearchValue("");
                  }
                  focusInput();
                }}
                aria-label="Clear input"
                className="p-0.5 rounded-md text-muted-foreground hover:text-foreground shrink-0"
              >
                <X className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            )}

            {speechSupported && (
              <button
                type="button"
                onClick={toggleDictation}
                aria-label={isDictating ? "Stop voice dictation" : "Voice dictation"}
                className={`hidden sm:inline-flex p-0.5 rounded-md shrink-0 transition-colors ${
                  isDictating
                    ? "text-[var(--brand)]"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                {isDictating ? (
                  <MicOff className="w-3.5 h-3.5" aria-hidden="true" />
                ) : (
                  <Mic className="w-3.5 h-3.5" aria-hidden="true" />
                )}
              </button>
            )}

            <span className="hidden xl:inline-flex font-mono tabular-nums text-xs text-muted-foreground shrink-0">
              {mode === "browse" ? "/ · N" : "Esc"}
            </span>
          </form>

          {/* Desktop 3-Verb Mode Switcher */}
          <div
            className="curio-desktop-mode-rail hidden md:inline-flex asp-connected-group shrink-0"
            role="tablist"
            aria-label="Stage mode"
          >
            <button
              type="button"
              role="tab"
              aria-selected={mode === "browse"}
              data-active={mode === "browse"}
              data-testid="stage-browse-trigger"
              onClick={() => switchMode("browse", false)}
              className={`asp-connected-btn${mode === "browse" ? " active" : ""}`}
            >
              {room === "home" ? "Browse" : "Stage"}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === "search"}
              data-active={mode === "search"}
              data-testid="stage-search-trigger"
              onClick={() => switchMode("search", true)}
              className={`asp-connected-btn${mode === "search" ? " active" : ""}`}
            >
              Search
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === "add"}
              data-active={mode === "add"}
              data-testid="stage-add-trigger"
              onClick={() => switchMode("add", true)}
              className={`asp-connected-btn${mode === "add" ? " active" : ""}`}
            >
              + Add
            </button>
          </div>

          {/* Mobile Quick-Add toggle (hidden below sm on standalone rooms that already expose a primary + CTA) */}
          <button
            type="button"
            onClick={() =>
              mode === "add"
                ? switchMode("browse", false)
                : switchMode("add", true)
            }
            aria-label={mode === "add" ? "Close quick add" : "Quick add item"}
            className={`${
              room !== "home" && trailingActionsSlot
                ? "hidden sm:inline-flex md:hidden"
                : "md:hidden"
            } p-2 rounded-[12px] text-xs font-mono shrink-0 ${
              mode === "add"
                ? "bg-[var(--brand)] text-[var(--brand-foreground)]"
                : "bg-secondary text-foreground"
            }`}
          >
            <Plus className="w-4 h-4" aria-hidden="true" />
          </button>

          {/* Global ⌘K Teleport Trigger */}
          <button
            type="button"
            onClick={openCommandPalette}
            aria-label="Open Command Palette (⌘K)"
            title="Teleport (⌘K)"
            data-testid="stage-cmdk-trigger"
            className="hidden sm:inline-flex items-center gap-1 px-2.5 py-1.5 rounded-[12px] bg-secondary text-xs font-mono text-muted-foreground hover:text-foreground transition-colors shrink-0"
          >
            <Command className="w-3.5 h-3.5" aria-hidden="true" />
            <span>K</span>
          </button>

          {/* Read-only /curio/music link to Homepage /music DJ */}
          {room === "music" && (
            <a
              href={resolveHomepageDjHref()}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-[12px] bg-[var(--brand)] text-[var(--brand-foreground)] text-xs font-mono shrink-0"
            >
              <span>Open DJ</span>
              <ExternalLink className="w-3 h-3" aria-hidden="true" />
            </a>
          )}

          {trailingActionsSlot}

          {room !== "settings" && (
            <Link
              href="/settings"
              aria-label="Open Settings"
              title="Settings"
              className="p-2 rounded-[12px] bg-secondary text-muted-foreground hover:text-foreground transition-colors shrink-0"
            >
              <Settings className="w-4 h-4" aria-hidden="true" />
            </Link>
          )}
        </div>

        {/* Desktop / Home: Fixed 88px grid-area: 1 / 1 Stage Tray (CLS = 0.000) */}
        {room === "home" && (
          <div
            data-testid="curio-zero-cls-tray"
            className="hidden md:grid curio-stage-tray border-t border-border"
          >
            {/* Layer 1: Browse (Experiences Dock + Row-2 Boards & Trailing View Switch) */}
            <div
              data-testid="stage-layer-browse"
              className="curio-stage-layer"
              data-hidden={mode !== "browse"}
              aria-hidden={mode !== "browse"}
              inert={mode !== "browse"}
            >
              <div className="flex items-center justify-between gap-2 min-w-0">
                <ExperiencesDock
                  activePortalId={resolvedActivePortalId}
                  isVaultActive={resolvedIsVaultActive}
                  vaultCount={resolvedVaultCount}
                  counts={resolvedPortalCounts}
                  onSelectVault={onSelectVault}
                  onSelectPortal={onSelectPortal}
                />
                {hasNonDefaultFilters && (
                  <button
                    type="button"
                    onClick={() => switchMode("search", true)}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[16px] bg-[var(--brand-soft)] text-[var(--brand)] text-xs font-mono shrink-0"
                  >
                    <span>Filters active</span>
                    <span
                      role="button"
                      tabIndex={0}
                      aria-label="Clear active filters"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleResetSearch();
                      }}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.stopPropagation();
                          handleResetSearch();
                        }
                      }}
                      className="hover:opacity-75"
                    >
                      ×
                    </span>
                  </button>
                )}
              </div>
              <div className="curio-row-stagger pt-1 border-t border-border min-w-0">
                {browseRow2Slot}
              </div>
            </div>

            {/* Layer 2: Search (Connected Scopes + Adaptive Server-Counted Facets) */}
            <div
              data-testid="stage-layer-search"
              className="curio-stage-layer"
              data-hidden={mode !== "search"}
              aria-hidden={mode !== "search"}
              inert={mode !== "search"}
            >
              <SearchFilterRail
                room="home"
                enableStreamTestIds
                filters={filters}
                onChange={setFilters}
                facetCounts={resolvedFacetCounts}
                activeBoardTitle={activeBoardContext?.title ?? null}
                activeBoardCount={activeBoardCount}
                resultCount={searchResultCount}
                isSearching={isSearching}
                showCloset={showCloset}
                onToggleCloset={onToggleCloset}
                closetCount={closetCount}
                showMyStuff={showMyStuff}
                onToggleMyStuff={onToggleMyStuff}
                myStuffCount={myStuffCount}
                showWearLogs={showWearLogs}
                onToggleWearLogs={onToggleWearLogs}
                wearLogCount={wearLogCount}
                onOpenPlacesMap={onOpenPlacesMap}
                onReset={hasNonDefaultFilters ? handleResetSearch : undefined}
              />
            </div>

            {/* Layer 3: Quick-Add (Domain Composers + Stance / Shortcut Telemetry) */}
            <div
              data-testid="stage-layer-add"
              className="curio-stage-layer"
              data-hidden={mode !== "add"}
              aria-hidden={mode !== "add"}
              inert={mode !== "add"}
            >
              <QuickAddRail
                domain={addDomain}
                onDomainChange={(d) => {
                  setAddDomain(d);
                  focusInput();
                }}
                stance={addStance}
                onStanceChange={setAddStance}
                isSubmitting={isSubmittingAdd}
                isLookingUp={isLookingUp}
                statusMessage={addStatusMessage}
                errorMessage={addErrorMessage}
                onSubmitNow={() => void commitQuickAdd(null)}
              />
            </div>
          </div>
        )}

        {/* Rooms (/cellar, /library, /cinema, /music, /art, /settings): Persistent 1-Click Experiences Dock (md:+, 44px fixed flow -> 0px CLS) + Anchored Search/Add Overlay Rail */}
        {room !== "home" && (
          <>
            <div
              data-testid="curio-room-experiences-bar"
              className="curio-room-dock-row hidden md:flex h-11 px-4 items-center justify-between gap-2 border-t border-border"
              data-hidden={mode !== "browse"}
              aria-hidden={mode !== "browse"}
              inert={mode !== "browse"}
            >
              <ExperiencesDock
                activePortalId={resolvedActivePortalId}
                isVaultActive={false}
                vaultCount={resolvedVaultCount}
                counts={resolvedPortalCounts}
                onSelectPortal={onSelectPortal}
              />
              {searchValue.trim().length > 0 && (
                <button
                  type="button"
                  onClick={() => switchMode("search", true)}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[16px] bg-[var(--brand-soft)] text-[var(--brand)] text-xs font-mono shrink-0"
                >
                  <span>Filter active</span>
                  <span
                    role="button"
                    tabIndex={0}
                    aria-label="Clear active filter"
                    onClick={(e) => {
                      e.stopPropagation();
                      setSearchValue("");
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.stopPropagation();
                        setSearchValue("");
                      }
                    }}
                    className="hover:opacity-75"
                  >
                    ×
                  </span>
                </button>
              )}
            </div>

            <div
              data-testid="curio-room-overlay-rail"
              className="curio-room-overlay-rail px-4 py-2"
              data-hidden={mode === "browse"}
              aria-hidden={mode === "browse"}
              inert={mode === "browse"}
            >
              {mode === "add" ? (
                <QuickAddRail
                  domain={addDomain}
                  onDomainChange={(d) => {
                    setAddDomain(d);
                    focusInput();
                  }}
                  stance={addStance}
                  onStanceChange={setAddStance}
                  isSubmitting={isSubmittingAdd}
                  isLookingUp={isLookingUp}
                  statusMessage={addStatusMessage}
                  errorMessage={addErrorMessage}
                  onSubmitNow={() => void commitQuickAdd(null)}
                />
              ) : (
                <SearchFilterRail
                  room={room}
                  filters={filters}
                  onChange={setFilters}
                  facetCounts={resolvedFacetCounts}
                  resultCount={searchResultCount}
                  isSearching={isSearching}
                  roomFacets={roomFacets}
                  onSwitchToGlobalVaultSearch={handleSwitchToGlobalSearch}
                  onReset={
                    searchValue.trim().length > 0
                      ? () => setSearchValue("")
                      : undefined
                  }
                />
              )}

              {mode === "add" && candidates.length > 0 && (
                <div
                  data-testid="curio-lookup-sheet"
                  role="listbox"
                  aria-label="Lookup candidates"
                  className="curio-overlay-sheet p-2 divide-y divide-border"
                >
                  {candidates.map((cand, idx) => {
                    const active = idx === activeCandidateIdx;
                    return (
                      <button
                        key={cand.id}
                        type="button"
                        role="option"
                        aria-selected={active}
                        onMouseEnter={() => setActiveCandidateIdx(idx)}
                        onClick={() => void commitQuickAdd(cand)}
                        className={`w-full px-3 py-2 rounded-[10px] flex items-center justify-between gap-3 text-left text-xs transition-colors ${
                          active ? "bg-secondary" : "hover:bg-secondary/70"
                        }`}
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          {cand.imageUrl ? (
                            <img
                              src={cand.imageUrl}
                              alt=""
                              className="w-7 h-9 rounded-md object-cover shrink-0 bg-secondary"
                            />
                          ) : (
                            <span className="w-7 h-9 rounded-md bg-secondary flex items-center justify-center shrink-0">
                              <ImageIcon
                                className="w-3.5 h-3.5 text-muted-foreground"
                                aria-hidden="true"
                              />
                            </span>
                          )}
                          <div className="min-w-0">
                            <div className="font-semibold text-foreground truncate">
                              {cand.title}
                            </div>
                            {cand.subtitle && (
                              <div className="text-muted-foreground truncate">
                                {cand.subtitle}
                              </div>
                            )}
                          </div>
                        </div>
                        <span className="font-mono text-[var(--brand)] shrink-0">
                          {cand.isExistingSave ? "Open Saved →" : "↵ Save"}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </>
        )}

        {/* Mobile (<768px) Horizontal pan-x Search / Add Rails on Home */}
        {room === "home" && mode !== "browse" && (
          <div className="md:hidden px-3 py-2 border-t border-border bg-card">
            {mode === "search" ? (
              <SearchFilterRail
                room="home"
                filters={filters}
                onChange={setFilters}
                facetCounts={resolvedFacetCounts}
                activeBoardTitle={activeBoardContext?.title ?? null}
                activeBoardCount={activeBoardCount}
                resultCount={searchResultCount}
                isSearching={isSearching}
                showCloset={showCloset}
                onToggleCloset={onToggleCloset}
                closetCount={closetCount}
                showMyStuff={showMyStuff}
                onToggleMyStuff={onToggleMyStuff}
                myStuffCount={myStuffCount}
                showWearLogs={showWearLogs}
                onToggleWearLogs={onToggleWearLogs}
                wearLogCount={wearLogCount}
                onOpenPlacesMap={onOpenPlacesMap}
                onReset={hasNonDefaultFilters ? handleResetSearch : undefined}
              />
            ) : (
              <QuickAddRail
                domain={addDomain}
                onDomainChange={(d) => {
                  setAddDomain(d);
                  focusInput();
                }}
                stance={addStance}
                onStanceChange={setAddStance}
                isSubmitting={isSubmittingAdd}
                isLookingUp={isLookingUp}
                statusMessage={addStatusMessage}
                errorMessage={addErrorMessage}
                onSubmitNow={() => void commitQuickAdd(null)}
              />
            )}
          </div>
        )}

        {/* Anchored Lookup Candidate Sheet on Home (position: absolute; top: 100% -> 0px tray growth) */}
        {room === "home" && mode === "add" && candidates.length > 0 && (
          <div
            data-testid="curio-lookup-sheet"
            role="listbox"
            aria-label="Lookup candidates"
            className="curio-overlay-sheet p-2 divide-y divide-border"
          >
            {candidates.map((cand, idx) => {
              const active = idx === activeCandidateIdx;
              return (
                <button
                  key={cand.id}
                  type="button"
                  role="option"
                  aria-selected={active}
                  onMouseEnter={() => setActiveCandidateIdx(idx)}
                  onClick={() => void commitQuickAdd(cand)}
                  className={`w-full px-3 py-2 rounded-[10px] flex items-center justify-between gap-3 text-left text-xs transition-colors ${
                    active ? "bg-secondary" : "hover:bg-secondary/70"
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    {cand.imageUrl ? (
                      <img
                        src={cand.imageUrl}
                        alt=""
                        className="w-7 h-9 rounded-md object-cover shrink-0 bg-secondary"
                      />
                    ) : (
                      <span className="w-7 h-9 rounded-md bg-secondary flex items-center justify-center shrink-0">
                        <ImageIcon
                          className="w-3.5 h-3.5 text-muted-foreground"
                          aria-hidden="true"
                        />
                      </span>
                    )}
                    <div className="min-w-0">
                      <div className="font-semibold text-foreground truncate">
                        {cand.title}
                      </div>
                      {cand.subtitle && (
                        <div className="text-muted-foreground truncate">
                          {cand.subtitle}
                        </div>
                      )}
                    </div>
                  </div>
                  <span className="font-mono text-[var(--brand)] shrink-0">
                    {cand.isExistingSave ? "Open Saved →" : "↵ Save"}
                  </span>
                </button>
              );
            })}
          </div>
        )}

        {isSubmittingAdd && (
          <div className="sr-only" role="status">
            <Loader2 className="w-3 h-3 animate-spin" />
            Saving item...
          </div>
        )}
      </div>
    </header>
  );
}
