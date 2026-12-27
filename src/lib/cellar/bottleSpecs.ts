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

export function createRealLabelCanvas(
  img: HTMLImageElement,
  wine: CellarWineView
): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext("2d");
  if (!ctx) return canvas;

  const labelHint = `${wine.imageUrl ?? ""} ${wine.title}`.toLowerCase();
  const isDarkLabel =
    /\b(paixar|epicuro|piero-gatti|gatti|col-del-sol|col del sol|vecchia-torre|vecchia torre|carpene|carpenè)\b/i.test(
      labelHint
    );
  ctx.fillStyle = isDarkLabel ? "#1B191B" : "#F5F1E7";
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // Detect full tall upright bottle cutouts/photos (h/w > 1.55) and extract the center label band
  const iw = Math.max(1, img.naturalWidth || img.width);
  const ih = Math.max(1, img.naturalHeight || img.height);
  let sx = 0;
  let sy = 0;
  let sw = iw;
  let sh = ih;

  if (ih / iw > 1.55) {
    sy = Math.round(ih * 0.36);
    sh = Math.max(1, Math.round(ih * 0.4));
    try {
      const probe = document.createElement("canvas");
      const pw = 64;
      const ph = 64;
      probe.width = pw;
      probe.height = ph;
      const pctx = probe.getContext("2d");
      if (pctx) {
        pctx.drawImage(img, 0, sy, iw, sh, 0, 0, pw, ph);
        const px = pctx.getImageData(0, 0, pw, ph).data;
        let minCol = pw;
        let maxCol = -1;
        for (let x = 0; x < pw; x++) {
          let opaqueHits = 0;
          for (let y = 0; y < ph; y++) {
            const idx = (y * pw + x) * 4;
            const r = px[idx];
            const g = px[idx + 1];
            const b = px[idx + 2];
            const a = px[idx + 3];
            const isNearWhite = r > 246 && g > 246 && b > 246;
            if (a > 40 && !isNearWhite) opaqueHits++;
          }
          if (opaqueHits >= 8) {
            if (x < minCol) minCol = x;
            if (x > maxCol) maxCol = x;
          }
        }
        if (maxCol - minCol >= 10) {
          sx = Math.max(0, Math.floor((minCol / pw) * iw));
          sw = Math.max(1, Math.ceil(((maxCol - minCol + 1) / pw) * iw));
        }
      }
    } catch {
      // Fall back to un-trimmed horizontal bounds if canvas readback is unavailable
    }
  }

  // Frame real label cleanly with subtle safe margin so cylindrical UV wrap never clips text
  const pad = 12;
  const availW = canvas.width - pad * 2;
  const availH = canvas.height - pad * 2;
  const scale = Math.min(availW / sw, availH / sh);
  const drawW = sw * scale;
  const drawH = sh * scale;
  const dx = (canvas.width - drawW) / 2;
  const dy = (canvas.height - drawH) / 2;

  ctx.drawImage(img, sx, sy, sw, sh, dx, dy, drawW, drawH);

  // Subtle top & bottom paper edge shadow for tactile depth
  ctx.strokeStyle = isDarkLabel ? "rgba(255,255,255,0.10)" : "rgba(28,26,23,0.14)";
  ctx.lineWidth = 2;
  ctx.strokeRect(dx + 1, dy + 1, Math.max(2, drawW - 2), Math.max(2, drawH - 2));

  return canvas;
}
