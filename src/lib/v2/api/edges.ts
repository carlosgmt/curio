import type Database from "better-sqlite3";
import { z } from "zod";
import {
  confirmInferredEdge,
  createEdge,
  deleteEdge,
  dismissEdge,
  getConnectedItems,
  partitionV2Edges,
} from "@/lib/v2/edges/service";
import { inferEdgesForItem, inferEdgesForOwner } from "@/lib/v2/edges/infer";
import type { HandlerResponse } from "./items";

const createV2EdgeSchema = z.object({
  fromItemId: z.string().min(1),
  toItemId: z.string().min(1),
  relationType: z.string().min(1),
  note: z.string().optional().nullable(),
  weight: z.number().min(0).max(10).optional(),
  metadata: z.record(z.string(), z.unknown()).optional(),
});

const patchV2EdgeSchema = z.object({
  action: z.enum(["confirm", "dismiss"]),
});

const inferV2EdgesSchema = z.object({
  itemId: z.string().min(1).optional(),
  includeVectorPairing: z.boolean().optional(),
  vectorThreshold: z.number().min(0).max(1).optional(),
});

export function handleGetV2Edges(
  db: Database.Database,
  ownerId: string,
  itemId: string
): HandlerResponse {
  if (!itemId) {
    return { status: 400, body: { error: "itemId query parameter is required" } };
  }

  const item = db
    .prepare(`SELECT owner_id FROM items WHERE id = ?`)
    .get(itemId) as { owner_id: string } | undefined;

  if (!item) {
    return { status: 404, body: { error: "Item not found" } };
  }
  if (item.owner_id !== ownerId) {
    return { status: 403, body: { error: "Forbidden" } };
  }

  const edges = getConnectedItems(db, itemId, {
    includeInferred: true,
    includeAutoCoWear: true,
  });
  const partitioned = partitionV2Edges(edges);

  return {
    status: 200,
    body: {
      success: true,
      itemId,
      edges,
      partitioned,
    },
  };
}

export function handleCreateV2Edge(
  db: Database.Database,
  ownerId: string,
  body: unknown
): HandlerResponse {
  const parsed = createV2EdgeSchema.safeParse(body);
  if (!parsed.success) {
    return {
      status: 400,
      body: { error: "Invalid edge payload", details: parsed.error.flatten() },
    };
  }

  try {
    const edge = createEdge(db, {
      ownerId,
      fromItemId: parsed.data.fromItemId,
      toItemId: parsed.data.toItemId,
      relationType: parsed.data.relationType,
      origin: "manual",
      note: parsed.data.note ?? null,
      weight: parsed.data.weight,
      metadata: parsed.data.metadata,
    });
    return { status: 201, body: { success: true, edge } };
  } catch (error: unknown) {
    const msg = error instanceof Error ? error.message : String(error);
    if (msg.startsWith("NOT_FOUND:")) return { status: 404, body: { error: msg } };
    if (msg.startsWith("FORBIDDEN:")) return { status: 403, body: { error: msg } };
    if (msg.startsWith("UNKNOWN_RELATION_TYPE:") || msg.includes("Cannot connect")) {
      return { status: 400, body: { error: msg } };
    }
    return { status: 500, body: { error: msg } };
  }
}

export function handlePatchV2Edge(
  db: Database.Database,
  edgeId: string,
  ownerId: string,
  body: unknown
): HandlerResponse {
  const parsed = patchV2EdgeSchema.safeParse(body);
  if (!parsed.success) {
    return {
      status: 400,
      body: { error: "Invalid edge action payload", details: parsed.error.flatten() },
    };
  }

  const updated =
    parsed.data.action === "confirm"
      ? confirmInferredEdge(db, edgeId, ownerId)
      : dismissEdge(db, edgeId, ownerId);

  if (!updated) {
    return { status: 404, body: { error: "Edge not found" } };
  }
  return { status: 200, body: { success: true, edge: updated } };
}

export function handleDeleteV2Edge(
  db: Database.Database,
  edgeId: string,
  ownerId: string
): HandlerResponse {
  const deleted = deleteEdge(db, edgeId, ownerId);
  if (!deleted) {
    return { status: 404, body: { error: "Edge not found" } };
  }
  return { status: 200, body: { success: true, deleted: true } };
}

export function handleInferV2Edges(
  db: Database.Database,
  ownerId: string,
  body: unknown
): HandlerResponse {
  const parsed = inferV2EdgesSchema.safeParse(body ?? {});
  if (!parsed.success) {
    return {
      status: 400,
      body: { error: "Invalid infer payload", details: parsed.error.flatten() },
    };
  }

  const { itemId, includeVectorPairing, vectorThreshold } = parsed.data;
  const stats = itemId
    ? inferEdgesForItem(db, ownerId, itemId, { includeVectorPairing, vectorThreshold })
    : inferEdgesForOwner(db, ownerId, { includeVectorPairing, vectorThreshold });

  return {
    status: 200,
    body: {
      success: true,
      ...stats,
    },
  };
}
