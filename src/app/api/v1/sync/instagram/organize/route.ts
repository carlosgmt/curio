import { NextRequest, NextResponse } from "next/server";
import { AuthError, requireAuth } from "@/lib/auth/service";
import { ensureInstagramTopicSubBoards } from "@/lib/sync/instagramTopics";

export async function POST(req: NextRequest) {
  try {
    const { user } = await requireAuth(req);
    const result = await ensureInstagramTopicSubBoards(user.id);
    return NextResponse.json({ success: true, ...result });
  } catch (error: any) {
    if (error instanceof AuthError) {
      return NextResponse.json({ error: error.message }, { status: error.statusCode });
    }
    return NextResponse.json(
      { error: error?.message || "Failed to organize Instagram topics" },
      { status: 500 }
    );
  }
}
