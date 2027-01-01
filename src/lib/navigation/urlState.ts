export type CurioUrlViewMode = "map" | "cards" | "grid" | "stage" | "timeline";
export type CurioUrlStageMode = "browse" | "search" | "add";

export interface CurioUrlState {
  board: string | null;
  wishlist: boolean;
  view: CurioUrlViewMode | null;
  item: string | null;
  mode?: CurioUrlStageMode | null;
  q?: string | null;
}

const VALID_VIEWS = new Set<CurioUrlViewMode>([
  "map",
  "cards",
  "grid",
  "stage",
  "timeline",
]);

const VALID_MODES = new Set<CurioUrlStageMode>(["browse", "search", "add"]);

export const DEDICATED_ROOM_REDIRECTS: Record<string, string> = {
  books: "/library",
  films: "/cinema",
  cellar: "/cellar",
  "wine-cellar": "/cellar",
  music: "/music",
  "music-digest": "/music",
};

export function resolveDedicatedRoomRedirect(
  boardSlug: string | null | undefined
): string | null {
  if (!boardSlug) return null;
  const key = boardSlug.trim().toLowerCase();
  return DEDICATED_ROOM_REDIRECTS[key] ?? null;
}

export function parseCurioUrlState(search: string): CurioUrlState {
  const params = new URLSearchParams(search.startsWith("?") ? search : `?${search}`);
  const rawBoard =
    params.get("board")?.trim() || params.get("list")?.trim() || null;
  const rawWish = params.get("wishlist");
  const wishlist = !rawBoard && (rawWish === "1" || rawWish === "true");
  const rawView = params.get("view")?.trim().toLowerCase() || null;
  const view =
    rawView && VALID_VIEWS.has(rawView as CurioUrlViewMode)
      ? (rawView as CurioUrlViewMode)
      : null;
  const item = params.get("item")?.trim() || null;
  const rawMode = params.get("mode")?.trim().toLowerCase() || null;
  const mode =
    rawMode && VALID_MODES.has(rawMode as CurioUrlStageMode)
      ? (rawMode as CurioUrlStageMode)
      : null;
  const q = params.get("q")?.trim() || null;

  return {
    board: rawBoard,
    wishlist,
    view,
    item,
    ...(mode ? { mode } : {}),
    ...(q ? { q } : {}),
  };
}

export function buildCurioUrlSearch(state: {
  board: string | null;
  wishlist: boolean;
  view: CurioUrlViewMode | null;
  item: string | null;
  mode?: CurioUrlStageMode | null;
  q?: string | null;
}): string {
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

  if (state.mode && state.mode !== "browse") {
    params.set("mode", state.mode);
  }

  if (state.q && state.q.trim()) {
    params.set("q", state.q.trim());
  }

  const encoded = params.toString();
  return encoded ? `?${encoded}` : "";
}
