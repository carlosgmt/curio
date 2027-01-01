"use client";

import React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ExternalLink } from "lucide-react";
import { MicroPebbleBadge, startAspectTransition } from "@/aspect/react";
import type { AspectGlyphName } from "@/aspect/core-math";

export type ExperiencePortalId =
  | "cellar"
  | "library"
  | "cinema"
  | "music"
  | "art"
  | "places"
  | "m-said";

export interface ExperiencePortalSpec {
  id: ExperiencePortalId;
  label: string;
  shortLabel: string;
  href: string;
  hex: string;
  glyph: AspectGlyphName;
  seed: string;
}

export const EXPERIENCE_PORTALS: readonly ExperiencePortalSpec[] = [
  {
    id: "cellar",
    label: "Cellar",
    shortLabel: "Cellar",
    href: "/cellar",
    hex: "#38503B",
    glyph: "wine",
    seed: "curio-portal-cellar",
  },
  {
    id: "library",
    label: "Library 3D",
    shortLabel: "Library",
    href: "/library",
    hex: "#B86B43",
    glyph: "memory",
    seed: "curio-portal-library",
  },
  {
    id: "cinema",
    label: "Cinema",
    shortLabel: "Cinema",
    href: "/cinema",
    hex: "#2D4256",
    glyph: "eye",
    seed: "curio-portal-cinema",
  },
  {
    id: "music",
    label: "Music",
    shortLabel: "Music",
    href: "/music",
    hex: "#C88E3E",
    glyph: "vinyl",
    seed: "curio-portal-music",
  },
  {
    id: "art",
    label: "Art",
    shortLabel: "Art",
    href: "/art",
    hex: "#7A5642",
    glyph: "spark",
    seed: "curio-portal-art",
  },
  {
    id: "places",
    label: "Places Map",
    shortLabel: "Places",
    href: "/?board=places&view=map",
    hex: "#1D3E2F",
    glyph: "nature",
    seed: "curio-portal-places",
  },
  {
    id: "m-said",
    label: "M said",
    shortLabel: "M said",
    href: "/?board=m-said",
    hex: "#C55836",
    glyph: "mic",
    seed: "curio-portal-msaid",
  },
] as const;

export interface SiblingAppLauncher {
  id: "closet" | "my-stuff" | "chef" | "dj";
  label: string;
  href: string;
}

export function resolveHomepageDjHref(): string {
  if (typeof window !== "undefined" && window.location.port === "3000") {
    return `${window.location.protocol}//${window.location.hostname}:8768/music`;
  }
  return "/music";
}

export const SIBLING_LAUNCHERS: readonly SiblingAppLauncher[] = [
  { id: "closet", label: "Closet", href: "/closet/" },
  { id: "my-stuff", label: "My Stuff", href: "/my-stuff/" },
  { id: "chef", label: "Chef", href: "/chef/" },
  { id: "dj", label: "DJ", href: "/music" },
] as const;

export interface ExperiencesDockProps {
  activePortalId?: ExperiencePortalId | null;
  counts?: Partial<Record<ExperiencePortalId, number>>;
  onSelectPortal?: (portal: ExperiencePortalSpec) => boolean | void;
  showSiblings?: boolean;
  className?: string;
}

export function ExperiencesDock({
  activePortalId = null,
  counts = {},
  onSelectPortal,
  showSiblings = true,
  className = "",
}: ExperiencesDockProps) {
  const router = useRouter();

  const handlePortalClick = (
    e: React.MouseEvent<HTMLAnchorElement>,
    portal: ExperiencePortalSpec
  ) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) {
      return;
    }
    e.preventDefault();
    if (onSelectPortal) {
      const handled = onSelectPortal(portal);
      if (handled === true) return;
    }
    startAspectTransition(() => {
      router.push(portal.href);
    });
  };

  return (
    <div
      data-testid="experiences-dock"
      className={`flex items-center gap-1.5 overflow-x-auto whitespace-nowrap no-scrollbar ${className}`}
    >
      {EXPERIENCE_PORTALS.map((portal) => {
        const isActive = activePortalId === portal.id;
        const count = counts[portal.id];
        return (
          <Link
            key={portal.id}
            href={portal.href}
            onClick={(e) => handlePortalClick(e, portal)}
            data-testid={`portal-${portal.id}`}
            aria-current={isActive ? "page" : undefined}
            className={`inline-flex items-center gap-1.5 pl-1.5 pr-2.5 py-1 text-xs font-medium shrink-0 transition-all duration-150 ${
              isActive
                ? "rounded-[18px] bg-[var(--brand)] text-[var(--brand-foreground)]"
                : "rounded-[12px] bg-secondary text-foreground hover:bg-[var(--sys-high,var(--muted))]"
            }`}
          >
            <MicroPebbleBadge
              seed={portal.seed}
              hex={portal.hex}
              glyph={portal.glyph}
              size={20}
            />
            <span>{portal.label}</span>
            {typeof count === "number" && (
              <span
                className={`font-mono tabular-nums text-xs ${
                  isActive ? "opacity-85" : "text-muted-foreground"
                }`}
              >
                {count.toLocaleString()}
              </span>
            )}
          </Link>
        );
      })}

      {showSiblings && (
        <div className="inline-flex items-center gap-1 pl-2 ml-0.5 border-l border-border shrink-0">
          {SIBLING_LAUNCHERS.map((sib) => {
            const resolvedHref = sib.id === "dj" ? resolveHomepageDjHref() : sib.href;
            return (
              <a
                key={sib.id}
                href={resolvedHref}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 px-2 py-1 rounded-[10px] text-xs font-mono text-muted-foreground hover:text-foreground hover:bg-secondary transition-colors duration-150 shrink-0"
              >
                <span>{sib.label}</span>
                <ExternalLink className="w-3 h-3 opacity-75" aria-hidden="true" />
              </a>
            );
          })}
        </div>
      )}
    </div>
  );
}
