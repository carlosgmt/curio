"use client";

import React, { useEffect, useRef, useState } from "react";
import { Download, Smartphone, X } from "lucide-react";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

export interface PwaInstallActionProps {
  appName: string;
  shortcutName?: string;
  compact?: boolean;
  className?: string;
}

export function PwaInstallAction({
  appName,
  shortcutName,
  compact = false,
  className = "",
}: PwaInstallActionProps) {
  const [isStandalone, setIsStandalone] = useState(false);
  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [installed, setInstalled] = useState(false);
  const [showHelp, setShowHelp] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const standalone =
      window.matchMedia?.("(display-mode: standalone)").matches ||
      Boolean((navigator as { standalone?: boolean }).standalone);
    setIsStandalone(standalone);

    const syncFromWindow = () => {
      const p = window.__curioInstallPrompt as BeforeInstallPromptEvent | undefined;
      if (p) setInstallPrompt(p);
    };
    syncFromWindow();

    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      window.__curioInstallPrompt = e;
      setInstallPrompt(e as BeforeInstallPromptEvent);
    };
    const onInstalled = () => {
      window.__curioInstallPrompt = undefined;
      setInstallPrompt(null);
      setInstalled(true);
      setShowHelp(false);
    };

    window.addEventListener("curio:install-available", syncFromWindow);
    window.addEventListener("beforeinstallprompt", onBeforeInstall);
    window.addEventListener("appinstalled", onInstalled);
    return () => {
      window.removeEventListener("curio:install-available", syncFromWindow);
      window.removeEventListener("beforeinstallprompt", onBeforeInstall);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  useEffect(() => {
    if (!showHelp) return;
    const onPointerDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setShowHelp(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setShowHelp(false);
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [showHelp]);

  if (isStandalone || installed) return null;

  const handleInstall = async () => {
    const prompt = installPrompt ?? (window.__curioInstallPrompt as BeforeInstallPromptEvent | undefined);
    if (!prompt) return;
    await prompt.prompt();
    const choice = await prompt.userChoice;
    if (choice.outcome === "accepted") {
      window.__curioInstallPrompt = undefined;
      setInstallPrompt(null);
      setInstalled(true);
      setShowHelp(false);
    }
  };

  return (
    <div ref={containerRef} className={`relative shrink-0 ${className}`}>
      {installPrompt ? (
        <button
          type="button"
          onClick={() => void handleInstall()}
          aria-label={`Install ${appName}`}
          title={`Install ${appName}`}
          className={
            compact
              ? "p-1.5 rounded-full border border-border bg-[var(--brand)] text-[var(--brand-foreground)] hover:opacity-90 transition-opacity cursor-pointer"
              : "inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-mono bg-[var(--brand)] text-[var(--brand-foreground)] hover:opacity-90 transition-opacity cursor-pointer"
          }
        >
          <Download className="w-3.5 h-3.5" aria-hidden="true" />
          {!compact && <span>Install {appName}</span>}
        </button>
      ) : (
        <button
          type="button"
          onClick={() => setShowHelp((v) => !v)}
          aria-expanded={showHelp}
          aria-label={`Add ${appName} to home screen`}
          title={`Add ${appName} to home screen`}
          className={
            compact
              ? "p-1.5 rounded-full border border-border bg-card text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
              : "inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-mono border border-border bg-card text-foreground hover:border-[var(--brand)]/50 transition-colors cursor-pointer"
          }
        >
          <Smartphone className="w-3.5 h-3.5" aria-hidden="true" />
          {!compact && <span>Home screen</span>}
        </button>
      )}

      {showHelp && (
        <div
          role="dialog"
          aria-label={`Add ${appName} to home screen`}
          className="absolute right-0 top-full mt-2 w-72 z-50 rounded-2xl border border-border bg-card p-3.5 text-xs space-y-2 text-left"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="font-mono font-medium text-foreground">Add {appName}</span>
            <button
              type="button"
              onClick={() => setShowHelp(false)}
              aria-label="Close instructions"
              className="p-1 rounded-full text-muted-foreground hover:text-foreground cursor-pointer"
            >
              <X className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>
          <p className="text-muted-foreground leading-relaxed">
            <strong className="text-foreground">Android:</strong> Chrome menu <span className="font-mono">⋮</span> →{" "}
            <strong>Add to Home screen</strong> → <strong>Create shortcut</strong>
            {shortcutName ? (
              <>
                , or long-press the <strong>Curio</strong> icon and drag <strong>{shortcutName}</strong> out.
              </>
            ) : (
              "."
            )}
          </p>
          <p className="text-muted-foreground leading-relaxed">
            <strong className="text-foreground">iOS:</strong> Share → <strong>Add to Home Screen</strong>.
          </p>
        </div>
      )}
    </div>
  );
}
