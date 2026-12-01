import { describe, expect, it } from "bun:test";
import { extractArchiveDate, findOnThisDayMemories } from "@/lib/layout/timelineMemories";
import type { CardData } from "@/components/cards/PolymorphicCard";

function makeItem(
  id: string,
  opts: {
    createdAt: string;
    dateRead?: string;
    orderDate?: string;
  }
): CardData {
  return {
    save: {
      id,
      isPrivateMemo: false,
      wishlist: false,
      privateTitle: null,
      personalNotes: null,
      userCustomValues: opts.dateRead ? { dateRead: opts.dateRead } : {},
      typePath: "/product/book",
      autoTags: [],
      createdAt: opts.createdAt,
    },
    entity: {
      id: `ent-${id}`,
      title: `Item ${id}`,
      coreType: "BOOK",
      typePath: "/product/book",
      canonicalUrl: "https://example.com",
      coreStructuredData: {},
      extendedAttributes: opts.orderDate ? { orderDate: opts.orderDate } : {},
    },
  };
}

describe("timelineMemories", () => {
  it("prioritizes life-event dates over createdAt", () => {
    const readBook = makeItem("1", {
      createdAt: "2026-12-01T00:00:00Z",
      dateRead: "2024-12-01T00:00:00Z",
    });
    expect(extractArchiveDate(readBook)?.getFullYear()).toBe(2024);

    const orderedGear = makeItem("2", {
      createdAt: "2026-12-01T00:00:00Z",
      orderDate: "2023-11-30T00:00:00Z",
    });
    expect(extractArchiveDate(orderedGear)?.getFullYear()).toBe(2023);
  });

  it("finds prior-year memories within +/-3 days of today", () => {
    const now = new Date("2026-12-01T12:00:00Z");
    const items = [
      makeItem("same-year", { createdAt: "2026-12-01T00:00:00Z" }),
      makeItem("exact-2y", { createdAt: "2024-12-01T00:00:00Z" }),
      makeItem("near-1y", { createdAt: "2025-11-29T00:00:00Z" }),
      makeItem("far-1y", { createdAt: "2025-10-15T00:00:00Z" }),
    ];

    const memories = findOnThisDayMemories(items, now);
    expect(memories.map((m) => [m.card.save.id, m.yearsAgo, m.exactDay])).toEqual([
      ["exact-2y", 2, true],
      ["near-1y", 1, false],
    ]);
  });
});
