"use client";

import React, { useEffect, useId, useMemo, useState } from "react";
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
import { generateFourierPebble } from "@/aspect/core-math";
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

  const sealGradId = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const sealPebble = useMemo(
    () =>
      generateFourierPebble({
        seed: "bulk-seal-p",
        cx: 24,
        cy: 24,
        rx: 21,
        ry: 20,
        samples: 24,
      }),
    []
  );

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
      role="region"
      aria-label="Bulk selection actions"
      className="asp-bulk-bar bottom-[max(1rem,env(safe-area-inset-bottom))] left-1/2 -translate-x-1/2 z-40 w-[calc(100%-1.5rem)] max-w-4xl"
      style={{ position: "fixed", flexDirection: "column", alignItems: "stretch" }}
    >
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="asp-bulk-left">
          <span className="asp-bulk-seal" aria-hidden="true">
            <svg
              viewBox="0 0 48 48"
              style={{ position: "absolute", inset: 0, width: "100%", height: "100%" }}
            >
              <defs>
                <linearGradient id={`bulk-seal-${sealGradId}`} x1="10%" y1="10%" x2="90%" y2="90%">
                  <stop offset="0%" stopColor="var(--p-500, #395C45)" />
                  <stop offset="100%" stopColor="var(--earth-ochre, #C88E3E)" />
                </linearGradient>
              </defs>
              <path d={sealPebble.path} fill={`url(#bulk-seal-${sealGradId})`} />
            </svg>
            <span style={{ position: "relative", zIndex: 1, color: "#FAF9F6" }}>
              {selectedIds.length}
            </span>
          </span>
          <span className="text-xs font-mono tabular-nums font-semibold">
            {selectedIds.length} selected
          </span>
          {selectedIds.length < totalVisibleCount && (
            <button
              type="button"
              onClick={onSelectAll}
              className="asp-bulk-btn"
            >
              Select all ({totalVisibleCount})
            </button>
          )}
          <button
            type="button"
            onClick={onClearSelection}
            aria-label="Cancel selection"
            className="asp-bulk-btn"
          >
            <X className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Cancel</span>
          </button>
        </div>

        <div className="asp-bulk-actions">
          {assignableBoards.length > 0 && (
            <div className="inline-flex items-center gap-1">
              <select
                value={targetBoardId}
                onChange={(e) => setTargetBoardId(e.target.value)}
                aria-label="Choose destination board"
                className="asp-bulk-btn max-w-[140px] pr-2"
              >
                {assignableBoards.map((b) => (
                  <option key={b.id} value={b.id} className="bg-card text-foreground">
                    {b.title}
                  </option>
                ))}
              </select>
              <button
                type="button"
                disabled={busy || !targetBoardId}
                onClick={() => void runBulk({ action: "add_to_board", boardId: targetBoardId })}
                className="asp-bulk-btn disabled:opacity-50"
              >
                <FolderPlus className="w-3 h-3" aria-hidden="true" />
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
                  className="asp-bulk-btn disabled:opacity-50"
                >
                  <ArrowRightLeft className="w-3 h-3" aria-hidden="true" />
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
              className="asp-bulk-btn disabled:opacity-50"
            >
              <FolderMinus className="w-3 h-3" aria-hidden="true" />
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
            className="asp-bulk-btn disabled:opacity-50"
          >
            <option value="" className="bg-card text-foreground">Status…</option>
            <option value="owned" className="bg-card text-foreground">Mark Owned</option>
            <option value="wishlist" className="bg-card text-foreground">Mark Wishlist</option>
            <option value="saved_ref" className="bg-card text-foreground">Mark Saved</option>
          </select>

          <button
            type="button"
            disabled={busy}
            aria-pressed={showTagInput}
            onClick={() => setShowTagInput((v) => !v)}
            className="asp-bulk-btn disabled:opacity-50"
          >
            <Tag className="w-3 h-3" aria-hidden="true" />
            <span>Tag</span>
          </button>

          <button
            type="button"
            data-testid="bulk-archive-btn"
            disabled={busy}
            onClick={() => void runBulk({ action: "archive" })}
            className="asp-bulk-btn disabled:opacity-50"
          >
            <Archive className="w-3 h-3" aria-hidden="true" />
            <span>Archive</span>
          </button>

          {confirmDelete ? (
            <button
              type="button"
              disabled={busy}
              onClick={() => void runBulk({ action: "delete" })}
              className="asp-bulk-btn asp-bulk-btn--danger asp-bulk-btn--armed disabled:opacity-50"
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
              className="asp-bulk-btn asp-bulk-btn--danger disabled:opacity-50"
            >
              <Trash2 className="w-3 h-3" aria-hidden="true" />
              <span>Delete</span>
            </button>
          )}
        </div>
      </div>

      {showTagInput && (
        <div
          className="pt-2 flex flex-wrap items-center gap-2"
          style={{ borderTop: "1px solid color-mix(in srgb, currentColor 22%, transparent)" }}
        >
          <div className="inline-flex items-center p-0.5 rounded-full bg-background border border-border text-[11px] font-mono text-foreground">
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
              className="p-1.5 rounded-full bg-background text-foreground cursor-pointer disabled:opacity-50"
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
                  className="asp-bulk-btn shrink-0"
                  style={{ minHeight: "26px", padding: "0 10px", fontSize: "11px" }}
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
