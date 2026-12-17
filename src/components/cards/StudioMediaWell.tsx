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
  const polarity = useResolvedPolarity();

  useEffect(() => {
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
          className="pointer-events-none absolute inset-0 w-full h-full z-0"
        >
          <path d={pebblePath} fill={pebbleFill} stroke="none" />
        </svg>
      )}
      <img
        src={src}
        alt={alt}
        referrerPolicy="no-referrer"
        onError={onError}
        onLoad={(e) => {
          if (!isCutout && shouldProbeImageTransparency(src)) {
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
      {children}
    </div>
  );
}
