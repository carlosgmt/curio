"use client";

import React, { useEffect, useMemo, useState } from "react";
import { compilePastelPebble, generateFourierPebble } from "@/aspect/core-math";
import {
  isLikelyCutoutMedia,
  probeImageTransparency,
  shouldProbeImageTransparency,
} from "@/lib/cards/mediaStage";
import { DEFAULT_SEED_HEX } from "@/lib/theme/appearance";
import { useResolvedPolarity } from "@/lib/theme/useResolvedPolarity";

export interface StudioMediaWellProps {
  src: string;
  alt: string;
  aspectClass?: string;
  structured?: Record<string, unknown> | null;
  forceCutout?: boolean;
  pebbleColor?: string;
  paddingClass?: string;
  imgClassName?: string;
  className?: string;
  onError?: () => void;
  children?: React.ReactNode;
}

export function StudioMediaWell({
  src,
  alt,
  aspectClass = "aspect-[4/3.6]",
  structured,
  forceCutout = false,
  pebbleColor = DEFAULT_SEED_HEX,
  paddingClass = "p-3.5",
  imgClassName = "",
  className = "",
  onError,
  children,
}: StudioMediaWellProps) {
  const [detectedCutout, setDetectedCutout] = useState<boolean>(
    () => Boolean(forceCutout) || isLikelyCutoutMedia(src, structured)
  );
  const [imgFailed, setImgFailed] = useState<boolean>(false);
  const polarity = useResolvedPolarity();

  const resolvedSrc = useMemo(() => {
    const trimmed = (src || "").trim();
    if (!trimmed) return "";
    return trimmed.startsWith("/api/") ? `/curio${trimmed}` : trimmed;
  }, [src]);

  useEffect(() => {
    setImgFailed(false);
    setDetectedCutout(Boolean(forceCutout) || isLikelyCutoutMedia(src, structured));
  }, [src, forceCutout, structured]);

  const isCutout = Boolean(forceCutout) || detectedCutout;

  const pebblePath = useMemo(
    () =>
      generateFourierPebble({
        seed: `${alt}|${src}`,
        cx: 100,
        cy: 100,
        rx: 78,
        ry: 74,
      }).path,
    [alt, src]
  );

  const pebbleFill = useMemo(
    () => compilePastelPebble(pebbleColor, polarity),
    [pebbleColor, polarity]
  );

  const pebbleTilt = (alt.length + src.length) % 2 === 0 ? "2.4deg" : "-2.4deg";
  const monogram = (alt || "?").trim().slice(0, 2).toUpperCase() || "CR";

  return (
    <div
      className={`relative ${aspectClass} w-full flex items-center justify-center ${
        isCutout
          ? "overflow-visible curio-cutout-well"
          : "rounded-[8px] overflow-hidden bg-[var(--well-surface)]"
      } ${className}`}
    >
      {isCutout && (
        <svg
          viewBox="0 0 200 200"
          aria-hidden="true"
          className="curio-cutout-pebble pointer-events-none absolute inset-0 w-full h-full z-0"
          style={{ "--asp-pebble-tilt": pebbleTilt } as React.CSSProperties}
        >
          <path d={pebblePath} fill={pebbleFill} stroke="none" />
        </svg>
      )}
      {resolvedSrc && !imgFailed ? (
        <img
          src={resolvedSrc}
          alt={alt}
          referrerPolicy="no-referrer"
          onError={() => {
            setImgFailed(true);
            onError?.();
          }}
          onLoad={(e) => {
            if (!isCutout && shouldProbeImageTransparency(resolvedSrc)) {
              if (probeImageTransparency(e.currentTarget)) {
                setDetectedCutout(true);
              }
            }
          }}
          className={`relative z-10 w-full h-full transition-transform duration-300 ease-out group-hover:scale-[1.02] ${
            isCutout
              ? `object-contain ${paddingClass} curio-cutout-img`
              : "object-cover"
          } ${imgClassName}`}
        />
      ) : (
        <div
          aria-label={alt}
          className="relative z-10 flex h-full w-full items-center justify-center font-serif-editorial text-lg font-bold tracking-[0.14em] text-[var(--sys-ink-sec)]"
        >
          {monogram}
        </div>
      )}
      {children}
    </div>
  );
}
