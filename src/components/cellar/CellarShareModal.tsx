"use client";

import { useEffect, useRef, useState } from "react";
import { Check, Copy, ExternalLink, Lock, Share2, X } from "lucide-react";
import { apiFetch } from "@/lib/apiClient";
import type { CellarWineView } from "@/lib/v2/api/cellar";

type ShareTier = "home" | "public" | "gated";

interface CellarShareModalProps {
  wine: CellarWineView | null;
  onClose: () => void;
}

const TTL_OPTIONS: Array<{ label: string; value: number | null }> = [
  { label: "Never", value: null },
  { label: "7 days", value: 7 },
  { label: "30 days", value: 30 },
  { label: "90 days", value: 90 },
];

export function CellarShareModal({ wine, onClose }: CellarShareModalProps) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const [tier, setTier] = useState<ShareTier>("home");
  const [ttl, setTtl] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{ url: string; expires_at?: number | null } | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!wine) return;
    setTier("home");
    setTtl(null);
    setBusy(false);
    setError(null);
    setResult(null);
    setCopied(false);
  }, [wine?.id]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (wine && !dialog.open) {
      dialog.showModal();
    } else if (!wine && dialog.open) {
      dialog.close();
    }
  }, [wine]);

  if (!wine) return null;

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

  const handleCopy = async (url: string) => {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(url);
        setCopied(true);
      }
    } catch {
      setCopied(false);
    }
  };

  const mintHome = async (): Promise<{ ok: boolean; url: string; expires_at?: number | null; error?: string; detail?: string }> => {
    const res = await apiFetch(`/api/v1/cellar/${encodeURIComponent(wine.id)}/share`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ tier: "home", ttl_days: ttl }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.ok || !data?.url) {
      throw new Error(data?.detail || data?.error || `Failed (${res.status})`);
    }
    return data;
  };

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
    const cosOrigin = window.location.hostname.endsWith(".ts.net")
      ? `https://${window.location.hostname}:18768`
      : "http://127.0.0.1:8768";
    const cosUrl = new URL("/cos", cosOrigin);
    cosUrl.searchParams.set("tab", "instinct");
    cosUrl.searchParams.set("share_app", "cellar");
    cosUrl.searchParams.set("share_ref", wine.id);
    cosUrl.searchParams.set("share_tier", tier);
    cosUrl.searchParams.set("share_ttl", String(ttl ?? 30));
    cosUrl.hash = "shares-card";
    window.open(cosUrl.toString(), "_blank", "noopener");
    onClose();
  };

  const tierSegStyle = (active: boolean): React.CSSProperties => ({
    flexDirection: "column",
    alignItems: "flex-start",
    whiteSpace: "normal",
    textAlign: "left",
    padding: "10px 12px",
    flexShrink: 0,
    ...(active
      ? {
          background: "var(--p-900-wash, var(--p-900))",
          color: "var(--p-900-ink)",
          borderRadius: "14px",
        }
      : {}),
  });

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="cellar-share-title"
      className="asp-dialog w-full max-w-md overflow-hidden p-0"
      style={{ margin: "auto" }}
      onCancel={(e) => {
        if (busy) {
          e.preventDefault();
        }
      }}
      onClose={() => {
        if (!busy) onClose();
      }}
      onClick={(e) => {
        if (e.target === dialogRef.current && !busy) dialogRef.current.close();
      }}
    >
      <div className="flex items-start justify-between gap-3 px-5 py-4 border-b border-border">
        <div>
          <h3 id="cellar-share-title" className="text-base font-semibold tracking-tight">
            Share bottle
          </h3>
          <p className="text-xs text-muted-foreground mt-0.5 line-clamp-1">
            {wine.title}
            {wine.vintage ? ` · ${wine.vintage}` : ""}
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close share modal"
          className="p-1 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted transition-colors cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="asp-share-sheet p-5">
        <div className="space-y-2">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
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
              <span className="text-[11px] opacity-80">data.carlosgmt.com · 1-tap private link</span>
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
              <span className="text-[11px] opacity-80">s.carlosgmt.com · reviewed in CoS</span>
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
              <span className="text-[11px] opacity-80">s.carlosgmt.com · email OTP in CoS</span>
            </button>
          </div>
        </div>

        <div className="space-y-2">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
            Expires
          </div>
          <div className="asp-share-ttl" style={{ flexShrink: 0 }} role="group" aria-label="Expiration">
            {TTL_OPTIONS.map((opt) => {
              const disabled = tier !== "home" && opt.value === null;
              return (
                <button
                  key={String(opt.value)}
                  type="button"
                  disabled={disabled}
                  aria-pressed={ttl === opt.value}
                  onClick={() => setTtl(opt.value)}
                  className={`asp-share-seg${disabled ? " opacity-40 cursor-not-allowed" : ""}`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex items-start gap-2 px-3 py-2 rounded-xl border border-border bg-muted/40 text-[11px] text-muted-foreground">
          <Lock className="w-3.5 h-3.5 mt-0.5 shrink-0" />
          <span>Never shared: purchase prices, cellar location/stock, drinking log notes.</span>
        </div>

        {error && (
          <div className="px-3 py-2 rounded-xl border border-red-500/40 bg-red-500/10 text-xs text-red-400">
            {error}
          </div>
        )}

        {result && (
          <div className="p-3 rounded-xl border border-emerald-500/40 bg-emerald-500/10 space-y-2">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-emerald-400">
              <Check className="w-3.5 h-3.5" />
              <span>{copied ? "Link ready · copied to clipboard" : "Link ready"}</span>
            </div>
            <div className="asp-share-link-row">
              <input
                type="text"
                readOnly
                value={result.url}
                onFocus={(e) => e.currentTarget.select()}
                className="asp-share-url bg-transparent border-none outline-none"
              />
              <button
                type="button"
                onClick={() => handleCopy(result.url)}
                className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-border bg-card text-xs hover:bg-muted cursor-pointer shrink-0${
                  copied ? " asp-copied-pop" : ""
                }`}
              >
                <Copy className="w-3 h-3" /> {copied ? "Copied" : "Copy"}
              </button>
              <a
                href={result.url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-border bg-card text-xs hover:bg-muted shrink-0"
              >
                <ExternalLink className="w-3 h-3" /> Open
              </a>
            </div>
          </div>
        )}
      </div>

      <div className="flex items-center justify-end gap-2 px-5 py-3.5 border-t border-border bg-muted/25">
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
            <span>Open in CoS</span>
          </button>
        )}
      </div>
    </dialog>
  );
}
