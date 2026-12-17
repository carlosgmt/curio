'use client';

import { useId, useMemo, useState, type ReactNode } from 'react';
import {
  packKnollingClusters,
  type AspectGlyphName,
} from '../core-math/index';
import { AspectGlyph } from './AspectGlyph';
import { PebbleStage } from './DataDisplay';

export interface TopBarProps {
  leading?: ReactNode;
  title?: ReactNode;
  subtitle?: string;
  center?: ReactNode;
  actions?: ReactNode;
  sticky?: boolean;
  as?: 'h1' | 'h2' | 'div';
  className?: string;
}

export function TopBar({
  leading,
  title,
  subtitle,
  center,
  actions,
  sticky = false,
  as = 'h1',
  className = '',
}: TopBarProps) {
  const HeadingTag = as;
  return (
    <header className={`asp-topbar ${sticky ? 'asp-topbar-sticky' : ''} ${className}`.trim()}>
      {(leading || title || subtitle) && (
        <div className="asp-topbar-left">
          {leading}
          {(title || subtitle) && (
            <div style={{ minWidth: 0 }}>
              {title && (
                <HeadingTag
                  className="asp-serif"
                  style={{ margin: 0, fontSize: '1.125rem', fontWeight: 700, lineHeight: 1.2 }}
                >
                  {title}
                </HeadingTag>
              )}
              {subtitle && (
                <div className="asp-muted" style={{ fontSize: '0.75rem' }}>
                  {subtitle}
                </div>
              )}
            </div>
          )}
        </div>
      )}
      {center && <div className="asp-topbar-center">{center}</div>}
      {actions && <div className="asp-topbar-right">{actions}</div>}
    </header>
  );
}

export interface NavShellItem {
  id: string;
  label: string;
  icon: AspectGlyphName;
}

export interface NavigationShellProps {
  navItems: readonly NavShellItem[];
  activeNavId: string;
  onSelectNav: (id: string) => void;
  mode?: 'split' | 'studio';
  railFooter?: ReactNode;
  primaryPane: ReactNode;
  secondaryPane?: ReactNode;
  tertiaryPane?: ReactNode;
}

export function NavigationShell({
  navItems,
  activeNavId,
  onSelectNav,
  mode = 'studio',
  railFooter,
  primaryPane,
  secondaryPane,
  tertiaryPane,
}: NavigationShellProps) {
  if (mode === 'split') {
    return (
      <div className="asp-shell asp-split-pane">
        <aside className="asp-pane-aside">
          {navItems.length > 0 && (
            <nav
              aria-label="Workspace sections"
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 6,
                flexWrap: 'wrap',
                marginBottom: 14,
              }}
            >
              {navItems.map((item) => {
                const active = item.id === activeNavId;
                return (
                  <button
                    key={item.id}
                    type="button"
                    aria-current={active ? 'page' : undefined}
                    className={`asp-chip ${active ? 'active' : ''}`.trim()}
                    onClick={() => onSelectNav(item.id)}
                  >
                    <AspectGlyph name={item.icon} size={15} />
                    <span>{item.label}</span>
                  </button>
                );
              })}
              {railFooter}
            </nav>
          )}
          {primaryPane}
        </aside>
        <main className="asp-pane-main">{secondaryPane ?? tertiaryPane}</main>
      </div>
    );
  }

  return (
    <div className="asp-shell asp-studio-shell">
      <nav className="asp-icon-rail" aria-label="Workspace rail">
        <div className="asp-icon-rail-group">
          {navItems.map((item) => {
            const active = item.id === activeNavId;
            return (
              <button
                key={item.id}
                type="button"
                title={item.label}
                aria-label={item.label}
                aria-current={active ? 'page' : undefined}
                className={`asp-icon-rail-btn ${active ? 'active' : ''}`.trim()}
                onClick={() => onSelectNav(item.id)}
              >
                <AspectGlyph name={item.icon} size={18} />
              </button>
            );
          })}
        </div>
        {railFooter && <div className="asp-icon-rail-group">{railFooter}</div>}
      </nav>
      <main className="asp-studio-col">{primaryPane}</main>
      {secondaryPane && <section className="asp-studio-col">{secondaryPane}</section>}
      {tertiaryPane && <section className="asp-studio-col">{tertiaryPane}</section>}
    </div>
  );
}

export interface CurveSeries {
  label: string;
  values: readonly number[];
  stroke?: string;
  wash?: string;
}

function buildSmoothCurvePath(
  values: readonly number[],
  width: number,
  height: number,
  padY = 12
): { line: string; area: string; pts: Array<{ x: number; y: number; value: number }> } {
  if (values.length === 0) return { line: '', area: '', pts: [] };
  const minVal = Math.min(...values);
  const maxVal = Math.max(...values);
  const span = Math.max(1e-6, maxVal - minVal);
  const pts = values.map((v, idx) => ({
    x: values.length === 1 ? width / 2 : (idx / (values.length - 1)) * width,
    y: height - padY - ((v - minVal) / span) * (height - padY * 2),
    value: v,
  }));

  if (pts.length === 1) {
    const p = pts[0];
    return {
      line: `M 0,${p.y.toFixed(1)} L ${width},${p.y.toFixed(1)}`,
      area: `M 0,${height} L 0,${p.y.toFixed(1)} L ${width},${p.y.toFixed(1)} L ${width},${height} Z`,
      pts,
    };
  }

  let line = `M ${pts[0].x.toFixed(1)},${pts[0].y.toFixed(1)}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[Math.max(0, i - 1)];
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const p3 = pts[Math.min(pts.length - 1, i + 2)];
    const c1x = p1.x + (p2.x - p0.x) / 6;
    const c1y = p1.y + (p2.y - p0.y) / 6;
    const c2x = p2.x - (p3.x - p1.x) / 6;
    const c2y = p2.y - (p3.y - p1.y) / 6;
    line += ` C ${c1x.toFixed(1)},${c1y.toFixed(1)} ${c2x.toFixed(1)},${c2y.toFixed(1)} ${p2.x.toFixed(1)},${p2.y.toFixed(1)}`;
  }

  const area = `${line} L ${pts[pts.length - 1].x.toFixed(1)},${height} L ${pts[0].x.toFixed(1)},${height} Z`;
  return { line, area, pts };
}

export function TonalCurveChart({
  title,
  subtitle,
  tone = 'ground',
  kpiValue,
  kpiDelta,
  series,
  labels,
  valueFormatter = (v) => String(v),
  height = 110,
}: {
  title: string;
  subtitle?: string;
  tone?: 'ground' | 'tint' | 'pigment' | 'dark';
  kpiValue?: string;
  kpiDelta?: string;
  series: readonly CurveSeries[];
  labels?: readonly string[];
  valueFormatter?: (value: number) => string;
  height?: number;
}) {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const width = 320;
  const [hoverIdx, setHoverIdx] = useState<{ seriesIdx: number; pointIdx: number } | null>(null);
  const compiled = useMemo(
    () =>
      series.map((s, idx) => ({
        ...s,
        stroke:
          s.stroke ??
          (tone === 'ground' || tone === 'tint'
            ? idx === 0
              ? 'var(--p-700)'
              : 'var(--s-700)'
            : idx === 0
              ? 'var(--chart-pigment-0, var(--p-900-ink))'
              : 'var(--chart-pigment-1, var(--p-900-ink))'),
        wash: s.wash ?? (idx === 0 ? 'var(--p-100)' : 'var(--s-100)'),
        geom: buildSmoothCurvePath(s.values, width, height),
      })),
    [series, height, tone]
  );

  const activePoint =
    hoverIdx && compiled[hoverIdx.seriesIdx]?.geom.pts[hoverIdx.pointIdx]
      ? {
          seriesLabel: compiled[hoverIdx.seriesIdx].label,
          pointLabel: labels?.[hoverIdx.pointIdx] ?? `#${hoverIdx.pointIdx + 1}`,
          value: compiled[hoverIdx.seriesIdx].geom.pts[hoverIdx.pointIdx].value,
        }
      : null;

  const toneCls = tone === 'ground' ? '' : `asp-chart-card--${tone}`;

  return (
    <div className={`asp-chart-card asp-curve-chart ${toneCls}`.trim()}>
      <div className="asp-chart-head">
        <div>
          <div style={{ fontSize: '0.84375rem', fontWeight: 600 }}>{title}</div>
          {subtitle && <div className="asp-muted" style={{ fontSize: '0.75rem' }}>{subtitle}</div>}
        </div>
        {activePoint && (
          <div className="asp-chart-readout" aria-live="polite">
            {activePoint.pointLabel} · {activePoint.seriesLabel}: {valueFormatter(activePoint.value)}
          </div>
        )}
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
        preserveAspectRatio="none"
        style={{ display: 'block', height }}
        role="img"
        aria-label={title}
        onMouseLeave={() => setHoverIdx(null)}
      >
        <defs>
          {compiled.map((s, idx) => (
            <linearGradient key={idx} id={`${uid}-wash-${idx}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={s.stroke} stopOpacity="0.22" />
              <stop offset="100%" stopColor={s.stroke} stopOpacity="0.02" />
            </linearGradient>
          ))}
        </defs>
        {compiled.map((s, idx) => (
          <g key={s.label}>
            <path d={s.geom.area} fill={`url(#${uid}-wash-${idx})`} />
            <path
              d={s.geom.line}
              fill="none"
              stroke={s.stroke}
              strokeWidth="2"
              strokeLinecap="round"
              pathLength={1}
              className="asp-stroke-draw"
              style={{ animationDelay: `${idx * 90}ms` }}
            />
            {s.geom.pts.map((pt, pIdx) => {
              const isActive = hoverIdx?.seriesIdx === idx && hoverIdx?.pointIdx === pIdx;
              return (
                <circle
                  key={`${s.label}-${pIdx}`}
                  cx={pt.x}
                  cy={pt.y}
                  r={isActive ? 5 : 4}
                  fill={isActive ? s.stroke : 'transparent'}
                  style={{ cursor: 'pointer' }}
                  tabIndex={0}
                  aria-label={`${labels?.[pIdx] ?? `#${pIdx + 1}`} ${s.label} ${valueFormatter(pt.value)}`}
                  onMouseEnter={() => setHoverIdx({ seriesIdx: idx, pointIdx: pIdx })}
                  onFocus={() => setHoverIdx({ seriesIdx: idx, pointIdx: pIdx })}
                  onBlur={() => setHoverIdx(null)}
                />
              );
            })}
          </g>
        ))}
      </svg>
    </div>
  );
}

export function RhythmRibbon({
  label,
  valueText,
}: {
  label: string;
  valueText: string;
}) {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const gradId = `${uid}-rhythm-grad`;
  return (
    <div className="asp-rhythm-ribbon">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: 8 }}>
        <span className="asp-muted" style={{ fontSize: '0.75rem' }}>{label}</span>
        <span style={{ fontSize: '0.78125rem', fontWeight: 600 }}>{valueText}</span>
      </div>
      <svg width="100%" viewBox="0 0 320 52" style={{ display: 'block', height: 48 }} aria-hidden="true">
        <defs>
          <linearGradient id={gradId} x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="var(--p-700)" />
            <stop offset="52%" stopColor="var(--s-500)" />
            <stop offset="100%" stopColor="var(--s-700)" stopOpacity="0.65" />
          </linearGradient>
        </defs>
        <path
          d="M 8,36 C 72,8 148,14 214,34 C 258,46 290,26 312,18"
          fill="none"
          stroke={`url(#${gradId})`}
          strokeWidth="18"
          strokeLinecap="round"
          pathLength={1}
          className="asp-stroke-draw"
        />
      </svg>
    </div>
  );
}

export interface IntervalSegment {
  label: string;
  durationLabel?: string;
  weight: number;
  fill: string;
}

export function IntervalBar({
  title,
  segments,
}: {
  title?: string;
  segments: readonly IntervalSegment[];
}) {
  const total = Math.max(1, segments.reduce((acc, s) => acc + Math.max(0.1, s.weight), 0));
  return (
    <div className="asp-card" style={{ padding: 14 }}>
      {title && <div style={{ fontSize: 12.5, fontWeight: 600, marginBottom: 8 }}>{title}</div>}
      <div className="asp-interval-bar" role="list" aria-label={title ?? 'Interval segments'}>
        {segments.map((seg) => (
          <div
            key={seg.label}
            role="listitem"
            className="asp-interval-seg"
            style={{ flexGrow: seg.weight / total, background: seg.fill }}
            title={`${seg.label}${seg.durationLabel ? ` · ${seg.durationLabel}` : ''}`}
          />
        ))}
      </div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, marginTop: 8 }}>
        {segments.map((seg) => (
          <span key={seg.label} className="asp-muted" style={{ fontSize: 12 }}>
            {seg.label}
            {seg.durationLabel ? ` · ${seg.durationLabel}` : ''}
          </span>
        ))}
      </div>
    </div>
  );
}

export interface KnollingClusterItem {
  id: string;
  radius: number;
  label: string;
  fill?: string;
  ink?: string;
  seed?: string;
  cutout?: ReactNode;
}

export function KnollingCluster({
  items,
  width = 360,
  height = 300,
  gap = 10,
}: {
  items: readonly KnollingClusterItem[];
  width?: number;
  height?: number;
  gap?: number;
}) {
  const placed = useMemo(() => {
    const packed = packKnollingClusters(
      items.map((it) => ({ id: it.id, radius: it.radius })),
      { width, height, gap }
    );
    return packed.map((pos) => {
      const src = items.find((i) => i.id === pos.id) ?? items[0];
      return { pos, src };
    });
  }, [items, width, height, gap]);

  return (
    <div
      style={{
        position: 'relative',
        width: '100%',
        maxWidth: width,
        aspectRatio: `${width} / ${height}`,
        overflow: 'hidden',
      }}
    >
      {placed.map(({ pos, src }, idx) => (
        <div
          key={src.id}
          style={{
            position: 'absolute',
            left: `${(((pos.x - pos.radius) / width) * 100).toFixed(2)}%`,
            top: `${(((pos.y - pos.radius) / height) * 100).toFixed(2)}%`,
          }}
        >
          <PebbleStage
            seed={src.seed ?? src.id}
            fill={src.fill ?? (idx % 2 === 0 ? 'var(--p-300)' : 'var(--s-500)')}
            ink={src.ink ?? (idx % 2 === 0 ? 'var(--p-300-ink)' : 'var(--s-500-ink)')}
            size={pos.radius * 2}
            hasCutout={Boolean(src.cutout)}
            caption={src.label}
          >
            {src.cutout}
          </PebbleStage>
        </div>
      ))}
    </div>
  );
}
