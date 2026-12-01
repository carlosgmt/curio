import { NextRequest, NextResponse } from "next/server";
import { getSaveBoardMemberships } from "@/lib/lists/service";
import { requireAuth, AuthError } from "@/lib/auth/service";
import { sqlite } from "@/db";
import { shouldUseV2 } from "@/db/v2/runtime";
import { handleV2ListMembershipsGet } from "@/lib/v2/api/legacyLists";

export async function GET(req: NextRequest) {
  try {
    const { user } = await requireAuth(req);
    const saveId = req.nextUrl.searchParams.get("saveId")?.trim() || null;
    if (shouldUseV2(sqlite, user.id)) {
      const res = handleV2ListMembershipsGet(sqlite, user.id, saveId);
      return NextResponse.json(res.body, { status: res.status });
    }
    const boards = await getSaveBoardMemberships(user.id, saveId);
    return NextResponse.json({ boards, memberships: boards });
  } catch (error: any) {
    if (error instanceof AuthError) {
      return NextResponse.json({ error: error.message }, { status: error.statusCode });
    }
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
