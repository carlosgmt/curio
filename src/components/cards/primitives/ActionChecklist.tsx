"use client";

import React, { useState } from "react";
import { Check } from "lucide-react";
import { generateFourierPebble } from "@/aspect/core-math";

export interface ChecklistItem {
  id: string;
  label: string;
  checked?: boolean;
}

export interface ActionChecklistProps {
  items: ChecklistItem[];
  onToggle?: (id: string, checked: boolean) => void;
  className?: string;
}

export function ActionChecklist({ items, onToggle, className = "" }: ActionChecklistProps) {
  const [internalState, setInternalState] = useState<Record<string, boolean>>(() => {
    const init: Record<string, boolean> = {};
    for (const item of items) {
      init[item.id] = !!item.checked;
    }
    return init;
  });

  const handleToggle = (id: string) => {
    const nextState = !internalState[id];
    setInternalState((prev) => ({ ...prev, [id]: nextState }));
    onToggle?.(id, nextState);
  };

  return (
    <div
      data-testid="action-checklist"
      role="group"
      aria-label="Action checklist"
      className={`asp-checklist ${className}`}
    >
      {items.map((item) => {
        const isChecked = internalState[item.id] ?? !!item.checked;
        const pb = generateFourierPebble({
          seed: `chk-${item.id}`,
          cx: 14,
          cy: 14,
          rx: 12,
          ry: 11.5,
          samples: 20,
        });
        return (
          <button
            key={item.id}
            type="button"
            role="checkbox"
            aria-checked={isChecked}
            data-testid={`checklist-item-${item.id}`}
            onClick={() => handleToggle(item.id)}
            className="asp-checklist-item"
          >
            <span className="asp-checklist-pebble" aria-hidden="true">
              <svg className="chk-bg" viewBox="0 0 28 28">
                <path
                  d={pb.path}
                  fill={isChecked ? "var(--sem-succ)" : "transparent"}
                  stroke={isChecked ? "var(--sem-succ)" : "var(--sys-ink-sec)"}
                  strokeWidth="1.6"
                />
              </svg>
              {isChecked && (
                <span
                  style={{
                    position: "relative",
                    zIndex: 1,
                    color: "var(--sem-succ-ink, #FAF9F6)",
                  }}
                >
                  <Check className="w-3 h-3 stroke-[3]" />
                </span>
              )}
            </span>
            <span className="asp-checklist-label">{item.label}</span>
          </button>
        );
      })}
    </div>
  );
}
