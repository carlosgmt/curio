'use client';

import {
  useEffect,
  useId,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type ReactNode,
} from 'react';
import type { AspectGlyphName } from '../core-math/index';
import { initMenuKeyboard } from '../ui/index';

function safeUrl(raw?: string): string | undefined {
  if (!raw) return undefined;
  const trimmed = raw.trim();
  if (/^(\/(?!\/)|\.\/|\.\.\/|\?|#)/.test(trimmed)) return trimmed;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') return trimmed;
  } catch {
    return undefined;
  }
  return undefined;
}
import { AspectGlyph } from './AspectGlyph';

export type ButtonVariant = 'default' | 'primary' | 'secondary' | 'tonal' | 'ghost';

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  icon?: AspectGlyphName;
}

export function Button({
  variant = 'default',
  icon,
  className = '',
  children,
  type = 'button',
  ...rest
}: ButtonProps) {
  const variantCls = variant === 'default' ? '' : `asp-btn-${variant}`;
  return (
    <button type={type} className={`asp-btn ${variantCls} ${className}`.trim()} {...rest}>
      {icon && <AspectGlyph name={icon} size={16} />}
      {children}
    </button>
  );
}

export interface SplitButtonProps {
  label: string;
  onPrimaryClick: () => void;
  items: ReadonlyArray<{ id: string; label: string; icon?: AspectGlyphName; onSelect: () => void }>;
}

export function SplitButton({ label, onPrimaryClick, items }: SplitButtonProps) {
  const [open, setOpen] = useState(false);
  const menuId = useId();
  const wrapRef = useRef<HTMLDivElement>(null);
  const chevronRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open || !menuRef.current) return;
    const firstItem = menuRef.current.querySelector<HTMLButtonElement>('[role="menuitem"]');
    firstItem?.focus();

    const cleanupKeyboard = initMenuKeyboard(menuRef.current, () => {
      setOpen(false);
      chevronRef.current?.focus();
    });
    const handleOutsidePointer = (ev: PointerEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(ev.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('pointerdown', handleOutsidePointer);
    return () => {
      cleanupKeyboard();
      document.removeEventListener('pointerdown', handleOutsidePointer);
    };
  }, [open]);

  return (
    <div ref={wrapRef} className="asp-split-btn">
      <button type="button" className="asp-split-main" onClick={onPrimaryClick}>
        {label}
      </button>
      <button
        ref={chevronRef}
        type="button"
        className="asp-split-chevron"
        aria-expanded={open}
        aria-haspopup="menu"
        aria-controls={menuId}
        aria-label={`${label} options`}
        onClick={() => setOpen((v) => !v)}
      >
        <AspectGlyph name="chevron-down" size={14} />
      </button>
      {open && (
        <div ref={menuRef} id={menuId} className="asp-menu" role="menu">
          {items.map((item) => (
            <button
              key={item.id}
              type="button"
              role="menuitem"
              className="asp-menu-item"
              onClick={() => {
                setOpen(false);
                item.onSelect();
                chevronRef.current?.focus();
              }}
            >
              {item.icon && <AspectGlyph name={item.icon} size={16} />}
              <span>{item.label}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export interface ConnectedOption {
  id: string;
  label: string;
}

export interface ConnectedGroupProps {
  options: readonly ConnectedOption[];
  value: string;
  onChange: (id: string) => void;
  role?: 'group' | 'tablist';
  ariaLabel?: string;
}

export function ConnectedGroup({
  options,
  value,
  onChange,
  role = 'group',
  ariaLabel,
}: ConnectedGroupProps) {
  const grpRef = useRef<HTMLDivElement>(null);
  const count = options.length;
  const basePad = 14;
  const expandDelta = 6;
  const neighborComp = count > 1 ? expandDelta / (count - 1) : 0;

  useEffect(() => {
    const el = grpRef.current;
    if (!el || options.length === 0) return;
    const handleKeyDown = (ev: KeyboardEvent) => {
      const btns = Array.from(el.querySelectorAll<HTMLButtonElement>('.asp-connected-btn'));
      const current = (ev.target as HTMLElement | null)?.closest<HTMLButtonElement>('.asp-connected-btn');
      if (!current || !el.contains(current)) return;
      const idx = btns.indexOf(current);
      if (idx < 0) return;
      let nextIdx = -1;
      if (ev.key === 'ArrowRight') nextIdx = (idx + 1) % btns.length;
      else if (ev.key === 'ArrowLeft') nextIdx = (idx - 1 + btns.length) % btns.length;
      else if (ev.key === 'Home') nextIdx = 0;
      else if (ev.key === 'End') nextIdx = btns.length - 1;
      if (nextIdx >= 0) {
        ev.preventDefault();
        btns[nextIdx]?.focus();
        const opt = options[nextIdx];
        if (opt) onChange(opt.id);
      }
    };
    el.addEventListener('keydown', handleKeyDown);
    return () => el.removeEventListener('keydown', handleKeyDown);
  }, [options, onChange]);

  return (
    <div ref={grpRef} className="asp-connected-group" role={role} aria-label={ariaLabel}>
      {options.map((opt) => {
        const active = opt.id === value;
        const padX = count > 1 ? (active ? basePad + expandDelta : basePad - neighborComp) : basePad;
        return (
          <button
            key={opt.id}
            type="button"
            role={role === 'tablist' ? 'tab' : undefined}
            aria-selected={role === 'tablist' ? active : undefined}
            aria-pressed={role === 'group' ? active : undefined}
            tabIndex={role === 'tablist' ? (active ? 0 : -1) : 0}
            className={`asp-connected-btn ${active ? 'active' : ''}`.trim()}
            style={{ ['--asp-pad-x' as string]: `${padX.toFixed(2)}px` }}
            onClick={() => onChange(opt.id)}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}

export interface ChipProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  active?: boolean;
  dotColor?: string;
  count?: number;
}

export function Chip({
  active = false,
  dotColor,
  count,
  children,
  className = '',
  type = 'button',
  ...rest
}: ChipProps) {
  return (
    <button
      type={type}
      aria-pressed={active}
      className={`asp-chip ${active ? 'active' : ''} ${className}`.trim()}
      {...rest}
    >
      {dotColor && (
        <span
          aria-hidden="true"
          style={{
            width: 8,
            height: 8,
            borderRadius: '50%',
            backgroundColor: dotColor,
            display: 'inline-block',
          }}
        />
      )}
      <span>{children}</span>
      {count !== undefined && (
        <span className="asp-mono" style={{ opacity: 0.72, fontSize: 12 }}>
          {count}
        </span>
      )}
    </button>
  );
}

export interface MenuProps {
  items: ReadonlyArray<{ id: string; label: string; icon?: AspectGlyphName; onSelect: () => void }>;
  staticLayout?: boolean;
}

export function Menu({ items, staticLayout = false }: MenuProps) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!ref.current) return;
    return initMenuKeyboard(ref.current);
  }, []);
  return (
    <div
      ref={ref}
      role="menu"
      className={staticLayout ? 'asp-menu asp-menu-static' : 'asp-menu'}
    >
      {items.map((item) => (
        <button
          key={item.id}
          type="button"
          role="menuitem"
          className="asp-menu-item"
          onClick={item.onSelect}
        >
          {item.icon && <AspectGlyph name={item.icon} size={16} />}
          <span>{item.label}</span>
        </button>
      ))}
    </div>
  );
}

export interface OmniboxProps {
  value: string;
  onChange: (next: string) => void;
  placeholder?: string;
  ariaLabel?: string;
  rightSlot?: ReactNode;
}

export function Omnibox({
  value,
  onChange,
  placeholder = 'Search memories, ledger, or cellar...',
  ariaLabel = 'Search',
  rightSlot,
}: OmniboxProps) {
  return (
    <label className="asp-omnibox">
      <AspectGlyph name="search" size={18} />
      <input
        type="search"
        value={value}
        placeholder={placeholder}
        aria-label={ariaLabel}
        onChange={(e) => onChange(e.target.value)}
      />
      {rightSlot}
    </label>
  );
}

export interface FloatingNavProps {
  items: ReadonlyArray<{ id: string; label: string; icon: AspectGlyphName }>;
  activeId: string;
  onSelect: (id: string) => void;
  dock?: boolean;
  className?: string;
}

export function FloatingNav({
  items,
  activeId,
  onSelect,
  dock = false,
  className = '',
}: FloatingNavProps) {
  return (
    <nav
      className={`asp-floating-nav ${dock ? 'asp-floating-nav--dock' : ''} ${className}`.trim()}
      aria-label="Primary navigation"
    >
      {items.map((item) => {
        const active = item.id === activeId;
        return (
          <button
            key={item.id}
            type="button"
            aria-current={active ? 'page' : undefined}
            className={`asp-nav-item ${active ? 'active' : ''}`.trim()}
            onClick={() => onSelect(item.id)}
          >
            <AspectGlyph name={item.icon} size={18} />
            <span>{item.label}</span>
          </button>
        );
      })}
    </nav>
  );
}

export interface JoinedActionBarProps {
  primaryLabel: string;
  onPrimary: () => void;
  variant?: 'primary' | 'secondary' | 'tonal';
  icon?: AspectGlyphName;
  trailingCaret?: boolean;
  onCaretClick?: () => void;
  caretAriaLabel?: string;
}

export function JoinedActionBar({
  primaryLabel,
  onPrimary,
  variant = 'primary',
  icon,
  trailingCaret = false,
  onCaretClick,
  caretAriaLabel = 'More options',
}: JoinedActionBarProps) {
  const palette =
    variant === 'secondary'
      ? { bg: 'var(--s-700)', ink: 'var(--s-700-ink)' }
      : variant === 'tonal'
        ? { bg: 'var(--p-100-wash)', ink: 'var(--p-100-ink)' }
        : { bg: 'var(--p-900)', ink: 'var(--p-900-ink)' };

  return (
    <div className="asp-btn-joined">
      <button
        type="button"
        className="asp-btn-joined-primary"
        style={{ background: palette.bg, color: palette.ink }}
        onClick={onPrimary}
      >
        {icon && <AspectGlyph name={icon} size={16} />}
        <span>{primaryLabel}</span>
      </button>
      {trailingCaret && (
        <button
          type="button"
          className="asp-btn-joined-caret"
          style={{ background: palette.bg, color: palette.ink }}
          aria-label={caretAriaLabel}
          onClick={onCaretClick ?? onPrimary}
        >
          <AspectGlyph name="chevron-down" size={14} />
        </button>
      )}
    </div>
  );
}

export interface BreadcrumbItem {
  id: string;
  label: string;
  href?: string;
  onClick?: () => void;
}

export interface BreadcrumbsProps {
  items: readonly BreadcrumbItem[];
  className?: string;
  ariaLabel?: string;
}

export function Breadcrumbs({
  items,
  className = '',
  ariaLabel = 'Breadcrumb',
}: BreadcrumbsProps) {
  return (
    <nav aria-label={ariaLabel} className={`asp-breadcrumbs ${className}`.trim()}>
      <ol>
        {items.map((item, idx) => {
          const isLast = idx === items.length - 1;
          return (
            <li key={item.id}>
              {isLast ? (
                <span className="asp-breadcrumb-current" aria-current="page">
                  {item.label}
                </span>
              ) : item.href && safeUrl(item.href) ? (
                <a className="asp-breadcrumb-link" href={safeUrl(item.href)} onClick={item.onClick}>
                  {item.label}
                </a>
              ) : (
                <button type="button" className="asp-breadcrumb-link" onClick={item.onClick}>
                  {item.label}
                </button>
              )}
              {!isLast && (
                <span className="asp-breadcrumb-sep" aria-hidden="true">
                  <AspectGlyph name="chevron-right" size={12} />
                </span>
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

export interface PaginationProps {
  page: number;
  totalPages: number;
  onChange: (nextPage: number) => void;
  ariaLabel?: string;
  className?: string;
}

export function Pagination({
  page,
  totalPages,
  onChange,
  ariaLabel = 'Pagination',
  className = '',
}: PaginationProps) {
  const safeTotal = Math.max(1, totalPages);
  const current = Math.min(safeTotal, Math.max(1, page));

  const tokens: Array<number | 'ellipsis'> = [];
  if (safeTotal <= 7) {
    for (let i = 1; i <= safeTotal; i++) tokens.push(i);
  } else {
    tokens.push(1);
    const start = Math.max(2, current - 1);
    const end = Math.min(safeTotal - 1, current + 1);
    if (start > 2) tokens.push('ellipsis');
    for (let i = start; i <= end; i++) tokens.push(i);
    if (end < safeTotal - 1) tokens.push('ellipsis');
    tokens.push(safeTotal);
  }

  return (
    <nav aria-label={ariaLabel} className={`asp-pagination ${className}`.trim()}>
      <button
        type="button"
        className="asp-page-btn"
        aria-label="Previous page"
        disabled={current <= 1}
        onClick={() => onChange(current - 1)}
      >
        <AspectGlyph name="chevron-left" size={14} />
      </button>
      {tokens.map((tok, idx) =>
        tok === 'ellipsis' ? (
          <span key={`e-${idx}`} className="asp-page-ellipsis" aria-hidden="true">
            …
          </span>
        ) : (
          <button
            key={tok}
            type="button"
            className="asp-page-btn"
            aria-label={`Page ${tok}`}
            aria-current={tok === current ? 'page' : undefined}
            onClick={() => onChange(tok)}
          >
            {tok}
          </button>
        )
      )}
      <button
        type="button"
        className="asp-page-btn"
        aria-label="Next page"
        disabled={current >= safeTotal}
        onClick={() => onChange(current + 1)}
      >
        <AspectGlyph name="chevron-right" size={14} />
      </button>
    </nav>
  );
}
