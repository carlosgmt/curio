"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Loader2,
  Maximize2,
  Pencil,
  Plus,
} from "lucide-react";
import {
  compileDuotonePebble,
  generateFourierPebble,
  type Polarity,
} from "@/aspect/core-math";
import { readDomPolaritySafe } from "@/lib/aspect/planarPebble";
import type { CardData } from "@/components/cards/PolymorphicCard";
import { QuoteEditor } from "@/components/cards/silhouettes/QuoteEditor";
import { QuoteAudioPlayer } from "./QuoteAudioPlayer";
import { apiFetch } from "@/lib/apiClient";
import {
  computeQuoteAgeLabel,
  formatQuoteCopyText,
  formatQuoteDateShort,
  isMatildaSpeakerClient,
  normalizeQuoteCard,
  todayLocalIsoDate,
  type NormalizedQuoteEntry,
} from "@/lib/quotes/format";

export interface MoleskineNotebook3DProps {
  items: CardData[];
  onQuoteSaved?: () => void;
  onCardClick?: (card: CardData) => void;
}

type NotebookPage =
  | { kind: "quote"; pageNumber: number; entry: NormalizedQuoteEntry }
  | { kind: "blank"; pageNumber: number }
  | { kind: "endpaper"; pageNumber: number };

interface FlipState {
  direction: "next" | "prev";
  fromSpread: number;
  toSpread: number;
}

const IVORY_PAPER_VARS: React.CSSProperties = {
  ["--background" as string]: "#FAF6EE",
  ["--card" as string]: "#F4EFE3",
  ["--secondary" as string]: "#EAE2D3",
  ["--border" as string]: "#DDD4C4",
  ["--foreground" as string]: "#1E1A16",
  ["--muted-foreground" as string]: "#6E655A",
  ["--primary" as string]: "#1F1E1C",
  ["--primary-foreground" as string]: "#FAF6EE",
};

const PAPER_EDGE_GRADIENT_LEFT =
  "repeating-linear-gradient(to right, #EFE9DC 0px, #EFE9DC 1px, #DDD3C0 1px, #DDD3C0 2px)";
const PAPER_EDGE_GRADIENT_RIGHT =
  "repeating-linear-gradient(to left, #EFE9DC 0px, #EFE9DC 1px, #DDD3C0 1px, #DDD3C0 2px)";

function padPageNum(n: number): string {
  return String(n).padStart(2, "0");
}

function isInteractiveTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return Boolean(
    target.closest("button, input, textarea, select, a, audio, [data-testid='quote-editor']")
  );
}

function sortTimestamp(card: CardData): string {
  const raw = card.save.createdAt;
  if (typeof raw === "string") return raw;
  try {
    return new Date(raw).toISOString();
  } catch {
    return "";
  }
}

export function MoleskineNotebook3D({
  items,
  onQuoteSaved,
  onCardClick,
}: MoleskineNotebook3DProps) {
  // Polarity for Aspect v8.6 Litho Fourier pebble stage
  const [polarity, setPolarity] = useState<Polarity>("light");
  useEffect(() => {
    const sync = () => setPolarity(readDomPolaritySafe());
    sync();
    const observer = new MutationObserver(sync);
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-polarity", "class"],
    });
    return () => observer.disconnect();
  }, []);

  const pebbleData = useMemo(() => {
    const pebble = generateFourierPebble({
      seed: "curio-m-said-moleskine-v1",
      cx: 360,
      cy: 200,
      rx: 220,
      ry: 155,
    });
    const [startHex, endHex] = compileDuotonePebble(["#C88E3E"], polarity, "tonal-1");
    return { path: pebble.path, startHex, endHex };
  }, [polarity]);

  // Normalize, deduplicate, and sort oldest -> newest (classic notebook order)
  const entries = useMemo(() => {
    const seen = new Set<string>();
    const out: NormalizedQuoteEntry[] = [];
    for (const card of items) {
      const normalized = normalizeQuoteCard(card);
      if (seen.has(normalized.id)) continue;
      seen.add(normalized.id);
      out.push(normalized);
    }
    out.sort((a, b) => {
      const cmp = a.spokenAt.localeCompare(b.spokenAt);
      if (cmp !== 0) return cmp;
      return sortTimestamp(a.card).localeCompare(sortTimestamp(b.card));
    });
    return out;
  }, [items]);

  const pages = useMemo<NotebookPage[]>(() => {
    const list: NotebookPage[] = entries.map((entry, idx) => ({
      kind: "quote",
      pageNumber: idx + 1,
      entry,
    }));
    list.push({ kind: "blank", pageNumber: entries.length + 1 });
    return list;
  }, [entries]);

  const totalPages = pages.length;
  const spreadCount = Math.max(1, Math.ceil(totalPages / 2));
  const lastQuotePageIdx = Math.max(0, entries.length - 1);
  const blankPageIdx = entries.length;
  const blankSpreadIdx = Math.floor(blankPageIdx / 2);

  // Open directly on the spread/page containing the latest quote (or blank if empty)
  const [showCover, setShowCover] = useState(false);
  const [spreadIdx, setSpreadIdx] = useState(() => Math.floor(lastQuotePageIdx / 2));
  const [mobilePageIdx, setMobilePageIdx] = useState(() => lastQuotePageIdx);
  const [flipState, setFlipState] = useState<FlipState | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [tilt, setTilt] = useState<{ rx: number; ry: number }>({ rx: 0, ry: 0 });

  // Blank page quick-entry state
  const [draftText, setDraftText] = useState("");
  const [draftContext, setDraftContext] = useState("");
  const [draftLocation, setDraftLocation] = useState("");
  const [draftSaving, setDraftSaving] = useState(false);
  const [draftError, setDraftError] = useState<string | null>(null);

  const reducedMotionRef = useRef(false);
  const flipTimerRef = useRef<number | null>(null);
  const initializedRef = useRef(false);
  const touchStartRef = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => {
    if (typeof window !== "undefined" && typeof window.matchMedia === "function") {
      reducedMotionRef.current = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    }
    return () => {
      if (flipTimerRef.current) window.clearTimeout(flipTimerRef.current);
    };
  }, []);

  // Re-anchor initial latest position once items hydrate from empty
  useEffect(() => {
    if (!initializedRef.current && entries.length > 0) {
      initializedRef.current = true;
      setSpreadIdx(Math.floor(lastQuotePageIdx / 2));
      setMobilePageIdx(lastQuotePageIdx);
    }
  }, [entries.length, lastQuotePageIdx]);

  // Keep indices clamped safely when items change after save/delete
  useEffect(() => {
    setSpreadIdx((cur) => Math.max(0, Math.min(cur, spreadCount - 1)));
    setMobilePageIdx((cur) => Math.max(0, Math.min(cur, totalPages - 1)));
  }, [spreadCount, totalPages]);

  const ageSpanLabel = useMemo(() => {
    const ages = entries.map((e) => e.ageLabel).filter(Boolean) as string[];
    if (ages.length === 0) return null;
    const first = ages[0];
    const last = ages[ages.length - 1];
    return first === last ? first : `${first} — ${last}`;
  }, [entries]);

  const milestones = useMemo(() => {
    const seen = new Set<string>();
    const list: Array<{ label: string; pageIdx: number; spreadIdx: number }> = [];
    entries.forEach((entry, idx) => {
      const label = entry.ageLabel || formatQuoteDateShort(entry.spokenAt);
      if (!label || seen.has(label)) return;
      seen.add(label);
      list.push({ label, pageIdx: idx, spreadIdx: Math.floor(idx / 2) });
    });
    return list;
  }, [entries]);

  const commitFlipEnd = useCallback((target: number) => {
    if (flipTimerRef.current) {
      window.clearTimeout(flipTimerRef.current);
      flipTimerRef.current = null;
    }
    setSpreadIdx(target);
    setFlipState(null);
  }, []);

  const goToSpread = useCallback(
    (targetRaw: number, forcedDir?: "next" | "prev") => {
      const target = Math.max(0, Math.min(targetRaw, spreadCount - 1));
      setShowCover(false);
      setEditingId(null);
      setTilt({ rx: 0, ry: 0 });
      if (flipState) return;
      if (target === spreadIdx) return;

      if (reducedMotionRef.current) {
        setSpreadIdx(target);
        return;
      }

      const direction = forcedDir ?? (target > spreadIdx ? "next" : "prev");
      setFlipState({ direction, fromSpread: spreadIdx, toSpread: target });
      if (flipTimerRef.current) window.clearTimeout(flipTimerRef.current);
      flipTimerRef.current = window.setTimeout(() => {
        commitFlipEnd(target);
      }, 590);
    },
    [commitFlipEnd, flipState, spreadCount, spreadIdx]
  );

  const handlePrev = useCallback(() => {
    if (showCover) return;
    setEditingId(null);
    // Desktop
    if (typeof window !== "undefined" && window.matchMedia("(min-width: 768px)").matches) {
      if (spreadIdx === 0) {
        setShowCover(true);
      } else {
        goToSpread(spreadIdx - 1, "prev");
      }
      setMobilePageIdx((cur) => Math.max(0, cur - 1));
    } else {
      if (mobilePageIdx === 0) {
        setShowCover(true);
      } else {
        const nextIdx = mobilePageIdx - 1;
        setMobilePageIdx(nextIdx);
        setSpreadIdx(Math.floor(nextIdx / 2));
      }
    }
  }, [goToSpread, mobilePageIdx, showCover, spreadIdx]);

  const handleNext = useCallback(() => {
    setEditingId(null);
    if (showCover) {
      setShowCover(false);
      setSpreadIdx(0);
      setMobilePageIdx(0);
      return;
    }
    if (typeof window !== "undefined" && window.matchMedia("(min-width: 768px)").matches) {
      if (spreadIdx < spreadCount - 1) {
        goToSpread(spreadIdx + 1, "next");
      }
      setMobilePageIdx((cur) => Math.min(totalPages - 1, cur + 1));
    } else {
      if (mobilePageIdx < totalPages - 1) {
        const nextIdx = mobilePageIdx + 1;
        setMobilePageIdx(nextIdx);
        setSpreadIdx(Math.floor(nextIdx / 2));
      }
    }
  }, [goToSpread, mobilePageIdx, showCover, spreadCount, spreadIdx, totalPages]);

  const handleJumpToPage = useCallback(
    (pageIdx: number) => {
      const clamped = Math.max(0, Math.min(pageIdx, totalPages - 1));
      const targetSpread = Math.floor(clamped / 2);
      setMobilePageIdx(clamped);
      if (showCover) {
        setShowCover(false);
        setSpreadIdx(targetSpread);
        return;
      }
      if (typeof window !== "undefined" && window.matchMedia("(min-width: 768px)").matches) {
        goToSpread(targetSpread);
      } else {
        setSpreadIdx(targetSpread);
      }
    },
    [goToSpread, showCover, totalPages]
  );

  // Keyboard navigation
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (editingId !== null) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) {
        return;
      }
      if (e.key === "ArrowLeft") {
        e.preventDefault();
        handlePrev();
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        handleNext();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [editingId, handleNext, handlePrev]);

  const handleMouseMoveStage = (e: React.MouseEvent<HTMLDivElement>) => {
    if (editingId !== null || flipState !== null || reducedMotionRef.current) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const nx = (e.clientX - rect.left) / rect.width - 0.5;
    const ny = (e.clientY - rect.top) / rect.height - 0.5;
    setTilt({ rx: -ny * 4, ry: nx * 7 });
  };

  const handleCopy = (e: React.MouseEvent, entry: NormalizedQuoteEntry) => {
    e.stopPropagation();
    void navigator.clipboard.writeText(formatQuoteCopyText(entry));
    setCopiedId(entry.id);
    setTimeout(() => setCopiedId((cur) => (cur === entry.id ? null : cur)), 1800);
  };

  const handleDiscardDraft = () => {
    setDraftText("");
    setDraftContext("");
    setDraftLocation("");
    setDraftError(null);
  };

  const handleSaveDraft = async () => {
    const quoteText = draftText.trim();
    if (!quoteText || draftSaving) return;
    setDraftSaving(true);
    setDraftError(null);
    try {
      const res = await apiFetch("/api/v1/capture/quote", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          quoteText,
          context: draftContext.trim(),
          locationLabel: draftLocation.trim(),
          speaker: "Matilda",
          spokenAt: todayLocalIsoDate(),
          skipExtract: true,
          captureChannel: "moleskine_page",
        }),
      });
      if (!res.ok) {
        const errBody = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(errBody.error || "Could not ink quote");
      }
      setDraftText("");
      setDraftContext("");
      setDraftLocation("");
      onQuoteSaved?.();
    } catch (err: unknown) {
      setDraftError(err instanceof Error ? err.message : "Could not ink quote");
    } finally {
      setDraftSaving(false);
    }
  };

  const getPageAt = (idx: number): NotebookPage => {
    if (idx >= 0 && idx < pages.length) return pages[idx];
    return { kind: "endpaper", pageNumber: idx + 1 };
  };

  const renderPageContent = (page: NotebookPage, side: "left" | "right" | "single") => {
    const isOuterLeft = side === "left";
    const spineShadow =
      side === "left"
        ? "linear-gradient(to left, rgba(30,26,22,0.12) 0%, rgba(30,26,22,0.03) 6%, rgba(30,26,22,0) 14%)"
        : side === "right"
        ? "linear-gradient(to right, rgba(30,26,22,0.12) 0%, rgba(30,26,22,0.03) 6%, rgba(30,26,22,0) 14%)"
        : "linear-gradient(to right, rgba(30,26,22,0.09) 0%, rgba(30,26,22,0.02) 4%, rgba(30,26,22,0) 10%)";

    const paperRadius =
      side === "left"
        ? "rounded-l-[10px]"
        : side === "right"
        ? "rounded-r-[10px]"
        : "rounded-r-[10px] rounded-l-[3px]";

    if (page.kind === "endpaper") {
      return (
        <div
          className={`relative h-full min-h-[420px] md:min-h-[440px] flex flex-col justify-between p-6 sm:p-8 select-none ${paperRadius}`}
          style={{ ...IVORY_PAPER_VARS, backgroundColor: "#FAF6EE", backgroundImage: spineShadow }}
        >
          <div className="flex items-center justify-between text-xs font-mono tabular-nums text-[#7A7065]">
            <span>{isOuterLeft ? `p. ${padPageNum(page.pageNumber)}` : "Endpaper"}</span>
            <span>{isOuterLeft ? "Endpaper" : `p. ${padPageNum(page.pageNumber)}`}</span>
          </div>

          <div className="my-auto py-8 text-center space-y-4">
            <p className="font-serif-editorial text-2xl text-[#1E1A16]">M said</p>
            <div className="space-y-1 text-xs font-mono tabular-nums text-[#6E655A]">
              <p>
                {entries.length} {entries.length === 1 ? "quote" : "quotes"} inked
              </p>
              {ageSpanLabel && <p>{ageSpanLabel}</p>}
            </div>
            <div className="flex items-center justify-center gap-2 pt-2">
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setShowCover(true);
                }}
                className="px-3 py-1.5 rounded-full text-xs font-mono border border-[#D4C9B6] text-[#1E1A16] hover:bg-[#EAE2D3] transition-colors cursor-pointer"
              >
                Cover
              </button>
              {entries.length > 0 && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    handleJumpToPage(0);
                  }}
                  className="px-3 py-1.5 rounded-full text-xs font-mono bg-[#1F1E1C] text-[#FAF6EE] hover:opacity-90 transition-opacity cursor-pointer"
                >
                  p. 01
                </button>
              )}
            </div>
          </div>

          <div className="border-t border-[#E6DFD1] pt-3 text-center text-xs font-mono text-[#8A8073]">
            Volume I · Private
          </div>
        </div>
      );
    }

    if (page.kind === "blank") {
      const todayIso = todayLocalIsoDate();
      const todayAge = computeQuoteAgeLabel(todayIso);
      const todayMeta = [todayAge, "Today"].filter(Boolean).join(" · ");
      const hasDraft = Boolean(draftText.trim() || draftContext.trim() || draftLocation.trim());

      return (
        <div
          className={`relative h-full min-h-[420px] md:min-h-[440px] flex flex-col justify-between p-6 sm:p-8 ${paperRadius}`}
          style={{ ...IVORY_PAPER_VARS, backgroundColor: "#FAF6EE", backgroundImage: spineShadow }}
          onClick={(e) => e.stopPropagation()}
        >
          <div className="flex items-center justify-between gap-2 text-xs font-mono tabular-nums text-[#7A7065]">
            <span>{isOuterLeft ? `p. ${padPageNum(page.pageNumber)}` : todayMeta}</span>
            <span>{isOuterLeft ? todayMeta : `p. ${padPageNum(page.pageNumber)}`}</span>
          </div>

          <div className="my-auto py-5 space-y-4">
            <label className="block space-y-1.5">
              <span className="text-xs font-mono text-[#7A7065]">Next quote</span>
              <textarea
                rows={4}
                value={draftText}
                onChange={(e) => setDraftText(e.target.value)}
                placeholder="Write what Matilda said..."
                className="w-full resize-none bg-transparent border border-[#DDD4C4] rounded-xl px-3.5 py-3 font-serif-editorial text-lg leading-relaxed text-[#1E1A16] placeholder:text-[#9C9285] focus:outline-none focus:border-[#C88E3E]"
              />
            </label>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <input
                type="text"
                value={draftContext}
                onChange={(e) => setDraftContext(e.target.value)}
                placeholder="Context (e.g. bedtime)"
                className="w-full bg-transparent border border-[#DDD4C4] rounded-xl px-3 py-2 text-xs text-[#1E1A16] placeholder:text-[#9C9285] focus:outline-none focus:border-[#C88E3E]"
              />
              <input
                type="text"
                value={draftLocation}
                onChange={(e) => setDraftLocation(e.target.value)}
                placeholder="Location (e.g. Zürich)"
                className="w-full bg-transparent border border-[#DDD4C4] rounded-xl px-3 py-2 text-xs text-[#1E1A16] placeholder:text-[#9C9285] focus:outline-none focus:border-[#C88E3E]"
              />
            </div>

            {draftError && (
              <p className="text-xs text-[#9E2A2B] font-mono">{draftError}</p>
            )}
          </div>

          <div className="border-t border-[#E6DFD1] pt-3 flex items-center justify-between gap-2">
            <span className="text-xs font-mono text-[#8A8073]">Matilda · {todayIso}</span>
            <div className="flex items-center gap-2">
              {hasDraft && (
                <button
                  type="button"
                  onClick={handleDiscardDraft}
                  disabled={draftSaving}
                  className="px-3 py-1.5 rounded-full text-xs font-mono text-[#6E655A] hover:text-[#1E1A16] border border-[#DDD4C4] cursor-pointer disabled:opacity-40"
                >
                  Discard
                </button>
              )}
              <button
                type="button"
                onClick={handleSaveDraft}
                disabled={draftSaving || !draftText.trim()}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-mono font-medium bg-[#1F1E1C] text-[#FAF6EE] hover:opacity-90 disabled:opacity-40 cursor-pointer"
              >
                {draftSaving && <Loader2 className="w-3 h-3 animate-spin" aria-hidden="true" />}
                <span>Ink Quote</span>
              </button>
            </div>
          </div>
        </div>
      );
    }

    const { entry } = page;
    const isEditing = editingId === entry.id;
    const folioMeta = [entry.ageLabel, formatQuoteDateShort(entry.spokenAt)]
      .filter(Boolean)
      .join(" · ");
    const speakerExtra = !isMatildaSpeakerClient(entry.speaker) ? entry.speaker : null;
    const footerMeta = [speakerExtra, entry.context, entry.locationLabel]
      .filter(Boolean)
      .join(" · ");
    const quoteTextClass =
      entry.text.length > 180
        ? "text-lg sm:text-xl leading-[1.45]"
        : "text-xl sm:text-2xl leading-[1.45]";

    return (
      <div
        className={`relative h-full min-h-[420px] md:min-h-[440px] flex flex-col justify-between p-6 sm:p-8 ${paperRadius}`}
        style={{ ...IVORY_PAPER_VARS, backgroundColor: "#FAF6EE", backgroundImage: spineShadow }}
      >
        {/* Top folio */}
        <div className="flex items-center justify-between gap-2 text-xs font-mono tabular-nums text-[#7A7065]">
          <span>{isOuterLeft ? `p. ${padPageNum(page.pageNumber)}` : folioMeta}</span>
          <span>{isOuterLeft ? folioMeta : `p. ${padPageNum(page.pageNumber)}`}</span>
        </div>

        {/* Center quote body or inline editor */}
        <div className="my-auto py-6 space-y-5">
          {isEditing ? (
            <QuoteEditor
              saveId={entry.id}
              existingCustom={
                (typeof entry.card.save.userCustomValues === "object" &&
                  entry.card.save.userCustomValues) ||
                {}
              }
              initial={{
                text: entry.text,
                author: entry.speaker,
                date: entry.spokenAt,
                work: "",
                location: entry.locationLabel,
                context: entry.context,
              }}
              onCancel={() => setEditingId(null)}
              onSaved={() => {
                setEditingId(null);
                onQuoteSaved?.();
              }}
            />
          ) : (
            <>
              <blockquote
                className={`font-serif-editorial text-[#1E1A16] tracking-[-0.015em] whitespace-pre-wrap ${quoteTextClass}`}
              >
                &ldquo;{entry.text}&rdquo;
              </blockquote>

              {entry.audioUrl && (
                <QuoteAudioPlayer
                  src={entry.audioUrl}
                  durationSec={entry.audioDurationSec}
                />
              )}
            </>
          )}
        </div>

        {/* Bottom hairline metadata + actions */}
        <div className="border-t border-[#E6DFD1] pt-3 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            {footerMeta ? (
              <span className="text-xs text-[#6E655A] truncate">{footerMeta}</span>
            ) : (
              <span className="text-xs font-mono text-[#8A8073]">{entry.speaker}</span>
            )}
            {entry.capturedBy && (
              <span className="shrink-0 px-2 py-0.5 rounded-full text-xs font-mono bg-[#EAE2D3] text-[#5C5348]">
                {entry.capturedBy}
              </span>
            )}
          </div>

          {!isEditing && (
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={(e) => handleCopy(e, entry)}
                className="p-1.5 rounded-full border border-[#DDD4C4] text-[#6E655A] hover:text-[#1E1A16] hover:bg-[#EAE2D3] transition-colors cursor-pointer"
                title="Copy quote"
                aria-label="Copy quote"
              >
                {copiedId === entry.id ? (
                  <Check className="w-3.5 h-3.5 text-[#38503B]" aria-hidden="true" />
                ) : (
                  <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                )}
              </button>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setEditingId(entry.id);
                }}
                className="p-1.5 rounded-full border border-[#DDD4C4] text-[#6E655A] hover:text-[#1E1A16] hover:bg-[#EAE2D3] transition-colors cursor-pointer"
                title="Edit quote"
                aria-label="Edit quote"
              >
                <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
              {onCardClick && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onCardClick(entry.card);
                  }}
                  className="p-1.5 rounded-full border border-[#DDD4C4] text-[#6E655A] hover:text-[#1E1A16] hover:bg-[#EAE2D3] transition-colors cursor-pointer"
                  title="Open details"
                  aria-label="Open details"
                >
                  <Maximize2 className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    );
  };

  // Compute underlying & hinged leaf pages during active 3D turn
  const activeLeftSpread = flipState
    ? flipState.direction === "next"
      ? flipState.fromSpread
      : flipState.toSpread
    : spreadIdx;
  const activeRightSpread = flipState
    ? flipState.direction === "next"
      ? flipState.toSpread
      : flipState.fromSpread
    : spreadIdx;

  const baseLeftPage = getPageAt(activeLeftSpread * 2);
  const baseRightPage = getPageAt(activeRightSpread * 2 + 1);

  const leftStackWidth = Math.min(12, Math.max(3, 3 + spreadIdx * 2));
  const rightStackWidth = Math.min(12, Math.max(3, 3 + (spreadCount - 1 - spreadIdx) * 2));

  const currentLeftPageNum = padPageNum(spreadIdx * 2 + 1);
  const currentRightPageNum = padPageNum(Math.min(totalPages, spreadIdx * 2 + 2));
  const desktopReadout =
    spreadIdx * 2 + 2 <= totalPages
      ? `p. ${currentLeftPageNum}–${currentRightPageNum} of ${padPageNum(totalPages)}`
      : `p. ${currentLeftPageNum} of ${padPageNum(totalPages)}`;
  const mobileReadout = `p. ${padPageNum(mobilePageIdx + 1)} of ${padPageNum(totalPages)}`;

  const handleSpreadSurfaceClick = (e: React.MouseEvent<HTMLDivElement>, zone: "left" | "right") => {
    if (editingId !== null || flipState !== null) return;
    if (isInteractiveTarget(e.target)) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const relX = (e.clientX - rect.left) / rect.width;
    if (zone === "left" && relX < 0.22) {
      handlePrev();
    } else if (zone === "right" && relX > 0.78) {
      handleNext();
    }
  };

  const handleTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (editingId !== null || isInteractiveTarget(e.target)) {
      touchStartRef.current = null;
      return;
    }
    const t = e.touches[0];
    touchStartRef.current = { x: t.clientX, y: t.clientY };
  };

  const handleTouchEnd = (e: React.TouchEvent<HTMLDivElement>) => {
    const start = touchStartRef.current;
    touchStartRef.current = null;
    if (!start || editingId !== null) return;
    const t = e.changedTouches[0];
    const dx = t.clientX - start.x;
    const dy = t.clientY - start.y;
    if (Math.abs(dx) >= 50 && Math.abs(dx) > Math.abs(dy)) {
      if (dx < 0) handleNext();
      else handlePrev();
    }
  };

  return (
    <div className="relative overflow-hidden rounded-2xl border border-border bg-background px-3 py-6 sm:px-6 sm:py-8">
      <style>{`
        @keyframes moleskine-turn-next {
          0% { transform: rotateY(0deg); }
          100% { transform: rotateY(-180deg); }
        }
        @keyframes moleskine-turn-prev {
          0% { transform: rotateY(0deg); }
          100% { transform: rotateY(180deg); }
        }
      `}</style>

      {/* Aspect v8.6 Litho organic Fourier pebble backdrop */}
      <svg
        viewBox="0 0 720 400"
        preserveAspectRatio="xMidYMid slice"
        aria-hidden="true"
        className={`pointer-events-none absolute inset-0 w-full h-full ${
          polarity === "light" ? "opacity-25" : "opacity-20"
        }`}
      >
        <defs>
          <linearGradient id="msaid-moleskine-pebble" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor={pebbleData.startHex} />
            <stop offset="100%" stopColor={pebbleData.endHex} />
          </linearGradient>
        </defs>
        <path d={pebbleData.path} fill="url(#msaid-moleskine-pebble)" />
      </svg>

      {/* Grounded 1px horizon rule */}
      <div
        className="pointer-events-none absolute inset-x-0 bottom-[28%] h-px bg-border"
        aria-hidden="true"
      />

      <div className="relative z-10 space-y-5">
        {showCover ? (
          /* Closed Obsidian Moleskine Cover */
          <div className="flex justify-center py-4">
            <div
              role="button"
              tabIndex={0}
              onClick={() => {
                setShowCover(false);
                setSpreadIdx(0);
                setMobilePageIdx(0);
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  setShowCover(false);
                  setSpreadIdx(0);
                  setMobilePageIdx(0);
                }
              }}
              aria-label="Open M said notebook"
              className="relative w-full max-w-[330px] aspect-[3/4.2] bg-[#1F1E1C] rounded-r-[18px] rounded-l-[4px] px-9 py-10 flex flex-col justify-between cursor-pointer transition-transform duration-200 hover:-translate-y-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C88E3E]"
            >
              {/* Spine crease */}
              <span
                className="pointer-events-none absolute left-4 inset-y-0 w-px bg-black/50"
                aria-hidden="true"
              />
              <span
                className="pointer-events-none absolute left-[17px] inset-y-0 w-px bg-white/10"
                aria-hidden="true"
              />

              {/* Vertical matte elastic closure band */}
              <span
                className="pointer-events-none absolute right-6 inset-y-0 w-3.5 bg-[#151412]"
                aria-hidden="true"
              />

              {/* Woven archival ochre bookmark ribbon */}
              <span
                className="pointer-events-none absolute left-10 -bottom-5 w-3 h-7 bg-[#C88E3E]"
                style={{ clipPath: "polygon(0 0, 100% 0, 100% 100%, 50% 78%, 0 100%)" }}
                aria-hidden="true"
              />

              <div className="pl-2 pr-6 text-xs font-mono tracking-[0.18em] uppercase text-[#C88E3E]/80">
                Volume I · Private
              </div>

              <div className="pl-2 pr-6 space-y-2">
                <h2 className="font-serif-editorial text-5xl tracking-[-0.02em] text-[#C88E3E]">
                  M said
                </h2>
                <div className="h-px w-12 bg-[#C88E3E]/40" aria-hidden="true" />
                <p className="text-xs font-mono tabular-nums text-[#E6DFD1]/75 pt-1">
                  {entries.length} {entries.length === 1 ? "quote" : "quotes"}
                  {ageSpanLabel ? ` · ${ageSpanLabel}` : ""}
                </p>
              </div>

              <div className="pl-2 pr-6 flex items-center justify-between gap-2 text-xs font-mono text-[#E6DFD1]/70">
                <span>Open p. 01 →</span>
                {entries.length > 2 && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleJumpToPage(lastQuotePageIdx);
                    }}
                    className="px-2.5 py-1 rounded-full border border-[#C88E3E]/50 text-[#C88E3E] hover:bg-[#C88E3E]/15 transition-colors cursor-pointer"
                  >
                    Latest →
                  </button>
                )}
              </div>
            </div>
          </div>
        ) : (
          <>
            {/* Desktop 2-page CSS 3D hinged spread */}
            <div
              className="hidden md:block mx-auto max-w-[960px]"
              style={{ perspective: "2200px" }}
              onMouseMove={handleMouseMoveStage}
              onMouseLeave={() => setTilt({ rx: 0, ry: 0 })}
            >
              <div
                className="relative bg-[#1F1E1C] p-[5px] rounded-[14px]"
                style={{
                  transform: `rotateX(${tilt.rx.toFixed(2)}deg) rotateY(${tilt.ry.toFixed(2)}deg)`,
                  transition: flipState ? "none" : "transform 220ms ease-out",
                  transformStyle: "preserve-3d",
                }}
              >
                {/* Woven ochre bookmark ribbon peek at center bottom */}
                <span
                  className="pointer-events-none absolute left-1/2 -translate-x-1/2 -bottom-4 w-3 h-5 bg-[#C88E3E] z-20"
                  style={{ clipPath: "polygon(0 0, 100% 0, 100% 100%, 50% 76%, 0 100%)" }}
                  aria-hidden="true"
                />

                <div className="relative flex items-stretch">
                  {/* Left stacked paper edge */}
                  <div
                    className="shrink-0 rounded-l-[10px] border-r border-[#CFC4B0]"
                    style={{ width: `${leftStackWidth}px`, backgroundImage: PAPER_EDGE_GRADIENT_LEFT }}
                    aria-hidden="true"
                  />

                  {/* Spread surface */}
                  <div
                    className="relative flex-1 grid grid-cols-2 min-w-0"
                    style={{ transformStyle: "preserve-3d" }}
                  >
                    {/* Left underlying page */}
                    <div
                      className="min-w-0"
                      onClick={(e) => handleSpreadSurfaceClick(e, "left")}
                    >
                      {renderPageContent(baseLeftPage, "left")}
                    </div>

                    {/* Right underlying page */}
                    <div
                      className="min-w-0"
                      onClick={(e) => handleSpreadSurfaceClick(e, "right")}
                    >
                      {renderPageContent(baseRightPage, "right")}
                    </div>

                    {/* Center stitched spine gutter */}
                    <span
                      className="pointer-events-none absolute left-1/2 -translate-x-1/2 inset-y-0 w-px bg-[#C9BFA9] z-10"
                      aria-hidden="true"
                    />

                    {/* Active 3D hinged turning leaf */}
                    {flipState && (
                      <div
                        className="pointer-events-none absolute inset-y-0 z-30"
                        style={
                          flipState.direction === "next"
                            ? {
                                left: "50%",
                                width: "50%",
                                transformOrigin: "left center",
                                transformStyle: "preserve-3d",
                                animation:
                                  "moleskine-turn-next 580ms cubic-bezier(0.32, 0.04, 0.18, 1) forwards",
                              }
                            : {
                                left: "0%",
                                width: "50%",
                                transformOrigin: "right center",
                                transformStyle: "preserve-3d",
                                animation:
                                  "moleskine-turn-prev 580ms cubic-bezier(0.32, 0.04, 0.18, 1) forwards",
                              }
                        }
                        onAnimationEnd={() => commitFlipEnd(flipState.toSpread)}
                      >
                        {/* Front face */}
                        <div
                          className="absolute inset-0 overflow-hidden"
                          style={{ backfaceVisibility: "hidden" }}
                        >
                          {flipState.direction === "next"
                            ? renderPageContent(getPageAt(flipState.fromSpread * 2 + 1), "right")
                            : renderPageContent(getPageAt(flipState.fromSpread * 2), "left")}
                        </div>

                        {/* Back face */}
                        <div
                          className="absolute inset-0 overflow-hidden"
                          style={{
                            backfaceVisibility: "hidden",
                            transform: "rotateY(180deg)",
                          }}
                        >
                          {flipState.direction === "next"
                            ? renderPageContent(getPageAt(flipState.toSpread * 2), "left")
                            : renderPageContent(getPageAt(flipState.toSpread * 2 + 1), "right")}
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Right stacked paper edge */}
                  <div
                    className="shrink-0 rounded-r-[10px] border-l border-[#CFC4B0]"
                    style={{ width: `${rightStackWidth}px`, backgroundImage: PAPER_EDGE_GRADIENT_RIGHT }}
                    aria-hidden="true"
                  />
                </div>
              </div>
            </div>

            {/* Mobile 1-page view */}
            <div
              className="md:hidden relative bg-[#1F1E1C] p-[4px] pl-[2px] rounded-r-[14px] rounded-l-[6px]"
              onTouchStart={handleTouchStart}
              onTouchEnd={handleTouchEnd}
            >
              <div className="relative flex items-stretch">
                <div className="flex-1 min-w-0">
                  {renderPageContent(getPageAt(mobilePageIdx), "single")}
                </div>
                <div
                  className="shrink-0 w-[6px] rounded-r-[10px] border-l border-[#CFC4B0]"
                  style={{ backgroundImage: PAPER_EDGE_GRADIENT_RIGHT }}
                  aria-hidden="true"
                />
              </div>
            </div>
          </>
        )}

        {/* Bottom controls + scrollable age-chapter ribbon index */}
        <div className="pt-2 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={handlePrev}
              disabled={showCover}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full text-xs font-mono border border-border bg-card text-foreground hover:border-[var(--brand)]/60 disabled:opacity-40 cursor-pointer transition-colors"
            >
              <ChevronLeft className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Prev</span>
            </button>

            <div className="text-xs font-mono tabular-nums text-muted-foreground">
              {showCover ? (
                "Cover"
              ) : (
                <>
                  <span className="hidden md:inline">{desktopReadout}</span>
                  <span className="md:hidden">{mobileReadout}</span>
                </>
              )}
            </div>

            <button
              type="button"
              onClick={handleNext}
              disabled={!showCover && spreadIdx >= spreadCount - 1}
              className="hidden md:inline-flex items-center gap-1 px-3 py-1.5 rounded-full text-xs font-mono border border-border bg-card text-foreground hover:border-[var(--brand)]/60 disabled:opacity-40 cursor-pointer transition-colors"
            >
              <span>Next</span>
              <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={handleNext}
              disabled={!showCover && mobilePageIdx >= totalPages - 1}
              className="md:hidden inline-flex items-center gap-1 px-3 py-1.5 rounded-full text-xs font-mono border border-border bg-card text-foreground hover:border-[var(--brand)]/60 disabled:opacity-40 cursor-pointer transition-colors"
            >
              <span>Next</span>
              <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>

          <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
            <button
              type="button"
              onClick={() => {
                setEditingId(null);
                setShowCover(true);
              }}
              className={`shrink-0 px-2.5 py-1 rounded-full text-xs font-mono border cursor-pointer transition-colors ${
                showCover
                  ? "bg-primary text-primary-foreground border-primary"
                  : "bg-card text-muted-foreground border-border hover:text-foreground"
              }`}
            >
              Cover
            </button>

            {milestones.map((m) => {
              const isActive =
                !showCover && (spreadIdx === m.spreadIdx || mobilePageIdx === m.pageIdx);
              return (
                <button
                  key={m.label}
                  type="button"
                  onClick={() => handleJumpToPage(m.pageIdx)}
                  className={`shrink-0 px-2.5 py-1 rounded-full text-xs font-mono tabular-nums border cursor-pointer transition-colors ${
                    isActive
                      ? "bg-primary text-primary-foreground border-primary"
                      : "bg-card text-muted-foreground border-border hover:text-foreground"
                  }`}
                >
                  {m.label}
                </button>
              );
            })}

            <button
              type="button"
              onClick={() => handleJumpToPage(blankPageIdx)}
              className={`shrink-0 inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-mono border cursor-pointer transition-colors ${
                !showCover && (spreadIdx === blankSpreadIdx || mobilePageIdx === blankPageIdx)
                  ? "bg-primary text-primary-foreground border-primary"
                  : "bg-card text-muted-foreground border-border hover:text-foreground"
              }`}
            >
              <Plus className="w-3 h-3" aria-hidden="true" />
              <span>Blank Page</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
