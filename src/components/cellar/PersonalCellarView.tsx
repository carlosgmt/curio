"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  BookOpen,
  Film,
  Gift,
  GlassWater,
  LayoutGrid,
  Minus,
  Plus,
  RefreshCw,
  Rows3,
  Search,
  Share2,
  SlidersHorizontal,
  Star,
  UtensilsCrossed,
  Wine,
  X,
} from "lucide-react";
import { apiFetch } from "@/lib/apiClient";
import type { CardData } from "@/components/cards/PolymorphicCard";
import { StudioMediaWell } from "@/components/cards/StudioMediaWell";
import { CardLightboxModal } from "@/components/lightbox/CardLightboxModal";
import { CurioMark } from "@/components/layout/CurioLogo";
import { AuthModal } from "@/components/auth/AuthModal";
import { CellarRackLayout, resolveAgingPebbleColor } from "./CellarRackLayout";
import { CellarShareModal } from "./CellarShareModal";
import { useResolvedPolarity } from "@/lib/theme/useResolvedPolarity";
import {
  compareCellarWines,
  computeGlobalQualityScore,
  getCanonicalQualityRank,
  type CellarSortMode,
} from "@/lib/cellar/cellarUtils";
import type {
  CellarStats,
  CellarWineView,
  WineAgingClass,
} from "@/lib/v2/api/cellar";

type AgingFilter = "all" | WineAgingClass;
type StockFilter = "in_stock" | "all" | "empty";

const AGING_LABELS: Record<WineAgingClass, string> = {
  improve: "Will Improve",
  peak: "At Peak",
  fresh: "Drink Fresh",
};

const AGING_DOT_CLASS: Record<WineAgingClass, string> = {
  improve: "bg-amber-600 dark:bg-amber-400",
  peak: "bg-[var(--brand)]",
  fresh: "bg-emerald-600 dark:bg-emerald-400",
};

const STYLE_FILTERS = [
  { id: "all", label: "All Styles" },
  { id: "red", label: "Red" },
  { id: "white", label: "White" },
  { id: "rose", label: "Rosé" },
  { id: "orange", label: "Orange" },
  { id: "sparkling", label: "Sparkling" },
  { id: "dessert", label: "Sweet" },
] as const;

export function PersonalCellarView() {
  const [wines, setWines] = useState<CellarWineView[]>([]);
  const [stats, setStats] = useState<CellarStats | null>(null);
  const [countries, setCountries] = useState<string[]>([]);
  const [regions, setRegions] = useState<string[]>([]);
  const [varietals, setVarietals] = useState<string[]>([]);
  const [tiers, setTiers] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [isAuthOpen, setIsAuthOpen] = useState(false);

  // Filters & sorting
  const [agingFilter, setAgingFilter] = useState<AgingFilter>("all");
  const [styleFilter, setStyleFilter] = useState<string>("all");
  const [countryFilter, setCountryFilter] = useState<string>("all");
  const [regionFilter, setRegionFilter] = useState<string>("all");
  const [varietalFilter, setVarietalFilter] = useState<string>("all");
  const [tierFilter, setTierFilter] = useState<string>("all");
  const [stockFilter, setStockFilter] = useState<StockFilter>("in_stock");
  const [sortBy, setSortBy] = useState<CellarSortMode>("aging");
  const [searchQuery, setSearchQuery] = useState("");
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false);
  const [viewMode, setViewMode] = useState<"grid" | "rack">("rack");
  const polarity = useResolvedPolarity();

  // Busy states
  const [busyWineId, setBusyWineId] = useState<string | null>(null);
  const [enrichingLabels, setEnrichingLabels] = useState(false);
  const [bannerNotice, setBannerNotice] = useState<string | null>(null);

  // Lightbox & Dialogs
  const [lightboxCard, setLightboxCard] = useState<CardData | null>(null);
  const [eventDialog, setEventDialog] = useState<{
    wine: CellarWineView;
    type: "drank" | "gifted";
  } | null>(null);
  const [eventDate, setEventDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [eventNote, setEventNote] = useState("");
  const [eventScore, setEventScore] = useState("");
  const [eventRecipient, setEventRecipient] = useState("");
  const [eventRecipeTitle, setEventRecipeTitle] = useState("");
  const [eventSubmitting, setEventSubmitting] = useState(false);

  const [addOpen, setAddOpen] = useState(false);
  const [addSubmitting, setAddSubmitting] = useState(false);
  const [newWine, setNewWine] = useState({
    title: "",
    winery: "",
    vintage: "",
    colorStyle: "red",
    country: "",
    region: "",
    appellation: "",
    varietals: "",
    bottleQty: "1",
    bottleFormatMl: "750",
    agingClass: "fresh" as WineAgingClass,
    peakWindow: "",
    agingNote: "",
    servingTempLabel: "",
    decantingMinutes: "",
    cellarPairings: "",
  });

  const eventDialogRef = useRef<HTMLDialogElement | null>(null);
  const addDialogRef = useRef<HTMLDialogElement | null>(null);

  const fetchCellar = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetch("/api/v1/cellar");
      if (res.status === 401) {
        setIsAuthOpen(true);
        return;
      }
      const data = await res.json().catch(() => ({}));
      if (res.ok && Array.isArray(data.wines)) {
        setWines(data.wines);
        setStats(data.stats ?? null);
        setCountries(
          Array.isArray(data.facetsOptions?.countries)
            ? data.facetsOptions.countries
            : []
        );
        setRegions(
          Array.isArray(data.facetsOptions?.regions)
            ? data.facetsOptions.regions
            : []
        );
        setVarietals(
          Array.isArray(data.facetsOptions?.varietals)
            ? data.facetsOptions.varietals
            : []
        );
        setTiers(
          Array.isArray(data.facetsOptions?.tiers)
            ? data.facetsOptions.tiers
            : []
        );
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchCellar();
  }, [fetchCellar]);

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem("curio_cellar_view_mode_v2");
      if (saved === "grid" || saved === "rack") {
        setViewMode(saved);
      }
    } catch {
      // ignore storage access issues
    }
  }, []);

  const handleSetViewMode = useCallback((mode: "grid" | "rack") => {
    setViewMode(mode);
    try {
      window.localStorage.setItem("curio_cellar_view_mode_v2", mode);
    } catch {
      // ignore storage access issues
    }
  }, []);

  useEffect(() => {
    const dlg = eventDialogRef.current;
    if (!dlg) return;
    if (eventDialog && !dlg.open) dlg.showModal();
    else if (!eventDialog && dlg.open) dlg.close();
  }, [eventDialog]);

  useEffect(() => {
    const dlg = addDialogRef.current;
    if (!dlg) return;
    if (addOpen && !dlg.open) dlg.showModal();
    else if (!addOpen && dlg.open) dlg.close();
  }, [addOpen]);

  const handleAdjustBottle = async (wine: CellarWineView, delta: number) => {
    if (busyWineId) return;
    const targetQty = Math.max(0, wine.bottleQty + delta);
    if (targetQty === wine.bottleQty) return;
    setBusyWineId(wine.id);
    try {
      const res = await apiFetch(`/api/v1/cellar/${encodeURIComponent(wine.id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ bottleQty: targetQty }),
      });
      if (res.ok) {
        const data = await res.json();
        if (data.wine) {
          setWines((prev) => prev.map((w) => (w.id === wine.id ? data.wine : w)));
        }
        void fetchCellar();
      }
    } finally {
      setBusyWineId(null);
    }
  };

  const [shareWine, setShareWine] = useState<CellarWineView | null>(null);

  const openEventDialog = (wine: CellarWineView, type: "drank" | "gifted") => {
    setEventDate(new Date().toISOString().slice(0, 10));
    setEventNote("");
    setEventScore("");
    setEventRecipient("");
    setEventRecipeTitle("");
    setEventDialog({ wine, type });
  };

  const handleSubmitEvent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!eventDialog || eventSubmitting) return;
    setEventSubmitting(true);
    try {
      const scoreVal = eventScore.trim() ? Number(eventScore) : undefined;
      const payload = {
        type: eventDialog.type,
        date: eventDate || new Date().toISOString().slice(0, 10),
        ...(eventNote.trim() ? { note: eventNote.trim() } : {}),
        ...(eventDialog.type === "drank" &&
        typeof scoreVal === "number" &&
        Number.isFinite(scoreVal)
          ? { score: scoreVal }
          : {}),
        ...(eventDialog.type === "gifted" && eventRecipient.trim()
          ? { recipient: eventRecipient.trim() }
          : {}),
        ...(eventDialog.type === "drank" && eventRecipeTitle.trim()
          ? { recipeTitle: eventRecipeTitle.trim() }
          : {}),
      };
      const res = await apiFetch(
        `/api/v1/cellar/${encodeURIComponent(eventDialog.wine.id)}/events`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        }
      );
      if (res.ok) {
        const data = await res.json();
        setBannerNotice(
          eventDialog.type === "drank"
            ? `Logged drank for ${eventDialog.wine.title}.`
            : `Logged gifted for ${eventDialog.wine.title}.`
        );
        if (data.wine) {
          setWines((prev) =>
            prev.map((w) => (w.id === eventDialog.wine.id ? data.wine : w))
          );
        }
        setEventDialog(null);
        void fetchCellar();
      }
    } finally {
      setEventSubmitting(false);
    }
  };

  const handleCreateWine = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newWine.title.trim() || addSubmitting) return;
    setAddSubmitting(true);
    try {
      const vintageNum = /^\d{4}$/.test(newWine.vintage.trim())
        ? Number(newWine.vintage.trim())
        : null;
      const decantNum = newWine.decantingMinutes.trim()
        ? Number(newWine.decantingMinutes.trim())
        : null;
      const payload = {
        title: newWine.title.trim(),
        winery: newWine.winery.trim() || null,
        vintage: vintageNum,
        colorStyle: newWine.colorStyle,
        country: newWine.country.trim() || null,
        region: newWine.region.trim() || null,
        appellation: newWine.appellation.trim() || null,
        varietals: newWine.varietals
          ? newWine.varietals.split(",").map((s) => s.trim()).filter(Boolean)
          : [],
        bottleQty: Math.max(0, Number(newWine.bottleQty) || 1),
        bottleFormatMl: Math.max(100, Number(newWine.bottleFormatMl) || 750),
        agingClass: newWine.agingClass,
        peakWindow: newWine.peakWindow.trim() || null,
        agingNote: newWine.agingNote.trim() || null,
        servingTempLabel: newWine.servingTempLabel.trim() || null,
        decantingMinutes: decantNum,
        cellarPairings: newWine.cellarPairings
          ? newWine.cellarPairings.split(",").map((s) => s.trim()).filter(Boolean)
          : [],
      };
      const res = await apiFetch("/api/v1/cellar", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (res.ok) {
        setAddOpen(false);
        setNewWine({
          title: "",
          winery: "",
          vintage: "",
          colorStyle: "red",
          country: "",
          region: "",
          appellation: "",
          varietals: "",
          bottleQty: "1",
          bottleFormatMl: "750",
          agingClass: "fresh",
          peakWindow: "",
          agingNote: "",
          servingTempLabel: "",
          decantingMinutes: "",
          cellarPairings: "",
        });
        setBannerNotice(`Added ${payload.title} to cellar.`);
        await fetchCellar();
      }
    } finally {
      setAddSubmitting(false);
    }
  };

  const availableRegions = useMemo(() => {
    if (countryFilter === "all") return regions;
    const set = new Set<string>();
    for (const w of wines) {
      if ((w.country ?? "") === countryFilter && w.region?.trim()) {
        set.add(w.region.trim());
      }
    }
    return Array.from(set).sort();
  }, [wines, regions, countryFilter]);

  const orderedTiers = useMemo(() => {
    return [...tiers].sort(
      (a, b) => getCanonicalQualityRank(a) - getCanonicalQualityRank(b) || a.localeCompare(b)
    );
  }, [tiers]);

  const handlePullLabels = useCallback(async () => {
    if (enrichingLabels) return;
    setEnrichingLabels(true);
    setBannerNotice("Pulling wine labels and global scores…");
    try {
      const res = await apiFetch("/api/v1/cellar/enrich", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ limit: 15, includeScores: true }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setBannerNotice(data.error || "Failed to pull wine labels.");
        return;
      }
      const msg = `Pulled ${data.labelsFetched ?? 0} label(s) and ${data.scoresFetched ?? 0} score(s) across ${data.totalChecked ?? 0} wine(s)${
        (data.remaining ?? 0) > 0 ? ` · ${data.remaining} remaining` : ""
      }.`;
      setBannerNotice(msg);
      await fetchCellar();
    } catch {
      setBannerNotice("Network error while pulling wine labels.");
    } finally {
      setEnrichingLabels(false);
    }
  }, [enrichingLabels, fetchCellar]);

  const handleStockChange = useCallback((nextStock: StockFilter) => {
    setStockFilter(nextStock);
    if (nextStock === "empty") {
      setAgingFilter("all");
      setSortBy("drank_desc");
    } else if (nextStock === "in_stock") {
      setSortBy((prev) => (prev === "drank_desc" || prev === "drank_asc" ? "aging" : prev));
    }
  }, []);

  const clearFilters = useCallback(() => {
    setAgingFilter("all");
    setStyleFilter("all");
    setCountryFilter("all");
    setRegionFilter("all");
    setVarietalFilter("all");
    setTierFilter("all");
    setSearchQuery("");
  }, []);

  const filteredWines = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = wines.filter((w) => {
      if (agingFilter !== "all" && w.agingClass !== agingFilter) return false;
      if (styleFilter !== "all" && (w.colorStyle ?? "").toLowerCase() !== styleFilter) {
        return false;
      }
      if (countryFilter !== "all" && (w.country ?? "") !== countryFilter) return false;
      if (regionFilter !== "all") {
        const regTarget = regionFilter.toLowerCase();
        if (
          !(w.region ?? "").toLowerCase().includes(regTarget) &&
          !(w.appellation ?? "").toLowerCase().includes(regTarget)
        ) {
          return false;
        }
      }
      if (varietalFilter !== "all") {
        const varTarget = varietalFilter.toLowerCase();
        if (!w.varietals.some((v) => v.toLowerCase() === varTarget)) {
          return false;
        }
      }
      if (tierFilter !== "all" && (w.qualityTier ?? "") !== tierFilter) return false;
      if (stockFilter === "in_stock" && w.bottleQty <= 0) return false;
      if (stockFilter === "empty" && w.bottleQty > 0) return false;
      if (q) {
        const haystack = [
          w.title,
          w.winery,
          w.vintage ? String(w.vintage) : "",
          w.country,
          w.region,
          w.appellation,
          w.colorStyle,
          w.qualityTier,
          w.agingNote,
          w.peakWindow,
          ...w.varietals,
          ...w.cellarPairings,
          ...w.tastingNotes,
          ...w.cellarEvents.flatMap((e) => [e.note ?? "", e.recipient ?? "", e.recipeTitle ?? ""]),
        ]
          .filter(Boolean)
          .join(" ")
          .toLowerCase();
        return q.split(/\s+/).every((t) => haystack.includes(t));
      }
      return true;
    });

    return [...list].sort((a, b) => compareCellarWines(a, b, sortBy));
  }, [
    wines,
    agingFilter,
    styleFilter,
    countryFilter,
    regionFilter,
    varietalFilter,
    tierFilter,
    stockFilter,
    sortBy,
    searchQuery,
  ]);

  const activeFilterCount =
    (agingFilter !== "all" ? 1 : 0) +
    (styleFilter !== "all" ? 1 : 0) +
    (countryFilter !== "all" ? 1 : 0) +
    (regionFilter !== "all" ? 1 : 0) +
    (varietalFilter !== "all" ? 1 : 0) +
    (tierFilter !== "all" ? 1 : 0) +
    (stockFilter !== "in_stock" ? 1 : 0);

  return (
    <div className="min-h-screen bg-background text-foreground pb-20">
      {/* Compact Mobile Top Bar */}
      <header className="md:hidden sticky top-0 z-30 border-b border-border bg-background px-4 py-3 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <Link
            href="/"
            className="p-1.5 rounded-full border border-border text-muted-foreground hover:text-foreground"
            aria-label="Back to Curio"
          >
            <ArrowLeft className="w-4 h-4" />
          </Link>
          <CurioMark />
          <h1 className="font-serif-editorial text-xl font-bold tracking-tight truncate">
            Wine Cellar
          </h1>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            disabled={enrichingLabels}
            onClick={() => void handlePullLabels()}
            aria-label="Pull wine labels and scores"
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full border border-border bg-card text-xs font-medium cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${enrichingLabels ? "animate-spin" : ""}`} />
            <span>{enrichingLabels ? "…" : "Labels"}</span>
          </button>
          <button
            type="button"
            onClick={() => setAddOpen(true)}
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-[var(--brand)] text-[var(--brand-foreground)] text-xs font-medium cursor-pointer shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add</span>
          </button>
        </div>
      </header>

      {/* Desktop Top Navigation Bar */}
      <header className="hidden md:block sticky top-0 z-30 border-b border-border bg-background">
        <div className="max-w-6xl mx-auto px-6 py-3.5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <Link
              href="/"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border border-border text-xs font-mono text-muted-foreground hover:text-foreground hover:border-foreground/40 transition-colors"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Curio</span>
            </Link>
            <Link
              href="/library"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border border-border text-xs font-mono text-muted-foreground hover:text-foreground hover:border-foreground/40 transition-colors"
            >
              <BookOpen className="w-3.5 h-3.5 text-[var(--brand)]" />
              <span>Library</span>
            </Link>
            <Link
              href="/cinema"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border border-border text-xs font-mono text-muted-foreground hover:text-foreground hover:border-foreground/40 transition-colors"
            >
              <Film className="w-3.5 h-3.5 text-[var(--brand)]" />
              <span>Cinema</span>
            </Link>
            <div className="flex items-center gap-2.5 pl-1">
              <CurioMark />
              <h1 className="font-serif-editorial text-2xl font-bold leading-none tracking-tight text-foreground">
                Wine Cellar
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-3">
            {stats && (
              <span className="text-xs font-mono tabular-nums text-muted-foreground">
                {stats.totalBottles} bottles · {stats.improveCount} aging · {stats.peakCount} peak · {stats.freshCount} fresh
              </span>
            )}
            <button
              type="button"
              data-testid="pull-labels-btn"
              disabled={enrichingLabels}
              onClick={() => void handlePullLabels()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border border-border bg-card text-xs font-medium text-foreground hover:border-[var(--brand)] hover:text-[var(--brand)] transition-colors cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${enrichingLabels ? "animate-spin" : ""}`} />
              <span>{enrichingLabels ? "Pulling…" : "Pull Labels"}</span>
            </button>
            <button
              type="button"
              data-testid="add-wine-btn"
              onClick={() => setAddOpen(true)}
              className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-full bg-[var(--brand)] text-[var(--brand-foreground)] text-xs font-medium hover:opacity-90 transition-opacity cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add Wine</span>
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-6xl mx-auto px-4 sm:px-6 pt-6 space-y-6">
        {bannerNotice && (
          <div className="flex items-center justify-between gap-3 px-4 py-2.5 rounded-xl border border-border bg-card text-xs">
            <span>{bannerNotice}</span>
            <button
              type="button"
              onClick={() => setBannerNotice(null)}
              className="text-muted-foreground hover:text-foreground cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* Aging Horizon Selector + Search & Controls */}
        <section className="space-y-3 border-b border-[var(--gallery-hairline)] pb-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Aging horizon filter">
              {(
                [
                  { id: "all", label: "All Bottles", count: stats?.totalLabels ?? wines.length },
                  { id: "improve", label: "Will Improve", count: stats?.improveCount ?? 0 },
                  { id: "peak", label: "At Peak Now", count: stats?.peakCount ?? 0 },
                  { id: "fresh", label: "Drink Fresh", count: stats?.freshCount ?? 0 },
                ] as const
              ).map((tab) => {
                const active = agingFilter === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setAgingFilter(tab.id)}
                    className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-medium border transition-colors duration-150 cursor-pointer ${
                      active
                        ? "bg-[var(--brand)] text-[var(--brand-foreground)] border-transparent"
                        : "bg-card text-muted-foreground border-border hover:text-foreground hover:border-[var(--line-strong)]"
                    }`}
                  >
                    {tab.id !== "all" && (
                      <span
                        className={`w-1.5 h-1.5 rounded-full ${
                          active ? "bg-current opacity-85" : AGING_DOT_CLASS[tab.id]
                        }`}
                        aria-hidden="true"
                      />
                    )}
                    <span>{tab.label}</span>
                    <span className="font-mono tabular-nums opacity-75">{tab.count}</span>
                  </button>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex rounded-full border border-border bg-card p-0.5 text-xs">
                {(
                  [
                    { id: "in_stock", label: `In Stock (${stats?.inStockLabels ?? 0})` },
                    { id: "empty", label: `Drunk / History (${stats?.emptyLabels ?? 0})` },
                    { id: "all", label: `All (${stats?.totalLabels ?? wines.length})` },
                  ] as const
                ).map((stTab) => {
                  const active = stockFilter === stTab.id;
                  return (
                    <button
                      key={stTab.id}
                      type="button"
                      aria-pressed={active}
                      onClick={() => handleStockChange(stTab.id)}
                      className={`px-3 py-1 rounded-full font-medium transition-colors duration-150 cursor-pointer ${
                        active
                          ? "bg-foreground text-background"
                          : "text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      {stTab.label}
                    </button>
                  );
                })}
              </div>

              <div
                className="inline-flex rounded-full border border-border bg-card p-0.5 text-xs"
                role="group"
                aria-label="Cellar view mode"
              >
                <button
                  type="button"
                  data-testid="cellar-view-grid"
                  aria-pressed={viewMode === "grid"}
                  onClick={() => handleSetViewMode("grid")}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full font-medium transition-colors duration-150 cursor-pointer ${
                    viewMode === "grid"
                      ? "bg-foreground text-background"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  <LayoutGrid className="w-3 h-3" aria-hidden="true" />
                  <span>Grid</span>
                </button>
                <button
                  type="button"
                  data-testid="cellar-view-rack"
                  aria-pressed={viewMode === "rack"}
                  onClick={() => handleSetViewMode("rack")}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full font-medium transition-colors duration-150 cursor-pointer ${
                    viewMode === "rack"
                      ? "bg-foreground text-background"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  <Rows3 className="w-3 h-3" aria-hidden="true" />
                  <span>Rack</span>
                </button>
              </div>

              {stats && (stats.drankCount > 0 || stats.giftedCount > 0) && (
                <div className="text-xs font-mono tabular-nums text-muted-foreground">
                  {stats.drankCount} drank · {stats.giftedCount} gifted
                </div>
              )}
            </div>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center gap-2.5">
            <div className="relative flex-1 min-w-0">
              <Search
                className="w-3.5 h-3.5 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search wine, winery, grape, pairing, aging note..."
                className="w-full pl-8 pr-3 py-1.5 rounded-full bg-card border border-border text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:border-[var(--brand)]"
              />
            </div>

            <div className="flex sm:hidden items-center justify-between gap-2">
              <button
                type="button"
                aria-expanded={mobileFiltersOpen}
                onClick={() => setMobileFiltersOpen((v) => !v)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border border-border bg-card text-xs font-medium cursor-pointer"
              >
                <SlidersHorizontal className="w-3.5 h-3.5" />
                <span>Filters{activeFilterCount > 0 ? ` (${activeFilterCount})` : ""}</span>
              </button>
              <select
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as CellarSortMode)}
                aria-label="Sort cellar"
                className="px-3 py-1.5 rounded-full border border-border bg-card text-xs text-foreground"
              >
                <option value="aging">Sort: Aging Horizon</option>
                <option value="drank_desc">Sort: Drank Date (Newest)</option>
                <option value="drank_asc">Sort: Drank Date (Oldest)</option>
                <option value="quality">Sort: Global Quality</option>
                <option value="vintage">Sort: Vintage</option>
                <option value="stock">Sort: Stock</option>
                <option value="title">Sort: Title</option>
              </select>
            </div>

            <div
              className={`${
                mobileFiltersOpen ? "flex" : "hidden"
              } sm:flex flex-wrap items-center gap-1.5`}
            >
              {STYLE_FILTERS.map((sf) => {
                const active = styleFilter === sf.id;
                return (
                  <button
                    key={sf.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setStyleFilter(sf.id)}
                    className={`px-2.5 py-1 rounded-full text-xs border transition-colors duration-150 cursor-pointer ${
                      active
                        ? "bg-[var(--brand-soft)] text-[var(--brand)] border-[var(--brand)]/40 font-medium"
                        : "bg-card text-muted-foreground border-border hover:text-foreground"
                    }`}
                  >
                    {sf.label}
                  </button>
                );
              })}

              {countries.length > 0 && (
                <select
                  value={countryFilter}
                  onChange={(e) => {
                    setCountryFilter(e.target.value);
                    setRegionFilter("all");
                  }}
                  aria-label="Filter by country"
                  className="px-2.5 py-1 rounded-full border border-border bg-card text-xs text-foreground"
                >
                  <option value="all">All Countries</option>
                  {countries.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              )}

              {availableRegions.length > 0 && (
                <select
                  value={regionFilter}
                  onChange={(e) => setRegionFilter(e.target.value)}
                  aria-label="Filter by region"
                  className="max-w-[190px] px-2.5 py-1 rounded-full border border-border bg-card text-xs text-foreground"
                >
                  <option value="all">All Regions</option>
                  {availableRegions.map((r) => (
                    <option key={r} value={r}>
                      {r}
                    </option>
                  ))}
                </select>
              )}

              {varietals.length > 0 && (
                <select
                  value={varietalFilter}
                  onChange={(e) => setVarietalFilter(e.target.value)}
                  aria-label="Filter by varietal"
                  className="max-w-[170px] px-2.5 py-1 rounded-full border border-border bg-card text-xs text-foreground"
                >
                  <option value="all">All Grapes</option>
                  {varietals.map((v) => (
                    <option key={v} value={v}>
                      {v}
                    </option>
                  ))}
                </select>
              )}

              {orderedTiers.length > 0 && (
                <select
                  value={tierFilter}
                  onChange={(e) => setTierFilter(e.target.value)}
                  aria-label="Filter by quality tier"
                  className="max-w-[170px] px-2.5 py-1 rounded-full border border-border bg-card text-xs text-foreground"
                >
                  <option value="all">All Quality</option>
                  {orderedTiers.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </select>
              )}

              <select
                value={stockFilter}
                onChange={(e) => handleStockChange(e.target.value as StockFilter)}
                aria-label="Filter by cellar stock"
                className="px-2.5 py-1 rounded-full border border-border bg-card text-xs text-foreground"
              >
                <option value="all">All Stock</option>
                <option value="in_stock">In Stock Only</option>
                <option value="empty">Empty / Finished</option>
              </select>

              <select
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as CellarSortMode)}
                aria-label="Sort cellar"
                className="hidden sm:inline-block px-2.5 py-1 rounded-full border border-border bg-card text-xs text-foreground"
              >
                <option value="aging">Sort: Aging Horizon</option>
                <option value="drank_desc">Sort: Drank Date (Newest)</option>
                <option value="drank_asc">Sort: Drank Date (Oldest)</option>
                <option value="quality">Sort: Global Quality</option>
                <option value="vintage">Sort: Vintage</option>
                <option value="stock">Sort: Stock</option>
                <option value="title">Sort: Title</option>
              </select>

              {(agingFilter !== "all" ||
                styleFilter !== "all" ||
                countryFilter !== "all" ||
                regionFilter !== "all" ||
                varietalFilter !== "all" ||
                tierFilter !== "all" ||
                searchQuery.trim().length > 0) && (
                <button
                  type="button"
                  onClick={clearFilters}
                  className="px-2.5 py-1 rounded-full text-xs font-mono text-muted-foreground hover:text-foreground cursor-pointer"
                >
                  Clear
                </button>
              )}
            </div>
          </div>
        </section>

        {/* Gallery Wall Grid */}
        {loading ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6 py-4">
            {Array.from({ length: 6 }).map((_, idx) => (
              <div
                key={idx}
                className="h-96 rounded-2xl border border-[var(--gallery-hairline)] bg-card animate-pulse"
              />
            ))}
          </div>
        ) : filteredWines.length === 0 ? (
          <div className="py-16 text-center space-y-3 border border-[var(--gallery-hairline)] rounded-2xl bg-card">
            <Wine className="w-8 h-8 text-muted-foreground mx-auto" aria-hidden="true" />
            <p className="font-serif-editorial text-xl text-foreground">
              {wines.length === 0 ? "Your wine cellar is empty" : "No bottles match those filters"}
            </p>
            <p className="text-xs text-muted-foreground max-w-md mx-auto">
              {wines.length === 0
                ? "Add a bottle manually or import from Purchase Hub."
                : "Try clearing a filter or searching by region, grape, or food pairing."}
            </p>
          </div>
        ) : viewMode === "rack" ? (
          <CellarRackLayout
            wines={filteredWines}
            busyWineId={busyWineId}
            onSelectWine={(wine) => setLightboxCard(wine.card)}
            onAdjustBottle={handleAdjustBottle}
            onOpenEventDialog={openEventDialog}
            onShareWine={setShareWine}
            showRankBadges={sortBy === "quality"}
          />
        ) : (
          <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
            {filteredWines.map((wine, idx) => {
              const isEmpty = wine.bottleQty === 0;
              const lastEvent = wine.cellarEvents[0];
              const qualityScore = computeGlobalQualityScore(wine);
              const originLine = [wine.region || wine.country, wine.colorStyle]
                .filter(Boolean)
                .join(" · ");

              return (
                <article
                  key={wine.id}
                  data-testid={`cellar-card-${wine.id}`}
                  className={`curio-gallery-card group flex flex-col justify-between transition-opacity duration-150 ${
                    isEmpty ? "opacity-75" : ""
                  }`}
                >
                  {/* Floating Transparent Bottle Stage or Historical Tasting Header */}
                  {wine.imageUrl ? (
                    <button
                      type="button"
                      onClick={() => setLightboxCard(wine.card)}
                      className="p-4 pb-2 text-left cursor-pointer focus-visible:outline-none"
                    >
                      <StudioMediaWell
                        src={wine.imageUrl}
                        alt={wine.title}
                        aspectClass="aspect-[4/4.3]"
                        forceCutout
                        pebbleColor={resolveAgingPebbleColor(wine.agingClass, polarity)}
                        paddingClass="p-3"
                      />
                      <div className="asp-horizon-line mt-2 h-px w-full border-t border-[var(--sys-hairline)]" />
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setLightboxCard(wine.card)}
                      className="mx-4 mt-4 rounded-xl border border-[var(--gallery-hairline)] bg-[var(--well-surface)] px-4 py-4 flex flex-col justify-between gap-3 text-left cursor-pointer focus-visible:outline-none hover:border-[var(--line-strong)] transition-colors"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1.5 text-xs font-mono uppercase tracking-[0.1em] text-muted-foreground">
                          <Wine className="w-3.5 h-3.5 text-[var(--brand)]" aria-hidden="true" />
                          <span>{wine.colorStyle ? wine.colorStyle.toUpperCase() : "CELLAR LOG"}</span>
                        </span>
                        {lastEvent && (
                          <span className="text-xs font-mono tabular-nums text-muted-foreground">
                            {lastEvent.type} · {lastEvent.date}
                          </span>
                        )}
                      </div>
                      <div className="border-t border-[var(--gallery-hairline)] pt-2.5 flex items-baseline justify-between gap-3">
                        <span className="font-serif-editorial text-sm font-bold text-foreground/90 truncate">
                          {wine.winery || wine.appellation || wine.region || wine.country || wine.title}
                        </span>
                        {wine.vintage && (
                          <span className="font-mono font-semibold text-sm tabular-nums text-[var(--brand)] shrink-0">
                            {wine.vintage}
                          </span>
                        )}
                      </div>
                    </button>
                  )}

                  {/* Editorial Metadata & Interactive Cellar Controls */}
                  <div className="px-5 pb-5 pt-2 flex flex-col flex-1 justify-between gap-3">
                    <div>
                      <div className="flex items-center justify-between gap-2 mb-1.5">
                        <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                          {sortBy === "quality" && (
                            <span className="inline-flex items-center px-1.5 py-0.5 rounded-full bg-[var(--brand-soft)] text-[var(--brand)] font-mono text-[11px] font-semibold tabular-nums">
                              #{idx + 1}
                            </span>
                          )}
                          {wine.agingClass && (
                            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-foreground/85">
                              <span
                                className={`w-1.5 h-1.5 rounded-full ${AGING_DOT_CLASS[wine.agingClass]}`}
                                aria-hidden="true"
                              />
                              <span>
                                {AGING_LABELS[wine.agingClass]}
                                {wine.peakWindow ? ` · ${wine.peakWindow}` : ""}
                              </span>
                            </span>
                          )}
                          {wine.vivinoRating !== null ? (
                            <span className="inline-flex items-center gap-0.5 text-[11px] font-mono tabular-nums text-foreground/85">
                              <Star className="w-3 h-3 text-[var(--brand)] fill-current" aria-hidden="true" />
                              <span>{wine.vivinoRating.toFixed(1)}</span>
                            </span>
                          ) : wine.globalScore !== null ? (
                            <span className="text-[11px] font-mono tabular-nums text-foreground/85">
                              {wine.globalScore} pts
                            </span>
                          ) : sortBy === "quality" && qualityScore !== null && wine.qualityTier ? (
                            <span className="text-[11px] font-mono text-muted-foreground truncate">
                              {wine.qualityTier}
                            </span>
                          ) : null}
                        </div>
                        {wine.bottleFormatMl !== 750 && (
                          <span className="text-xs font-mono tabular-nums text-muted-foreground shrink-0">
                            {wine.bottleFormatMl} ml
                          </span>
                        )}
                      </div>

                      {wine.winery && (
                        <p className="text-xs text-muted-foreground truncate">
                          {wine.winery}
                        </p>
                      )}

                      <button
                        type="button"
                        onClick={() => setLightboxCard(wine.card)}
                        className="text-left block w-full cursor-pointer group-hover:text-[var(--brand)] transition-colors duration-150"
                      >
                        <h2 className="font-serif-editorial text-lg font-bold leading-snug text-foreground">
                          {wine.title}
                          {wine.vintage ? (
                            <span className="font-mono font-semibold text-base tabular-nums text-[var(--brand)] ml-1.5">
                              {wine.vintage}
                            </span>
                          ) : null}
                        </h2>
                      </button>

                      {originLine && (
                        <p className="text-xs text-muted-foreground mt-0.5 truncate capitalize">
                          {originLine}
                        </p>
                      )}

                      {wine.agingNote && (
                        <p className="text-xs text-foreground/80 mt-2 line-clamp-2 leading-relaxed">
                          {wine.agingNote}
                        </p>
                      )}

                      {wine.cellarPairings.length > 0 && (
                        <p className="text-xs text-muted-foreground mt-2 flex items-center gap-1 truncate">
                          <UtensilsCrossed className="w-3 h-3 shrink-0 text-[var(--brand)]" aria-hidden="true" />
                          <span className="truncate">{wine.cellarPairings.slice(0, 3).join(" · ")}</span>
                        </p>
                      )}

                      {lastEvent && (
                        <div className="mt-1.5 space-y-0.5">
                          <p className="text-xs font-mono text-muted-foreground truncate">
                            Last: {lastEvent.type} {lastEvent.date}
                            {lastEvent.recipient ? ` → ${lastEvent.recipient}` : ""}
                          </p>
                          {lastEvent.note && (
                            <p className="text-xs text-foreground/75 truncate">
                              {lastEvent.note}
                            </p>
                          )}
                        </div>
                      )}
                    </div>

                    {/* Footer Controls: Quantity Stepper + Drank / Gifted */}
                    <div className="pt-3 border-t border-[var(--gallery-hairline)] flex items-center justify-between gap-2">
                      <div className="inline-flex items-center rounded-full border border-[var(--gallery-hairline)] bg-[var(--well-surface)]">
                        <button
                          type="button"
                          disabled={busyWineId === wine.id || wine.bottleQty <= 0}
                          onClick={() => handleAdjustBottle(wine, -1)}
                          aria-label={`Decrease bottles for ${wine.title}`}
                          className="p-1.5 text-muted-foreground hover:text-foreground disabled:opacity-35 cursor-pointer"
                        >
                          <Minus className="w-3 h-3" />
                        </button>
                        <span className="px-2 text-xs font-mono tabular-nums font-medium">
                          {wine.bottleQty} btl
                        </span>
                        <button
                          type="button"
                          disabled={busyWineId === wine.id}
                          onClick={() => handleAdjustBottle(wine, 1)}
                          aria-label={`Increase bottles for ${wine.title}`}
                          className="p-1.5 text-muted-foreground hover:text-foreground disabled:opacity-35 cursor-pointer"
                        >
                          <Plus className="w-3 h-3" />
                        </button>
                      </div>

                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => openEventDialog(wine, "drank")}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-medium border border-[var(--gallery-hairline)] bg-card hover:border-[var(--brand)] hover:text-[var(--brand)] transition-colors duration-150 cursor-pointer"
                        >
                          <GlassWater className="w-3 h-3" aria-hidden="true" />
                          <span>Drank</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => openEventDialog(wine, "gifted")}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-medium border border-[var(--gallery-hairline)] bg-card hover:border-[var(--brand)] hover:text-[var(--brand)] transition-colors duration-150 cursor-pointer"
                        >
                          <Gift className="w-3 h-3" aria-hidden="true" />
                          <span>Gifted</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setShareWine(wine)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-medium border border-[var(--gallery-hairline)] bg-card hover:border-[var(--brand)] hover:text-[var(--brand)] transition-colors duration-150 cursor-pointer"
                        >
                          <Share2 className="w-3 h-3" aria-hidden="true" />
                          <span>Share</span>
                        </button>
                      </div>
                    </div>
                  </div>
                </article>
              );
            })}
          </section>
        )}
      </main>

      {/* Native Accessible Drank / Gifted Dialog */}
      <dialog
        ref={eventDialogRef}
        onClose={() => setEventDialog(null)}
        className="m-auto rounded-2xl border border-border bg-card text-foreground p-0 w-[min(460px,calc(100vw-2rem))] backdrop:bg-black/60"
      >
        {eventDialog && (
          <form onSubmit={handleSubmitEvent} className="p-5 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="font-serif-editorial text-xl font-medium">
                  {eventDialog.type === "drank" ? "Log Bottle Drank" : "Log Bottle Gifted"}
                </h2>
                <p className="text-xs text-muted-foreground mt-0.5">
                  {eventDialog.wine.winery ? `${eventDialog.wine.winery} — ` : ""}
                  {eventDialog.wine.title}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEventDialog(null)}
                className="p-1 rounded-full text-muted-foreground hover:text-foreground cursor-pointer"
                aria-label="Close dialog"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-muted-foreground mb-1">
                  Date
                </label>
                <input
                  type="date"
                  required
                  value={eventDate}
                  onChange={(e) => setEventDate(e.target.value)}
                  className="w-full px-3 py-1.5 rounded-lg bg-background border border-border text-xs font-mono"
                />
              </div>

              {eventDialog.type === "gifted" && (
                <div>
                  <label className="block text-xs font-medium text-muted-foreground mb-1">
                    Recipient
                  </label>
                  <input
                    type="text"
                    value={eventRecipient}
                    onChange={(e) => setEventRecipient(e.target.value)}
                    placeholder="Who did you gift this bottle to?"
                    className="w-full px-3 py-1.5 rounded-lg bg-background border border-border text-xs"
                  />
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-muted-foreground mb-1">
                  {eventDialog.type === "drank"
                    ? "Occasion & Tasting Note"
                    : "Occasion Note"}
                </label>
                <textarea
                  rows={3}
                  value={eventNote}
                  onChange={(e) => setEventNote(e.target.value)}
                  placeholder={
                    eventDialog.type === "drank"
                      ? "Dinner occasion, aromas, finish..."
                      : "Birthday dinner, thank-you gift..."
                  }
                  className="w-full px-3 py-1.5 rounded-lg bg-background border border-border text-xs"
                />
              </div>

              {eventDialog.type === "drank" && (
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-muted-foreground mb-1">
                      Score (/10)
                    </label>
                    <input
                      type="number"
                      step="0.5"
                      min="0"
                      max="10"
                      value={eventScore}
                      onChange={(e) => setEventScore(e.target.value)}
                      placeholder="Optional"
                      className="w-full px-3 py-1.5 rounded-lg bg-background border border-border text-xs font-mono tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-muted-foreground mb-1">
                      Paired Dish / Recipe
                    </label>
                    <input
                      type="text"
                      value={eventRecipeTitle}
                      onChange={(e) => setEventRecipeTitle(e.target.value)}
                      placeholder="Optional dish name"
                      className="w-full px-3 py-1.5 rounded-lg bg-background border border-border text-xs"
                    />
                  </div>
                </div>
              )}
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-[var(--gallery-hairline)]">
              <button
                type="button"
                onClick={() => setEventDialog(null)}
                className="px-3.5 py-1.5 rounded-full border border-border text-xs cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={eventSubmitting}
                className="px-4 py-1.5 rounded-full bg-[var(--brand)] text-[var(--brand-foreground)] text-xs font-medium disabled:opacity-50 cursor-pointer"
              >
                {eventSubmitting
                  ? "Saving..."
                  : eventDialog.type === "drank"
                    ? "Record Drank (-1 btl)"
                    : "Record Gifted (-1 btl)"}
              </button>
            </div>
          </form>
        )}
      </dialog>

      {/* Native Accessible Add Wine Dialog */}
      <dialog
        ref={addDialogRef}
        onClose={() => setAddOpen(false)}
        className="m-auto rounded-2xl border border-border bg-card text-foreground p-0 w-[min(540px,calc(100vw-2rem))] backdrop:bg-black/60"
      >
        <form onSubmit={handleCreateWine} className="p-5 space-y-4">
          <div className="flex items-start justify-between gap-3">
            <h2 className="font-serif-editorial text-xl font-bold">
              Add Wine to Cellar
            </h2>
            <button
              type="button"
              onClick={() => setAddOpen(false)}
              className="p-1 rounded-full text-muted-foreground hover:text-foreground cursor-pointer"
              aria-label="Close dialog"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <div className="sm:col-span-2">
              <label className="block font-medium text-muted-foreground mb-1">
                Wine Name *
              </label>
              <input
                type="text"
                required
                value={newWine.title}
                onChange={(e) => setNewWine((p) => ({ ...p, title: e.target.value }))}
                placeholder="e.g. Chablis 1er Cru Les Fourneaux"
                className="w-full px-3 py-1.5 rounded-lg bg-background border border-border"
              />
            </div>

            <div>
              <label className="block font-medium text-muted-foreground mb-1">
                Winery / Producer
              </label>
              <input
                type="text"
                value={newWine.winery}
                onChange={(e) => setNewWine((p) => ({ ...p, winery: e.target.value }))}
                className="w-full px-3 py-1.5 rounded-lg bg-background border border-border"
              />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block font-medium text-muted-foreground mb-1">
                  Vintage
                </label>
                <input
                  type="text"
                  value={newWine.vintage}
                  onChange={(e) => setNewWine((p) => ({ ...p, vintage: e.target.value }))}
                  placeholder="2021"
                  className="w-full px-3 py-1.5 rounded-lg bg-background border border-border font-mono"
                />
              </div>
              <div>
                <label className="block font-medium text-muted-foreground mb-1">
                  Style
                </label>
                <select
                  value={newWine.colorStyle}
                  onChange={(e) => setNewWine((p) => ({ ...p, colorStyle: e.target.value }))}
                  className="w-full px-2.5 py-1.5 rounded-lg bg-background border border-border"
                >
                  <option value="red">Red</option>
                  <option value="white">White</option>
                  <option value="sparkling">Sparkling</option>
                  <option value="rose">Rosé</option>
                  <option value="dessert">Sweet / Dessert</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block font-medium text-muted-foreground mb-1">
                Country
              </label>
              <input
                type="text"
                value={newWine.country}
                onChange={(e) => setNewWine((p) => ({ ...p, country: e.target.value }))}
                className="w-full px-3 py-1.5 rounded-lg bg-background border border-border"
              />
            </div>

            <div>
              <label className="block font-medium text-muted-foreground mb-1">
                Region / Appellation
              </label>
              <input
                type="text"
                value={newWine.region}
                onChange={(e) => setNewWine((p) => ({ ...p, region: e.target.value }))}
                className="w-full px-3 py-1.5 rounded-lg bg-background border border-border"
              />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block font-medium text-muted-foreground mb-1">
                  Bottles
                </label>
                <input
                  type="number"
                  min="0"
                  value={newWine.bottleQty}
                  onChange={(e) => setNewWine((p) => ({ ...p, bottleQty: e.target.value }))}
                  className="w-full px-3 py-1.5 rounded-lg bg-background border border-border font-mono tabular-nums"
                />
              </div>
              <div>
                <label className="block font-medium text-muted-foreground mb-1">
                  Aging Horizon
                </label>
                <select
                  value={newWine.agingClass}
                  onChange={(e) =>
                    setNewWine((p) => ({
                      ...p,
                      agingClass: e.target.value as WineAgingClass,
                    }))
                  }
                  className="w-full px-2.5 py-1.5 rounded-lg bg-background border border-border"
                >
                  <option value="improve">Will Improve</option>
                  <option value="peak">At Peak Now</option>
                  <option value="fresh">Drink Fresh</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block font-medium text-muted-foreground mb-1">
                Peak Window
              </label>
              <input
                type="text"
                value={newWine.peakWindow}
                onChange={(e) => setNewWine((p) => ({ ...p, peakWindow: e.target.value }))}
                placeholder="e.g. 2027–2034"
                className="w-full px-3 py-1.5 rounded-lg bg-background border border-border font-mono"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block font-medium text-muted-foreground mb-1">
                Food Pairings (comma-separated)
              </label>
              <input
                type="text"
                value={newWine.cellarPairings}
                onChange={(e) => setNewWine((p) => ({ ...p, cellarPairings: e.target.value }))}
                placeholder="Oysters, Roast Chicken, Comté"
                className="w-full px-3 py-1.5 rounded-lg bg-background border border-border"
              />
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-[var(--gallery-hairline)]">
            <button
              type="button"
              onClick={() => setAddOpen(false)}
              className="px-3.5 py-1.5 rounded-full border border-border text-xs cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={addSubmitting || !newWine.title.trim()}
              className="px-4 py-1.5 rounded-full bg-[var(--brand)] text-[var(--brand-foreground)] text-xs font-medium disabled:opacity-50 cursor-pointer"
            >
              {addSubmitting ? "Saving..." : "Save Bottle"}
            </button>
          </div>
        </form>
      </dialog>

      {/* Sommelier Lightbox */}
      <CardLightboxModal
        card={lightboxCard}
        isOpen={Boolean(lightboxCard)}
        onClose={() => {
          setLightboxCard(null);
          void fetchCellar();
        }}
        onCardUpdated={(nextSave, nextEntity) => {
          setLightboxCard((prev) =>
            prev ? { ...prev, save: nextSave, entity: nextEntity ?? prev.entity } : prev
          );
          void fetchCellar();
        }}
        onCardDeleted={() => {
          setLightboxCard(null);
          void fetchCellar();
        }}
      />

      <AuthModal
        isOpen={isAuthOpen}
        onClose={() => setIsAuthOpen(false)}
        onSuccess={() => {
          setIsAuthOpen(false);
          void fetchCellar();
        }}
      />

      <CellarShareModal wine={shareWine} onClose={() => setShareWine(null)} />
    </div>
  );
}
