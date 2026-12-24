import React from "react";
import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import type { CardData } from "@/components/cards/PolymorphicCard";
import { QuoteCarouselView } from "./QuoteCarouselView";

function makeQuote(
  id: string,
  text: string,
  spokenAt: string,
  opts: { audioUrl?: string; audioDurationSec?: number; context?: string } = {}
): CardData {
  return {
    save: {
      id,
      entityId: `ent-${id}`,
      personalNotes: opts.context ?? null,
      userCustomValues: {
        text,
        author: "Matilda",
        date: spokenAt,
        context: opts.context ?? "Home",
        location: "Zürich",
        ...(opts.audioUrl ? { audioUrl: opts.audioUrl, audioDurationSec: opts.audioDurationSec ?? 6 } : {}),
      },
      createdAt: `${spokenAt}T18:00:00Z`,
    },
    entity: {
      id: `ent-${id}`,
      title: text.slice(0, 24),
      summary: text,
      brandOrCreator: "Matilda",
      type: "quote",
      coreStructuredData: {},
    },
  } as unknown as CardData;
}

describe("QuoteCarouselView", () => {
  test("renders 01 / 03 stepper and active audio button when newest quote has audio", () => {
    const html = renderToStaticMarkup(
      <QuoteCarouselView
        items={[
          makeQuote("q1", "Papi, las nubes tienen pijama", "2026-12-22", {
            audioUrl: "/api/media/q1.m4a",
            audioDurationSec: 6,
          }),
          makeQuote("q2", "When you were small what did you play?", "2026-12-03"),
          makeQuote("q3", "The moon is following the tram!", "2026-10-20", {
            audioUrl: "/api/media/q3.m4a",
            audioDurationSec: 4,
          }),
        ]}
      />
    );

    expect(html).toContain("01 / 03");
    expect(html).toContain("Papi, las nubes tienen pijama");
    expect(html).toMatch(/<button[^>]*class="asp-quote-audio-btn[^>]*>/);
    expect(html).toContain("0:06");
  });

  test("omits audio button when active quote is text-only", () => {
    const html = renderToStaticMarkup(
      <QuoteCarouselView
        items={[
          makeQuote("q2", "Only text quote here", "2026-12-22"),
        ]}
      />
    );

    expect(html).toContain("01 / 01");
    expect(html).not.toContain("asp-quote-audio-btn");
  });

  test("never nests a <button> inside prev or next carousel slot buttons", () => {
    const html = renderToStaticMarkup(
      <QuoteCarouselView
        items={[
          makeQuote("q1", "First audio quote", "2026-12-22", { audioUrl: "/a.m4a", audioDurationSec: 5 }),
          makeQuote("q2", "Second audio quote", "2026-12-10", { audioUrl: "/b.m4a", audioDurationSec: 8 }),
          makeQuote("q3", "Third audio quote", "2026-11-01", { audioUrl: "/c.m4a", audioDurationSec: 3 }),
        ]}
      />
    );

    for (const slotCls of ["asp-artifact-slot--prev", "asp-artifact-slot--next"]) {
      const idx = html.indexOf(slotCls);
      expect(idx).toBeGreaterThan(-1);
      const openBtnStart = html.lastIndexOf("<button", idx);
      const closeBtn = html.indexOf("</button>", idx);
      expect(openBtnStart).toBeGreaterThan(-1);
      expect(closeBtn).toBeGreaterThan(idx);
      const inner = html.slice(html.indexOf(">", idx) + 1, closeBtn);
      expect(inner).not.toContain("<button");
      expect(inner).toContain("asp-quote-audio-btn");
    }
  });

  test("renders empty state when items is empty", () => {
    const html = renderToStaticMarkup(<QuoteCarouselView items={[]} />);
    expect(html).toContain("No quotes captured yet.");
    expect(html).not.toContain("asp-artifact-carousel");
  });
});
