"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { ArrowRight, CheckCircle2, Loader2, Sparkles, XCircle } from "lucide-react";
import { apiFetch } from "@/lib/apiClient";
import { ClipperBookmarkletBar } from "@/components/clip/ClipperModal";
import { resolveExperienceDeepLink } from "@/lib/commerce/utilityDeepLinks";
import {
  decodeUniversalClipFragment,
  encodeUniversalClipFragment,
  getClipDestinationTarget,
  type ClipClassification,
  type ClipDestination,
  type UniversalClipPayload,
} from "@/lib/clip/protocol";

const PENDING_CLIP_STORAGE_KEY = "curio_pending_clip";

interface ClipSaveResult {
  status: "created" | "existing";
  save: { id: string; typePath?: string | null };
  entity: {
    title: string;
    brandOrCreator?: string | null;
    heroImageUrl?: string | null;
    typePath?: string | null;
    coreType?: string;
    coreStructuredData?: Record<string, unknown>;
  };
  routing: ClipClassification;
}

const DESTINATION_CHOICES: Array<{ id: ClipDestination; label: string }> = [
  { id: "closet", label: "Closet" },
  { id: "chef", label: "Chef" },
  { id: "my-stuff", label: "My Stuff" },
  { id: "curio", label: "Stay in Curio" },
];

export default function ClipRouterPage() {
  const [phase, setPhase] = useState<"loading" | "ready" | "setup" | "error">("loading");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [clip, setClip] = useState<UniversalClipPayload | null>(null);
  const [rawToken, setRawToken] = useState<string>("");
  const [result, setResult] = useState<ClipSaveResult | null>(null);
  const [redirectCancelled, setRedirectCancelled] = useState(false);
  const redirectTimerRef = useRef<number | null>(null);
  const startedRef = useRef(false);

  const cancelAutoRedirect = () => {
    setRedirectCancelled(true);
    if (redirectTimerRef.current !== null) {
      window.clearTimeout(redirectTimerRef.current);
      redirectTimerRef.current = null;
    }
  };

  const navigateToDestination = (dest: ClipDestination, saveId?: string | null, token?: string) => {
    cancelAutoRedirect();
    const target = getClipDestinationTarget(dest, saveId);
    if (dest === "curio") {
      window.location.replace(target.targetPath);
      return;
    }
    const suffix = token ? `#clip=${token}` : "";
    window.location.replace(`${target.targetPath}${suffix}`);
  };

  useEffect(() => {
    if (startedRef.current) return;
    startedRef.current = true;

    const hashOrSearch = window.location.hash || window.location.search;
    let decoded = decodeUniversalClipFragment(hashOrSearch);

    if (!decoded) {
      try {
        const storedToken = window.sessionStorage.getItem(PENDING_CLIP_STORAGE_KEY);
        if (storedToken) {
          decoded = decodeUniversalClipFragment(`#clip=${storedToken}`);
        }
      } catch {
        // ignore storage restrictions
      }
    }

    if (!decoded) {
      setPhase("setup");
      return;
    }

    const normalizedToken = encodeUniversalClipFragment(decoded.clip);
    setClip(decoded.clip);
    setRawToken(normalizedToken);

    if (window.location.hash.includes("clip=")) {
      window.history.replaceState({}, "", window.location.pathname);
    }

    (async () => {
      try {
        const res = await apiFetch("/api/v1/capture/clip", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(decoded.clip),
        });

        if (res.status === 401) {
          try {
            window.sessionStorage.setItem(PENDING_CLIP_STORAGE_KEY, normalizedToken);
          } catch {
            // ignore
          }
          window.location.replace(`/curio/login?returnUrl=${encodeURIComponent("/curio/clip")}`);
          return;
        }

        const data = await res.json();
        if (!res.ok) {
          throw new Error(data.error || `HTTP ${res.status}`);
        }

        try {
          window.sessionStorage.removeItem(PENDING_CLIP_STORAGE_KEY);
        } catch {
          // ignore
        }

        const savedResult = data as ClipSaveResult;
        setResult(savedResult);
        setPhase("ready");

        const dest = savedResult.routing.destination;
        const expLink =
          dest === "curio"
            ? resolveExperienceDeepLink(savedResult.entity, {
                saveId: savedResult.save?.id,
              })
            : null;
        const delayMs = dest === "curio" ? 950 : 650;
        redirectTimerRef.current = window.setTimeout(() => {
          if (expLink && !expLink.external) {
            window.location.replace(expLink.fullHref);
            return;
          }
          navigateToDestination(dest, savedResult.save?.id, normalizedToken);
        }, delayMs);
      } catch (err: unknown) {
        setErrorMsg(
          err instanceof Error ? err.message : "Failed to save clip to Curio"
        );
        setPhase("error");
      }
    })();

    return () => {
      if (redirectTimerRef.current !== null) {
        window.clearTimeout(redirectTimerRef.current);
      }
    };
  }, []);

  const experienceLink = useMemo(
    () =>
      result
        ? resolveExperienceDeepLink(result.entity, {
            saveId: result.save?.id,
          })
        : null,
    [result]
  );

  return (
    <div className="min-h-screen bg-background text-foreground flex flex-col justify-between px-4 py-8">
      <header className="w-full max-w-lg mx-auto flex items-center justify-between">
        <Link href="/" className="flex items-center gap-2">
          <div className="w-8 h-8 rounded-xl bg-[var(--brand)] text-[var(--brand-foreground)] flex items-center justify-center font-serif-editorial font-extrabold text-base">
            C
          </div>
          <span className="font-serif-editorial font-bold text-lg tracking-tight">
            Curio Clipper
          </span>
        </Link>
        <Link
          href="/"
          className="text-xs font-mono text-muted-foreground hover:text-foreground transition-colors"
        >
          ← Back to Curio
        </Link>
      </header>

      <main className="w-full max-w-lg mx-auto my-auto py-8">
        {phase === "loading" && (
          <div className="rounded-2xl bg-card p-7 text-center space-y-3">
            <Loader2 className="w-6 h-6 animate-spin mx-auto text-[var(--brand)]" />
            <h1 className="font-serif-editorial font-bold text-xl">
              Saving &amp; Routing…
            </h1>
            {clip && (
              <p className="text-xs text-muted-foreground truncate">
                {clip.brand ? `${clip.brand} · ` : ""}
                {clip.name || clip.url}
              </p>
            )}
          </div>
        )}

        {phase === "setup" && (
          <div className="rounded-2xl bg-card p-6 space-y-4">
            <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[10px] text-xs font-mono bg-secondary text-foreground">
              <Sparkles className="w-3.5 h-3.5 text-[var(--brand)]" />
              <span>One Bookmarklet for All Apps</span>
            </div>
            <h1 className="font-serif-editorial font-bold text-2xl">Save to Curio</h1>
            <p className="text-xs text-muted-foreground leading-relaxed">
              Use this bookmarklet on any page to save directly to Curio and automatically open garments in Closet, recipes in Chef, gear in My Stuff, or books/films/wines in their dedicated rooms.
            </p>
            <ClipperBookmarkletBar />
          </div>
        )}

        {phase === "error" && (
          <div className="rounded-2xl bg-card p-6 space-y-4">
            <div className="flex items-center gap-2 text-destructive">
              <XCircle className="w-5 h-5" />
              <h1 className="font-serif-editorial font-bold text-lg">
                Could Not Process Clip
              </h1>
            </div>
            <p className="text-xs text-muted-foreground">{errorMsg}</p>
            {rawToken && (
              <div className="flex flex-wrap gap-2 pt-2">
                {DESTINATION_CHOICES.filter((c) => c.id !== "curio").map((choice) => (
                  <button
                    key={choice.id}
                    type="button"
                    onClick={() => navigateToDestination(choice.id, null, rawToken)}
                    className="px-3 py-1.5 rounded-[10px] text-xs font-mono bg-secondary text-foreground hover:opacity-90 transition-opacity"
                  >
                    Open directly in {choice.label}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {phase === "ready" && result && (
          <div className="rounded-2xl bg-card p-6 space-y-5">
            <div className="flex items-start gap-3">
              <CheckCircle2 className="w-5 h-5 text-[var(--positive)] shrink-0 mt-0.5" />
              <div className="min-w-0 flex-1 space-y-1">
                <div className="text-xs font-mono text-[var(--positive)]">
                  {result.status === "existing" ? "Updated in Curio" : "Saved to Curio"}
                </div>
                <h1 className="font-serif-editorial font-bold text-xl leading-snug break-words">
                  {result.entity.title}
                </h1>
                <p className="text-xs text-muted-foreground">
                  {result.routing.reason} →{" "}
                  <strong className="text-foreground">
                    {experienceLink ? experienceLink.label : result.routing.label}
                  </strong>
                </p>
              </div>
              {result.entity.heroImageUrl && (
                <img
                  src={result.entity.heroImageUrl}
                  alt={result.entity.title}
                  className="w-16 h-16 rounded-xl object-cover shrink-0 bg-secondary"
                />
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-border">
              <button
                type="button"
                onClick={() => {
                  cancelAutoRedirect();
                  if (experienceLink) {
                    window.location.replace(experienceLink.fullHref);
                    return;
                  }
                  navigateToDestination(
                    result.routing.destination,
                    result.save?.id,
                    rawToken
                  );
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-[12px] text-xs font-mono bg-[var(--brand)] text-[var(--brand-foreground)] hover:opacity-90 transition-opacity"
              >
                <span>
                  {experienceLink
                    ? experienceLink.label
                    : result.routing.destination === "curio"
                    ? "Open Card in Curio"
                    : `Continue to ${result.routing.label}`}
                </span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>

              {!redirectCancelled ? (
                <button
                  type="button"
                  onClick={cancelAutoRedirect}
                  className="text-xs font-mono text-muted-foreground hover:text-foreground"
                >
                  Pause redirect
                </button>
              ) : (
                <span className="text-xs font-mono text-muted-foreground">
                  Auto-redirect paused
                </span>
              )}
            </div>

            <div className="space-y-2 pt-3 border-t border-border">
              <div className="text-xs font-mono text-muted-foreground">
                Or route manually to:
              </div>
              <div className="flex flex-wrap gap-2">
                {DESTINATION_CHOICES.map((choice) => {
                  const active = result.routing.destination === choice.id;
                  return (
                    <button
                      key={choice.id}
                      type="button"
                      onClick={() =>
                        navigateToDestination(choice.id, result.save?.id, rawToken)
                      }
                      className={`px-3 py-1.5 text-xs font-mono transition-all ${
                        active
                          ? "rounded-[18px] bg-[var(--brand)] text-[var(--brand-foreground)]"
                          : "rounded-[10px] bg-secondary text-foreground hover:opacity-90"
                      }`}
                    >
                      {choice.label}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        )}
      </main>

      <footer className="w-full max-w-lg mx-auto text-center text-xs font-mono text-muted-foreground">
        Zero server scraping · Direct DOM capture
      </footer>
    </div>
  );
}
