"use client";

import {
  compileDuotonePebble,
  compilePastelPebble,
  generateFourierPebble,
  type Polarity,
} from "@/aspect/core-math";

export function readDomPolaritySafe(): Polarity {
  if (typeof document === "undefined") return "light";
  const attr = document.documentElement.getAttribute("data-polarity");
  if (attr === "light" || attr === "dark" || attr === "neon") return attr;
  const cl = document.documentElement.classList;
  if (cl.contains("dark")) return "dark";
  if (cl.contains("light")) return "light";
  return typeof window !== "undefined" &&
    window.matchMedia?.("(prefers-color-scheme: dark)").matches
    ? "dark"
    : "light";
}

export function resolveCellarAgingHex(
  agingClass: string | null | undefined,
  polarity: Polarity
): string {
  if (agingClass === "peak") return polarity === "neon" ? "#2BFF88" : "#38503B";
  if (agingClass === "improve") return polarity === "neon" ? "#FFB703" : "#C88E3E";
  if (agingClass === "fresh") return polarity === "neon" ? "#00E5FF" : "#2D4256";
  return polarity === "neon" ? "#FFB703" : "#C88E3E";
}

export function createPlanarPebbleCanvas(opts: {
  seed: string;
  colorHex: string;
  polarity: Polarity;
  variant?: "duotone" | "pastel";
  size?: number;
}): HTMLCanvasElement {
  const size = opts.size ?? 320;
  const variant = opts.variant ?? "duotone";
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;

  const ctx = canvas.getContext("2d");
  if (!ctx) return canvas;

  const pebble = generateFourierPebble({
    seed: opts.seed,
    cx: size * 0.5,
    cy: size * 0.5,
    rx: size * 0.38,
    ry: size * 0.41,
  });

  const path = new Path2D(pebble.path);

  if (variant === "duotone") {
    const [startHex, endHex] = compileDuotonePebble(
      [opts.colorHex],
      opts.polarity,
      "tonal-1"
    );
    const grad = ctx.createLinearGradient(0, 0, size, size);
    grad.addColorStop(0, startHex);
    grad.addColorStop(1, endHex);
    ctx.fillStyle = grad;
  } else {
    ctx.fillStyle = compilePastelPebble(opts.colorHex, opts.polarity);
  }

  ctx.fill(path);
  return canvas;
}
