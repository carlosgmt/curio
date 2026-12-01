import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth/admin";
import { getDatabaseTelemetry } from "@/lib/system/telemetry";
import { sqlite } from "@/db";
import { shouldUseV2 } from "@/db/v2/runtime";
import { handleV2SystemTelemetry } from "@/lib/v2/api/graphExport";

export async function GET(req: NextRequest) {
  try {
    await requireAdmin(req);
    if (shouldUseV2(sqlite)) {
      return NextResponse.json(handleV2SystemTelemetry(sqlite));
    }
    const telemetry = await getDatabaseTelemetry();
    return NextResponse.json(telemetry);
  } catch (err: any) {
    return NextResponse.json(
      { error: err.message || "Failed to retrieve telemetry" },
      { status: err.statusCode || 500 }
    );
  }
}
