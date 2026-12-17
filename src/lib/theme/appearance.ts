import {
  compileTheme,
  HARMONY_CONFIG,
  type HarmonyMode,
  type Polarity,
} from "@/aspect/core-math";
import { themeToCssVars } from "@/aspect/tokens";

export type PolarityPreference = "auto" | Polarity;
export type ThemeMode = PolarityPreference | "system";

export type AccentPreset =
  | "ochre"
  | "viridian"
  | "prussian"
  | "sienna"
  | "oxblood"
  | "slate";

export interface AccentPresetMeta {
  id: AccentPreset;
  label: string;
  description: string;
  lightSwatch: string;
  darkSwatch: string;
}

export interface AspectSeedPreset {
  id: string;
  label: string;
  hex: string;
}

export interface AspectAppearanceState {
  polarity: PolarityPreference;
  seedHex: string;
  harmony: HarmonyMode;
}

export const DEFAULT_SEED_HEX = "#C88E3E";
export const DEFAULT_HARMONY: HarmonyMode = "split";

export const THEME_STORAGE_KEY = "curio_theme";
export const ACCENT_STORAGE_KEY = "curio_accent";
export const SEED_STORAGE_KEY = "curio_aspect_seed";
export const HARMONY_STORAGE_KEY = "curio_aspect_harmony";

export const CURIO_SEED_PRESETS: readonly AspectSeedPreset[] = [
  { id: "ochre", label: "Archival Ochre", hex: "#C88E3E" },
  { id: "olive", label: "Herbal Olive", hex: "#38503B" },
  { id: "viridian", label: "Viridian Library", hex: "#1B5E46" },
  { id: "terracotta", label: "Terracotta", hex: "#C55836" },
  { id: "prussian", label: "Prussian Ink", hex: "#1B3B6F" },
  { id: "oxblood", label: "Archival Oxblood", hex: "#7B2433" },
  { id: "slate", label: "Graphite Slate", hex: "#3D4650" },
];

export const ACCENT_PRESETS: AccentPresetMeta[] = [
  {
    id: "ochre",
    label: "Archival Ochre",
    description: "Warm museum ochre with split-comp slate & indigo registers",
    lightSwatch: "#C88E3E",
    darkSwatch: "#E8B878",
  },
  {
    id: "viridian",
    label: "Viridian Library",
    description: "Archival botanical green paired with warm limestone",
    lightSwatch: "#1B5E46",
    darkSwatch: "#4CA382",
  },
  {
    id: "prussian",
    label: "Prussian Ink",
    description: "Deep maritime ink blue for high-clarity indexing",
    lightSwatch: "#1B3B6F",
    darkSwatch: "#6B93F5",
  },
  {
    id: "sienna",
    label: "Burnt Sienna",
    description: "Warm Venetian binding terracotta and saddle leather",
    lightSwatch: "#9E532E",
    darkSwatch: "#D68E67",
  },
  {
    id: "oxblood",
    label: "Archival Oxblood",
    description: "Clubhouse burgundy inspired by cloth-bound folios",
    lightSwatch: "#7B2433",
    darkSwatch: "#D47283",
  },
  {
    id: "slate",
    label: "Graphite Slate",
    description: "Restrained monochrome charcoal for quiet galleries",
    lightSwatch: "#3D4650",
    darkSwatch: "#9AA5B1",
  },
];

const LEGACY_ACCENT_HEX: Record<AccentPreset, string> = {
  ochre: "#C88E3E",
  viridian: "#1B5E46",
  prussian: "#1B3B6F",
  sienna: "#9E532E",
  oxblood: "#7B2433",
  slate: "#3D4650",
};

const VALID_POLARITIES = new Set<PolarityPreference>(["auto", "light", "dark", "neon"]);
const VALID_ACCENTS = new Set<AccentPreset>(ACCENT_PRESETS.map((a) => a.id));
const VALID_HARMONIES = new Set<HarmonyMode>(Object.keys(HARMONY_CONFIG) as HarmonyMode[]);
const HEX_RE = /^#?[0-9a-fA-F]{6}$/;

export function normalizePolarityPreference(value: string | null | undefined): PolarityPreference {
  if (!value || value === "system") return "auto";
  if (VALID_POLARITIES.has(value as PolarityPreference)) {
    return value as PolarityPreference;
  }
  return "auto";
}

export function normalizeThemeMode(value: string | null | undefined): ThemeMode {
  if (value === "system") return "system";
  return normalizePolarityPreference(value);
}

export function normalizeAccentPreset(value: string | null | undefined): AccentPreset {
  if (value && VALID_ACCENTS.has(value as AccentPreset)) {
    return value as AccentPreset;
  }
  return "ochre";
}

export function normalizeSeedHex(value: string | null | undefined): string {
  if (!value) return DEFAULT_SEED_HEX;
  const trimmed = value.trim();
  if (!HEX_RE.test(trimmed)) return DEFAULT_SEED_HEX;
  return (trimmed.startsWith("#") ? trimmed : `#${trimmed}`).toUpperCase();
}

export function normalizeHarmonyMode(value: string | null | undefined): HarmonyMode {
  if (value && VALID_HARMONIES.has(value as HarmonyMode)) {
    return value as HarmonyMode;
  }
  return DEFAULT_HARMONY;
}

export function readAspectAppearance(): AspectAppearanceState {
  if (typeof window === "undefined") {
    return { polarity: "auto", seedHex: DEFAULT_SEED_HEX, harmony: DEFAULT_HARMONY };
  }
  try {
    const rawTheme = window.localStorage.getItem(THEME_STORAGE_KEY);
    const rawSeed = window.localStorage.getItem(SEED_STORAGE_KEY);
    const rawAccent = window.localStorage.getItem(ACCENT_STORAGE_KEY);
    const rawHarmony = window.localStorage.getItem(HARMONY_STORAGE_KEY);

    let seedHex = DEFAULT_SEED_HEX;
    if (rawSeed && HEX_RE.test(rawSeed.trim())) {
      seedHex = normalizeSeedHex(rawSeed);
    } else if (rawAccent && VALID_ACCENTS.has(rawAccent as AccentPreset)) {
      seedHex = LEGACY_ACCENT_HEX[rawAccent as AccentPreset];
    }

    return {
      polarity: normalizePolarityPreference(rawTheme),
      seedHex,
      harmony: normalizeHarmonyMode(rawHarmony),
    };
  } catch {
    return { polarity: "auto", seedHex: DEFAULT_SEED_HEX, harmony: DEFAULT_HARMONY };
  }
}

export function readAppearance(): { theme: ThemeMode; accent: AccentPreset } {
  const { polarity, seedHex } = readAspectAppearance();
  const matchedPreset = ACCENT_PRESETS.find(
    (p) => p.lightSwatch.toUpperCase() === seedHex.toUpperCase()
  );
  return {
    theme: polarity === "auto" ? "system" : polarity,
    accent: matchedPreset ? matchedPreset.id : "ochre",
  };
}

export function resolveEffectivePolarity(polarity: ThemeMode | PolarityPreference): Polarity {
  const pref = normalizePolarityPreference(polarity);
  if (pref === "light" || pref === "dark" || pref === "neon") return pref;
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return "light";
  }
  return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

export function resolveEffectiveDarkMode(theme: ThemeMode): boolean {
  const resolved = resolveEffectivePolarity(theme);
  return resolved === "dark" || resolved === "neon";
}

export function applyAspectAppearance(next: Partial<AspectAppearanceState>): AspectAppearanceState {
  const current = readAspectAppearance();
  const polarity = normalizePolarityPreference(next.polarity ?? current.polarity);
  const seedHex = normalizeSeedHex(next.seedHex ?? current.seedHex);
  const harmony = normalizeHarmonyMode(next.harmony ?? current.harmony);

  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, polarity);
      window.localStorage.setItem(SEED_STORAGE_KEY, seedHex);
      window.localStorage.setItem(HARMONY_STORAGE_KEY, harmony);
    } catch {
      // Ignore storage quota or private browsing errors
    }
  }

  if (typeof document !== "undefined") {
    const root = document.documentElement;
    const resolved = resolveEffectivePolarity(polarity);
    const compiled = compileTheme({ seedHex, polarity: resolved, harmony });
    const vars = themeToCssVars(compiled);

    root.setAttribute("data-polarity", resolved);
    root.style.colorScheme = resolved === "light" ? "light" : "dark";
    root.style.setProperty("--asp-color-scheme", resolved === "light" ? "light" : "dark");

    root.classList.remove("dark", "light");
    if (resolved === "light") {
      root.classList.add("light");
    } else {
      root.classList.add("dark");
    }

    for (const [key, value] of Object.entries(vars)) {
      root.style.setProperty(key, value);
    }

    if (typeof window !== "undefined") {
      window.dispatchEvent(
        new CustomEvent("curio-aspect-change", {
          detail: { polarity: resolved, preference: polarity, seedHex, harmony },
        })
      );
    }
  }

  return { polarity, seedHex, harmony };
}

export function applyAppearance(theme: ThemeMode, accent: AccentPreset): void {
  const safeAccent = normalizeAccentPreset(accent);
  const current = readAspectAppearance();
  applyAspectAppearance({
    polarity: normalizePolarityPreference(theme),
    seedHex: LEGACY_ACCENT_HEX[safeAccent] ?? current.seedHex,
    harmony: current.harmony,
  });
}

export function subscribeSystemTheme(onChange: () => void): () => void {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return () => {};
  }
  const mq = window.matchMedia("(prefers-color-scheme: dark)");
  const handler = () => {
    const current = readAspectAppearance();
    if (current.polarity === "auto") {
      applyAspectAppearance(current);
    }
    onChange();
  };
  mq.addEventListener("change", handler);
  return () => mq.removeEventListener("change", handler);
}

/**
 * Compact synchronous bootstrap script for <head> to prevent theme/polarity FOUC
 * and keep Tailwind v4 `.dark` variant synchronized with Aspect `data-polarity`.
 */
export const APPEARANCE_BOOTSTRAP_SCRIPT = `
(function(){
  try{
    var t=localStorage.getItem('${THEME_STORAGE_KEY}')||'auto';
    var r=document.documentElement;
    var sysDark=window.matchMedia&&window.matchMedia('(prefers-color-scheme: dark)').matches;
    var resolved=(t==='light'||t==='dark'||t==='neon')?t:(sysDark?'dark':'light');
    r.setAttribute('data-polarity',resolved);
    r.style.colorScheme=(resolved==='light')?'light':'dark';
    r.classList.remove('dark','light');
    if(resolved==='light'){r.classList.add('light');}
    else{r.classList.add('dark');}
  }catch(e){}
})();
`;
