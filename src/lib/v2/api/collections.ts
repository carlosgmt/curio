import type Database from "better-sqlite3";
import { z } from "zod";
import type { HandlerResponse } from "@/lib/v2/api/items";
import { reorderCollections } from "@/lib/v2/collections/service";

const reorderItemSchema = z.object({
  id: z.string().min(1),
  parentId: z.string().nullable().optional(),
  positionIndex: z.number().int().min(0),
  isPinned: z.boolean().optional(),
});

export const reorderCollectionsPayloadSchema = z.union([
  z.object({
    parentId: z.string().nullable().optional(),
    orderedIds: z.array(z.string().min(1)),
    pinnedIds: z.array(z.string().min(1)).optional(),
  }),
  z.object({
    updates: z.array(reorderItemSchema),
  }),
  z.object({
    items: z.array(reorderItemSchema),
  }),
]);

export type ReorderCollectionsPayload = z.infer<typeof reorderCollectionsPayloadSchema>;

export function handleV2ReorderCollections(
  db: Database.Database,
  ownerId: string,
  rawBody: unknown
): HandlerResponse {
  const parsed = reorderCollectionsPayloadSchema.safeParse(rawBody);
  if (!parsed.success) {
    return {
      status: 400,
      body: { error: "Invalid reorder payload", details: parsed.error.flatten() },
    };
  }

  let updates: Array<{
    id: string;
    parentId?: string | null;
    positionIndex: number;
    isPinned?: boolean;
  }>;

  if ("orderedIds" in parsed.data) {
    const hasParentKey = Object.prototype.hasOwnProperty.call(parsed.data, "parentId");
    const parentId = parsed.data.parentId ? parsed.data.parentId : null;
    const pinnedSet = parsed.data.pinnedIds ? new Set(parsed.data.pinnedIds) : null;
    updates = parsed.data.orderedIds.map((id, idx) => ({
      id,
      ...(hasParentKey ? { parentId } : {}),
      positionIndex: idx,
      ...(pinnedSet ? { isPinned: pinnedSet.has(id) } : {}),
    }));
  } else {
    const list = "updates" in parsed.data ? parsed.data.updates : parsed.data.items;
    updates = list.map((u) => ({
      id: u.id,
      ...(u.parentId !== undefined ? { parentId: u.parentId } : {}),
      positionIndex: u.positionIndex,
      ...(typeof u.isPinned === "boolean" ? { isPinned: u.isPinned } : {}),
    }));
  }

  if (updates.length === 0) {
    return { status: 200, body: { success: true, updated: 0 } };
  }

  const uniqueIds = Array.from(new Set(updates.map((u) => u.id)));
  const ph = uniqueIds.map(() => "?").join(",");
  const owned = db
    .prepare(`SELECT id FROM collections WHERE owner_id = ? AND id IN (${ph})`)
    .all(ownerId, ...uniqueIds) as Array<{ id: string }>;

  if (owned.length !== uniqueIds.length) {
    return {
      status: 403,
      body: { error: "FORBIDDEN: One or more boards are not owned by user" },
    };
  }

  reorderCollections(db, ownerId, updates);
  return { status: 200, body: { success: true, updated: updates.length } };
}
