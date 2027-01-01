import { NextResponse } from "next/server";
import { sqlite } from "@/db";
import { handleV2AspectTile } from "@/lib/v2/api/aspectTile";

export async function GET() {
  try {
    const payload = handleV2AspectTile(sqlite);
    return NextResponse.json(payload, {
      headers: {
        "Cache-Control": "no-store, max-age=0",
      },
    });
  } catch {
    return NextResponse.json(
      { status: "unavailable", fallback: true },
      { status: 503 }
    );
  }
}
