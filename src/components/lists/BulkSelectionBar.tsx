"use client";

import React, { useEffect, useState } from "react";
import {
  Archive,
  ArrowRightLeft,
  Check,
  FolderMinus,
  FolderPlus,
  Loader2,
  Minus,
  Plus,
  Tag,
  Trash2,
  X,
} from "lucide-react";
import type { SmartList } from "@/db";
import { apiFetch } from "@/lib/apiClient";

export interface BulkSelectionBarProps {
  selectedIds: string[];
  totalVisibleCount: number;
  boards: Array<SmartList & { itemCount: number }>;
  activeBoardId?: string | null;
  activeBoardTitle?: string | null;
  availableTags?: string[];
  onSelectAll: () => void;
  onClearSelection: () => void;
  onComplete: () => Promise<void> | void;
}

export function BulkSelectionBar({
  selectedIds,
  totalVisibleCount,
  boards,
  activeBoardId = null,
  activeBoardTitle = null,
  availableTags = [],
  onSelectAll,
  onClearSelection,
  onComplete,
}: BulkSelectionBarProps) {
  const manualOrRootBoards = boards.filter((b) => !b.autoRules);
  const assignableBoards = manualOrRootBoards.length > 0 ? manualOrRootBoards : boards;

  const [targetBoardId, setTargetBoardId] = useState<string>(assignableBoards[0]?.id || "");
  const [showTagInput, setShowTagInput] = useState(false);
  const [tagMode, setTagMode] = useState<"add" | "remove">("add");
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

  const quickTags = availableTags.slice(0, 6);
  const canMoveToSelectedBoard = Boolean(
    activeBoardId && targetBoardId && targetBoardId !== activeBoardId
  );

  return (
    <div
      data-testid="bulk-selection-bar"
      className="fixed bottom-[max(1rem,env(safe-area-inset-bottom))] left-1/2 -translate-x-1/2 z-40 w-[calc(100%-1.5rem)] max-w-4xl rounded-2xl bg-card/95 backdrop-blur-md border border-border shadow-[var(--shadow-float)] p-3 flex flex-col gap-2"
    >
      <div className="flex flex-wrap items-center justify-between gap-2.5">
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
                className="max-w-[130px] px-2.5 py-1 rounded-full border border-border bg-card text-xs font-mono text-foreground"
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
              {canMoveToSelectedBoard && activeBoardId && (
                <button
                  type="button"
                  data-testid="bulk-move-board-btn"
                  disabled={busy}
                  onClick={() =>
                    void runBulk({
                      action: "move_to_board",
                      fromBoardId: activeBoardId,
                      toBoardId: targetBoardId,
                    })
                  }
                  title={`Move from ${activeBoardTitle || "current board"} to selected board`}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-mono bg-card border border-border text-foreground hover:border-[var(--brand)]/50 cursor-pointer disabled:opacity-50"
                >
                  <ArrowRightLeft className="w-3 h-3 text-[var(--brand)]" aria-hidden="true" />
                  <span>Move</span>
                </button>
              )}
            </div>
          )}

          {activeBoardId && (
            <button
              type="button"
              data-testid="bulk-remove-board-btn"
              disabled={busy}
              onClick={() => void runBulk({ action: "remove_from_board", boardId: activeBoardId })}
              title={`Remove from ${activeBoardTitle || "this board"}`}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-mono bg-card border border-border text-foreground hover:border-[var(--brand)]/50 cursor-pointer disabled:opacity-50"
            >
              <FolderMinus className="w-3 h-3 text-[var(--brand)]" aria-hidden="true" />
              <span>Remove</span>
            </button>
          )}

          <select
            value=""
            disabled={busy}
            aria-label="Set item status"
            onChange={(e) => {
              const val = e.target.value as "owned" | "wishlist" | "saved_ref" | "";
              if (val) {
                void runBulk({ action: "set_stance", stance: val });
              }
            }}
            className="px-2.5 py-1 rounded-full border border-border bg-card text-xs font-mono text-foreground cursor-pointer disabled:opacity-50"
          >
            <option value="">Status…</option>
            <option value="owned">Mark Owned</option>
            <option value="wishlist">Mark Wishlist</option>
            <option value="saved_ref">Mark Saved</option>
          </select>

          <button
            type="button"
            disabled={busy}
            onClick={() => setShowTagInput((v) => !v)}
            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-mono border cursor-pointer disabled:opacity-50 ${
              showTagInput
                ? "bg-[var(--brand-soft)] border-[var(--brand)]/40 text-[var(--brand)]"
                : "bg-card border-border text-foreground hover:border-[var(--brand)]/50"
            }`}
          >
            <Tag className="w-3 h-3 text-[var(--brand)]" aria-hidden="true" />
            <span>Tag</span>
          </button>

          <button
            type="button"
            data-testid="bulk-archive-btn"
            disabled={busy}
            onClick={() => void runBulk({ action: "archive" })}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-mono bg-card border border-border text-foreground hover:border-[var(--brand)]/50 cursor-pointer disabled:opacity-50"
          >
            <Archive className="w-3 h-3 text-muted-foreground" aria-hidden="true" />
            <span>Archive</span>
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

      {showTagInput && (
        <div className="pt-2 border-t border-border/70 flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center p-0.5 rounded-full bg-background border border-border text-[11px] font-mono">
            <button
              type="button"
              onClick={() => setTagMode("add")}
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full cursor-pointer ${
                tagMode === "add"
                  ? "bg-[var(--brand)] text-[var(--brand-foreground)]"
                  : "text-muted-foreground"
              }`}
            >
              <Plus className="w-2.5 h-2.5" aria-hidden="true" />
              <span>Add</span>
            </button>
            <button
              type="button"
              onClick={() => setTagMode("remove")}
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full cursor-pointer ${
                tagMode === "remove"
                  ? "bg-[var(--brand)] text-[var(--brand-foreground)]"
                  : "text-muted-foreground"
              }`}
            >
              <Minus className="w-2.5 h-2.5" aria-hidden="true" />
              <span>Remove</span>
            </button>
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (tagInput.trim()) {
                void runBulk({
                  action: tagMode === "add" ? "add_tag" : "remove_tag",
                  tag: tagInput.trim(),
                });
              }
            }}
            className="inline-flex items-center gap-1"
          >
            <input
              type="text"
              value={tagInput}
              onChange={(e) => setTagInput(e.target.value)}
              placeholder={tagMode === "add" ? "tag to add..." : "tag to remove..."}
              autoFocus
              className="w-36 px-2.5 py-1 rounded-full border border-[var(--brand)] bg-background text-xs text-foreground focus:outline-none"
            />
            <button
              type="submit"
              disabled={busy || !tagInput.trim()}
              className="p-1.5 rounded-full bg-[var(--brand)] text-[var(--brand-foreground)] cursor-pointer disabled:opacity-50"
              aria-label={tagMode === "add" ? "Apply tag" : "Remove tag"}
            >
              <Check className="w-3 h-3" aria-hidden="true" />
            </button>
          </form>

          {quickTags.length > 0 && (
            <div className="flex items-center gap-1 overflow-x-auto scrollbar-none">
              {quickTags.map((t) => (
                <button
                  key={t}
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    void runBulk({
                      action: tagMode === "add" ? "add_tag" : "remove_tag",
                      tag: t,
                    })
                  }
                  className="shrink-0 px-2 py-0.5 rounded-full text-[11px] font-mono bg-background border border-border text-muted-foreground hover:text-foreground hover:border-[var(--brand)]/50 cursor-pointer"
                >
                  {tagMode === "add" ? "+" : "−"} #{t}
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
