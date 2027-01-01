"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Frame,
  LayoutGrid,
  List,
  Plus,
  Search,
  SlidersHorizontal,
  Upload,
  X,
} from "lucide-react";
import { apiFetch } from "@/lib/apiClient";
import type { CardData } from "@/components/cards/PolymorphicCard";
import { CardLightboxModal } from "@/components/lightbox/CardLightboxModal";
import { CurioAppShell } from "@/components/navigation/CurioAppShell";
import { CurioCommandStage } from "@/components/navigation/CurioCommandStage";
import type { RoomFacetChip } from "@/components/navigation/SearchFilterRail";
import { AuthModal } from "@/components/auth/AuthModal";
import type { ArtFormat, ArtPieceView, ArtSortMode, ArtStats } from "@/lib/v2/api/art";

type StanceFilter = "all" | "owned" | "wishlist" | "liked";
type FramingFilter = "all" | "framed" | "unframed";
type ViewMode = "wall" | "catalog";

const PREFS_KEY = "curio_art_prefs_v1";

const FORMAT_LABELS: Record<string, string> = {
  original: "Original",
  print: "Print / Edition",
  photography: "Photography",
  engraving: "Engraving / Embossing",
  sculpture: "Sculpture",
  textile: "Textile / Embroidery",
  poster: "Poster",
  drawing: "Drawing / Sketch",
  mixed_media: "Mixed Media",
  architecture: "Architecture",
  other: "Other",
};

interface ArtLookupCandidate {
  title: string;
  artist?: string;
  yearCreated?: string;
  medium?: string;
  dimensionsCm?: string;
  movement?: string;
  collectionOrMuseum?: string;
  accessionNumber?: string;
  iiifImageUrl?: string;
  heroImageUrl?: string | null;
  canonicalUrl?: string;
  metObjectId?: string;
  aicId?: string;
  wikidataQid?: string;
}

function formatPrice(cents: number | null, currency?: string | null): string {
  if (typeof cents !== "number" || !Number.isFinite(cents)) return "—";
  return `${(cents / 100).toFixed(cents % 100 === 0 ? 0 : 2)} ${currency || "EUR"}`;
}

export function PersonalArtGalleryView() {
  const [pieces, setPieces] = useState<ArtPieceView[]>([]);
  const [stats, setStats] = useState<ArtStats | null>(null);
  const [artists, setArtists] = useState<string[]>([]);
  const [formats, setFormats] = useState<string[]>([]);
  const [rooms, setRooms] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [isAuthOpen, setIsAuthOpen] = useState(false);

  // Persisted prefs (survive reload & filter clear)
  const [stanceFilter, setStanceFilter] = useState<StanceFilter>("all");
  const [viewMode, setViewMode] = useState<ViewMode>("wall");
  const [sortBy, setSortBy] = useState<ArtSortMode>("acquired_desc");

  // Ephemeral filters
  const [formatFilter, setFormatFilter] = useState<string>("all");
  const [framingFilter, setFramingFilter] = useState<FramingFilter>("all");
  const [artistFilter, setArtistFilter] = useState<string>("all");
  const [roomFilter, setRoomFilter] = useState<string>("all");
  const [includeArchitecture, setIncludeArchitecture] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false);

  const [lightboxCard, setLightboxCard] = useState<CardData | null>(null);
  const [uploadingId, setUploadingId] = useState<string | null>(null);
  const [bannerNotice, setBannerNotice] = useState<string | null>(null);
  const quickFileInputRef = useRef<HTMLInputElement | null>(null);
  const pendingUploadPieceIdRef = useRef<string | null>(null);

  // Add Piece modal
  const [addOpen, setAddOpen] = useState(false);
  const [addSubmitting, setAddSubmitting] = useState(false);
  const [addLookupQuery, setAddLookupQuery] = useState("");
  const [lookupResults, setLookupResults] = useState<ArtLookupCandidate[]>([]);
  const [lookupBusy, setLookupBusy] = useState(false);
  const addDialogRef = useRef<HTMLDialogElement | null>(null);
  const [newPiece, setNewPiece] = useState({
    title: "",
    artist: "",
    stance: "owned" as "owned" | "wishlist" | "saved_ref",
    artFormat: "print" as ArtFormat,
    yearCreated: "",
    medium: "",
    dimensionsCm: "",
    edition: "",
    framed: false,
    frameDetails: "",
    provenance: "",
    locationLabel: "",
    acquiredAt: "",
    pricePaid: "",
    pricePaidCurrency: "EUR",
    signed: false,
    certificateOfAuthenticity: false,
    heroImageUrl: "",
    canonicalUrl: "",
    personalNotes: "",
    collectionOrMuseum: "",
    accessionNumber: "",
    iiifImageUrl: "",
    metObjectId: "",
    aicId: "",
    wikidataQid: "",
  });

  // Load persisted prefs once
  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(PREFS_KEY);
      if (!raw) return;
      const p = JSON.parse(raw) as Partial<{
        viewMode: ViewMode;
        sortBy: ArtSortMode;
        stanceFilter: StanceFilter;
      }>;
      if (p.viewMode === "wall" || p.viewMode === "catalog") setViewMode(p.viewMode);
      if (
        p.sortBy === "recent" ||
        p.sortBy === "acquired_desc" ||
        p.sortBy === "artist_asc" ||
        p.sortBy === "title_asc" ||
        p.sortBy === "year_desc"
      ) {
        setSortBy(p.sortBy);
      }
      if (
        p.stanceFilter === "all" ||
        p.stanceFilter === "owned" ||
        p.stanceFilter === "wishlist" ||
        p.stanceFilter === "liked"
      ) {
        setStanceFilter(p.stanceFilter);
      }
    } catch {
      // ignore invalid prefs
    }
  }, []);

  useEffect(() => {
    try {
      window.localStorage.setItem(
        PREFS_KEY,
        JSON.stringify({ viewMode, sortBy, stanceFilter })
      );
    } catch {
      // ignore storage errors
    }
  }, [viewMode, sortBy, stanceFilter]);

  const fetchArt = useCallback(async () => {
    setLoading(true);
    try {
      const sp = new URLSearchParams();
      if (includeArchitecture) sp.set("includeArchitecture", "true");
      const res = await apiFetch(`/api/v1/art?${sp.toString()}`);
      if (res.status === 401) {
        setIsAuthOpen(true);
        return;
      }
      const data = await res.json().catch(() => ({}));
      if (res.ok && Array.isArray(data.pieces)) {
        setPieces(data.pieces);
        setStats(data.stats ?? null);
        setArtists(Array.isArray(data.facetsOptions?.artists) ? data.facetsOptions.artists : []);
        setFormats(Array.isArray(data.facetsOptions?.formats) ? data.facetsOptions.formats : []);
        setRooms(Array.isArray(data.facetsOptions?.rooms) ? data.facetsOptions.rooms : []);
      }
    } finally {
      setLoading(false);
    }
  }, [includeArchitecture]);

  useEffect(() => {
    void fetchArt();
  }, [fetchArt]);

  useEffect(() => {
    const dlg = addDialogRef.current;
    if (!dlg) return;
    if (addOpen && !dlg.open) dlg.showModal();
    else if (!addOpen && dlg.open) dlg.close();
  }, [addOpen]);

  // Museum lookup inside Add dialog
  useEffect(() => {
    if (!addOpen) return;
    const q = addLookupQuery.trim();
    if (q.length < 2) {
      setLookupResults([]);
      return;
    }
    let cancelled = false;
    const t = window.setTimeout(async () => {
      setLookupBusy(true);
      try {
        const res = await apiFetch(`/api/v1/art/lookup?q=${encodeURIComponent(q)}`);
        const data = await res.json().catch(() => ({}));
        if (!cancelled && res.ok && Array.isArray(data.candidates)) {
          setLookupResults(data.candidates);
        }
      } finally {
        if (!cancelled) setLookupBusy(false);
      }
    }, 280);
    return () => {
      cancelled = true;
      window.clearTimeout(t);
    };
  }, [addOpen, addLookupQuery]);

  const filteredPieces = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const out = pieces.filter((p) => {
      if (stanceFilter === "owned" && p.stance !== "owned") return false;
      if (stanceFilter === "wishlist" && p.stance !== "wishlist") return false;
      if (stanceFilter === "liked" && (p.stance === "owned" || p.stance === "wishlist")) return false;
      if (formatFilter !== "all" && p.artFormat !== formatFilter && p.subtype !== formatFilter) {
        return false;
      }
      if (framingFilter === "framed" && p.framed !== true) return false;
      if (framingFilter === "unframed" && p.framed === true) return false;
      if (artistFilter !== "all" && (p.artist ?? "") !== artistFilter) return false;
      if (roomFilter !== "all" && (p.locationLabel ?? "") !== roomFilter) return false;
      if (q) {
        const hay = [
          p.title,
          p.artist,
          p.medium,
          p.provenance,
          p.collectionOrMuseum,
          p.locationLabel,
          p.edition,
          p.frameDetails,
          p.personalNotes,
          p.tags.join(" "),
        ]
          .filter(Boolean)
          .join(" ")
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    out.sort((a, b) => {
      if (sortBy === "acquired_desc") {
        const da = a.acquiredAt ?? "";
        const db = b.acquiredAt ?? "";
        if (da !== db) return db.localeCompare(da);
        return b.createdAt.localeCompare(a.createdAt);
      }
      if (sortBy === "artist_asc") {
        const aa = (a.artist ?? "zzz").toLowerCase();
        const ab = (b.artist ?? "zzz").toLowerCase();
        if (aa !== ab) return aa.localeCompare(ab);
        return a.title.localeCompare(b.title);
      }
      if (sortBy === "title_asc") return a.title.localeCompare(b.title);
      if (sortBy === "year_desc") return (b.year ?? -9999) - (a.year ?? -9999);
      return b.createdAt.localeCompare(a.createdAt);
    });
    return out;
  }, [
    pieces,
    stanceFilter,
    formatFilter,
    framingFilter,
    artistFilter,
    roomFilter,
    searchQuery,
    sortBy,
  ]);

  const clearFilters = () => {
    setFormatFilter("all");
    setFramingFilter("all");
    setArtistFilter("all");
    setRoomFilter("all");
    setSearchQuery("");
    // Intentionally preserves sortBy, viewMode, and stanceFilter
  };

  const hasActiveFilters =
    formatFilter !== "all" ||
    framingFilter !== "all" ||
    artistFilter !== "all" ||
    roomFilter !== "all" ||
    searchQuery.trim().length > 0;

  const roomFacets = useMemo<RoomFacetChip[]>(
    () => [
      {
        id: "owned",
        label: "Owned",
        count: stats?.ownedCount,
        active: stanceFilter === "owned",
        onToggle: () => setStanceFilter((s) => (s === "owned" ? "all" : "owned")),
      },
      {
        id: "wishlist",
        label: "Wishlist",
        count: stats?.wishlistCount,
        active: stanceFilter === "wishlist",
        onToggle: () => setStanceFilter((s) => (s === "wishlist" ? "all" : "wishlist")),
      },
      {
        id: "liked",
        label: "Liked",
        count: stats?.likedCount,
        active: stanceFilter === "liked",
        onToggle: () => setStanceFilter((s) => (s === "liked" ? "all" : "liked")),
      },
      {
        id: "framed",
        label: "Framed",
        count: stats?.framedCount,
        active: framingFilter === "framed",
        onToggle: () => setFramingFilter((f) => (f === "framed" ? "all" : "framed")),
      },
      {
        id: "arch",
        label: "Include Architecture",
        active: includeArchitecture,
        onToggle: () => setIncludeArchitecture((v) => !v),
      },
    ],
    [stats, stanceFilter, framingFilter, includeArchitecture]
  );

  const handleQuickUploadFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    const id = pendingUploadPieceIdRef.current;
    if (!file || !id) return;
    setUploadingId(id);
    setBannerNotice(null);
    try {
      const fd = new FormData();
      fd.append("file", file);
      const res = await apiFetch(`/api/v1/art/${encodeURIComponent(id)}/image`, {
        method: "POST",
        body: fd,
      });
      const json = await res.json().catch(() => ({}));
      if (res.ok) {
        setBannerNotice("Photo uploaded.");
        await fetchArt();
      } else {
        setBannerNotice(json.error || "Upload failed.");
      }
    } finally {
      setUploadingId(null);
      pendingUploadPieceIdRef.current = null;
      if (quickFileInputRef.current) quickFileInputRef.current.value = "";
    }
  };

  const handleCreatePiece = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newPiece.title.trim() || addSubmitting) return;
    setAddSubmitting(true);
    setBannerNotice(null);
    try {
      const parsedPrice = newPiece.pricePaid.trim() ? Number(newPiece.pricePaid.trim()) : NaN;
      const res = await apiFetch("/api/v1/art", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: newPiece.title.trim(),
          artist: newPiece.artist.trim() || undefined,
          stance: newPiece.stance,
          artFormat: newPiece.artFormat,
          yearCreated: newPiece.yearCreated.trim() || undefined,
          medium: newPiece.medium.trim() || undefined,
          dimensionsCm: newPiece.dimensionsCm.trim() || undefined,
          edition: newPiece.edition.trim() || undefined,
          framed: newPiece.framed,
          frameDetails: newPiece.frameDetails.trim() || undefined,
          provenance: newPiece.provenance.trim() || undefined,
          locationLabel: newPiece.locationLabel.trim() || undefined,
          acquiredAt: newPiece.acquiredAt.trim() || undefined,
          ...(Number.isFinite(parsedPrice) && parsedPrice >= 0
            ? {
                pricePaidCents: Math.round(parsedPrice * 100),
                pricePaidCurrency: newPiece.pricePaidCurrency.trim() || "EUR",
              }
            : {}),
          signed: newPiece.signed || undefined,
          certificateOfAuthenticity: newPiece.certificateOfAuthenticity || undefined,
          heroImageUrl: newPiece.heroImageUrl.trim() || undefined,
          canonicalUrl: newPiece.canonicalUrl.trim() || undefined,
          personalNotes: newPiece.personalNotes.trim() || undefined,
          collectionOrMuseum: newPiece.collectionOrMuseum.trim() || undefined,
          accessionNumber: newPiece.accessionNumber.trim() || undefined,
          iiifImageUrl: newPiece.iiifImageUrl.trim() || undefined,
          metObjectId: newPiece.metObjectId.trim() || undefined,
          aicId: newPiece.aicId.trim() || undefined,
          wikidataQid: newPiece.wikidataQid.trim() || undefined,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (res.ok) {
        setAddOpen(false);
        setAddLookupQuery("");
        setLookupResults([]);
        setNewPiece((prev) => ({
          ...prev,
          title: "",
          artist: "",
          yearCreated: "",
          medium: "",
          dimensionsCm: "",
          edition: "",
          frameDetails: "",
          provenance: "",
          locationLabel: "",
          acquiredAt: "",
          pricePaid: "",
          heroImageUrl: "",
          canonicalUrl: "",
          personalNotes: "",
          collectionOrMuseum: "",
          accessionNumber: "",
          iiifImageUrl: "",
          metObjectId: "",
          aicId: "",
          wikidataQid: "",
        }));
        setBannerNotice(`Added "${json.piece?.title ?? "piece"}"`);
        await fetchArt();
      } else {
        setBannerNotice(json.error || "Failed to add piece.");
      }
    } finally {
      setAddSubmitting(false);
    }
  };

  const applyLookupCandidate = (c: ArtLookupCandidate) => {
    setNewPiece((prev) => ({
      ...prev,
      title: c.title,
      artist: c.artist || "",
      yearCreated: c.yearCreated || "",
      medium: c.medium || "",
      dimensionsCm: c.dimensionsCm || "",
      collectionOrMuseum: c.collectionOrMuseum || "",
      accessionNumber: c.accessionNumber || "",
      iiifImageUrl: c.iiifImageUrl || "",
      heroImageUrl: c.heroImageUrl || "",
      canonicalUrl: c.canonicalUrl || "",
      metObjectId: c.metObjectId || "",
      aicId: c.aicId || "",
      wikidataQid: c.wikidataQid || "",
    }));
    setLookupResults([]);
    setAddLookupQuery("");
  };

  return (
    <CurioAppShell>
      <div className="min-h-screen bg-background text-foreground flex flex-col">
        <CurioCommandStage
          room="art"
          activePortalId="art"
          searchQuery={searchQuery}
          onSearchQueryChange={setSearchQuery}
          searchResultCount={filteredPieces.length}
          roomFacets={roomFacets}
          trailingActionsSlot={
            <button
              type="button"
              onClick={() => setAddOpen(true)}
              data-testid="art-add-button"
              className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[var(--brand)] text-[var(--brand-foreground)] text-xs font-mono shrink-0 cursor-pointer hover:opacity-90 transition-opacity"
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Add Piece</span>
            </button>
          }
          onItemCaptured={() => {
            void fetchArt();
          }}
        />

        <main className="max-w-[1440px] w-full mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-6 flex-1">
          {/* Header & Minimal Controls */}
          <header className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-4 border-b border-border">
            <div>
              <h1 className="font-serif-editorial text-2xl sm:text-3xl font-medium tracking-tight">
                Art Pieces
              </h1>
              {stats && (
                <p className="text-xs font-mono text-muted-foreground mt-1 tabular-nums">
                  {stats.ownedCount} owned · {stats.wishlistCount} wishlist · {stats.likedCount} liked
                  {stats.missingPhotoCount > 0 ? ` · ${stats.missingPhotoCount} missing photo` : ""}
                </p>
              )}
            </div>

            <div className="flex items-center justify-between sm:justify-end gap-2">
              {/* Stance Segmented Tabs */}
              <div
                className="inline-flex items-center p-0.5 rounded-full border border-border bg-secondary overflow-x-auto whitespace-nowrap"
                role="tablist"
                aria-label="Filter art by ownership"
              >
                {(
                  [
                    ["all", "All"],
                    ["owned", "Owned"],
                    ["wishlist", "Wishlist"],
                    ["liked", "Liked"],
                  ] as const
                ).map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    role="tab"
                    aria-selected={stanceFilter === id}
                    onClick={() => setStanceFilter(id)}
                    className={`px-3 py-1 rounded-full text-xs font-mono transition-colors cursor-pointer ${
                      stanceFilter === id
                        ? "bg-[var(--brand)] text-[var(--brand-foreground)]"
                        : "text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              {/* View Toggle */}
              <div className="inline-flex items-center p-0.5 rounded-full border border-border bg-secondary shrink-0">
                <button
                  type="button"
                  onClick={() => setViewMode("wall")}
                  aria-label="Gallery wall view"
                  aria-pressed={viewMode === "wall"}
                  className={`p-1.5 rounded-full cursor-pointer transition-colors ${
                    viewMode === "wall" ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  <LayoutGrid className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode("catalog")}
                  aria-label="Catalog index view"
                  aria-pressed={viewMode === "catalog"}
                  className={`p-1.5 rounded-full cursor-pointer transition-colors ${
                    viewMode === "catalog" ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  <List className="w-3.5 h-3.5" />
                </button>
              </div>

              <button
                type="button"
                onClick={() => setMobileFiltersOpen((v) => !v)}
                className="sm:hidden inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full border border-border bg-card text-xs font-mono text-foreground"
              >
                <SlidersHorizontal className="w-3.5 h-3.5" />
                <span>Filter</span>
              </button>
            </div>
          </header>

          {/* Secondary Filters (inline on desktop, collapsible on mobile) */}
          <div
            className={`${
              mobileFiltersOpen ? "flex" : "hidden sm:flex"
            } flex-wrap items-center gap-2 text-xs`}
          >
            <select
              value={formatFilter}
              onChange={(e) => setFormatFilter(e.target.value)}
              aria-label="Filter by format"
              className="px-2.5 py-1.5 rounded-lg border border-border bg-card text-foreground"
            >
              <option value="all">All formats</option>
              {formats.map((f) => (
                <option key={f} value={f}>
                  {FORMAT_LABELS[f] || f}
                </option>
              ))}
            </select>

            <select
              value={framingFilter}
              onChange={(e) => setFramingFilter(e.target.value as FramingFilter)}
              aria-label="Filter by framing"
              className="px-2.5 py-1.5 rounded-lg border border-border bg-card text-foreground"
            >
              <option value="all">Any framing</option>
              <option value="framed">Framed</option>
              <option value="unframed">Unframed</option>
            </select>

            {artists.length > 0 && (
              <select
                value={artistFilter}
                onChange={(e) => setArtistFilter(e.target.value)}
                aria-label="Filter by artist"
                className="px-2.5 py-1.5 rounded-lg border border-border bg-card text-foreground max-w-[200px]"
              >
                <option value="all">All artists</option>
                {artists.map((a) => (
                  <option key={a} value={a}>
                    {a}
                  </option>
                ))}
              </select>
            )}

            {rooms.length > 0 && (
              <select
                value={roomFilter}
                onChange={(e) => setRoomFilter(e.target.value)}
                aria-label="Filter by room"
                className="px-2.5 py-1.5 rounded-lg border border-border bg-card text-foreground"
              >
                <option value="all">All rooms</option>
                {rooms.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </select>
            )}

            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as ArtSortMode)}
              aria-label="Sort art pieces"
              className="px-2.5 py-1.5 rounded-lg border border-border bg-card text-foreground sm:ml-auto font-mono"
            >
              <option value="acquired_desc">Sort: Acquired</option>
              <option value="recent">Sort: Recently Added</option>
              <option value="artist_asc">Sort: Artist A–Z</option>
              <option value="title_asc">Sort: Title A–Z</option>
              <option value="year_desc">Sort: Year Created</option>
            </select>

            {hasActiveFilters && (
              <button
                type="button"
                onClick={clearFilters}
                className="px-2.5 py-1.5 rounded-lg border border-border bg-secondary text-muted-foreground hover:text-foreground cursor-pointer font-mono"
              >
                Clear filters
              </button>
            )}
          </div>

          {bannerNotice && (
            <div className="flex items-center justify-between px-3 py-2 rounded-lg border border-border bg-card text-xs font-mono">
              <span>{bannerNotice}</span>
              <button
                type="button"
                onClick={() => setBannerNotice(null)}
                className="text-muted-foreground hover:text-foreground cursor-pointer"
                aria-label="Dismiss notice"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {/* Hidden quick photo uploader for wall plates */}
          <input
            ref={quickFileInputRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={handleQuickUploadFile}
          />

          {/* Main Gallery Content */}
          {loading ? (
            <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-5">
              {Array.from({ length: 8 }).map((_, i) => (
                <div key={i} className="space-y-2 animate-pulse">
                  <div className="aspect-[4/5] rounded-md bg-[var(--well-surface)]" />
                  <div className="h-3.5 w-3/4 rounded bg-[var(--well-surface)]" />
                  <div className="h-3 w-1/2 rounded bg-[var(--well-surface)]" />
                </div>
              ))}
            </div>
          ) : filteredPieces.length === 0 ? (
            <div className="py-16 text-center border-t border-border space-y-3">
              <Frame className="w-8 h-8 mx-auto text-muted-foreground/50 stroke-1" />
              <p className="text-sm text-muted-foreground">No art pieces match these filters.</p>
              <button
                type="button"
                onClick={() => setAddOpen(true)}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-[var(--brand)] text-[var(--brand-foreground)] text-xs font-mono cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add your first piece</span>
              </button>
            </div>
          ) : viewMode === "wall" ? (
            <div
              data-testid="art-gallery-wall"
              className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-x-5 gap-y-8"
            >
              {filteredPieces.map((piece) => {
                const img = piece.imageUrl || piece.iiifImageUrl;
                const badge =
                  piece.stance === "owned"
                    ? "Owned"
                    : piece.stance === "wishlist"
                    ? "Wishlist"
                    : null;
                const metaLine = [
                  piece.artFormat ? FORMAT_LABELS[piece.artFormat] || piece.artFormat : null,
                  piece.dimensionsCm,
                  piece.framed === true ? "Framed" : piece.framed === false ? "Unframed" : null,
                ]
                  .filter(Boolean)
                  .join(" · ");

                return (
                  <article
                    key={piece.id}
                    onClick={() => setLightboxCard(piece.card)}
                    className="group flex flex-col cursor-pointer min-w-0"
                  >
                    <div className="relative aspect-[4/5] w-full overflow-hidden rounded-[6px] bg-[var(--well-surface)] border border-border flex items-center justify-center p-3">
                      {img ? (
                        <img
                          src={img}
                          alt={piece.title}
                          referrerPolicy="no-referrer"
                          className="max-w-full max-h-full object-contain transition-transform duration-300 ease-out group-hover:scale-[1.02]"
                        />
                      ) : (
                        <div className="flex flex-col items-center justify-center text-center gap-2 px-3 text-muted-foreground">
                          <Frame className="w-7 h-7 stroke-1 opacity-45" />
                          <span className="font-serif-editorial italic text-xs line-clamp-2">
                            {piece.title}
                          </span>
                          <button
                            type="button"
                            disabled={uploadingId === piece.id}
                            onClick={(e) => {
                              e.stopPropagation();
                              pendingUploadPieceIdRef.current = piece.id;
                              quickFileInputRef.current?.click();
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full border border-border bg-card text-[11px] font-mono text-foreground hover:border-foreground/30 transition-colors cursor-pointer"
                          >
                            <Upload className="w-3 h-3" />
                            <span>{uploadingId === piece.id ? "Uploading..." : "Add photo"}</span>
                          </button>
                        </div>
                      )}
                      {badge && (
                        <span className="absolute top-2.5 left-2.5 px-2 py-0.5 rounded-full text-[11px] font-mono bg-background/85 backdrop-blur-sm border border-border text-foreground">
                          {badge}
                        </span>
                      )}
                    </div>

                    <div className="mt-2.5 space-y-0.5 min-w-0">
                      <h2 className="font-serif-editorial text-sm sm:text-base font-medium leading-snug line-clamp-2 text-foreground">
                        {piece.title}
                        {piece.yearCreated ? `, ${piece.yearCreated}` : ""}
                      </h2>
                      {piece.artist && (
                        <p className="text-xs text-muted-foreground truncate">{piece.artist}</p>
                      )}
                      {metaLine && (
                        <p className="text-[11px] font-mono text-muted-foreground/85 truncate">
                          {metaLine}
                        </p>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          ) : (
            <div data-testid="art-catalog-table" className="overflow-x-auto border-t border-border">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="border-b border-border text-muted-foreground font-mono">
                    <th className="py-2.5 pr-4 font-normal">Work</th>
                    <th className="py-2.5 pr-4 font-normal">Artist</th>
                    <th className="py-2.5 pr-4 font-normal">Status</th>
                    <th className="py-2.5 pr-4 font-normal">Format</th>
                    <th className="py-2.5 pr-4 font-normal">Dimensions</th>
                    <th className="py-2.5 pr-4 font-normal">Framing</th>
                    <th className="py-2.5 pr-4 font-normal">Room</th>
                    <th className="py-2.5 pr-4 font-normal">Acquired</th>
                    <th className="py-2.5 font-normal text-right">Price</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredPieces.map((p) => (
                    <tr
                      key={p.id}
                      onClick={() => setLightboxCard(p.card)}
                      className="border-b border-border hover:bg-secondary/60 cursor-pointer transition-colors"
                    >
                      <td className="py-2.5 pr-4 font-medium text-foreground max-w-[260px] truncate">
                        {p.title}
                      </td>
                      <td className="py-2.5 pr-4 text-muted-foreground">{p.artist || "—"}</td>
                      <td className="py-2.5 pr-4 font-mono">
                        {p.stance === "owned" ? "Owned" : p.stance === "wishlist" ? "Wishlist" : "Liked"}
                      </td>
                      <td className="py-2.5 pr-4 text-muted-foreground">
                        {p.artFormat ? FORMAT_LABELS[p.artFormat] || p.artFormat : "—"}
                      </td>
                      <td className="py-2.5 pr-4 font-mono tabular-nums text-muted-foreground">
                        {p.dimensionsCm || "—"}
                      </td>
                      <td className="py-2.5 pr-4 text-muted-foreground">
                        {p.framed === true ? "Framed" : p.framed === false ? "Unframed" : "—"}
                      </td>
                      <td className="py-2.5 pr-4 text-muted-foreground">{p.locationLabel || "—"}</td>
                      <td className="py-2.5 pr-4 font-mono tabular-nums text-muted-foreground">
                        {p.acquiredAt || "—"}
                      </td>
                      <td className="py-2.5 font-mono tabular-nums text-right text-foreground">
                        {formatPrice(p.pricePaidCents, p.pricePaidCurrency)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </main>

        {/* Add Art Piece Modal */}
        <dialog
          ref={addDialogRef}
          onClose={() => setAddOpen(false)}
          className="backdrop:bg-black/50 bg-card text-foreground border border-border rounded-xl p-0 w-full max-w-xl shadow-2xl"
        >
          <form onSubmit={handleCreatePiece} className="p-5 sm:p-6 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-border">
              <h2 className="font-serif-editorial text-xl font-medium">Add Art Piece</h2>
              <button
                type="button"
                onClick={() => setAddOpen(false)}
                className="p-1 text-muted-foreground hover:text-foreground cursor-pointer"
                aria-label="Close modal"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Museum Lookup */}
            <div className="space-y-1.5 relative">
              <label className="text-xs text-muted-foreground flex items-center gap-1.5">
                <Search className="w-3.5 h-3.5" />
                <span>Autofill from Met, Art Institute of Chicago, or Wikidata</span>
              </label>
              <input
                value={addLookupQuery}
                onChange={(e) => setAddLookupQuery(e.target.value)}
                placeholder="Search artwork title or artist..."
                className="w-full px-3 py-1.5 rounded-lg border border-border bg-background text-sm"
              />
              {lookupBusy && (
                <p className="text-[11px] font-mono text-muted-foreground">Searching museums...</p>
              )}
              {lookupResults.length > 0 && (
                <div className="border border-border rounded-lg bg-background divide-y divide-border max-h-48 overflow-y-auto">
                  {lookupResults.map((c, idx) => (
                    <button
                      key={`${c.title}-${idx}`}
                      type="button"
                      onClick={() => applyLookupCandidate(c)}
                      className="w-full text-left px-3 py-2 hover:bg-secondary flex items-center gap-2.5 text-xs cursor-pointer"
                    >
                      {c.heroImageUrl && (
                        <img
                          src={c.heroImageUrl}
                          alt=""
                          className="w-8 h-8 object-cover rounded shrink-0"
                        />
                      )}
                      <div className="min-w-0">
                        <div className="font-medium text-foreground truncate">{c.title}</div>
                        <div className="text-muted-foreground truncate">
                          {[c.artist, c.yearCreated, c.collectionOrMuseum].filter(Boolean).join(" · ")}
                        </div>
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <label className="space-y-1 sm:col-span-2">
                <span className="text-muted-foreground">Title *</span>
                <input
                  required
                  value={newPiece.title}
                  onChange={(e) => setNewPiece((p) => ({ ...p, title: e.target.value }))}
                  className="w-full px-2.5 py-1.5 rounded-lg border border-border bg-background"
                />
              </label>
              <label className="space-y-1">
                <span className="text-muted-foreground">Artist</span>
                <input
                  value={newPiece.artist}
                  onChange={(e) => setNewPiece((p) => ({ ...p, artist: e.target.value }))}
                  className="w-full px-2.5 py-1.5 rounded-lg border border-border bg-background"
                />
              </label>
              <label className="space-y-1">
                <span className="text-muted-foreground">Status</span>
                <select
                  value={newPiece.stance}
                  onChange={(e) =>
                    setNewPiece((p) => ({
                      ...p,
                      stance: e.target.value as "owned" | "wishlist" | "saved_ref",
                    }))
                  }
                  className="w-full px-2.5 py-1.5 rounded-lg border border-border bg-background"
                >
                  <option value="owned">Owned</option>
                  <option value="wishlist">Wishlist</option>
                  <option value="saved_ref">Liked / Reference</option>
                </select>
              </label>
              <label className="space-y-1">
                <span className="text-muted-foreground">Format</span>
                <select
                  value={newPiece.artFormat}
                  onChange={(e) =>
                    setNewPiece((p) => ({ ...p, artFormat: e.target.value as ArtFormat }))
                  }
                  className="w-full px-2.5 py-1.5 rounded-lg border border-border bg-background"
                >
                  {Object.entries(FORMAT_LABELS)
                    .filter(([k]) => k !== "architecture")
                    .map(([k, label]) => (
                      <option key={k} value={k}>
                        {label}
                      </option>
                    ))}
                </select>
              </label>
              <label className="space-y-1">
                <span className="text-muted-foreground">Medium</span>
                <input
                  value={newPiece.medium}
                  onChange={(e) => setNewPiece((p) => ({ ...p, medium: e.target.value }))}
                  placeholder="Giclée on cotton rag, oil..."
                  className="w-full px-2.5 py-1.5 rounded-lg border border-border bg-background"
                />
              </label>
              <label className="space-y-1">
                <span className="text-muted-foreground">Dimensions (cm)</span>
                <input
                  value={newPiece.dimensionsCm}
                  onChange={(e) => setNewPiece((p) => ({ ...p, dimensionsCm: e.target.value }))}
                  placeholder="70 × 100 cm"
                  className="w-full px-2.5 py-1.5 rounded-lg border border-border bg-background font-mono"
                />
              </label>
              <label className="space-y-1">
                <span className="text-muted-foreground">Edition</span>
                <input
                  value={newPiece.edition}
                  onChange={(e) => setNewPiece((p) => ({ ...p, edition: e.target.value }))}
                  placeholder="Unique, Edition of 7..."
                  className="w-full px-2.5 py-1.5 rounded-lg border border-border bg-background"
                />
              </label>
              <label className="space-y-1">
                <span className="text-muted-foreground">Provenance / Gallery</span>
                <input
                  value={newPiece.provenance}
                  onChange={(e) => setNewPiece((p) => ({ ...p, provenance: e.target.value }))}
                  className="w-full px-2.5 py-1.5 rounded-lg border border-border bg-background"
                />
              </label>
              <label className="space-y-1">
                <span className="text-muted-foreground">Room / Wall</span>
                <input
                  value={newPiece.locationLabel}
                  onChange={(e) => setNewPiece((p) => ({ ...p, locationLabel: e.target.value }))}
                  className="w-full px-2.5 py-1.5 rounded-lg border border-border bg-background"
                />
              </label>
              <label className="space-y-1">
                <span className="text-muted-foreground">Acquired Date</span>
                <input
                  type="date"
                  value={newPiece.acquiredAt}
                  onChange={(e) => setNewPiece((p) => ({ ...p, acquiredAt: e.target.value }))}
                  className="w-full px-2.5 py-1.5 rounded-lg border border-border bg-background font-mono"
                />
              </label>
              <div className="grid grid-cols-[1fr_72px] gap-1.5">
                <label className="space-y-1">
                  <span className="text-muted-foreground">Price</span>
                  <input
                    value={newPiece.pricePaid}
                    onChange={(e) => setNewPiece((p) => ({ ...p, pricePaid: e.target.value }))}
                    placeholder="0.00"
                    className="w-full px-2.5 py-1.5 rounded-lg border border-border bg-background font-mono"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-muted-foreground">Curr.</span>
                  <input
                    value={newPiece.pricePaidCurrency}
                    onChange={(e) =>
                      setNewPiece((p) => ({ ...p, pricePaidCurrency: e.target.value }))
                    }
                    className="w-full px-2 py-1.5 rounded-lg border border-border bg-background font-mono"
                  />
                </label>
              </div>
              <div className="sm:col-span-2 flex flex-wrap items-center gap-4 pt-1">
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={newPiece.framed}
                    onChange={(e) => setNewPiece((p) => ({ ...p, framed: e.target.checked }))}
                  />
                  Framed
                </label>
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={newPiece.signed}
                    onChange={(e) => setNewPiece((p) => ({ ...p, signed: e.target.checked }))}
                  />
                  Signed
                </label>
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={newPiece.certificateOfAuthenticity}
                    onChange={(e) =>
                      setNewPiece((p) => ({
                        ...p,
                        certificateOfAuthenticity: e.target.checked,
                      }))
                    }
                  />
                  CoA
                </label>
              </div>
              <label className="space-y-1 sm:col-span-2">
                <span className="text-muted-foreground">Notes</span>
                <textarea
                  rows={2}
                  value={newPiece.personalNotes}
                  onChange={(e) => setNewPiece((p) => ({ ...p, personalNotes: e.target.value }))}
                  className="w-full px-2.5 py-1.5 rounded-lg border border-border bg-background"
                />
              </label>
            </div>

            <div className="flex items-center justify-end gap-2 pt-3 border-t border-border">
              <button
                type="button"
                onClick={() => setAddOpen(false)}
                className="px-3.5 py-1.5 rounded-full border border-border text-xs text-muted-foreground hover:text-foreground cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={addSubmitting}
                className="px-4 py-1.5 rounded-full bg-[var(--brand)] text-[var(--brand-foreground)] text-xs font-medium cursor-pointer disabled:opacity-60"
              >
                {addSubmitting ? "Saving..." : "Save Piece"}
              </button>
            </div>
          </form>
        </dialog>

        {lightboxCard && (
          <CardLightboxModal
            isOpen={true}
            card={lightboxCard}
            onClose={() => {
              setLightboxCard(null);
              void fetchArt();
            }}
            onCardUpdated={(nextSave, nextEntity) => {
              setLightboxCard((prev) =>
                prev ? { ...prev, save: nextSave, entity: nextEntity } : prev
              );
              void fetchArt();
            }}
          />
        )}

        <AuthModal
          isOpen={isAuthOpen}
          onClose={() => setIsAuthOpen(false)}
          onSuccess={() => {
            setIsAuthOpen(false);
            void fetchArt();
          }}
        />
      </div>
    </CurioAppShell>
  );
}
