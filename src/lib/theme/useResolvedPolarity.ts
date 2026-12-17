"use client";

import { useEffect, useState } from "react";
import type { Polarity } from "@/aspect/core-math";

function readDomPolarity(): Polarity {
  if (typeof document === "undefined") return "light";
  const attr = document.documentElement.getAttribute("data-polarity");
  if (attr === "dark" || attr === "neon" || attr === "light") return attr;
  return document.documentElement.classList.contains("dark") ? "dark" : "light";
}

/**
 * Subscribes to Aspect polarity changes (`light` | `dark` | `neon`) on `<html data-polarity>`
 * while keeping SSR hydration deterministic on initial render (`light`).
 */
export function useResolvedPolarity(): Polarity {
  const [polarity, setPolarity] = useState<Polarity>("light");

  useEffect(() => {
    const sync = () => setPolarity(readDomPolarity());
    sync();

    window.addEventListener("curio-aspect-change", sync);
    const observer = new MutationObserver(sync);
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-polarity", "class"],
    });
    return () => {
      window.removeEventListener("curio-aspect-change", sync);
      observer.disconnect();
    };
  }, []);

  return polarity;
}
