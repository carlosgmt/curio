'use client';

import { useMemo, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';
import { generateFourierPebble, projectFlingSlot, type AspectGlyphName } from '../core-math/index';
import { AspectGlyph } from './AspectGlyph';
import { Button } from './Controls';

export type ApprovalStatus = 'pending' | 'approved' | 'rejected' | 'expired';
export type ApprovalRisk = 'low' | 'medium' | 'high';

export interface ApprovalMetaRow {
  key: string;
  value: ReactNode;
}

export interface ApprovalCardProps {
  title: string;
  summary?: string;
  status?: ApprovalStatus;
  risk?: ApprovalRisk;
  icon?: AspectGlyphName;
  pebbleSeed?: string;
  highlights?: readonly string[];
  meta?: readonly ApprovalMetaRow[];
  provenanceSteps?: readonly string[];
  primaryLabel?: string;
  secondaryLabel?: string;
  rejectLabel?: string;
  onApprove?: () => void;
  onSecondary?: () => void;
  onReject?: () => void;
  disabled?: boolean;
  headingAs?: 'h2' | 'h3';
  className?: string;
}

const STATUS_LABEL: Record<ApprovalStatus, string> = {
  pending: 'Pending Approval',
  approved: 'Approved',
  rejected: 'Rejected',
  expired: 'Expired',
};

const RISK_LABEL: Record<ApprovalRisk, string> = {
  low: 'Low Risk',
  medium: 'Medium Risk',
  high: 'High Risk',
};

export function ApprovalCard({
  title,
  summary,
  status = 'pending',
  risk,
  icon = 'spark',
  pebbleSeed,
  highlights,
  meta,
  provenanceSteps,
  primaryLabel = 'Approve',
  secondaryLabel,
  rejectLabel,
  onApprove,
  onSecondary,
  onReject,
  disabled = false,
  headingAs = 'h3',
  className = '',
}: ApprovalCardProps) {
  const HeadingTag = headingAs;
  const statusCls = status === 'pending' ? '' : `asp-approval-card--${status}`;
  const isResolved = status === 'approved' || status === 'rejected' || status === 'expired';

  const seal = useMemo(
    () =>
      generateFourierPebble({
        seed: pebbleSeed ?? `approval-${title}`,
        cx: 100,
        cy: 100,
        rx: 84,
        ry: 78,
      }),
    [pebbleSeed, title]
  );

  let sealFill = 'var(--p-cta)';
  let sealInk = 'var(--p-cta-ink)';
  if (status === 'approved') {
    sealFill = 'var(--earth-olive)';
    sealInk = 'var(--earth-olive-ink)';
  } else if (status === 'rejected') {
    sealFill = 'var(--sys-base)';
    sealInk = 'var(--sys-ink)';
  } else if (risk === 'high') {
    sealFill = 'var(--sem-err)';
    sealInk = 'var(--sem-err-ink)';
  } else if (risk === 'medium') {
    sealFill = 'var(--earth-ochre)';
    sealInk = 'var(--earth-ochre-ink)';
  }

  return (
    <section
      className={`asp-approval-card asp-enter-rise ${statusCls} ${className}`.trim()}
      aria-label={title}
    >
      <div className="asp-approval-head">
        <div style={{ minWidth: 0, flex: '1 1 200px' }}>
          <HeadingTag className="asp-serif" style={{ margin: '0 0 4px', fontSize: '1.25rem', lineHeight: 1.25 }}>
            {title}
          </HeadingTag>
          {summary && (
            <p className="asp-muted" style={{ margin: 0, fontSize: '0.84375rem', lineHeight: 1.45 }}>
              {summary}
            </p>
          )}
          <div className="asp-approval-badges">
            {risk && (
              <span className={`asp-approval-pill asp-approval-risk-${risk}`}>
                {RISK_LABEL[risk]}
              </span>
            )}
            <span className="asp-approval-pill" aria-live="polite">
              {STATUS_LABEL[status]}
            </span>
          </div>
        </div>

        <div
          className={`asp-approval-seal ${status === 'approved' ? 'asp-approval-seal--stamped' : ''}`.trim()}
          style={{ color: sealInk }}
          aria-hidden="true"
        >
          <svg className="asp-approval-seal-bg" viewBox="0 0 200 200">
            <path d={seal.path} fill={sealFill} />
          </svg>
          <span className="asp-approval-seal-icon">
            {status === 'approved' ? (
              <AspectGlyph name="check" size={24} />
            ) : status === 'rejected' ? (
              <AspectGlyph name="close" size={20} />
            ) : (
              <AspectGlyph name={icon} size={22} />
            )}
          </span>
        </div>
      </div>

      {highlights && highlights.length > 0 && (
        <div className="asp-approval-rationale">
          {highlights.map((item, idx) => (
            <div key={idx} className="asp-approval-check-row">
              <AspectGlyph name="check" size={15} />
              <span>{item}</span>
            </div>
          ))}
        </div>
      )}

      {meta && meta.length > 0 && (
        <div className="asp-approval-meta">
          {meta.map((row) => (
            <div key={row.key} className="asp-approval-meta-row">
              <span className="asp-muted" style={{ fontWeight: 500 }}>
                {row.key}
              </span>
              <span className="asp-tnum" style={{ fontWeight: 600, overflowWrap: 'anywhere' }}>
                {row.value}
              </span>
            </div>
          ))}
        </div>
      )}

      {provenanceSteps && provenanceSteps.length > 0 && (
        <details className="asp-ai-steps" data-provenance="inspectable">
          <summary style={{ cursor: 'pointer', fontSize: '0.78125rem', fontWeight: 600 }}>
            Audit payload &amp; trace ({provenanceSteps.length} steps)
          </summary>
          <ul
            style={{
              margin: '8px 0 0',
              paddingLeft: 18,
              fontSize: '0.78125rem',
              lineHeight: 1.5,
            }}
          >
            {provenanceSteps.map((step, idx) => (
              <li key={idx}>{step}</li>
            ))}
          </ul>
        </details>
      )}

      {(onApprove || onSecondary || onReject) && (
        <div className="asp-approval-actions">
          {onApprove && (
            <Button
              variant="primary"
              className="asp-approval-primary-btn"
              disabled={disabled || isResolved}
              onClick={onApprove}
            >
              {status === 'approved' ? 'Approved' : primaryLabel}
            </Button>
          )}
          {((onSecondary && secondaryLabel) || (onReject && rejectLabel)) && (
            <div className="asp-approval-secondary-row">
              {onSecondary && secondaryLabel && (
                <Button
                  variant="tonal"
                  disabled={disabled || isResolved}
                  onClick={onSecondary}
                >
                  {secondaryLabel}
                </Button>
              )}
              {onReject && rejectLabel && (
                <Button
                  variant="ghost"
                  disabled={disabled || isResolved}
                  onClick={onReject}
                >
                  {rejectLabel}
                </Button>
              )}
            </div>
          )}
        </div>
      )}
    </section>
  );
}

export type ArtifactCarouselVariant = 'bottle' | 'vinyl' | 'folio' | 'quote';

export interface ArtifactCarouselItem {
  id: string;
  title: string;
  subtitle?: string;
  badge?: ReactNode;
  pebbleSeed?: string;
  pebbleFill?: string;
  secondaryPebbleFill?: string;
  artifact: ReactNode;
  sideArtifact?: ReactNode;
}

export interface ArtifactSlotStates {
  active: number;
  prev: number | null;
  next: number | null;
}

export function computeArtifactSlotStates(total: number, activeIndex: number): ArtifactSlotStates {
  if (total <= 0) {
    return { active: 0, prev: null, next: null };
  }
  const active = ((activeIndex % total) + total) % total;
  if (total === 1) {
    return { active, prev: null, next: null };
  }
  if (total === 2) {
    return { active, prev: null, next: (active + 1) % total };
  }
  return {
    active,
    prev: (active - 1 + total) % total,
    next: (active + 1) % total,
  };
}

/** Projects a carousel drag release velocity onto a target wrapped slot via Hookean friction. */
export function computeArtifactFlingTarget(
  activeIndex: number,
  total: number,
  dragDx: number,
  velocityPxPerSec: number,
  slotWidth = 220
): number {
  if (total <= 1) return 0;
  const active = ((activeIndex % total) + total) % total;
  if (Math.abs(dragDx) < 28 && Math.abs(velocityPxPerSec) < 260) {
    return active;
  }
  const { targetIndex } = projectFlingSlot(active * slotWidth - dragDx, -velocityPxPerSec, slotWidth, total);
  return targetIndex;
}

function ArtifactPebbleStage({
  item,
  size,
  active,
}: {
  item: ArtifactCarouselItem;
  size: number;
  active: boolean;
}) {
  const seed = item.pebbleSeed ?? item.id;
  const primary = useMemo(
    () => generateFourierPebble({ seed: `${seed}-a`, cx: 100, cy: 100, rx: 86, ry: 78 }),
    [seed]
  );
  const secondary = useMemo(
    () =>
      item.secondaryPebbleFill
        ? generateFourierPebble({ seed: `${seed}-b`, cx: 100, cy: 100, rx: 82, ry: 74 })
        : null,
    [seed, item.secondaryPebbleFill]
  );

  return (
    <div
      className="asp-artifact-backdrop"
      style={{ width: size, height: Math.round(size * 0.92) }}
    >
      {secondary && item.secondaryPebbleFill && (
        <svg
          className="asp-artifact-pebble-secondary"
          viewBox="0 0 200 200"
          aria-hidden="true"
        >
          <path d={secondary.path} fill={item.secondaryPebbleFill} />
        </svg>
      )}
      <svg
        className="asp-artifact-pebble-primary"
        viewBox="0 0 200 200"
        aria-hidden="true"
      >
        <path d={primary.path} fill={item.pebbleFill ?? 'var(--p-700)'} />
      </svg>
      <div className="asp-artifact-foreground">
        {!active && item.sideArtifact ? item.sideArtifact : item.artifact}
      </div>
    </div>
  );
}

export function ArtifactCarousel({
  items,
  index,
  onChange,
  variant = 'bottle',
  pebbleSize = 168,
  actions,
  headingAs = 'h3',
  ariaLabel = '3D artifact carousel',
  className = '',
}: {
  items: readonly ArtifactCarouselItem[];
  index: number;
  onChange: (nextIndex: number) => void;
  variant?: ArtifactCarouselVariant;
  pebbleSize?: number;
  actions?: ReactNode;
  headingAs?: 'h2' | 'h3';
  ariaLabel?: string;
  className?: string;
}) {
  const HeadingTag = headingAs;
  const total = items.length;
  const slots = computeArtifactSlotStates(total, index);
  const activeItem = total > 0 ? items[slots.active] : null;
  const [dragX, setDragX] = useState(0);
  const [isDragging, setIsDragging] = useState(false);
  const dragRef = useRef<{
    active: boolean;
    captured: boolean;
    pointerId: number | null;
    startX: number;
    lastX: number;
    lastTime: number;
    vx: number;
  }>({ active: false, captured: false, pointerId: null, startX: 0, lastX: 0, lastTime: 0, vx: 0 });
  const didDragRef = useRef(false);

  const stepBy = (delta: number) => {
    if (total <= 1) return;
    onChange((slots.active + delta + total) % total);
  };

  const handlePointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (total <= 1 || e.button !== 0) return;
    const target = e.target as HTMLElement | null;
    if (target?.closest('button.asp-quote-audio-btn, a, input, textarea, audio')) {
      return;
    }
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    dragRef.current = {
      active: true,
      captured: false,
      pointerId: e.pointerId,
      startX: e.clientX,
      lastX: e.clientX,
      lastTime: now,
      vx: 0,
    };
    didDragRef.current = false;
    setIsDragging(true);
    setDragX(0);
  };

  const handlePointerMove = (e: PointerEvent<HTMLDivElement>) => {
    const state = dragRef.current;
    if (!state.active || state.pointerId !== e.pointerId) return;
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const dt = Math.max(8, now - state.lastTime);
    const dxStep = e.clientX - state.lastX;
    const instVx = (dxStep / dt) * 1000;
    state.vx = state.vx * 0.45 + instVx * 0.55;
    state.lastX = e.clientX;
    state.lastTime = now;
    const totalDx = e.clientX - state.startX;
    if (!state.captured && Math.abs(totalDx) > 8 && typeof e.currentTarget.setPointerCapture === 'function') {
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
        state.captured = true;
      } catch {
        // Synthetic pointer events without active capture are fine.
      }
    }
    if (Math.abs(totalDx) > 12) {
      didDragRef.current = true;
    }
    setDragX(totalDx);
  };

  const finishPointerDrag = (e: PointerEvent<HTMLDivElement>) => {
    const state = dragRef.current;
    if (!state.active || state.pointerId !== e.pointerId) return;
    state.active = false;
    state.captured = false;
    const totalDx = e.clientX - state.startX;
    const nextSlot = computeArtifactFlingTarget(slots.active, total, totalDx, state.vx);
    setIsDragging(false);
    setDragX(0);
    if (nextSlot !== slots.active) {
      onChange(nextSlot);
    }
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'ArrowLeft') {
      e.preventDefault();
      stepBy(-1);
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      stepBy(1);
    }
  };

  if (!activeItem) {
    return null;
  }

  const prevItem = slots.prev !== null ? items[slots.prev] : null;
  const nextItem = slots.next !== null ? items[slots.next] : null;
  const sideSize = Math.round(pebbleSize * 0.72);
  const clampedDrag = Math.max(-72, Math.min(72, dragX * 0.45));

  return (
    <div
      className={`asp-artifact-carousel ${className}`.trim()}
      role="region"
      aria-roledescription="carousel"
      aria-label={ariaLabel}
      onKeyDown={handleKeyDown}
    >
      <div
        className={`asp-artifact-stage asp-artifact-stage--${variant} ${isDragging ? 'asp-artifact-stage--dragging' : ''}`.trim()}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={finishPointerDrag}
        onPointerCancel={finishPointerDrag}
      >
        {prevItem ? (
          <button
            type="button"
            className="asp-artifact-slot asp-artifact-slot--prev"
            aria-label={`Previous: ${prevItem.title}`}
            onClick={() => {
              if (!didDragRef.current) onChange(slots.prev!);
            }}
          >
            <ArtifactPebbleStage item={prevItem} size={sideSize} active={false} />
          </button>
        ) : (
          <div aria-hidden="true" />
        )}

        <div
          className="asp-artifact-slot asp-artifact-slot--active"
          style={{
            transform: dragX !== 0 ? `translateX(${clampedDrag}px)` : undefined,
            transition: isDragging ? 'none' : undefined,
          }}
        >
          <ArtifactPebbleStage item={activeItem} size={pebbleSize} active />
        </div>

        {nextItem ? (
          <button
            type="button"
            className="asp-artifact-slot asp-artifact-slot--next"
            aria-label={`Next: ${nextItem.title}`}
            onClick={() => {
              if (!didDragRef.current) onChange(slots.next!);
            }}
          >
            <ArtifactPebbleStage item={nextItem} size={sideSize} active={false} />
          </button>
        ) : (
          <div aria-hidden="true" />
        )}
      </div>

      <div className="asp-artifact-stepper">
        <Button
          icon="chevron-left"
          aria-label="Previous artifact"
          disabled={total <= 1}
          onClick={() => stepBy(-1)}
        />
        <span className="asp-mono" aria-live="polite" style={{ fontSize: '0.78125rem' }}>
          {String(slots.active + 1).padStart(2, '0')} / {String(total).padStart(2, '0')}
        </span>
        <Button
          icon="chevron-right"
          aria-label="Next artifact"
          disabled={total <= 1}
          onClick={() => stepBy(1)}
        />
      </div>

      <div className="asp-artifact-caption">
        <HeadingTag className="asp-serif" style={{ margin: 0, fontSize: '1.1875rem' }}>
          {activeItem.title}
        </HeadingTag>
        {activeItem.subtitle && (
          <div className="asp-muted" style={{ fontSize: '0.8125rem' }}>
            {activeItem.subtitle}
          </div>
        )}
        {activeItem.badge && <div style={{ marginTop: 2 }}>{activeItem.badge}</div>}
      </div>

      {actions && <div className="asp-artifact-actions">{actions}</div>}
    </div>
  );
}

export interface QuoteCarouselCardProps {
  quote: string;
  author: string;
  meta?: string;
  audioLabel?: string;
  playing?: boolean;
  onPlayAudio?: () => void;
  className?: string;
}

export function QuoteCarouselCard({
  quote,
  author,
  meta,
  audioLabel,
  playing = false,
  onPlayAudio,
  className = '',
}: QuoteCarouselCardProps) {
  return (
    <article className={`asp-quote-card ${className}`.trim()}>
      {meta && <div className="asp-quote-card-meta asp-mono">{meta}</div>}
      <blockquote className="asp-quote-card-body">{quote}</blockquote>
      <div className="asp-quote-card-foot">
        <span style={{ fontSize: '0.75rem', fontWeight: 600 }}>{author}</span>
        {audioLabel &&
          (onPlayAudio ? (
            <button
              type="button"
              className="asp-quote-audio-btn asp-mono"
              aria-pressed={playing}
              onClick={onPlayAudio}
            >
              <span aria-hidden="true">{playing ? '❚❚' : '▶'}</span>
              <span>{audioLabel}</span>
            </button>
          ) : (
            <span className="asp-quote-audio-btn asp-mono">
              <span aria-hidden="true">▶</span>
              <span>{audioLabel}</span>
            </span>
          ))}
      </div>
    </article>
  );
}

export interface BookFolioArtifactProps {
  title: string;
  author?: string;
  year?: string;
  spineColor: string;
  accentColor?: string;
  className?: string;
}

export function BookFolioArtifact({
  title,
  author,
  year,
  spineColor,
  accentColor = 'var(--earth-ochre)',
  className = '',
}: BookFolioArtifactProps) {
  return (
    <div
      className={`asp-book-folio ${className}`.trim()}
      style={{ background: spineColor }}
    >
      {year && <div className="asp-mono" style={{ fontSize: '0.75rem', opacity: 0.8 }}>{year}</div>}
      <div className="asp-display" style={{ fontSize: '1.125rem', lineHeight: 1.15 }}>{title}</div>
      <div style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', gap: 8 }}>
        <span style={{ fontSize: '0.75rem', opacity: 0.86, lineHeight: 1.2 }}>{author ?? ''}</span>
        <span
          aria-hidden="true"
          style={{ width: 18, height: 18, borderRadius: '50%', background: accentColor, flexShrink: 0 }}
        />
      </div>
    </div>
  );
}

export interface BookSpineArtifactProps {
  title: string;
  year?: string;
  spineColor: string;
  accentColor?: string;
  className?: string;
}

export function BookSpineArtifact({
  title,
  year,
  spineColor,
  accentColor = 'var(--earth-ochre)',
  className = '',
}: BookSpineArtifactProps) {
  return (
    <div
      className={`asp-book-spine ${className}`.trim()}
      style={{ background: spineColor }}
    >
      {year && <span className="asp-mono" style={{ fontSize: '0.75rem', opacity: 0.8 }}>{year}</span>}
      <span className="asp-book-spine-title">{title}</span>
      <span
        aria-hidden="true"
        style={{ width: 14, height: 14, borderRadius: '50%', background: accentColor, flexShrink: 0 }}
      />
    </div>
  );
}

export interface VinylSleeveArtifactProps {
  title: string;
  subtitle?: string;
  cover?: ReactNode;
  sleeveBg?: string;
  sleeveInk?: string;
  labelColor?: string;
  showDisc?: boolean;
  className?: string;
}

export function VinylSleeveArtifact({
  title,
  subtitle,
  cover,
  sleeveBg = 'var(--p-300)',
  sleeveInk = 'var(--p-300-ink)',
  labelColor = 'var(--s-700)',
  showDisc = true,
  className = '',
}: VinylSleeveArtifactProps) {
  return (
    <div className={`asp-vinyl-artifact ${className}`.trim()}>
      <div
        className="asp-vinyl-sleeve"
        style={{ background: sleeveBg, color: sleeveInk }}
      >
        {cover ? (
          cover
        ) : (
          <>
            <span className="asp-mono" style={{ fontSize: '0.75rem', opacity: 0.78 }}>LP · 33 RPM</span>
            <div className="asp-display" style={{ fontSize: '1rem', lineHeight: 1.15 }}>{title}</div>
            {subtitle && <span style={{ fontSize: '0.75rem', opacity: 0.82 }}>{subtitle}</span>}
          </>
        )}
      </div>
      {showDisc && (
        <svg className="asp-vinyl-disc" viewBox="0 0 180 180" aria-hidden="true">
          <circle cx="90" cy="90" r="86" fill="#151513" />
          <circle cx="90" cy="90" r="76" fill="none" stroke="rgba(255,255,255,0.09)" strokeWidth="1" />
          <circle cx="90" cy="90" r="64" fill="none" stroke="rgba(255,255,255,0.09)" strokeWidth="1" />
          <circle cx="90" cy="90" r="52" fill="none" stroke="rgba(255,255,255,0.09)" strokeWidth="1" />
          <circle cx="90" cy="90" r="30" fill={labelColor} />
          <circle cx="90" cy="90" r="6" fill="var(--sys-ground)" />
        </svg>
      )}
    </div>
  );
}
