import { NextRequest, NextResponse } from "next/server";
import { sqlite } from "@/db";
import { shouldUseV2 } from "@/db/v2/runtime";
import { AuthError, requireAuth } from "@/lib/auth/service";
import { handleSuggestCellarPairings } from "@/lib/v2/api/cellar";

export async function GET(req: NextRequest) {
  try {
    const { user } = await requireAuth(req);
    if (!shouldUseV2(sqlite, user.id)) {
      return NextResponse.json({ error: "Cellar requires Schema v2" }, { status: 503 });
    }
    const sp = req.nextUrl.searchParams;
    const ingredientsRaw = sp.get("ingredients") || "";
    const tagsRaw = sp.get("tags") || "";
    const limitParam = sp.get("limit");
    const res = handleSuggestCellarPairings(sqlite, user.id, {
      dish: sp.get("dish"),
      description: sp.get("description"),
      recipeTitle: sp.get("recipeTitle") || sp.get("recipe_title"),
      cuisine: sp.get("cuisine"),
      protein: sp.get("protein"),
      ingredients: ingredientsRaw ? ingredientsRaw.split(",").map((s) => s.trim()).filter(Boolean) : [],
      tags: tagsRaw ? tagsRaw.split(",").map((s) => s.trim()).filter(Boolean) : [],
      style: sp.get("style"),
      readyOnly: sp.get("readyOnly") === "true" || sp.get("ready_only") === "1" || sp.get("ready_only") === "true",
      limit: limitParam ? Number(limitParam) : 3,
      inStockOnly: sp.get("inStockOnly") !== "false",
    });
    return NextResponse.json(res.body, { status: res.status });
  } catch (err: unknown) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.statusCode });
    }
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to suggest pairings" },
      { status: 500 }
    );
  }
}
