import { describe, expect, it } from "bun:test";
import type { CardData } from "@/components/cards/PolymorphicCard";
import { formatQuoteCopyText, normalizeQuoteCard } from "./format";

function makeCard(overrides: {
  id?: string;
  userCustomValues?: Record<string, unknown>;
  coreStructuredData?: Record<string, unknown>;
  personalNotes?: string | null;
  createdAt?: string;
  title?: string;
  summary?: string | null;
  brandOrCreator?: string | null;
}): CardData {
  return {
    save: {
      id: overrides.id ?? "save-1",
      createdAt: overrides.createdAt ?? "2026-12-03T18:00:00.000Z",
      personalNotes: overrides.personalNotes ?? null,
      userCustomValues: overrides.userCustomValues ?? {},
    },
    entity: {
      title: overrides.title ?? "Fallback title",
      summary: overrides.summary ?? null,
      brandOrCreator: overrides.brandOrCreator ?? null,
      coreStructuredData: overrides.coreStructuredData ?? {},
    },
  } as unknown as CardData;
}

describe("normalizeQuoteCard", () => {
  it("prefers userCustomValues over coreStructuredData and computes Matilda age", () => {
    const entry = normalizeQuoteCard(
      makeCard({
        id: "q-1",
        userCustomValues: {
          text: "The moon is following the tram!",
          author: "Matilda",
          date: "2026-12-03",
          location: "Zürich",
          context: "Walking home",
          audioUrl: "/curio/api/v1/media/quotes/q1.m4a",
          audioDurationSec: 4.5,
          capturedBy: "Carlos",
          captureChannel: "voice_pwa",
        },
        coreStructuredData: {
          quoteText: "Old structured text",
          speaker: "Other",
          spokenAt: "2026-01-01",
          locationLabel: "Basel",
          context: "Old context",
          audioUrl: "/curio/api/v1/media/quotes/old.m4a",
          audioDurationSec: 99,
          capturedBy: "Elena",
          captureChannel: "direct_text",
        },
      })
    );

    expect(entry.id).toBe("q-1");
    expect(entry.text).toBe("The moon is following the tram!");
    expect(entry.speaker).toBe("Matilda");
    expect(entry.spokenAt).toBe("2026-12-03");
    expect(entry.ageLabel).toBe("2y 6m");
    expect(entry.locationLabel).toBe("Zürich");
    expect(entry.context).toBe("Walking home");
    expect(entry.audioUrl).toBe("/curio/api/v1/media/quotes/q1.m4a");
    expect(entry.audioDurationSec).toBe(4.5);
    expect(entry.capturedBy).toBe("Carlos");
    expect(entry.captureChannel).toBe("voice_pwa");
    expect(entry.chapterKey).toBe("2026-12|2y 6m");
  });

  it("falls back to coreStructuredData when userCustomValues are absent", () => {
    const entry = normalizeQuoteCard(
      makeCard({
        id: "q-2",
        coreStructuredData: {
          quoteText: "I want two breakfasts.",
          speaker: "M",
          spokenAt: "2026-10-20",
          locationLabel: "Home · Zürich",
          context: "Kitchen",
          audioUrl: "/curio/api/v1/media/quotes/q2.m4a",
          audioDurationSec: 3,
          capturedBy: "Elena",
          captureChannel: "whatsapp",
        },
      })
    );

    expect(entry.text).toBe("I want two breakfasts.");
    expect(entry.speaker).toBe("M");
    expect(entry.spokenAt).toBe("2026-10-20");
    expect(entry.ageLabel).toBe("2y 4m");
    expect(entry.locationLabel).toBe("Home · Zürich");
    expect(entry.context).toBe("Kitchen");
    expect(entry.audioUrl).toBe("/curio/api/v1/media/quotes/q2.m4a");
    expect(entry.audioDurationSec).toBe(3);
    expect(entry.capturedBy).toBe("Elena");
    expect(entry.captureChannel).toBe("whatsapp");
  });

  it("skips automatic age calculation for non-Matilda speakers", () => {
    const entry = normalizeQuoteCard(
      makeCard({
        userCustomValues: {
          text: "Sleep is a great idea.",
          author: "Carlos",
          date: "2026-12-03",
        },
      })
    );

    expect(entry.speaker).toBe("Carlos");
    expect(entry.ageLabel).toBeNull();
    expect(entry.audioUrl).toBeNull();
    expect(entry.audioDurationSec).toBeNull();
  });
});

describe("formatQuoteCopyText", () => {
  it("formats quote with attribution and optional context/location tail", () => {
    const withTail = normalizeQuoteCard(
      makeCard({
        userCustomValues: {
          text: "Look, a baby cloud!",
          author: "Matilda",
          date: "2026-12-03",
          context: "Park",
          location: "Zürich",
        },
      })
    );
    expect(formatQuoteCopyText(withTail)).toBe(
      '"Look, a baby cloud!"\n— Matilda · 2y 6m · Dec 3, 2026\nPark · Zürich'
    );

    const withoutTail = normalizeQuoteCard(
      makeCard({
        userCustomValues: {
          text: "Goodnight shoes.",
          author: "Carlos",
          date: "2026-12-03",
        },
      })
    );
    expect(formatQuoteCopyText(withoutTail)).toBe(
      '"Goodnight shoes."\n— Carlos · Dec 3, 2026'
    );
  });
});
