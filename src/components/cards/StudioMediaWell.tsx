"use client";

import React, { useEffect, useState } from "react";
import {
  isLikelyCutoutMedia,
  probeImageTransparency,
  shouldProbeImageTransparency,
} from "@/lib/cards/mediaStage";

export interface StudioMediaWellProps {
  src: string;
  alt: string;
  aspectClass?: string;
  structured?: Record<string, unknown> | null;
  forceCutout?: boolean;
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
  paddingClass = "p-3.5",
  imgClassName = "",
  className = "",
  onError,
  children,
}: StudioMediaWellProps) {
  const [detectedCutout, setDetectedCutout] = useState<boolean>(
    () => Boolean(forceCutout) || isLikelyCutoutMedia(src, structured)
  );

  useEffect(() => {
    setDetectedCutout(Boolean(forceCutout) || isLikelyCutoutMedia(src, structured));
  }, [src, forceCutout, structured]);

  const isCutout = Boolean(forceCutout) || detectedCutout;

  return (
    <div
      className={`relative ${aspectClass} w-full rounded-[8px] overflow-hidden flex items-center justify-center ${
        isCutout ? "curio-cutout-well" : "bg-[var(--well-surface)]"
      } ${className}`}
    >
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
        className={`w-full h-full transition-transform duration-300 ease-out group-hover:scale-[1.02] ${
          isCutout
            ? `object-contain ${paddingClass} curio-cutout-img`
            : "object-cover"
        } ${imgClassName}`}
      />
      {children}
    </div>
  );
}
