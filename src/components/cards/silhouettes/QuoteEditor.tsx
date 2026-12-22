"use client";

import React, { useEffect, useRef, useState } from "react";
import { Check, Loader2, X } from "lucide-react";
import { apiFetch } from "@/lib/apiClient";

export interface QuoteEditorValues {
  text: string;
  author: string;
  date: string;
  work: string;
  location?: string;
  context?: string;
}

export interface QuoteEditorProps {
  saveId: string;
  initial: QuoteEditorValues;
  /** Existing user custom values, preserved on save. */
  existingCustom?: Record<string, unknown>;
  onSaved: (result: { customValues: Record<string, unknown>; privateTitle: string; save?: any }) => void;
  onCancel: () => void;
}

/** Derived display title for a quote save: first ~60 chars of the quote. */
export function quoteTitleFrom(text: string): string {
  const t = text.trim().replace(/\s+/g, " ");
  return t.length > 60 ? `${t.slice(0, 59).trimEnd()}…` : t;
}

const QUOTE_KEYS = [
  "text",
  "quote_text",
  "quoteText",
  "author",
  "speaker",
  "date",
  "spokenAt",
  "year",
  "era",
  "work",
  "source",
  "publication",
  "location",
  "locationLabel",
  "context",
];

export function QuoteEditor({ saveId, initial, existingCustom = {}, onSaved, onCancel }: QuoteEditorProps) {
  const [values, setValues] = useState<QuoteEditorValues>({
    ...initial,
    location: initial.location ?? "",
    context: initial.context ?? "",
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const textRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    textRef.current?.focus();
  }, []);

  const isIsoDate = !values.date || /^\d{4}-\d{2}-\d{2}$/.test(values.date.trim());

  const save = async () => {
    if (saving || !values.text.trim()) return;
    setSaving(true);
    setError(null);
    try {
      const customValues: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(existingCustom)) {
        if (!QUOTE_KEYS.includes(k)) customValues[k] = v;
      }
      customValues.text = values.text.trim();
      customValues.author = values.author.trim();
      if (values.date.trim()) customValues.date = values.date.trim();
      if (values.work.trim()) customValues.work = values.work.trim();
      if ((values.location ?? "").trim()) customValues.location = (values.location ?? "").trim();
      if ((values.context ?? "").trim()) customValues.context = (values.context ?? "").trim();
      const privateTitle = quoteTitleFrom(values.text);

      const res = await apiFetch(`/api/v1/saves/${saveId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userCustomValues: customValues, privateTitle }),
      });
      if (!res.ok) throw new Error("Save failed");
      const data = await res.json();
      onSaved({ customValues, privateTitle, save: data.save });
    } catch (e: any) {
      setError(e?.message || "Save failed");
    } finally {
      setSaving(false);
    }
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    e.stopPropagation();
    if (e.key === "Escape") {
      e.preventDefault();
      onCancel();
    } else if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
      e.preventDefault();
      void save();
    }
  };

  const field =
    "w-full text-xs sm:text-sm px-3 py-2 rounded-xl bg-background border border-border focus:outline-none focus:ring-1 focus:ring-[var(--brand)] text-foreground";

  return (
    <div
      data-testid="quote-editor"
      className="space-y-2.5 relative z-20"
      onClick={(e) => e.stopPropagation()}
      onKeyDown={onKeyDown}
    >
      <label className="block space-y-1">
        <span className="text-xs font-mono text-muted-foreground">Quote</span>
        <textarea
          ref={textRef}
          rows={3}
          value={values.text}
          onChange={(e) => setValues({ ...values, text: e.target.value })}
          className={`${field} font-serif-editorial leading-relaxed`}
        />
      </label>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
        <label className="block space-y-1">
          <span className="text-xs font-mono text-muted-foreground">Speaker / Author</span>
          <input
            value={values.author}
            onChange={(e) => setValues({ ...values, author: e.target.value })}
            className={field}
          />
        </label>
        <label className="block space-y-1">
          <span className="text-xs font-mono text-muted-foreground">Date</span>
          <input
            type={isIsoDate ? "date" : "text"}
            value={values.date}
            onChange={(e) => setValues({ ...values, date: e.target.value })}
            className={`${field} font-mono tabular-nums`}
          />
        </label>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
        <label className="block space-y-1">
          <span className="text-xs font-mono text-muted-foreground">Location</span>
          <input
            value={values.location ?? ""}
            onChange={(e) => setValues({ ...values, location: e.target.value })}
            placeholder="Home · Zürich"
            className={field}
          />
        </label>
        <label className="block space-y-1">
          <span className="text-xs font-mono text-muted-foreground">Context</span>
          <input
            value={values.context ?? ""}
            onChange={(e) => setValues({ ...values, context: e.target.value })}
            placeholder="Bedtime chat"
            className={field}
          />
        </label>
      </div>
      <label className="block space-y-1">
        <span className="text-xs font-mono text-muted-foreground">Work / Source (optional)</span>
        <input value={values.work} onChange={(e) => setValues({ ...values, work: e.target.value })} className={field} />
      </label>
      {error && <p className="text-xs text-destructive">{error}</p>}
      <div className="flex items-center justify-between pt-1">
        <span className="text-xs font-mono text-muted-foreground hidden sm:inline">⌘/Ctrl+Enter save · Esc cancel</span>
        <div className="flex items-center gap-2 ml-auto">
          <button
            type="button"
            onClick={onCancel}
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full text-xs text-muted-foreground hover:text-foreground border border-border cursor-pointer"
          >
            <X className="w-3 h-3" aria-hidden="true" /> Cancel
          </button>
          <button
            type="button"
            onClick={save}
            disabled={saving || !values.text.trim()}
            className="inline-flex items-center gap-1 px-3.5 py-1.5 rounded-full text-xs font-medium bg-primary text-primary-foreground disabled:opacity-40 cursor-pointer"
          >
            {saving ? <Loader2 className="w-3 h-3 animate-spin" aria-hidden="true" /> : <Check className="w-3 h-3" aria-hidden="true" />} Save
          </button>
        </div>
      </div>
    </div>
  );
}
