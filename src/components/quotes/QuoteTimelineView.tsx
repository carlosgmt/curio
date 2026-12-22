"use client";

import React, { useEffect, useMemo, useState } from "react";
import { Check, Copy, Mic, Pencil } from "lucide-react";
import type { CardData } from "@/components/cards/PolymorphicCard";
import { QuoteEditor } from "@/components/cards/silhouettes/QuoteEditor";
import { QuoteAudioPlayer } from "./QuoteAudioPlayer";
import {
  formatQuoteCopyText,
  formatQuoteDateShort,
  normalizeQuoteCard,
  type NormalizedQuoteEntry,
} from "@/lib/quotes/format";

export interface QuoteTimelineViewProps {
  items: CardData[];
  onQuoteSaved?: () => void;
  onCardClick?: (card: CardData) => void;
}

export function QuoteTimelineView({ items, onQuoteSaved, onCardClick }: QuoteTimelineViewProps) {
  const [order, setOrder] = useState<"desc" | "asc">("desc");
  const [audioOnly, setAudioOnly] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem("curio_msaid_order");
      if (saved === "asc" || saved === "desc") setOrder(saved);
    } catch {
      // ignore storage failure
    }
  }, []);

  const toggleOrder = (next: "desc" | "asc") => {
    setOrder(next);
    try {
      window.localStorage.setItem("curio_msaid_order", next);
    } catch {
      // ignore
    }
  };

  const chapters = useMemo(() => {
    const entries = items
      .map(normalizeQuoteCard)
      .filter((entry) => (!audioOnly ? true : Boolean(entry.audioUrl)));

    entries.sort((a, b) => {
      const cmp = a.spokenAt.localeCompare(b.spokenAt);
      return order === "desc" ? -cmp : cmp;
    });

    const groups: Array<{ key: string; label: string; entries: NormalizedQuoteEntry[] }> = [];
    for (const entry of entries) {
      const last = groups[groups.length - 1];
      if (last && last.key === entry.chapterKey) {
        last.entries.push(entry);
      } else {
        groups.push({ key: entry.chapterKey, label: entry.chapterLabel, entries: [entry] });
      }
    }
    return { groups, totalCount: entries.length };
  }, [items, order, audioOnly]);

  const handleCopy = (e: React.MouseEvent, entry: NormalizedQuoteEntry) => {
    e.stopPropagation();
    void navigator.clipboard.writeText(formatQuoteCopyText(entry));
    setCopiedId(entry.id);
    setTimeout(() => setCopiedId((cur) => (cur === entry.id ? null : cur)), 1800);
  };

  return (
    <div className="space-y-5">
      {/* Compact utility strip */}
      <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-border">
        <div className="flex items-center gap-2">
          <div className="inline-flex items-center p-0.5 rounded-full border border-border bg-secondary">
            <button
              type="button"
              onClick={() => toggleOrder("desc")}
              className={`px-3 py-1 rounded-full text-xs font-medium cursor-pointer transition-colors ${
                order === "desc" ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground"
              }`}
            >
              Newest
            </button>
            <button
              type="button"
              onClick={() => toggleOrder("asc")}
              className={`px-3 py-1 rounded-full text-xs font-medium cursor-pointer transition-colors ${
                order === "asc" ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground"
              }`}
            >
              Oldest
            </button>
          </div>

          <button
            type="button"
            onClick={() => setAudioOnly((v) => !v)}
            className={`inline-flex items-center gap-1 px-3 py-1 rounded-full text-xs font-mono border cursor-pointer transition-colors ${
              audioOnly
                ? "bg-primary text-primary-foreground border-primary"
                : "bg-card text-muted-foreground border-border hover:text-foreground"
            }`}
          >
            <Mic className="w-3 h-3" aria-hidden="true" />
            <span>{audioOnly ? "With Audio" : "All"}</span>
          </button>
        </div>

        <span className="text-xs font-mono tabular-nums text-muted-foreground">
          {chapters.totalCount} {chapters.totalCount === 1 ? "quote" : "quotes"}
        </span>
      </div>

      {chapters.groups.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-border bg-card/40 p-10 text-center">
          <p className="text-sm text-muted-foreground">
            {audioOnly ? "No voice-recorded quotes yet." : "No quotes captured yet."}
          </p>
        </div>
      ) : (
        <div className="space-y-8">
          {chapters.groups.map((chapter) => (
            <section key={chapter.key} className="space-y-3">
              <div className="flex items-center gap-3">
                <h3 className="text-xs font-mono font-semibold text-foreground tabular-nums px-2.5 py-1 rounded-full bg-secondary border border-border">
                  {chapter.label}
                </h3>
                <span className="flex-1 h-px bg-border" aria-hidden="true" />
              </div>

              <div className="relative pl-6 sm:pl-8 space-y-4">
                <span
                  className="absolute left-2 sm:left-3 top-2 bottom-2 w-px bg-border"
                  aria-hidden="true"
                />

                {chapter.entries.map((entry) => {
                  const isEditing = editingId === entry.id;
                  const metaParts = [entry.context, entry.locationLabel].filter(Boolean).join(" · ");

                  return (
                    <article key={entry.id} className="relative">
                      <span
                        className="absolute -left-[21px] sm:-left-[25px] top-5 w-2.5 h-2.5 rounded-full bg-[var(--brand)] border-2 border-background"
                        aria-hidden="true"
                      />

                      <div
                        className="rounded-2xl border border-border bg-card p-4 sm:p-5 space-y-3 transition-colors hover:border-[var(--brand)]/50 cursor-pointer"
                        onClick={() => {
                          if (!isEditing) onCardClick?.(entry.card);
                        }}
                      >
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
                            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                              <span className="font-mono tabular-nums text-muted-foreground">
                                {formatQuoteDateShort(entry.spokenAt)}
                                {metaParts ? ` · ${metaParts}` : ""}
                              </span>
                              <div className="flex items-center gap-1.5">
                                {entry.capturedBy && (
                                  <span className="px-2 py-0.5 rounded-full text-xs font-mono bg-secondary border border-border text-muted-foreground">
                                    {entry.capturedBy}
                                  </span>
                                )}
                                <button
                                  type="button"
                                  onClick={(e) => handleCopy(e, entry)}
                                  className="p-1.5 rounded-full border border-border bg-background text-muted-foreground hover:text-foreground cursor-pointer"
                                  title="Copy quote"
                                  aria-label="Copy quote"
                                >
                                  {copiedId === entry.id ? (
                                    <Check className="w-3 h-3 text-[var(--positive)]" aria-hidden="true" />
                                  ) : (
                                    <Copy className="w-3 h-3" aria-hidden="true" />
                                  )}
                                </button>
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setEditingId(entry.id);
                                  }}
                                  className="p-1.5 rounded-full border border-border bg-background text-muted-foreground hover:text-foreground cursor-pointer"
                                  title="Edit quote"
                                  aria-label="Edit quote"
                                >
                                  <Pencil className="w-3 h-3" aria-hidden="true" />
                                </button>
                              </div>
                            </div>

                            <blockquote className="font-serif-editorial text-lg sm:text-xl leading-snug text-foreground tracking-[-0.015em]">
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
                    </article>
                  );
                })}
              </div>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}
