export type ThemeMode = "system" | "light" | "dark";

export type AccentPreset = "viridian" | "prussian" | "sienna" | "oxblood" | "slate";

export interface AccentPresetMeta {
  id: AccentPreset;
  label: string;
  description: string;
  lightSwatch: string;
  darkSwatch: string;
}

export const THEME_STORAGE_KEY = "curio_theme";
export const ACCENT_STORAGE_KEY = "curio_accent";

export const ACCENT_PRESETS: AccentPresetMeta[] = [
  {
    id: "viridian",
    label: "Viridian Library",
    description: "Archival botanical green paired with warm parchment",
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

const VALID_THEMES = new Set<ThemeMode>(["system", "light", "dark"]);
const VALID_ACCENTS = new Set<AccentPreset>(ACCENT_PRESETS.map((a) => a.id));

export function normalizeThemeMode(value: string | null | undefined): ThemeMode {
  if (value && VALID_THEMES.has(value as ThemeMode)) {
    return value as ThemeMode;
  }
  return "system";
}

export function normalizeAccentPreset(value: string | null | undefined): AccentPreset {
  if (value && VALID_ACCENTS.has(value as AccentPreset)) {
    return value as AccentPreset;
  }
  return "viridian";
}

export function readAppearance(): { theme: ThemeMode; accent: AccentPreset } {
  if (typeof window === "undefined") {
    return { theme: "system", accent: "viridian" };
  }
  try {
    return {
      theme: normalizeThemeMode(window.localStorage.getItem(THEME_STORAGE_KEY)),
      accent: normalizeAccentPreset(window.localStorage.getItem(ACCENT_STORAGE_KEY)),
    };
  } catch {
    return { theme: "system", accent: "viridian" };
  }
}

export function resolveEffectiveDarkMode(theme: ThemeMode): boolean {
  if (theme === "dark") return true;
  if (theme === "light") return false;
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return false;
  }
  return window.matchMedia("(prefers-color-scheme: dark)").matches;
}

export function applyAppearance(theme: ThemeMode, accent: AccentPreset): void {
  const safeTheme = normalizeThemeMode(theme);
  const safeAccent = normalizeAccentPreset(accent);

  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, safeTheme);
      window.localStorage.setItem(ACCENT_STORAGE_KEY, safeAccent);
    } catch {
      // Ignore storage quota or private browsing errors
    }
  }

  if (typeof document === "undefined") return;

  const root = document.documentElement;
  const isDark = resolveEffectiveDarkMode(safeTheme);

  root.classList.remove("dark", "light");
  if (safeTheme === "dark") {
    root.classList.add("dark");
  } else if (safeTheme === "light") {
    root.classList.add("light");
  } else if (isDark) {
    root.classList.add("dark");
  }

  if (safeAccent === "viridian") {
    root.removeAttribute("data-accent");
  } else {
    root.setAttribute("data-accent", safeAccent);
  }
}

export function subscribeSystemTheme(onChange: () => void): () => void {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return () => {};
  }
  const mq = window.matchMedia("(prefers-color-scheme: dark)");
  const handler = () => {
    const current = readAppearance();
    if (current.theme === "system") {
      applyAppearance("system", current.accent);
    }
    onChange();
  };
  mq.addEventListener("change", handler);
  return () => mq.removeEventListener("change", handler);
}

/**
 * Compact synchronous bootstrap script for <head> to prevent theme/accent FOUC
 * and keep Tailwind v4 `.dark` variant synchronized with localStorage preferences.
 */
export const APPEARANCE_BOOTSTRAP_SCRIPT = `
(function(){
  try{
    var t=localStorage.getItem('${THEME_STORAGE_KEY}')||'system';
    var a=localStorage.getItem('${ACCENT_STORAGE_KEY}')||'viridian';
    var r=document.documentElement;
    var sysDark=window.matchMedia&&window.matchMedia('(prefers-color-scheme: dark)').matches;
    r.classList.remove('dark','light');
    if(t==='dark'){r.classList.add('dark');}
    else if(t==='light'){r.classList.add('light');}
    else if(sysDark){r.classList.add('dark');}
    if(a&&a!=='viridian'){r.setAttribute('data-accent',a);}
    else{r.removeAttribute('data-accent');}
  }catch(e){}
})();
`;
