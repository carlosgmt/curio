/**
 * Aspect v8.0 Hand-Inked Unfinished Brush-Pen Glyph Library (Board 05 v5.0 Style)
 * Every icon compiles deterministically via curvature-safe open-contour excision +
 * 35° broad-nib calligraphic ribbon rendering with semicircular SVG A end-caps.
 */

import {
  buildCalligraphicRibbon,
  exciseOpenContour,
  sampleArcPoints,
  sampleLinePoints,
} from './brush';
import type { Point2D } from './pebble';

export const ASPECT_GLYPH_NAMES = [
  'search',
  'intent',
  'ledger',
  'closet',
  'savor',
  'memory',
  'home',
  'nature',
  'wine',
  'vinyl',
  'calendar',
  'menu',
  'mic',
  'chevron-down',
  'chevron-left',
  'chevron-right',
  'close',
  'spark',
  // Everyday UI action glyphs (v8.6)
  'check',
  'plus',
  'minus',
  'settings',
  'edit',
  'trash',
  'share',
  'filter',
  'refresh',
  'copy',
  'external',
  'sun',
  'moon',
  'eye',
  'alert',
  'info',
] as const;

export type AspectGlyphName = (typeof ASPECT_GLYPH_NAMES)[number];

export interface GlyphCompileOptions {
  gapRatio?: number;
  wMin?: number;
  wMax?: number;
  nibDeg?: number;
  driftAmp?: number;
}

export interface StrokeSpec {
  pts: Point2D[];
  excise?: boolean;
  closed?: boolean;
  wScale?: number;
}

function buildSkeleton(name: AspectGlyphName): StrokeSpec[] {
  switch (name) {
    case 'search':
      return [
        { pts: sampleArcPoints(13.5, 13.5, 7.2, 0, Math.PI * 2, 32), excise: true, closed: true },
        { pts: sampleLinePoints(19, 19, 26.5, 26.5, 10), wScale: 1.08 },
      ];
    case 'intent':
      return [
        { pts: sampleArcPoints(16, 16, 9.8, 0, Math.PI * 2, 32), excise: true, closed: true },
        { pts: sampleLinePoints(11, 16, 14.8, 20, 8), wScale: 1.04 },
        { pts: sampleLinePoints(14.8, 20, 23.2, 9.8, 10), wScale: 1.06 },
      ];
    case 'ledger':
      return [
        { pts: sampleLinePoints(6, 23, 12, 16.5, 8), wScale: 1.0 },
        { pts: sampleLinePoints(12, 16.5, 17.5, 19.2, 6), wScale: 0.96 },
        { pts: sampleLinePoints(17.5, 19.2, 26, 9, 10), wScale: 1.05 },
        { pts: sampleLinePoints(6, 26.5, 25, 26.5, 10), wScale: 0.85 },
      ];
    case 'closet':
      return [
        { pts: sampleArcPoints(16, 9, 2.8, Math.PI, Math.PI * 2.25, 14), wScale: 0.9 },
        { pts: sampleLinePoints(16, 12, 5.5, 21.5, 8) },
        { pts: sampleLinePoints(5.5, 21.5, 24.5, 21.5, 12) },
        { pts: sampleLinePoints(16, 12, 26.5, 21.5, 8), wScale: 0.95 },
      ];
    case 'savor':
      return [
        { pts: sampleLinePoints(8, 14, 24, 14, 10) },
        { pts: sampleArcPoints(16, 17.5, 7.6, 0.08, Math.PI - 0.35, 22) },
        { pts: sampleLinePoints(12.5, 10.5, 13.2, 6, 6), wScale: 0.8 },
        { pts: sampleLinePoints(19, 10.5, 19.7, 6, 6), wScale: 0.8 },
      ];
    case 'memory':
      return [
        { pts: sampleLinePoints(6, 9, 15.5, 11, 8) },
        { pts: sampleLinePoints(15.5, 11, 15.5, 25, 8) },
        { pts: sampleLinePoints(15.5, 25, 6, 23, 8) },
        { pts: sampleLinePoints(16.5, 11, 26, 9, 8) },
        { pts: sampleLinePoints(26, 9, 26, 23, 8) },
      ];
    case 'home':
      return [
        { pts: sampleLinePoints(5.5, 15, 16, 6.2, 8), wScale: 1.05 },
        { pts: sampleLinePoints(16, 6.2, 26.5, 15, 8), wScale: 1.05 },
        { pts: sampleLinePoints(8.5, 15.5, 8.5, 25.5, 8) },
        { pts: sampleLinePoints(8.5, 25.5, 23.5, 25.5, 10) },
        { pts: sampleLinePoints(23.5, 25.5, 23.5, 17, 6) },
      ];
    case 'nature':
      return [
        {
          pts: sampleArcPoints(16, 19, 10.5, -Math.PI * 0.88, -Math.PI * 0.14, 22),
          wScale: 1.0,
        },
        { pts: sampleLinePoints(16, 26.5, 16, 12.5, 10), wScale: 0.9 },
        { pts: sampleLinePoints(16, 20.5, 11, 14, 6), wScale: 0.78 },
        { pts: sampleLinePoints(16, 19.5, 21, 14, 6), wScale: 0.78 },
      ];
    case 'wine':
      return [
        { pts: sampleLinePoints(10, 6.5, 22, 6.5, 8) },
        { pts: sampleArcPoints(16, 12.5, 6.2, -0.08, Math.PI * 0.82, 16) },
        { pts: sampleLinePoints(16, 19, 16, 26.5, 8), wScale: 0.92 },
        { pts: sampleLinePoints(11.5, 26.5, 20.5, 26.5, 6), wScale: 0.88 },
      ];
    case 'vinyl':
      return [
        { pts: sampleArcPoints(16, 16, 10.2, 0, Math.PI * 2, 32), excise: true, closed: true },
        { pts: sampleArcPoints(16, 16, 4.2, 0.25, Math.PI * 1.78, 16), wScale: 0.85 },
      ];
    case 'calendar':
      return [
        {
          pts: [
            ...sampleLinePoints(6.5, 9.5, 25.5, 9.5, 10),
            ...sampleLinePoints(25.5, 9.5, 25.5, 25.5, 10),
            ...sampleLinePoints(25.5, 25.5, 6.5, 25.5, 10),
            ...sampleLinePoints(6.5, 25.5, 6.5, 12, 8),
          ],
          excise: true,
          closed: false,
        },
        { pts: sampleLinePoints(11.5, 6.2, 11.5, 11.5, 5), wScale: 0.9 },
        { pts: sampleLinePoints(20.5, 6.2, 20.5, 11.5, 5), wScale: 0.9 },
      ];
    case 'menu':
      return [
        { pts: sampleLinePoints(6, 9.5, 26, 9.5, 10) },
        { pts: sampleLinePoints(6, 16, 22, 16, 10) },
        { pts: sampleLinePoints(6, 22.5, 25, 22.5, 10) },
      ];
    case 'mic':
      return [
        {
          pts: [
            ...sampleLinePoints(13, 8, 13, 16, 6),
            ...sampleArcPoints(16, 16, 3, Math.PI, 0, 10),
            ...sampleLinePoints(19, 16, 19, 8, 6),
          ],
          wScale: 0.95,
        },
        { pts: sampleArcPoints(16, 16, 6.8, 0.15, Math.PI - 0.15, 16), wScale: 0.9 },
        { pts: sampleLinePoints(16, 22.8, 16, 27, 6), wScale: 0.9 },
      ];
    case 'chevron-down':
      return [
        { pts: sampleLinePoints(7.5, 12, 16, 21, 8) },
        { pts: sampleLinePoints(16, 21, 24.5, 12, 8) },
      ];
    case 'chevron-left':
      return [
        { pts: sampleLinePoints(20, 7.5, 11, 16, 8) },
        { pts: sampleLinePoints(11, 16, 20, 24.5, 8) },
      ];
    case 'chevron-right':
      return [
        { pts: sampleLinePoints(12, 7.5, 21, 16, 8) },
        { pts: sampleLinePoints(21, 16, 12, 24.5, 8) },
      ];
    case 'close':
      return [
        { pts: sampleLinePoints(8, 8, 24, 24, 10) },
        { pts: sampleLinePoints(24, 8, 8, 24, 10) },
      ];
    case 'spark':
      return [
        { pts: sampleLinePoints(16, 5.5, 16, 26.5, 10) },
        { pts: sampleLinePoints(5.5, 16, 26.5, 16, 10) },
        { pts: sampleLinePoints(9.5, 9.5, 22.5, 22.5, 8), wScale: 0.8 },
      ];
    case 'check':
      return [
        { pts: sampleLinePoints(6.5, 16.8, 13.2, 23.2, 8), wScale: 1.04 },
        { pts: sampleLinePoints(13.2, 23.2, 25.5, 9.2, 12), wScale: 1.08 },
      ];
    case 'plus':
      return [
        { pts: sampleLinePoints(16, 6.8, 16, 25.2, 10), wScale: 1.02 },
        { pts: sampleLinePoints(6.8, 16, 25.2, 16, 10), wScale: 1.02 },
      ];
    case 'minus':
      return [{ pts: sampleLinePoints(6.8, 16, 25.2, 16, 10), wScale: 1.04 }];
    case 'settings': {
      const teeth: StrokeSpec[] = [];
      for (let i = 0; i < 6; i++) {
        const ang = (i * Math.PI) / 3;
        teeth.push({
          pts: sampleLinePoints(
            16 + 7.2 * Math.cos(ang),
            16 + 7.2 * Math.sin(ang),
            16 + 10.6 * Math.cos(ang),
            16 + 10.6 * Math.sin(ang),
            4
          ),
          wScale: 0.92,
        });
      }
      return [
        { pts: sampleArcPoints(16, 16, 7.6, 0, Math.PI * 2, 28), excise: true, closed: true },
        { pts: sampleArcPoints(16, 16, 3.1, 0, Math.PI * 2, 20), excise: true, closed: true, wScale: 0.9 },
        ...teeth,
      ];
    }
    case 'edit':
      return [
        {
          pts: [
            ...sampleLinePoints(7.5, 24.5, 9.6, 18.6, 6),
            ...sampleLinePoints(9.6, 18.6, 21.8, 6.4, 12),
            ...sampleLinePoints(21.8, 6.4, 25.6, 10.2, 5),
            ...sampleLinePoints(25.6, 10.2, 13.4, 22.4, 12),
            ...sampleLinePoints(13.4, 22.4, 7.5, 24.5, 6),
          ],
          wScale: 0.96,
        },
        { pts: sampleLinePoints(17.5, 25.5, 25.5, 25.5, 6), wScale: 0.88 },
      ];
    case 'trash':
      return [
        { pts: sampleLinePoints(6.5, 10.5, 25.5, 10.5, 10), wScale: 1.0 },
        { pts: sampleArcPoints(16, 10.5, 3.6, Math.PI, Math.PI * 2, 12), wScale: 0.88 },
        {
          pts: [
            ...sampleLinePoints(9.2, 11.5, 10.8, 25.5, 8),
            ...sampleLinePoints(10.8, 25.5, 21.2, 25.5, 8),
            ...sampleLinePoints(21.2, 25.5, 22.8, 13.5, 8),
          ],
          wScale: 0.96,
        },
        { pts: sampleLinePoints(13.8, 14.5, 14.2, 22, 6), wScale: 0.78 },
        { pts: sampleLinePoints(18.2, 14.5, 17.8, 22, 6), wScale: 0.78 },
      ];
    case 'share':
      return [
        { pts: sampleLinePoints(16, 19.5, 16, 6.5, 10), wScale: 1.0 },
        { pts: sampleLinePoints(10.8, 11.2, 16, 6.2, 6), wScale: 0.98 },
        { pts: sampleLinePoints(16, 6.2, 21.2, 11.2, 6), wScale: 0.98 },
        {
          pts: [
            ...sampleLinePoints(7.5, 16.5, 7.5, 25, 6),
            ...sampleLinePoints(7.5, 25, 24.5, 25, 10),
            ...sampleLinePoints(24.5, 25, 24.5, 17.5, 6),
          ],
          wScale: 0.95,
        },
      ];
    case 'filter':
      return [
        {
          pts: [
            ...sampleLinePoints(6, 8.5, 26, 8.5, 10),
            ...sampleLinePoints(26, 8.5, 18.2, 17.2, 8),
            ...sampleLinePoints(18.2, 17.2, 18.2, 25.5, 6),
            ...sampleLinePoints(18.2, 25.5, 13.8, 23.2, 5),
            ...sampleLinePoints(13.8, 23.2, 13.8, 17.2, 6),
          ],
          wScale: 0.96,
        },
      ];
    case 'refresh':
      return [
        { pts: sampleArcPoints(16, 16, 9.2, -0.35, Math.PI * 1.55, 24), wScale: 1.0 },
        { pts: sampleLinePoints(20.5, 7.2, 25.2, 10.6, 5), wScale: 0.92 },
        { pts: sampleLinePoints(25.2, 10.6, 20.6, 13.2, 5), wScale: 0.92 },
      ];
    case 'copy':
      return [
        {
          pts: [
            ...sampleLinePoints(6.8, 19.5, 6.8, 6.8, 8),
            ...sampleLinePoints(6.8, 6.8, 19.5, 6.8, 8),
          ],
          wScale: 0.92,
        },
        {
          pts: [
            ...sampleLinePoints(11.5, 11.5, 25.2, 11.5, 8),
            ...sampleLinePoints(25.2, 11.5, 25.2, 25.2, 8),
            ...sampleLinePoints(25.2, 25.2, 11.5, 25.2, 8),
            ...sampleLinePoints(11.5, 25.2, 11.5, 11.5, 8),
          ],
          excise: true,
          closed: true,
          wScale: 0.96,
        },
      ];
    case 'external':
      return [
        {
          pts: [
            ...sampleLinePoints(14, 8, 7.5, 8, 6),
            ...sampleLinePoints(7.5, 8, 7.5, 24.5, 10),
            ...sampleLinePoints(7.5, 24.5, 24, 24.5, 10),
            ...sampleLinePoints(24, 24.5, 24, 18, 6),
          ],
          wScale: 0.94,
        },
        { pts: sampleLinePoints(14.5, 17.5, 25, 7, 10), wScale: 1.02 },
        { pts: sampleLinePoints(18.5, 7, 25, 7, 6), wScale: 0.95 },
        { pts: sampleLinePoints(25, 7, 25, 13.5, 6), wScale: 0.95 },
      ];
    case 'sun': {
      const rays: StrokeSpec[] = [];
      for (let i = 0; i < 8; i++) {
        const ang = (i * Math.PI) / 4;
        rays.push({
          pts: sampleLinePoints(
            16 + 7.8 * Math.cos(ang),
            16 + 7.8 * Math.sin(ang),
            16 + 10.8 * Math.cos(ang),
            16 + 10.8 * Math.sin(ang),
            4
          ),
          wScale: 0.88,
        });
      }
      return [
        { pts: sampleArcPoints(16, 16, 4.6, 0, Math.PI * 2, 24), excise: true, closed: true },
        ...rays,
      ];
    }
    case 'moon':
      return [
        { pts: sampleArcPoints(17, 16, 9.2, Math.PI * 0.35, Math.PI * 1.65, 20), wScale: 1.02 },
        { pts: sampleArcPoints(20.5, 15.5, 7.2, Math.PI * 0.52, Math.PI * 1.48, 16), wScale: 0.9 },
      ];
    case 'eye':
      return [
        { pts: sampleArcPoints(16, 21, 12, -Math.PI * 0.78, -Math.PI * 0.22, 16), wScale: 0.98 },
        { pts: sampleArcPoints(16, 11, 12, Math.PI * 0.24, Math.PI * 0.72, 14), wScale: 0.94 },
        { pts: sampleArcPoints(16, 16, 3.4, 0, Math.PI * 2, 20), excise: true, closed: true, wScale: 0.9 },
      ];
    case 'alert':
      return [
        {
          pts: [
            ...sampleLinePoints(16, 6.2, 26.2, 25, 10),
            ...sampleLinePoints(26.2, 25, 5.8, 25, 10),
            ...sampleLinePoints(5.8, 25, 16, 6.2, 10),
          ],
          wScale: 0.96,
        },
        { pts: sampleLinePoints(16, 12.2, 16, 18.0, 6), wScale: 0.98 },
        { pts: sampleArcPoints(16, 21.4, 0.9, 0, Math.PI * 2, 10), wScale: 0.85 },
      ];
    case 'info':
      return [
        { pts: sampleArcPoints(16, 16, 9.8, 0, Math.PI * 2, 28), excise: true, closed: true },
        { pts: sampleLinePoints(16, 14.5, 16, 21.8, 7), wScale: 1.0 },
        { pts: sampleArcPoints(16, 10.6, 0.85, 0, Math.PI * 2, 10), wScale: 0.85 },
      ];
  }
}

/**
 * Compiles arbitrary domain brush-pen strokes into Aspect open-contour calligraphic paths.
 * Tuned to the architectural intermediate Litho Ink calibration (subtle 1.3x optical taper,
 * tight 12% open-contour break, and steady stroke control).
 */
export function compileCustomGlyph(
  strokes: readonly StrokeSpec[],
  options: GlyphCompileOptions & { seed?: string } = {}
): string {
  const gapRatio = options.gapRatio ?? 0.12;
  const wMin = options.wMin ?? 1.35;
  const wMax = options.wMax ?? 1.78;
  const nibDeg = options.nibDeg ?? 35;
  const driftAmp = options.driftAmp ?? 0.04;
  const seedBase = options.seed ?? 'custom';

  return strokes
    .map((spec, idx) => {
      const pts = spec.excise
        ? exciseOpenContour(spec.pts, gapRatio, spec.closed ?? true).points
        : spec.pts;
      const scale = spec.wScale ?? 1;
      return buildCalligraphicRibbon(pts, {
        wMin: wMin * scale,
        wMax: wMax * scale,
        nibDeg,
        driftAmp,
        seed: `glyph:${seedBase}:${idx}`,
      });
    })
    .join(' ');
}

export function getAspectGlyphPath(
  name: AspectGlyphName,
  options: GlyphCompileOptions = {}
): string {
  return compileCustomGlyph(buildSkeleton(name), { ...options, seed: name });
}

function escapeXmlAttr(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;');
}

export function renderAspectGlyphSvg(
  name: AspectGlyphName,
  options: GlyphCompileOptions & {
    size?: number;
    color?: string;
    className?: string;
    label?: string;
  } = {}
): string {
  const size = typeof options.size === 'number' && Number.isFinite(options.size) && options.size > 0
    ? options.size
    : 20;
  const color = escapeXmlAttr(options.color ?? 'currentColor');
  const cls = options.className ? ` class="${escapeXmlAttr(options.className)}"` : '';
  const a11y = options.label
    ? ` role="img" aria-label="${escapeXmlAttr(options.label)}"`
    : ' aria-hidden="true"';
  const d = getAspectGlyphPath(name, options);
  return `<svg width="${size}" height="${size}" viewBox="0 0 32 32" fill="${color}"${cls}${a11y}><path d="${d}" /></svg>`;
}
