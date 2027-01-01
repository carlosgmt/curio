'use client';

import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  compileDuotonePebble,
  generateFourierPebble,
  morphSquircleToFourierPebble,
  superellipseFourierRing,
  superellipseRing,
  type AspectGlyphName,
  type Polarity,
} from '../core-math/index';
import { AspectGlyph } from './AspectGlyph';
import { useAspectTheme } from './AspectProvider';
import { StatusPill, type StatusPillTone } from './OperationalPrimitives';

function useSvgId(prefix: string): string {
  const raw = useId();
  return `${prefix}-${raw.replace(/[^a-zA-Z0-9_-]/g, '')}`;
}

function resolvedTonePolarity(polarity: string): 'light' | 'dark' {
  return polarity === 'light' ? 'light' : 'dark';
}

export function computeRulerTickHeights(
  total: number,
  activeIndex: number,
  maxTicks = 48
): number[] {
  const count = Math.max(1, Math.min(total, maxTicks));
  const safeIdx = Math.max(0, Math.min(count - 1, activeIndex));
  const out: number[] = [];
  for (let i = 0; i < count; i++) {
    const dist = Math.abs(i - safeIdx);
    out.push(Math.round(10 + 20 * Math.exp(-(dist * dist) / 5.2)));
  }
  return out;
}

export interface MicroPebbleBadgeProps {
  seed: string;
  hex: string;
  glyph: AspectGlyphName;
  size?: number;
  alpha?: number;
}

export function MicroPebbleBadge({
  seed,
  hex,
  glyph,
  size = 28,
  alpha = 1,
}: MicroPebbleBadgeProps) {
  const { resolvedPolarity: polarity } = useAspectTheme();
  const gid = useSvgId('mpb');
  const pb = useMemo(
    () => generateFourierPebble({ seed, cx: 30, cy: 30, rx: 26, ry: 25, samples: 24 }),
    [seed]
  );
  const [c1, c2] = compileDuotonePebble([hex, hex], resolvedTonePolarity(polarity));
  const isOverlay = alpha < 0.5;
  const fgColor = isOverlay ? 'currentColor' : polarity === 'light' ? '#1C1C1C' : '#F2EFE9';

  return (
    <span className="asp-pebble-badge-wrap" style={{ width: size, height: size }}>
      <svg className="pb-bg" viewBox="0 0 60 60" aria-hidden="true">
        {isOverlay ? (
          <path d={pb.path} fill="currentColor" fillOpacity={alpha} />
        ) : polarity === 'neon' ? (
          <path d={pb.path} fill={c1} fillOpacity={0.34} stroke={hex} strokeWidth="2" />
        ) : (
          <>
            <defs>
              <linearGradient id={gid} x1="12%" y1="8%" x2="88%" y2="92%">
                <stop offset="0%" stopColor={c1} />
                <stop offset="100%" stopColor={c2} />
              </linearGradient>
            </defs>
            <path d={pb.path} fill={`url(#${gid})`} />
          </>
        )}
      </svg>
      <span className="pb-fg" style={{ color: fgColor }}>
        <AspectGlyph name={glyph} size={Math.round(size * 0.54)} color="currentColor" />
      </span>
    </span>
  );
}

/* 1. ShareSheet */
export type ShareTier = 'home' | 'public' | 'gated';
export type ShareImagePreset = '4:5' | '1:1' | '9:16';

export interface ShareSheetProps {
  title: string;
  shareUrl: string;
  defaultMode?: 'link' | 'image';
  tier?: ShareTier;
  onTierChange?: (tier: ShareTier) => void;
  ttlDays?: number | null;
  onTtlChange?: (ttl: number | null) => void;
  preset?: ShareImagePreset;
  onPresetChange?: (preset: ShareImagePreset) => void;
  posterPreview?: ReactNode;
  onCopyLink?: (url: string) => void;
  onExportImage?: (preset: ShareImagePreset) => void;
  className?: string;
}

const SHARE_TTLS: ReadonlyArray<{ label: string; value: number | null }> = [
  { label: 'Never', value: null },
  { label: '7d', value: 7 },
  { label: '30d', value: 30 },
  { label: '90d', value: 90 },
];

export function ShareSheet({
  title,
  shareUrl,
  defaultMode = 'link',
  tier: controlledTier,
  onTierChange,
  ttlDays: controlledTtl,
  onTtlChange,
  preset: controlledPreset,
  onPresetChange,
  posterPreview,
  onCopyLink,
  onExportImage,
  className = '',
}: ShareSheetProps) {
  const [mode, setMode] = useState<'link' | 'image'>(defaultMode);
  const [innerTier, setInnerTier] = useState<ShareTier>('home');
  const [innerTtl, setInnerTtl] = useState<number | null>(null);
  const [innerPreset, setInnerPreset] = useState<ShareImagePreset>('4:5');
  const [copied, setCopied] = useState(false);

  const tier = controlledTier ?? innerTier;
  const ttl = controlledTtl !== undefined ? controlledTtl : innerTtl;
  const preset = controlledPreset ?? innerPreset;
  const posterMod =
    preset === '1:1' ? ' asp-poster-frame--square' : preset === '9:16' ? ' asp-poster-frame--story' : '';
  const presetDims =
    preset === '1:1' ? '1080×1080 (1:1)' : preset === '9:16' ? '1080×1920 (9:16)' : '1080×1350 (4:5)';

  return (
    <div className={`asp-share-sheet${className ? ` ${className}` : ''}`}>
      <div className="asp-share-tabs" role="tablist" aria-label="Share mode">
        <button
          type="button"
          className="asp-share-seg"
          role="tab"
          aria-selected={mode === 'link'}
          onClick={() => setMode('link')}
        >
          Share Link
        </button>
        <button
          type="button"
          className="asp-share-seg"
          role="tab"
          aria-selected={mode === 'image'}
          onClick={() => setMode('image')}
        >
          Image Card
        </button>
      </div>

      {mode === 'link' ? (
        <>
          <div className="asp-share-tiers" role="group" aria-label="Access tier">
            {(['home', 'public', 'gated'] as const).map((t) => (
              <button
                key={t}
                type="button"
                className="asp-share-seg"
                aria-pressed={tier === t}
                onClick={() => {
                  setInnerTier(t);
                  onTierChange?.(t);
                }}
              >
                {t[0].toUpperCase() + t.slice(1)}
              </button>
            ))}
          </div>
          <div className="asp-share-ttl" role="group" aria-label="Expiration">
            {SHARE_TTLS.map((opt) => (
              <button
                key={opt.label}
                type="button"
                className="asp-share-seg"
                aria-pressed={ttl === opt.value}
                onClick={() => {
                  setInnerTtl(opt.value);
                  onTtlChange?.(opt.value);
                }}
              >
                {opt.label}
              </button>
            ))}
          </div>
          <div className="asp-share-link-row">
            <span className="asp-share-url">{shareUrl}</span>
            <button
              type="button"
              className={`asp-btn asp-btn-primary${copied ? ' asp-copied-pop' : ''}`}
              onClick={() => {
                onCopyLink?.(shareUrl);
                setCopied(true);
                setTimeout(() => setCopied(false), 1100);
              }}
            >
              <AspectGlyph name="copy" size={14} color="currentColor" />
              <span>{copied ? 'Copied!' : 'Copy'}</span>
            </button>
          </div>
        </>
      ) : (
        <>
          <div className="asp-share-presets" role="group" aria-label="Image preset">
            {(['4:5', '1:1', '9:16'] as const).map((p) => (
              <button
                key={p}
                type="button"
                className="asp-share-seg"
                aria-pressed={preset === p}
                onClick={() => {
                  setInnerPreset(p);
                  onPresetChange?.(p);
                }}
              >
                {p}
              </button>
            ))}
          </div>
          <div className="asp-share-poster">
            <div className={`asp-poster-frame${posterMod}`}>{posterPreview}</div>
            <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 2 }}>
              <strong style={{ fontSize: 15 }}>{title}</strong>
              <span className="asp-mono" style={{ fontSize: 12, color: 'var(--sys-ink-sec)' }}>
                PNG · {presetDims}
              </span>
            </div>
            <button
              type="button"
              className="asp-btn asp-btn-primary"
              onClick={() => onExportImage?.(preset)}
            >
              Export
            </button>
          </div>
        </>
      )}
    </div>
  );
}

/* 2. Popover & Tooltip */
export interface PopoverOption {
  id: string;
  label: string;
  glyph?: AspectGlyphName;
  hex?: string;
  active?: boolean;
  meta?: string;
}

export interface PopoverProps {
  title: string;
  meta?: string;
  options: readonly PopoverOption[];
  onSelect: (id: string) => void;
  className?: string;
}

export function Popover({ title, meta, options, onSelect, className = '' }: PopoverProps) {
  return (
    <div className={`asp-popover-panel${className ? ` ${className}` : ''}`} role="dialog" aria-label={title}>
      <div className="asp-popover-title">
        <span>{title}</span>
        {meta && <span className="asp-mono">{meta}</span>}
      </div>
      {options.map((opt) => (
        <button
          key={opt.id}
          type="button"
          className="asp-popover-row"
          onClick={() => onSelect(opt.id)}
        >
          {opt.glyph && (
            <MicroPebbleBadge seed={`pop-${opt.id}`} glyph={opt.glyph} hex={opt.hex ?? '#2D4256'} size={28} />
          )}
          <span style={{ flex: 1, minWidth: 0 }}>{opt.label}</span>
          {opt.active ? <StatusPill tone="ok" dot={false}>In</StatusPill> : <span className="asp-muted">{opt.meta ?? '+'}</span>}
        </button>
      ))}
    </div>
  );
}

export interface TooltipProps {
  content: ReactNode;
  children?: ReactNode;
  pinned?: boolean;
  className?: string;
}

export function Tooltip({ content, children, pinned = false, className = '' }: TooltipProps) {
  if (pinned || !children) {
    return (
      <span className={`asp-tooltip${className ? ` ${className}` : ''}`} role="tooltip">
        {content}
      </span>
    );
  }
  return (
    <span className={`asp-tooltip-wrap${className ? ` ${className}` : ''}`}>
      {children}
      <span className="asp-tooltip asp-tooltip-floating" role="tooltip">
        {content}
      </span>
    </span>
  );
}

/* 3. Lightbox (Dynamic Fourier Pebble Mask + Full Frame Modal) */
export interface LightboxPlate {
  id: string;
  title: string;
  seed: string;
  imageUrl?: string;
  alt?: string;
  outlineHex?: string;
  renderContent?: (w: number, h: number) => ReactNode;
}

export interface LightboxProps {
  plates: readonly LightboxPlate[];
  activeIndex?: number;
  onIndexChange?: (next: number) => void;
  className?: string;
}

function MaskedPlateFrame({
  plate,
  width,
  height,
  masked,
  interactive,
}: {
  plate: LightboxPlate;
  width: number;
  height: number;
  masked: boolean;
  interactive: boolean;
}) {
  const { resolvedPolarity: polarity } = useAspectTheme();
  const clipId = useSvgId('lb-clip');
  const pb = useMemo(
    () =>
      generateFourierPebble({
        seed: plate.seed,
        cx: width / 2,
        cy: height / 2,
        rx: width * 0.43,
        ry: height * 0.44,
        samples: 30,
      }),
    [plate.seed, width, height]
  );

  const inner = (
    <g className={interactive ? 'lb-mask-media' : undefined}>
      {plate.imageUrl ? (
        <image
          href={plate.imageUrl}
          x={0}
          y={0}
          width={width}
          height={height}
          preserveAspectRatio="xMidYMid slice"
        />
      ) : (
        plate.renderContent?.(width, height) ?? (
          <rect x={0} y={0} width={width} height={height} fill="var(--p-100)" />
        )
      )}
    </g>
  );

  return (
    <svg
      className="lb-mask-svg"
      viewBox={`0 0 ${width} ${height}`}
      role="img"
      aria-label={plate.alt ?? plate.title}
    >
      {masked && (
        <defs>
          <clipPath id={clipId}>
            <path className={interactive ? 'lb-mask-path' : undefined} d={pb.path} />
          </clipPath>
        </defs>
      )}
      {masked ? (
        <>
          <g clipPath={`url(#${clipId})`}>{inner}</g>
          <path
            className={interactive ? 'lb-mask-outline' : undefined}
            d={pb.path}
            fill="none"
            stroke={polarity === 'neon' ? 'var(--p-900)' : plate.outlineHex ?? 'transparent'}
            strokeWidth={polarity === 'neon' ? 2 : 0}
          />
        </>
      ) : (
        inner
      )}
    </svg>
  );
}

export function Lightbox({
  plates,
  activeIndex: controlledIdx,
  onIndexChange,
  className = '',
}: LightboxProps) {
  const dlgRef = useRef<HTMLDialogElement | null>(null);
  const [innerIdx, setInnerIdx] = useState(0);
  const [dialogMode, setDialogMode] = useState<'full' | 'pebble'>('full');
  const idx = Math.max(0, Math.min(plates.length - 1, controlledIdx ?? innerIdx));
  const plate = plates[idx];
  if (!plate) return null;

  const step = (delta: number) => {
    const next = (idx + delta + plates.length) % plates.length;
    setInnerIdx(next);
    onIndexChange?.(next);
  };

  return (
    <div className={className} style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      <button
        type="button"
        className="asp-lightbox-trigger"
        aria-label={`Inspect ${plate.title}`}
        onClick={() => dlgRef.current?.showModal()}
      >
        <div className="lb-plate-stage" key={plate.id}>
          <MaskedPlateFrame plate={plate} width={240} height={176} masked interactive />
        </div>
        <span className="lb-plate-caption">{plate.title}</span>
      </button>

      {plates.length > 1 && (
        <div className="asp-lightbox-bar">
          <button type="button" className="asp-btn" onClick={() => step(-1)} aria-label="Previous plate">
            <AspectGlyph name="chevron-left" size={15} color="currentColor" />
          </button>
          <span className="asp-mono" style={{ fontSize: 12, fontWeight: 700 }}>
            {String(idx + 1).padStart(2, '0')} / {String(plates.length).padStart(2, '0')}
          </span>
          <button type="button" className="asp-btn" onClick={() => step(1)} aria-label="Next plate">
            <AspectGlyph name="chevron-right" size={15} color="currentColor" />
          </button>
        </div>
      )}

      <dialog
        ref={dlgRef}
        className="asp-lightbox-dialog"
        aria-label={plate.title}
        onClick={(e) => {
          if (e.target === dlgRef.current) dlgRef.current?.close();
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, marginBottom: 14, flexWrap: 'wrap' }}>
          <strong style={{ fontSize: 18 }}>{plate.title}</strong>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <div className="asp-share-tabs" role="group" aria-label="Lightbox crop mode" style={{ padding: 3 }}>
              <button
                type="button"
                className="asp-share-seg"
                aria-pressed={dialogMode === 'full'}
                onClick={() => setDialogMode('full')}
              >
                Full Frame
              </button>
              <button
                type="button"
                className="asp-share-seg"
                aria-pressed={dialogMode === 'pebble'}
                onClick={() => setDialogMode('pebble')}
              >
                Pebble Mask
              </button>
            </div>
            <button type="button" className="asp-btn" onClick={() => dlgRef.current?.close()}>
              Close
            </button>
          </div>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', flexDirection: 'column', gap: 12, padding: 18, borderRadius: 18, background: 'var(--sys-low-wash)' }}>
          <div className="lb-dialog-stage">
            <MaskedPlateFrame
              plate={plate}
              width={560}
              height={420}
              masked={dialogMode === 'pebble'}
              interactive={false}
            />
          </div>
          {plates.length > 1 && (
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%', maxWidth: 560, gap: 8 }}>
              <button type="button" className="asp-btn" onClick={() => step(-1)} aria-label="Previous plate">
                <AspectGlyph name="chevron-left" size={15} color="currentColor" />
              </button>
              <span className="asp-mono" style={{ fontSize: 12, color: 'var(--sys-ink-sec)' }}>
                Plate {String(idx + 1).padStart(2, '0')} / {String(plates.length).padStart(2, '0')}
              </span>
              <button type="button" className="asp-btn" onClick={() => step(1)} aria-label="Next plate">
                <AspectGlyph name="chevron-right" size={15} color="currentColor" />
              </button>
            </div>
          )}
        </div>
      </dialog>
    </div>
  );
}

/* 4. ActionChecklist */
export interface ActionChecklistItem {
  id: string;
  label: string;
  qty?: string;
  checked?: boolean;
}

export interface ActionChecklistProps {
  items: readonly ActionChecklistItem[];
  onToggle?: (id: string, checked: boolean) => void;
  ariaLabel?: string;
  className?: string;
}

export function ActionChecklist({
  items,
  onToggle,
  ariaLabel = 'Action checklist',
  className = '',
}: ActionChecklistProps) {
  return (
    <div className={`asp-checklist${className ? ` ${className}` : ''}`} role="group" aria-label={ariaLabel}>
      {items.map((item) => {
        const checked = Boolean(item.checked);
        const pb = generateFourierPebble({
          seed: `chk-${item.id}`,
          cx: 14,
          cy: 14,
          rx: 12,
          ry: 11.5,
          samples: 20,
        });
        return (
          <button
            key={item.id}
            type="button"
            className="asp-checklist-item"
            role="checkbox"
            aria-checked={checked}
            onClick={() => onToggle?.(item.id, !checked)}
          >
            <span className="asp-checklist-pebble" aria-hidden="true">
              <svg className="chk-bg" viewBox="0 0 28 28">
                <path
                  d={pb.path}
                  fill={checked ? 'var(--sem-succ)' : 'transparent'}
                  stroke={checked ? 'var(--sem-succ)' : 'var(--sys-ink-sec)'}
                  strokeWidth="1.6"
                />
              </svg>
              {checked && (
                <span style={{ position: 'relative', zIndex: 1, color: 'var(--sem-succ-ink, #FAF9F6)' }}>
                  <AspectGlyph name="check" size={13} color="currentColor" />
                </span>
              )}
            </span>
            <span className="asp-checklist-label">{item.label}</span>
            {item.qty && <span className="asp-checklist-qty">{item.qty}</span>}
          </button>
        );
      })}
    </div>
  );
}

/* 5. BulkActionBar */
export interface BulkActionBarProps {
  selectedCount: number;
  totalCount?: number;
  onSelectAll?: () => void;
  onMove?: () => void;
  onTag?: () => void;
  onDelete?: () => void;
  onClear?: () => void;
  className?: string;
}

export function BulkActionBar({
  selectedCount,
  totalCount,
  onSelectAll,
  onMove,
  onTag,
  onDelete,
  onClear,
  className = '',
}: BulkActionBarProps) {
  const { resolvedPolarity: polarity } = useAspectTheme();
  const [armed, setArmed] = useState(false);
  const gid = useSvgId('bulk-seal');
  const pb = useMemo(
    () => generateFourierPebble({ seed: 'bulk-seal-p', cx: 24, cy: 24, rx: 21, ry: 20, samples: 24 }),
    []
  );
  const [c1, c2] = compileDuotonePebble(['#C55836', '#C88E3E'], resolvedTonePolarity(polarity));

  useEffect(() => {
    setArmed(false);
  }, [selectedCount]);

  return (
    <div className={`asp-bulk-bar${className ? ` ${className}` : ''}`} role="region" aria-label="Bulk selection actions">
      <div className="asp-bulk-left">
        <span className="asp-bulk-seal" aria-hidden="true">
          <svg viewBox="0 0 48 48" style={{ position: 'absolute', inset: 0, width: '100%', height: '100%' }}>
            {polarity === 'neon' ? (
              <path d={pb.path} fill={c1} fillOpacity={0.34} stroke="#FF8A65" strokeWidth="2" />
            ) : (
              <>
                <defs>
                  <linearGradient id={gid} x1="10%" y1="10%" x2="90%" y2="90%">
                    <stop offset="0%" stopColor={c1} />
                    <stop offset="100%" stopColor={c2} />
                  </linearGradient>
                </defs>
                <path d={pb.path} fill={`url(#${gid})`} />
              </>
            )}
          </svg>
          <span style={{ position: 'relative', zIndex: 1, color: polarity === 'light' ? '#1C1C1C' : '#F2EFE9' }}>
            {selectedCount}
          </span>
        </span>
        <span style={{ fontSize: 13.5, fontWeight: 700 }}>{selectedCount} selected</span>
      </div>
      <div className="asp-bulk-actions">
        {onSelectAll && (
          <button type="button" className="asp-bulk-btn" onClick={onSelectAll}>
            All{totalCount ? ` (${totalCount})` : ''}
          </button>
        )}
        {onMove && (
          <button type="button" className="asp-bulk-btn" onClick={onMove}>
            <AspectGlyph name="edit" size={14} color="currentColor" />
            Move
          </button>
        )}
        {onTag && (
          <button type="button" className="asp-bulk-btn" onClick={onTag}>
            Tag
          </button>
        )}
        {onClear && (
          <button type="button" className="asp-bulk-btn" onClick={onClear}>
            Clear
          </button>
        )}
        {onDelete && (
          <button
            type="button"
            className={`asp-bulk-btn asp-bulk-btn--danger${armed ? ' asp-bulk-btn--armed' : ''}`}
            onClick={() => {
              if (!armed) {
                setArmed(true);
              } else {
                setArmed(false);
                onDelete();
              }
            }}
          >
            <AspectGlyph name="trash" size={14} color="currentColor" />
            <span>{armed ? `Confirm (${selectedCount})` : 'Delete'}</span>
          </button>
        )}
      </div>
    </div>
  );
}

/* 6. LiveTile (True Superellipse -> Aspect Fourier Pebble SVG Morph) */
export type LiveTileTone = 'pine' | 'warm' | 'slate' | 'olive';

const LIVE_TILE_PALETTES: Record<
  LiveTileTone,
  { light: readonly [string, string]; dark: readonly [string, string]; neonStroke: string }
> = {
  pine: { light: ['#244B39', '#122C20'], dark: ['#2E5C46', '#1A3A2B'], neonStroke: '#00EEA7' },
  warm: { light: ['#AE3E12', '#7D2404'], dark: ['#BD4B1D', '#8C2C08'], neonStroke: '#FF8A65' },
  slate: { light: ['#4A627A', '#2D4155'], dark: ['#56708A', '#354C63'], neonStroke: '#64D2FF' },
  olive: { light: ['#4F6B54', '#314735'], dark: ['#5C7A61', '#3B5640'], neonStroke: '#9EE870' },
};

export interface LiveTileProps {
  seed: string;
  label: string;
  status?: string;
  kpi: string;
  sublabel?: string;
  glyph?: AspectGlyphName;
  tone?: LiveTileTone;
  onClick?: () => void;
  className?: string;
}

export function LiveTile({
  seed,
  label,
  status,
  kpi,
  sublabel,
  glyph,
  tone = 'pine',
  onClick,
  className = '',
}: LiveTileProps) {
  const { resolvedPolarity: polarity } = useAspectTheme();
  const gid = useSvgId('lt-grad');
  const sq = useMemo(() => superellipseRing(140, 76, 134, 71, 6.5, 32), []);
  const pb = useMemo(
    () =>
      superellipseFourierRing({
        seed,
        cx: 140,
        cy: 76,
        rx: 137,
        ry: 73,
        p: 3.6,
        a2: 0.044,
        a3: 0.028,
        samples: 32,
      }).vertices,
    [seed]
  );

  const [t, setT] = useState(0);
  const tRef = useRef(0);
  const rafRef = useRef<number | null>(null);

  const morphTo = (target: number) => {
    const reduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (reduced) {
      tRef.current = target;
      setT(target);
      return;
    }
    if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    const startT = tRef.current;
    const startTime = performance.now();
    const duration = 850;
    const tick = (now: number) => {
      const u = Math.min(1, (now - startTime) / duration);
      const eased = 1 - Math.pow(1 - u, 3);
      const next = startT + (target - startT) * eased;
      tRef.current = next;
      setT(next);
      if (u < 1) {
        rafRef.current = requestAnimationFrame(tick);
      } else {
        rafRef.current = null;
      }
    };
    rafRef.current = requestAnimationFrame(tick);
  };

  useEffect(() => {
    return () => {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    };
  }, []);

  const pal = LIVE_TILE_PALETTES[tone];
  const stops = polarity === 'dark' ? pal.dark : pal.light;
  const d = morphSquircleToFourierPebble(sq, pb, t);
  const toneClass = tone === 'pine' ? '' : ` asp-live-tile--${tone}`;

  return (
    <button
      type="button"
      className={`asp-live-tile${toneClass}${className ? ` ${className}` : ''}`}
      onClick={onClick}
      onPointerEnter={() => morphTo(1)}
      onPointerLeave={() => morphTo(0)}
      onFocus={() => morphTo(1)}
      onBlur={() => morphTo(0)}
    >
      <svg className="asp-live-tile-svg" viewBox="0 0 280 152" preserveAspectRatio="none" aria-hidden="true">
        {polarity === 'neon' ? (
          <path d={d} fill="#000000" stroke={pal.neonStroke} strokeWidth="2" />
        ) : (
          <>
            <defs>
              <linearGradient id={gid} x1="8%" y1="6%" x2="92%" y2="94%">
                <stop offset="0%" stopColor={stops[0]} />
                <stop offset="100%" stopColor={stops[1]} />
              </linearGradient>
            </defs>
            <path d={d} fill={`url(#${gid})`} />
          </>
        )}
      </svg>
      <div className="asp-live-tile-top">
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7 }}>
          {glyph && (
            <MicroPebbleBadge seed={`lt-${seed}`} glyph={glyph} hex="#FAF9F6" size={28} alpha={0.22} />
          )}
          {label}
        </span>
        {status && <span className="asp-mono" style={{ fontSize: 12 }}>{status}</span>}
      </div>
      <div>
        <div className="asp-live-tile-kpi">{kpi}</div>
        {sublabel && <div className="asp-live-tile-sub">{sublabel}</div>}
      </div>
    </button>
  );
}

/* 7. ViewToolbar */
export interface ViewToolbarProps {
  query: string;
  onQueryChange: (next: string) => void;
  placeholder?: string;
  sortOptions?: readonly { value: string; label: string }[];
  sortValue?: string;
  onSortChange?: (next: string) => void;
  modes?: readonly { id: string; label: string }[];
  activeMode?: string;
  onModeChange?: (id: string) => void;
  filterCount?: number;
  onOpenFilters?: () => void;
  className?: string;
}

export function ViewToolbar({
  query,
  onQueryChange,
  placeholder = 'Search...',
  sortOptions = [],
  sortValue,
  onSortChange,
  modes = [],
  activeMode,
  onModeChange,
  filterCount = 0,
  onOpenFilters,
  className = '',
}: ViewToolbarProps) {
  return (
    <div className={`asp-view-toolbar${className ? ` ${className}` : ''}`} role="toolbar" aria-label="View toolbar">
      <div className="asp-vt-search-wrap">
        <AspectGlyph name="search" size={15} color="currentColor" />
        <input
          type="search"
          className="asp-vt-search"
          value={query}
          placeholder={placeholder}
          aria-label={placeholder}
          onChange={(e) => onQueryChange(e.target.value)}
        />
      </div>
      {sortOptions.length > 0 && (
        <select
          className="asp-vt-select"
          value={sortValue}
          aria-label="Sort order"
          onChange={(e) => onSortChange?.(e.target.value)}
        >
          {sortOptions.map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </select>
      )}
      {modes.length > 0 && (
        <div className="asp-share-tabs" role="group" aria-label="Layout mode" style={{ flex: 'none' }}>
          {modes.map((m) => (
            <button
              key={m.id}
              type="button"
              className="asp-share-seg"
              aria-pressed={activeMode === m.id}
              style={{ flex: 'none' }}
              onClick={() => onModeChange?.(m.id)}
            >
              {m.label}
            </button>
          ))}
        </div>
      )}
      {onOpenFilters && (
        <button type="button" className="asp-btn" onClick={onOpenFilters}>
          <AspectGlyph name="filter" size={14} color="currentColor" />
          <span>Filters</span>
          {filterCount > 0 && (
            <StatusPill tone="info" dot={false}>
              {filterCount}
            </StatusPill>
          )}
        </button>
      )}
    </div>
  );
}

/* 8. HairlineTickRuler */
export interface HairlineTickRulerProps {
  total: number;
  activeIndex: number;
  onChange: (nextIndex: number) => void;
  ariaLabel?: string;
  maxTicks?: number;
  className?: string;
}

export function HairlineTickRuler({
  total,
  activeIndex,
  onChange,
  ariaLabel = 'Timeline scrubber',
  maxTicks = 48,
  className = '',
}: HairlineTickRulerProps) {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const draggingRef = useRef(false);
  const heights = useMemo(
    () => computeRulerTickHeights(total, activeIndex, maxTicks),
    [total, activeIndex, maxTicks]
  );
  const count = heights.length;
  const safeIdx = Math.max(0, Math.min(count - 1, activeIndex));

  const pick = (clientX: number) => {
    const rect = trackRef.current?.getBoundingClientRect();
    if (!rect) return;
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)));
    onChange(Math.round(ratio * (count - 1)));
  };

  return (
    <div
      ref={trackRef}
      className={`asp-ruler-track${className ? ` ${className}` : ''}`}
      role="slider"
      tabIndex={0}
      aria-label={ariaLabel}
      aria-valuemin={1}
      aria-valuemax={count}
      aria-valuenow={safeIdx + 1}
      onPointerDown={(e) => {
        draggingRef.current = true;
        e.currentTarget.setPointerCapture(e.pointerId);
        pick(e.clientX);
      }}
      onPointerMove={(e) => {
        if (draggingRef.current) pick(e.clientX);
      }}
      onPointerUp={() => {
        draggingRef.current = false;
      }}
      onKeyDown={(e) => {
        if (e.key === 'ArrowRight') {
          e.preventDefault();
          onChange(Math.min(count - 1, safeIdx + 1));
        } else if (e.key === 'ArrowLeft') {
          e.preventDefault();
          onChange(Math.max(0, safeIdx - 1));
        }
      }}
    >
      {heights.map((h, i) => {
        const cls = [
          'asp-ruler-tick',
          (i + 1) % 6 === 0 ? 'asp-ruler-tick--major' : '',
          i === safeIdx ? 'asp-ruler-tick--active' : '',
        ]
          .filter(Boolean)
          .join(' ');
        return <span key={i} className={cls} style={{ height: h }} aria-hidden="true" />;
      })}
    </div>
  );
}

/* 9. CommandPalette & Kbd */
export function Kbd({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <kbd className={`asp-kbd${className ? ` ${className}` : ''}`}>{children}</kbd>;
}

export interface CommandItem {
  id: string;
  label: string;
  group?: string;
  glyph?: AspectGlyphName;
  hex?: string;
  keys?: readonly string[];
  onRun: () => void;
}

export interface CommandPaletteProps {
  items: readonly CommandItem[];
  placeholder?: string;
  className?: string;
}

export function CommandPalette({
  items,
  placeholder = 'Filter commands...',
  className = '',
}: CommandPaletteProps) {
  const [query, setQuery] = useState('');
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return q
      ? items.filter((item) => `${item.label} ${item.group ?? ''}`.toLowerCase().includes(q))
      : items;
  }, [items, query]);

  return (
    <div className={`asp-cmd-panel${className ? ` ${className}` : ''}`}>
      <div className="asp-cmd-input-row">
        <AspectGlyph name="search" size={15} color="currentColor" />
        <input
          type="text"
          className="asp-cmd-input"
          value={query}
          placeholder={placeholder}
          aria-label={placeholder}
          onChange={(e) => setQuery(e.target.value)}
        />
        <Kbd>ESC</Kbd>
      </div>
      <div className="asp-cmd-list">
        {filtered.length === 0 ? (
          <div style={{ padding: 10, fontSize: 12.5, color: 'var(--sys-ink-sec)' }}>
            No matching commands.
          </div>
        ) : (
          filtered.map((item, idx) => (
            <button
              key={item.id}
              type="button"
              className={`asp-cmd-item${idx === 0 ? ' asp-cmd-item--active' : ''}`}
              onClick={item.onRun}
            >
              {item.glyph && (
                <MicroPebbleBadge
                  seed={`cmd-${item.id}`}
                  glyph={item.glyph}
                  hex={item.hex ?? '#2D4256'}
                  size={28}
                />
              )}
              <span className="asp-cmd-item-main">
                {item.label}
                {item.group && <span className="asp-cmd-group">{item.group}</span>}
              </span>
              {item.keys && item.keys.length > 0 && (
                <span style={{ display: 'inline-flex', gap: 4 }}>
                  {item.keys.map((k) => (
                    <Kbd key={k}>{k}</Kbd>
                  ))}
                </span>
              )}
            </button>
          ))
        )}
      </div>
    </div>
  );
}

/* 10. Avatar & AvatarStack */
export interface AvatarProps {
  name: string;
  initials: string;
  seed?: string;
  hex?: string;
  size?: number;
  online?: boolean;
  className?: string;
}

export function Avatar({
  name,
  initials,
  seed,
  hex = '#1D3E2F',
  size = 44,
  online = false,
  className = '',
}: AvatarProps) {
  const { resolvedPolarity: polarity } = useAspectTheme();
  const gid = useSvgId('av');
  const pb = useMemo(
    () =>
      generateFourierPebble({
        seed: seed ?? `av-${name}`,
        cx: 32,
        cy: 32,
        rx: 29,
        ry: 27,
        samples: 24,
      }),
    [seed, name]
  );
  const [c1, c2] = compileDuotonePebble([hex, hex], resolvedTonePolarity(polarity) as Polarity);
  const ink = polarity === 'light' ? '#1C1C1C' : '#F2EFE9';

  return (
    <span
      className={`asp-pebble-avatar${className ? ` ${className}` : ''}`}
      style={{ width: size, height: size, fontSize: Math.round(size * 0.34) }}
      aria-label={name}
    >
      <svg className="pb-bg" viewBox="0 0 64 64" aria-hidden="true">
        {polarity === 'neon' ? (
          <path d={pb.path} fill={c1} fillOpacity={0.36} stroke={hex} strokeWidth="2" />
        ) : (
          <>
            <defs>
              <linearGradient id={gid} x1="12%" y1="8%" x2="88%" y2="92%">
                <stop offset="0%" stopColor={c1} />
                <stop offset="100%" stopColor={c2} />
              </linearGradient>
            </defs>
            <path d={pb.path} fill={`url(#${gid})`} />
          </>
        )}
      </svg>
      <span className="av-txt" style={{ color: ink }}>
        {initials}
      </span>
      {online && <span className="asp-avatar-status" aria-hidden="true" />}
    </span>
  );
}

export function AvatarStack({
  children,
  className = '',
}: {
  children: ReactNode;
  className?: string;
}) {
  return <div className={`asp-avatar-stack${className ? ` ${className}` : ''}`}>{children}</div>;
}

/* 11. TransferFlow */
export interface TransferEndpoint {
  title: string;
  subtitle: string;
  glyph?: AspectGlyphName;
  hex?: string;
}

export interface TransferFlowProps {
  source: TransferEndpoint;
  target: TransferEndpoint;
  bidirectional?: boolean;
  statusLabel?: string;
  statusTone?: StatusPillTone;
  className?: string;
}

export function TransferFlow({
  source,
  target,
  bidirectional = false,
  statusLabel,
  statusTone = 'ok',
  className = '',
}: TransferFlowProps) {
  return (
    <div className={`asp-transfer${className ? ` ${className}` : ''}`}>
      <div className="asp-transfer-ep">
        {source.glyph && (
          <MicroPebbleBadge seed={`tr-s-${source.title}`} glyph={source.glyph} hex={source.hex ?? '#2D4256'} size={34} />
        )}
        <div className="asp-transfer-node">
          <strong>{source.title}</strong>
          <span>{source.subtitle}</span>
        </div>
      </div>
      <span className="asp-transfer-arrow" aria-hidden="true">
        {bidirectional ? '↔' : '→'}
      </span>
      <div className="asp-transfer-ep">
        {target.glyph && (
          <MicroPebbleBadge seed={`tr-t-${target.title}`} glyph={target.glyph} hex={target.hex ?? '#1D3E2F'} size={34} />
        )}
        <div className="asp-transfer-node">
          <strong>{target.title}</strong>
          <span>{target.subtitle}</span>
        </div>
      </div>
      {statusLabel && <StatusPill tone={statusTone}>{statusLabel}</StatusPill>}
    </div>
  );
}
