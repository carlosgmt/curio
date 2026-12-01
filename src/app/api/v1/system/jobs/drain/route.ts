import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { sqlite } from "@/db";
import { hasV2Tables } from "@/db/v2/runtime";
import { AuthError, requireAuth } from "@/lib/auth/service";
import { drainPendingV2Jobs } from "@/lib/v2/jobs/drainer";

async function authorizeDrainRequest(req: NextRequest): Promise<void> {
  const provided = req.headers.get("x-curio-sync-secret")?.trim() || "";
  const expected = process.env.CURIO_SYNC_SECRET?.trim() || "";
  if (provided) {
    if (!expected) {
      throw new AuthError("Invalid sync secret", 401);
    }
    const a = crypto.createHash("sha256").update(provided).digest();
    const b = crypto.createHash("sha256").update(expected).digest();
    if (!crypto.timingSafeEqual(a, b)) {
      throw new AuthError("Invalid sync secret", 401);
    }
    return;
  }
  await requireAuth(req);
}

export async function POST(req: NextRequest) {
  try {
    await authorizeDrainRequest(req);
    if (!hasV2Tables(sqlite)) {
      return NextResponse.json(
        { success: false, error: "v2 tables unavailable" },
        { status: 400 }
      );
    }
    const body = await req.json().catch(() => ({}));
    const maxJobs =
      typeof body?.maxJobs === "number" ? body.maxJobs : undefined;
    const queues = Array.isArray(body?.queues)
      ? body.queues.filter((q: unknown): q is string => typeof q === "string")
      : undefined;

    const result = await drainPendingV2Jobs(sqlite, { maxJobs, queues });
    return NextResponse.json({ success: true, ...result });
  } catch (err: unknown) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.statusCode });
    }
    const msg = err instanceof Error ? err.message : "Failed to drain jobs";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
