/**
 * Generator 1: Strictly Convex Polar Fourier River-Stone Pebbles +
 * Wear-Weighted Logarithmic Area Scaling + 12-Iteration SDF Knolling Packer
 */

import { makePrng } from './prng';

export interface Point2D {
  x: number;
  y: number;
}

export interface FourierPebbleResult {
  path: string;
  vertices: Point2D[];
  a2: number;
  a3: number;
  phi2: number;
  phi3: number;
  requestedA2: number;
  requestedA3: number;
  wasClamped: boolean;
  convexityMetric: number;
}

export interface PebbleSafeBox {
  x: number;
  y: number;
  width: number;
  height: number;
  cx: number;
  cy: number;
  insetXFrac: number;
  insetYFrac: number;
  widthPercent: number;
  heightPercent: number;
  leftPercent: number;
  topPercent: number;
  maxLines: number;
}

export function generateFourierPebble(options: {
  seed: string;
  cx: number;
  cy: number;
  rx: number;
  ry: number;
  a2?: number | null;
  a3?: number | null;
  samples?: number;
}): FourierPebbleResult {
  const { seed, cx, cy, rx, ry, samples = 12 } = options;
  const rand = makePrng(seed);
  const phi2 = rand() * Math.PI * 2;
  const phi3 = rand() * Math.PI * 2;
  const requestedA2 = options.a2 != null ? options.a2 : 0.045 + rand() * 0.045;
  const requestedA3 = options.a3 != null ? options.a3 : 0.018 + rand() * 0.022;

  let a2 = requestedA2;
  let a3 = requestedA3;
  const rawMetric = 5 * Math.abs(a2) + 10 * Math.abs(a3);
  let wasClamped = false;

  if (rawMetric > 0.89) {
    const scale = 0.89 / rawMetric;
    a2 *= scale;
    a3 *= scale;
    wasClamped = true;
  }

  const pts: Point2D[] = [];
  for (let j = 0; j < samples; j++) {
    const theta = (j / samples) * Math.PI * 2;
    const factor = 1 + a2 * Math.cos(2 * theta + phi2) + a3 * Math.cos(3 * theta + phi3);
    pts.push({
      x: cx + rx * factor * Math.cos(theta),
      y: cy + ry * factor * Math.sin(theta),
    });
  }

  return {
    path: catmullRomClosedPath(pts),
    vertices: pts,
    a2,
    a3,
    phi2,
    phi3,
    requestedA2,
    requestedA3,
    wasClamped,
    convexityMetric: 5 * Math.abs(a2) + 10 * Math.abs(a3),
  };
}

/**
 * Build a closed Catmull-Rom cubic Bezier SVG path string from ordered contour vertices.
 */
export function catmullRomClosedPath(pts: readonly Point2D[]): string {
  const n = pts.length;
  if (n < 3) return '';
  let d = `M ${pts[0].x.toFixed(2)},${pts[0].y.toFixed(2)} `;
  for (let j = 0; j < n; j++) {
    const pPrev = pts[(j - 1 + n) % n];
    const pCur = pts[j];
    const pNext = pts[(j + 1) % n];
    const pNext2 = pts[(j + 2) % n];
    const c1x = pCur.x + (pNext.x - pPrev.x) / 6;
    const c1y = pCur.y + (pNext.y - pPrev.y) / 6;
    const c2x = pNext.x - (pNext2.x - pCur.x) / 6;
    const c2y = pNext.y - (pNext2.y - pCur.y) / 6;
    d += `C ${c1x.toFixed(2)},${c1y.toFixed(2)} ${c2x.toFixed(2)},${c2y.toFixed(2)} ${pNext.x.toFixed(2)},${pNext.y.toFixed(2)} `;
  }
  return d + 'Z';
}

/**
 * Sample a centered superellipse squircle contour (p=6.5 resting card shape).
 */
export function superellipseRing(
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  p = 6.5,
  samples = 32
): Point2D[] {
  const safeP = Math.max(1, p);
  const pts: Point2D[] = [];
  for (let j = 0; j < samples; j++) {
    const theta = (j / samples) * Math.PI * 2;
    const c = Math.cos(theta);
    const s = Math.sin(theta);
    const scale = Math.pow(
      Math.pow(Math.abs(c), safeP) + Math.pow(Math.abs(s), safeP),
      -1 / safeP
    );
    pts.push({ x: cx + rx * scale * c, y: cy + ry * scale * s });
  }
  return pts;
}

export interface SuperellipseFourierResult {
  vertices: Point2D[];
  path: string;
  a2: number;
  a3: number;
  phi2: number;
  phi3: number;
}

/**
 * Modulate a rounded superellipse base (p=3.6) with Aspect's odd-harmonic Fourier radius
 * so rectangular flagship tiles morph organically across all 4 edges without corner clipping.
 */
export function superellipseFourierRing(options: {
  seed: string;
  cx: number;
  cy: number;
  rx: number;
  ry: number;
  p?: number;
  a2?: number;
  a3?: number;
  samples?: number;
}): SuperellipseFourierResult {
  const { seed, cx, cy, rx, ry, p = 3.6, a2 = 0.044, a3 = 0.028, samples = 32 } = options;
  const meta = generateFourierPebble({ seed, cx, cy, rx, ry, a2, a3, samples });
  const safeP = Math.max(1, p);
  const vertices: Point2D[] = [];
  for (let j = 0; j < samples; j++) {
    const theta = (j / samples) * Math.PI * 2;
    const c = Math.cos(theta);
    const s = Math.sin(theta);
    const sqScale = Math.pow(
      Math.pow(Math.abs(c), safeP) + Math.pow(Math.abs(s), safeP),
      -1 / safeP
    );
    const fourier =
      1 +
      meta.a2 * Math.cos(2 * theta + meta.phi2) +
      meta.a3 * Math.cos(3 * theta + meta.phi3);
    const factor = sqScale * fourier;
    vertices.push({ x: cx + rx * factor * c, y: cy + ry * factor * s });
  }
  return {
    vertices,
    path: catmullRomClosedPath(vertices),
    a2: meta.a2,
    a3: meta.a3,
    phi2: meta.phi2,
    phi3: meta.phi3,
  };
}

/**
 * Linearly interpolate between matched resting squircle and Fourier pebble vertex rings
 * (t clamped to [0, 1]) and return the closed Catmull-Rom SVG path.
 */
export function morphSquircleToFourierPebble(
  sqPts: readonly Point2D[],
  pbPts: readonly Point2D[],
  t: number
): string {
  const clamped = Math.min(1, Math.max(0, Number.isFinite(t) ? t : 0));
  const count = Math.min(sqPts.length, pbPts.length);
  const lerped: Point2D[] = [];
  for (let i = 0; i < count; i++) {
    lerped.push({
      x: sqPts[i].x + (pbPts[i].x - sqPts[i].x) * clamped,
      y: sqPts[i].y + (pbPts[i].y - sqPts[i].y) * clamped,
    });
  }
  return catmullRomClosedPath(lerped);
}

/**
 * Evaluate exact polar Fourier radius r(theta) for a pebble contour.
 */
export function evaluateFourierRadius(
  theta: number,
  a2: number,
  a3: number,
  phi2: number,
  phi3: number
): number {
  return 1 + a2 * Math.cos(2 * theta + phi2) + a3 * Math.cos(3 * theta + phi3);
}

/**
 * Compute the largest safe inscribed axis-aligned reading box strictly inside
 * a strictly convex Fourier pebble so embedded typography never crosses a curved perimeter.
 */
export function computePebbleSafeBox(
  pebble: Pick<FourierPebbleResult, 'a2' | 'a3' | 'phi2' | 'phi3'>,
  options: {
    cx: number;
    cy: number;
    rx: number;
    ry: number;
    safety?: number;
    viewBoxWidth?: number;
    viewBoxHeight?: number;
  }
): PebbleSafeBox {
  const {
    cx,
    cy,
    rx,
    ry,
    safety = 1.0,
    viewBoxWidth = cx * 2,
    viewBoxHeight = cy * 2,
  } = options;
  const clampedSafety = Math.min(1.05, Math.max(0.5, safety));
  const radialMargin = 0.88 * clampedSafety;

  let bestScore = -1;
  let bestHw = rx * 0.5;
  let bestHh = ry * 0.45;

  for (let alpha = 0.58; alpha <= 0.9601; alpha += 0.02) {
    const corners = [alpha, Math.PI - alpha, Math.PI + alpha, -alpha];
    let rMin = Infinity;
    for (const theta of corners) {
      const r = evaluateFourierRadius(theta, pebble.a2, pebble.a3, pebble.phi2, pebble.phi3);
      if (r < rMin) rMin = r;
    }
    const s = Math.max(0.4, rMin * radialMargin);
    const hw = s * rx * Math.cos(alpha);
    const hh = s * ry * Math.sin(alpha);
    // Favor readable landscape/near-square proportions for 1-3 text lines
    const widthBias = Math.min(1.15, Math.max(0.85, hw / Math.max(1, hh)));
    const score = hw * hh * widthBias;
    if (score > bestScore) {
      bestScore = score;
      bestHw = hw;
      bestHh = hh;
    }
  }

  const width = bestHw * 2;
  const height = bestHh * 2;
  const x = cx - bestHw;
  const y = cy - bestHh;

  return {
    x,
    y,
    width,
    height,
    cx,
    cy,
    insetXFrac: bestHw / rx,
    insetYFrac: bestHh / ry,
    widthPercent: (width / viewBoxWidth) * 100,
    heightPercent: (height / viewBoxHeight) * 100,
    leftPercent: (x / viewBoxWidth) * 100,
    topPercent: (y / viewBoxHeight) * 100,
    maxLines: height >= 92 ? 3 : 2,
  };
}

/**
 * Determine whether a pebble caption belongs cleanly below the pebble silhouette
 * instead of inside the safe box (always below when paired with a cutout or < 180px).
 */
export function shouldPlaceCaptionBelow(options: {
  diameterPx: number;
  hasCutout?: boolean;
  labelLength?: number;
}): boolean {
  const { diameterPx, hasCutout = false, labelLength = 0 } = options;
  if (hasCutout) return true;
  if (diameterPx < 180) return true;
  if (labelLength > 26 && diameterPx < 240) return true;
  return false;
}

/**
 * Evaluate exact signed curvature kappa(theta) of r(theta) to verify strict convexity.
 */
export function evaluateFourierCurvature(
  theta: number,
  a2: number,
  a3: number,
  phi2: number,
  phi3: number
): number {
  const r = 1 + a2 * Math.cos(2 * theta + phi2) + a3 * Math.cos(3 * theta + phi3);
  const rp = -2 * a2 * Math.sin(2 * theta + phi2) - 3 * a3 * Math.sin(3 * theta + phi3);
  const rpp = -4 * a2 * Math.cos(2 * theta + phi2) - 9 * a3 * Math.cos(3 * theta + phi3);
  return r * r + 2 * rp * rp - r * rpp;
}

/**
 * Exact §5.3 wear-weighted logarithmic area -> effective Fourier base radius R0.
 */
export function computeWearRadius(
  wears: number,
  maxWears: number,
  minArea: number,
  maxArea: number,
  a2: number,
  a3: number
): number {
  const denom = Math.log(1 + Math.max(1, maxWears));
  const norm = Math.min(1, Math.max(0, Math.log(1 + Math.max(0, wears)) / denom));
  const area = minArea + (maxArea - minArea) * norm;
  return Math.sqrt(area / (Math.PI * (1 + 0.5 * (a2 * a2 + a3 * a3))));
}

export interface KnollingItemInput {
  id: string;
  radius: number;
}

export interface KnollingNode {
  id: string;
  x: number;
  y: number;
  radius: number;
}

/**
 * 12-iteration SDF repulsion + mild centroid attraction knolling cluster packer.
 * Keeps uniform d_gap channels with zero overlap.
 */
export function packKnollingClusters(
  items: readonly KnollingItemInput[],
  options: {
    gap?: number;
    iterations?: number;
    width: number;
    height: number;
  }
): KnollingNode[] {
  const gap = options.gap ?? 7;
  const iterations = options.iterations ?? 12;
  const cx = options.width * 0.5;
  const cy = options.height * 0.5;

  // Deterministic spiral seed placement so initial conditions are symmetric and collision-free
  const nodes: KnollingNode[] = items.map((item, idx) => {
    const angle = idx * 2.399963229728653; // golden angle
    const dist = idx === 0 ? 0 : item.radius * 1.15 + idx * 14;
    return {
      id: item.id,
      x: cx + Math.cos(angle) * dist,
      y: cy + Math.sin(angle) * dist,
      radius: item.radius,
    };
  });

  for (let iter = 0; iter < iterations; iter++) {
    // 1. Mild attraction toward cluster centroid
    for (const n of nodes) {
      n.x += (cx - n.x) * 0.14;
      n.y += (cy - n.y) * 0.14;
    }

    // 2. Pairwise SDF repulsion enforcing d_ij >= r_i + r_j + gap
    for (let i = 0; i < nodes.length; i++) {
      for (let j = i + 1; j < nodes.length; j++) {
        const a = nodes[i];
        const b = nodes[j];
        let dx = b.x - a.x;
        let dy = b.y - a.y;
        let dist = Math.hypot(dx, dy);
        if (dist < 1e-4) {
          dx = 1;
          dy = 0;
          dist = 1;
        }
        const minDist = a.radius + b.radius + gap;
        if (dist < minDist) {
          const overlap = minDist - dist;
          const ux = dx / dist;
          const uy = dy / dist;
          const shift = overlap * 0.55;
          a.x -= ux * shift;
          a.y -= uy * shift;
          b.x += ux * shift;
          b.y += uy * shift;
        }
      }
    }

    // 3. Soft boundary clamping inside stage
    for (const n of nodes) {
      const margin = n.radius + gap;
      n.x = Math.min(options.width - margin, Math.max(margin, n.x));
      n.y = Math.min(options.height - margin, Math.max(margin, n.y));
    }
  }

  // Final overlap cleanup pass to guarantee exact >= gap clearance after boundary clamp
  for (let pass = 0; pass < 6; pass++) {
    for (let i = 0; i < nodes.length; i++) {
      for (let j = i + 1; j < nodes.length; j++) {
        const a = nodes[i];
        const b = nodes[j];
        let dx = b.x - a.x;
        let dy = b.y - a.y;
        let dist = Math.hypot(dx, dy);
        if (dist < 1e-4) {
          dx = 1;
          dy = 0;
          dist = 1;
        }
        const minDist = a.radius + b.radius + gap;
        if (dist < minDist) {
          const push = (minDist - dist) * 0.52;
          a.x -= (dx / dist) * push;
          a.y -= (dy / dist) * push;
          b.x += (dx / dist) * push;
          b.y += (dy / dist) * push;
        }
      }
    }
  }

  return nodes;
}
