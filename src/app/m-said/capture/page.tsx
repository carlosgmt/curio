"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowLeft, Download, Smartphone, X } from "lucide-react";
import { QuoteCaptureWidget } from "@/components/quotes/QuoteCaptureWidget";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

export default function MSaidCapturePage() {
  const [isStandalone, setIsStandalone] = useState(false);
  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [installed, setInstalled] = useState(false);
  const [showHelp, setShowHelp] = useState(false);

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
    <main className="min-h-screen bg-background text-foreground px-4 py-6 sm:py-10">
      <div className="max-w-md mx-auto space-y-5">
        <header className="flex items-center justify-between gap-2">
          <Link
            href="/?list=m-said"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-mono border border-border bg-card text-foreground hover:border-[var(--brand)]/50 transition-colors"
          >
            <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
            <span>M said</span>
          </Link>

          <div className="flex items-center gap-2">
            {!isStandalone && !installed && (
              installPrompt ? (
                <button
                  type="button"
                  onClick={() => void handleInstall()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-mono bg-[var(--brand)] text-[var(--brand-foreground)] hover:opacity-90 transition-opacity cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Install M said</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setShowHelp((v) => !v)}
                  aria-expanded={showHelp}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-mono border border-border bg-card text-foreground hover:border-[var(--brand)]/50 transition-colors cursor-pointer"
                >
                  <Smartphone className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Home screen</span>
                </button>
              )
            )}
            <span className="text-xs font-mono px-2.5 py-1 rounded-full bg-secondary border border-border text-muted-foreground">
              Private
            </span>
          </div>
        </header>

        {showHelp && !isStandalone && !installed && (
          <div className="rounded-2xl border border-border bg-card p-4 text-xs space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="font-mono font-medium text-foreground">Add M said to home screen</span>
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
              <strong>Add to Home screen</strong> → <strong>Create shortcut</strong>, or long-press the{" "}
              <strong>Curio</strong> icon and drag <strong>M said</strong> onto your home screen.
            </p>
            <p className="text-muted-foreground leading-relaxed">
              <strong className="text-foreground">iOS:</strong> Share → <strong>Add to Home Screen</strong>.
            </p>
          </div>
        )}

        <div className="space-y-1">
          <h1 className="text-2xl font-bold tracking-tight font-heading">M said · Voice Quote</h1>
          <p className="text-xs text-muted-foreground">
            Record or share a voice note from WhatsApp to save it with date, Matilda&apos;s age, and location.
          </p>
        </div>

        <QuoteCaptureWidget variant="standalone" />
      </div>
    </main>
  );
}
