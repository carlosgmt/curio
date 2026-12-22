import {
  SPRING_PRESETS,
  compileEarthPalette,
  compileSpring,
  compileTheme,
  sanitizeHarmony,
  sanitizeSeedHex,
  type CompiledTheme,
  type HarmonyMode,
  type Polarity,
} from '../core-math/index';

export function themeToCssVars(
  theme: CompiledTheme,
  options: { serifSoft?: number; serifWght?: number; springCss?: string; springDurationMs?: number } = {}
): Record<string, string> {
  const gradHalation = theme.polarity === 'light' ? '0' : theme.polarity === 'dark' ? '-18' : '-32';
  const trackingComp =
    theme.polarity === 'light' ? '0em' : theme.polarity === 'dark' ? '0.01em' : '0.032em';

  const vars: Record<string, string> = {
    '--asp-elevation': '0px',
    '--sys-ground': theme.surfaces.ground,
    '--sys-low': theme.surfaces.low,
    '--sys-low-wash': theme.surfaces.lowWash,
    '--sys-base': theme.surfaces.base,
    '--sys-base-wash': theme.surfaces.baseWash,
    '--sys-high': theme.surfaces.high,
    '--sys-high-wash': theme.surfaces.highWash,
    '--sys-ink': theme.surfaces.inkPrimary,
    '--sys-ink-sec': theme.surfaces.inkSecondary,
    '--sys-hairline': theme.surfaces.hairline,
    '--sys-hairline-strong': theme.surfaces.hairlineStrong,
    '--asp-focus-ring': theme.surfaces.focusRing,
    '--sys-grad-base': gradHalation,
    '--sys-tracking-comp': trackingComp,
    '--sys-serif-soft': String(options.serifSoft ?? 12),
    '--sys-serif-wght': String(options.serifWght ?? 760),
    '--sys-display-wght': String(options.serifWght ?? 760),
  };

  for (const s of theme.primary) {
    vars[s.varName] = s.hex;
    vars[`${s.varName}-ink`] = s.ink;
    vars[`${s.varName}-wash`] = s.wash;
  }
  vars['--p-cta'] = theme.cta.hex;
  vars['--p-cta-ink'] = theme.cta.ink;
  vars['--p-cta-wash'] = theme.cta.wash;
  vars['--p-cta-hover'] = theme.ctaHoverHex;
  vars['--p-tint'] = theme.primaryWash.tintHex;
  vars['--p-tint-wash'] = theme.primaryWash.tintWash;
  vars['--p-tint-ink'] = theme.primaryWash.tintInk;
  vars['--p-accent-text'] = theme.primaryWash.accentText;
  for (const s of theme.secondary) {
    vars[s.varName] = s.hex;
    vars[`${s.varName}-ink`] = s.ink;
    vars[`${s.varName}-wash`] = s.wash;
  }
  const sec300 = theme.secondary.find((s) => s.varName === '--s-500') ?? theme.secondary[1];
  if (sec300) {
    vars['--s-300'] = sec300.hex;
    vars['--s-300-ink'] = sec300.ink;
    vars['--s-300-wash'] = sec300.wash;
  }
  vars['--s-tint'] = theme.secondaryWash.tintHex;
  vars['--s-tint-wash'] = theme.secondaryWash.tintWash;
  vars['--s-tint-ink'] = theme.secondaryWash.tintInk;
  vars['--s-accent-text'] = theme.secondaryWash.accentText;
  if (theme.tertiary) {
    for (const s of theme.tertiary) {
      vars[s.varName] = s.hex;
      vars[`${s.varName}-ink`] = s.ink;
      vars[`${s.varName}-wash`] = s.wash;
    }
    const tert300 = theme.tertiary.find((s) => s.varName === '--t-500') ?? theme.tertiary[1];
    if (tert300) {
      vars['--t-300'] = tert300.hex;
      vars['--t-300-ink'] = tert300.ink;
      vars['--t-300-wash'] = tert300.wash;
    }
    const tw = theme.tertiaryWash ?? theme.secondaryWash;
    vars['--t-tint'] = tw.tintHex;
    vars['--t-tint-wash'] = tw.tintWash;
    vars['--t-tint-ink'] = tw.tintInk;
    vars['--t-accent-text'] = tw.accentText;
  } else {
    for (const s of theme.secondary) {
      const tName = s.varName.replace('--s-', '--t-');
      vars[tName] = s.hex;
      vars[`${tName}-ink`] = s.ink;
      vars[`${tName}-wash`] = s.wash;
    }
    if (sec300) {
      vars['--t-300'] = sec300.hex;
      vars['--t-300-ink'] = sec300.ink;
      vars['--t-300-wash'] = sec300.wash;
    }
    vars['--t-tint'] = theme.secondaryWash.tintHex;
    vars['--t-tint-wash'] = theme.secondaryWash.tintWash;
    vars['--t-tint-ink'] = theme.secondaryWash.tintInk;
    vars['--t-accent-text'] = theme.secondaryWash.accentText;
  }

  for (const a of theme.semantics) {
    vars[a.varName] = a.hex;
    vars[`${a.varName}-ink`] = a.ink;
  }

  const earth = compileEarthPalette(theme.polarity, theme.surfaces.ground);
  for (const ep of Object.values(earth)) {
    vars[`--earth-${ep.name}`] = ep.boldHex;
    vars[`--earth-${ep.name}-wash`] = ep.boldWash;
    vars[`--earth-${ep.name}-ink`] = ep.boldInk;
    vars[`--earth-${ep.name}-soft`] = ep.softHex;
    vars[`--earth-${ep.name}-soft-wash`] = ep.softWash;
    vars[`--earth-${ep.name}-soft-ink`] = ep.softInk;
    vars[`--earth-${ep.name}-tint`] = ep.tintHex;
    vars[`--earth-${ep.name}-tint-wash`] = ep.tintWash;
    vars[`--earth-${ep.name}-tint-ink`] = ep.tintInk;
    vars[`--earth-${ep.name}-accent`] = ep.accentText;
  }

  const tactile = compileSpring(SPRING_PRESETS.tactile);
  const spatial = compileSpring(SPRING_PRESETS.spatial);
  const heavy = compileSpring(SPRING_PRESETS.heavy);
  const inkSpring = compileSpring(SPRING_PRESETS.ink);

  vars['--spring-duration'] = `${options.springDurationMs ?? tactile.settleTimeMs}ms`;
  vars['--spring-easing'] = options.springCss ?? tactile.cssLinear;
  vars['--spring-spatial-duration'] = `${spatial.settleTimeMs}ms`;
  vars['--spring-spatial-easing'] = spatial.cssLinear;
  vars['--spring-heavy-duration'] = `${heavy.settleTimeMs}ms`;
  vars['--spring-heavy-easing'] = heavy.cssLinear;
  vars['--ink-duration'] = `${inkSpring.settleTimeMs}ms`;
  vars['--asp-color-scheme'] = theme.polarity === 'light' ? 'light' : 'dark';

  const pigmentSeries =
    theme.polarity === 'neon'
      ? ['#000000', '#12231B', '#1E180B', '#28140E', '#10202C', '#231E16']
      : ['#FAF9F6', '#B7D0C1', '#E8B878', '#E68F6F', '#9EC0D4', '#D8C2A8'];
  pigmentSeries.forEach((hex, idx) => {
    vars[`--chart-pigment-${idx}`] = hex;
  });

  return vars;
}

export function compileCssBundle(params: {
  seedHex?: string;
  harmony?: HarmonyMode;
} = {}): string {
  const seedHex = sanitizeSeedHex(params.seedHex, '#1D3E2F');
  const harmony = sanitizeHarmony(params.harmony, 'thermal');
  const polarities: Polarity[] = ['light', 'dark', 'neon'];

  let darkBody = '';
  const blocks = polarities.map((pol) => {
    const theme = compileTheme({ seedHex, polarity: pol, harmony });
    const vars = themeToCssVars(theme);
    const selector =
      pol === 'light'
        ? ':root, [data-polarity="light"], [data-polarity="auto"]'
        : `[data-polarity="${pol}"]`;
    const body = Object.entries(vars)
      .map(([k, v]) => `  ${k}: ${v};`)
      .join('\n');
    if (pol === 'dark') darkBody = body;
    return `${selector} {\n${body}\n}`;
  });
  blocks.push(`@media (prefers-color-scheme: dark) {\n[data-polarity="auto"] {\n${darkBody}\n}\n}`);

  const mediumRules = `
[data-medium="wall"] {
  font-size: 165%;
}

[data-medium="eink"] {
  --sys-ground: #EAE8E1;
  --sys-low: #E0DDD4;
  --sys-low-wash: #E0DDD4;
  --sys-base: #D5D1C6;
  --sys-base-wash: #D5D1C6;
  --sys-high: #C8C4B8;
  --sys-high-wash: #C8C4B8;
  --sys-ink: #191918;
  --sys-ink-sec: #4A4945;
  --sys-hairline: #B8B4A8;
  --sys-hairline-strong: #191918;
  --asp-focus-ring: #191918;
  --p-900: #191918;
  --p-900-wash: #191918;
  --p-900-ink: #EAE8E1;
  --p-700: #333330;
  --p-700-wash: #333330;
  --p-700-ink: #EAE8E1;
  --p-500: #575652;
  --p-500-wash: #575652;
  --p-500-ink: #EAE8E1;
  --p-300: #C2BFB6;
  --p-300-wash: #C2BFB6;
  --p-300-ink: #191918;
  --p-100: #DFDCD3;
  --p-100-wash: #DFDCD3;
  --p-100-ink: #191918;
  --p-cta: #191918;
  --p-cta-wash: #191918;
  --p-cta-ink: #EAE8E1;
  --p-cta-hover: #333330;
  --p-tint: #E0DDD4;
  --p-tint-wash: #E0DDD4;
  --p-tint-ink: #191918;
  --p-accent-text: #191918;
  --s-700: #4A4945;
  --s-700-wash: #4A4945;
  --s-700-ink: #EAE8E1;
  --s-tint: #E0DDD4;
  --s-tint-wash: #E0DDD4;
  --s-tint-ink: #191918;
  --s-accent-text: #191918;
  --s-500: #706E68;
  --s-500-wash: #706E68;
  --s-500-ink: #EAE8E1;
  --s-300: #706E68;
  --s-300-wash: #706E68;
  --s-300-ink: #EAE8E1;
  --s-100: #DBD8CE;
  --s-100-wash: #DBD8CE;
  --s-100-ink: #191918;
  background-color: #EAE8E1;
  color: #191918;
}

[data-medium="eink"] *,
[data-medium="eink"] *::before,
[data-medium="eink"] *::after {
  transition: none !important;
  animation: none !important;
}

@media (prefers-reduced-motion: reduce) {
  :root {
    --spring-duration: 0ms;
    --spring-spatial-duration: 0ms;
    --spring-heavy-duration: 0ms;
    --ink-duration: 120ms;
  }
  html {
    scroll-behavior: auto !important;
  }
}

@media print {
  *, *::before, *::after {
    transition: none !important;
    animation: none !important;
    box-shadow: none !important;
    text-shadow: none !important;
  }
  body {
    background: #FFFFFF !important;
    color: #1C1C1C !important;
  }
}`;

  return `/* Aspect v8.0 (Litho Elevation-0) Compiled Design Tokens (${seedHex} · ${harmony}) */\n\n${blocks.join('\n\n')}\n${mediumRules}\n`;
}
