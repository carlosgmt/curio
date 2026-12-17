import type { CompiledTheme } from '../core-math/index';

export interface DtcgToken {
  $value: string | number;
  $type: 'color' | 'dimension' | 'number' | 'duration' | 'string';
  $description?: string;
}

export interface DtcgDocument {
  $schema: string;
  aspect: {
    version: string;
    polarity: string;
    harmony: string;
    seed: DtcgToken;
    surface: Record<string, DtcgToken>;
    ink: Record<string, DtcgToken>;
    border: Record<string, DtcgToken>;
    primary: Record<string, DtcgToken>;
    secondary: Record<string, DtcgToken>;
    tertiary?: Record<string, DtcgToken>;
    semantic: Record<string, DtcgToken>;
    typography: Record<string, DtcgToken>;
    motion: Record<string, DtcgToken>;
  };
}

export function themeToDtcg(
  theme: CompiledTheme,
  options: { serifSoft?: number; springCss?: string; springDurationMs?: number } = {}
): DtcgDocument {
  const primary: Record<string, DtcgToken> = {};
  for (const s of theme.primary) {
    primary[s.role] = {
      $value: s.hex,
      $type: 'color',
      $description: `WCAG ${s.wcag.toFixed(1)}:1 | APCA Lc ${Math.round(Math.abs(s.apca))} | ink ${s.ink}`,
    };
  }

  const secondary: Record<string, DtcgToken> = {};
  for (const s of theme.secondary) {
    secondary[s.role] = {
      $value: s.hex,
      $type: 'color',
      $description: `WCAG ${s.wcag.toFixed(1)}:1 | APCA Lc ${Math.round(Math.abs(s.apca))} | ink ${s.ink}`,
    };
  }

  let tertiary: Record<string, DtcgToken> | undefined;
  if (theme.tertiary) {
    tertiary = {};
    for (const s of theme.tertiary) {
      tertiary[s.role] = {
        $value: s.hex,
        $type: 'color',
        $description: `Companion branch | WCAG ${s.wcag.toFixed(1)}:1 | APCA Lc ${Math.round(Math.abs(s.apca))}`,
      };
    }
  }

  const semantic: Record<string, DtcgToken> = {};
  for (const a of theme.semantics) {
    semantic[a.name.toLowerCase()] = {
      $value: a.hex,
      $type: 'color',
      $description: `Band [${a.band[0]}, ${a.band[1]}]° | minDomainDist ${a.minDomainDist.toFixed(1)}°${a.requiresShapeDisambiguation ? ' | shape disambiguation required' : ''}`,
    };
  }

  const gradHalation = theme.polarity === 'light' ? 0 : theme.polarity === 'dark' ? -18 : -32;
  const trackingComp =
    theme.polarity === 'light' ? '0em' : theme.polarity === 'dark' ? '0.01em' : '0.032em';

  return {
    $schema: 'https://tr.designtokens.org/format/',
    aspect: {
      version: '8.0.0',
      polarity: theme.polarity,
      harmony: theme.harmony,
      seed: { $value: theme.seedHex, $type: 'color' },
      surface: {
        ground: { $value: theme.surfaces.ground, $type: 'color' },
        low: { $value: theme.surfaces.low, $type: 'color' },
        lowWash: { $value: theme.surfaces.lowWash, $type: 'string' },
        base: { $value: theme.surfaces.base, $type: 'color' },
        baseWash: { $value: theme.surfaces.baseWash, $type: 'string' },
        high: { $value: theme.surfaces.high, $type: 'color' },
        highWash: { $value: theme.surfaces.highWash, $type: 'string' },
      },
      ink: {
        primary: { $value: theme.surfaces.inkPrimary, $type: 'color' },
        secondary: { $value: theme.surfaces.inkSecondary, $type: 'color' },
      },
      border: {
        hairline: { $value: theme.surfaces.hairline, $type: 'color' },
        strong: { $value: theme.surfaces.hairlineStrong, $type: 'color' },
        focusRing: { $value: theme.surfaces.focusRing, $type: 'color' },
      },
      primary,
      secondary,
      ...(tertiary ? { tertiary } : {}),
      semantic,
      typography: {
        gradHalation: { $value: gradHalation, $type: 'number' },
        trackingComp: { $value: trackingComp, $type: 'dimension' },
        serifSoft: { $value: options.serifSoft ?? 12, $type: 'number' },
      },
      motion: {
        elevation: { $value: '0px', $type: 'dimension' },
        tactileDuration: { $value: `${options.springDurationMs ?? 340}ms`, $type: 'duration' },
        tactileEasing: { $value: options.springCss ?? 'linear(0, 1)', $type: 'string' },
      },
    },
  };
}
