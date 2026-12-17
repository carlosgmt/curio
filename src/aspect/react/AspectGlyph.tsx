'use client';

import { useMemo } from 'react';
import {
  getAspectGlyphPath,
  type AspectGlyphName,
  type GlyphCompileOptions,
} from '../core-math/index';

export interface AspectGlyphProps extends GlyphCompileOptions {
  name: AspectGlyphName;
  size?: number;
  color?: string;
  className?: string;
  label?: string;
}

export function AspectGlyph({
  name,
  size = 20,
  color = 'currentColor',
  className,
  label,
  gapRatio,
  wMin,
  wMax,
  nibDeg,
  driftAmp,
}: AspectGlyphProps) {
  const d = useMemo(
    () => getAspectGlyphPath(name, { gapRatio, wMin, wMax, nibDeg, driftAmp }),
    [name, gapRatio, wMin, wMax, nibDeg, driftAmp]
  );

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      fill={color}
      className={className}
      role={label ? 'img' : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
    >
      <path d={d} />
    </svg>
  );
}
