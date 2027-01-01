"use client";

import React, { useEffect, useMemo, useState } from "react";
import { AspectThemeContext } from "@/aspect/react";
import { compileTheme, type HarmonyMode } from "@/aspect/core-math";
import {
  DEFAULT_HARMONY,
  DEFAULT_SEED_HEX,
  readAspectAppearance,
  type PolarityPreference,
} from "@/lib/theme/appearance";
import { useResolvedPolarity } from "@/lib/theme/useResolvedPolarity";

export function CurioAspectContextBridge({ children }: { children: React.ReactNode }) {
  const [polarity, setPolarity] = useState<PolarityPreference>("auto");
  const [seedHex, setSeedHex] = useState<string>(DEFAULT_SEED_HEX);
  const [harmony, setHarmony] = useState<HarmonyMode>(DEFAULT_HARMONY);
  const resolvedPolarity = useResolvedPolarity();

  useEffect(() => {
    const sync = () => {
      const next = readAspectAppearance();
      setPolarity(next.polarity);
      setSeedHex(next.seedHex);
      setHarmony(next.harmony);
    };
    sync();

    window.addEventListener("curio-aspect-change", sync);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener("curio-aspect-change", sync);
      window.removeEventListener("storage", sync);
    };
  }, []);

  const ctxValue = useMemo(
    () => ({
      seedHex,
      polarity,
      resolvedPolarity,
      harmony,
      theme: compileTheme({ seedHex, polarity: resolvedPolarity, harmony }),
    }),
    [seedHex, polarity, resolvedPolarity, harmony]
  );

  return <AspectThemeContext.Provider value={ctxValue}>{children}</AspectThemeContext.Provider>;
}
