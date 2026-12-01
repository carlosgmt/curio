import { describe, expect, it } from "bun:test";
import {
  ACCENT_PRESETS,
  normalizeAccentPreset,
  normalizeThemeMode,
} from "@/lib/theme/appearance";

describe("appearance helpers", () => {
  it("defines viridian as default and includes prussian + sartorial presets", () => {
    expect(ACCENT_PRESETS[0].id).toBe("viridian");
    expect(ACCENT_PRESETS.map((p) => p.id)).toEqual([
      "viridian",
      "prussian",
      "sienna",
      "oxblood",
      "slate",
    ]);
  });

  it("normalizes unknown theme and accent values safely", () => {
    expect(normalizeThemeMode("dark")).toBe("dark");
    expect(normalizeThemeMode("light")).toBe("light");
    expect(normalizeThemeMode("system")).toBe("system");
    expect(normalizeThemeMode("invalid")).toBe("system");

    expect(normalizeAccentPreset("prussian")).toBe("prussian");
    expect(normalizeAccentPreset("unknown")).toBe("viridian");
  });
});
