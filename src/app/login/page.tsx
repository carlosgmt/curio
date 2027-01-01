import React, { Suspense } from "react";
import Link from "next/link";
import { ShieldCheck } from "lucide-react";
import { AuthForm } from "@/components/auth/AuthForm";
import { CurioLogo } from "@/components/layout/CurioLogo";

export const metadata = {
  title: "Sign In — Curio",
  description: "Sign in to your sovereign archive and curation rooms.",
};

export default function LoginPage() {
  return (
    <div className="min-h-screen bg-background text-foreground flex flex-col justify-between">
      <header className="w-full px-6 py-6 max-w-7xl mx-auto flex items-center justify-between">
        <Link href="/" className="inline-flex items-center gap-2 hover:opacity-85 transition-opacity">
          <CurioLogo size={24} />
        </Link>

        <Link
          href="/"
          className="text-xs font-mono text-muted-foreground hover:text-foreground transition-colors"
        >
          ← Back to Curio
        </Link>
      </header>

      <main className="w-full max-w-md mx-auto px-4 py-8">
        <div className="text-center mb-6">
          <h1 className="text-2xl sm:text-3xl font-serif-editorial font-extrabold tracking-[-0.025em] text-foreground">
            Welcome Back to Curio
          </h1>
          <p className="text-xs text-muted-foreground mt-2 max-w-sm mx-auto">
            Access your personal rooms for estate wines, 3D books, cinema posters, places, and sovereign memos.
          </p>
        </div>

        <div className="bg-card rounded-3xl overflow-hidden">
          <Suspense
            fallback={
              <div className="p-8 text-center text-xs text-muted-foreground font-mono">
                Loading sign in...
              </div>
            }
          >
            <AuthForm initialMode="login" />
          </Suspense>
        </div>

        <div className="mt-6 flex items-center justify-center gap-2 text-xs font-mono text-muted-foreground text-center">
          <ShieldCheck className="w-4 h-4 text-[var(--positive)] shrink-0" />
          <span>Local-first privacy · Sealed memos and quotes never leave your vault</span>
        </div>
      </main>

      <footer className="w-full py-6 text-center text-xs text-muted-foreground font-mono">
        Curio · Planographic Sovereign Archive
      </footer>
    </div>
  );
}
