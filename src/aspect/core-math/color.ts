/**
 * Aspect v8.0 OKLCH Perceptual Color Engine
 * - Exact Ottosson sRGB <-> OKLab <-> OKLCH matrices
 * - Binary-search chroma gamut mapping preserving exact L and H
 * - WCAG 2.1 + APCA-W3 (0.0.98G-4g) contrast-enforced stop solver
 * - Full multi-harmony secondary & companion tertiary ramps
 * - Hue-band-safe semantic alert disambiguation (Success, Warning, Danger, Info)
 */

export type Polarity = 'light' | 'dark' | 'neon';
export type HarmonyMode = 'thermal' | 'complementary' | 'split' | 'triadic' | 'analogous';

export interface OklchColor {
  L: number;
  C: number;
  H: number;
}

export interface CompiledStop {
  role: string;
  varName: string;
  hex: string;
  wash: string;
  L: number;
  C: number;
  H: number;
  ink: string;
  wcag: number;
  apca: number;
  adjustedL: boolean;
}

export interface SemanticAlert {
  name: 'Success' | 'Warning' | 'Danger' | 'Info';
  varName: string;
  hex: string;
  L: number;
  C: number;
  H: number;
  idealHue: number;
  band: readonly [number, number];
  ink: string;
  wcag: number;
  apca: number;
  minDomainDist: number;
  clamped: boolean;
  requiresShapeDisambiguation: boolean;
}

export interface SurfacePalette {
  ground: string;
  low: string;
  lowWash: string;
  base: string;
  baseWash: string;
  high: string;
  highWash: string;
  inkPrimary: string;
  inkSecondary: string;
  hairline: string;
  hairlineStrong: string;
  focusRing: string;
}

export interface ChromaticWash {
  tintHex: string;
  tintWash: string;
  tintInk: string;
  accentText: string;
}

export interface CompiledTheme {
  polarity: Polarity;
  harmony: HarmonyMode;
  seedHex: string;
  seedOklch: OklchColor;
  cBase: number;
  cta: CompiledStop;
  ctaHoverHex: string;
  primary: CompiledStop[];
  secondary: CompiledStop[];
  tertiary: CompiledStop[] | null;
  primaryWash: ChromaticWash;
  secondaryWash: ChromaticWash;
  tertiaryWash: ChromaticWash | null;
  semantics: SemanticAlert[];
  surfaces: SurfacePalette;
  anyAlertClamped: boolean;
  anyRequiresShape: boolean;
  activeDomainHues: number[];
}

export const HARMONY_CONFIG: Record<
  HarmonyMode,
  { offsets: readonly number[]; cMult: number; label: string }
> = {
  thermal: { offsets: [145], cMult: 0.56, label: 'Thermal (+145°)' },
  complementary: { offsets: [188], cMult: 0.38, label: 'Complementary (+188°)' },
  split: { offsets: [152, -152], cMult: 0.48, label: 'Split-Comp (±152°)' },
  triadic: { offsets: [115, -115], cMult: 0.5, label: 'Muted Triadic (±115°)' },
  analogous: { offsets: [34, -34], cMult: 0.58, label: 'Analogous (±34°)' },
};

export function normalizeHue(h: number): number {
  return ((h % 360) + 360) % 360;
}

export function signedAngleDist(a: number, b: number): number {
  return (((a - b) % 360) + 540) % 360 - 180;
}

export function srgbToLinear(c: number): number {
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

export function linearToSrgb(c: number): number {
  const cl = Math.min(1, Math.max(0, c));
  return cl <= 0.0031308 ? 12.92 * cl : 1.055 * Math.pow(cl, 1 / 2.4) - 0.055;
}

export function hexToRgb(hex: string): { r: number; g: number; b: number } {
  const clean = hex.replace('#', '').trim();
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((ch) => ch + ch)
          .join('')
      : clean;
  const n = parseInt(full, 16);
  return {
    r: ((n >> 16) & 255) / 255,
    g: ((n >> 8) & 255) / 255,
    b: (n & 255) / 255,
  };
}

export function rgbToHex(r: number, g: number, b: number): string {
  const f = (v: number): string =>
    Math.round(Math.min(255, Math.max(0, v * 255)))
      .toString(16)
      .padStart(2, '0');
  return ('#' + f(r) + f(g) + f(b)).toUpperCase();
}

export function hexToOklch(hex: string): OklchColor {
  const { r, g, b } = hexToRgb(hex);
  const lr = srgbToLinear(r);
  const lg = srgbToLinear(g);
  const lb = srgbToLinear(b);
  const l = Math.cbrt(0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb);
  const m = Math.cbrt(0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb);
  const s = Math.cbrt(0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb);
  const L = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
  const a = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const bV = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  const C = Math.sqrt(a * a + bV * bV);
  const H = C < 1e-6 ? 0 : normalizeHue((Math.atan2(bV, a) * 180) / Math.PI);
  return { L, C, H };
}

function oklchToLinearRgb(L: number, C: number, H: number): [number, number, number] {
  const rad = (H * Math.PI) / 180;
  const a = C * Math.cos(rad);
  const b = C * Math.sin(rad);
  const l = Math.pow(L + 0.3963377774 * a + 0.2158037573 * b, 3);
  const m = Math.pow(L - 0.1055613458 * a - 0.0638541728 * b, 3);
  const s = Math.pow(L - 0.0894841775 * a - 1.291485548 * b, 3);
  const lr = +4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s;
  const lg = -1.2681380046 * l + 2.6097574011 * m - 0.3413193965 * s;
  const lb = -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s;
  return [lr, lg, lb];
}

function inGamut(lr: number, lg: number, lb: number): boolean {
  const eps = 1e-4;
  return (
    lr >= -eps &&
    lr <= 1 + eps &&
    lg >= -eps &&
    lg <= 1 + eps &&
    lb >= -eps &&
    lb <= 1 + eps
  );
}

/**
 * Invert OKLCH -> Hex using binary-search chroma contraction when out of sRGB gamut,
 * preserving exact perceptual lightness L and hue H.
 */
export function oklchToHex(
  L: number,
  C: number,
  H: number
): { hex: string; L: number; C: number; H: number } {
  const clampedL = Math.min(1, Math.max(0, L));
  const normH = normalizeHue(H);
  const targetC = Math.max(0, C);

  const [lr0, lg0, lb0] = oklchToLinearRgb(clampedL, targetC, normH);
  if (inGamut(lr0, lg0, lb0)) {
    return {
      hex: rgbToHex(linearToSrgb(lr0), linearToSrgb(lg0), linearToSrgb(lb0)),
      L: clampedL,
      C: targetC,
      H: normH,
    };
  }

  let lo = 0;
  let hi = targetC;
  let bestRgb: [number, number, number] = oklchToLinearRgb(clampedL, 0, normH);
  let bestC = 0;

  for (let i = 0; i < 16; i++) {
    const mid = 0.5 * (lo + hi);
    const rgb = oklchToLinearRgb(clampedL, mid, normH);
    if (inGamut(rgb[0], rgb[1], rgb[2])) {
      lo = mid;
      bestRgb = rgb;
      bestC = mid;
    } else {
      hi = mid;
    }
  }

  return {
    hex: rgbToHex(linearToSrgb(bestRgb[0]), linearToSrgb(bestRgb[1]), linearToSrgb(bestRgb[2])),
    L: clampedL,
    C: bestC,
    H: normH,
  };
}

export function relativeLuminance(hex: string): number {
  const { r, g, b } = hexToRgb(hex);
  return 0.2126 * srgbToLinear(r) + 0.7152 * srgbToLinear(g) + 0.0722 * srgbToLinear(b);
}

export function wcagContrast(h1: string, h2: string): number {
  const l1 = relativeLuminance(h1);
  const l2 = relativeLuminance(h2);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

/**
 * Exact APCA-W3 0.0.98G-4g contrast algorithm.
 * Returns signed Lc: positive for dark text on light background, negative for light text on dark background.
 */
export function apcaContrast(textHex: string, bgHex: string): number {
  const normBG = 0.56;
  const normTXT = 0.57;
  const revTXT = 0.62;
  const revBG = 0.65;
  const blkThrs = 0.022;
  const blkClmp = 1.414;
  const scaleBoW = 1.14;
  const scaleWoB = 1.14;
  const loBoWOffset = 0.027;
  const loWoBOffset = 0.027;
  const loClip = 0.1;
  const deltaYmin = 0.0005;

  const apcaY = (hex: string): number => {
    const { r, g, b } = hexToRgb(hex);
    let Y =
      0.2126729 * Math.pow(r, 2.4) +
      0.7151522 * Math.pow(g, 2.4) +
      0.072175 * Math.pow(b, 2.4);
    if (Y < blkThrs) {
      Y += Math.pow(blkThrs - Y, blkClmp);
    }
    return Y;
  };

  const txtY = apcaY(textHex);
  const bgY = apcaY(bgHex);

  if (Math.abs(bgY - txtY) < deltaYmin) return 0;

  if (bgY > txtY) {
    const sapc = (Math.pow(bgY, normBG) - Math.pow(txtY, normTXT)) * scaleBoW;
    return sapc < loClip ? 0 : (sapc - loBoWOffset) * 100;
  } else {
    const sapc = (Math.pow(bgY, revBG) - Math.pow(txtY, revTXT)) * scaleWoB;
    return sapc > -loClip ? 0 : (sapc + loWoBOffset) * 100;
  }
}

export function pickAccessibleInk(
  bgHex: string,
  polarity: Polarity
): { ink: string; wcag: number; apca: number } {
  const darkInk = polarity === 'neon' ? '#000000' : '#1C1C1C';
  const lightInk =
    polarity === 'neon' ? '#FFFFFF' : polarity === 'dark' ? '#F2EFE9' : '#FAF9F6';

  const cD = wcagContrast(bgHex, darkInk);
  const cL = wcagContrast(bgHex, lightInk);
  const aD = apcaContrast(darkInk, bgHex);
  const aL = apcaContrast(lightInk, bgHex);

  // Use WCAG tie-broken by APCA magnitude for deterministic accessible selection
  if (cD > cL + 0.15 || (Math.abs(cD - cL) <= 0.15 && Math.abs(aD) >= Math.abs(aL))) {
    return { ink: darkInk, wcag: cD, apca: aD };
  }
  return { ink: lightInk, wcag: cL, apca: aL };
}

function solveStopWithContrast(
  role: string,
  varName: string,
  targetL: number,
  C: number,
  H: number,
  polarity: Polarity,
  minWcag: number,
  minApca: number
): CompiledStop {
  let L = targetL;
  let col = oklchToHex(L, C, H);
  let ink = pickAccessibleInk(col.hex, polarity);
  let adjusted = false;

  // Step L away from the chosen ink until both WCAG, APCA, and wash-edge thresholds pass
  const darkInk = polarity === 'neon' ? '#000000' : '#1C1C1C';
  const direction = ink.ink === darkInk ? 1 : -1;

  const evalWash = (c: { L: number; C: number; H: number; hex: string }, inkHex: string) => {
    if (polarity === 'neon') {
      return { wash: c.hex, minEdgeWcag: wcagContrast(c.hex, inkHex) };
    }
    const hi = oklchToHex(Math.min(0.97, c.L + 0.035), c.C, c.H + 3).hex;
    const lo = oklchToHex(Math.max(0.12, c.L - 0.035), c.C, c.H - 3).hex;
    return {
      wash: `linear-gradient(135deg, ${hi} 0%, ${lo} 100%)`,
      minEdgeWcag: Math.min(wcagContrast(hi, inkHex), wcagContrast(lo, inkHex)),
    };
  };

  let washRes = evalWash(col, ink.ink);
  for (let i = 0; i < 80; i++) {
    if (ink.wcag >= minWcag && Math.abs(ink.apca) >= minApca && washRes.minEdgeWcag >= 4.8) {
      break;
    }
    const nextL = Math.min(0.97, Math.max(0.08, L + direction * 0.005));
    if (nextL === L) break;
    L = nextL;
    adjusted = true;
    col = oklchToHex(L, C, H);
    ink = pickAccessibleInk(col.hex, polarity);
    washRes = evalWash(col, ink.ink);
  }

  const wash = washRes.wash;

  return {
    role,
    varName,
    hex: col.hex,
    wash,
    L: col.L,
    C: col.C,
    H: col.H,
    ink: ink.ink,
    wcag: ink.wcag,
    apca: ink.apca,
    adjustedL: adjusted,
  };
}

function compileSecondaryBranch(
  prefix: 's' | 't',
  rolePrefix: string,
  Hs: number,
  secC: number,
  polarity: Polarity
): CompiledStop[] {
  const target700 = polarity === 'neon' ? 0.78 : polarity === 'dark' ? 0.44 : 0.41;
  const target500 = polarity === 'neon' ? 0.58 : polarity === 'dark' ? 0.74 : 0.75;
  const target100 = polarity === 'neon' ? 0.18 : polarity === 'dark' ? 0.27 : 0.92;

  return [
    solveStopWithContrast(`${rolePrefix}-700`, `--${prefix}-700`, target700, secC, Hs, polarity, 4.8, 60),
    solveStopWithContrast(
      `${rolePrefix}-500`,
      `--${prefix}-500`,
      target500,
      secC * 0.78,
      Hs + 6,
      polarity,
      4.8,
      60
    ),
    solveStopWithContrast(
      `${rolePrefix}-100`,
      `--${prefix}-100`,
      target100,
      secC * 0.24,
      Hs + 10,
      polarity,
      7.2,
      75
    ),
  ];
}

const ALERT_SPECS: ReadonlyArray<{
  name: SemanticAlert['name'];
  varName: string;
  idealHue: number;
  band: readonly [number, number];
  chromaLightDark: number;
  chromaNeon: number;
}> = [
  { name: 'Success', varName: '--sem-succ', idealHue: 148, band: [135, 168], chromaLightDark: 0.12, chromaNeon: 0.23 },
  { name: 'Warning', varName: '--sem-warn', idealHue: 75, band: [62, 86], chromaLightDark: 0.13, chromaNeon: 0.22 },
  { name: 'Danger', varName: '--sem-err', idealHue: 26, band: [16, 36], chromaLightDark: 0.15, chromaNeon: 0.24 },
  { name: 'Info', varName: '--sem-info', idealHue: 245, band: [232, 262], chromaLightDark: 0.13, chromaNeon: 0.23 },
];

/**
 * Hue-Band-Safe Semantic Alert Resolver:
 * Searches inside each alert's semantic hue band at 1-degree precision to maximize
 * minimum angular separation from ALL active domain hues [H0, ...Hs].
 * Never rotates Danger into Warning/Orange or Warning into Green.
 */
export function resolveSemanticAlerts(
  domainHues: readonly number[],
  polarity: Polarity
): SemanticAlert[] {
  return ALERT_SPECS.map((spec) => {
    const [bMin, bMax] = spec.band;

    const minDistToDomain = (h: number): number =>
      domainHues.reduce((minD, domH) => Math.min(minD, Math.abs(signedAngleDist(h, domH))), 180);

    const idealDist = minDistToDomain(spec.idealHue);
    let chosenHue = spec.idealHue;
    let bestDist = idealDist;

    if (idealDist < 28) {
      for (let h = bMin; h <= bMax; h += 1) {
        const d = minDistToDomain(h);
        if (d > bestDist + 1e-6) {
          bestDist = d;
          chosenHue = h;
        } else if (
          Math.abs(d - bestDist) <= 1e-6 &&
          Math.abs(signedAngleDist(h, spec.idealHue)) <
            Math.abs(signedAngleDist(chosenHue, spec.idealHue))
        ) {
          chosenHue = h;
        }
      }
    }

    const clamped = Math.abs(signedAngleDist(chosenHue, spec.idealHue)) > 0.5;
    const requiresShapeDisambiguation = bestDist < 24;
    const baseC = polarity === 'neon' ? spec.chromaNeon : spec.chromaLightDark;
    const adjustedC = requiresShapeDisambiguation ? Math.min(0.27, baseC + 0.03) : baseC;
    const targetL = polarity === 'neon' ? 0.76 : polarity === 'dark' ? 0.68 : 0.48;

    const solved = solveStopWithContrast(
      spec.name,
      spec.varName,
      targetL,
      adjustedC,
      chosenHue,
      polarity,
      4.8,
      60
    );

    return {
      name: spec.name,
      varName: spec.varName,
      hex: solved.hex,
      L: solved.L,
      C: solved.C,
      H: solved.H,
      idealHue: spec.idealHue,
      band: spec.band,
      ink: solved.ink,
      wcag: solved.wcag,
      apca: solved.apca,
      minDomainDist: bestDist,
      clamped,
      requiresShapeDisambiguation,
    };
  });
}

export const ASPECT_PIGMENTS = {
  pine: '#1D3E2F',
  terracotta: '#C55836',
  slate: '#2D4256',
  ochre: '#C88E3E',
  olive: '#38503B',
  sand: '#D8C2A8',
} as const;

export type AspectPigmentName = keyof typeof ASPECT_PIGMENTS;

export function compileChromaticWash(
  H: number,
  C: number,
  polarity: Polarity,
  groundHex: string
): ChromaticWash {
  const tintL = polarity === 'light' ? 0.946 : polarity === 'dark' ? 0.228 : 0.145;
  const tintC =
    polarity === 'light'
      ? Math.min(0.024, Math.max(0.008, C * 0.18))
      : polarity === 'dark'
        ? Math.min(0.022, Math.max(0.007, C * 0.2))
        : Math.min(0.032, Math.max(0.012, C * 0.16));

  const tintHex = oklchToHex(tintL, tintC, H).hex;
  let tintWash = tintHex;
  let tightestBg = tintHex;
  if (polarity !== 'neon') {
    const deltaL = polarity === 'light' ? 0.015 : 0.014;
    const hi = oklchToHex(Math.min(0.975, tintL + deltaL), tintC, H + 2).hex;
    const lo = oklchToHex(Math.max(0.12, tintL - deltaL), tintC, H - 2).hex;
    tintWash = `linear-gradient(135deg, ${hi} 0%, ${lo} 100%)`;
    tightestBg = polarity === 'light' ? lo : hi;
  }

  const tintInk = polarity === 'neon' ? '#FFFFFF' : polarity === 'dark' ? '#F2EFE9' : '#1C1C1C';

  let accL = polarity === 'light' ? 0.42 : polarity === 'dark' ? 0.74 : 0.82;
  const accC =
    polarity === 'neon'
      ? Math.min(0.24, Math.max(0.12, C))
      : Math.min(0.14, Math.max(0.045, C));
  const dir = polarity === 'light' ? -1 : 1;

  let accHex = oklchToHex(accL, accC, H).hex;
  for (let i = 0; i < 80; i++) {
    const minWcag = Math.min(
      wcagContrast(accHex, tintHex),
      wcagContrast(accHex, tightestBg),
      wcagContrast(accHex, groundHex)
    );
    if (minWcag >= 5.2) break;
    const nextL = Math.min(0.97, Math.max(0.1, accL + dir * 0.006));
    if (nextL === accL) break;
    accL = nextL;
    accHex = oklchToHex(accL, accC, H).hex;
  }

  return { tintHex, tintWash, tintInk, accentText: accHex };
}

export interface EarthPigmentTokens {
  name: AspectPigmentName;
  boldHex: string;
  boldWash: string;
  boldInk: string;
  softHex: string;
  softWash: string;
  softInk: string;
  tintHex: string;
  tintWash: string;
  tintInk: string;
  accentText: string;
}

export function compileEarthPalette(
  polarity: Polarity,
  groundHex?: string
): Record<AspectPigmentName, EarthPigmentTokens> {
  const ground = groundHex ?? compileSurfaces(polarity).ground;
  const result = {} as Record<AspectPigmentName, EarthPigmentTokens>;
  for (const [key, hex] of Object.entries(ASPECT_PIGMENTS) as Array<[AspectPigmentName, string]>) {
    const o = hexToOklch(hex);
    const baseC =
      polarity === 'neon'
        ? Math.min(0.28, Math.max(0.2, o.C * 1.9))
        : Math.min(0.155, Math.max(0.045, o.C));
    const boldTargetL = polarity === 'neon' ? 0.74 : polarity === 'dark' ? 0.48 : 0.44;
    const softTargetL = polarity === 'neon' ? 0.22 : polarity === 'dark' ? 0.28 : 0.87;
    const bold = solveStopWithContrast(`${key}-bold`, `--earth-${key}`, boldTargetL, baseC, o.H, polarity, 4.8, 60);
    const soft = solveStopWithContrast(
      `${key}-soft`,
      `--earth-${key}-soft`,
      softTargetL,
      baseC * 0.42,
      o.H + 4,
      polarity,
      4.8,
      60
    );
    const wash = compileChromaticWash(o.H, baseC, polarity, ground);
    result[key] = {
      name: key,
      boldHex: bold.hex,
      boldWash: bold.wash,
      boldInk: bold.ink,
      softHex: soft.hex,
      softWash: soft.wash,
      softInk: soft.ink,
      tintHex: wash.tintHex,
      tintWash: wash.tintWash,
      tintInk: wash.tintInk,
      accentText: wash.accentText,
    };
  }
  return result;
}

export function compileSurfaces(polarity: Polarity, _H0?: number): SurfacePalette {
  const neutralWash = (L: number, C: number, warmHue: number): string => {
    if (polarity === 'neon') return oklchToHex(L, C, warmHue).hex;
    const hi = oklchToHex(Math.min(0.98, L + 0.012), C, warmHue + 2).hex;
    const lo = oklchToHex(Math.max(0.08, L - 0.012), C, warmHue - 2).hex;
    return `linear-gradient(135deg, ${hi} 0%, ${lo} 100%)`;
  };

  if (polarity === 'light') {
    const warmHue = 82; // Warm Limestone Paper
    return {
      ground: '#FAF9F6',
      low: oklchToHex(0.946, 0.011, warmHue).hex,
      lowWash: neutralWash(0.946, 0.011, warmHue),
      base: oklchToHex(0.908, 0.014, warmHue).hex,
      baseWash: neutralWash(0.908, 0.014, warmHue),
      high: oklchToHex(0.868, 0.016, warmHue).hex,
      highWash: neutralWash(0.868, 0.016, warmHue),
      inkPrimary: '#1C1C1C',
      inkSecondary: '#5C5852',
      hairline: oklchToHex(0.84, 0.015, warmHue).hex,
      hairlineStrong: '#1C1C1C',
      focusRing: '#1C1C1C',
    };
  }
  if (polarity === 'dark') {
    const basaltHue = 75; // Warm Basalt Slate
    return {
      ground: '#161614',
      low: oklchToHex(0.228, 0.007, basaltHue).hex,
      lowWash: neutralWash(0.228, 0.007, basaltHue),
      base: oklchToHex(0.272, 0.009, basaltHue).hex,
      baseWash: neutralWash(0.272, 0.009, basaltHue),
      high: oklchToHex(0.32, 0.01, basaltHue).hex,
      highWash: neutralWash(0.32, 0.01, basaltHue),
      inkPrimary: '#F2EFE9',
      inkSecondary: '#A5A097',
      hairline: oklchToHex(0.35, 0.01, basaltHue).hex,
      hairlineStrong: '#F2EFE9',
      focusRing: '#F2EFE9',
    };
  }
  return {
    ground: '#000000',
    low: '#090B0E',
    lowWash: '#090B0E',
    base: '#11151A',
    baseWash: '#11151A',
    high: '#1A2028',
    highWash: '#1A2028',
    inkPrimary: '#FFFFFF',
    inkSecondary: '#9CA3AF',
    hairline: '#24313A',
    hairlineStrong: '#FFFFFF',
    focusRing: '#FFFFFF',
  };
}

export function sanitizeSeedHex(raw: unknown, fallback = '#1D3E2F'): string {
  if (typeof raw !== 'string') return fallback;
  const trimmed = raw.trim();
  const m6 = /^#?([0-9a-fA-F]{6})$/.exec(trimmed);
  if (m6) return `#${m6[1].toUpperCase()}`;
  const m3 = /^#?([0-9a-fA-F]{3})$/.exec(trimmed);
  if (m3) {
    const [r, g, b] = m3[1].toUpperCase();
    return `#${r}${r}${g}${g}${b}${b}`;
  }
  return fallback;
}

export function sanitizePolarity(raw: unknown, fallback: Polarity = 'light'): Polarity {
  if (raw === 'light' || raw === 'dark' || raw === 'neon') return raw;
  return fallback;
}

export function sanitizeHarmony(raw: unknown, fallback: HarmonyMode = 'thermal'): HarmonyMode {
  if (typeof raw === 'string' && Object.prototype.hasOwnProperty.call(HARMONY_CONFIG, raw)) {
    return raw as HarmonyMode;
  }
  return fallback;
}

export function compileTheme(params: {
  seedHex: string;
  polarity?: Polarity;
  harmony?: HarmonyMode;
}): CompiledTheme {
  const polarity: Polarity = sanitizePolarity(params.polarity, 'light');
  const harmony: HarmonyMode = sanitizeHarmony(params.harmony, 'thermal');
  const safeSeedHex = sanitizeSeedHex(params.seedHex, '#1D3E2F');
  const seedOklch = hexToOklch(safeSeedHex);
  const H0 = seedOklch.H;
  const C0 = Math.max(0.03, seedOklch.C);

  const cBase =
    polarity === 'light'
      ? Math.min(Math.max(C0, 0.045), 0.155)
      : polarity === 'dark'
        ? Math.min(Math.max(C0, 0.045), 0.135)
        : Math.min(Math.max(C0 * 1.9, 0.2), 0.3);

  const warmPull = Math.sin(((85 - H0) * Math.PI) / 180) >= 0 ? 1 : -1;

  const stopSpecs: ReadonlyArray<{
    role: string;
    varName: string;
    L: number;
    C: number;
    H: number;
    minWcag: number;
    minApca: number;
  }> =
    polarity === 'light'
      ? [
          { role: '900', varName: '--p-900', L: 0.3, C: cBase * 0.96, H: H0, minWcag: 7.2, minApca: 75 },
          { role: '700', varName: '--p-700', L: 0.41, C: cBase * 1.0, H: H0 + 4 * warmPull, minWcag: 4.8, minApca: 60 },
          { role: '500', varName: '--p-500', L: 0.51, C: cBase * 0.82, H: H0 + 8 * warmPull, minWcag: 4.8, minApca: 60 },
          { role: '300', varName: '--p-300', L: 0.77, C: cBase * 0.48, H: H0 + 11 * warmPull, minWcag: 4.8, minApca: 60 },
          { role: '100', varName: '--p-100', L: 0.93, C: cBase * 0.2, H: H0 + 14 * warmPull, minWcag: 7.2, minApca: 75 },
        ]
      : polarity === 'dark'
        ? [
            { role: '900', varName: '--p-900', L: 0.34, C: cBase * 0.9, H: H0, minWcag: 7.2, minApca: 75 },
            { role: '700', varName: '--p-700', L: 0.48, C: cBase * 1.0, H: H0 + 5 * warmPull, minWcag: 4.8, minApca: 60 },
            { role: '500', varName: '--p-500', L: 0.67, C: cBase * 0.88, H: H0 + 9 * warmPull, minWcag: 4.8, minApca: 60 },
            { role: '300', varName: '--p-300', L: 0.8, C: cBase * 0.55, H: H0 + 12 * warmPull, minWcag: 4.8, minApca: 60 },
            { role: '100', varName: '--p-100', L: 0.25, C: cBase * 0.26, H: H0 - 4 * warmPull, minWcag: 7.2, minApca: 75 },
          ]
        : [
            { role: '900', varName: '--p-900', L: 0.84, C: cBase, H: H0, minWcag: 7.2, minApca: 75 },
            { role: '700', varName: '--p-700', L: 0.74, C: cBase * 0.9, H: H0 - 5, minWcag: 4.8, minApca: 60 },
            { role: '500', varName: '--p-500', L: 0.56, C: cBase * 0.72, H: H0 - 9, minWcag: 4.8, minApca: 60 },
            { role: '300', varName: '--p-300', L: 0.24, C: cBase * 0.36, H: H0 - 13, minWcag: 4.8, minApca: 60 },
            { role: '100', varName: '--p-100', L: 0.15, C: cBase * 0.2, H: H0 - 16, minWcag: 7.2, minApca: 75 },
          ];

  const primary = stopSpecs.map((s) =>
    solveStopWithContrast(s.role, s.varName, s.L, s.C, s.H, polarity, s.minWcag, s.minApca)
  );

  const ctaTargetL =
    polarity === 'neon'
      ? 0.78
      : polarity === 'dark'
        ? Math.min(0.58, Math.max(0.46, seedOklch.L))
        : Math.min(0.55, Math.max(0.42, seedOklch.L));
  const cta = solveStopWithContrast('cta', '--p-cta', ctaTargetL, cBase, H0, polarity, 4.8, 60);
  const hoverL =
    polarity === 'light'
      ? Math.max(0.12, cta.L - 0.04)
      : Math.min(0.96, cta.L + (polarity === 'neon' ? 0.05 : 0.04));
  const ctaHoverHex = oklchToHex(hoverL, cta.C, cta.H).hex;

  const hCfg = HARMONY_CONFIG[harmony];
  const secC =
    polarity === 'neon'
      ? Math.min(0.28, Math.max(0.18, cBase * Math.max(0.95, hCfg.cMult * 1.9)))
      : Math.min(0.088, Math.max(0.036, cBase * hCfg.cMult));

  const hs1 = normalizeHue(H0 + hCfg.offsets[0]);
  const secondary = compileSecondaryBranch('s', 'Sec', hs1, secC, polarity);

  let tertiary: CompiledStop[] | null = null;
  let hs2: number | null = null;
  const activeDomainHues = [H0, hs1];
  if (hCfg.offsets.length > 1) {
    hs2 = normalizeHue(H0 + hCfg.offsets[1]);
    tertiary = compileSecondaryBranch('t', 'Tert', hs2, secC, polarity);
    activeDomainHues.push(hs2);
  }

  const semantics = resolveSemanticAlerts(activeDomainHues, polarity);
  const surfaces = compileSurfaces(polarity, H0);
  const primaryWash = compileChromaticWash(H0, cBase, polarity, surfaces.ground);
  const secondaryWash = compileChromaticWash(hs1, secC, polarity, surfaces.ground);
  const tertiaryWash =
    hs2 != null ? compileChromaticWash(hs2, secC, polarity, surfaces.ground) : null;

  return {
    polarity,
    harmony,
    seedHex: safeSeedHex,
    seedOklch,
    cBase,
    cta,
    ctaHoverHex,
    primary,
    secondary,
    tertiary,
    primaryWash,
    secondaryWash,
    tertiaryWash,
    semantics,
    surfaces,
    anyAlertClamped: semantics.some((a) => a.clamped),
    anyRequiresShape: semantics.some((a) => a.requiresShapeDisambiguation),
    activeDomainHues,
  };
}

export type PebbleBackdropToneMode = 'duotone-2' | 'tonal-1';

/**
 * Compiles any garment/artifact/swatch hex into a whisper-pastel Aspect pebble fill
 * calibrated cleanly against Warm Limestone (light), Warm Basalt (dark), or Neon void.
 */
export function compilePastelPebble(colorHex: string, polarity: Polarity): string {
  const raw = hexToOklch(colorHex || '#94A3B8');
  const effC = raw.C < 0.022 ? 0.018 : raw.C;
  if (polarity === 'light') {
    return oklchToHex(0.915, Math.min(0.028, Math.max(0.014, effC * 0.34)), raw.H).hex;
  }
  if (polarity === 'dark') {
    return oklchToHex(0.44, Math.min(0.075, Math.max(0.042, effC * 0.65)), raw.H).hex;
  }
  return oklchToHex(0.72, Math.min(0.23, Math.max(0.16, effC * 1.45)), raw.H).hex;
}

function solveDuotoneStop(
  rawHex: string,
  polarity: Polarity,
  stopIndex: number,
  sameHueShift: boolean
): string {
  const raw = hexToOklch(rawHex || '#2D4256');
  const effC = raw.C < 0.025 ? 0.022 : raw.C;
  if (polarity === 'light') {
    const L = stopIndex === 0 ? 0.895 : sameHueShift ? 0.845 : 0.865;
    const C = Math.min(0.042, Math.max(0.02, effC * 0.44));
    return oklchToHex(L, C, raw.H).hex;
  }
  if (polarity === 'dark') {
    const L = stopIndex === 0 ? 0.47 : sameHueShift ? 0.36 : 0.39;
    const C = Math.min(0.082, Math.max(0.048, effC * 0.7));
    return oklchToHex(L, C, raw.H).hex;
  }
  const L = stopIndex === 0 ? 0.75 : sameHueShift ? 0.61 : 0.65;
  const C = Math.min(0.25, Math.max(0.18, effC * 1.55));
  return oklchToHex(L, C, raw.H).hex;
}

/**
 * Compiles a soft 2-stop gradient (or single-hue tonal wash) for multi-item pebble stages.
 */
export function compileDuotonePebble(
  proxyHexes: readonly string[],
  polarity: Polarity,
  toneMode: PebbleBackdropToneMode = 'duotone-2'
): readonly [string, string] {
  const valid = proxyHexes.filter(Boolean);
  if (valid.length === 0) {
    return [
      solveDuotoneStop('#2D4256', polarity, 0, true),
      solveDuotoneStop('#2D4256', polarity, 1, true),
    ];
  }
  const upper = valid.find((h) => hexToOklch(h).C > 0.04) ?? valid[0];
  if (toneMode === 'tonal-1' || valid.length === 1) {
    return [
      solveDuotoneStop(upper, polarity, 0, true),
      solveDuotoneStop(upper, polarity, 1, true),
    ];
  }
  const lower =
    [...valid]
      .reverse()
      .find((h) => h.toLowerCase() !== upper.toLowerCase() && hexToOklch(h).C > 0.035) ??
    valid[valid.length - 1];
  const sameHue = lower.toLowerCase() === upper.toLowerCase();
  return [
    solveDuotoneStop(upper, polarity, 0, sameHue),
    solveDuotoneStop(lower, polarity, 1, sameHue),
  ];
}
