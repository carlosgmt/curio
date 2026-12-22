'use client';

import { useId, useRef, useState, type ReactNode } from 'react';

export interface QuotaMetrics {
  ratio: number;
  pct: number;
  state: 'ok' | 'warn' | 'err';
}

export function computeQuotaMetrics(
  value: number,
  max: number,
  warnAt = 0.8,
  errAt = 0.95
): QuotaMetrics {
  if (!Number.isFinite(max) || max <= 0) {
    return { ratio: 0, pct: 0, state: 'ok' };
  }
  const safeVal = Number.isFinite(value) ? value : 0;
  const ratio = Math.min(1, Math.max(0, safeVal / max));
  const pct = Math.round(ratio * 100);
  const state: 'ok' | 'warn' | 'err' =
    ratio >= errAt ? 'err' : ratio >= warnAt ? 'warn' : 'ok';
  return { ratio, pct, state };
}

export interface CalendarCell {
  iso: string;
  day: number;
  inMonth: boolean;
}

function formatIsoDate(year: number, monthIndex: number, day: number): string {
  const dt = new Date(Date.UTC(year, monthIndex, day));
  const y = dt.getUTCFullYear();
  const m = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const d = String(dt.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function buildCalendarMonthGrid(
  year: number,
  month: number,
  weekStartsOn: 0 | 1 = 1
): CalendarCell[] {
  const monthIdx = month - 1;
  const firstDow = new Date(Date.UTC(year, monthIdx, 1)).getUTCDay();
  const leadOffset = (firstDow - weekStartsOn + 7) % 7;
  const daysInMonth = new Date(Date.UTC(year, monthIdx + 1, 0)).getUTCDate();
  const cells: CalendarCell[] = [];

  for (let i = 0; i < 42; i++) {
    const dayNum = i - leadOffset + 1;
    const inMonth = dayNum >= 1 && dayNum <= daysInMonth;
    const dt = new Date(Date.UTC(year, monthIdx, dayNum));
    cells.push({
      iso: formatIsoDate(year, monthIdx, dayNum),
      day: dt.getUTCDate(),
      inMonth,
    });
  }
  return cells;
}

export type KpiTone = 'low' | 'tint' | 'pigment' | 'dark';

export interface KpiTileProps {
  label: string;
  value: string | number;
  subtitle?: string;
  delta?: string;
  deltaDir?: 'up' | 'down' | 'flat';
  tone?: KpiTone;
  className?: string;
}

export function KpiTile({
  label,
  value,
  subtitle,
  delta,
  deltaDir = 'flat',
  tone = 'low',
  className = '',
}: KpiTileProps) {
  const toneClass = tone === 'low' ? '' : ` asp-kpi--${tone}`;
  const deltaClass =
    deltaDir === 'up'
      ? ' asp-kpi-delta--up'
      : deltaDir === 'down'
        ? ' asp-kpi-delta--down'
        : '';

  return (
    <div className={`asp-kpi${toneClass}${className ? ` ${className}` : ''}`}>
      <span className="asp-kpi-label">{label}</span>
      <span className="asp-kpi-value">{value}</span>
      {(subtitle || delta) && (
        <div className="asp-kpi-meta">
          <span>{subtitle ?? ''}</span>
          {delta && <span className={`asp-kpi-delta${deltaClass}`}>{delta}</span>}
        </div>
      )}
    </div>
  );
}

export interface MetricStripProps {
  items: readonly KpiTileProps[];
  className?: string;
}

export function MetricStrip({ items, className = '' }: MetricStripProps) {
  return (
    <div className={`asp-kpi-strip${className ? ` ${className}` : ''}`}>
      {items.map((item, idx) => (
        <KpiTile key={`${item.label}-${idx}`} {...item} />
      ))}
    </div>
  );
}

export type StatusPillTone = 'ok' | 'warn' | 'err' | 'info' | 'neutral';

export interface StatusPillProps {
  tone?: StatusPillTone;
  dot?: boolean;
  children: ReactNode;
  className?: string;
}

export function StatusPill({
  tone = 'neutral',
  dot = true,
  children,
  className = '',
}: StatusPillProps) {
  return (
    <span className={`asp-pill asp-pill--${tone}${className ? ` ${className}` : ''}`}>
      {dot && <span className="asp-pill-dot" aria-hidden="true" />}
      <span>{children}</span>
    </span>
  );
}

export interface QuotaBarProps {
  label: string;
  value: number;
  max: number;
  valueLabel?: string;
  footLeft?: string;
  footRight?: string;
  warnAt?: number;
  errAt?: number;
  className?: string;
}

export function QuotaBar({
  label,
  value,
  max,
  valueLabel,
  footLeft,
  footRight,
  warnAt = 0.8,
  errAt = 0.95,
  className = '',
}: QuotaBarProps) {
  const { pct, state } = computeQuotaMetrics(value, max, warnAt, errAt);
  const fillMod = state === 'err' ? ' asp-meter-fill--err' : state === 'warn' ? ' asp-meter-fill--warn' : '';
  return (
    <div className={`asp-meter${className ? ` ${className}` : ''}`}>
      <div className="asp-meter-head">
        <span className="asp-meter-label">{label}</span>
        <span className="asp-meter-value">{valueLabel ?? `${pct}%`}</span>
      </div>
      <div
        className="asp-meter-track"
        role="progressbar"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={max}
        aria-valuenow={Math.min(max, Math.max(0, value))}
      >
        <div className={`asp-meter-fill${fillMod}`} style={{ width: `${pct}%` }} />
      </div>
      {(footLeft || footRight) && (
        <div className="asp-meter-foot">
          <span>{footLeft ?? ''}</span>
          <span>{footRight ?? ''}</span>
        </div>
      )}
    </div>
  );
}

export interface LogLine {
  text: string;
  level?: 'info' | 'ok' | 'warn' | 'err';
}

export interface LogPaneProps {
  title?: string;
  meta?: string;
  lines: readonly (string | LogLine)[];
  emptyText?: string;
  className?: string;
}

export function LogPane({
  title,
  meta,
  lines,
  emptyText = 'No log entries.',
  className = '',
}: LogPaneProps) {
  return (
    <div className={`asp-log${className ? ` ${className}` : ''}`}>
      {(title || meta) && (
        <div className="asp-log-head">
          <span>{title ?? ''}</span>
          {meta && <span className="asp-mono">{meta}</span>}
        </div>
      )}
      <pre className="asp-log-body">
        {lines.length === 0 ? (
          <span className="asp-log-line asp-muted">{emptyText}</span>
        ) : (
          lines.map((entry, idx) => {
            const line = typeof entry === 'string' ? { text: entry, level: 'info' as const } : entry;
            const mod =
              line.level === 'err'
                ? ' asp-log-line--err'
                : line.level === 'warn'
                  ? ' asp-log-line--warn'
                  : line.level === 'ok'
                    ? ' asp-log-line--ok'
                    : '';
            return (
              <span key={idx} className={`asp-log-line${mod}`}>
                {line.text}
                {'\n'}
              </span>
            );
          })
        )}
      </pre>
    </div>
  );
}

const WEEKDAYS_MON = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] as const;
const WEEKDAYS_SUN = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;
const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
] as const;

export interface CalendarGridProps {
  year: number;
  month: number; // 1..12
  selected?: string | null; // YYYY-MM-DD
  rangeStart?: string | null;
  rangeEnd?: string | null;
  todayIso?: string | null;
  markedDates?: ReadonlySet<string> | readonly string[];
  weekStartsOn?: 0 | 1;
  onSelectDate?: (iso: string) => void;
  onPrevMonth?: () => void;
  onNextMonth?: () => void;
  className?: string;
}

export function CalendarGrid({
  year,
  month,
  selected = null,
  rangeStart = null,
  rangeEnd = null,
  todayIso = null,
  markedDates,
  weekStartsOn = 1,
  onSelectDate,
  onPrevMonth,
  onNextMonth,
  className = '',
}: CalendarGridProps) {
  const cells = buildCalendarMonthGrid(year, month, weekStartsOn);
  const weekdays = weekStartsOn === 1 ? WEEKDAYS_MON : WEEKDAYS_SUN;
  const markedSet =
    markedDates instanceof Set ? markedDates : new Set(markedDates ?? []);
  const lo = rangeStart && rangeEnd && rangeStart > rangeEnd ? rangeEnd : rangeStart;
  const hi = rangeStart && rangeEnd && rangeStart > rangeEnd ? rangeStart : rangeEnd;

  return (
    <div className={`asp-cal${className ? ` ${className}` : ''}`}>
      <div className="asp-cal-head">
        <span className="asp-cal-title">
          {MONTH_NAMES[(month - 1 + 12) % 12]} {year}
        </span>
        {(onPrevMonth || onNextMonth) && (
          <div style={{ display: 'inline-flex', gap: 6 }}>
            <button
              type="button"
              className="asp-btn asp-btn-ghost"
              onClick={onPrevMonth}
              aria-label="Previous month"
            >
              ←
            </button>
            <button
              type="button"
              className="asp-btn asp-btn-ghost"
              onClick={onNextMonth}
              aria-label="Next month"
            >
              →
            </button>
          </div>
        )}
      </div>
      <div className="asp-cal-weekdays" aria-hidden="true">
        {weekdays.map((wd) => (
          <span key={wd}>{wd}</span>
        ))}
      </div>
      <div className="asp-cal-grid" role="grid" aria-label={`${MONTH_NAMES[(month - 1 + 12) % 12]} ${year}`}>
        {cells.map((cell) => {
          const isSelected = cell.iso === selected || cell.iso === lo || cell.iso === hi;
          const inRange = Boolean(lo && hi && cell.iso > lo && cell.iso < hi);
          const isToday = cell.iso === todayIso;
          const hasMark = markedSet.has(cell.iso);
          const cls = [
            'asp-cal-day',
            !cell.inMonth ? 'asp-cal-day--muted' : '',
            isToday ? 'asp-cal-day--today' : '',
            inRange ? 'asp-cal-day--in-range' : '',
            isSelected ? 'asp-cal-day--selected' : '',
          ]
            .filter(Boolean)
            .join(' ');
          return (
            <button
              key={cell.iso}
              type="button"
              className={cls}
              aria-label={cell.iso}
              aria-pressed={isSelected}
              onClick={() => onSelectDate?.(cell.iso)}
            >
              <span>{cell.day}</span>
              {hasMark && <span className="asp-cal-day-dot" aria-hidden="true" />}
            </button>
          );
        })}
      </div>
    </div>
  );
}

export interface DateRangePickerProps {
  year: number;
  month: number;
  start: string | null;
  end: string | null;
  onChange: (next: { start: string | null; end: string | null }) => void;
  onPrevMonth?: () => void;
  onNextMonth?: () => void;
  todayIso?: string | null;
  className?: string;
}

export function DateRangePicker({
  year,
  month,
  start,
  end,
  onChange,
  onPrevMonth,
  onNextMonth,
  todayIso = null,
  className = '',
}: DateRangePickerProps) {
  function handlePick(iso: string) {
    if (!start || (start && end)) {
      onChange({ start: iso, end: null });
      return;
    }
    if (iso < start) {
      onChange({ start: iso, end: start });
    } else {
      onChange({ start, end: iso });
    }
  }

  return (
    <div className={`asp-date-range${className ? ` ${className}` : ''}`}>
      <div className="asp-mono" style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12 }}>
        <span>{start ?? 'Start date'}</span>
        <span>→</span>
        <span>{end ?? 'End date'}</span>
      </div>
      <CalendarGrid
        year={year}
        month={month}
        rangeStart={start}
        rangeEnd={end}
        todayIso={todayIso}
        onSelectDate={handlePick}
        onPrevMonth={onPrevMonth}
        onNextMonth={onNextMonth}
      />
    </div>
  );
}

export interface DropzoneProps {
  title?: string;
  hint?: string;
  accept?: string;
  multiple?: boolean;
  files?: readonly string[];
  onFiles?: (files: File[]) => void;
  className?: string;
}

export function Dropzone({
  title = 'Drop files here or click to browse',
  hint = 'CSV, PDF, PNG, or JSON',
  accept,
  multiple = true,
  files = [],
  onFiles,
  className = '',
}: DropzoneProps) {
  const inputId = useId();
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [active, setActive] = useState(false);

  return (
    <div
      role="button"
      tabIndex={0}
      aria-controls={inputId}
      className={`asp-dropzone${active ? ' asp-dropzone--active' : ''}${className ? ` ${className}` : ''}`}
      onClick={() => inputRef.current?.click()}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          inputRef.current?.click();
        }
      }}
      onDragOver={(e) => {
        e.preventDefault();
        setActive(true);
      }}
      onDragLeave={() => setActive(false)}
      onDrop={(e) => {
        e.preventDefault();
        setActive(false);
        const dropped = Array.from(e.dataTransfer.files);
        if (dropped.length > 0) onFiles?.(dropped);
      }}
    >
      <input
        id={inputId}
        ref={inputRef}
        type="file"
        accept={accept}
        multiple={multiple}
        style={{ display: 'none' }}
        onChange={(e) => {
          const picked = Array.from(e.target.files ?? []);
          if (picked.length > 0) onFiles?.(picked);
        }}
      />
      <span className="asp-dropzone-title">{title}</span>
      <span className="asp-dropzone-hint">{hint}</span>
      {files.length > 0 && (
        <div className="asp-dropzone-files">
          {files.map((name, idx) => (
            <StatusPill key={`${name}-${idx}`} tone="info" dot={false}>
              {name}
            </StatusPill>
          ))}
        </div>
      )}
    </div>
  );
}

export interface SkeletonProps {
  width?: string | number;
  height?: string | number;
  variant?: 'rect' | 'circle' | 'pebble';
  className?: string;
}

export function Skeleton({
  width = '100%',
  height = 16,
  variant = 'rect',
  className = '',
}: SkeletonProps) {
  const mod =
    variant === 'circle'
      ? ' asp-skeleton--circle'
      : variant === 'pebble'
        ? ' asp-skeleton--pebble'
        : '';
  return (
    <span
      className={`asp-skeleton${mod}${className ? ` ${className}` : ''}`}
      style={{ width, height }}
      aria-hidden="true"
    />
  );
}
