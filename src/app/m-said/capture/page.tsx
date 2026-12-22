"use client";

import React from "react";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { QuoteCaptureWidget } from "@/components/quotes/QuoteCaptureWidget";

export default function MSaidCapturePage() {
  return (
    <main className="min-h-screen bg-background text-foreground px-4 py-6 sm:py-10">
      <div className="max-w-md mx-auto space-y-5">
        <header className="flex items-center justify-between gap-3">
          <Link
            href="/?list=m-said"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-mono border border-border bg-card text-foreground hover:border-[var(--brand)]/50 transition-colors"
          >
            <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
            <span>M said</span>
          </Link>
          <span className="text-xs font-mono px-2.5 py-1 rounded-full bg-secondary border border-border text-muted-foreground">
            Private
          </span>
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
