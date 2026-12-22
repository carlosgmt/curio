'use client';

import { useId, useMemo, useState } from 'react';
import { evaluateFourierRadius, generateFourierPebble } from '../core-math/index';

export type ChartTone = 'ground' | 'tint' | 'pigment' | 'dark';

const CHART_PALETTE = [
  'var(--p-700)',
  'var(--s-700)',
  'var(--earth-ochre)',
  'var(--earth-olive)',
  'var(--p-500)',
  'var(--s-500)',
] as const;

const PIGMENT_CHART_PALETTE = [
  'var(--chart-pigment-0, #FAF9F6)',
  'var(--chart-pigment-1, #B7D0C1)',
  'var(--chart-pigment-2, #E8B878)',
  'var(--chart-pigment-3, #E68F6F)',
  'var(--chart-pigment-4, #9EC0D4)',
  'var(--chart-pigment-5, #D8C2A8)',
] as const;

const SAFE_CSS_COLOR_RE =
  /^(?:#[0-9a-fA-F]{3,8}|var\(--[a-zA-Z0-9-]+\)|rgba?\([0-9.,%\s/]+\)|oklch\([0-9.,%\s/]+\))$/;

function sanitizeCssColor(raw: string | undefined, fallback = 'var(--p-500)'): string {
  if (!raw) return fallback;
  const trimmed = raw.trim();
  return SAFE_CSS_COLOR_RE.test(trimmed) ? trimmed : fallback;
}

function resolvePaletteColor(tone: ChartTone, idx: number, override?: string): string {
  if (override) return sanitizeCssColor(override);
  const list = tone === 'ground' || tone === 'tint' ? CHART_PALETTE : PIGMENT_CHART_PALETTE;
  return list[idx % list.length];
}

export interface BarSeries {
  label: string;
  values: readonly number[];
  fill?: string;
}

export interface ComputedBarRect {
  categoryIndex: number;
  seriesIndex: number;
  category: string;
  seriesLabel: string;
  value: number;
  fill: string;
  x: number;
  y: number;
  w: number;
  h: number;
  centerX: number;
  centerY: number;
}

export function buildBarChartGeometry({
  categories,
  series,
  stacked = false,
  width = 360,
  height = 178,
  orientation = 'vertical',
  tone = 'ground',
}: {
  categories: readonly string[];
  series: readonly BarSeries[];
  stacked?: boolean;
  width?: number;
  height?: number;
  orientation?: 'vertical' | 'horizontal';
  tone?: ChartTone;
}): {
  bars: ComputedBarRect[];
  maxValue: number;
  plotLeft: number;
  plotTop: number;
  plotWidth: number;
  plotHeight: number;
  categoryTotals: number[];
} {
  const plotLeft = orientation === 'horizontal' ? 78 : 12;
  const plotRight = 12;
  const plotTop = orientation === 'vertical' ? 22 : 10;
  const plotBottom = orientation === 'horizontal' ? 14 : 26;
  const plotWidth = Math.max(40, width - plotLeft - plotRight);
  const plotHeight = Math.max(40, height - plotTop - plotBottom);
  const nCat = categories.length;
  const nSer = series.length;

  let maxVal = 0;
  const categoryTotals: number[] = [];
  for (let c = 0; c < nCat; c++) {
    let catSum = 0;
    let catMax = 0;
    for (let s = 0; s < nSer; s++) {
      const v = Math.max(0, series[s].values[c] ?? 0);
      catSum += v;
      if (v > catMax) catMax = v;
    }
    categoryTotals.push(stacked ? catSum : catMax);
    const candidate = stacked ? catSum : catMax;
    if (candidate > maxVal) maxVal = candidate;
  }
  const safeMax = maxVal > 0 ? maxVal : 1;
  const bars: ComputedBarRect[] = [];

  if (nCat === 0 || nSer === 0) {
    return { bars, maxValue: safeMax, plotLeft, plotTop, plotWidth, plotHeight, categoryTotals };
  }

  if (orientation === 'vertical') {
    const slotW = plotWidth / nCat;
    const catGap = Math.min(14, slotW * 0.24);
    const usableW = Math.max(8, slotW - catGap);

    for (let c = 0; c < nCat; c++) {
      let stackAccum = 0;
      for (let s = 0; s < nSer; s++) {
        const value = Math.max(0, series[s].values[c] ?? 0);
        const fill = resolvePaletteColor(tone, s, series[s].fill);
        if (stacked) {
          const barH = (value / safeMax) * plotHeight;
          const x = plotLeft + c * slotW + catGap / 2;
          const y = plotTop + plotHeight - ((stackAccum + value) / safeMax) * plotHeight;
          const w = usableW;
          const h = Math.max(0, barH);
          bars.push({
            categoryIndex: c,
            seriesIndex: s,
            category: categories[c],
            seriesLabel: series[s].label,
            value,
            fill,
            x,
            y,
            w,
            h,
            centerX: x + w / 2,
            centerY: y + h / 2,
          });
          stackAccum += value;
        } else {
          const innerGap = nSer > 1 ? 3 : 0;
          const w = Math.max(5, (usableW - innerGap * (nSer - 1)) / nSer);
          const x = plotLeft + c * slotW + catGap / 2 + s * (w + innerGap);
          const h = Math.max(0, (value / safeMax) * plotHeight);
          const y = plotTop + plotHeight - h;
          bars.push({
            categoryIndex: c,
            seriesIndex: s,
            category: categories[c],
            seriesLabel: series[s].label,
            value,
            fill,
            x,
            y,
            w,
            h,
            centerX: x + w / 2,
            centerY: y + h / 2,
          });
        }
      }
    }
  } else {
    const slotH = plotHeight / nCat;
    const catGap = Math.min(10, slotH * 0.26);
    const usableH = Math.max(8, slotH - catGap);

    for (let c = 0; c < nCat; c++) {
      let stackAccum = 0;
      for (let s = 0; s < nSer; s++) {
        const value = Math.max(0, series[s].values[c] ?? 0);
        const fill = resolvePaletteColor(tone, s, series[s].fill);
        if (stacked) {
          const w = Math.max(0, (value / safeMax) * plotWidth);
          const x = plotLeft + (stackAccum / safeMax) * plotWidth;
          const y = plotTop + c * slotH + catGap / 2;
          const h = usableH;
          bars.push({
            categoryIndex: c,
            seriesIndex: s,
            category: categories[c],
            seriesLabel: series[s].label,
            value,
            fill,
            x,
            y,
            w,
            h,
            centerX: x + w / 2,
            centerY: y + h / 2,
          });
          stackAccum += value;
        } else {
          const innerGap = nSer > 1 ? 3 : 0;
          const h = Math.max(5, (usableH - innerGap * (nSer - 1)) / nSer);
          const y = plotTop + c * slotH + catGap / 2 + s * (h + innerGap);
          const w = Math.max(0, (value / safeMax) * plotWidth);
          bars.push({
            categoryIndex: c,
            seriesIndex: s,
            category: categories[c],
            seriesLabel: series[s].label,
            value,
            fill,
            x: plotLeft,
            y,
            w,
            h,
            centerX: plotLeft + w / 2,
            centerY: y + h / 2,
          });
        }
      }
    }
  }

  return { bars, maxValue: safeMax, plotLeft, plotTop, plotWidth, plotHeight, categoryTotals };
}

export function TonalBarChart({
  title,
  subtitle,
  tone = 'ground',
  kpiValue,
  kpiDelta,
  highlightLast = true,
  categories,
  series,
  stacked = false,
  orientation = 'vertical',
  height = 178,
  valueFormatter = (v) => String(v),
}: {
  title: string;
  subtitle?: string;
  tone?: ChartTone;
  kpiValue?: string;
  kpiDelta?: string;
  highlightLast?: boolean;
  categories: readonly string[];
  series: readonly BarSeries[];
  stacked?: boolean;
  orientation?: 'vertical' | 'horizontal';
  height?: number;
  valueFormatter?: (value: number) => string;
}) {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const width = 360;
  const [activeKey, setActiveKey] = useState<string | null>(null);
  const geom = useMemo(
    () =>
      buildBarChartGeometry({
        categories,
        series,
        stacked,
        width,
        height,
        orientation,
        tone,
      }),
    [categories, series, stacked, width, height, orientation, tone]
  );

  const activeBar = activeKey
    ? geom.bars.find((b) => `${b.categoryIndex}-${b.seriesIndex}` === activeKey) ?? null
    : null;
  const focalCatIdx =
    activeBar !== null
      ? activeBar.categoryIndex
      : highlightLast && categories.length > 0
        ? categories.length - 1
        : null;
  const toneCls = tone === 'ground' ? '' : `asp-chart-card--${tone}`;

  return (
    <div className={`asp-chart-card ${toneCls}`.trim()}>
      <div className="asp-chart-head">
        <div>
          <div style={{ fontSize: '0.84375rem', fontWeight: 600 }}>{title}</div>
          {subtitle && (
            <div className="asp-muted" style={{ fontSize: '0.75rem' }}>
              {subtitle}
            </div>
          )}
        </div>
        <div className="asp-chart-readout" aria-live="polite">
          {activeBar
            ? `${activeBar.category} · ${activeBar.seriesLabel}: ${valueFormatter(activeBar.value)}`
            : `Peak ${valueFormatter(Math.round(geom.maxValue))}`}
        </div>
      </div>

      {kpiValue && (
        <div className="asp-chart-kpi-row">
          <div className="asp-serif asp-chart-kpi">{kpiValue}</div>
          {kpiDelta && <span className="asp-chart-delta">{kpiDelta}</span>}
        </div>
      )}

      <svg
        width="100%"
        viewBox={`0 0 ${width} ${height}`}
        style={{ display: 'block', height }}
        role="img"
        aria-label={title}
        onMouseLeave={() => setActiveKey(null)}
      >
        <defs>
          {series.map((s, sIdx) => {
            const c = resolvePaletteColor(tone, sIdx, s.fill);
            return (
              <linearGradient key={s.label} id={`${uid}-bar-${sIdx}`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={c} stopOpacity="1" />
                <stop offset="100%" stopColor={c} stopOpacity="0.78" />
              </linearGradient>
            );
          })}
        </defs>

        <line
          x1={geom.plotLeft}
          y1={geom.plotTop + geom.plotHeight}
          x2={geom.plotLeft + geom.plotWidth}
          y2={geom.plotTop + geom.plotHeight}
          stroke="var(--chart-hairline-strong)"
          strokeWidth="1"
        />
        {[0.25, 0.5, 0.75].map((frac) => {
          const y = geom.plotTop + geom.plotHeight * (1 - frac);
          return (
            <line
              key={frac}
              x1={geom.plotLeft}
              y1={y}
              x2={geom.plotLeft + geom.plotWidth}
              y2={y}
              stroke="var(--chart-hairline)"
              strokeWidth="1"
              strokeDasharray="3 3"
            />
          );
        })}

        {geom.bars.map((bar, idx) => {
          const key = `${bar.categoryIndex}-${bar.seriesIndex}`;
          const isExplicitActive = activeKey === key;
          const opacity =
            activeKey !== null
              ? isExplicitActive
                ? 1
                : 0.44
              : focalCatIdx !== null
                ? bar.categoryIndex === focalCatIdx
                  ? 1
                  : 0.58
                : 1;
          return (
            <rect
              key={key}
              x={bar.x}
              y={bar.y}
              width={bar.w}
              height={bar.h}
              rx={Math.min(7, Math.min(bar.w, bar.h) / 2.2)}
              fill={`url(#${uid}-bar-${bar.seriesIndex})`}
              opacity={opacity}
              className="asp-bar-fill"
              style={{ ['--asp-i' as string]: idx }}
              tabIndex={0}
              role="button"
              aria-label={`${bar.category} ${bar.seriesLabel} ${valueFormatter(bar.value)}`}
              onMouseEnter={() => setActiveKey(key)}
              onFocus={() => setActiveKey(key)}
              onBlur={() => setActiveKey(null)}
            />
          );
        })}

        {orientation === 'vertical' &&
          focalCatIdx !== null &&
          categories[focalCatIdx] !== undefined && (() => {
            const catBars = geom.bars.filter((b) => b.categoryIndex === focalCatIdx);
            if (catBars.length === 0) return null;
            const topY = Math.min(...catBars.map((b) => b.y));
            const midX =
              catBars.reduce((acc, b) => acc + b.centerX, 0) / catBars.length;
            const val = activeBar ? activeBar.value : geom.categoryTotals[focalCatIdx];
            return (
              <text
                x={midX}
                y={Math.max(12, topY - 6)}
                textAnchor="middle"
                fill="var(--chart-ink)"
                fontSize="12"
                fontWeight="700"
              >
                {valueFormatter(val)}
              </text>
            );
          })()}

        {orientation === 'vertical' &&
          categories.map((cat, idx) => {
            const slotW = geom.plotWidth / Math.max(1, categories.length);
            return (
              <text
                key={cat}
                x={geom.plotLeft + idx * slotW + slotW / 2}
                y={height - 6}
                textAnchor="middle"
                fill={idx === focalCatIdx ? 'var(--chart-ink)' : 'var(--chart-ink-sec)'}
                fontWeight={idx === focalCatIdx ? '600' : '400'}
                fontSize="12"
              >
                {cat}
              </text>
            );
          })}

        {orientation === 'horizontal' &&
          categories.map((cat, idx) => {
            const slotH = geom.plotHeight / Math.max(1, categories.length);
            return (
              <text
                key={cat}
                x={geom.plotLeft - 8}
                y={geom.plotTop + idx * slotH + slotH / 2 + 4}
                textAnchor="end"
                fill="var(--chart-ink-sec)"
                fontSize="12"
              >
                {cat}
              </text>
            );
          })}
      </svg>

      {series.length > 1 && (
        <div className="asp-chart-legend">
          {series.map((s, idx) => (
            <span key={s.label} className="asp-chart-legend-item">
              <span
                className="asp-chart-swatch"
                style={{ background: resolvePaletteColor(tone, idx, s.fill) }}
                aria-hidden="true"
              />
              <span>{s.label}</span>
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

export interface DonutSegmentInput {
  id: string;
  label: string;
  value: number;
  fill?: string;
  tintFill?: string;
}

export interface ComputedDonutSlice {
  id: string;
  label: string;
  value: number;
  percentage: number;
  fraction: number;
  startFraction: number;
  fill: string;
  tintFill?: string;
}

export function buildDonutSlices(
  segments: readonly DonutSegmentInput[],
  tone: ChartTone = 'ground'
): {
  slices: ComputedDonutSlice[];
  total: number;
} {
  const sanitized = segments.map((s, idx) => ({
    ...s,
    value: Math.max(0, s.value),
    fill: resolvePaletteColor(tone, idx, s.fill),
  }));
  const total = sanitized.reduce((acc, s) => acc + s.value, 0);
  if (total <= 0) {
    return {
      total: 0,
      slices: sanitized.map((s) => ({
        id: s.id,
        label: s.label,
        value: 0,
        percentage: 0,
        fraction: 0,
        startFraction: 0,
        fill: s.fill,
        tintFill: s.tintFill,
      })),
    };
  }

  let running = 0;
  const slices: ComputedDonutSlice[] = sanitized.map((s) => {
    const fraction = s.value / total;
    const out: ComputedDonutSlice = {
      id: s.id,
      label: s.label,
      value: s.value,
      percentage: fraction * 100,
      fraction,
      startFraction: running,
      fill: s.fill,
      tintFill: s.tintFill,
    };
    running += fraction;
    return out;
  });

  return { slices, total };
}

export interface ComputedPebbleArc {
  slice: ComputedDonutSlice;
  d: string;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

export function buildPebbleDonutGeometry({
  slices,
  seed = 'donut-center',
  cx = 90,
  cy = 90,
  rx = 72,
  ry = 65,
  innerScale = 0.64,
}: {
  slices: readonly ComputedDonutSlice[];
  seed?: string;
  cx?: number;
  cy?: number;
  rx?: number;
  ry?: number;
  innerScale?: number;
}): {
  outerPath: string;
  innerPath: string;
  arcs: ComputedPebbleArc[];
} {
  const outer = generateFourierPebble({
    seed,
    cx,
    cy,
    rx,
    ry,
    a2: 0.082,
    a3: 0.032,
    samples: 16,
  });
  const inner = generateFourierPebble({
    seed,
    cx,
    cy,
    rx: rx * innerScale,
    ry: ry * innerScale,
    a2: 0.082,
    a3: 0.032,
    samples: 16,
  });

  const activeSlices = slices.filter((s) => s.fraction > 0);
  const nonZeroCount = activeSlices.length;
  if (nonZeroCount === 0) {
    return { outerPath: outer.path, innerPath: inner.path, arcs: [] };
  }

  const gapAngle =
    nonZeroCount <= 1 ? 0 : Math.min(0.36, ((Math.PI * 2) / nonZeroCount) * 0.22);

  const arcs: ComputedPebbleArc[] = activeSlices.map((sl) => {
    if (nonZeroCount === 1) {
      return {
        slice: sl,
        d: outer.path,
        x1: cx - rx,
        y1: cy - ry,
        x2: cx + rx,
        y2: cy + ry,
      };
    }
    const rawSpan = sl.fraction * Math.PI * 2;
    const halfGap = Math.min(gapAngle / 2, rawSpan * 0.25);
    const aStart = -Math.PI / 2 + sl.startFraction * Math.PI * 2 + halfGap;
    const aEnd = -Math.PI / 2 + (sl.startFraction + sl.fraction) * Math.PI * 2 - halfGap;
    const arcSpan = Math.max(0.05, aEnd - aStart);
    const n = Math.max(12, Math.round(arcSpan * 14));
    const pts: Array<{ x: number; y: number }> = [];
    for (let i = 0; i <= n; i++) {
      const t = aStart + (i / n) * arcSpan;
      const rad = evaluateFourierRadius(t, outer.a2, outer.a3, outer.phi2, outer.phi3);
      pts.push({
        x: cx + rx * rad * Math.cos(t),
        y: cy + ry * rad * Math.sin(t),
      });
    }

    let d = `M ${pts[0].x.toFixed(2)},${pts[0].y.toFixed(2)}`;
    for (let i = 0; i < pts.length - 1; i++) {
      const pPrev = i === 0 ? pts[0] : pts[i - 1];
      const pCur = pts[i];
      const pNext = pts[i + 1];
      const pNext2 = i + 2 < pts.length ? pts[i + 2] : pNext;
      const c1x = pCur.x + (pNext.x - pPrev.x) / 6;
      const c1y = pCur.y + (pNext.y - pPrev.y) / 6;
      const c2x = pNext.x - (pNext2.x - pCur.x) / 6;
      const c2y = pNext.y - (pNext2.y - pCur.y) / 6;
      d += ` C ${c1x.toFixed(2)},${c1y.toFixed(2)} ${c2x.toFixed(2)},${c2y.toFixed(2)} ${pNext.x.toFixed(2)},${pNext.y.toFixed(2)}`;
    }

    return {
      slice: sl,
      d,
      x1: pts[0].x,
      y1: pts[0].y,
      x2: pts[pts.length - 1].x,
      y2: pts[pts.length - 1].y,
    };
  });

  return { outerPath: outer.path, innerPath: inner.path, arcs };
}

export function TonalDonutChart({
  title,
  subtitle,
  tone = 'ground',
  pebbleSeed = 'donut-center',
  segments,
  totalLabel = 'Total',
  valueFormatter = (v) => String(v),
}: {
  title: string;
  subtitle?: string;
  tone?: ChartTone;
  pebbleSeed?: string;
  segments: readonly DonutSegmentInput[];
  totalLabel?: string;
  valueFormatter?: (value: number) => string;
}) {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const [activeId, setActiveId] = useState<string | null>(null);
  const { slices, total } = useMemo(() => buildDonutSlices(segments, tone), [segments, tone]);
  const geom = useMemo(
    () => buildPebbleDonutGeometry({ slices, seed: pebbleSeed, cx: 90, cy: 90, rx: 72, ry: 65 }),
    [slices, pebbleSeed]
  );
  const activeSlice = activeId ? slices.find((s) => s.id === activeId) ?? null : null;
  const isDarkGround = tone === 'pigment' || tone === 'dark';
  const activePebbleFill = activeSlice
    ? activeSlice.tintFill ??
      (isDarkGround
        ? `color-mix(in srgb, ${sanitizeCssColor(activeSlice.fill)} 26%, #1B1B18)`
        : `color-mix(in srgb, ${sanitizeCssColor(activeSlice.fill)} 22%, var(--sys-ground))`)
    : isDarkGround
      ? 'rgba(250, 249, 246, 0.14)'
      : tone === 'tint'
        ? 'var(--earth-olive-tint, #EDF2EC)'
        : 'var(--earth-sand-tint, #EFE9DE)';
  const toneCls = tone === 'ground' ? '' : `asp-chart-card--${tone}`;

  return (
    <div className={`asp-chart-card ${toneCls}`.trim()}>
      <div className="asp-chart-head">
        <div>
          <div style={{ fontSize: '0.84375rem', fontWeight: 600 }}>{title}</div>
          {subtitle && (
            <div className="asp-muted" style={{ fontSize: '0.75rem' }}>
              {subtitle}
            </div>
          )}
        </div>
        <div className="asp-chart-readout" aria-live="polite">
          {activeSlice
            ? `${activeSlice.label}: ${activeSlice.percentage.toFixed(1)}%`
            : `${slices.length} segments`}
        </div>
      </div>

      <div className="asp-donut-layout">
        <div className="asp-donut-ring-wrap">
          <svg
            width="172"
            height="172"
            viewBox="0 0 180 180"
            role="img"
            aria-label={title}
            onMouseLeave={() => setActiveId(null)}
          >
            <defs>
              <linearGradient id={`${uid}-core-grad`} x1="15%" y1="15%" x2="88%" y2="88%">
                <stop offset="0%" stopColor={activePebbleFill} stopOpacity="1" />
                <stop offset="100%" stopColor={activePebbleFill} stopOpacity="0.65" />
              </linearGradient>
              {geom.arcs.map((arc, idx) => (
                <linearGradient
                  key={arc.slice.id}
                  id={`${uid}-arc-${idx}`}
                  gradientUnits="userSpaceOnUse"
                  x1={arc.x1}
                  y1={arc.y1}
                  x2={arc.x2}
                  y2={arc.y2}
                >
                  <stop offset="0%" stopColor={arc.slice.fill} stopOpacity="1" />
                  <stop offset="55%" stopColor={arc.slice.fill} stopOpacity="0.86" />
                  <stop offset="100%" stopColor={arc.slice.fill} stopOpacity="0.58" />
                </linearGradient>
              ))}
            </defs>

            <path
              d={geom.innerPath}
              fill={`url(#${uid}-core-grad)`}
              className="asp-donut-core-pebble"
              style={{ transform: activeSlice ? 'scale(1.05)' : 'scale(1)' }}
              aria-hidden="true"
            />

            <path
              d={geom.outerPath}
              fill="none"
              stroke="var(--chart-hairline)"
              strokeWidth="16"
              opacity={total <= 0 ? 1 : 0.55}
              aria-hidden="true"
            />

            {total > 0 &&
              geom.arcs.map((arc, idx) => {
                const dimmed = activeId !== null && activeId !== arc.slice.id;
                return (
                  <path
                    key={arc.slice.id}
                    d={arc.d}
                    fill="none"
                    stroke={`url(#${uid}-arc-${idx})`}
                    strokeWidth={activeId === arc.slice.id ? 22 : 18}
                    strokeLinecap="round"
                    pathLength={1}
                    className="asp-stroke-draw"
                    opacity={dimmed ? 0.38 : 1}
                    style={{
                      cursor: 'pointer',
                      animationDelay: `${idx * 70}ms`,
                      transition: 'opacity 140ms ease, stroke-width 140ms ease',
                    }}
                    onMouseEnter={() => setActiveId(arc.slice.id)}
                  />
                );
              })}
          </svg>
          <div className="asp-donut-center">
            <div className="asp-serif asp-tnum" style={{ fontSize: '1.625rem', fontWeight: 700, lineHeight: 1.05 }}>
              {activeSlice ? valueFormatter(activeSlice.value) : valueFormatter(total)}
            </div>
            <div className="asp-muted" style={{ fontSize: '0.75rem', marginTop: 2 }}>
              {activeSlice ? activeSlice.label : totalLabel}
            </div>
          </div>
        </div>

        <div className="asp-donut-legend">
          {slices.map((sl) => {
            const pillBg = isDarkGround
              ? 'rgba(250, 249, 246, 0.14)'
              : `color-mix(in srgb, ${sanitizeCssColor(sl.fill)} 16%, var(--sys-ground))`;
            return (
              <button
                key={sl.id}
                type="button"
                className="asp-donut-legend-row"
                aria-current={activeId === sl.id ? 'true' : undefined}
                onMouseEnter={() => setActiveId(sl.id)}
                onMouseLeave={() => setActiveId(null)}
                onFocus={() => setActiveId(sl.id)}
                onBlur={() => setActiveId(null)}
              >
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8, minWidth: 0, flex: '1 1 auto' }}>
                  <span
                    className="asp-chart-swatch"
                    style={{ background: sl.fill, borderRadius: '9999px' }}
                    aria-hidden="true"
                  />
                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {sl.label}
                  </span>
                </span>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7, flexShrink: 0, whiteSpace: 'nowrap' }}>
                  <span className="asp-mono" style={{ fontWeight: 600 }}>
                    {valueFormatter(sl.value)}
                  </span>
                  <span className="asp-donut-pct-pill" style={{ background: pillBg, color: 'var(--chart-ink)' }}>
                    {sl.percentage.toFixed(0)}%
                  </span>
                </span>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}

export interface ScatterPointInput {
  id: string;
  label: string;
  x: number;
  y: number;
  size?: number;
  fill?: string;
}

export interface ComputedScatterPoint {
  id: string;
  label: string;
  x: number;
  y: number;
  cx: number;
  cy: number;
  r: number;
  fill: string;
}

export function buildScatterPoints({
  points,
  width = 360,
  height = 185,
  padLeft = 32,
  padRight = 14,
  padTop = 22,
  padBottom = 26,
  tone = 'ground',
}: {
  points: readonly ScatterPointInput[];
  width?: number;
  height?: number;
  padLeft?: number;
  padRight?: number;
  padTop?: number;
  padBottom?: number;
  tone?: ChartTone;
}): {
  points: ComputedScatterPoint[];
  xMin: number;
  xMax: number;
  yMin: number;
  yMax: number;
} {
  if (points.length === 0) {
    return { points: [], xMin: 0, xMax: 1, yMin: 0, yMax: 1 };
  }
  const xs = points.map((p) => p.x);
  const ys = points.map((p) => p.y);
  const xMin = Math.min(...xs);
  const xMax = Math.max(...xs);
  const yMin = Math.min(...ys);
  const yMax = Math.max(...ys);
  const xSpan = xMax - xMin;
  const ySpan = yMax - yMin;
  const innerPad = 14;
  const plotW = Math.max(20, width - padLeft - padRight - innerPad * 2);
  const plotH = Math.max(20, height - padTop - padBottom - innerPad * 2);

  const computed = points.map((p, idx) => {
    const nx = xSpan > 0 ? (p.x - xMin) / xSpan : 0.5;
    const ny = ySpan > 0 ? (p.y - yMin) / ySpan : 0.5;
    return {
      id: p.id,
      label: p.label,
      x: p.x,
      y: p.y,
      cx: padLeft + innerPad + nx * plotW,
      cy: padTop + innerPad + (1 - ny) * plotH,
      r: Math.max(5, Math.min(13, p.size ?? 7)),
      fill: resolvePaletteColor(tone, idx, p.fill),
    };
  });

  return { points: computed, xMin, xMax, yMin, yMax };
}

export function TonalScatterChart({
  title,
  subtitle,
  tone = 'ground',
  kpiValue,
  kpiDelta,
  sweetSpot,
  calloutIds,
  xLabel,
  yLabel,
  points,
  height = 185,
  formatX = (v) => String(v),
  formatY = (v) => String(v),
}: {
  title: string;
  subtitle?: string;
  tone?: ChartTone;
  kpiValue?: string;
  kpiDelta?: string;
  sweetSpot?: { label: string; corner?: 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right' };
  calloutIds?: readonly string[];
  xLabel?: string;
  yLabel?: string;
  points: readonly ScatterPointInput[];
  height?: number;
  formatX?: (x: number) => string;
  formatY?: (y: number) => string;
}) {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const width = 360;
  const padLeft = 32;
  const padRight = 14;
  const padTop = yLabel ? 24 : 14;
  const padBottom = 26;
  const [activeId, setActiveId] = useState<string | null>(null);
  const geom = useMemo(
    () =>
      buildScatterPoints({
        points,
        width,
        height,
        padLeft,
        padRight,
        padTop,
        padBottom,
        tone,
      }),
    [points, width, height, padTop, tone]
  );

  const activePt = activeId ? geom.points.find((p) => p.id === activeId) ?? null : null;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;
  const resolvedCalloutIds = useMemo(() => {
    if (calloutIds && calloutIds.length > 0) return new Set(calloutIds);
    const sorted = [...geom.points].sort((a, b) => b.y - a.y);
    return new Set(sorted.slice(0, Math.min(2, sorted.length)).map((p) => p.id));
  }, [calloutIds, geom.points]);

  const spotCorner = sweetSpot?.corner ?? 'top-left';
  const spotX = spotCorner.endsWith('right') ? padLeft + plotW / 2 : padLeft;
  const spotY = spotCorner.startsWith('bottom') ? padTop + plotH / 2 : padTop;
  const spotFill =
    tone === 'ground' ? 'var(--earth-olive-tint, var(--p-100))' : 'rgba(250, 249, 246, 0.1)';
  const toneCls = tone === 'ground' ? '' : `asp-chart-card--${tone}`;

  return (
    <div className={`asp-chart-card ${toneCls}`.trim()}>
      <div className="asp-chart-head">
        <div>
          <div style={{ fontSize: '0.84375rem', fontWeight: 600 }}>{title}</div>
          {subtitle && (
            <div className="asp-muted" style={{ fontSize: '0.75rem' }}>
              {subtitle}
            </div>
          )}
        </div>
        <div className="asp-chart-readout" aria-live="polite">
          {activePt
            ? `${activePt.label}: ${formatX(activePt.x)}, ${formatY(activePt.y)}`
            : `${geom.points.length} points`}
        </div>
      </div>

      {kpiValue && (
        <div className="asp-chart-kpi-row">
          <div className="asp-serif asp-chart-kpi">{kpiValue}</div>
          {kpiDelta && <span className="asp-chart-delta">{kpiDelta}</span>}
        </div>
      )}

      <svg
        width="100%"
        viewBox={`0 0 ${width} ${height}`}
        style={{ display: 'block', height }}
        role="img"
        aria-labelledby={`${uid}-title`}
        onMouseLeave={() => setActiveId(null)}
      >
        <title id={`${uid}-title`}>{title}</title>

        {sweetSpot && (
          <rect
            x={spotX}
            y={spotY}
            width={plotW / 2}
            height={plotH / 2}
            rx={10}
            fill={spotFill}
            fillOpacity={tone === 'ground' ? 0.78 : 1}
            aria-hidden="true"
          />
        )}

        <line
          x1={padLeft}
          y1={padTop}
          x2={padLeft}
          y2={height - padBottom}
          stroke="var(--chart-hairline-strong)"
          strokeWidth="1"
        />
        <line
          x1={padLeft}
          y1={height - padBottom}
          x2={width - padRight}
          y2={height - padBottom}
          stroke="var(--chart-hairline-strong)"
          strokeWidth="1"
        />
        {[0.33, 0.66].map((frac) => {
          const y = padTop + plotH * frac;
          return (
            <line
              key={frac}
              x1={padLeft}
              y1={y}
              x2={width - padRight}
              y2={y}
              stroke="var(--chart-hairline)"
              strokeWidth="1"
              strokeDasharray="3 3"
            />
          );
        })}

        {activePt && (
          <g aria-hidden="true">
            <line
              x1={activePt.cx}
              y1={padTop}
              x2={activePt.cx}
              y2={height - padBottom}
              stroke="var(--chart-hairline-strong)"
              strokeWidth="1"
              strokeDasharray="2 2"
            />
            <line
              x1={padLeft}
              y1={activePt.cy}
              x2={width - padRight}
              y2={activePt.cy}
              stroke="var(--chart-hairline-strong)"
              strokeWidth="1"
              strokeDasharray="2 2"
            />
          </g>
        )}

        {geom.points.map((pt) => {
          const isHovered = activeId === pt.id;
          const dimmed = activeId !== null && !isHovered;
          const showCallout = isHovered || (activeId === null && resolvedCalloutIds.has(pt.id));
          const alignLeft = pt.cx > width * 0.6;
          return (
            <g key={pt.id}>
              <circle
                cx={pt.cx}
                cy={pt.cy}
                r={isHovered ? pt.r + 2 : pt.r}
                fill={pt.fill}
                opacity={dimmed ? 0.35 : 0.94}
                className="asp-scatter-dot"
                tabIndex={0}
                role="button"
                aria-label={`${pt.label}: ${formatX(pt.x)}, ${formatY(pt.y)}`}
                onMouseEnter={() => setActiveId(pt.id)}
                onFocus={() => setActiveId(pt.id)}
                onBlur={() => setActiveId(null)}
              />
              {showCallout && (
                <g style={{ pointerEvents: 'none' }}>
                  <line
                    x1={pt.cx + (alignLeft ? -pt.r : pt.r)}
                    y1={pt.cy}
                    x2={pt.cx + (alignLeft ? -pt.r - 6 : pt.r + 6)}
                    y2={pt.cy}
                    stroke="var(--chart-hairline-strong)"
                    strokeWidth="1"
                  />
                  <text
                    x={pt.cx + (alignLeft ? -pt.r - 8 : pt.r + 8)}
                    y={pt.cy + 4}
                    textAnchor={alignLeft ? 'end' : 'start'}
                    fill="var(--chart-ink)"
                    fontSize="12"
                    fontWeight="600"
                  >
                    {pt.label} · {formatY(pt.y)}
                  </text>
                </g>
              )}
            </g>
          );
        })}

        {xLabel && (
          <text
            x={padLeft + plotW / 2}
            y={height - 6}
            textAnchor="middle"
            fill="var(--chart-ink-sec)"
            fontSize="12"
          >
            {xLabel}
          </text>
        )}
        {yLabel && (
          <text
            x={padLeft}
            y={12}
            textAnchor="start"
            fill="var(--chart-ink-sec)"
            fontSize="12"
          >
            {yLabel}
          </text>
        )}
      </svg>

      {sweetSpot && (
        <div className="asp-chart-legend">
          <span className="asp-chart-legend-item">
            <span
              className="asp-chart-swatch"
              style={{
                background: spotFill,
                border: '1px solid var(--chart-hairline-strong)',
              }}
              aria-hidden="true"
            />
            <span>{sweetSpot.label} zone</span>
          </span>
        </div>
      )}
    </div>
  );
}
