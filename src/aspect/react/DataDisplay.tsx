'use client';

import { useEffect, useId, useMemo, useRef, type ReactNode } from 'react';
import {
  computePebbleSafeBox,
  generateFourierPebble,
  shouldPlaceCaptionBelow,
  type AspectGlyphName,
} from '../core-math/index';
import { AspectGlyph } from './AspectGlyph';
import { Button } from './Controls';

function safeMediaUrl(raw?: string): string | undefined {
  if (!raw) return undefined;
  const trimmed = raw.trim();
  if (/^(\/(?!\/)|\.\/|\.\.\/)/.test(trimmed)) return trimmed;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') return trimmed;
  } catch {
    return undefined;
  }
  return undefined;
}

export interface CardProps {
  tone?: 'low' | 'base' | 'ground';
  className?: string;
  padding?: number;
  children: ReactNode;
}

export function Card({ tone = 'low', className = '', padding = 18, children }: CardProps) {
  const toneCls =
    tone === 'base' ? 'asp-surface-base' : tone === 'ground' ? 'asp-card-ground' : 'asp-card';
  return (
    <div className={`${toneCls} ${className}`.trim()} style={{ padding }}>
      {children}
    </div>
  );
}

export interface SegmentedListItem {
  id: string;
  title: string;
  subtitle?: string;
  meta?: string;
  icon?: AspectGlyphName;
  tone?: 'p100' | 's100' | 'low';
  onClick?: () => void;
}

export function SegmentedList({ items }: { items: readonly SegmentedListItem[] }) {
  return (
    <div className="asp-list">
      {items.map((item) => {
        const cls =
          item.tone === 'p100'
            ? 'asp-list-card asp-block-p100'
            : item.tone === 's100'
              ? 'asp-list-card asp-block-s100'
              : 'asp-list-card';
        return (
          <button key={item.id} type="button" className={cls} onClick={item.onClick}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              {item.icon && <AspectGlyph name={item.icon} size={18} />}
              <div>
                <div style={{ fontWeight: 600, fontSize: 13 }}>{item.title}</div>
                {item.subtitle && (
                  <div className="asp-muted" style={{ fontSize: 12 }}>
                    {item.subtitle}
                  </div>
                )}
              </div>
            </div>
            {item.meta && (
              <span className="asp-mono" style={{ fontSize: 12 }}>
                {item.meta}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

export interface TimelineEntry {
  id: string;
  time: string;
  domain: string;
  title: string;
  detail: string;
  tone?: 'p900' | 's700' | 'p100';
}

export function TimelineSpine({ entries }: { entries: readonly TimelineEntry[] }) {
  return (
    <div className="asp-timeline">
      {entries.map((entry) => {
        const cls =
          entry.tone === 'p900'
            ? 'asp-timeline-item asp-block-p900'
            : entry.tone === 's700'
              ? 'asp-timeline-item asp-block-s700'
              : 'asp-timeline-item asp-block-p100';
        return (
          <div key={entry.id} className={cls}>
            <span className="asp-timeline-dot" aria-hidden="true" />
            <div className="asp-mono" style={{ fontSize: 12, opacity: 0.85 }}>
              {entry.time} · {entry.domain}
            </div>
            <div className="asp-serif" style={{ fontSize: 17, marginTop: 2 }}>
              {entry.title}
            </div>
            <div style={{ fontSize: 12, opacity: 0.9 }}>{entry.detail}</div>
          </div>
        );
      })}
    </div>
  );
}

export interface LedgerColumn<T> {
  key: keyof T;
  header: string;
  numeric?: boolean;
}

export function LedgerTable<T extends Record<string, string | number>>({
  columns,
  rows,
}: {
  columns: readonly LedgerColumn<T>[];
  rows: readonly T[];
}) {
  return (
    <div className="asp-table-wrap">
      <table className="asp-table">
        <thead>
          <tr>
            {columns.map((col) => (
              <th key={String(col.key)} className={col.numeric ? 'asp-num' : undefined}>
                {col.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, idx) => (
            <tr key={idx}>
              {columns.map((col) => (
                <td key={String(col.key)} className={col.numeric ? 'asp-num' : undefined}>
                  {row[col.key]}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function CarouselCard({
  active = false,
  eyebrow,
  title,
  footer,
  children,
}: {
  active?: boolean;
  eyebrow?: string;
  title: string;
  footer?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <div className={`asp-carousel-card ${active ? 'active' : ''}`.trim()}>
      <div>
        {eyebrow && (
          <div className="asp-mono asp-muted" style={{ fontSize: 12 }}>
            {eyebrow}
          </div>
        )}
        <div className="asp-serif" style={{ fontSize: 18, marginTop: 2 }}>
          {title}
        </div>
      </div>
      {children}
      {footer}
    </div>
  );
}

export function Carousel({
  index,
  total,
  onStep,
  children,
}: {
  index: number;
  total: number;
  onStep: (delta: number) => void;
  children: ReactNode;
}) {
  const trackRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const track = trackRef.current;
    if (!track) return;
    const active = track.querySelector<HTMLElement>('.asp-carousel-card.active');
    if (active) {
      const reduced =
        typeof window !== 'undefined' &&
        window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
      active.scrollIntoView({
        behavior: reduced ? 'auto' : 'smooth',
        inline: 'start',
        block: 'nearest',
      });
    }
  }, [index]);

  return (
    <div className="asp-carousel" role="region" aria-roledescription="carousel" aria-label="Carousel">
      <div ref={trackRef} className="asp-carousel-track">
        {children}
      </div>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 12 }}>
        <Button icon="chevron-left" aria-label="Previous item" onClick={() => onStep(-1)} />
        <span className="asp-mono" aria-live="polite" style={{ fontSize: '0.75rem' }}>
          {String(index + 1).padStart(2, '0')} / {String(total).padStart(2, '0')}
        </span>
        <Button icon="chevron-right" aria-label="Next item" onClick={() => onStep(1)} />
      </div>
    </div>
  );
}

export function PebbleStage({
  seed,
  fill = 'var(--p-300)',
  gradientStops,
  ink = 'var(--p-300-ink)',
  size = 160,
  hasCutout = false,
  placement = 'auto',
  caption,
  captionStyle = 'plain',
  cornerBadge,
  children,
}: {
  seed: string;
  fill?: string;
  gradientStops?: readonly [string, string];
  ink?: string;
  size?: number;
  hasCutout?: boolean;
  placement?: 'auto' | 'below' | 'inside-safe';
  caption?: ReactNode;
  captionStyle?: 'plain' | 'capsule';
  cornerBadge?: AspectGlyphName;
  children?: ReactNode;
}) {
  const gradUid = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const gradId = `asp-peb-grad-${gradUid}`;
  const { pebble, safeBox } = useMemo(() => {
    const p = generateFourierPebble({ seed, cx: 100, cy: 100, rx: 84, ry: 78 });
    const sb = computePebbleSafeBox(p, { cx: 100, cy: 100, rx: 84, ry: 78 });
    return { pebble: p, safeBox: sb };
  }, [seed]);

  const captionLen = typeof caption === 'string' ? caption.length : 0;
  const pebbleTilt =
    Array.from(seed).reduce((acc, ch) => acc + ch.charCodeAt(0), 0) % 2 === 0
      ? '2.2deg'
      : '-2.2deg';
  const placeBelow =
    placement === 'below'
      ? true
      : placement === 'inside-safe'
        ? false
        : shouldPlaceCaptionBelow({ diameterPx: size, hasCutout, labelLength: captionLen });

  return (
    <div className="asp-pebble-stage" data-pebble-seed={seed}>
      <div className="asp-pebble-silhouette" style={{ width: size, height: size }}>
        <svg
          width={size}
          height={size}
          viewBox="0 0 200 200"
          className="asp-pebble-bg"
          style={{ position: 'absolute', inset: 0, '--asp-pebble-tilt': pebbleTilt } as React.CSSProperties}
          aria-hidden="true"
        >
          {gradientStops && (
            <defs>
              <linearGradient id={gradId} x1="15%" y1="10%" x2="85%" y2="90%">
                <stop offset="0%" stopColor={gradientStops[0]} />
                <stop offset="100%" stopColor={gradientStops[1]} />
              </linearGradient>
            </defs>
          )}
          <path d={pebble.path} fill={gradientStops ? `url(#${gradId})` : fill} />
        </svg>
        {cornerBadge && (
          <span className="asp-pebble-badge" aria-hidden="true">
            <AspectGlyph name={cornerBadge} size={14} />
          </span>
        )}
        {!placeBelow ? (
          <div
            className="asp-pebble-safe-box"
            style={{
              left: `${safeBox.leftPercent.toFixed(1)}%`,
              top: `${safeBox.topPercent.toFixed(1)}%`,
              width: `${safeBox.widthPercent.toFixed(1)}%`,
              height: `${safeBox.heightPercent.toFixed(1)}%`,
              color: ink,
            }}
          >
            <div className="asp-pebble-safe-text" style={{ WebkitLineClamp: safeBox.maxLines }}>
              {children ?? caption}
            </div>
          </div>
        ) : hasCutout ? (
          children && (
            <div className="asp-pebble-foreground" style={{ color: ink }}>
              {children}
            </div>
          )
        ) : (
          children && (
            <div
              className="asp-pebble-safe-box"
              style={{
                left: `${safeBox.leftPercent.toFixed(1)}%`,
                top: `${safeBox.topPercent.toFixed(1)}%`,
                width: `${safeBox.widthPercent.toFixed(1)}%`,
                height: `${safeBox.heightPercent.toFixed(1)}%`,
                color: ink,
              }}
            >
              {children}
            </div>
          )
        )}
      </div>
      {placeBelow && caption && (
        <div
          className={`asp-pebble-caption${
            captionStyle === 'capsule' ? ' asp-pebble-caption--capsule' : ''
          }`}
        >
          {caption}
        </div>
      )}
    </div>
  );
}

export interface EnsembleLayerItem {
  id: string;
  xPercent: number;
  yPercent: number;
  widthPercent?: number;
  heightPercent?: number;
  centered?: boolean;
  zIndex?: number;
  content: ReactNode;
}

export function EnsembleStage({
  seed,
  fill = 'var(--p-900)',
  gradientStops,
  width = 330,
  height = 260,
  badgeLabel,
  items,
  insight,
  className = '',
}: {
  seed: string;
  fill?: string;
  gradientStops?: readonly [string, string];
  width?: number;
  height?: number;
  badgeLabel?: string;
  items: readonly EnsembleLayerItem[];
  insight?: ReactNode;
  className?: string;
}) {
  const gradUid = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const gradId = `asp-ens-grad-${gradUid}`;
  const pebble = useMemo(
    () =>
      generateFourierPebble({
        seed,
        cx: width / 2,
        cy: height / 2,
        rx: width * 0.45,
        ry: height * 0.44,
        a2: 0.056,
        a3: 0.022,
        samples: 32,
      }),
    [seed, width, height]
  );

  return (
    <div className={`asp-ensemble-stage ${className}`.trim()}>
      {badgeLabel && (
        <div className="asp-ensemble-head">
          <span className="asp-pill asp-pill--neutral">{badgeLabel}</span>
        </div>
      )}
      <div
        className="asp-ensemble-canvas"
        style={{ maxWidth: width, aspectRatio: `${width} / ${height}` }}
      >
        <svg
          className="asp-pebble-bg"
          viewBox={`0 0 ${width} ${height}`}
          aria-hidden="true"
        >
          {gradientStops && (
            <defs>
              <linearGradient id={gradId} x1="12%" y1="10%" x2="88%" y2="90%">
                <stop offset="0%" stopColor={gradientStops[0]} />
                <stop offset="100%" stopColor={gradientStops[1]} />
              </linearGradient>
            </defs>
          )}
          <path d={pebble.path} fill={gradientStops ? `url(#${gradId})` : fill} />
        </svg>
        {items.map((layer, idx) => (
          <div
            key={layer.id}
            className="asp-ensemble-layer"
            style={{
              left: `${layer.xPercent}%`,
              top: `${layer.yPercent}%`,
              width: layer.widthPercent !== undefined ? `${layer.widthPercent}%` : undefined,
              height: layer.heightPercent !== undefined ? `${layer.heightPercent}%` : undefined,
              transform: layer.centered ? 'translate(-50%, -50%)' : undefined,
              zIndex: layer.zIndex ?? idx + 1,
            }}
          >
            {layer.content}
          </div>
        ))}
      </div>
      {insight && <div className="asp-ensemble-insight">{insight}</div>}
    </div>
  );
}

const WAVY_BANNER_PATH =
  'M 22,10 Q 54,5 86,10 T 150,10 T 214,10 T 278,10 T 326,12 Q 336,26 326,40 Q 294,45 262,40 T 198,40 T 134,40 T 70,40 T 20,40 Q 8,26 22,10 Z';

export function WavyTimer({
  time,
  label,
  variant = 'circle',
  fill = 'var(--s-700)',
  ink = 'var(--s-700-ink)',
}: {
  time: string;
  label: string;
  variant?: 'circle' | 'banner';
  fill?: string;
  ink?: string;
}) {
  if (variant === 'banner') {
    const bannerColor = ink !== 'var(--s-700-ink)' ? ink : fill;
    return (
      <div className="asp-wavy-banner" style={{ color: bannerColor }}>
        <svg
          width="100%"
          height="52"
          viewBox="0 0 342 52"
          preserveAspectRatio="none"
          style={{ position: 'absolute', inset: 0 }}
          aria-hidden="true"
        >
          <path d={WAVY_BANNER_PATH} fill="var(--sys-ground)" stroke={fill} strokeWidth="2.2" />
        </svg>
        <div
          style={{
            position: 'relative',
            zIndex: 2,
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            padding: '13px 20px',
            fontSize: 13.5,
            fontWeight: 600,
          }}
        >
          <span className="asp-mono">{time}</span>
          <span>·</span>
          <span>{label}</span>
        </div>
      </div>
    );
  }

  return (
    <div
      style={{
        position: 'relative',
        width: 180,
        height: 180,
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        color: ink,
      }}
    >
      <svg width="180" height="180" viewBox="0 0 200 200" style={{ position: 'absolute' }} aria-hidden="true">
        <path
          d="M100,14 C112,14 118,22 128,26 C138,30 148,25 157,33 C166,41 162,52 167,62 C172,72 183,76 185,88 C187,100 177,107 177,118 C177,129 186,138 182,149 C178,160 166,161 158,169 C150,177 148,187 136,189 C124,191 116,182 105,182 C94,182 86,191 74,189 C62,187 60,177 52,169 C44,161 32,160 28,149 C24,138 33,129 33,118 C33,107 23,100 25,88 C27,76 38,72 43,62 C48,52 44,41 53,33 C62,25 72,30 82,26 C92,22 88,14 100,14 Z"
          fill={fill}
        />
      </svg>
      <div style={{ position: 'relative', zIndex: 2, textAlign: 'center' }}>
        <div className="asp-mono" style={{ fontSize: 28, fontWeight: 600 }}>
          {time}
        </div>
        <div style={{ fontSize: 12, opacity: 0.9 }}>{label}</div>
      </div>
    </div>
  );
}

export function SynthesisPolygon({ size = 84 }: { size?: number }) {
  const pts = useMemo(() => {
    const out: Array<{ x: number; y: number }> = [];
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * Math.PI * 2 - Math.PI / 2;
      out.push({ x: 50 + 40 * Math.cos(a), y: 50 + 40 * Math.sin(a) });
    }
    return out;
  }, []);

  const ring = pts.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
  return (
    <svg width={size} height={size} viewBox="0 0 100 100" aria-hidden="true">
      <polygon points={ring} fill="none" stroke="var(--p-700)" strokeWidth="1.6" />
      {pts.map((a, i) =>
        pts.slice(i + 2).map((b, j) => (
          <line
            key={`${i}-${j}`}
            x1={a.x}
            y1={a.y}
            x2={b.x}
            y2={b.y}
            stroke="var(--s-700)"
            strokeWidth="0.9"
            opacity="0.55"
          />
        ))
      )}
      {pts.map((p, i) => (
        <circle key={i} cx={p.x} cy={p.y} r="3" fill="var(--p-900)" />
      ))}
    </svg>
  );
}

export function AiProvenanceCard({
  title,
  summary,
  steps,
  action,
}: {
  title: string;
  summary: string;
  steps: readonly string[];
  action?: ReactNode;
}) {
  return (
    <section className="asp-ai-card">
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
        <div>
          <h3 className="asp-display" style={{ fontSize: 19, margin: '0 0 4px' }}>
            {title}
          </h3>
          <p className="asp-muted" style={{ fontSize: 12.5, margin: 0 }}>
            {summary}
          </p>
        </div>
        <SynthesisPolygon size={68} />
      </div>
      <details className="asp-ai-steps" data-provenance="inspectable">
        <summary className="asp-mono" style={{ fontSize: 12, cursor: 'pointer' }}>
          Inspectable Step Trail ({steps.length} steps)
        </summary>
        <ol className="asp-mono asp-muted" style={{ fontSize: 12, paddingLeft: 18, margin: '8px 0 0' }}>
          {steps.map((s, idx) => (
            <li key={idx}>{s}</li>
          ))}
        </ol>
      </details>
      {action && <div style={{ marginTop: 12 }}>{action}</div>}
    </section>
  );
}

export function MonogramSeal({
  chars,
  neon = false,
}: {
  chars: [string, string, string, string];
  neon?: boolean;
}) {
  return (
    <div className="asp-monogram-frame">
      <svg width="88" height="88" viewBox="0 0 100 100" role="img" aria-label={`Monogram ${chars.join('')}`}>
        <g
          fontFamily="'Bricolage Grotesque', 'Roboto Flex', sans-serif"
          fontWeight="800"
          fontSize="38"
          fill={neon ? 'none' : 'var(--p-700)'}
          stroke={neon ? 'var(--p-900)' : 'none'}
          strokeWidth={neon ? '2.2' : '0'}
        >
          <text x="27" y="42" textAnchor="middle">{chars[0]}</text>
          <text x="72" y="42" textAnchor="middle" transform="rotate(-6 72 30)">{chars[1]}</text>
          <text x="28" y="84" textAnchor="middle" transform="rotate(5 28 72)">{chars[2]}</text>
          <text x="72" y="84" textAnchor="middle">{chars[3]}</text>
        </g>
      </svg>
    </div>
  );
}

export type StreamRampTone = 'p900' | 'p700' | 'p500' | 'p300' | 'p100' | 'neutral';

const STREAM_RAMP_ORDER: readonly StreamRampTone[] = [
  'p900',
  'p700',
  'p500',
  'p300',
  'p100',
  'neutral',
];

export function resolveStreamRampTone(index: number): StreamRampTone {
  if (!Number.isFinite(index) || index <= 0) return 'p900';
  const clamped = Math.min(STREAM_RAMP_ORDER.length - 1, Math.floor(index));
  return STREAM_RAMP_ORDER[clamped];
}

export interface StreamStackItem {
  id: string;
  kicker: string;
  title: string;
  subtitle?: string;
  icon?: AspectGlyphName;
  leading?: ReactNode;
  trailing?: ReactNode;
  tone?: 'p' | 's' | 't' | 'neutral' | 'p900' | 'p700' | 'p500' | 'p300' | 'p100';
  onClick?: () => void;
}

function resolveStreamItemColors(tone: NonNullable<StreamStackItem['tone']>) {
  switch (tone) {
    case 'p900':
      return { background: 'var(--p-900-wash, var(--p-900))', color: 'var(--p-900-ink)' };
    case 'p700':
    case 'p':
      return { background: 'var(--p-700-wash, var(--p-700))', color: 'var(--p-700-ink)' };
    case 'p500':
      return { background: 'var(--p-500-wash, var(--p-500))', color: 'var(--p-500-ink)' };
    case 'p300':
      return { background: 'var(--p-300-wash, var(--p-300))', color: 'var(--p-300-ink)' };
    case 'p100':
      return { background: 'var(--p-100-wash, var(--p-100))', color: 'var(--p-100-ink)' };
    case 's':
      return { background: 'var(--s-700-wash, var(--s-700))', color: 'var(--s-700-ink)' };
    case 't':
      return { background: 'var(--t-700-wash, var(--t-700))', color: 'var(--t-700-ink)' };
    default:
      return { background: 'var(--sys-low-wash, var(--sys-low))', color: 'var(--sys-ink)' };
  }
}

export function StreamStack({
  items,
  ramp = false,
  className = '',
}: {
  items: readonly StreamStackItem[];
  ramp?: boolean;
  className?: string;
}) {
  return (
    <div className={`asp-stream-stack ${className}`.trim()}>
      {items.map((item, idx) => {
        const resolvedTone = item.tone ?? (ramp ? resolveStreamRampTone(idx) : 'neutral');
        const colors = resolveStreamItemColors(resolvedTone);
        const itemCls = `asp-stream-item${ramp ? ' asp-stream-item--ramp' : ''}`;
        const hasSlots = Boolean(item.leading || item.trailing);
        const content = hasSlots ? (
          <div className="asp-stream-row">
            {item.leading && <div className="asp-stream-leading">{item.leading}</div>}
            <div className="asp-stream-body">
              <div className="asp-stream-kicker">
                <span>{item.kicker}</span>
                {item.icon && <AspectGlyph name={item.icon} size={16} />}
              </div>
              <div className="asp-serif" style={{ fontSize: '1rem', fontWeight: 600 }}>
                {item.title}
              </div>
              {item.subtitle && (
                <div style={{ fontSize: '0.75rem', opacity: 0.88 }}>{item.subtitle}</div>
              )}
            </div>
            {item.trailing && <div className="asp-stream-trailing">{item.trailing}</div>}
          </div>
        ) : (
          <>
            <div className="asp-stream-kicker">
              <span>{item.kicker}</span>
              {item.icon && <AspectGlyph name={item.icon} size={16} />}
            </div>
            <div className="asp-serif" style={{ fontSize: '1rem', fontWeight: 600 }}>
              {item.title}
            </div>
            {item.subtitle && (
              <div style={{ fontSize: '0.75rem', opacity: 0.88 }}>{item.subtitle}</div>
            )}
          </>
        );
        return item.onClick ? (
          <button
            key={item.id}
            type="button"
            className={itemCls}
            style={{ ...colors, cursor: 'pointer', width: '100%' }}
            onClick={item.onClick}
          >
            {content}
          </button>
        ) : (
          <div key={item.id} className={itemCls} style={colors}>
            {content}
          </div>
        );
      })}
    </div>
  );
}

export function KeyValueGrid({
  rows,
}: {
  rows: ReadonlyArray<{ key: string; value: string | number }>;
}) {
  return (
    <dl className="asp-kv-grid" style={{ margin: 0 }}>
      {rows.map((row) => (
        <div key={row.key} className="asp-kv-row">
          <dt className="asp-kv-key">{row.key}</dt>
          <dd className="asp-kv-val" style={{ margin: 0 }}>
            {row.value}
          </dd>
        </div>
      ))}
    </dl>
  );
}

export interface KanbanCardItem {
  id: string;
  title: string;
  meta?: string;
  completed?: boolean;
  icon?: AspectGlyphName;
  onClick?: () => void;
}

export interface KanbanColumnSpec {
  id: string;
  title: string;
  tone?: 'ground' | 'p' | 's' | 't';
  cards: readonly KanbanCardItem[];
}

export function KanbanBoard({ columns }: { columns: readonly KanbanColumnSpec[] }) {
  return (
    <div className="asp-kanban">
      {columns.map((col) => {
        const colStyle =
          col.tone === 'p'
            ? { background: 'var(--p-100-wash)', color: 'var(--p-100-ink)' }
            : col.tone === 's'
              ? { background: 'var(--s-700-wash, var(--s-700))', color: 'var(--s-700-ink)' }
              : col.tone === 't'
                ? { background: 'var(--t-100-wash)', color: 'var(--t-100-ink)' }
                : { background: 'var(--sys-low-wash, var(--sys-low))', color: 'var(--sys-ink)' };
        return (
          <div key={col.id} className="asp-kanban-col" style={colStyle}>
            <div className="asp-kanban-col-head">{col.title}</div>
            {col.cards.map((card) => (
              <button
                key={card.id}
                type="button"
                className="asp-kanban-card"
                style={{ background: 'var(--sys-ground)', color: 'var(--sys-ink)' }}
                onClick={card.onClick}
              >
                {card.icon && <AspectGlyph name={card.icon} size={16} />}
                <div style={{ fontSize: 12.5, fontWeight: 600 }}>{card.title}</div>
                {card.meta && (
                  <div className="asp-muted" style={{ fontSize: 12 }}>
                    {card.completed ? `✓ ${card.meta}` : card.meta}
                  </div>
                )}
              </button>
            ))}
          </div>
        );
      })}
    </div>
  );
}

export interface HorizonMatrixItem {
  id: string;
  label: string;
  sublabel?: string;
  pebbleSeed: string;
  pebbleFill: string;
  artifact: ReactNode;
}

export function HorizonMatrix({
  items,
  selectedId,
  onSelect,
  inspector,
}: {
  items: readonly HorizonMatrixItem[];
  selectedId?: string;
  onSelect?: (id: string) => void;
  inspector?: ReactNode;
}) {
  return (
    <div className="asp-horizon-matrix">
      <div className="asp-horizon-grid">
        {items.map((item) => {
          const active = item.id === selectedId;
          return (
            <button
              key={item.id}
              type="button"
              className="asp-horizon-cell"
              aria-pressed={active}
              onClick={() => onSelect?.(item.id)}
            >
              <div className="asp-horizon-line">
                <PebbleStage
                  seed={item.pebbleSeed}
                  fill={item.pebbleFill}
                  size={104}
                  hasCutout
                  placement="below"
                >
                  {item.artifact}
                </PebbleStage>
              </div>
              <div style={{ fontSize: 12, fontWeight: active ? 700 : 500 }}>{item.label}</div>
              {item.sublabel && (
                <div className="asp-muted" style={{ fontSize: 12 }}>
                  {item.sublabel}
                </div>
              )}
            </button>
          );
        })}
      </div>
      {inspector && <aside className="asp-inspector-pane">{inspector}</aside>}
    </div>
  );
}

export function MaskedAperture({
  seed,
  imageUrl,
  alt,
  size = 152,
  caption,
  badge,
  interactive = true,
  children,
}: {
  seed: string;
  imageUrl?: string;
  alt: string;
  size?: number;
  caption?: ReactNode;
  badge?: AspectGlyphName;
  interactive?: boolean;
  children?: ReactNode;
}) {
  const rawId = useId();
  const clipId = `asp-aperture-${rawId.replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const pebble = useMemo(
    () => generateFourierPebble({ seed, cx: 100, cy: 100, rx: 90, ry: 82 }),
    [seed]
  );

  return (
    <div className={`asp-masked-aperture${interactive ? ' asp-masked-aperture--interactive' : ''}`}>
      <div style={{ position: 'relative', width: size, height: size }}>
        <svg className="lb-mask-svg" width={size} height={size} viewBox="0 0 200 200" role="img" aria-label={alt}>
          <defs>
            <clipPath id={clipId}>
              <path className={interactive ? 'lb-mask-path' : undefined} d={pebble.path} />
            </clipPath>
          </defs>
          <g clipPath={`url(#${clipId})`}>
            <g className={interactive ? 'lb-mask-media' : undefined}>
              <rect x="0" y="0" width="200" height="200" fill="var(--sys-low)" />
              {imageUrl && safeMediaUrl(imageUrl) ? (
                <image
                  href={safeMediaUrl(imageUrl)}
                  x="0"
                  y="0"
                  width="200"
                  height="200"
                  preserveAspectRatio="xMidYMid slice"
                />
              ) : (
                children
              )}
            </g>
          </g>
          <path className={interactive ? 'lb-mask-outline' : undefined} d={pebble.path} />
        </svg>
        {badge && (
          <span className="asp-pebble-badge" aria-hidden="true">
            <AspectGlyph name={badge} size={14} />
          </span>
        )}
      </div>
      {caption && <div className="asp-pebble-caption">{caption}</div>}
    </div>
  );
}

export function InsightStrip({
  title,
  body,
  icons,
  tone = 'warm',
}: {
  title: string;
  body: string;
  icons?: readonly AspectGlyphName[];
  tone?: 'warm' | 'p' | 's';
}) {
  const style =
    tone === 'p'
      ? { background: 'var(--p-100-wash)', color: 'var(--p-100-ink)' }
      : tone === 's'
        ? { background: 'var(--s-100-wash)', color: 'var(--s-100-ink)' }
        : { background: 'var(--sys-low-wash, var(--sys-low))', color: 'var(--sys-ink)' };
  return (
    <aside className="asp-insight-strip" style={style}>
      {icons && icons.length > 0 && (
        <div className="asp-insight-icons" aria-hidden="true">
          {icons.map((ic, idx) => (
            <AspectGlyph key={`${ic}-${idx}`} name={ic} size={17} />
          ))}
        </div>
      )}
      <div style={{ fontSize: 12.5, lineHeight: 1.45 }}>
        <strong>{title}: </strong>
        <span>{body}</span>
      </div>
    </aside>
  );
}
