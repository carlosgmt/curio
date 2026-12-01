export type CurioUrlViewMode = "map" | "cards" | "grid" | "stage" | "timeline";

export interface CurioUrlState {
  board: string | null;
  wishlist: boolean;
  view: CurioUrlViewMode | null;
  item: string | null;
}

const VALID_VIEWS = new Set<CurioUrlViewMode>([
  "map",
  "cards",
  "grid",
  "stage",
  "timeline",
]);

export function parseCurioUrlState(search: string): CurioUrlState {
  const params = new URLSearchParams(search.startsWith("?") ? search : `?${search}`);
  const rawBoard = params.get("board")?.trim() || null;
  const rawWish = params.get("wishlist");
  const wishlist = !rawBoard && (rawWish === "1" || rawWish === "true");
  const rawView = params.get("view")?.trim().toLowerCase() || null;
  const view =
    rawView && VALID_VIEWS.has(rawView as CurioUrlViewMode)
      ? (rawView as CurioUrlViewMode)
      : null;
  const item = params.get("item")?.trim() || null;

  return {
    board: rawBoard,
    wishlist,
    view,
    item,
  };
}

export function buildCurioUrlSearch(state: CurioUrlState): string {
  const params = new URLSearchParams();

  if (state.board) {
    params.set("board", state.board);
  } else if (state.wishlist) {
    params.set("wishlist", "1");
  }

  if (
    state.view &&
    VALID_VIEWS.has(state.view) &&
    (state.board !== null || state.view === "timeline")
  ) {
    params.set("view", state.view);
  }

  if (state.item) {
    params.set("item", state.item);
  }

  const encoded = params.toString();
  return encoded ? `?${encoded}` : "";
}
