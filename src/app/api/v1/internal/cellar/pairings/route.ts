import { NextRequest, NextResponse } from "next/server";
import { sqlite } from "@/db";
import { hasV2Tables } from "@/db/v2/runtime";
import {
  handleSuggestCellarPairings,
  projectSafeInternalWine,
  type PairingResultItem,
} from "@/lib/v2/api/cellar";
import {
  resolvePrimaryCurioOwnerId,
  verifyInternalCellarAuth,
} from "@/lib/v2/api/internalAuth";

export async function GET(req: NextRequest) {
  const auth = verifyInternalCellarAuth(req);
  if (!auth.ok) return auth.response;
  if (!hasV2Tables(sqlite)) {
    return NextResponse.json({ error: "Schema v2 not enabled" }, { status: 503 });
  }
  const ownerId = resolvePrimaryCurioOwnerId(sqlite);
  if (!ownerId) {
    return NextResponse.json({ error: "Owner not found" }, { status: 404 });
  }

  const sp = req.nextUrl.searchParams;
  const ingredientsRaw = sp.get("ingredients") || "";
  const tagsRaw = sp.get("tags") || "";
  const limitParam = sp.get("limit");
  const res = handleSuggestCellarPairings(sqlite, ownerId, {
    dish: sp.get("dish"),
    recipeTitle: sp.get("recipeTitle") || sp.get("recipe_title"),
    cuisine: sp.get("cuisine"),
    protein: sp.get("protein"),
    ingredients: ingredientsRaw ? ingredientsRaw.split(",").map((s) => s.trim()).filter(Boolean) : [],
    tags: tagsRaw ? tagsRaw.split(",").map((s) => s.trim()).filter(Boolean) : [],
    limit: limitParam ? Number(limitParam) : 3,
    inStockOnly: sp.get("inStockOnly") !== "false",
  });
  const pairings = Array.isArray(res.body.pairings)
    ? (res.body.pairings as PairingResultItem[]).map((p) => ({
        wine: projectSafeInternalWine(p.wine),
        score: p.score,
        reason: p.reason,
        matchedTags: p.matchedTags,
      }))
    : [];
  return NextResponse.json(
    { success: true, pairings },
    { status: res.status }
  );
}
