import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth, AuthError } from "@/lib/auth/service";
import {
  getRecentMcpAudit,
  getUserMcpScopes,
  MCP_DOMAIN_DEFS,
  setUserMcpScopes,
} from "@/lib/mcp/scopes";

const updateSchema = z.union([
  z.object({
    scopes: z.record(z.string(), z.boolean()),
  }),
  z.record(z.string(), z.boolean()),
]);

export async function GET(req: NextRequest) {
  try {
    const { user } = await requireAuth(req);
    const { scopes, isConfigured, updatedAt } = getUserMcpScopes(user.id);
    const recentAudit = getRecentMcpAudit(user.id, 10);
    return NextResponse.json({
      success: true,
      scopes,
      isConfigured,
      updatedAt,
      recentAudit,
      domains: MCP_DOMAIN_DEFS,
    });
  } catch (error: any) {
    if (error instanceof AuthError) {
      return NextResponse.json(
        { success: false, error: error.message },
        { status: error.statusCode }
      );
    }
    return NextResponse.json(
      { success: false, error: error.message || "Unauthorized" },
      { status: 401 }
    );
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const { user } = await requireAuth(req);
    const body = await req.json();
    const parsed = updateSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: "Invalid scopes payload" },
        { status: 400 }
      );
    }
    const patchMap =
      "scopes" in parsed.data &&
      parsed.data.scopes &&
      typeof parsed.data.scopes === "object"
        ? (parsed.data.scopes as Record<string, boolean>)
        : (parsed.data as Record<string, boolean>);

    const scopes = setUserMcpScopes(user.id, patchMap);
    const recentAudit = getRecentMcpAudit(user.id, 10);
    return NextResponse.json({
      success: true,
      scopes,
      isConfigured: true,
      updatedAt: new Date().toISOString(),
      recentAudit,
      domains: MCP_DOMAIN_DEFS,
    });
  } catch (error: any) {
    if (error instanceof AuthError) {
      return NextResponse.json(
        { success: false, error: error.message },
        { status: error.statusCode }
      );
    }
    return NextResponse.json(
      { success: false, error: error.message || "Failed to update MCP scopes" },
      { status: 500 }
    );
  }
}
