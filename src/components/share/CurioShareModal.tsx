"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Check,
  Copy,
  Download,
  ExternalLink,
  Image as ImageIcon,
  Link2,
  Lock,
  Share2,
  X,
} from "lucide-react";
import { apiFetch } from "@/lib/apiClient";
import type { CardData } from "@/components/cards/PolymorphicCard";

export type CurioShareApp = "cellar" | "curio_item" | "curio_board";
type ShareTier = "home" | "public" | "gated";
type ShareTab = "link" | "poster";
export type PosterAspectRatio = "4:5" | "1:1" | "9:16";
type PosterStock = "alabaster" | "obsidian";

export interface CurioShareTarget {
  app: CurioShareApp;
  ref: string;
  title: string;
  subtitle?: string | null;
  kicker?: string | null;
  summary?: string | null;
  metaPills?: string[];
  imageUrl?: string | null;
  neverSharedNote?: string;
}

export interface CurioShareModalProps {
  target: CurioShareTarget | null;
  onClose: () => void;
  initialTab?: ShareTab;
}

const TTL_OPTIONS: Array<{ label: string; value: number | null }> = [
  { label: "Never", value: null },
  { label: "7 days", value: 7 },
  { label: "30 days", value: 30 },
  { label: "90 days", value: 90 },
];

const POSTER_DIMENSIONS: Record<PosterAspectRatio, { w: number; h: number; cssAspect: string }> = {
  "4:5": { w: 1080, h: 1350, cssAspect: "4 / 5" },
  "1:1": { w: 1080, h: 1080, cssAspect: "1 / 1" },
  "9:16": { w: 1080, h: 1920, cssAspect: "9 / 16" },
};

const EXTERNAL_URL_RE = /\s*https?:\/\/\S+/gi;

function cleanPublicText(raw: string | null | undefined, maxLen = 280): string {
  if (!raw) return "";
  return raw.replace(EXTERNAL_URL_RE, "").replace(/\s+/g, " ").trim().slice(0, maxLen);
}

export function toSameOriginMediaUrl(rawUrl: string | null | undefined): string | null {
  if (!rawUrl) return null;
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith("/curio/api/v1/media/")) return trimmed;
  if (trimmed.startsWith("/api/v1/media/")) return `/curio${trimmed}`;
  if (trimmed.startsWith("/curio/uploads/")) return trimmed;
  if (trimmed.startsWith("/uploads/")) return `/curio${trimmed}`;
  if (/^https:\/\//i.test(trimmed)) {
    return `/curio/api/v1/media/proxy?url=${encodeURIComponent(trimmed)}`;
  }
  return null;
}

export function isCardShareEligible(card: CardData | null | undefined): boolean {
  if (!card) return false;
  if (card.save.isPrivateMemo) return false;
  if (card.v2?.kind === "note" && card.v2?.subtype === "child_quote") return false;
  const tp = (card.entity?.typePath || card.save.typePath || "").toLowerCase();
  if (tp === "/memo") return false;
  const custom = (card.save.userCustomValues ?? {}) as Record<string, unknown>;
  const author = String(
    custom.speaker ?? custom.author ?? card.entity?.brandOrCreator ?? ""
  )
    .trim()
    .toLowerCase();
  if (tp === "/quote" && (author === "matilda" || author === "m")) {
    return false;
  }
  return true;
}

export function buildCurioShareTargetFromCard(card: CardData): CurioShareTarget | null {
  if (!isCardShareEligible(card)) return null;
  const ent = card.entity;
  const tp = (ent?.typePath || card.save.typePath || "").toLowerCase();
  const structured = (ent?.coreStructuredData as Record<string, unknown> | null) ?? {};
  const isWine = tp.startsWith("/product/beverage/wine") || tp.startsWith("/wine");

  const title =
    cleanPublicText(card.save.privateTitle || ent?.title || "Shared Item", 160) ||
    "Shared Item";
  const creator = cleanPublicText(
    (typeof structured.winery === "string" ? structured.winery : null) ||
      ent?.brandOrCreator ||
      null,
    100
  );
  const yearVal =
    typeof structured.vintage === "number"
      ? String(structured.vintage)
      : typeof structured.releaseYear === "number"
      ? String(structured.releaseYear)
      : typeof structured.year === "number"
      ? String(structured.year)
      : "";

  const subtitle = [creator, yearVal].filter(Boolean).join(" · ") || null;

  const pills: string[] = [];
  const pushPill = (v: unknown) => {
    const c = cleanPublicText(typeof v === "string" ? v : null, 36);
    if (c && pills.length < 4 && !pills.includes(c)) pills.push(c);
  };
  if (isWine) {
    pushPill(structured.appellation ?? structured.region);
    pushPill(structured.country);
    pushPill(structured.colorStyle);
  } else {
    pushPill(structured.city);
    pushPill(structured.country);
    pushPill(structured.publisher ?? structured.label);
    if (Array.isArray(structured.genres) && structured.genres[0]) {
      pushPill(String(structured.genres[0]));
    }
  }

  const kindLabel = isWine
    ? "CELLAR"
    : tp.startsWith("/product/book")
    ? "LIBRARY"
    : tp.startsWith("/media/film")
    ? "CINEMA"
    : tp.startsWith("/media/music")
    ? "MUSIC"
    : tp.startsWith("/place")
    ? "PLACE"
    : (ent?.coreType || "CURIO").toUpperCase();

  // Prefer studio cutout for garments; never pass private notes or prices
  const cutoutUrl =
    typeof structured.cutoutUrl === "string" ? structured.cutoutUrl : null;

  return {
    app: isWine ? "cellar" : "curio_item",
    ref: card.save.id,
    title,
    subtitle,
    kicker: kindLabel,
    summary: cleanPublicText(ent?.summary, 240) || null,
    metaPills: pills,
    imageUrl: toSameOriginMediaUrl(cutoutUrl) ?? toSameOriginMediaUrl(ent?.heroImageUrl),
  };
}

function drawSuperellipsePath(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  exponent = 2.6,
  steps = 72
) {
  ctx.beginPath();
  for (let i = 0; i <= steps; i++) {
    const theta = (i / steps) * Math.PI * 2;
    const cosT = Math.cos(theta);
    const sinT = Math.sin(theta);
    const x = cx + Math.sign(cosT) * Math.pow(Math.abs(cosT), 2 / exponent) * rx;
    const y = cy + Math.sign(sinT) * Math.pow(Math.abs(sinT), 2 / exponent) * ry;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
}

function wrapCanvasLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number
): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const lines: string[] = [];
  let current = "";

  for (let i = 0; i < words.length; i++) {
    const candidate = current ? `${current} ${words[i]}` : words[i];
    if (ctx.measureText(candidate).width <= maxWidth || !current) {
      current = candidate;
    } else {
      lines.push(current);
      current = words[i];
      if (lines.length === maxLines - 1) {
        const rest = [current, ...words.slice(i + 1)].join(" ");
        let trimmed = rest;
        while (trimmed.length > 1 && ctx.measureText(`${trimmed}…`).width > maxWidth) {
          trimmed = trimmed.slice(0, -1).trimEnd();
        }
        lines.push(trimmed === rest ? rest : `${trimmed}…`);
        return lines;
      }
    }
  }
  if (current && lines.length < maxLines) {
    lines.push(current);
  }
  return lines;
}

async function loadSameOriginImage(src: string): Promise<HTMLImageElement | null> {
  const apiPath = src.startsWith("/curio/") ? src.slice("/curio".length) : src;
  let objectUrl: string | null = null;
  try {
    const res = await apiFetch(apiPath);
    if (res.ok) {
      const blob = await res.blob();
      if (blob.size > 0) {
        objectUrl = URL.createObjectURL(blob);
      }
    }
  } catch {
    objectUrl = null;
  }

  const targetSrc = objectUrl ?? src;
  return new Promise((resolve) => {
    const img = new Image();
    img.decoding = "async";
    img.onload = () => {
      if (objectUrl) URL.revokeObjectURL(objectUrl);
      resolve(img);
    };
    img.onerror = () => {
      if (objectUrl) URL.revokeObjectURL(objectUrl);
      resolve(null);
    };
    img.src = targetSrc;
  });
}

async function renderEditorialLithoPoster(
  target: CurioShareTarget,
  ratio: PosterAspectRatio,
  stock: PosterStock
): Promise<Blob | null> {
  const { w, h } = POSTER_DIMENSIONS[ratio];
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;

  const isDark = stock === "obsidian";
  const palette = isDark
    ? {
        ground: "#141311",
        wash: "#1D1B17",
        plate: "#24211C",
        ink: "#F2EFE9",
        muted: "#A69F93",
        ochre: "#D69A47",
        ochreSoft: "rgba(214, 154, 71, 0.16)",
        rule: "rgba(214, 154, 71, 0.28)",
      }
    : {
        ground: "#F6F5F0",
        wash: "#EDEAE1",
        plate: "#E5E0D4",
        ink: "#1B1916",
        muted: "#655F55",
        ochre: "#C88E3E",
        ochreSoft: "rgba(200, 142, 62, 0.14)",
        rule: "rgba(27, 25, 22, 0.14)",
      };

  // 1. Planographic paper ground + subtle inner monograph frame
  ctx.fillStyle = palette.ground;
  ctx.fillRect(0, 0, w, h);

  const pad = 64;
  ctx.strokeStyle = palette.rule;
  ctx.lineWidth = 2;
  ctx.strokeRect(pad - 18, pad - 18, w - (pad - 18) * 2, h - (pad - 18) * 2);

  // 2. Top monograph header with Fourier Superellipse Pebble
  const headerY = pad + 26;
  drawSuperellipsePath(ctx, pad + 18, headerY - 8, 16, 16, 2.6);
  ctx.fillStyle = palette.ochre;
  ctx.fill();

  ctx.fillStyle = palette.muted;
  ctx.font = '600 22px "JetBrains Mono", ui-monospace, monospace';
  const kicker = (target.kicker || target.app.replace("_", " ")).toUpperCase();
  ctx.fillText(`CURIO · ${kicker}`, pad + 48, headerY);

  // 3. Artwork plate (same-origin local media or typographic Fourier plate)
  const plateTop = headerY + 38;
  const plateH =
    ratio === "1:1"
      ? Math.round(h * 0.44)
      : ratio === "4:5"
      ? Math.round(h * 0.48)
      : Math.round(h * 0.50);
  const plateW = w - pad * 2;

  ctx.save();
  drawSuperellipsePath(
    ctx,
    pad + plateW / 2,
    plateTop + plateH / 2,
    plateW / 2,
    plateH / 2,
    7.5
  );
  ctx.fillStyle = palette.wash;
  ctx.fill();
  ctx.clip();

  const mediaSrc = toSameOriginMediaUrl(target.imageUrl);
  const loadedImg = mediaSrc ? await loadSameOriginImage(mediaSrc) : null;
  if (loadedImg && loadedImg.naturalWidth > 0 && loadedImg.naturalHeight > 0) {
    const innerPad = target.app === "cellar" ? 32 : 0;
    const availW = plateW - innerPad * 2;
    const availH = plateH - innerPad * 2;
    if (target.app === "cellar") {
      // Bottle silhouette: contain cleanly inside archival plate
      const scale = Math.min(availW / loadedImg.naturalWidth, availH / loadedImg.naturalHeight);
      const dw = loadedImg.naturalWidth * scale;
      const dh = loadedImg.naturalHeight * scale;
      const dx = pad + (plateW - dw) / 2;
      const dy = plateTop + (plateH - dh) / 2;
      ctx.drawImage(loadedImg, dx, dy, dw, dh);
    } else {
      // Cover/artwork plate: balanced contain for portrait books/posters, cover for wide frames
      const imgAspect = loadedImg.naturalWidth / loadedImg.naturalHeight;
      const plateAspect = plateW / plateH;
      if (imgAspect < 0.85) {
        const scale = Math.min(
          (plateW - 48) / loadedImg.naturalWidth,
          (plateH - 48) / loadedImg.naturalHeight
        );
        const dw = loadedImg.naturalWidth * scale;
        const dh = loadedImg.naturalHeight * scale;
        ctx.drawImage(
          loadedImg,
          pad + (plateW - dw) / 2,
          plateTop + (plateH - dh) / 2,
          dw,
          dh
        );
      } else {
        const scale = Math.max(plateW / loadedImg.naturalWidth, plateH / loadedImg.naturalHeight);
        const dw = loadedImg.naturalWidth * scale;
        const dh = loadedImg.naturalHeight * scale;
        ctx.drawImage(
          loadedImg,
          pad + (plateW - dw) / 2,
          plateTop + (plateH - dh) / 2,
          dw,
          dh
        );
        if (imgAspect !== plateAspect) {
          ctx.fillStyle = "rgba(0,0,0,0.03)";
          ctx.fillRect(pad, plateTop, plateW, plateH);
        }
      }
    }
  } else {
    // Typographic monograph emblem when no local photo exists
    drawSuperellipsePath(
      ctx,
      pad + plateW / 2,
      plateTop + plateH / 2,
      Math.min(plateW, plateH) * 0.24,
      Math.min(plateW, plateH) * 0.24,
      2.6
    );
    ctx.fillStyle = palette.ochreSoft;
    ctx.fill();
    ctx.strokeStyle = palette.ochre;
    ctx.lineWidth = 3;
    ctx.stroke();

    ctx.fillStyle = palette.ochre;
    ctx.font = '700 72px "Bricolage Grotesque", Georgia, serif';
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    const monogram = (target.title.trim()[0] || "C").toUpperCase();
    ctx.fillText(monogram, pad + plateW / 2, plateTop + plateH / 2 + 4);
    ctx.textAlign = "left";
    ctx.textBaseline = "alphabetic";
  }
  ctx.restore();

  // 4. Editorial typography block
  let cursorY = plateTop + plateH + 62;
  const textW = w - pad * 2;

  ctx.fillStyle = palette.ink;
  const titleFontPx = ratio === "1:1" ? 46 : 54;
  ctx.font = `700 ${titleFontPx}px "Bricolage Grotesque", Georgia, serif`;
  const titleLines = wrapCanvasLines(
    ctx,
    cleanPublicText(target.title, 160),
    textW,
    ratio === "1:1" ? 2 : 3
  );
  for (const line of titleLines) {
    ctx.fillText(line, pad, cursorY);
    cursorY += Math.round(titleFontPx * 1.16);
  }

  if (target.subtitle) {
    cursorY += 6;
    ctx.fillStyle = palette.ochre;
    ctx.font = '600 28px "Roboto Flex", -apple-system, BlinkMacSystemFont, sans-serif';
    const subLines = wrapCanvasLines(ctx, cleanPublicText(target.subtitle, 120), textW, 1);
    for (const line of subLines) {
      ctx.fillText(line, pad, cursorY);
      cursorY += 38;
    }
  }

  const pills = (target.metaPills ?? [])
    .map((p) => cleanPublicText(p, 36))
    .filter(Boolean)
    .slice(0, 4);
  if (pills.length > 0) {
    cursorY += 12;
    ctx.font = '500 21px "JetBrains Mono", ui-monospace, monospace';
    let pillX = pad;
    for (const pill of pills) {
      const label = pill.toUpperCase();
      const pw = ctx.measureText(label).width + 32;
      if (pillX + pw > w - pad) break;
      ctx.fillStyle = palette.ochreSoft;
      ctx.beginPath();
      ctx.roundRect(pillX, cursorY - 24, pw, 36, 18);
      ctx.fill();
      ctx.fillStyle = palette.ochre;
      ctx.fillText(label, pillX + 16, cursorY);
      pillX += pw + 12;
    }
    cursorY += 36;
  }

  const summary = cleanPublicText(target.summary, ratio === "9:16" ? 260 : 170);
  if (summary && ratio !== "1:1") {
    cursorY += 18;
    ctx.fillStyle = palette.muted;
    ctx.font = '400 25px "Roboto Flex", -apple-system, BlinkMacSystemFont, sans-serif';
    const maxSumLines = ratio === "9:16" ? 5 : 3;
    const sumLines = wrapCanvasLines(ctx, summary, textW, maxSumLines);
    for (const line of sumLines) {
      if (cursorY > h - pad - 54) break;
      ctx.fillText(line, pad, cursorY);
      cursorY += 36;
    }
  }

  // 5. Bottom archival colophon
  const footerY = h - pad + 4;
  ctx.strokeStyle = palette.rule;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(pad, footerY - 34);
  ctx.lineTo(w - pad, footerY - 34);
  ctx.stroke();

  ctx.fillStyle = palette.muted;
  ctx.font = '500 20px "JetBrains Mono", ui-monospace, monospace';
  ctx.fillText("CURIO ARCHIVAL MONOGRAPH", pad, footerY);

  return new Promise((resolve) => {
    canvas.toBlob((b) => resolve(b), "image/png");
  });
}

export function CurioShareModal({
  target,
  onClose,
  initialTab = "link",
}: CurioShareModalProps) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const [tab, setTab] = useState<ShareTab>(initialTab);
  const [tier, setTier] = useState<ShareTier>("home");
  const [ttl, setTtl] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{ url: string; expires_at?: number | null } | null>(null);
  const [copied, setCopied] = useState(false);

  // Editorial Litho Card state
  const [ratio, setRatio] = useState<PosterAspectRatio>("4:5");
  const [stock, setStock] = useState<PosterStock>("alabaster");
  const [posterBlob, setPosterBlob] = useState<Blob | null>(null);
  const [posterPreviewUrl, setPosterPreviewUrl] = useState<string | null>(null);
  const [posterBusy, setPosterBusy] = useState(false);
  const [posterCopied, setPosterCopied] = useState(false);

  const targetKey = target ? `${target.app}:${target.ref}` : "";

  useEffect(() => {
    if (!target) return;
    setTab(initialTab);
    setTier("home");
    setTtl(null);
    setBusy(false);
    setError(null);
    setResult(null);
    setCopied(false);
    setPosterCopied(false);
  }, [targetKey, initialTab, target]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (target && !dialog.open) {
      dialog.showModal();
    } else if (!target && dialog.open) {
      dialog.close();
    }
  }, [target]);

  useEffect(() => {
    if (!target || tab !== "poster") return;
    let cancelled = false;
    let createdObjectUrl: string | null = null;
    setPosterBusy(true);
    setPosterCopied(false);

    renderEditorialLithoPoster(target, ratio, stock)
      .then((blob) => {
        if (cancelled) return;
        setPosterBlob(blob);
        if (blob) {
          createdObjectUrl = URL.createObjectURL(blob);
          setPosterPreviewUrl(createdObjectUrl);
        } else {
          setPosterPreviewUrl(null);
        }
      })
      .finally(() => {
        if (!cancelled) setPosterBusy(false);
      });

    return () => {
      cancelled = true;
      if (createdObjectUrl) {
        URL.revokeObjectURL(createdObjectUrl);
      }
    };
  }, [target, tab, ratio, stock]);

  const neverSharedLabel = useMemo(() => {
    if (target?.neverSharedNote) return target.neverSharedNote;
    if (target?.app === "cellar") {
      return "Never shared: purchase prices, cellar location/stock, drinking log notes.";
    }
    if (target?.app === "curio_board") {
      return "Never shared: sealed notes, purchase prices, personal notes, or street addresses.";
    }
    return "Never shared: purchase prices, personal notes, exact locations, or private logs.";
  }, [target]);

  const selectTier = (next: ShareTier) => {
    setTier(next);
    setError(null);
    setResult(null);
    setCopied(false);
    if (next === "home") {
      setTtl(null);
    } else if (ttl === null) {
      setTtl(30);
    }
  };

  const handleCopyUrl = async (url: string) => {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(url);
        setCopied(true);
      }
    } catch {
      setCopied(false);
    }
  };

  const mintHome = useCallback(async (): Promise<{
    ok: boolean;
    url: string;
    expires_at?: number | null;
    error?: string;
    detail?: string;
  }> => {
    if (!target) throw new Error("No share target");
    const res = await apiFetch("/api/v1/shares/mint", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        app: target.app,
        ref: target.ref,
        tier: "home",
        ttl_days: ttl,
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.ok || !data?.url) {
      throw new Error(data?.detail || data?.error || `Failed (${res.status})`);
    }
    return data;
  }, [target, ttl]);

  const handleCreateHome = async () => {
    setBusy(true);
    setError(null);
    setCopied(false);

    const mintPromise = mintHome();

    let clipboardWrite: Promise<void> | null = null;
    if (
      typeof navigator !== "undefined" &&
      typeof ClipboardItem !== "undefined" &&
      typeof navigator.clipboard?.write === "function"
    ) {
      try {
        clipboardWrite = navigator.clipboard.write([
          new ClipboardItem({
            "text/plain": mintPromise.then((res) => new Blob([res.url], { type: "text/plain" })),
          }),
        ]);
        clipboardWrite.catch(() => {});
      } catch {
        clipboardWrite = null;
      }
    }

    try {
      const res = await mintPromise;
      setResult(res);

      let didCopy = false;
      if (clipboardWrite) {
        try {
          await clipboardWrite;
          didCopy = true;
        } catch {
          didCopy = false;
        }
      }
      if (!didCopy && typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
        try {
          await navigator.clipboard.writeText(res.url);
          didCopy = true;
        } catch {
          didCopy = false;
        }
      }
      setCopied(didCopy);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleOpenCos = () => {
    if (!target) return;
    const cosOrigin =
      typeof window !== "undefined" && window.location.hostname.endsWith(".ts.net")
        ? `https://${window.location.hostname}:18768`
        : "http://127.0.0.1:8768";
    const cosUrl = new URL("/cos", cosOrigin);
    cosUrl.searchParams.set("tab", "instinct");
    cosUrl.searchParams.set("share_app", target.app);
    cosUrl.searchParams.set("share_ref", target.ref);
    cosUrl.searchParams.set("share_tier", tier);
    cosUrl.searchParams.set("share_ttl", String(ttl ?? 30));
    cosUrl.hash = "shares-card";
    window.open(cosUrl.toString(), "_blank", "noopener");
    onClose();
  };

  const handleDownloadPoster = () => {
    if (!posterBlob || !target) return;
    const slug =
      target.title
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-+|-+$/g, "")
        .slice(0, 48) || "curio-card";
    const url = URL.createObjectURL(posterBlob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${slug}-${ratio.replace(":", "x")}.png`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handleCopyPosterImage = async () => {
    if (!posterBlob) return;
    if (
      typeof navigator !== "undefined" &&
      typeof ClipboardItem !== "undefined" &&
      typeof navigator.clipboard?.write === "function"
    ) {
      try {
        await navigator.clipboard.write([
          new ClipboardItem({ "image/png": posterBlob }),
        ]);
        setPosterCopied(true);
      } catch {
        setPosterCopied(false);
      }
    }
  };

  if (!target) return null;

  const tierSegStyle = (active: boolean): React.CSSProperties => ({
    flexDirection: "column",
    alignItems: "flex-start",
    whiteSpace: "normal",
    textAlign: "left",
    padding: "10px 12px",
    flexShrink: 0,
    ...(active
      ? {
          background: "var(--p-900-wash, var(--brand-soft))",
          color: "var(--p-900-ink, var(--foreground))",
          borderRadius: "16px",
        }
      : {}),
  });

  return (
    <dialog
      ref={dialogRef}
      data-testid="curio-share-modal"
      aria-labelledby="curio-share-title"
      className="asp-dialog w-full max-w-md overflow-hidden p-0 bg-[var(--sys-low-wash,var(--card))] text-foreground"
      style={{ margin: "auto" }}
      onCancel={(e) => {
        if (busy) e.preventDefault();
      }}
      onClose={() => {
        if (!busy) onClose();
      }}
      onClick={(e) => {
        if (e.target === dialogRef.current && !busy) dialogRef.current.close();
      }}
    >
      <div className="flex items-start justify-between gap-3 px-5 py-4 border-b border-[var(--sys-hairline,var(--border))]">
        <div className="min-w-0">
          <h3 id="curio-share-title" className="text-base font-semibold tracking-tight truncate">
            {target.app === "cellar"
              ? "Share bottle"
              : target.app === "curio_board"
              ? "Share curated board"
              : "Share from Curio"}
          </h3>
          <p className="text-xs text-muted-foreground mt-0.5 truncate">
            {target.title}
            {target.subtitle ? ` · ${target.subtitle}` : ""}
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close share modal"
          className="p-1.5 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted transition-colors cursor-pointer shrink-0"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* 2-Tab Switcher: Redacted Link vs Editorial Litho Card */}
      <div className="px-5 pt-3 pb-2 border-b border-[var(--sys-hairline,var(--border))]">
        <div
          role="tablist"
          aria-label="Share format"
          className="asp-connected-group"
        >
          <button
            type="button"
            role="tab"
            aria-selected={tab === "link"}
            data-active={tab === "link"}
            onClick={() => setTab("link")}
            className={`asp-connected-btn${tab === "link" ? " active" : ""}`}
          >
            <Link2 className="w-3.5 h-3.5" />
            <span>Redacted Link</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === "poster"}
            data-active={tab === "poster"}
            onClick={() => setTab("poster")}
            className={`asp-connected-btn${tab === "poster" ? " active" : ""}`}
          >
            <ImageIcon className="w-3.5 h-3.5" />
            <span>Editorial Card</span>
          </button>
        </div>
      </div>

      {tab === "link" ? (
        <>
          <div className="asp-share-sheet p-5 space-y-4">
            <div className="space-y-2">
              <div className="text-xs font-mono uppercase tracking-wider text-muted-foreground">
                Audience
              </div>
              <div
                className="asp-share-tiers"
                style={{ flexDirection: "column", flexShrink: 0 }}
                role="radiogroup"
                aria-label="Share audience"
              >
                <button
                  type="button"
                  role="radio"
                  aria-checked={tier === "home"}
                  onClick={() => selectTier("home")}
                  className="asp-share-seg"
                  style={tierSegStyle(tier === "home")}
                >
                  <span className="text-xs font-semibold">Home (Tailscale)</span>
                  <span className="text-xs opacity-80">
                    data.carlosgmt.com · 1-tap private link
                  </span>
                </button>
                <button
                  type="button"
                  role="radio"
                  aria-checked={tier === "public"}
                  onClick={() => selectTier("public")}
                  className="asp-share-seg"
                  style={tierSegStyle(tier === "public")}
                >
                  <span className="text-xs font-semibold">Anyone with the link</span>
                  <span className="text-xs opacity-80">
                    s.carlosgmt.com · reviewed in CoS
                  </span>
                </button>
                <button
                  type="button"
                  role="radio"
                  aria-checked={tier === "gated"}
                  onClick={() => selectTier("gated")}
                  className="asp-share-seg"
                  style={tierSegStyle(tier === "gated")}
                >
                  <span className="text-xs font-semibold">Named people (email code)</span>
                  <span className="text-xs opacity-80">
                    s.carlosgmt.com · email OTP in CoS
                  </span>
                </button>
              </div>
            </div>

            <div className="space-y-2">
              <div className="text-xs font-mono uppercase tracking-wider text-muted-foreground">
                Expires
              </div>
              <div
                className="asp-share-ttl"
                style={{ flexShrink: 0 }}
                role="group"
                aria-label="Expiration"
              >
                {TTL_OPTIONS.map((opt) => {
                  const disabled = tier !== "home" && opt.value === null;
                  return (
                    <button
                      key={String(opt.value)}
                      type="button"
                      disabled={disabled}
                      aria-pressed={ttl === opt.value}
                      onClick={() => setTtl(opt.value)}
                      className={`asp-share-seg text-xs${
                        disabled ? " opacity-40 cursor-not-allowed" : ""
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex items-start gap-2 px-3 py-2.5 rounded-xl bg-[var(--sys-base-wash,var(--muted))] text-xs text-muted-foreground">
              <Lock className="w-3.5 h-3.5 mt-0.5 shrink-0 text-[var(--brand)]" />
              <span>{neverSharedLabel}</span>
            </div>

            {error && (
              <div className="px-3 py-2 rounded-xl bg-destructive/10 text-xs text-destructive">
                {error}
              </div>
            )}

            {result && (
              <div className="p-3 rounded-xl bg-[var(--brand-soft)] space-y-2">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
                  <Check className="w-3.5 h-3.5 text-[var(--brand)]" />
                  <span>{copied ? "Link ready · copied to clipboard" : "Link ready"}</span>
                </div>
                <div className="asp-share-link-row">
                  <input
                    type="text"
                    readOnly
                    value={result.url}
                    onFocus={(e) => e.currentTarget.select()}
                    className="asp-share-url bg-transparent border-none outline-none text-xs"
                  />
                  <button
                    type="button"
                    onClick={() => handleCopyUrl(result.url)}
                    className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-card text-xs hover:bg-muted cursor-pointer shrink-0${
                      copied ? " asp-copied-pop" : ""
                    }`}
                  >
                    <Copy className="w-3 h-3" /> {copied ? "Copied" : "Copy"}
                  </button>
                  <a
                    href={result.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-card text-xs hover:bg-muted shrink-0"
                  >
                    <ExternalLink className="w-3 h-3" /> Open
                  </a>
                </div>
              </div>
            )}
          </div>

          <div className="flex items-center justify-end gap-2 px-5 py-3.5 border-t border-[var(--sys-hairline,var(--border))] bg-[var(--sys-base-wash,var(--muted))]">
            <button
              type="button"
              onClick={onClose}
              className="px-3 py-1.5 rounded-lg text-xs font-medium text-muted-foreground hover:text-foreground hover:bg-muted transition-colors cursor-pointer"
            >
              Close
            </button>
            {tier === "home" ? (
              <button
                type="button"
                disabled={busy}
                onClick={handleCreateHome}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-medium bg-[var(--brand)] text-[var(--brand-foreground)] hover:opacity-90 disabled:opacity-50 transition-opacity cursor-pointer"
              >
                <Share2 className="w-3.5 h-3.5" />
                <span>{busy ? "Creating..." : result ? "Create new link" : "Create link"}</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={handleOpenCos}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-medium bg-[var(--brand)] text-[var(--brand-foreground)] hover:opacity-90 transition-opacity cursor-pointer"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span>Queue in CoS →</span>
              </button>
            )}
          </div>
        </>
      ) : (
        <>
          <div className="p-5 space-y-4">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="asp-connected-group" role="group" aria-label="Poster aspect ratio">
                {(["4:5", "1:1", "9:16"] as const).map((r) => (
                  <button
                    key={r}
                    type="button"
                    aria-pressed={ratio === r}
                    data-active={ratio === r}
                    onClick={() => setRatio(r)}
                    className={`asp-connected-btn${ratio === r ? " active" : ""}`}
                  >
                    {r}
                  </button>
                ))}
              </div>

              <div className="asp-connected-group" role="group" aria-label="Paper stock">
                {(["alabaster", "obsidian"] as const).map((st) => (
                  <button
                    key={st}
                    type="button"
                    aria-pressed={stock === st}
                    data-active={stock === st}
                    onClick={() => setStock(st)}
                    className={`asp-connected-btn capitalize${stock === st ? " active" : ""}`}
                  >
                    {st}
                  </button>
                ))}
              </div>
            </div>

            <div className="asp-poster-frame flex items-center justify-center rounded-2xl bg-[var(--sys-base-wash,var(--secondary))] p-3 max-h-[340px] overflow-hidden">
              {posterPreviewUrl ? (
                <img
                  src={posterPreviewUrl}
                  alt={`${target.title} litho card`}
                  style={{ aspectRatio: POSTER_DIMENSIONS[ratio].cssAspect }}
                  className="max-h-[312px] w-auto object-contain rounded-xl"
                />
              ) : (
                <div className="h-56 flex items-center justify-center text-xs font-mono text-muted-foreground">
                  {posterBusy ? "Rendering litho monograph..." : "Preview unavailable"}
                </div>
              )}
            </div>

            <div className="flex items-start gap-2 px-3 py-2 rounded-xl bg-[var(--sys-base-wash,var(--muted))] text-xs text-muted-foreground">
              <Lock className="w-3.5 h-3.5 mt-0.5 shrink-0 text-[var(--brand)]" />
              <span>Allowlisted monograph PNG — zero prices, notes, GPS, or EXIF metadata.</span>
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 px-5 py-3.5 border-t border-[var(--sys-hairline,var(--border))] bg-[var(--sys-base-wash,var(--muted))]">
            <button
              type="button"
              onClick={onClose}
              className="px-3 py-1.5 rounded-lg text-xs font-medium text-muted-foreground hover:text-foreground hover:bg-muted transition-colors cursor-pointer"
            >
              Close
            </button>
            <button
              type="button"
              disabled={!posterBlob || posterBusy}
              onClick={handleCopyPosterImage}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-card text-foreground hover:bg-muted disabled:opacity-50 transition-colors cursor-pointer"
            >
              {posterCopied ? <Check className="w-3.5 h-3.5 text-[var(--brand)]" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{posterCopied ? "Copied" : "Copy PNG"}</span>
            </button>
            <button
              type="button"
              disabled={!posterBlob || posterBusy}
              onClick={handleDownloadPoster}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-medium bg-[var(--brand)] text-[var(--brand-foreground)] hover:opacity-90 disabled:opacity-50 transition-opacity cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export PNG</span>
            </button>
          </div>
        </>
      )}
    </dialog>
  );
}
