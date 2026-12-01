import type { CardData } from "@/components/cards/PolymorphicCard";

export function extractArchiveDate(item: CardData): Date | null {
  const custom = (item.save.userCustomValues as Record<string, any> | null) || {};
  const structured = (item.entity?.coreStructuredData as Record<string, any> | null) || {};
  const ext = (item.entity?.extendedAttributes as Record<string, any> | null) || {};
  const ig = (ext.instagram as Record<string, any> | null) || {};

  const candidates: Array<unknown> = [
    custom.dateRead,
    custom.dateWatched,
    structured.dateWatched,
    structured.dateRead,
    ext.orderDate,
    ext.wornAt,
    ig.savedAt,
    item.save.createdAt,
  ];

  for (const raw of candidates) {
    if (!raw) continue;
    const d = raw instanceof Date ? raw : new Date(String(raw));
    if (!Number.isNaN(d.getTime())) {
      return d;
    }
  }

  return null;
}

export interface OnThisDayMemory {
  card: CardData;
  yearsAgo: number;
  eventDate: Date;
  exactDay: boolean;
}

export function findOnThisDayMemories(
  items: CardData[],
  now: Date = new Date()
): OnThisDayMemory[] {
  const curYear = now.getFullYear();
  const curUtcNoon = Date.UTC(curYear, now.getMonth(), now.getDate());
  const memories: OnThisDayMemory[] = [];

  for (const card of items) {
    const d = extractArchiveDate(card);
    if (!d) continue;
    const eventYear = d.getFullYear();
    if (eventYear >= curYear) continue;

    const mappedThisYear = Date.UTC(curYear, d.getMonth(), d.getDate());
    const diffDays = Math.abs(Math.round((mappedThisYear - curUtcNoon) / 86_400_000));
    if (diffDays <= 3) {
      memories.push({
        card,
        yearsAgo: curYear - eventYear,
        eventDate: d,
        exactDay: diffDays === 0,
      });
    }
  }

  memories.sort((a, b) => {
    if (a.exactDay !== b.exactDay) return a.exactDay ? -1 : 1;
    return a.yearsAgo - b.yearsAgo || b.eventDate.getTime() - a.eventDate.getTime();
  });

  return memories.slice(0, 6);
}
