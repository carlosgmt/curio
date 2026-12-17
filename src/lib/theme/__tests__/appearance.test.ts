import { describe, expect, it } from "bun:test";
import {
  ACCENT_PRESETS,
  CURIO_SEED_PRESETS,
  DEFAULT_HARMONY,
  DEFAULT_SEED_HEX,
  normalizeAccentPreset,
  normalizeHarmonyMode,
  normalizePolarityPreference,
  normalizeSeedHex,
  normalizeThemeMode,
} from "@/lib/theme/appearance";

describe("appearance helpers", () => {
  it("defines archival ochre (#C88E3E) and split harmony as Curio Aspect defaults", () => {
    expect(DEFAULT_SEED_HEX).toBe("#C88E3E");
    expect(DEFAULT_HARMONY).toBe("split");
    expect(CURIO_SEED_PRESETS[0]).toEqual({
      id: "ochre",
      label: "Archival Ochre",
      hex: "#C88E3E",
    });
    expect(ACCENT_PRESETS[0].id).toBe("ochre");
    expect(ACCENT_PRESETS.map((p) => p.id)).toEqual([
      "ochre",
      "viridian",
      "prussian",
      "sienna",
      "oxblood",
      "slate",
    ]);
  });

  it("normalizes polarity, theme, seed hex, harmony, and accent values safely", () => {
    expect(normalizePolarityPreference("auto")).toBe("auto");
    expect(normalizePolarityPreference("system")).toBe("auto");
    expect(normalizePolarityPreference("light")).toBe("light");
    expect(normalizePolarityPreference("dark")).toBe("dark");
    expect(normalizePolarityPreference("neon")).toBe("neon");
    expect(normalizePolarityPreference("invalid")).toBe("auto");

    expect(normalizeThemeMode("dark")).toBe("dark");
    expect(normalizeThemeMode("light")).toBe("light");
    expect(normalizeThemeMode("neon")).toBe("neon");
    expect(normalizeThemeMode("system")).toBe("system");
    expect(normalizeThemeMode("invalid")).toBe("auto");

    expect(normalizeSeedHex("#c88e3e")).toBe("#C88E3E");
    expect(normalizeSeedHex("1b5e46")).toBe("#1B5E46");
    expect(normalizeSeedHex("not-hex")).toBe("#C88E3E");

    expect(normalizeHarmonyMode("split")).toBe("split");
    expect(normalizeHarmonyMode("thermal")).toBe("thermal");
    expect(normalizeHarmonyMode("bogus")).toBe("split");

    expect(normalizeAccentPreset("prussian")).toBe("prussian");
    expect(normalizeAccentPreset("unknown")).toBe("ochre");
  });
});
