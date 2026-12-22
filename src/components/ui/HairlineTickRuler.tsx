"use client";

import React, { useRef } from "react";
import { computeRulerTickHeights } from "@/aspect/react";

export interface HairlineTickRulerProps {
  total: number;
  activeIndex: number;
  onChange: (nextIndex: number) => void;
  ariaLabel?: string;
  maxTicks?: number;
  accentColor?: string;
  ruleColor?: string;
  tickColor?: string;
  className?: string;
}

/**
 * Architectural 1px vertical hairline tick ruler shared by 3D stages, exhibition decks,
 * and quantitative archival instruments (biometrics, timelines).
 */
export function HairlineTickRuler({
  total,
  activeIndex,
  onChange,
  ariaLabel = "Scrub index",
  maxTicks = 48,
  accentColor = "var(--brand)",
  ruleColor = "rgba(255, 255, 255, 0.1)",
  tickColor = "rgba(242, 239, 233, 0.24)",
  className = "",
}: HairlineTickRulerProps) {
  const draggingRef = useRef(false);

  if (total <= 1) return null;

  const safeIdx = Math.max(0, Math.min(total - 1, activeIndex));
  const tickCount = Math.min(total, maxTicks);
  const activeTick = Math.round((safeIdx / Math.max(1, total - 1)) * (tickCount - 1));
  const tickHeights = computeRulerTickHeights(total, activeTick, maxTicks);

  const scrubAtClientX = (el: HTMLDivElement, clientX: number) => {
    const rect = el.getBoundingClientRect();
    const ratio = Math.max(
      0,
      Math.min(1, (clientX - rect.left) / Math.max(1, rect.width))
    );
    onChange(Math.round(ratio * (total - 1)));
  };

  return (
    <div
      role="slider"
      tabIndex={0}
      aria-label={ariaLabel}
      aria-valuemin={1}
      aria-valuemax={total}
      aria-valuenow={safeIdx + 1}
      onPointerDown={(e) => {
        draggingRef.current = true;
        e.currentTarget.setPointerCapture?.(e.pointerId);
        scrubAtClientX(e.currentTarget, e.clientX);
      }}
      onPointerMove={(e) => {
        if (!draggingRef.current) return;
        scrubAtClientX(e.currentTarget, e.clientX);
      }}
      onPointerUp={(e) => {
        draggingRef.current = false;
        e.currentTarget.releasePointerCapture?.(e.pointerId);
      }}
      onPointerCancel={() => {
        draggingRef.current = false;
      }}
      onKeyDown={(e) => {
        if (e.key === "ArrowRight") {
          e.preventDefault();
          onChange(Math.min(total - 1, safeIdx + 1));
        } else if (e.key === "ArrowLeft") {
          e.preventDefault();
          onChange(Math.max(0, safeIdx - 1));
        } else if (e.key === "Home") {
          e.preventDefault();
          onChange(0);
        } else if (e.key === "End") {
          e.preventDefault();
          onChange(total - 1);
        }
      }}
      className={`asp-ruler-track ${className}`}
      style={{ borderBottomColor: ruleColor }}
    >
      {tickHeights.map((h, i) => {
        const isAct = i === activeTick;
        const isMajor = i % 6 === 0;
        return (
          <span
            key={i}
            className={`asp-ruler-tick${isMajor ? " asp-ruler-tick--major" : ""}${
              isAct ? " asp-ruler-tick--active" : ""
            }`}
            style={{
              height: `${h}px`,
              backgroundColor: isAct ? accentColor : tickColor,
            }}
          />
        );
      })}
    </div>
  );
}
