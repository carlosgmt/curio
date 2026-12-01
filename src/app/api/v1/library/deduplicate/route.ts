import { NextRequest, NextResponse } from "next/server";
import { AuthError, requireAuth } from "@/lib/auth/service";
import { deduplicateUserBooks } from "@/lib/books/deduplicate";
import { sqlite } from "@/db";
import { shouldUseV2 } from "@/db/v2/runtime";
import { handleV2DeduplicateBooksPost } from "@/lib/v2/api/verticals";

export async function POST(req: NextRequest) {
  try {
    const { user } = await requireAuth(req);
    const body = await req.json().catch(() => ({}));
    const dryRun = Boolean(body?.dryRun);
    if (shouldUseV2(sqlite, user.id)) {
      return NextResponse.json(handleV2DeduplicateBooksPost(sqlite, user.id, dryRun));
    }
    const result = await deduplicateUserBooks(user.id, { dryRun });

    return NextResponse.json({
      success: true,
      ...result,
    });
  } catch (err: any) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.statusCode });
    }
    return NextResponse.json(
      { error: err?.message || "Failed to deduplicate library books" },
      { status: 500 }
    );
  }
}
