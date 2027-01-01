"use client";

import React, { useState } from "react";
import Link from "next/link";
import {
  Bookmark,
  ChevronDown,
  Download,
  LogOut,
  Settings,
  Share,
  Sparkles,
  Upload,
} from "lucide-react";
import { ClipperModal } from "@/components/clip/ClipperModal";
import { useInstallPrompt } from "@/components/pwa/useInstallPrompt";

export interface UserNavProps {
  user: {
    id: string;
    username: string;
    displayName?: string | null;
    avatarUrl?: string | null;
    isPro?: boolean;
    aiCreditsRemaining?: number;
    onboardingCompleted?: boolean;
  } | null;
  onOpenAuth: (tab?: "login" | "register") => void;
  onOpenOnboarding: () => void;
  onOpenImporter?: () => void;
  onLogout: () => void;
}

export function UserNav({
  user,
  onOpenAuth,
  onOpenOnboarding,
  onOpenImporter,
  onLogout,
}: UserNavProps) {
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [clipperModalOpen, setClipperModalOpen] = useState(false);
  const install = useInstallPrompt();

  if (!user) {
    return (
      <div className="flex items-center gap-2">
        <Link
          href="/login"
          onClick={(e) => {
            if (onOpenAuth) {
              e.preventDefault();
              onOpenAuth("login");
            }
          }}
          className="px-3.5 py-1.5 rounded-[12px] text-xs font-medium text-muted-foreground hover:text-foreground hover:bg-secondary transition-colors cursor-pointer"
        >
          Log In
        </Link>
        <Link
          href="/register"
          onClick={(e) => {
            if (onOpenAuth) {
              e.preventDefault();
              onOpenAuth("register");
            }
          }}
          className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-[12px] text-xs font-mono font-medium bg-[var(--brand)] text-[var(--brand-foreground)] hover:opacity-90 transition-opacity cursor-pointer"
        >
          <Sparkles className="w-3.5 h-3.5 text-[var(--brand-foreground)]" />
          <span>Sign Up</span>
        </Link>
      </div>
    );
  }

  const initials = (user.displayName || user.username || "U")
    .slice(0, 2)
    .toUpperCase();

  return (
    <div className="relative inline-block text-left">
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => setDropdownOpen((prev) => !prev)}
          className="flex items-center gap-2 p-1.5 pr-2.5 rounded-2xl bg-card hover:bg-secondary transition-colors cursor-pointer"
        >
          {user.avatarUrl ? (
            <img
              src={user.avatarUrl}
              alt={user.displayName || user.username}
              className="w-6 h-6 rounded-xl object-cover"
            />
          ) : (
            <div className="w-6 h-6 rounded-xl bg-[var(--brand)] text-[var(--brand-foreground)] text-xs font-mono font-bold flex items-center justify-center">
              {initials}
            </div>
          )}

          <div className="text-left hidden sm:block">
            <span className="text-xs font-medium text-foreground font-mono block leading-none">
              @{user.username}
            </span>
          </div>

          <ChevronDown className="w-3.5 h-3.5 text-muted-foreground" />
        </button>
      </div>

      {dropdownOpen && (
        <>
          <div
            className="fixed inset-0 z-40"
            onClick={() => setDropdownOpen(false)}
          />
          <div className="absolute right-0 mt-2 w-60 rounded-2xl bg-card p-2 z-50 text-xs">
            <div className="p-2 border-b border-border mb-1">
              <div className="font-bold text-foreground">
                {user.displayName || `@${user.username}`}
              </div>
              <div className="text-muted-foreground font-mono text-xs mt-0.5">
                @{user.username}
              </div>
            </div>

            <Link
              href="/settings"
              data-testid="user-nav-settings"
              onClick={() => setDropdownOpen(false)}
              className="w-full flex items-center gap-2 p-2 rounded-xl text-foreground hover:bg-secondary transition-colors text-left"
            >
              <Settings className="w-3.5 h-3.5 text-[var(--brand)]" />
              <span>Settings &amp; Connections</span>
            </Link>

            <button
              type="button"
              onClick={() => {
                setDropdownOpen(false);
                onOpenOnboarding();
              }}
              className="w-full flex items-center gap-2 p-2 rounded-xl text-foreground hover:bg-secondary transition-colors text-left cursor-pointer"
            >
              <Sparkles className="w-3.5 h-3.5 text-[var(--brand)]" />
              <span>Bring in Collections &amp; Starters</span>
            </button>

            {onOpenImporter && (
              <button
                type="button"
                onClick={() => {
                  setDropdownOpen(false);
                  onOpenImporter();
                }}
                className="w-full flex items-center gap-2 p-2 rounded-xl text-foreground hover:bg-secondary transition-colors text-left cursor-pointer"
              >
                <Upload className="w-3.5 h-3.5 text-[var(--brand)]" />
                <span>Import CSV &amp; Data</span>
              </button>
            )}

            {install.canInstall && !install.isStandalone && (
              <button
                type="button"
                data-testid="pwa-install"
                onClick={() => {
                  setDropdownOpen(false);
                  void install.promptInstall();
                }}
                className="w-full flex items-center gap-2 p-2 rounded-xl text-foreground hover:bg-secondary transition-colors text-left cursor-pointer"
              >
                <Download className="w-3.5 h-3.5 text-[var(--brand)]" />
                <span>Install Curio App</span>
              </button>
            )}

            {!install.canInstall && install.showIosHint && (
              <div
                data-testid="pwa-ios-hint"
                className="flex items-start gap-2 p-2 rounded-xl text-xs text-muted-foreground"
              >
                <Share className="w-3.5 h-3.5 text-[var(--brand)] shrink-0 mt-0.5" />
                <span>
                  Install: tap <strong>Share</strong>, then <strong>Add to Home Screen</strong>.
                </span>
              </div>
            )}

            <button
              type="button"
              onClick={() => {
                setDropdownOpen(false);
                setClipperModalOpen(true);
              }}
              className="w-full flex items-center gap-2 p-2 rounded-xl text-foreground hover:bg-secondary transition-colors text-left cursor-pointer"
            >
              <Bookmark className="w-3.5 h-3.5 text-[var(--brand)]" />
              <span>Web Clipper Bookmarklet</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setDropdownOpen(false);
                onLogout();
              }}
              className="w-full flex items-center gap-2 p-2 rounded-xl text-destructive hover:bg-secondary transition-colors text-left cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Log Out</span>
            </button>
          </div>
        </>
      )}

      <ClipperModal
        isOpen={clipperModalOpen}
        onClose={() => setClipperModalOpen(false)}
      />
    </div>
  );
}
