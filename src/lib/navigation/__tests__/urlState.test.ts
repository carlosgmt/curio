import { describe, expect, it } from "bun:test";
import { buildCurioUrlSearch, parseCurioUrlState } from "@/lib/navigation/urlState";

describe("curio urlState", () => {
  it("parses default stream state cleanly", () => {
    expect(parseCurioUrlState("")).toEqual({
      board: null,
      wishlist: false,
      view: null,
      item: null,
    });
  });

  it("parses board, view, item, and wishlist params", () => {
    expect(parseCurioUrlState("?board=places&view=map")).toEqual({
      board: "places",
      wishlist: false,
      view: "map",
      item: null,
    });

    expect(parseCurioUrlState("?board=granada&item=save-123")).toEqual({
      board: "granada",
      wishlist: false,
      view: null,
      item: "save-123",
    });

    expect(parseCurioUrlState("?wishlist=1")).toEqual({
      board: null,
      wishlist: true,
      view: null,
      item: null,
    });
  });

  it("sanitizes invalid view values and omits wishlist when board is present", () => {
    expect(parseCurioUrlState("?board=books&wishlist=1&view=bogus")).toEqual({
      board: "books",
      wishlist: false,
      view: null,
      item: null,
    });
  });

  it("builds minimal search strings omitting default values", () => {
    expect(
      buildCurioUrlSearch({ board: null, wishlist: false, view: null, item: null })
    ).toBe("");

    expect(
      buildCurioUrlSearch({ board: "places", wishlist: false, view: "map", item: null })
    ).toBe("?board=places&view=map");

    expect(
      buildCurioUrlSearch({ board: null, wishlist: true, view: null, item: "save-9" })
    ).toBe("?wishlist=1&item=save-9");

    expect(
      buildCurioUrlSearch({ board: null, wishlist: false, view: "timeline", item: null })
    ).toBe("?view=timeline");
    expect(parseCurioUrlState("?view=timeline")).toEqual({
      board: null,
      wishlist: false,
      view: "timeline",
      item: null,
    });
  });
});
