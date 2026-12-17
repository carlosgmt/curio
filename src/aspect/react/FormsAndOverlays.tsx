'use client';

import {
  createContext,
  useContext,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type InputHTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
} from 'react';
import { HARMONY_CONFIG, compileTheme, type HarmonyMode } from '../core-math/index';
import { AspectGlyph } from './AspectGlyph';
import { useAspectTheme, type AspectPolarityMode } from './AspectProvider';
import { Button, ConnectedGroup } from './Controls';

interface FieldContextValue {
  hintId?: string;
  invalid?: boolean;
}

const FieldContext = createContext<FieldContextValue>({});

export function Field({
  label,
  htmlFor,
  hint,
  hintId,
  status,
  children,
}: {
  label: string;
  htmlFor: string;
  hint?: string;
  hintId?: string;
  status?: 'error' | 'success' | 'neutral';
  children: ReactNode;
}) {
  const autoHintId = useId();
  const resolvedHintId = hintId ?? autoHintId;
  const hintCls =
    status === 'error'
      ? 'asp-hint asp-hint-error'
      : status === 'success'
        ? 'asp-hint asp-hint-success'
        : 'asp-hint';
  const prefix = status === 'error' ? '▲ ' : status === 'success' ? '✓ ' : '';
  return (
    <FieldContext.Provider
      value={{
        hintId: hint ? resolvedHintId : undefined,
        invalid: status === 'error',
      }}
    >
      <div className="asp-field">
        <label className="asp-label" htmlFor={htmlFor}>
          {label}
        </label>
        {children}
        {hint && (
          <div
            id={resolvedHintId}
            className={hintCls}
            role={status === 'error' ? 'alert' : undefined}
          >
            {prefix}
            {hint}
          </div>
        )}
      </div>
    </FieldContext.Provider>
  );
}

export function Input({
  valid,
  invalid,
  describedBy,
  className = '',
  ...rest
}: InputHTMLAttributes<HTMLInputElement> & {
  valid?: boolean;
  invalid?: boolean;
  describedBy?: string;
}) {
  const fieldCtx = useContext(FieldContext);
  const resolvedInvalid = invalid ?? fieldCtx.invalid;
  const resolvedDescribedBy = describedBy ?? rest['aria-describedby'] ?? fieldCtx.hintId;
  return (
    <input
      className={`asp-input ${className}`.trim()}
      data-valid={valid ? 'true' : undefined}
      aria-invalid={resolvedInvalid ? 'true' : undefined}
      aria-describedby={resolvedDescribedBy}
      {...rest}
    />
  );
}

export function Textarea({
  invalid,
  describedBy,
  className = '',
  ...rest
}: TextareaHTMLAttributes<HTMLTextAreaElement> & {
  invalid?: boolean;
  describedBy?: string;
}) {
  const fieldCtx = useContext(FieldContext);
  const resolvedInvalid = invalid ?? fieldCtx.invalid;
  const resolvedDescribedBy = describedBy ?? rest['aria-describedby'] ?? fieldCtx.hintId;
  return (
    <textarea
      className={`asp-textarea ${className}`.trim()}
      aria-invalid={resolvedInvalid ? 'true' : undefined}
      aria-describedby={resolvedDescribedBy}
      {...rest}
    />
  );
}

export function Select({ className = '', children, ...rest }: SelectHTMLAttributes<HTMLSelectElement>) {
  const fieldCtx = useContext(FieldContext);
  return (
    <select
      className={`asp-select ${className}`.trim()}
      aria-invalid={rest['aria-invalid'] ?? (fieldCtx.invalid ? 'true' : undefined)}
      aria-describedby={rest['aria-describedby'] ?? fieldCtx.hintId}
      {...rest}
    >
      {children}
    </select>
  );
}

export function Slider({
  id,
  label,
  value,
  min = 0,
  max = 100,
  step = 1,
  formatValue = (v) => String(v),
  onChange,
  className = '',
}: {
  id?: string;
  label: string;
  value: number;
  min?: number;
  max?: number;
  step?: number;
  formatValue?: (v: number) => string;
  onChange: (next: number) => void;
  className?: string;
}) {
  const autoId = useId();
  const inputId = id ?? autoId;
  return (
    <div className={`asp-field ${className}`.trim()}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 10 }}>
        <label className="asp-label" htmlFor={inputId}>
          {label}
        </label>
        <span className="asp-mono asp-tnum asp-muted" style={{ fontSize: 12 }}>
          {formatValue(value)}
        </span>
      </div>
      <input
        id={inputId}
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        className="asp-range"
        onChange={(e) => onChange(Number(e.target.value))}
      />
    </div>
  );
}

export function Checkbox({
  checked,
  onChange,
  label,
  disabled = false,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  label: string;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={checked}
      disabled={disabled}
      className="asp-checkbox"
      onClick={() => onChange(!checked)}
    >
      <span className="asp-checkbox-box" aria-hidden="true">
        {checked && <AspectGlyph name="check" size={14} />}
      </span>
      <span>{label}</span>
    </button>
  );
}

export function Switch({
  checked,
  onChange,
  label,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  label: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      className="asp-switch"
      onClick={() => onChange(!checked)}
    >
      <span className="asp-switch-track" aria-hidden="true">
        <span className="asp-switch-thumb" />
      </span>
      <span>{label}</span>
    </button>
  );
}

export interface AspectSeedPreset {
  id: string;
  label: string;
  hex: string;
}

export const DEFAULT_ASPECT_SEED_PRESETS: readonly AspectSeedPreset[] = [
  { id: 'pine', label: 'Deep Pine', hex: '#1D3E2F' },
  { id: 'olive', label: 'Herbal Olive', hex: '#38503B' },
  { id: 'slate', label: 'Slate Navy', hex: '#2D4256' },
  { id: 'terra', label: 'Terracotta', hex: '#C55836' },
  { id: 'ochre', label: 'Archival Ochre', hex: '#C88E3E' },
  { id: 'indigo', label: 'Deep Indigo', hex: '#26345C' },
];

export interface AspectSettingsPanelProps {
  polarity: AspectPolarityMode;
  onPolarityChange: (next: AspectPolarityMode) => void;
  seedHex: string;
  onSeedChange: (hex: string) => void;
  harmony: HarmonyMode;
  onHarmonyChange: (next: HarmonyMode) => void;
  seedPresets?: readonly AspectSeedPreset[];
  pebbleScale?: number;
  onPebbleScaleChange?: (next: number) => void;
  photoScale?: number;
  onPhotoScaleChange?: (next: number) => void;
  className?: string;
}

const HARMONY_SHORT_LABEL: Record<HarmonyMode, { name: string; angle: string }> = {
  thermal: { name: 'Thermal', angle: '+145°' },
  complementary: { name: 'Complement', angle: '+188°' },
  split: { name: 'Split-Comp', angle: '±152°' },
  triadic: { name: 'Triadic', angle: '±115°' },
  analogous: { name: 'Analogous', angle: '±34°' },
};

export function AspectSettingsPanel({
  polarity,
  onPolarityChange,
  seedHex,
  onSeedChange,
  harmony,
  onHarmonyChange,
  seedPresets = DEFAULT_ASPECT_SEED_PRESETS,
  pebbleScale,
  onPebbleScaleChange,
  photoScale,
  onPhotoScaleChange,
  className = '',
}: AspectSettingsPanelProps) {
  const colorInputId = useId();
  const { resolvedPolarity } = useAspectTheme();
  const previewPol = polarity === 'auto' ? resolvedPolarity : polarity;

  const harmonyPreviews = useMemo(() => {
    const modes = Object.keys(HARMONY_CONFIG) as HarmonyMode[];
    return modes.map((mode) => {
      const compiled = compileTheme({ seedHex, polarity: previewPol, harmony: mode });
      const p700 = compiled.primary[1]?.hex ?? seedHex;
      const p300 = compiled.primary[3]?.hex ?? compiled.primaryWash.tintHex;
      const s700 = compiled.secondary[1]?.hex ?? p700;
      const t700 = compiled.tertiary?.[1]?.hex ?? p300;
      return {
        mode,
        ...HARMONY_SHORT_LABEL[mode],
        swatches: [p700, s700, t700] as const,
      };
    });
  }, [seedHex, previewPol]);

  return (
    <div className={`asp-settings-panel ${className}`.trim()}>
      <div className="asp-settings-row">
        <div style={{ fontWeight: 600, fontSize: '0.875rem' }}>Color Polarity</div>
        <div className="asp-muted" style={{ fontSize: '0.78125rem' }}>
          Auto follows system, or pin Warm Limestone (Light), Warm Basalt (Dark), or OLED Black (Neon).
        </div>
        <ConnectedGroup
          value={polarity}
          onChange={(id) => onPolarityChange(id as AspectPolarityMode)}
          ariaLabel="Aspect polarity"
          options={[
            { id: 'auto', label: 'Auto' },
            { id: 'light', label: 'Light' },
            { id: 'dark', label: 'Dark' },
            { id: 'neon', label: 'Neon' },
          ]}
        />
      </div>

      <div className="asp-settings-row">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
          <div style={{ fontWeight: 600, fontSize: '0.875rem' }}>Seed Pigment</div>
          <label htmlFor={colorInputId} className="asp-mono asp-muted" style={{ fontSize: 12, display: 'inline-flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
            <span>Custom</span>
            <input
              id={colorInputId}
              type="color"
              value={seedHex}
              onChange={(e) => onSeedChange(e.target.value.toUpperCase())}
              style={{ width: 28, height: 22, border: 'none', padding: 0, background: 'transparent', cursor: 'pointer' }}
            />
          </label>
        </div>
        <div className="asp-swatch-row" role="group" aria-label="Seed color presets">
          {seedPresets.map((preset) => {
            const active = preset.hex.toUpperCase() === seedHex.toUpperCase();
            return (
              <button
                key={preset.id}
                type="button"
                className="asp-swatch-btn"
                aria-pressed={active}
                onClick={() => onSeedChange(preset.hex)}
              >
                <span className="asp-swatch-dot" style={{ backgroundColor: preset.hex }} aria-hidden="true" />
                <span>{preset.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      <div className="asp-settings-row">
        <div style={{ fontWeight: 600, fontSize: '0.875rem' }}>Accent Harmony</div>
        <div className="asp-harmony-grid" role="radiogroup" aria-label="Accent harmony">
          {harmonyPreviews.map((hp) => {
            const active = hp.mode === harmony;
            return (
              <button
                key={hp.mode}
                type="button"
                role="radio"
                aria-checked={active}
                className="asp-harmony-card"
                onClick={() => onHarmonyChange(hp.mode)}
              >
                <div className="asp-harmony-swatches" aria-hidden="true">
                  {hp.swatches.map((hex, i) => (
                    <span key={i} className="asp-harmony-swatch" style={{ backgroundColor: hex }} />
                  ))}
                </div>
                <div className="asp-harmony-name">{hp.name}</div>
                <div className="asp-harmony-angle asp-mono">{hp.angle}</div>
              </button>
            );
          })}
        </div>
      </div>

      {pebbleScale !== undefined && onPebbleScaleChange && (
        <div className="asp-settings-row">
          <Slider
            label="Pebble Size"
            min={0.65}
            max={1.25}
            step={0.05}
            value={pebbleScale}
            formatValue={(v) => `${Math.round(v * 100)}%`}
            onChange={onPebbleScaleChange}
          />
        </div>
      )}

      {photoScale !== undefined && onPhotoScaleChange && (
        <div className="asp-settings-row">
          <Slider
            label="Cutout & Photo Scale"
            min={0.75}
            max={1.25}
            step={0.05}
            value={photoScale}
            formatValue={(v) => `${Math.round(v * 100)}%`}
            onChange={onPhotoScaleChange}
          />
        </div>
      )}
    </div>
  );
}

export function Dialog({
  open,
  title,
  onClose,
  children,
}: {
  open: boolean;
  title: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useEffect(() => {
    const dlg = ref.current;
    if (!dlg) return;
    if (open && !dlg.open) dlg.showModal();
    else if (!open && dlg.open) dlg.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      className="asp-dialog"
      aria-labelledby={titleId}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === ref.current) onClose();
      }}
    >
      <div style={{ padding: 20, display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
          <h3 id={titleId} className="asp-display" style={{ margin: 0, fontSize: '1.25rem' }}>
            {title}
          </h3>
          <Button icon="close" aria-label="Close dialog" onClick={onClose} />
        </div>
        {children}
      </div>
    </dialog>
  );
}

export function Toast({
  message,
  visible,
  tone = 'primary',
  actionLabel,
  onAction,
  onDismiss,
}: {
  message: string;
  visible: boolean;
  tone?: 'primary' | 'success' | 'error';
  actionLabel?: string;
  onAction?: () => void;
  onDismiss?: () => void;
}) {
  if (!visible) return null;
  const toneCls =
    tone === 'error'
      ? 'asp-toast--error'
      : tone === 'success'
        ? 'asp-toast--success'
        : 'asp-block-p900';
  return (
    <div className={`asp-toast ${toneCls} asp-mono`} role="status" aria-live="polite">
      <span>{message}</span>
      {actionLabel && onAction && (
        <button
          type="button"
          className="asp-btn asp-btn-ghost"
          style={{ padding: '2px 8px', color: 'inherit', fontSize: 12 }}
          onClick={onAction}
        >
          {actionLabel}
        </button>
      )}
      {onDismiss && (
        <button
          type="button"
          aria-label="Dismiss notification"
          className="asp-btn asp-btn-ghost"
          style={{ padding: '2px 4px', color: 'inherit' }}
          onClick={onDismiss}
        >
          <AspectGlyph name="close" size={14} />
        </button>
      )}
    </div>
  );
}

export function EmptyState({
  eyebrow,
  title,
  description,
  action,
}: {
  eyebrow?: string;
  title: string;
  description: string;
  action?: ReactNode;
}) {
  return (
    <div className="asp-state-box">
      {eyebrow && (
        <div className="asp-mono asp-muted" style={{ fontSize: 12, textTransform: 'uppercase' }}>
          {eyebrow}
        </div>
      )}
      <div className="asp-display" style={{ fontSize: 19 }}>
        {title}
      </div>
      <p className="asp-muted" style={{ fontSize: 12.5, margin: 0 }}>
        {description}
      </p>
      {action && <div style={{ marginTop: 4 }}>{action}</div>}
    </div>
  );
}

export interface AccordionItem {
  id: string;
  title: string;
  subtitle?: string;
  content: ReactNode;
  defaultOpen?: boolean;
}

export interface AccordionProps {
  items: readonly AccordionItem[];
  className?: string;
}

export function Accordion({ items, className = '' }: AccordionProps) {
  const [openMap, setOpenMap] = useState<Record<string, boolean>>(() => {
    const init: Record<string, boolean> = {};
    for (const item of items) {
      if (item.defaultOpen) init[item.id] = true;
    }
    return init;
  });

  return (
    <div className={`asp-accordion ${className}`.trim()}>
      {items.map((item) => {
        const isOpen = openMap[item.id] ?? Boolean(item.defaultOpen);
        return (
          <details
            key={item.id}
            className="asp-accordion-item"
            open={isOpen}
            onToggle={(e) => {
              const next = e.currentTarget.open;
              setOpenMap((prev) => (prev[item.id] === next ? prev : { ...prev, [item.id]: next }));
            }}
          >
            <summary className="asp-accordion-summary">
              <div>
                <div style={{ fontSize: '0.84375rem', fontWeight: 600 }}>{item.title}</div>
                {item.subtitle && (
                  <div className="asp-muted" style={{ fontSize: '0.75rem', marginTop: 2 }}>
                    {item.subtitle}
                  </div>
                )}
              </div>
              <span className="asp-accordion-chevron" aria-hidden="true">
                <AspectGlyph name="chevron-down" size={15} />
              </span>
            </summary>
            <div className="asp-accordion-body">{item.content}</div>
          </details>
        );
      })}
    </div>
  );
}

export type DrawerSide = 'right' | 'left' | 'bottom';

export interface DrawerProps {
  open: boolean;
  title: string;
  subtitle?: string;
  side?: DrawerSide;
  onClose: () => void;
  children: ReactNode;
}

export function Drawer({
  open,
  title,
  subtitle,
  side = 'right',
  onClose,
  children,
}: DrawerProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useEffect(() => {
    const dlg = ref.current;
    if (!dlg) return;
    if (open && !dlg.open) dlg.showModal();
    else if (!open && dlg.open) dlg.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      className={`asp-drawer asp-drawer-${side}`}
      aria-labelledby={titleId}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === ref.current) onClose();
      }}
    >
      <div className="asp-drawer-inner">
        <div className="asp-drawer-header">
          <div>
            <h3 id={titleId} className="asp-display" style={{ margin: 0, fontSize: '1.25rem' }}>
              {title}
            </h3>
            {subtitle && (
              <div className="asp-muted" style={{ fontSize: '0.75rem', marginTop: 2 }}>
                {subtitle}
              </div>
            )}
          </div>
          <Button icon="close" aria-label="Close drawer" onClick={onClose} />
        </div>
        <div className="asp-drawer-body">{children}</div>
      </div>
    </dialog>
  );
}
