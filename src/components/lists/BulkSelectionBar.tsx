"use client";

import React, { useEffect, useState } from "react";
import { Check, FolderPlus, Heart, Loader2, Tag, Trash2, X } from "lucide-react";
import type { SmartList } from "@/db";
import { apiFetch } from "@/lib/apiClient";

export interface BulkSelectionBarProps {
  selectedIds: string[];
  totalVisibleCount: number;
  boards: Array<SmartList & { itemCount: number }>;
  onSelectAll: () => void;
  onClearSelection: () => void;
  onComplete: () => Promise<void> | void;
}

export function BulkSelectionBar({
  selectedIds,
  totalVisibleCount,
  boards,
  onSelectAll,
  onClearSelection,
  onComplete,
}: BulkSelectionBarProps) {
  const manualOrRootBoards = boards.filter((b) => !b.autoRules);
  const assignableBoards = manualOrRootBoards.length > 0 ? manualOrRootBoards : boards;

  const [targetBoardId, setTargetBoardId] = useState<string>(assignableBoards[0]?.id || "");
  const [showTagInput, setShowTagInput] = useState(false);
  const [tagInput, setTagInput] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!targetBoardId && assignableBoards[0]?.id) {
      setTargetBoardId(assignableBoards[0].id);
    }
  }, [targetBoardId, assignableBoards]);

  useEffect(() => {
    setConfirmDelete(false);
  }, [selectedIds.length]);

  if (selectedIds.length === 0) return null;

  const runBulk = async (payload: Record<string, unknown>) => {
    setBusy(true);
    try {
      const res = await apiFetch("/api/v1/saves/bulk", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...payload, saveIds: selectedIds }),
      });
      if (res.ok) {
        setShowTagInput(false);
        setTagInput("");
        setConfirmDelete(false);
        await onComplete();
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      data-testid="bulk-selection-bar"
      className="fixed bottom-[max(1rem,env(safe-area-inset-bottom))] left-1/2 -translate-x-1/2 z-40 w-[calc(100%-1.5rem)] max-w-3xl rounded-2xl bg-card/95 backdrop-blur-md border border-border shadow-[var(--shadow-float)] p-3 flex flex-wrap items-center justify-between gap-2.5"
    >
      <div className="flex items-center gap-2">
        <span className="px-2.5 py-1 rounded-full text-xs font-mono tabular-nums bg-[var(--brand)] text-[var(--brand-foreground)] font-medium">
          {selectedIds.length} selected
        </span>
        {selectedIds.length < totalVisibleCount && (
          <button
            type="button"
            onClick={onSelectAll}
            className="text-xs font-mono text-muted-foreground hover:text-foreground underline underline-offset-4 cursor-pointer"
          >
            Select all ({totalVisibleCount})
          </button>
        )}
        <button
          type="button"
          onClick={onClearSelection}
          aria-label="Cancel selection"
          className="inline-flex items-center gap-1 px-2 py-1 rounded-full text-xs font-mono text-muted-foreground hover:text-foreground hover:bg-secondary/60 cursor-pointer"
        >
          <X className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Cancel</span>
        </button>
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        {assignableBoards.length > 0 && (
          <div className="inline-flex items-center gap-1">
            <select
              value={targetBoardId}
              onChange={(e) => setTargetBoardId(e.target.value)}
              aria-label="Choose destination board"
              className="max-w-[140px] px-2.5 py-1 rounded-full border border-border bg-card text-xs font-mono text-foreground"
            >
              {assignableBoards.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.title}
                </option>
              ))}
            </select>
            <button
              type="button"
              disabled={busy || !targetBoardId}
              onClick={() => void runBulk({ action: "add_to_board", boardId: targetBoardId })}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-mono bg-card border border-border text-foreground hover:border-[var(--brand)]/50 cursor-pointer disabled:opacity-50"
            >
              <FolderPlus className="w-3 h-3 text-[var(--brand)]" aria-hidden="true" />
              <span>Add</span>
            </button>
          </div>
        )}

        {showTagInput ? (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (tagInput.trim()) {
                void runBulk({ action: "add_tag", tag: tagInput.trim() });
              }
            }}
            className="inline-flex items-center gap-1"
          >
            <input
              type="text"
              value={tagInput}
              onChange={(e) => setTagInput(e.target.value)}
              placeholder="tag..."
              autoFocus
              className="w-24 px-2.5 py-1 rounded-full border border-[var(--brand)] bg-card text-xs text-foreground focus:outline-none"
            />
            <button
              type="submit"
              disabled={busy || !tagInput.trim()}
              className="p-1.5 rounded-full bg-[var(--brand)] text-[var(--brand-foreground)] cursor-pointer disabled:opacity-50"
              aria-label="Apply tag"
            >
              <Check className="w-3 h-3" aria-hidden="true" />
            </button>
          </form>
        ) : (
          <button
            type="button"
            disabled={busy}
            onClick={() => setShowTagInput(true)}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-mono bg-card border border-border text-foreground hover:border-[var(--brand)]/50 cursor-pointer"
          >
            <Tag className="w-3 h-3 text-[var(--brand)]" aria-hidden="true" />
            <span>Tag</span>
          </button>
        )}

        <button
          type="button"
          disabled={busy}
          onClick={() => void runBulk({ action: "wishlist", wishlist: true })}
          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-mono bg-card border border-border text-foreground hover:border-[var(--brand)]/50 cursor-pointer disabled:opacity-50"
        >
          <Heart className="w-3 h-3 text-[var(--brand)]" aria-hidden="true" />
          <span>Wishlist</span>
        </button>

        {confirmDelete ? (
          <button
            type="button"
            disabled={busy}
            onClick={() => void runBulk({ action: "delete" })}
            className="inline-flex items-center gap-1 px-3 py-1 rounded-full text-xs font-mono bg-destructive text-white cursor-pointer disabled:opacity-50"
          >
            {busy ? (
              <Loader2 className="w-3 h-3 animate-spin" aria-hidden="true" />
            ) : (
              <Trash2 className="w-3 h-3" aria-hidden="true" />
            )}
            <span>Confirm Delete ({selectedIds.length})</span>
          </button>
        ) : (
          <button
            type="button"
            disabled={busy}
            onClick={() => setConfirmDelete(true)}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-mono border border-destructive/30 text-destructive hover:bg-destructive/10 cursor-pointer disabled:opacity-50"
          >
            <Trash2 className="w-3 h-3" aria-hidden="true" />
            <span>Delete</span>
          </button>
        )}
      </div>
    </div>
  );
}
