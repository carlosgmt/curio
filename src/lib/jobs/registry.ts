import { sqlite } from "@/db";
import { hasV2Tables } from "@/db/v2/runtime";
import { executeClusteringJob } from "@/lib/graph/clustering";
import { inferEdgesForItem, inferEdgesForOwner } from "@/lib/v2/edges/infer";
import { embedItemsById } from "@/lib/v2/search/embedder";
import { createOllamaClient } from "@/lib/v2/search/ollama";
import { drainPurchaseHubPushJobs, pushItemToPurchaseHubById } from "@/lib/v2/sync/purchaseHub";

export type JobHandler = (payload: any) => Promise<any>;

const registry = new Map<string, JobHandler>();

// Register default handlers
registry.set("clustering", async (payload: { userId: string }) => {
  return executeClusteringJob(payload.userId);
});

registry.set("embed", async (payload: { itemId?: string; itemIds?: string[] }) => {
  if (!hasV2Tables(sqlite)) return { skipped: true, reason: "v2 tables unavailable" };
  const ids = Array.isArray(payload?.itemIds)
    ? payload.itemIds
    : payload?.itemId
    ? [payload.itemId]
    : [];
  if (ids.length === 0) return { processed: 0, embedded: 0, skipped: 0, removed: 0 };
  const client = createOllamaClient();
  try {
    return await embedItemsById(sqlite, ids, { client, keepAlive: 0 });
  } finally {
    await client.releaseModel().catch(() => {});
  }
});

registry.set("infer_edges", async (payload: { ownerId?: string; itemId?: string }) => {
  if (!hasV2Tables(sqlite)) return { skipped: true, reason: "v2 tables unavailable" };
  if (!payload?.ownerId) throw new Error("infer_edges job requires ownerId");
  return payload.itemId
    ? inferEdgesForItem(sqlite, payload.ownerId, payload.itemId)
    : inferEdgesForOwner(sqlite, payload.ownerId);
});

registry.set("purchase_hub_push", async (payload: { itemId?: string }) => {
  if (!hasV2Tables(sqlite)) return { skipped: true, reason: "v2 tables unavailable" };
  if (payload?.itemId) {
    return pushItemToPurchaseHubById(sqlite, payload.itemId);
  }
  return drainPurchaseHubPushJobs(sqlite, { maxJobs: 10 });
});

registry.set("test", async (payload: any) => {
  return { processed: true, payload };
});

registry.set("echo", async (payload: any) => {
  return payload;
});

export function registerJobHandler(queueName: string, handler: JobHandler) {
  registry.set(queueName, handler);
}

export async function executeJobPayload(queueName: string, payload: any): Promise<any> {
  const handler = registry.get(queueName);
  if (!handler) {
    // If no specific handler registered, treat as generic success
    return { executed: true, queueName, payload };
  }
  return handler(payload);
}
