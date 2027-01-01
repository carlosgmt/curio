"use client";

import React from "react";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { QuoteCaptureWidget } from "@/components/quotes/QuoteCaptureWidget";
import { PwaInstallAction } from "@/components/pwa/PwaInstallAction";

export default function MSaidCapturePage() {
  return (
    <main className="min-h-screen bg-background text-foreground px-4 py-6 sm:py-10">
      <div className="max-w-md mx-auto space-y-5">
        <header className="flex items-center justify-between gap-2">
          <Link
            href="/?board=m-said"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[12px] text-xs font-mono bg-secondary text-foreground hover:opacity-90 transition-opacity"
          >
            <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
            <span>M said</span>
          </Link>

          <div className="flex items-center gap-2">
            <PwaInstallAction appName="M said" shortcutName="M said" />
            <span className="text-xs font-mono px-2.5 py-1 rounded-full bg-secondary border border-border text-muted-foreground">
              Private
            </span>
          </div>
        </header>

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
