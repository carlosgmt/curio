"use client";

import React, { useEffect, useRef, useState } from "react";
import { Pause, Play } from "lucide-react";
import { formatAudioTime } from "@/lib/quotes/format";

export interface QuoteAudioPlayerProps {
  src: string;
  durationSec?: number | null;
  className?: string;
}

export function QuoteAudioPlayer({ src, durationSec, className = "" }: QuoteAudioPlayerProps) {
  const audioRef = useRef<HTMLAudioElement>(null);
  const [playing, setPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState<number>(
    typeof durationSec === "number" && durationSec > 0 ? durationSec : 0
  );

  useEffect(() => {
    setPlaying(false);
    setCurrentTime(0);
    setDuration(typeof durationSec === "number" && durationSec > 0 ? durationSec : 0);
  }, [src, durationSec]);

  const togglePlay = (e: React.MouseEvent) => {
    e.stopPropagation();
    const el = audioRef.current;
    if (!el) return;
    if (playing) {
      el.pause();
      setPlaying(false);
    } else {
      void el.play().then(() => setPlaying(true)).catch(() => setPlaying(false));
    }
  };

  const handleScrub = (e: React.MouseEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    const el = audioRef.current;
    const total = duration || el?.duration || 0;
    if (!el || !total || !Number.isFinite(total)) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    el.currentTime = ratio * total;
    setCurrentTime(el.currentTime);
  };

  const total = duration > 0 ? duration : 0;
  const pct = total > 0 ? Math.min(100, (currentTime / total) * 100) : 0;

  return (
    <div
      className={`flex items-center gap-2.5 px-3 py-2 rounded-xl bg-background border border-border ${className}`}
      onClick={(e) => e.stopPropagation()}
    >
      <audio
        ref={audioRef}
        src={src}
        preload="metadata"
        onLoadedMetadata={(e) => {
          const d = e.currentTarget.duration;
          if (Number.isFinite(d) && d > 0) setDuration(d);
        }}
        onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
        onEnded={() => {
          setPlaying(false);
          setCurrentTime(0);
        }}
        onPause={() => setPlaying(false)}
      />
      <button
        type="button"
        onClick={togglePlay}
        aria-label={playing ? "Pause voice recording" : "Play voice recording"}
        className="w-7 h-7 rounded-full flex items-center justify-center bg-primary text-primary-foreground shrink-0 transition-opacity hover:opacity-90 cursor-pointer"
      >
        {playing ? (
          <Pause className="w-3.5 h-3.5" aria-hidden="true" />
        ) : (
          <Play className="w-3.5 h-3.5 ml-0.5" aria-hidden="true" />
        )}
      </button>
      <button
        type="button"
        onClick={handleScrub}
        aria-label="Seek voice recording"
        className="flex-1 h-4 flex items-center min-w-0 cursor-pointer"
      >
        <span className="w-full h-1 rounded-full bg-secondary overflow-hidden block">
          <span
            className="block h-full bg-primary transition-[width] duration-100"
            style={{ width: `${pct}%` }}
          />
        </span>
      </button>
      <span className="text-xs font-mono tabular-nums text-muted-foreground shrink-0">
        {formatAudioTime(currentTime)}
        {total > 0 ? ` / ${formatAudioTime(total)}` : ""}
      </span>
    </div>
  );
}
