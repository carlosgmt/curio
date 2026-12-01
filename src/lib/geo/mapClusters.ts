import type { CardData } from "@/components/cards/PolymorphicCard";

export function extractPlaceCity(card: CardData): string | null {
  const s = (card.entity?.coreStructuredData as Record<string, any> | null) || {};
  const ext = (card.entity?.extendedAttributes as Record<string, any> | null) || {};
  const igLoc = (ext.instagram?.location as Record<string, any> | null) || {};

  const raw = s.city || ext.city || igLoc.city;
  if (typeof raw !== "string") return null;
  const cleaned = raw.trim();
  return cleaned.length > 0 ? cleaned : null;
}

export interface CityBucket<T> {
  city: string;
  count: number;
  items: T[];
}

export function computeCityBuckets<T extends { card: CardData }>(
  mapped: T[],
  maxBuckets = 8
): CityBucket<T>[] {
  const byLower = new Map<string, CityBucket<T>>();

  for (const item of mapped) {
    const city = extractPlaceCity(item.card);
    if (!city) continue;
    const key = city.toLowerCase();
    const existing = byLower.get(key);
    if (existing) {
      existing.count++;
      existing.items.push(item);
    } else {
      byLower.set(key, {
        city,
        count: 1,
        items: [item],
      });
    }
  }

  return Array.from(byLower.values())
    .sort((a, b) => b.count - a.count || a.city.localeCompare(b.city))
    .slice(0, maxBuckets);
}

export type ClusteredMapNode<T> =
  | {
      kind: "single";
      item: T;
      dx: number;
      dy: number;
    }
  | {
      kind: "cluster";
      id: string;
      count: number;
      dx: number;
      dy: number;
      centerLat: number;
      centerLng: number;
      items: T[];
    };

export function clusterProjectedMarkers<
  T extends {
    card: CardData;
    coords: { lat: number; lng: number };
    dx: number;
    dy: number;
  },
>(markers: T[], zoom: number, radiusPx = 44): ClusteredMapNode<T>[] {
  if (zoom >= 15 || markers.length <= 1) {
    return markers.map((item) => ({
      kind: "single",
      item,
      dx: item.dx,
      dy: item.dy,
    }));
  }

  const assigned = new Array<boolean>(markers.length).fill(false);
  const nodes: ClusteredMapNode<T>[] = [];
  const radiusSq = radiusPx * radiusPx;

  for (let i = 0; i < markers.length; i++) {
    if (assigned[i]) continue;
    assigned[i] = true;
    const seed = markers[i];
    const group: T[] = [seed];

    for (let j = i + 1; j < markers.length; j++) {
      if (assigned[j]) continue;
      const cand = markers[j];
      const ddx = cand.dx - seed.dx;
      const ddy = cand.dy - seed.dy;
      if (ddx * ddx + ddy * ddy <= radiusSq) {
        assigned[j] = true;
        group.push(cand);
      }
    }

    if (group.length === 1) {
      nodes.push({
        kind: "single",
        item: seed,
        dx: seed.dx,
        dy: seed.dy,
      });
    } else {
      const len = group.length;
      const avgDx = group.reduce((sum, g) => sum + g.dx, 0) / len;
      const avgDy = group.reduce((sum, g) => sum + g.dy, 0) / len;
      const centerLat = group.reduce((sum, g) => sum + g.coords.lat, 0) / len;
      const centerLng = group.reduce((sum, g) => sum + g.coords.lng, 0) / len;
      nodes.push({
        kind: "cluster",
        id: `cluster:${seed.card.save.id}`,
        count: len,
        dx: avgDx,
        dy: avgDy,
        centerLat,
        centerLng,
        items: group,
      });
    }
  }

  return nodes;
}
