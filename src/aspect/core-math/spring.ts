/**
 * Aspect v8.0 Kinetic Physics & Choreography Equations
 * Exact closed-form Hookean damped harmonic oscillator solver across all 3 regimes:
 * - Underdamped (zeta < 1)
 * - Critically damped (|zeta - 1| < 1e-4)
 * - Overdamped (zeta > 1)
 */

export interface SpringParams {
  m: number;
  k: number;
  c: number;
  v0?: number;
}

export type SpringRegime = 'underdamped' | 'critical' | 'overdamped';

export interface CompiledSpring {
  m: number;
  k: number;
  c: number;
  v0: number;
  omega0: number;
  zeta: number;
  regime: SpringRegime;
  settleTimeMs: number;
  cssLinear: string;
  samples: Array<{ t: number; x: number }>;
}

export const SPRING_PRESETS: Record<'tactile' | 'spatial' | 'heavy' | 'ink', SpringParams> = {
  tactile: { m: 0.8, k: 460, c: 32, v0: 0 },
  spatial: { m: 1.1, k: 320, c: 30, v0: 0 },
  heavy: { m: 1.6, k: 210, c: 36, v0: 0 },
  ink: { m: 0.6, k: 600, c: 38, v0: 0 },
};

export function evaluateSpring(
  tSeconds: number,
  params: SpringParams
): { x: number; v: number } {
  if (tSeconds <= 0) return { x: 0, v: params.v0 ?? 0 };
  const { m, k, c } = params;
  const v0 = params.v0 ?? 0;
  const omega0 = Math.sqrt(k / m);
  const zeta = c / (2 * Math.sqrt(m * k));

  if (Math.abs(zeta - 1) < 1e-4) {
    // Critically damped: x(t) = 1 - e^(-w0*t) * [1 + (w0 - v0)*t]
    const e = Math.exp(-omega0 * tSeconds);
    const B = omega0 - v0;
    const x = 1 - e * (1 + B * tSeconds);
    const v = e * (omega0 * (1 + B * tSeconds) - B);
    return { x, v };
  }

  if (zeta < 1) {
    // Underdamped
    const wd = omega0 * Math.sqrt(1 - zeta * zeta);
    const e = Math.exp(-zeta * omega0 * tSeconds);
    const B = (zeta * omega0 - v0) / wd;
    const cosW = Math.cos(wd * tSeconds);
    const sinW = Math.sin(wd * tSeconds);
    const x = 1 - e * (cosW + B * sinW);
    const v = e * ((zeta * omega0 * cosW + wd * sinW) + B * (zeta * omega0 * sinW - wd * cosW));
    return { x, v };
  }

  // Overdamped
  const sq = omega0 * Math.sqrt(zeta * zeta - 1);
  const r1 = -zeta * omega0 + sq;
  const r2 = -zeta * omega0 - sq;
  // y(0) = -1, y'(0) = v0 => A + B = -1, r1*A + r2*B = v0
  const A = (v0 + r2) / (r1 - r2);
  const B = -1 - A;
  const e1 = Math.exp(r1 * tSeconds);
  const e2 = Math.exp(r2 * tSeconds);
  const x = 1 + A * e1 + B * e2;
  const v = A * r1 * e1 + B * r2 * e2;
  return { x, v };
}

export function compileSpring(params: SpringParams): CompiledSpring {
  const { m, k, c } = params;
  const v0 = params.v0 ?? 0;
  const omega0 = Math.sqrt(k / m);
  const zeta = c / (2 * Math.sqrt(m * k));
  const regime: SpringRegime =
    Math.abs(zeta - 1) < 0.02 ? 'critical' : zeta < 1 ? 'underdamped' : 'overdamped';

  // Find smallest T where |x(t) - 1| <= 0.004 and |v(t)| <= 0.02 for remainder of horizon
  let settleSec = 0.16;
  const maxHorizon = 1.6;
  const dt = 0.004;
  for (let t = maxHorizon; t >= 0.12; t -= dt) {
    const { x, v } = evaluateSpring(t, params);
    if (Math.abs(x - 1) > 0.004 || Math.abs(v) > 0.02) {
      settleSec = Math.min(maxHorizon, t + dt);
      break;
    }
  }
  const settleTimeMs = Math.min(1200, Math.max(140, Math.round(settleSec * 1000)));
  const settleHorizon = settleTimeMs / 1000;

  const linearPts: string[] = [];
  for (let i = 0; i <= 24; i++) {
    if (i === 24) {
      linearPts.push('1');
    } else {
      const t = (i / 24) * settleHorizon;
      linearPts.push(evaluateSpring(t, params).x.toFixed(3));
    }
  }

  const samples: Array<{ t: number; x: number }> = [];
  for (let i = 0; i <= 60; i++) {
    const t = (i / 60) * settleHorizon;
    samples.push({ t, x: evaluateSpring(t, params).x });
  }

  return {
    m,
    k,
    c,
    v0,
    omega0,
    zeta,
    regime,
    settleTimeMs,
    cssLinear: `linear(${linearPts.join(', ')})`,
    samples,
  };
}

/**
 * Fling-to-slot carousel momentum projection.
 */
export function projectFlingSlot(
  xCur: number,
  vRel: number,
  slotWidth: number,
  totalSlots: number,
  lambda = 4.2
): { targetIndex: number; projectedX: number } {
  if (totalSlots <= 0 || slotWidth <= 0) return { targetIndex: 0, projectedX: 0 };
  const projectedX = xCur + vRel / lambda;
  const rawIdx = Math.round(projectedX / slotWidth);
  const targetIndex = ((rawIdx % totalSlots) + totalSlots) % totalSlots;
  return { targetIndex, projectedX };
}

/**
 * Exponential stagger cascade capped at maxMs.
 */
export function computeStaggerDelays(
  count: number,
  tau0 = 32,
  gamma = 0.82,
  maxMs = 160
): number[] {
  const delays: number[] = [];
  let accum = 0;
  for (let i = 0; i < count; i++) {
    delays.push(Math.min(maxMs, Math.round(accum)));
    accum += tau0 * Math.pow(gamma, i);
  }
  return delays;
}
