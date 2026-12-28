import type { CellarWineView } from "@/lib/v2/api/cellar";

export type BottleSilhouette = "bordeaux" | "burgundy" | "champagne" | "flute";

export interface ResolvedBottleSpec {
  silhouette: BottleSilhouette;
  glassHex: string;
  glassHighlightHex: string;
  capsuleHex: string;
  liquidHex: string;
  isClearGlass: boolean;
  scaleY: number;
  scaleR: number;
  labelImageUrl: string | null;
  fallbackImageUrl: string | null;
}

function resolveColorStyleKey(wine: Pick<CellarWineView, "colorStyle">): string {
  const s = (wine.colorStyle ?? "").toLowerCase();
  if (s.includes("sparkling") || s.includes("champagne") || s.includes("prosecco") || s.includes("cava") || s.includes("pét-nat") || s.includes("pet-nat")) {
    return "sparkling";
  }
  if (s.includes("orange") || s.includes("skin-contact")) return "orange";
  if (s.includes("sweet") || s.includes("dessert") || s.includes("brachetto")) return "dessert";
  if (s.includes("ros")) return "rose";
  if (s.includes("white")) return "white";
  if (s.includes("red")) return "red";
  return "red";
}

export function resolveLabelImageUrl(
  imageUrl: string | null | undefined,
  explicitLabelUrl?: string | null
): string | null {
  if (explicitLabelUrl && explicitLabelUrl.trim()) {
    const clean = explicitLabelUrl.trim();
    if (clean.startsWith("/api/")) return `/curio${clean}`;
    if (clean.startsWith("/curio/")) return clean;
    if (clean.startsWith("https://")) {
      return `/curio/api/v1/media/proxy?url=${encodeURIComponent(clean)}`;
    }
  }
  if (!imageUrl) return null;
  const normalized = imageUrl.startsWith("/api/") ? `/curio${imageUrl}` : imageUrl;
  if (/\/media\/wines\/[^/?#]+-label\.(?:webp|png|jpe?g)/i.test(normalized)) {
    return normalized;
  }
  if (/\/media\/wines\/[^/?#]+\.webp/i.test(normalized)) {
    return normalized.replace(/\.webp(\?[^#]*)?$/i, "-label.webp$1");
  }
  if (/\/media\/(?:wines|purchase-hub)\/[^/?#]+\.(?:webp|png|jpe?g)/i.test(normalized)) {
    return normalized;
  }
  if (normalized.startsWith("https://")) {
    return `/curio/api/v1/media/proxy?url=${encodeURIComponent(normalized)}`;
  }
  return null;
}

function resolveFallbackBottleUrl(imageUrl: string | null | undefined): string | null {
  if (!imageUrl) return null;
  const normalized = imageUrl.startsWith("/api/") ? `/curio${imageUrl}` : imageUrl;
  if (normalized.startsWith("/curio/api/v1/media/")) return normalized;
  if (normalized.startsWith("https://")) {
    return `/curio/api/v1/media/proxy?url=${encodeURIComponent(normalized)}`;
  }
  return null;
}

export function resolveBottleSpec(wine: CellarWineView): ResolvedBottleSpec {
  const probe = [
    wine.colorStyle ?? "",
    wine.region ?? "",
    wine.appellation ?? "",
    wine.title ?? "",
    ...(wine.varietals ?? []),
  ]
    .join(" ")
    .toLowerCase();

  let silhouette: BottleSilhouette = "bordeaux";
  if (
    /\b(sparkling|champagne|prosecco|cava|cr[eé]mant|franciacorta|p[eé]t-nat|ancestral|valdobbiadene|conegliano)\b/i.test(
      probe
    )
  ) {
    silhouette = "champagne";
  } else if (
    /\b(gew[üu]rztraminer|riesling|alsace|alto adige|s[üu]dtirol|fendant|chasselas|albari[ñn]o|r[ií]as baixas|garda)\b/i.test(
      probe
    )
  ) {
    silhouette = "flute";
  } else if (
    /\b(chablis|bourgogne|burgundy|pinot noir|blauburgunder|mercurey|irancy|jura|arbois|costi[eè]res|rh[ôo]ne|amigne|vetroz|v[eé]troz|brachetto|bierzo|menc[ií]a|pinot grigio)\b/i.test(
      probe
    )
  ) {
    silhouette = "burgundy";
  }

  const styleKey = resolveColorStyleKey(wine);
  const ml = typeof wine.bottleFormatMl === "number" && wine.bottleFormatMl > 0 ? wine.bottleFormatMl : 750;
  let scaleY = 1.0;
  let scaleR = 1.0;
  if (ml <= 385) {
    scaleY = 0.78;
    scaleR = 0.78;
  } else if (ml <= 520) {
    scaleY = 0.88;
    scaleR = 0.88;
  } else if (ml >= 1450) {
    scaleY = 1.16;
    scaleR = 1.16;
  }

  const isClearFlintWhite =
    (styleKey === "white" || styleKey === "rose" || styleKey === "orange") &&
    /\b(toscana|antinori|fendant|valcombe|pecorino|jasci|pinot grigio|castelfeder|albari[ñn]o|lanta[ñn]o|frore|torgo|vijariego|verdejo|godello|rasca[ñn]a)\b/i.test(
      probe
    );

  let glassHex = "#182414"; // Classic antique olive-black glass
  let glassHighlightHex = "#2e4124";
  let capsuleHex = "#222120";
  let liquidHex = "#4f0f19";
  let isClearGlass = false;

  if (silhouette === "champagne") {
    glassHex = "#1d2a16";
    glassHighlightHex = "#344a27";
    capsuleHex = "#c8b78f";
    liquidHex = "#e5d58c";
  } else if (isClearFlintWhite) {
    isClearGlass = true;
    glassHex = styleKey === "rose" ? "#d69492" : styleKey === "orange" ? "#c9853b" : "#ded79d";
    glassHighlightHex = styleKey === "rose" ? "#efc2bf" : styleKey === "orange" ? "#e5a964" : "#f5f1cb";
    liquidHex = glassHex;
    capsuleHex = styleKey === "white" ? "#cbc4b2" : "#6c242f";
  } else if (styleKey === "white") {
    glassHex = "#293518"; // Dead-leaf Burgundy/Alsace green
    glassHighlightHex = "#4b5c2d";
    capsuleHex = "#2d2a26";
    liquidHex = "#dfd38b";
  } else if (styleKey === "red") {
    glassHex = "#171c13";
    glassHighlightHex = "#2f3326";
    capsuleHex = "#3a1b21";
    liquidHex = "#490b15";
  } else if (styleKey === "rose") {
    isClearGlass = true;
    glassHex = "#d88d8f";
    glassHighlightHex = "#f1b7b9";
    liquidHex = "#d88d8f";
    capsuleHex = "#c7b299";
  } else if (styleKey === "dessert" || styleKey === "orange") {
    glassHex = "#262815";
    glassHighlightHex = "#444827";
    capsuleHex = "#614424";
    liquidHex = "#b8742a";
  }

  // Known signature capsule accents
  const slugHint = `${wine.imageUrl ?? ""} ${wine.title}`.toLowerCase();
  if (slugHint.includes("paixar")) capsuleHex = "#b89f68";
  if (slugHint.includes("pittacum") || slugHint.includes("vecchia-torre") || slugHint.includes("vecchia torre")) {
    capsuleHex = "#68262e";
  }
  if (slugHint.includes("riscal") || slugHint.includes("las-flores") || slugHint.includes("las flores")) {
    capsuleHex = "#292724";
  }
  if (slugHint.includes("gatti") || slugHint.includes("brachetto")) capsuleHex = "#4f3a65";
  if (slugHint.includes("carpene") || slugHint.includes("carpenè")) capsuleHex = "#5e222b";

  const primaryLabel = resolveLabelImageUrl(wine.imageUrl, wine.labelImageUrl);
  const fallbackImg = resolveFallbackBottleUrl(wine.imageUrl);

  return {
    silhouette,
    glassHex,
    glassHighlightHex,
    capsuleHex,
    liquidHex,
    isClearGlass,
    scaleY,
    scaleR,
    labelImageUrl: primaryLabel,
    fallbackImageUrl: fallbackImg && fallbackImg !== primaryLabel ? fallbackImg : null,
  };
}

function wrapTextLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number
): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const lines: string[] = [];
  let cur = words[0];
  for (let i = 1; i < words.length; i++) {
    const test = `${cur} ${words[i]}`;
    if (ctx.measureText(test).width <= maxWidth) {
      cur = test;
    } else {
      lines.push(cur);
      cur = words[i];
      if (lines.length >= maxLines - 1) {
        // Append remaining into last line with ellipsis if needed
        const rest = [cur, ...words.slice(i + 1)].join(" ");
        let trimmed = rest;
        while (trimmed.length > 4 && ctx.measureText(`${trimmed}…`).width > maxWidth) {
          trimmed = trimmed.slice(0, -1).trimEnd();
        }
        lines.push(trimmed === rest ? rest : `${trimmed}…`);
        return lines;
      }
    }
  }
  lines.push(cur);
  return lines;
}

export function createEstateLabelCanvas(wine: CellarWineView): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 640;
  const ctx = canvas.getContext("2d");
  if (!ctx) return canvas;

  const styleKey = resolveColorStyleKey(wine);
  const isDarkPaper = styleKey === "red" && wine.bottleQty === 0;
  const paperBg = isDarkPaper ? "#1D1B19" : "#F5F1E7";
  const ink = isDarkPaper ? "#F2ECE0" : "#1D1B19";
  const mutedInk = isDarkPaper ? "#B8B0A2" : "#5D574F";
  const accent = isDarkPaper ? "#C89D5C" : "#1B5E46";

  // Cotton paper base
  ctx.fillStyle = paperBg;
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // Subtle cotton paper tooth
  for (let i = 0; i < 1600; i++) {
    const x = (i * 97) % canvas.width;
    const y = (i * 151) % canvas.height;
    ctx.fillStyle = i % 2 === 0 ? "rgba(255,255,255,0.035)" : "rgba(0,0,0,0.03)";
    ctx.fillRect(x, y, 2, 2);
  }

  // Double hairline estate border
  ctx.strokeStyle = isDarkPaper ? "rgba(200,157,92,0.45)" : "rgba(29,27,25,0.22)";
  ctx.lineWidth = 3;
  ctx.strokeRect(20, 20, canvas.width - 40, canvas.height - 40);

  ctx.strokeStyle = isDarkPaper ? "rgba(242,236,224,0.18)" : "rgba(29,27,25,0.12)";
  ctx.lineWidth = 1.5;
  ctx.strokeRect(30, 30, canvas.width - 60, canvas.height - 60);

  const cx = canvas.width / 2;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";

  // Small-caps winery crest
  const winery = (wine.winery || wine.country || "CELLAR SELECTION").toUpperCase();
  ctx.fillStyle = mutedInk;
  ctx.font = "600 20px ui-monospace, SFMono-Regular, Menlo, monospace";
  const wineryLines = wrapTextLines(ctx, winery, 400, 2);
  wineryLines.forEach((line, idx) => {
    ctx.fillText(line, cx, 92 + idx * 28);
  });

  // Subtle horizontal divider rule
  ctx.strokeStyle = accent;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(cx - 56, 152);
  ctx.lineTo(cx + 56, 152);
  ctx.stroke();

  // Serif cuvée title
  ctx.fillStyle = ink;
  ctx.font = '600 44px Georgia, "Times New Roman", serif';
  const titleLines = wrapTextLines(ctx, wine.title, 412, 3);
  const startY = titleLines.length === 1 ? 265 : titleLines.length === 2 ? 245 : 225;
  titleLines.forEach((line, idx) => {
    ctx.fillText(line, cx, startY + idx * 54);
  });

  // Appellation / Region
  const regionLine = [wine.appellation || wine.region, wine.country]
    .filter(Boolean)
    .join(" · ");
  if (regionLine) {
    ctx.fillStyle = mutedInk;
    ctx.font = 'italic 22px Georgia, "Times New Roman", serif';
    const regLines = wrapTextLines(ctx, regionLine, 410, 2);
    regLines.forEach((line, idx) => {
      ctx.fillText(line, cx, 424 + idx * 28);
    });
  }

  // Vintage year
  ctx.fillStyle = accent;
  ctx.font = "700 34px ui-monospace, SFMono-Regular, Menlo, monospace";
  ctx.fillText(wine.vintage ? String(wine.vintage) : "NV", cx, 508);

  // Discreet DRANK stamp or bottle style footer
  const lastDrank = wine.cellarEvents.find((e) => e.type === "drank");
  ctx.fillStyle = mutedInk;
  ctx.font = "500 18px ui-monospace, SFMono-Regular, Menlo, monospace";
  if (wine.bottleQty === 0 && lastDrank?.date) {
    ctx.fillText(`DRANK · ${lastDrank.date}`, cx, 570);
  } else if (wine.colorStyle) {
    ctx.fillText(wine.colorStyle.toUpperCase(), cx, 570);
  }

  return canvas;
}

export interface ComposedLabelResult {
  canvas: HTMLCanvasElement;
  aspect: number;
  transparent: boolean;
}

export function createPaperBumpCanvas(): HTMLCanvasElement {
  const size = 256;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (!ctx) return canvas;

  ctx.fillStyle = "#808080";
  ctx.fillRect(0, 0, size, size);

  // Subtle laid-paper horizontal cotton ribs
  for (let y = 0; y < size; y += 3) {
    const shade = y % 6 === 0 ? 136 : 120;
    ctx.fillStyle = `rgb(${shade},${shade},${shade})`;
    ctx.fillRect(0, y, size, 1);
  }

  // Deterministic micro-tooth cotton grain
  let seed = 133791;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const imgData = ctx.getImageData(0, 0, size, size);
  const d = imgData.data;
  for (let i = 0; i < d.length; i += 4) {
    const delta = Math.round((rand() - 0.5) * 28);
    const v = Math.max(0, Math.min(255, d[i] + delta));
    d[i] = v;
    d[i + 1] = v;
    d[i + 2] = v;
    d[i + 3] = 255;
  }
  ctx.putImageData(imgData, 0, 0);
  return canvas;
}

function luma(r: number, g: number, b: number): number {
  return 0.299 * r + 0.587 * g + 0.114 * b;
}

function colorDist(
  r1: number,
  g1: number,
  b1: number,
  r2: number,
  g2: number,
  b2: number
): number {
  const dr = r1 - r2;
  const dg = g1 - g2;
  const db = b1 - b2;
  return Math.sqrt(dr * dr + dg * dg + db * db);
}

function median(vals: number[]): number {
  if (vals.length === 0) return 0;
  const s = [...vals].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
}

export function composeRealLabelTexture(
  img: HTMLImageElement,
  _wine?: CellarWineView
): ComposedLabelResult {
  const iw = Math.max(1, img.naturalWidth || img.width);
  const ih = Math.max(1, img.naturalHeight || img.height);

  let sx = 0;
  let sy = 0;
  let sw = iw;
  let sh = ih;
  let silkscreen = false;

  try {
    const maxProbe = 256;
    const pScale = Math.min(1, maxProbe / Math.max(iw, ih));
    const pw = Math.max(24, Math.round(iw * pScale));
    const ph = Math.max(24, Math.round(ih * pScale));

    const probe = document.createElement("canvas");
    probe.width = pw;
    probe.height = ph;
    const pctx = probe.getContext("2d", { willReadFrequently: true });

    if (pctx) {
      pctx.drawImage(img, 0, 0, pw, ph);
      const px = pctx.getImageData(0, 0, pw, ph).data;
      const getPx = (x: number, y: number): [number, number, number, number] => {
        const i = (y * pw + x) * 4;
        return [px[i], px[i + 1], px[i + 2], px[i + 3]];
      };

      // 1. Detect & trim Wine-Searcher right-edge vertical watermark strip
      let trimR = pw;
      const wmStart = Math.floor(pw * 0.905);
      let brightCount = 0;
      let darkStrokeCount = 0;
      let sampleCount = 0;
      for (let y = Math.floor(ph * 0.02); y < Math.floor(ph * 0.45); y++) {
        for (let x = wmStart; x < pw; x++) {
          const [r, g, b, a] = getPx(x, y);
          if (a < 30) continue;
          const l = luma(r, g, b);
          const chroma = Math.max(r, g, b) - Math.min(r, g, b);
          sampleCount++;
          if (l > 165 && chroma < 55) brightCount++;
          else if (l >= 30 && l <= 165 && chroma < 55) darkStrokeCount++;
        }
      }
      if (
        sampleCount > 20 &&
        brightCount / sampleCount > 0.5 &&
        darkStrokeCount / sampleCount > 0.03 &&
        darkStrokeCount / sampleCount < 0.44
      ) {
        trimR = Math.floor(pw * 0.925);
      }

      const workRatio = ph / Math.max(1, trimR);
      let cropL = 0;
      let cropR = trimR;
      let cropT = 0;
      let cropB = ph;

      if (workRatio > 1.9) {
        // 2. Full upright bottle photo: detect bottle horizontal bounds, sample shoulder glass, isolate label rect
        const yB1 = Math.floor(ph * 0.24);
        const yB2 = Math.floor(ph * 0.85);
        let bL = trimR;
        let bR = 0;
        for (let x = 0; x < trimR; x++) {
          let hits = 0;
          let rows = 0;
          for (let y = yB1; y < yB2; y++) {
            const [r, g, b, a] = getPx(x, y);
            rows++;
            const isBg = a < 40 || (luma(r, g, b) > 224 && Math.max(r, g, b) - Math.min(r, g, b) < 22);
            if (!isBg) hits++;
          }
          if (hits / Math.max(1, rows) > 0.32) {
            if (x < bL) bL = x;
            if (x > bR) bR = x;
          }
        }
        if (bR - bL < trimR * 0.16) {
          bL = Math.floor(trimR * 0.1);
          bR = Math.floor(trimR * 0.9);
        }

        // Find vertical bottle bounds so shoulder sampling always hits glass, never the foil capsule
        let topY = 0;
        while (topY < Math.floor(ph * 0.35)) {
          let occ = 0;
          for (let x = bL; x < bR; x++) {
            const [r, g, b, a] = getPx(x, topY);
            if (a > 40 && !(luma(r, g, b) > 230 && Math.max(r, g, b) - Math.min(r, g, b) < 18)) {
              occ++;
            }
          }
          if (occ / Math.max(1, bR - bL) > 0.14) break;
          topY++;
        }
        let botY = ph - 1;
        while (botY > Math.floor(ph * 0.72)) {
          let darkOcc = 0;
          for (let x = bL; x < bR; x++) {
            const [r, g, b, a] = getPx(x, botY);
            if (a > 40 && luma(r, g, b) < 120) darkOcc++;
          }
          if (darkOcc / Math.max(1, bR - bL) > 0.25) break;
          botY--;
        }
        const bH = Math.max(24, botY - topY);

        // Sample true curved shoulder glass color (~31–40% down the bottle, below foil capsule)
        const sR: number[] = [];
        const sG: number[] = [];
        const sB: number[] = [];
        const sx1 = Math.floor(bL + (bR - bL) * 0.2);
        const sx2 = Math.floor(bR - (bR - bL) * 0.2);
        const sy1 = Math.min(ph - 1, topY + Math.floor(bH * 0.31));
        const sy2 = Math.min(ph, topY + Math.floor(bH * 0.4));
        for (let y = sy1; y < sy2; y++) {
          for (let x = sx1; x < sx2; x++) {
            const [r, g, b, a] = getPx(x, y);
            if (a > 80) {
              sR.push(r);
              sG.push(g);
              sB.push(b);
            }
          }
        }
        const gR = median(sR);
        const gG = median(sG);
        const gB = median(sB);

        const lx1 = Math.floor(bL + (bR - bL) * 0.08);
        const lx2 = Math.floor(bR - (bR - bL) * 0.08);
        const scanT = Math.min(ph - 1, topY + Math.floor(bH * 0.36));
        const scanB = Math.min(botY, Math.floor(ph * 0.97));

        const rowHasLabel = new Array<boolean>(ph).fill(false);
        for (let y = scanT; y < scanB; y++) {
          let diffHits = 0;
          let tot = 0;
          for (let x = lx1; x < lx2; x++) {
            const [r, g, b, a] = getPx(x, y);
            if (a < 50) continue;
            tot++;
            if (colorDist(r, g, b, gR, gG, gB) > 48) diffHits++;
          }
          if (tot > 0 && diffHits / tot > 0.42) {
            rowHasLabel[y] = true;
          }
        }

        // Longest contiguous label band
        let bestStart = -1;
        let bestEnd = -1;
        let curStart = -1;
        let gap = 0;
        for (let y = scanT; y < scanB; y++) {
          if (rowHasLabel[y]) {
            if (curStart === -1) curStart = y;
            gap = 0;
            if (y - curStart > bestEnd - bestStart) {
              bestStart = curStart;
              bestEnd = y;
            }
          } else if (curStart !== -1) {
            gap++;
            if (gap > Math.max(3, Math.floor(ph * 0.025))) {
              curStart = -1;
              gap = 0;
            }
          }
        }

        if (bestStart !== -1 && bestEnd - bestStart >= Math.floor(ph * 0.14)) {
          cropT = bestStart;
          cropB = bestEnd;
          // Tighten horizontal bounds to paper label pixels
          let labL = bR;
          let labR = bL;
          for (let x = Math.floor(bL); x < Math.floor(bR); x++) {
            let hits = 0;
            let tot = 0;
            for (let y = cropT; y < cropB; y++) {
              const [r, g, b, a] = getPx(x, y);
              if (a < 50) continue;
              tot++;
              if (colorDist(r, g, b, gR, gG, gB) > 34) hits++;
            }
            if (tot > 0 && hits / tot > 0.35) {
              if (x < labL) labL = x;
              if (x > labR) labR = x;
            }
          }
          if (labR - labL >= (bR - bL) * 0.35) {
            cropL = labL;
            cropR = labR;
          } else {
            cropL = bL;
            cropR = bR;
          }
          // Subtle 1% inward bleed to remove glass edge fringe
          const inX = Math.max(1, Math.round((cropR - cropL) * 0.015));
          const inY = Math.max(1, Math.round((cropB - cropT) * 0.012));
          cropL += inX;
          cropR -= inX;
          cropT += inY;
          cropB -= inY;
        } else {
          // Silkscreened / frameless bottle label (e.g. Frore de Carme)
          cropL = bL;
          cropR = bR;
          cropT = Math.floor(ph * 0.22);
          cropB = Math.floor(ph * 0.8);
          silkscreen = luma(gR, gG, gB) < 62;
        }
      } else {
        // 3. Close-up label: trim top/bottom dark-glass slivers & side margins
        const isDarkOrBgRow = (y: number): boolean => {
          let darkHits = 0;
          let transparentHits = 0;
          let tot = 0;
          for (let x = 0; x < trimR; x++) {
            const [r, g, b, a] = getPx(x, y);
            tot++;
            if (a < 40) {
              transparentHits++;
              continue;
            }
            if (luma(r, g, b) < 48) darkHits++;
          }
          return (
            tot > 0 &&
            (transparentHits / tot > 0.45 || darkHits / tot > 0.44)
          );
        };

        const isDarkOrBgCol = (x: number, y1: number, y2: number): boolean => {
          let darkHits = 0;
          let transparentHits = 0;
          let tot = 0;
          for (let y = y1; y < y2; y++) {
            const [r, g, b, a] = getPx(x, y);
            tot++;
            if (a < 40) {
              transparentHits++;
              continue;
            }
            if (luma(r, g, b) < 48) darkHits++;
          }
          return (
            tot > 0 &&
            (transparentHits / tot > 0.45 || darkHits / tot > 0.48)
          );
        };

        const maxTrimY = Math.floor(ph * 0.16);
        while (cropT < maxTrimY && isDarkOrBgRow(cropT)) cropT++;
        while (cropB - 1 > ph - maxTrimY && isDarkOrBgRow(cropB - 1)) cropB--;

        const maxTrimX = Math.floor(trimR * 0.16);
        while (cropL < maxTrimX && isDarkOrBgCol(cropL, cropT, cropB)) cropL++;
        while (cropR - 1 > trimR - maxTrimX && isDarkOrBgCol(cropR - 1, cropT, cropB)) cropR--;

        const bleedX = Math.max(1, Math.round((cropR - cropL) * 0.015));
        const bleedY = Math.max(1, Math.round((cropB - cropT) * 0.015));
        cropL = Math.min(cropR - 16, cropL + bleedX);
        cropR = Math.max(cropL + 16, cropR - bleedX);
        cropT = Math.min(cropB - 16, cropT + bleedY);
        cropB = Math.max(cropT + 16, cropB - bleedY);
      }

      if (cropR - cropL >= 16 && cropB - cropT >= 16) {
        sx = Math.max(0, Math.round((cropL / pw) * iw));
        sy = Math.max(0, Math.round((cropT / ph) * ih));
        sw = Math.max(1, Math.min(iw - sx, Math.round(((cropR - cropL) / pw) * iw)));
        sh = Math.max(1, Math.min(ih - sy, Math.round(((cropB - cropT) / ph) * ih)));
      }
    }
  } catch {
    // Fall back to full image if canvas readback is blocked
  }

  // Render edge-to-edge at exact natural aspect ratio (longest side <= 768px)
  const maxDim = 768;
  const outScale = Math.min(1, maxDim / Math.max(sw, sh));
  const outW = Math.max(32, Math.round(sw * outScale));
  const outH = Math.max(32, Math.round(sh * outScale));

  const canvas = document.createElement("canvas");
  canvas.width = outW;
  canvas.height = outH;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    return { canvas, aspect: outW / Math.max(1, outH), transparent: false };
  }

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(img, sx, sy, sw, sh, 0, 0, outW, outH);

  if (silkscreen) {
    // Feather very dark glass background to transparent so silkscreen ink floats on 3D bottle glass
    try {
      const idata = ctx.getImageData(0, 0, outW, outH);
      const d = idata.data;
      for (let i = 0; i < d.length; i += 4) {
        const l = luma(d[i], d[i + 1], d[i + 2]);
        if (l < 38) {
          d[i + 3] = 0;
        } else if (l < 68) {
          d[i + 3] = Math.round(((l - 38) / 30) * d[i + 3]);
        }
      }
      ctx.putImageData(idata, 0, 0);
    } catch {
      silkscreen = false;
    }
  } else {
    // Subtle cylindrical wrap vignette along outer 7% left/right edges
    const vigW = Math.max(8, Math.round(outW * 0.07));
    const leftGrad = ctx.createLinearGradient(0, 0, vigW, 0);
    leftGrad.addColorStop(0, "rgba(0,0,0,0.12)");
    leftGrad.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = leftGrad;
    ctx.fillRect(0, 0, vigW, outH);

    const rightGrad = ctx.createLinearGradient(outW - vigW, 0, outW, 0);
    rightGrad.addColorStop(0, "rgba(0,0,0,0)");
    rightGrad.addColorStop(1, "rgba(0,0,0,0.12)");
    ctx.fillStyle = rightGrad;
    ctx.fillRect(outW - vigW, 0, vigW, outH);

    // Subtle 1px paper bevel edge top/bottom
    ctx.fillStyle = "rgba(255,255,255,0.18)";
    ctx.fillRect(0, 0, outW, 1);
    ctx.fillStyle = "rgba(0,0,0,0.18)";
    ctx.fillRect(0, outH - 1, outW, 1);
  }

  return {
    canvas,
    aspect: outW / Math.max(1, outH),
    transparent: silkscreen,
  };
}

export function createRealLabelCanvas(
  img: HTMLImageElement,
  wine: CellarWineView
): HTMLCanvasElement {
  return composeRealLabelTexture(img, wine).canvas;
}
