import type Database from "better-sqlite3";
import { checkpointWalAfterSync } from "@/lib/v2/collections/defaults";
import { inferEdgesForItem, inferEdgesForOwner } from "@/lib/v2/edges/infer";
import { drainEmbedJobs } from "@/lib/v2/search/embedder";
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
  reconciledEmbedJobs?: number;
  remainingQueued?: number;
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

export function countQueuedV2Jobs(
  db: Database.Database,
  queues: string[] = [...DEFAULT_QUEUES]
): number {
  if (queues.length === 0) return 0;
  const ph = queues.map(() => "?").join(",");
  const row = db
    .prepare(
      `SELECT count(*) AS c FROM background_jobs
       WHERE status = 'QUEUED'
         AND queue_name IN (${ph})
         AND scheduled_at <= datetime('now')`
    )
    .get(...queues) as { c: number } | undefined;
  return row?.c ?? 0;
}

export async function drainPendingV2Jobs(
  db: Database.Database,
  opts?: {
    maxJobs?: number;
    queues?: string[];
    drainAll?: boolean;
    embedClient?: OllamaEmbedClient;
    purchaseHubOptions?: PurchaseHubPushOptions;
  }
): Promise<DrainV2JobsResult> {
  const maxJobs = Math.max(1, Math.min(opts?.maxJobs ?? 64, 512));
  const queues = opts?.queues?.length ? opts.queues : [...DEFAULT_QUEUES];
  const includeEmbed = queues.includes("embed");
  const nonEmbedQueues = queues.filter((q) => q !== "embed");

  const details: DrainV2JobsResult["details"] = [];
  let completed = 0;
  let failed = 0;
  let reconciledEmbedJobs = 0;
  let usedEmbedder = false;
  let embedClient: OllamaEmbedClient | undefined = opts?.embedClient;

  const maxRounds = opts?.drainAll ? 16 : 1;

  try {
    for (let round = 0; round < maxRounds; round++) {
      let roundProgress = 0;

      // 1. Vectorized embed queue pass (64-job claim, 32-item /api/embed chunks, zero FIFO blocking)
      if (includeEmbed) {
        embedClient ??= createOllamaClient();
        const embedClaimBudget = Math.min(64, maxJobs);
        const embedRes = await drainEmbedJobs(db, {
          maxJobs: embedClaimBudget,
          client: embedClient,
          releaseOnDone: false,
          reconcileFirst: round === 0,
        });

        if (embedRes.jobsClaimed > 0 || embedRes.reconciledJobIds.length > 0) {
          usedEmbedder = true;
        }
        reconciledEmbedJobs += embedRes.reconciledJobIds.length;

        for (const jobId of embedRes.reconciledJobIds) {
          completed++;
          roundProgress++;
          details.push({
            jobId,
            queueName: "embed",
            status: "COMPLETED",
          });
        }

        if (embedRes.jobsCompleted > 0) {
          for (const jobId of embedRes.claimedJobIds) {
            completed++;
            roundProgress++;
            details.push({
              jobId,
              queueName: "embed",
              status: "COMPLETED",
            });
          }
        } else if (embedRes.jobsFailed > 0) {
          const ph = embedRes.claimedJobIds.map(() => "?").join(",");
          const rows =
            embedRes.claimedJobIds.length > 0
              ? (db
                  .prepare(`SELECT id, status FROM background_jobs WHERE id IN (${ph})`)
                  .all(...embedRes.claimedJobIds) as Array<{ id: string; status: string }>)
              : [];
          const statusMap = new Map(rows.map((r) => [r.id, r.status]));
          for (const jobId of embedRes.claimedJobIds) {
            failed++;
            const st = statusMap.get(jobId) === "FAILED" ? "FAILED" : "QUEUED";
            details.push({
              jobId,
              queueName: "embed",
              status: st,
              error: embedRes.lastError,
            });
          }
        }
      }

      // 2. Non-embed queue pass (infer_edges, purchase_hub_push)
      if (nonEmbedQueues.length > 0) {
        const placeholders = nonEmbedQueues.map(() => "?").join(",");
        const nonEmbedBudget = Math.min(maxJobs, 32);

        for (let i = 0; i < nonEmbedBudget; i++) {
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
            .get(...nonEmbedQueues) as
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
            if (locked.queue_name === "infer_edges") {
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
            roundProgress++;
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
      }

      if (!opts?.drainAll || roundProgress === 0 || countQueuedV2Jobs(db, queues) === 0) {
        break;
      }
    }
  } finally {
    if (usedEmbedder && embedClient) {
      await embedClient.releaseModel().catch(() => {});
    }
  }

  if (completed > 0) {
    checkpointWalAfterSync(db);
  }

  return {
    claimed: details.length,
    completed,
    failed,
    reconciledEmbedJobs,
    remainingQueued: countQueuedV2Jobs(db, queues),
    details,
  };
}

const drainStates = new WeakMap<
  Database.Database,
  { timer: ReturnType<typeof setTimeout> | null; running: boolean }
>();

export function scheduleDebouncedV2Drain(
  db: Database.Database,
  delayMs = 1500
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
    let shouldContinue = false;
    try {
      const res = await drainPendingV2Jobs(db, { maxJobs: 64 });
      if ((res.remainingQueued ?? 0) > 0 && res.completed > 0) {
        shouldContinue = true;
      }
    } catch {
      // Non-fatal background best-effort drain
    } finally {
      s.running = false;
      if (shouldContinue) {
        scheduleDebouncedV2Drain(db, 400);
      }
    }
  }, delayMs);

  if (typeof (state.timer as any)?.unref === "function") {
    (state.timer as any).unref();
  }
}
