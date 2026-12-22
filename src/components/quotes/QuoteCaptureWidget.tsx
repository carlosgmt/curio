"use client";

import React, { useEffect, useRef, useState } from "react";
import { Check, CloudOff, Loader2, MapPin, Mic, RefreshCw, Square } from "lucide-react";
import { apiFetch } from "@/lib/apiClient";
import {
  computeQuoteAgeLabel,
  formatAudioTime,
  isMatildaSpeakerClient,
  todayLocalIsoDate,
} from "@/lib/quotes/format";
import {
  enqueuePendingQuote,
  flushPendingQuotes,
  isLikelyOfflineError,
  listPendingQuotes,
} from "@/lib/quotes/offlineQueue";

export interface QuoteCaptureWidgetProps {
  variant: "standalone" | "inline";
  onCaptured?: () => void;
}

interface QuoteDraft {
  quoteText: string;
  context: string;
  speaker: string;
  spokenAt: string;
  ageLabel: string | null;
  locationLabel: string;
  city: string | null;
  audioUrl: string | null;
  audioDurationSec: number | null;
  transcriptRaw: string | null;
  language: string | null;
}

function pickRecorderMime(): string {
  if (typeof MediaRecorder === "undefined") return "";
  const candidates = [
    "audio/webm;codecs=opus",
    "audio/mp4",
    "audio/ogg;codecs=opus",
    "audio/webm",
  ];
  for (const mime of candidates) {
    if (MediaRecorder.isTypeSupported(mime)) return mime;
  }
  return "";
}

function extForMime(mime: string): string {
  if (mime.includes("mp4")) return ".m4a";
  if (mime.includes("ogg")) return ".ogg";
  return ".webm";
}

export function QuoteCaptureWidget({ variant, onCaptured }: QuoteCaptureWidgetProps) {
  const [mode, setMode] = useState<"voice" | "type">("voice");
  const [phase, setPhase] = useState<"idle" | "recording" | "extracting" | "review" | "saving" | "saved">("idle");
  const [seconds, setSeconds] = useState(0);
  const [language, setLanguage] = useState<"auto" | "es" | "en" | "de">("auto");
  const [keepAudio, setKeepAudio] = useState(false);
  const [coords, setCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [gpsStatus, setGpsStatus] = useState<"idle" | "locating" | "ready" | "off">("idle");
  const [error, setError] = useState<string | null>(null);
  const [inlineText, setInlineText] = useState("");
  const [typeText, setTypeText] = useState("");
  const [typeContext, setTypeContext] = useState("");
  const [draft, setDraft] = useState<QuoteDraft | null>(null);
  const [savedSummary, setSavedSummary] = useState<string | null>(null);
  const [pendingCount, setPendingCount] = useState(0);
  const [syncingPending, setSyncingPending] = useState(false);

  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const keepAudioRef = useRef(false);
  keepAudioRef.current = keepAudio;
  const didAutostartRef = useRef(false);
  const abortingRef = useRef(false);

  const requestGps = () => {
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      setGpsStatus("off");
      return;
    }
    setGpsStatus("locating");
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setCoords({ lat: pos.coords.latitude, lng: pos.coords.longitude });
        setGpsStatus("ready");
      },
      () => {
        setGpsStatus("off");
      },
      { enableHighAccuracy: false, timeout: 6000, maximumAge: 120000 }
    );
  };

  const syncPendingOutbox = async () => {
    if (syncingPending) return;
    if (typeof navigator !== "undefined" && navigator.onLine === false) return;
    setSyncingPending(true);
    try {
      const res = await flushPendingQuotes(apiFetch);
      setPendingCount(res.remaining);
      if (res.synced > 0) {
        onCaptured?.();
      }
    } catch {
      // ignore — items stay queued safely
    } finally {
      setSyncingPending(false);
    }
  };

  useEffect(() => {
    requestGps();
    void listPendingQuotes()
      .then((items) => {
        setPendingCount(items.length);
        if (items.length > 0 && (typeof navigator === "undefined" || navigator.onLine)) {
          void syncPendingOutbox();
        }
      })
      .catch(() => {});

    const onOnline = () => {
      void syncPendingOutbox();
    };
    window.addEventListener("online", onOnline);

    if (variant === "standalone" && !didAutostartRef.current) {
      const autostart = new URLSearchParams(window.location.search).get("autostart");
      if (autostart === "1") {
        didAutostartRef.current = true;
        void startRecording({ silentError: true });
      }
    }

    return () => {
      window.removeEventListener("online", onOnline);
      if (timerRef.current) clearInterval(timerRef.current);
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
      }
    };
  }, []);

  const stopTracks = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
  };

  const queueAudioOffline = async (blob: Blob, mime: string) => {
    await enqueuePendingQuote({
      id: `q-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      createdAt: new Date().toISOString(),
      spokenAt: todayLocalIsoDate(),
      mode: "audio",
      audioBlob: blob,
      audioMime: mime || "audio/webm",
      audioExt: extForMime(mime),
      keepAudio: keepAudioRef.current,
      language: language !== "auto" ? language : undefined,
      lat: coords?.lat ?? null,
      lng: coords?.lng ?? null,
      captureChannel: variant === "inline" ? "voice_inline" : "voice_pwa",
    });
    const list = await listPendingQuotes().catch(() => []);
    setPendingCount(list.length || pendingCount + 1);
    setSavedSummary("Saved offline — will transcribe & sync when online");
    setPhase("saved");
    if (variant === "inline") {
      setTimeout(() => setPhase("idle"), 2800);
    }
  };

  const uploadAndExtract = async (blob: Blob, mime: string) => {
    setPhase("extracting");
    setError(null);
    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      try {
        await queueAudioOffline(blob, mime);
      } catch {
        setError("Offline and local storage unavailable.");
        setPhase("idle");
      }
      return;
    }
    try {
      const form = new FormData();
      const file = new File([blob], `quote${extForMime(mime)}`, { type: mime || "audio/webm" });
      form.append("audio", file);
      form.append("mode", "extract");
      form.append("keepAudio", keepAudioRef.current ? "1" : "0");
      form.append("captureChannel", variant === "inline" ? "voice_inline" : "voice_pwa");
      if (language !== "auto") form.append("language", language);
      if (coords) {
        form.append("lat", String(coords.lat));
        form.append("lng", String(coords.lng));
      }

      const res = await apiFetch("/api/v1/capture/quote", { method: "POST", body: form });
      if (isLikelyOfflineError(null, res.status)) {
        await queueAudioOffline(blob, mime);
        return;
      }
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.draft) {
        throw new Error(data?.error || "Could not transcribe voice note");
      }
      setDraft(data.draft as QuoteDraft);
      setPhase("review");
    } catch (err: unknown) {
      if (isLikelyOfflineError(err)) {
        try {
          await queueAudioOffline(blob, mime);
          return;
        } catch {
          // fall through to error
        }
      }
      setError(err instanceof Error ? err.message : "Transcription failed");
      setPhase("idle");
    }
  };

  const startRecording = async (opts?: { silentError?: boolean }) => {
    setError(null);
    if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      if (!opts?.silentError) {
        setError("Microphone recording is unavailable in this browser.");
      }
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      const mime = pickRecorderMime();
      const recorder = mime
        ? new MediaRecorder(stream, { mimeType: mime })
        : new MediaRecorder(stream);
      recorderRef.current = recorder;
      chunksRef.current = [];
      abortingRef.current = false;
      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) chunksRef.current.push(ev.data);
      };
      recorder.onstop = () => {
        if (abortingRef.current) {
          abortingRef.current = false;
          chunksRef.current = [];
          stopTracks();
          setPhase("idle");
          return;
        }
        const finalMime = recorder.mimeType || mime || "audio/webm";
        const blob = new Blob(chunksRef.current, { type: finalMime });
        stopTracks();
        if (blob.size > 0) {
          void uploadAndExtract(blob, finalMime);
        } else {
          setPhase("idle");
        }
      };
      recorder.start(250);
      setSeconds(0);
      setPhase("recording");
      timerRef.current = setInterval(() => setSeconds((s) => s + 1), 1000);
    } catch (err: unknown) {
      stopTracks();
      if (!opts?.silentError) {
        setError(err instanceof Error ? err.message : "Microphone permission denied");
      }
      setPhase("idle");
    }
  };

  const stopRecording = () => {
    const rec = recorderRef.current;
    if (rec && rec.state !== "inactive") {
      rec.stop();
    } else {
      stopTracks();
      setPhase("idle");
    }
  };

  const discardRecording = () => {
    abortingRef.current = true;
    setError(null);
    const rec = recorderRef.current;
    if (rec && rec.state !== "inactive") {
      rec.stop();
    } else {
      abortingRef.current = false;
      chunksRef.current = [];
      stopTracks();
      setPhase("idle");
    }
  };

  const saveDraft = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!draft || !draft.quoteText.trim()) return;
    setPhase("saving");
    setError(null);
    try {
      const res = await apiFetch("/api/v1/capture/quote", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          quoteText: draft.quoteText.trim(),
          context: draft.context.trim(),
          speaker: draft.speaker.trim() || "Matilda",
          spokenAt: draft.spokenAt || todayLocalIsoDate(),
          locationLabel: draft.locationLabel.trim(),
          city: draft.city || undefined,
          audioUrl: draft.audioUrl || undefined,
          audioDurationSec: draft.audioDurationSec ?? undefined,
          transcriptRaw: draft.transcriptRaw || undefined,
          language: draft.language || undefined,
          captureChannel: variant === "inline" ? "voice_inline" : "voice_pwa",
          skipExtract: true,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.error || "Failed to save quote");
      const ack = data.sanitizedAck;
      setSavedSummary(
        [ack?.age_label, ack?.city || draft.locationLabel].filter(Boolean).join(" · ") || "Saved to M said"
      );
      setDraft(null);
      setPhase("saved");
      onCaptured?.();
      if (variant === "inline") {
        setTimeout(() => setPhase("idle"), 2000);
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to save quote");
      setPhase("review");
    }
  };

  const queueTextOffline = async (trimmed: string, contextVal: string, channel: string) => {
    await enqueuePendingQuote({
      id: `q-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      createdAt: new Date().toISOString(),
      spokenAt: todayLocalIsoDate(),
      mode: "text",
      quoteText: trimmed,
      context: contextVal.trim(),
      speaker: "Matilda",
      lat: coords?.lat ?? null,
      lng: coords?.lng ?? null,
      captureChannel: channel,
    });
    const list = await listPendingQuotes().catch(() => []);
    setPendingCount(list.length || pendingCount + 1);
    setInlineText("");
    setTypeText("");
    setTypeContext("");
    setSavedSummary("Saved offline — will sync when online");
    setPhase("saved");
    if (variant === "inline") {
      setTimeout(() => setPhase("idle"), 2800);
    }
  };

  const submitText = async (rawText: string, contextVal: string, channel: string) => {
    const trimmed = rawText.trim();
    if (!trimmed) return;
    setPhase("saving");
    setError(null);
    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      try {
        await queueTextOffline(trimmed, contextVal, channel);
      } catch {
        setError("Offline and local storage unavailable.");
        setPhase("idle");
      }
      return;
    }
    try {
      const res = await apiFetch("/api/v1/capture/quote", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          quoteText: trimmed,
          context: contextVal.trim(),
          speaker: "Matilda",
          spokenAt: todayLocalIsoDate(),
          lat: coords?.lat ?? undefined,
          lng: coords?.lng ?? undefined,
          captureChannel: channel,
        }),
      });
      if (isLikelyOfflineError(null, res.status)) {
        await queueTextOffline(trimmed, contextVal, channel);
        return;
      }
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.error || "Failed to save quote");
      const ack = data.sanitizedAck;
      setInlineText("");
      setTypeText("");
      setTypeContext("");
      setSavedSummary(
        [ack?.age_label, ack?.city].filter(Boolean).join(" · ") || "Saved to M said"
      );
      setPhase("saved");
      onCaptured?.();
      if (variant === "inline") {
        setTimeout(() => setPhase("idle"), 2000);
      }
    } catch (err: unknown) {
      if (isLikelyOfflineError(err)) {
        try {
          await queueTextOffline(trimmed, contextVal, channel);
          return;
        } catch {
          // fall through
        }
      }
      setError(err instanceof Error ? err.message : "Failed to save quote");
      setPhase("idle");
    }
  };

  const today = todayLocalIsoDate();
  const todayAge = computeQuoteAgeLabel(today);
  const draftAge = draft
    ? isMatildaSpeakerClient(draft.speaker)
      ? computeQuoteAgeLabel(draft.spokenAt)
      : null
    : null;

  const gpsChipText =
    gpsStatus === "ready" ? "GPS ready" : gpsStatus === "locating" ? "Locating…" : "GPS off";

  // ── INLINE BOARD VARIANT ─────────────────────────────────────────────
  if (variant === "inline") {
    return (
      <div className="rounded-2xl border border-border bg-card p-3 space-y-2.5">
        <div className="flex flex-wrap sm:flex-nowrap items-center gap-2">
          <button
            type="button"
            onClick={() => (phase === "recording" ? stopRecording() : void startRecording())}
            disabled={phase === "extracting" || phase === "saving"}
            aria-label={phase === "recording" ? "Stop recording" : "Record voice quote"}
            className="w-9 h-9 rounded-full flex items-center justify-center bg-primary text-primary-foreground shrink-0 cursor-pointer disabled:opacity-50 transition-opacity"
          >
            {phase === "recording" ? (
              <Square className="w-3.5 h-3.5 fill-current" aria-hidden="true" />
            ) : phase === "extracting" || phase === "saving" ? (
              <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
            ) : (
              <Mic className="w-4 h-4" aria-hidden="true" />
            )}
          </button>

          <form
            className="flex-1 min-w-[180px] flex items-center gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              void submitText(inlineText, "", "board_bar");
            }}
          >
            <input
              type="text"
              value={inlineText}
              onChange={(e) => setInlineText(e.target.value)}
              disabled={phase === "recording" || phase === "extracting"}
              placeholder={
                phase === "recording"
                  ? `Recording… ${formatAudioTime(seconds)} (tap stop)`
                  : phase === "extracting"
                  ? "Transcribing locally…"
                  : "Capture a Matilda quote right on the board…"
              }
              className="flex-1 min-w-0 px-3 py-2 rounded-xl bg-background border border-border text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-[var(--brand)]"
            />
            <button
              type="button"
              onClick={() => setKeepAudio((v) => !v)}
              aria-pressed={keepAudio}
              title="Save Matilda's actual voice recording"
              className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full text-xs font-mono border shrink-0 cursor-pointer transition-colors ${
                keepAudio
                  ? "bg-primary text-primary-foreground border-primary"
                  : "bg-background text-muted-foreground border-border hover:text-foreground"
              }`}
            >
              <span>{keepAudio ? "Keep audio" : "Text only"}</span>
            </button>
            {phase === "recording" && (
              <button
                type="button"
                onClick={discardRecording}
                className="px-3 py-1.5 rounded-full text-xs font-medium border border-border bg-background text-muted-foreground hover:text-foreground shrink-0 cursor-pointer"
              >
                Discard
              </button>
            )}
            <button
              type="button"
              onClick={requestGps}
              className="hidden md:inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full text-xs font-mono bg-background border border-border text-muted-foreground shrink-0 cursor-pointer"
              title="Refresh GPS location"
            >
              <MapPin className="w-3 h-3" aria-hidden="true" />
              <span>{gpsChipText}</span>
            </button>
            <button
              type="submit"
              disabled={!inlineText.trim() || phase === "saving" || phase === "recording"}
              className="px-3.5 py-2 rounded-full text-xs font-medium bg-primary text-primary-foreground shrink-0 cursor-pointer disabled:opacity-40"
            >
              Add
            </button>
          </form>
        </div>

        {pendingCount > 0 && (
          <div className="pt-2 border-t border-border flex items-center justify-between gap-2 text-xs font-mono">
            <span className="inline-flex items-center gap-1.5 text-muted-foreground">
              <CloudOff className="w-3.5 h-3.5" aria-hidden="true" />
              {pendingCount} queued offline
            </span>
            <button
              type="button"
              disabled={syncingPending}
              onClick={() => void syncPendingOutbox()}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full border border-border bg-background text-foreground hover:border-[var(--brand)]/50 cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-3 h-3 ${syncingPending ? "animate-spin" : ""}`} aria-hidden="true" />
              <span>{syncingPending ? "Syncing…" : "Sync now"}</span>
            </button>
          </div>
        )}

        {phase === "saved" && savedSummary && (
          <p className="text-xs font-mono text-[var(--positive)] flex items-center gap-1.5 px-1">
            <Check className="w-3.5 h-3.5" aria-hidden="true" /> Saved · {savedSummary}
          </p>
        )}

        {error && <p className="text-xs text-destructive px-1">{error}</p>}

        {phase === "review" && draft && (
          <form onSubmit={saveDraft} className="pt-2 border-t border-border space-y-2.5">
            <textarea
              rows={2}
              value={draft.quoteText}
              onChange={(e) => setDraft({ ...draft, quoteText: e.target.value })}
              className="w-full px-3 py-2 rounded-xl bg-background border border-border text-sm text-foreground resize-none focus:outline-none focus:ring-1 focus:ring-[var(--brand)]"
            />
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              <input
                value={draft.speaker}
                onChange={(e) => setDraft({ ...draft, speaker: e.target.value })}
                placeholder="Speaker"
                className="px-2.5 py-1.5 rounded-xl bg-background border border-border text-xs text-foreground"
              />
              <input
                type="date"
                value={draft.spokenAt}
                onChange={(e) => setDraft({ ...draft, spokenAt: e.target.value })}
                className="px-2.5 py-1.5 rounded-xl bg-background border border-border text-xs font-mono tabular-nums text-foreground"
              />
              <input
                value={draft.locationLabel}
                onChange={(e) => setDraft({ ...draft, locationLabel: e.target.value })}
                placeholder="Location"
                className="px-2.5 py-1.5 rounded-xl bg-background border border-border text-xs text-foreground"
              />
              <input
                value={draft.context}
                onChange={(e) => setDraft({ ...draft, context: e.target.value })}
                placeholder="Context"
                className="px-2.5 py-1.5 rounded-xl bg-background border border-border text-xs text-foreground"
              />
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-mono text-muted-foreground tabular-nums">
                <span>{[draftAge, draft.audioDurationSec ? formatAudioTime(draft.audioDurationSec) : null].filter(Boolean).join(" · ")}</span>
                {draft.audioUrl && (
                  <button
                    type="button"
                    onClick={() => setDraft({ ...draft, audioUrl: null, audioDurationSec: null })}
                    className="px-2 py-0.5 rounded-full border border-border bg-secondary text-foreground hover:border-[var(--brand)]/50 cursor-pointer"
                  >
                    Audio kept · Drop
                  </button>
                )}
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setDraft(null);
                    setPhase("idle");
                  }}
                  className="px-3 py-1.5 rounded-full text-xs border border-border text-muted-foreground hover:text-foreground cursor-pointer"
                >
                  Discard
                </button>
                <button
                  type="submit"
                  className="px-3.5 py-1.5 rounded-full text-xs font-medium bg-primary text-primary-foreground cursor-pointer"
                >
                  Save to M said
                </button>
              </div>
            </div>
          </form>
        )}
      </div>
    );
  }

  // ── STANDALONE PWA VARIANT ───────────────────────────────────────────
  return (
    <div className="rounded-[20px] border border-border bg-card p-5 space-y-5">
      <div className="flex items-center justify-between gap-2 pb-3 border-b border-border">
        <span className="text-sm font-semibold text-foreground">Quick Capture</span>
        <button
          type="button"
          onClick={requestGps}
          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-mono bg-background border border-border text-foreground cursor-pointer"
        >
          <MapPin className="w-3 h-3 text-[var(--brand)]" aria-hidden="true" />
          <span>{gpsChipText}</span>
        </button>
      </div>

      <div className="grid grid-cols-2 p-0.5 rounded-full border border-border bg-secondary">
        <button
          type="button"
          onClick={() => setMode("voice")}
          className={`py-1.5 rounded-full text-xs font-medium transition-colors cursor-pointer ${
            mode === "voice" ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground"
          }`}
        >
          Voice Note
        </button>
        <button
          type="button"
          onClick={() => setMode("type")}
          className={`py-1.5 rounded-full text-xs font-medium transition-colors cursor-pointer ${
            mode === "type" ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground"
          }`}
        >
          Quick Type
        </button>
      </div>

      {mode === "voice" && phase !== "review" && phase !== "saved" && (
        <div className="flex flex-col items-center text-center py-4 space-y-4">
          <button
            type="button"
            disabled={phase === "extracting" || phase === "saving"}
            onClick={() => (phase === "recording" ? stopRecording() : void startRecording())}
            aria-label={phase === "recording" ? "Stop recording" : "Record voice note"}
            className="w-24 h-24 rounded-full flex items-center justify-center bg-primary text-primary-foreground transition-opacity hover:opacity-95 disabled:opacity-60 cursor-pointer"
          >
            {phase === "recording" ? (
              <Square className="w-8 h-8 fill-current" aria-hidden="true" />
            ) : phase === "extracting" || phase === "saving" ? (
              <Loader2 className="w-8 h-8 animate-spin" aria-hidden="true" />
            ) : (
              <Mic className="w-9 h-9" aria-hidden="true" />
            )}
          </button>

          <div className="space-y-1">
            <p className="text-sm font-semibold text-foreground">
              {phase === "recording"
                ? `Recording · ${formatAudioTime(seconds)}`
                : phase === "extracting"
                ? "Transcribing locally…"
                : "Record Voice Note"}
            </p>
            <p className="text-xs text-muted-foreground">
              Auto-captures date, Matilda&apos;s age &amp; GPS
            </p>
            {phase === "recording" && (
              <div className="pt-1">
                <button
                  type="button"
                  onClick={discardRecording}
                  className="px-3.5 py-1 rounded-full text-xs font-medium border border-border bg-background text-muted-foreground hover:text-foreground cursor-pointer transition-colors"
                >
                  Discard
                </button>
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-center gap-2">
            <div className="flex items-center gap-1 p-0.5 rounded-full border border-border bg-background">
              {(["auto", "es", "en", "de"] as const).map((lang) => (
                <button
                  key={lang}
                  type="button"
                  onClick={() => setLanguage(lang)}
                  className={`px-2.5 py-1 rounded-full text-xs font-mono uppercase cursor-pointer transition-colors ${
                    language === lang
                      ? "bg-primary text-primary-foreground"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {lang}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => setKeepAudio((v) => !v)}
              aria-pressed={keepAudio}
              title="Save Matilda's actual voice recording"
              className={`px-3 py-1 rounded-full text-xs font-mono border cursor-pointer transition-colors ${
                keepAudio
                  ? "bg-primary text-primary-foreground border-primary"
                  : "bg-background text-muted-foreground border-border hover:text-foreground"
              }`}
            >
              {keepAudio ? "Keep audio" : "Text only"}
            </button>
          </div>

          <div className="flex flex-wrap justify-center gap-1.5">
            <span className="px-2.5 py-0.5 rounded-full text-xs font-mono tabular-nums bg-secondary border border-border text-muted-foreground">
              {today}
            </span>
            {todayAge && (
              <span className="px-2.5 py-0.5 rounded-full text-xs font-mono tabular-nums bg-secondary border border-border text-muted-foreground">
                {todayAge}
              </span>
            )}
          </div>
        </div>
      )}

      {mode === "voice" && phase === "review" && draft && (
        <form onSubmit={saveDraft} className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-xs font-mono px-2.5 py-0.5 rounded-full bg-secondary border border-border text-foreground">
                Extracted · {draft.language ? draft.language.toUpperCase() : "whisper.cpp"}
              </span>
              {draft.audioUrl && (
                <button
                  type="button"
                  onClick={() => setDraft({ ...draft, audioUrl: null, audioDurationSec: null })}
                  className="text-xs font-mono px-2.5 py-0.5 rounded-full border border-border bg-background text-foreground hover:border-[var(--brand)]/50 cursor-pointer"
                >
                  Audio kept · Drop
                </button>
              )}
            </div>
            <button
              type="button"
              onClick={() => {
                setDraft(null);
                setPhase("idle");
              }}
              className="text-xs text-muted-foreground underline cursor-pointer"
            >
              Re-record
            </button>
          </div>

          <label className="block space-y-1">
            <span className="text-xs font-mono text-muted-foreground">Quote</span>
            <textarea
              rows={3}
              required
              value={draft.quoteText}
              onChange={(e) => setDraft({ ...draft, quoteText: e.target.value })}
              className="w-full px-3 py-2 rounded-xl bg-background border border-border text-sm text-foreground resize-none focus:outline-none focus:ring-1 focus:ring-[var(--brand)]"
            />
          </label>

          <label className="block space-y-1">
            <span className="text-xs font-mono text-muted-foreground">Context</span>
            <input
              type="text"
              value={draft.context}
              onChange={(e) => setDraft({ ...draft, context: e.target.value })}
              placeholder="Bedtime chat"
              className="w-full px-3 py-2 rounded-xl bg-background border border-border text-xs text-foreground"
            />
          </label>

          <div className="grid grid-cols-2 gap-2.5">
            <label className="block space-y-1">
              <span className="text-xs font-mono text-muted-foreground">Speaker</span>
              <input
                type="text"
                value={draft.speaker}
                onChange={(e) => setDraft({ ...draft, speaker: e.target.value })}
                className="w-full px-3 py-1.5 rounded-xl bg-background border border-border text-xs text-foreground"
              />
            </label>
            <label className="block space-y-1">
              <span className="text-xs font-mono text-muted-foreground">Auto-age</span>
              <input
                type="text"
                readOnly
                value={draftAge || "—"}
                className="w-full px-3 py-1.5 rounded-xl bg-secondary border border-border text-xs font-mono tabular-nums text-muted-foreground"
              />
            </label>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <label className="block space-y-1">
              <span className="text-xs font-mono text-muted-foreground">Date</span>
              <input
                type="date"
                value={draft.spokenAt}
                onChange={(e) => setDraft({ ...draft, spokenAt: e.target.value })}
                className="w-full px-3 py-1.5 rounded-xl bg-background border border-border text-xs font-mono tabular-nums text-foreground"
              />
            </label>
            <label className="block space-y-1">
              <span className="text-xs font-mono text-muted-foreground">Location</span>
              <input
                type="text"
                value={draft.locationLabel}
                onChange={(e) => setDraft({ ...draft, locationLabel: e.target.value })}
                placeholder="Home · Zürich"
                className="w-full px-3 py-1.5 rounded-xl bg-background border border-border text-xs text-foreground"
              />
            </label>
          </div>

          <div className="flex items-center gap-2 pt-1">
            <button
              type="button"
              onClick={() => {
                setDraft(null);
                setError(null);
                setPhase("idle");
              }}
              className="px-4 py-2.5 rounded-full text-sm font-medium border border-border bg-background text-muted-foreground hover:text-foreground cursor-pointer shrink-0"
            >
              Discard
            </button>
            <button
              type="submit"
              disabled={!draft.quoteText.trim()}
              className="flex-1 py-2.5 rounded-full text-sm font-medium bg-primary text-primary-foreground cursor-pointer disabled:opacity-40"
            >
              Save to M said
            </button>
          </div>
        </form>
      )}

      {mode === "type" && phase !== "saved" && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void submitText(typeText, typeContext, "quick_type");
          }}
          className="space-y-3"
        >
          <label className="block space-y-1">
            <span className="text-xs font-mono text-muted-foreground">What did Matilda say?</span>
            <textarea
              rows={3}
              required
              value={typeText}
              onChange={(e) => setTypeText(e.target.value)}
              placeholder='e.g. "Papi, la luna nos sigue en el coche"'
              className="w-full px-3 py-2 rounded-xl bg-background border border-border text-sm text-foreground resize-none focus:outline-none focus:ring-1 focus:ring-[var(--brand)]"
            />
          </label>
          <label className="block space-y-1">
            <span className="text-xs font-mono text-muted-foreground">Context (optional)</span>
            <input
              type="text"
              value={typeContext}
              onChange={(e) => setTypeContext(e.target.value)}
              placeholder="Walking home"
              className="w-full px-3 py-2 rounded-xl bg-background border border-border text-xs text-foreground"
            />
          </label>
          <button
            type="submit"
            disabled={!typeText.trim() || phase === "saving"}
            className="w-full py-2.5 rounded-full text-sm font-medium bg-primary text-primary-foreground cursor-pointer disabled:opacity-40"
          >
            {phase === "saving" ? "Saving…" : "Save Quote"}
          </button>
        </form>
      )}

      {phase === "saved" && (
        <div className="rounded-xl border border-border bg-background p-4 text-center space-y-3">
          <p className="text-sm font-semibold text-[var(--positive)] flex items-center justify-center gap-1.5">
            <Check className="w-4 h-4" aria-hidden="true" /> Saved to M said
          </p>
          {savedSummary && <p className="text-xs font-mono text-muted-foreground">{savedSummary}</p>}
          <button
            type="button"
            onClick={() => {
              setSavedSummary(null);
              setPhase("idle");
            }}
            className="px-4 py-1.5 rounded-full text-xs font-medium border border-border text-foreground cursor-pointer"
          >
            Record another
          </button>
        </div>
      )}

      {pendingCount > 0 && (
        <div className="pt-3 border-t border-border flex items-center justify-between gap-2 text-xs font-mono">
          <span className="inline-flex items-center gap-1.5 text-muted-foreground">
            <CloudOff className="w-3.5 h-3.5" aria-hidden="true" />
            {pendingCount} queued offline
          </span>
          <button
            type="button"
            disabled={syncingPending}
            onClick={() => void syncPendingOutbox()}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full border border-border bg-background text-foreground hover:border-[var(--brand)]/50 cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3 h-3 ${syncingPending ? "animate-spin" : ""}`} aria-hidden="true" />
            <span>{syncingPending ? "Syncing…" : "Sync now"}</span>
          </button>
        </div>
      )}

      {error && <p className="text-xs text-destructive">{error}</p>}
    </div>
  );
}
