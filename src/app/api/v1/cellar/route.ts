import { NextRequest, NextResponse } from "next/server";
import { sqlite } from "@/db";
import { shouldUseV2 } from "@/db/v2/runtime";
import { AuthError, requireAuth } from "@/lib/auth/service";
import {
  handleCreateCellarWine,
  handleListCellarWines,
  type CellarWineView,
} from "@/lib/v2/api/cellar";
import { handleV2EnrichCellarPost } from "@/lib/v2/api/cellarEnrich";

export async function GET(req: NextRequest) {
  try {
    const { user } = await requireAuth(req);
    if (!shouldUseV2(sqlite, user.id)) {
      return NextResponse.json({ error: "Cellar requires Schema v2" }, { status: 503 });
    }
    const sp = req.nextUrl.searchParams;
    const limitParam = sp.get("limit");
    const res = handleListCellarWines(sqlite, user.id, {
      q: sp.get("q"),
      style: sp.get("style"),
      aging: sp.get("aging"),
      country: sp.get("country"),
      region: sp.get("region"),
      varietal: sp.get("varietal"),
      tier: sp.get("tier"),
      stock: sp.get("stock"),
      sort: sp.get("sort"),
      limit: limitParam ? Number(limitParam) : null,
    });
    return NextResponse.json(res.body, { status: res.status });
  } catch (err: unknown) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.statusCode });
    }
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to load cellar" },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const { user } = await requireAuth(req);
    if (!shouldUseV2(sqlite, user.id)) {
      return NextResponse.json({ error: "Cellar requires Schema v2" }, { status: 503 });
    }
    const body = await req.json();
    const res = handleCreateCellarWine(sqlite, user.id, body);
    const createdWine = res.body.wine as CellarWineView | undefined;
    if (res.status === 201 && createdWine?.id && !createdWine.imageUrl) {
      void handleV2EnrichCellarPost(sqlite, user.id, {
        wineId: createdWine.id,
        limit: 1,
        includeScores: true,
      }).catch(() => {});
    }
    return NextResponse.json(res.body, { status: res.status });
  } catch (err: unknown) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.statusCode });
    }
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to create cellar wine" },
      { status: 500 }
    );
  }
}
