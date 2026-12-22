'use client';

import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useState,
  type CSSProperties,
  type ReactNode,
} from 'react';
import {
  compileTheme,
  type CompiledTheme,
  type HarmonyMode,
  type Polarity,
} from '../core-math/index';
import { themeToCssVars } from '../tokens/index';

export type AspectPolarityMode = 'auto' | Polarity;

export interface AspectThemeContextValue {
  seedHex: string;
  polarity: AspectPolarityMode;
  resolvedPolarity: Polarity;
  harmony: HarmonyMode;
  theme: CompiledTheme;
}

const DEFAULT_THEME = compileTheme({ seedHex: '#1D3E2F', polarity: 'light', harmony: 'thermal' });

export const AspectThemeContext = createContext<AspectThemeContextValue>({
  seedHex: '#1D3E2F',
  polarity: 'light',
  resolvedPolarity: 'light',
  harmony: 'thermal',
  theme: DEFAULT_THEME,
});

export function useAspectTheme(): AspectThemeContextValue {
  return useContext(AspectThemeContext);
}

export interface AspectProviderProps {
  seedHex?: string;
  polarity?: AspectPolarityMode;
  harmony?: HarmonyMode;
  mountOnRoot?: boolean;
  serifSoft?: number;
  serifWght?: number;
  displayWght?: number;
  className?: string;
  children: ReactNode;
}

export function AspectProvider({
  seedHex = '#1D3E2F',
  polarity = 'light',
  harmony = 'thermal',
  mountOnRoot = true,
  serifSoft = 12,
  serifWght = 760,
  displayWght,
  className,
  children,
}: AspectProviderProps) {
  const [systemDark, setSystemDark] = useState<boolean>(() =>
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(prefers-color-scheme: dark)').matches
      : false
  );

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = (e: MediaQueryListEvent) => setSystemDark(e.matches);
    setSystemDark(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  const safeSeedHex = typeof seedHex === 'string' && /^#?([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(seedHex.trim())
    ? seedHex.trim()
    : '#1D3E2F';
  const safeHarmony: HarmonyMode =
    harmony === 'thermal' || harmony === 'complementary' || harmony === 'split' || harmony === 'triadic' || harmony === 'analogous'
      ? harmony
      : 'thermal';
  const resolvedPolarity: Polarity =
    polarity === 'light' || polarity === 'dark' || polarity === 'neon'
      ? polarity
      : systemDark
        ? 'dark'
        : 'light';
  const resolvedWght = displayWght ?? serifWght;

  const { theme, rawVars, cssVars } = useMemo((): {
    theme: CompiledTheme;
    rawVars: Record<string, string>;
    cssVars: CSSProperties;
  } => {
    const t = compileTheme({ seedHex: safeSeedHex, polarity: resolvedPolarity, harmony: safeHarmony });
    const vars = themeToCssVars(t, { serifSoft, serifWght: resolvedWght });
    return { theme: t, rawVars: vars, cssVars: vars as unknown as CSSProperties };
  }, [safeSeedHex, resolvedPolarity, safeHarmony, serifSoft, resolvedWght]);

  useEffect(() => {
    if (!mountOnRoot || typeof document === 'undefined') return;
    const root = document.documentElement;
    root.dataset.polarity = resolvedPolarity;
    root.style.colorScheme = resolvedPolarity === 'light' ? 'light' : 'dark';
    for (const [k, v] of Object.entries(rawVars)) {
      root.style.setProperty(k, v);
    }
  }, [mountOnRoot, resolvedPolarity, rawVars]);

  const ctxValue = useMemo<AspectThemeContextValue>(
    () => ({ seedHex, polarity, resolvedPolarity, harmony, theme }),
    [seedHex, polarity, resolvedPolarity, harmony, theme]
  );

  return (
    <AspectThemeContext.Provider value={ctxValue}>
      <div
        data-polarity={resolvedPolarity}
        className={className ? `asp-surface-ground ${className}` : 'asp-surface-ground'}
        style={cssVars}
      >
        {children}
      </div>
    </AspectThemeContext.Provider>
  );
}
