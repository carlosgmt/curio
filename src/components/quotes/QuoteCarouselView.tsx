"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { Check, Copy, Mic, Pencil } from "lucide-react";
import { compilePastelPebble } from "@/aspect/core-math";
import { ArtifactCarousel, QuoteCarouselCard, type ArtifactCarouselItem } from "@/aspect/react";
import type { CardData } from "@/components/cards/PolymorphicCard";
import { QuoteEditor } from "@/components/cards/silhouettes/QuoteEditor";
import { useResolvedPolarity } from "@/lib/theme/useResolvedPolarity";
import {
  formatAudioTime,
  formatQuoteCopyText,
  formatQuoteDateShort,
  normalizeQuoteCard,
  type NormalizedQuoteEntry,
} from "@/lib/quotes/format";

const QUOTE_PEBBLE_SEEDS = ["#C88E3E", "#58856F", "#C55836", "#2D4256"] as const;

export interface QuoteCarouselViewProps {
  items: CardData[];
  onQuoteSaved?: () => void;
  onCardClick?: (card: CardData) => void;
}

export function QuoteCarouselView({ items, onQuoteSaved, onCardClick }: QuoteCarouselViewProps) {
  const polarity = useResolvedPolarity();
  const audioRef = useRef<HTMLAudioElement>(null);

  const [audioOnly, setAudioOnly] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const [playingId, setPlayingId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const entries = useMemo<NormalizedQuoteEntry[]>(() => {
    const normalized = items
      .map(normalizeQuoteCard)
      .filter((entry) => (!audioOnly ? true : Boolean(entry.audioUrl)));
    normalized.sort((a, b) => b.spokenAt.localeCompare(a.spokenAt));
    return normalized;
  }, [items, audioOnly]);

  const safeIndex = entries.length > 0 ? Math.min(activeIndex, entries.length - 1) : 0;
  const activeEntry = entries[safeIndex] ?? null;

  const stopAudio = () => {
    const el = audioRef.current;
    if (el) {
      el.pause();
      el.currentTime = 0;
    }
    setPlayingId(null);
  };

  useEffect(() => {
    return () => {
      const el = audioRef.current;
      if (el) el.pause();
    };
  }, []);

  const handleStep = (nextIdx: number) => {
    stopAudio();
    setEditingId(null);
    setActiveIndex(nextIdx);
  };

  const toggleAudio = (entry: NormalizedQuoteEntry) => {
    const el = audioRef.current;
    if (!el || !entry.audioUrl) return;
    if (playingId === entry.id) {
      el.pause();
      setPlayingId(null);
      return;
    }
    if (el.getAttribute("src") !== entry.audioUrl) {
      el.setAttribute("src", entry.audioUrl);
      el.currentTime = 0;
    }
    void el
      .play()
      .then(() => setPlayingId(entry.id))
      .catch(() => setPlayingId(null));
  };

  const handleCopy = (entry: NormalizedQuoteEntry) => {
    void navigator.clipboard.writeText(formatQuoteCopyText(entry));
    setCopiedId(entry.id);
    setTimeout(() => setCopiedId((cur) => (cur === entry.id ? null : cur)), 1800);
  };

  const carouselItems = useMemo<ArtifactCarouselItem[]>(() => {
    return entries.map((entry, idx) => {
      const meta = [entry.ageLabel, formatQuoteDateShort(entry.spokenAt)].filter(Boolean).join(" · ");
      const subtitle = [entry.context, entry.locationLabel].filter(Boolean).join(" · ") || undefined;
      const audioLabel = entry.audioUrl ? formatAudioTime(entry.audioDurationSec) : undefined;
      const pebbleFill = compilePastelPebble(
        QUOTE_PEBBLE_SEEDS[idx % QUOTE_PEBBLE_SEEDS.length],
        polarity
      );
      return {
        id: entry.id,
        title: meta || entry.speaker,
        subtitle,
        pebbleSeed: `m-said-${entry.id}`,
        pebbleFill,
        artifact: (
          <QuoteCarouselCard
            quote={`“${entry.text}”`}
            author={entry.speaker}
            meta={meta || undefined}
            audioLabel={audioLabel}
            playing={playingId === entry.id}
            onPlayAudio={entry.audioUrl ? () => toggleAudio(entry) : undefined}
          />
        ),
        sideArtifact: (
          <QuoteCarouselCard
            quote={`“${entry.text}”`}
            author={entry.speaker}
            meta={meta || undefined}
            audioLabel={audioLabel}
          />
        ),
      };
    });
  }, [entries, polarity, playingId]);

  const editingEntry = editingId ? entries.find((e) => e.id === editingId) ?? null : null;

  return (
    <div className="space-y-5">
      <audio
        ref={audioRef}
        preload="none"
        onEnded={() => setPlayingId(null)}
        onPause={() => setPlayingId(null)}
        aria-hidden="true"
      />

      <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-border">
        <button
          type="button"
          onClick={() => {
            stopAudio();
            setEditingId(null);
            setActiveIndex(0);
            setAudioOnly((v) => !v);
          }}
          className={`inline-flex items-center gap-1 px-3 py-1 rounded-full text-xs font-mono border cursor-pointer transition-colors ${
            audioOnly
              ? "bg-primary text-primary-foreground border-primary"
              : "bg-card text-muted-foreground border-border hover:text-foreground"
          }`}
        >
          <Mic className="w-3 h-3" aria-hidden="true" />
          <span>{audioOnly ? "With Audio" : "All Quotes"}</span>
        </button>

        <span className="text-xs font-mono tabular-nums text-muted-foreground">
          {entries.length} {entries.length === 1 ? "quote" : "quotes"}
        </span>
      </div>

      {entries.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-border bg-card/40 p-10 text-center">
          <p className="text-sm text-muted-foreground">
            {audioOnly ? "No voice-recorded quotes yet." : "No quotes captured yet."}
          </p>
        </div>
      ) : (
        <div className="space-y-5">
          <ArtifactCarousel
            variant="quote"
            pebbleSize={248}
            items={carouselItems}
            index={safeIndex}
            onChange={handleStep}
            ariaLabel="M Said quote deck"
            actions={
              activeEntry ? (
                <div className="flex flex-wrap items-center justify-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleCopy(activeEntry)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-mono border border-border bg-card text-foreground hover:border-[var(--brand)]/50 cursor-pointer transition-colors"
                  >
                    {copiedId === activeEntry.id ? (
                      <Check className="w-3.5 h-3.5 text-[var(--positive)]" aria-hidden="true" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                    )}
                    <span>{copiedId === activeEntry.id ? "Copied" : "Copy"}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setEditingId((cur) => (cur === activeEntry.id ? null : activeEntry.id))
                    }
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-mono border border-border bg-card text-foreground hover:border-[var(--brand)]/50 cursor-pointer transition-colors"
                  >
                    <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>{editingId === activeEntry.id ? "Close Edit" : "Edit"}</span>
                  </button>
                  {onCardClick && (
                    <button
                      type="button"
                      onClick={() => onCardClick(activeEntry.card)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-mono border border-border bg-card text-foreground hover:border-[var(--brand)]/50 cursor-pointer transition-colors"
                    >
                      <span>Details</span>
                    </button>
                  )}
                </div>
              ) : undefined
            }
          />

          {editingEntry && (
            <div className="max-w-xl mx-auto rounded-2xl border border-border bg-card p-4 sm:p-5">
              <QuoteEditor
                saveId={editingEntry.id}
                existingCustom={
                  (typeof editingEntry.card.save.userCustomValues === "object" &&
                    editingEntry.card.save.userCustomValues) ||
                  {}
                }
                initial={{
                  text: editingEntry.text,
                  author: editingEntry.speaker,
                  date: editingEntry.spokenAt,
                  work: "",
                  location: editingEntry.locationLabel,
                  context: editingEntry.context,
                }}
                onCancel={() => setEditingId(null)}
                onSaved={() => {
                  setEditingId(null);
                  onQuoteSaved?.();
                }}
              />
            </div>
          )}
        </div>
      )}
    </div>
  );
}
