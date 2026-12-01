import type Database from "better-sqlite3";
import { inferEdgesForItem, inferEdgesForOwner } from "@/lib/v2/edges/infer";
import { embedItemsById } from "@/lib/v2/search/embedder";
import { createOllamaClient, type OllamaEmbedClient } from "@/lib/v2/search/ollama";
import {
  pushItemToPurchaseHubById,
  type PurchaseHubPushOptions,
} from "@/lib/v2/sync/purchaseHub";

const DEFAULT_QUEUES = ["embed", "infer_edges", "purchase_hub_push"] as const;

export interface DrainV2JobsResult {
  claimed: number;
  completed: number;
  failed: number;
  details: Array<{
    jobId: string;
    queueName: string;
    status: "COMPLETED" | "FAILED" | "QUEUED";
    error?: string;
  }>;
}

function safeJsonParse<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export async function drainPendingV2Jobs(
  db: Database.Database,
  opts?: {
    maxJobs?: number;
    queues?: string[];
    embedClient?: OllamaEmbedClient;
    purchaseHubOptions?: PurchaseHubPushOptions;
  }
): Promise<DrainV2JobsResult> {
  const maxJobs = Math.max(1, Math.min(opts?.maxJobs ?? 20, 100));
  const queues = opts?.queues?.length ? opts.queues : [...DEFAULT_QUEUES];
  const placeholders = queues.map(() => "?").join(",");
  const details: DrainV2JobsResult["details"] = [];
  let completed = 0;
  let failed = 0;
  let usedEmbedder = false;
  let embedClient: OllamaEmbedClient | undefined = opts?.embedClient;

  try {
    for (let i = 0; i < maxJobs; i++) {
      const locked = db
        .prepare(
          `UPDATE background_jobs
           SET status = 'PROCESSING',
               locked_at = datetime('now'),
               attempts = attempts + 1
           WHERE id = (
             SELECT id FROM background_jobs
             WHERE status = 'QUEUED'
               AND queue_name IN (${placeholders})
               AND scheduled_at <= datetime('now')
             ORDER BY attempts ASC, scheduled_at ASC
             LIMIT 1
           )
           RETURNING id, queue_name, payload_json, attempts, max_attempts`
        )
        .get(...queues) as
        | {
            id: string;
            queue_name: string;
            payload_json: string;
            attempts: number;
            max_attempts: number;
          }
        | undefined;

      if (!locked) break;

      const payload = safeJsonParse<Record<string, any>>(locked.payload_json, {});

      try {
        if (locked.queue_name === "embed") {
          embedClient ??= createOllamaClient();
          usedEmbedder = true;
          const ids = Array.isArray(payload.itemIds)
            ? payload.itemIds.filter((x): x is string => typeof x === "string")
            : typeof payload.itemId === "string"
            ? [payload.itemId]
            : [];
          if (ids.length > 0) {
            await embedItemsById(db, ids, { client: embedClient, keepAlive: 0 });
          }
        } else if (locked.queue_name === "infer_edges") {
          const ownerId = typeof payload.ownerId === "string" ? payload.ownerId : "";
          if (!ownerId) throw new Error("infer_edges job missing ownerId");
          if (typeof payload.itemId === "string" && payload.itemId) {
            inferEdgesForItem(db, ownerId, payload.itemId);
          } else {
            inferEdgesForOwner(db, ownerId);
          }
        } else if (locked.queue_name === "purchase_hub_push") {
          const itemId = typeof payload.itemId === "string" ? payload.itemId : "";
          if (!itemId) throw new Error("purchase_hub_push job missing itemId");
          await pushItemToPurchaseHubById(db, itemId, opts?.purchaseHubOptions);
        }

        db.prepare(
          `UPDATE background_jobs
           SET status = 'COMPLETED', completed_at = datetime('now'), last_error = NULL
           WHERE id = ?`
        ).run(locked.id);
        completed++;
        details.push({
          jobId: locked.id,
          queueName: locked.queue_name,
          status: "COMPLETED",
        });
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : String(err);
        const nextStatus =
          locked.attempts >= (locked.max_attempts ?? 3) ? "FAILED" : "QUEUED";
        db.prepare(
          `UPDATE background_jobs
           SET status = ?, last_error = ?, locked_at = NULL
           WHERE id = ?`
        ).run(nextStatus, msg.slice(0, 500), locked.id);
        failed++;
        details.push({
          jobId: locked.id,
          queueName: locked.queue_name,
          status: nextStatus,
          error: msg,
        });
      }
    }
  } finally {
    if (usedEmbedder && embedClient) {
      await embedClient.releaseModel().catch(() => {});
    }
  }

  return {
    claimed: details.length,
    completed,
    failed,
    details,
  };
}

const drainStates = new WeakMap<
  Database.Database,
  { timer: ReturnType<typeof setTimeout> | null; running: boolean }
>();

export function scheduleDebouncedV2Drain(
  db: Database.Database,
  delayMs = 2000
): void {
  if (process.env.NODE_ENV === "test") return;

  let state = drainStates.get(db);
  if (!state) {
    state = { timer: null, running: false };
    drainStates.set(db, state);
  }
  if (state.timer) {
    clearTimeout(state.timer);
  }
  state.timer = setTimeout(async () => {
    const s = drainStates.get(db);
    if (!s || s.running) return;
    s.timer = null;
    s.running = true;
    try {
      await drainPendingV2Jobs(db, { maxJobs: 20 });
    } catch {
      // Non-fatal background best-effort drain
    } finally {
      s.running = false;
    }
  }, delayMs);

  if (typeof (state.timer as any)?.unref === "function") {
    (state.timer as any).unref();
  }
}
