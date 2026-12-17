/**
 * Generator 2 & 3: Curvature-Safe Open-Contour Calligraphic Brush-Ribbon Compiler
 * + Two-Plate Risograph Misregistration Vector
 */

import type { Point2D } from './pebble';
import { makePrng } from './prng';

export function sampleArcPoints(
  cx: number,
  cy: number,
  r: number,
  startAngle: number,
  endAngle: number,
  steps = 28
): Point2D[] {
  const pts: Point2D[] = [];
  for (let i = 0; i <= steps; i++) {
    const a = startAngle + (endAngle - startAngle) * (i / steps);
    pts.push({ x: cx + r * Math.cos(a), y: cy + r * Math.sin(a) });
  }
  return pts;
}

export function sampleLinePoints(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  steps = 10
): Point2D[] {
  const pts: Point2D[] = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    pts.push({ x: x1 + (x2 - x1) * t, y: y1 + (y2 - y1) * t });
  }
  return pts;
}

/**
 * Resample a polyline to uniform arc-length intervals.
 */
export function resamplePolyline(
  points: readonly Point2D[],
  count: number,
  closed = false
): Point2D[] {
  if (points.length < 2 || count < 2) return points.slice();
  const src = closed ? [...points, points[0]] : [...points];
  const cum: number[] = [0];
  let total = 0;
  for (let i = 1; i < src.length; i++) {
    total += Math.hypot(src[i].x - src[i - 1].x, src[i].y - src[i - 1].y);
    cum.push(total);
  }
  if (total < 1e-6) return points.slice(0, count);

  const out: Point2D[] = [];
  const denom = closed ? count : count - 1;
  let seg = 0;
  for (let i = 0; i < count; i++) {
    const target = (i / denom) * total;
    while (seg < cum.length - 2 && cum[seg + 1] < target) {
      seg++;
    }
    const segLen = cum[seg + 1] - cum[seg];
    const alpha = segLen > 1e-6 ? (target - cum[seg]) / segLen : 0;
    out.push({
      x: src[seg].x + (src[seg + 1].x - src[seg].x) * alpha,
      y: src[seg].y + (src[seg + 1].y - src[seg].y) * alpha,
    });
  }
  return out;
}

/**
 * Curvature-Safe Open-Contour Excision (Gestalt Gap):
 * Computes discrete curvature along a closed or open skeleton path and excises
 * the window of width gapRatio minimizing integrated curvature, preserving
 * semantic corners and junctions.
 */
export function exciseOpenContour(
  points: readonly Point2D[],
  gapRatio = 0.23,
  closed = true
): { points: Point2D[]; excisionIndex: number; minCurvature: number } {
  const N = Math.max(24, points.length);
  const resampled = resamplePolyline(points, N, closed);
  const kappas: number[] = [];

  for (let i = 0; i < N; i++) {
    if (!closed && (i === 0 || i === N - 1)) {
      kappas.push(1e6);
      continue;
    }
    const pPrev = resampled[(i - 1 + N) % N];
    const pCur = resampled[i];
    const pNext = resampled[(i + 1) % N];

    const v1x = pCur.x - pPrev.x;
    const v1y = pCur.y - pPrev.y;
    const v2x = pNext.x - pCur.x;
    const v2y = pNext.y - pCur.y;
    const l1 = Math.hypot(v1x, v1y) || 1;
    const l2 = Math.hypot(v2x, v2y) || 1;
    const cross = Math.abs(v1x * v2y - v1y * v2x);
    const dot = v1x * v2x + v1y * v2y;
    const angle = Math.atan2(cross, dot);
    kappas.push(angle / (0.5 * (l1 + l2)));
  }

  const gapCount = Math.max(2, Math.min(N - 3, Math.round(N * gapRatio)));
  let bestStart = 0;
  let bestScore = Infinity;

  if (closed) {
    for (let start = 0; start < N; start++) {
      let score = 0;
      for (let k = 0; k < gapCount; k++) {
        score += kappas[(start + k) % N];
      }
      if (score < bestScore) {
        bestScore = score;
        bestStart = start;
      }
    }
    const surviving: Point2D[] = [];
    const gapEnd = (bestStart + gapCount) % N;
    const keepCount = N - gapCount;
    for (let i = 0; i <= keepCount; i++) {
      surviving.push(resampled[(gapEnd + i) % N]);
    }
    return {
      points: surviving,
      excisionIndex: bestStart,
      minCurvature: bestScore / gapCount,
    };
  } else {
    // For open paths, avoid breaking interior junctions; trim lowest-curvature segment near an end
    const startScore = kappas.slice(1, 1 + gapCount).reduce((a, b) => a + b, 0);
    const endScore = kappas.slice(N - 1 - gapCount, N - 1).reduce((a, b) => a + b, 0);
    if (startScore <= endScore) {
      return {
        points: resampled.slice(gapCount),
        excisionIndex: 0,
        minCurvature: startScore / gapCount,
      };
    }
    return {
      points: resampled.slice(0, N - gapCount),
      excisionIndex: N - gapCount,
      minCurvature: endScore / gapCount,
    };
  }
}

function appendCatmullRomChain(pts: readonly Point2D[]): string {
  const n = pts.length;
  if (n < 2) return '';
  if (n === 2) return `L ${pts[1].x.toFixed(2)},${pts[1].y.toFixed(2)} `;
  let seg = '';
  for (let i = 0; i < n - 1; i++) {
    const p0 = pts[Math.max(0, i - 1)];
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const p3 = pts[Math.min(n - 1, i + 2)];
    const c1x = p1.x + (p2.x - p0.x) / 6;
    const c1y = p1.y + (p2.y - p0.y) / 6;
    const c2x = p2.x - (p3.x - p1.x) / 6;
    const c2y = p2.y - (p3.y - p1.y) / 6;
    seg += `C ${c1x.toFixed(2)},${c1y.toFixed(2)} ${c2x.toFixed(2)},${c2y.toFixed(2)} ${p2.x.toFixed(2)},${p2.y.toFixed(2)} `;
  }
  return seg;
}

/**
 * Compile an open skeleton polyline into a closed calligraphic ribbon SVG path
 * with 2-harmonic hand drift, 35° broad-nib width envelope, miter-safe corners
 * (preventing bowties), smooth Catmull-Rom cubic curves, and true semicircular SVG arc end-caps.
 */
export function buildCalligraphicRibbon(
  points: readonly Point2D[],
  options: {
    wMin?: number;
    wMax?: number;
    nibDeg?: number;
    driftAmp?: number;
    seed?: string;
  } = {}
): string {
  if (points.length < 2) return '';
  const wMin = options.wMin ?? 0.85;
  const wMax = options.wMax ?? 2.45;
  const nibRad = ((options.nibDeg ?? 35) * Math.PI) / 180;
  const driftAmp = options.driftAmp ?? 0.34;
  const rand = makePrng(options.seed ?? 'ink');
  const psi1 = rand() * Math.PI * 2;
  const psi2 = rand() * Math.PI * 2;

  const N = points.length;
  const drifted: Point2D[] = [];
  const tangents: Point2D[] = [];

  for (let i = 0; i < N; i++) {
    const t = i / (N - 1);
    const pPrev = points[Math.max(0, i - 1)];
    const pNext = points[Math.min(N - 1, i + 1)];
    let dx = pNext.x - pPrev.x;
    let dy = pNext.y - pPrev.y;
    const len = Math.hypot(dx, dy) || 1;
    dx /= len;
    dy /= len;
    const nx = -dy;
    const ny = dx;

    // Zero drift right at endpoints so start/end pins stay accurate
    const env = Math.sin(Math.PI * t);
    const drift =
      driftAmp *
      env *
      (0.65 * Math.sin(2 * Math.PI * t + psi1) + 0.35 * Math.sin(5 * Math.PI * t + psi2));
    drifted.push({ x: points[i].x + nx * drift, y: points[i].y + ny * drift });
    tangents.push({ x: dx, y: dy });
  }

  const leftPts: Point2D[] = [];
  const rightPts: Point2D[] = [];
  let startR = wMin * 0.5;
  let endR = wMin * 0.5;

  for (let i = 0; i < N; i++) {
    const t = i / (N - 1);
    const taper = Math.pow(Math.sin(Math.PI * t), 0.75);
    const tan = tangents[i];
    const tanAngle = Math.atan2(tan.y, tan.x);
    const nibFactor = (1 + 0.35 * Math.cos(2 * (tanAngle - nibRad))) / 1.35;
    const halfW = (wMin + (wMax - wMin) * taper * nibFactor) * 0.5;
    if (i === 0) startR = halfW;
    if (i === N - 1) endR = halfW;

    if (i === 0 || i === N - 1) {
      const nx = -tan.y;
      const ny = tan.x;
      leftPts.push({ x: drifted[i].x + nx * halfW, y: drifted[i].y + ny * halfW });
      rightPts.push({ x: drifted[i].x - nx * halfW, y: drifted[i].y - ny * halfW });
      continue;
    }

    // Miter-clamped offset for sharp interior corners (prevents inner-bend bowties)
    const pPrev = drifted[i - 1];
    const pCur = drifted[i];
    const pNext = drifted[i + 1];
    let t1x = pCur.x - pPrev.x;
    let t1y = pCur.y - pPrev.y;
    const l1 = Math.hypot(t1x, t1y) || 1;
    t1x /= l1;
    t1y /= l1;

    let t2x = pNext.x - pCur.x;
    let t2y = pNext.y - pCur.y;
    const l2 = Math.hypot(t2x, t2y) || 1;
    t2x /= l2;
    t2y /= l2;

    const n1x = -t1y;
    const n1y = t1x;
    const n2x = -t2y;
    const n2y = t2x;

    let mx = n1x + n2x;
    let my = n1y + n2y;
    const mLen = Math.hypot(mx, my);

    if (mLen < 1e-4) {
      leftPts.push({ x: pCur.x + n1x * halfW, y: pCur.y + n1y * halfW });
      rightPts.push({ x: pCur.x - n1x * halfW, y: pCur.y - n1y * halfW });
    } else {
      mx /= mLen;
      my /= mLen;
      const denom = mx * n1x + my * n1y;
      const miterRatio = denom > 0.25 ? 1 / denom : 4.0;
      const cross = t1x * t2y - t1y * t2x;

      if (miterRatio > 1.55) {
        // Bevel the outer bend and clamp the inner bend so no bowtie occurs
        if (cross >= 0) {
          leftPts.push({ x: pCur.x + mx * halfW * 1.0, y: pCur.y + my * halfW * 1.0 });
          rightPts.push({ x: pCur.x - n1x * halfW, y: pCur.y - n1y * halfW });
          rightPts.push({ x: pCur.x - n2x * halfW, y: pCur.y - n2y * halfW });
        } else {
          leftPts.push({ x: pCur.x + n1x * halfW, y: pCur.y + n1y * halfW });
          leftPts.push({ x: pCur.x + n2x * halfW, y: pCur.y + n2y * halfW });
          rightPts.push({ x: pCur.x - mx * halfW * 1.0, y: pCur.y - my * halfW * 1.0 });
        }
      } else {
        const clampedLen = halfW * miterRatio;
        leftPts.push({ x: pCur.x + mx * clampedLen, y: pCur.y + my * clampedLen });
        rightPts.push({ x: pCur.x - mx * clampedLen, y: pCur.y - my * clampedLen });
      }
    }
  }

  // Build closed SVG contour using smooth Catmull-Rom cubic curves and semicircular SVG Arc end-caps
  let d = `M ${leftPts[0].x.toFixed(2)},${leftPts[0].y.toFixed(2)} `;
  d += appendCatmullRomChain(leftPts);
  const endRStr = Math.max(0.1, endR).toFixed(2);
  const lastRight = rightPts[rightPts.length - 1];
  d += `A ${endRStr},${endRStr} 0 0,0 ${lastRight.x.toFixed(2)},${lastRight.y.toFixed(2)} `;
  d += appendCatmullRomChain([...rightPts].reverse());
  const startRStr = Math.max(0.1, startR).toFixed(2);
  d += `A ${startRStr},${startRStr} 0 0,0 ${leftPts[0].x.toFixed(2)},${leftPts[0].y.toFixed(2)} Z`;
  return d;
}

/**
 * Generator 3: Two-Plate Risograph Stencil Misregistration Vector.
 * d in [dMin, dMax], psi in [25°, 55°] U [205°, 235°].
 */
export function computeRisographOffset(
  seed: string,
  dMin = 1.5,
  dMax = 2.8
): { dx: number; dy: number; distance: number; angleDeg: number } {
  const rand = makePrng(`riso:${seed}`);
  const distance = dMin + (dMax - dMin) * rand();
  const baseSector = rand() < 0.5 ? 25 : 205;
  const angleDeg = baseSector + rand() * 30;
  const rad = (angleDeg * Math.PI) / 180;
  return {
    dx: distance * Math.cos(rad),
    dy: -distance * Math.sin(rad),
    distance,
    angleDeg,
  };
}
