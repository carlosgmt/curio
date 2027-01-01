"use client";

import React from "react";
import Link from "next/link";
import { Loader2, Mic } from "lucide-react";

export type QuickAddDomainId =
  | "auto"
  | "wine"
  | "book"
  | "film"
  | "place"
  | "msaid"
  | "memo"
  | "art";

export type QuickAddStance = "saved_ref" | "wishlist" | "owned";

export interface QuickAddDomainSpec {
  id: QuickAddDomainId;
  label: string;
  token: string;
  altKey: string;
  placeholder: string;
  endpointLabel: string;
}

export const QUICK_ADD_DOMAINS: readonly QuickAddDomainSpec[] = [
  {
    id: "auto",
    label: "Auto / URL",
    token: "/url",
    altKey: "1",
    placeholder: "Paste URL, product, or note to capture into Curio...",
    endpointLabel: "POST /api/v1/capture",
  },
  {
    id: "wine",
    label: "Wine Bottle",
    token: "/wine",
    altKey: "2",
    placeholder: "Wine title & vintage (e.g. Vega Sicilia Valbuena 2019)...",
    endpointLabel: "POST /api/v1/cellar",
  },
  {
    id: "book",
    label: "Book",
    token: "/book",
    altKey: "3",
    placeholder: "Book title, author, or ISBN...",
    endpointLabel: "POST /api/v1/library/books",
  },
  {
    id: "film",
    label: "Film",
    token: "/film",
    altKey: "4",
    placeholder: "Film title or director...",
    endpointLabel: "POST /api/v1/cinema/films",
  },
  {
    id: "place",
    label: "Place",
    token: "/place",
    altKey: "5",
    placeholder: "Restaurant, cafe, museum, or Maps link...",
    endpointLabel: "POST /api/v1/capture (place)",
  },
  {
    id: "msaid",
    label: "M said",
    token: "/msaid",
    altKey: "6",
    placeholder: "Type quote directly, or open Voice Capture →",
    endpointLabel: "POST /api/v1/capture/quote",
  },
  {
    id: "memo",
    label: "Private Memo",
    token: "/memo",
    altKey: "7",
    placeholder: "Hard-sealed local memo (excluded from Ollama, MCP & shares)...",
    endpointLabel: "Hard-sealed memo",
  },
  {
    id: "art",
    label: "Art Piece",
    token: "/art",
    altKey: "8",
    placeholder: "Artwork title, artist, or gallery/museum URL...",
    endpointLabel: "POST /api/v1/art",
  },
] as const;

export interface QuickAddLookupCandidate {
  id: string;
  title: string;
  subtitle?: string | null;
  year?: number | null;
  imageUrl?: string | null;
  badge?: string | null;
  isExistingSave?: boolean;
  existingSaveId?: string | null;
  payload?: Record<string, unknown>;
}

export interface QuickAddRailProps {
  domain: QuickAddDomainId;
  onDomainChange: (domain: QuickAddDomainId) => void;
  stance: QuickAddStance;
  onStanceChange: (stance: QuickAddStance) => void;
  isSubmitting?: boolean;
  isLookingUp?: boolean;
  statusMessage?: string | null;
  errorMessage?: string | null;
  onSubmitNow: () => void;
}

export function QuickAddRail({
  domain,
  onDomainChange,
  stance,
  onStanceChange,
  isSubmitting = false,
  isLookingUp = false,
  statusMessage,
  errorMessage,
  onSubmitNow,
}: QuickAddRailProps) {
  const activeSpec =
    QUICK_ADD_DOMAINS.find((d) => d.id === domain) ?? QUICK_ADD_DOMAINS[0];

  const stanceChipClass = (active: boolean) =>
    `px-2.5 py-0.5 text-xs font-mono transition-all duration-150 shrink-0 ${
      active
        ? "rounded-[18px] bg-[var(--brand)] text-[var(--brand-foreground)]"
        : "rounded-[10px] bg-secondary text-muted-foreground hover:text-foreground"
    }`;

  return (
    <div className="flex flex-col justify-between h-full gap-1 min-w-0">
      {/* Row 1: Domain Composer Selector */}
      <div className="flex items-center justify-between gap-2 overflow-x-auto whitespace-nowrap no-scrollbar">
        <div
          className="asp-connected-group shrink-0"
          role="tablist"
          aria-label="Quick add domain composer"
        >
          {QUICK_ADD_DOMAINS.map((d) => {
            const active = d.id === domain;
            return (
              <button
                key={d.id}
                type="button"
                role="tab"
                aria-selected={active}
                data-active={active}
                data-testid={`quick-add-domain-${d.id}`}
                onClick={() => onDomainChange(d.id)}
                className={`asp-connected-btn${active ? " active" : ""}`}
              >
                <span>{d.label}</span>
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {domain === "msaid" && (
            <Link
              href="/m-said/capture"
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[12px] bg-[var(--brand)] text-[var(--brand-foreground)] text-xs font-mono shrink-0"
            >
              <Mic className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Voice Capture →</span>
            </Link>
          )}
          <button
            type="button"
            onClick={onSubmitNow}
            disabled={isSubmitting}
            data-testid="quick-add-submit"
            className="inline-flex items-center gap-1.5 px-3 py-1 rounded-[12px] bg-[var(--brand)] text-[var(--brand-foreground)] text-xs font-mono disabled:opacity-50 shrink-0"
          >
            {isSubmitting ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
            ) : null}
            <span>Save ↵</span>
          </button>
        </div>
      </div>

      {/* Row 2 (+24ms enter stagger): Stance / Domain State & Shortcut Telemetry */}
      <div className="curio-row-stagger flex items-center justify-between gap-3 pt-1.5 border-t border-border text-xs overflow-x-auto whitespace-nowrap no-scrollbar">
        <div className="flex items-center gap-1.5">
          {domain === "memo" || domain === "msaid" ? (
            <span className="font-mono text-muted-foreground">
              {domain === "memo"
                ? "Hard-sealed · local SQLite only"
                : "Hard-sealed Matilda quote · private M said"}
            </span>
          ) : (
            <>
              <span className="text-muted-foreground font-mono">Stance:</span>
              <button
                type="button"
                onClick={() => onStanceChange("saved_ref")}
                className={stanceChipClass(stance === "saved_ref")}
              >
                {domain === "book"
                  ? "Finished"
                  : domain === "film"
                  ? "Watched"
                  : "Saved"}
              </button>
              <button
                type="button"
                onClick={() => onStanceChange("wishlist")}
                className={stanceChipClass(stance === "wishlist")}
              >
                {domain === "book"
                  ? "Want to Read"
                  : domain === "film"
                  ? "Watchlist"
                  : "Wishlist"}
              </button>
              <button
                type="button"
                onClick={() => onStanceChange("owned")}
                className={stanceChipClass(stance === "owned")}
              >
                {domain === "book" ? "Reading / Owned" : "Owned"}
              </button>
            </>
          )}
        </div>

        <div className="flex items-center gap-2 font-mono shrink-0">
          {errorMessage ? (
            <span className="text-destructive">{errorMessage}</span>
          ) : statusMessage ? (
            <span className="text-[var(--positive)]">{statusMessage}</span>
          ) : isLookingUp ? (
            <span className="text-muted-foreground">Looking up candidates...</span>
          ) : (
            <span className="text-muted-foreground">
              {activeSpec.endpointLabel} · Alt+1..8 or {activeSpec.token}
            </span>
          )}
        </div>
      </div>
    </div>
  );
}
