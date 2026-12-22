"use client";

import React, { useState } from "react";
import { Copy, Check, ExternalLink, Share2, Pencil } from "lucide-react";
import { QuoteEditor } from "./QuoteEditor";
import { DisambiguationBar, type CandidateFallback } from "../DisambiguationBar";
import type { UserAffiliateTags } from "../CardFooterWaterfall";
import { QuoteAudioPlayer } from "../../quotes/QuoteAudioPlayer";
import {
  computeQuoteAgeLabel,
  formatQuoteDateShort,
  isMatildaSpeakerClient,
} from "@/lib/quotes/format";

export interface QuoteCardProps {
  save: {
    id: string;
    isPrivateMemo?: boolean;
    personalNotes?: string | null;
    userCustomValues?: any;
    candidateFallbacks?: CandidateFallback[] | null;
    typePath?: string | null;
    createdAt: string | Date;
  };
  entity?: {
    id: string;
    title: string;
    summary?: string | null;
    heroImageUrl?: string | null;
    coreType?: string;
    typePath?: string | null;
    brandOrCreator?: string | null;
    canonicalUrl?: string;
    coreStructuredData?: any;
    extendedAttributes?: any;
  } | null;
  primarySource?: any;
  creatorAffiliateTags?: UserAffiliateTags | null;
  onSwapped?: (item: any) => void;
  /** Called after an inline edit is persisted. */
  onQuoteSaved?: (saveId: string, customValues: Record<string, unknown>, privateTitle: string) => void;
  /** Start in edit mode (used by lightbox). */
  startEditing?: boolean;
}

const KNOWN_QUOTE_KEYS = [
  "text",
  "quote_text",
  "quoteText",
  "author",
  "speaker",
  "date",
  "spokenAt",
  "year",
  "era",
  "work",
  "source",
  "publication",
  "location",
  "locationLabel",
  "city",
  "context",
  "ageLabel",
  "ageMonths",
  "audioUrl",
  "audioDurationSec",
  "capturedBy",
  "captureChannel",
  "language",
];

export function QuoteCard({
  save,
  entity,
  onSwapped,
  onQuoteSaved,
  startEditing = false,
}: QuoteCardProps) {
  const [copied, setCopied] = useState(false);
  const [shareFeedback, setShareFeedback] = useState(false);
  const [isEditing, setIsEditing] = useState(startEditing);
  const [localCustom, setLocalCustom] = useState<Record<string, any> | null>(null);

  const structured = (typeof entity?.coreStructuredData === "object" && entity?.coreStructuredData) || {};
  const custom: Record<string, any> =
    localCustom || (typeof save?.userCustomValues === "object" && save?.userCustomValues) || {};

  const quoteText =
    custom.text ||
    custom.quote_text ||
    custom.quoteText ||
    structured.text ||
    structured.quote_text ||
    structured.quoteText ||
    entity?.summary ||
    save?.personalNotes ||
    entity?.title ||
    "";

  const author =
    custom.author ||
    custom.speaker ||
    structured.author ||
    structured.speaker ||
    entity?.brandOrCreator ||
    "Anonymous";

  const rawDate =
    custom.date ||
    custom.spokenAt ||
    custom.year ||
    custom.era ||
    structured.spokenAt ||
    structured.date ||
    structured.year ||
    structured.era ||
    null;

  const formattedDate = rawDate ? formatQuoteDateShort(String(rawDate)) : null;

  const ageLabel =
    custom.ageLabel ||
    structured.ageLabel ||
    (isMatildaSpeakerClient(author) && rawDate ? computeQuoteAgeLabel(String(rawDate)) : null);

  const locationLabel =
    custom.location ||
    custom.locationLabel ||
    structured.locationLabel ||
    null;

  const contextNote =
    custom.context ||
    structured.context ||
    (save?.personalNotes && save.personalNotes !== quoteText ? save.personalNotes : null) ||
    null;

  const work =
    custom.work ||
    custom.source ||
    custom.publication ||
    structured.sourceWork ||
    structured.work ||
    structured.source ||
    structured.publication ||
    null;

  const audioUrl = custom.audioUrl || structured.audioUrl || null;
  const audioDurationSec =
    typeof custom.audioDurationSec === "number"
      ? custom.audioDurationSec
      : typeof structured.audioDurationSec === "number"
      ? structured.audioDurationSec
      : null;

  const capturedBy = custom.capturedBy || structured.capturedBy || null;
  const captureChannel = custom.captureChannel || structured.captureChannel || null;

  const isPersonalQuote = Boolean(
    isMatildaSpeakerClient(author) || capturedBy || audioUrl || ageLabel
  );

  const handleCopyQuote = (e: React.MouseEvent) => {
    e.stopPropagation();
    const parts = [author, ageLabel, formattedDate].filter(Boolean).join(" · ");
    const tail = [contextNote, locationLabel, work].filter(Boolean).join(" · ");
    const fullText = `"${quoteText}"\n— ${parts}${tail ? `\n${tail}` : ""}`;
    navigator.clipboard.writeText(fullText);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleShare = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (typeof window !== "undefined") {
      const shareUrl = `${window.location.origin}/#save-${save.id}`;
      navigator.clipboard.writeText(shareUrl);
      setShareFeedback(true);
      setTimeout(() => setShareFeedback(false), 2000);
    }
  };

  const otherCustomEntries = Object.entries(custom).filter(
    ([k]) => !KNOWN_QUOTE_KEYS.includes(k)
  );

  const metaLine = [contextNote, locationLabel].filter(Boolean).join(" · ");

  return (
    <div
      data-testid="quote-card"
      className="curio-gallery-card group relative p-5 sm:p-6 flex flex-col justify-between overflow-hidden"
    >
      <div className="relative z-10 space-y-3">
        {isEditing ? (
          <QuoteEditor
            saveId={save.id}
            existingCustom={custom}
            initial={{
              text: String(quoteText || ""),
              author: author === "Anonymous" ? "" : String(author),
              date: rawDate ? String(rawDate) : "",
              work: work ? String(work) : "",
              location: locationLabel ? String(locationLabel) : "",
              context: contextNote ? String(contextNote) : "",
            }}
            onCancel={() => setIsEditing(false)}
            onSaved={({ customValues, privateTitle }) => {
              setLocalCustom(customValues);
              setIsEditing(false);
              onQuoteSaved?.(save.id, customValues, privateTitle);
            }}
          />
        ) : (
          <>
            <blockquote className="my-1">
              <p className="font-serif-editorial text-lg sm:text-xl font-normal tracking-[-0.015em] text-foreground leading-snug">
                &ldquo;{quoteText}&rdquo;
              </p>
            </blockquote>

            {audioUrl && (
              <QuoteAudioPlayer src={String(audioUrl)} durationSec={audioDurationSec} />
            )}

            <div className="pt-3 border-t border-[var(--gallery-hairline)] flex items-start justify-between gap-2">
              <div className="min-w-0 space-y-1">
                <p className="text-xs font-medium text-foreground tabular-nums">
                  &mdash; {author}
                  {ageLabel ? ` · ${ageLabel}` : ""}
                  {formattedDate ? ` · ${formattedDate}` : ""}
                </p>
                {metaLine && (
                  <p className="text-xs text-muted-foreground truncate">{metaLine}</p>
                )}
                {work && (
                  <p className="text-xs italic text-muted-foreground truncate">{work}</p>
                )}
                {(capturedBy || captureChannel) && (
                  <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                    {capturedBy && (
                      <span className="px-2 py-0.5 rounded-full text-xs font-mono bg-secondary border border-border text-muted-foreground">
                        {String(capturedBy)}
                      </span>
                    )}
                    {captureChannel && (
                      <span className="px-2 py-0.5 rounded-full text-xs font-mono bg-background border border-border text-muted-foreground">
                        {String(captureChannel).replace(/_/g, " ")}
                      </span>
                    )}
                  </div>
                )}
              </div>

              {!isEditing && (
                <button
                  type="button"
                  data-testid="quote-edit-btn"
                  onClick={(e) => {
                    e.stopPropagation();
                    setIsEditing(true);
                  }}
                  className="curio-hover-chrome p-1.5 rounded-full text-muted-foreground hover:text-foreground hover:bg-secondary/70 border border-transparent hover:border-border transition cursor-pointer shrink-0"
                  title="Edit quote"
                  aria-label="Edit quote"
                >
                  <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              )}
            </div>
          </>
        )}

        {otherCustomEntries.length > 0 && (
          <div className="mt-2 flex flex-wrap gap-2">
            {otherCustomEntries.slice(0, 3).map(([k, v]) => (
              <span key={k} className="text-xs font-mono text-muted-foreground">
                {k}: {String(v)}
              </span>
            ))}
          </div>
        )}
      </div>

      {save.candidateFallbacks && save.candidateFallbacks.length > 0 && (
        <div className="mt-3 relative z-20">
          <DisambiguationBar
            saveId={save.id}
            candidates={save.candidateFallbacks}
            onSwapped={onSwapped}
          />
        </div>
      )}

      <div className="curio-hover-footer px-4 py-2 border-t border-[var(--gallery-hairline)] flex items-center justify-between text-xs text-muted-foreground">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleCopyQuote}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full hover:bg-secondary/80 text-foreground font-mono text-xs transition cursor-pointer"
            title="Copy quotation and attribution"
          >
            {copied ? <Check className="w-3 h-3 text-[var(--positive)]" aria-hidden="true" /> : <Copy className="w-3 h-3" aria-hidden="true" />}
            <span>{copied ? "Copied" : "Copy"}</span>
          </button>

          {!isPersonalQuote && (
            <a
              href={`https://en.wikipedia.org/wiki/Special:Search?search=${encodeURIComponent(author)}`}
              target="_blank"
              rel="noopener noreferrer"
              onClick={(e) => e.stopPropagation()}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full hover:bg-secondary/80 text-muted-foreground hover:text-foreground font-mono text-xs transition cursor-pointer"
              title={`Search ${author} on Wikipedia`}
            >
              <ExternalLink className="w-3 h-3" aria-hidden="true" />
              <span>Author</span>
            </a>
          )}
        </div>

        <button
          type="button"
          onClick={handleShare}
          className="p-1.5 rounded-full text-muted-foreground hover:text-foreground hover:bg-secondary/80 transition cursor-pointer"
          title="Copy link to quote card"
          aria-label="Copy link to quote card"
        >
          {shareFeedback ? <Check className="w-3.5 h-3.5 text-[var(--positive)]" aria-hidden="true" /> : <Share2 className="w-3.5 h-3.5" aria-hidden="true" />}
        </button>
      </div>
    </div>
  );
}
