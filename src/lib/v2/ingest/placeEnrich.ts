import type Database from "better-sqlite3";
import { resolvePlace } from "@/lib/enrichment/providers/places";
import { updateItem } from "@/lib/v2/items/service";
import { upsertIdentifiers } from "@/lib/v2/ingest/resolver";

export interface EnrichPlacesOptions {
  itemIds?: string[];
  maxItems?: number;
  fetchFn?: typeof fetch;
}

export interface EnrichPlacesResult {
  scannedCount: number;
  enrichedCount: number;
  skippedCount: number;
}

/**
 * Bounded geo-enrichment for imported Takeout / Instagram places lacking coordinates.
 */
export async function enrichImportedPlaces(
  db: Database.Database,
  ownerId: string,
  options?: EnrichPlacesOptions
): Promise<EnrichPlacesResult> {
  const maxItems = Math.max(1, Math.min(options?.maxItems ?? 20, 100));
  const fetchFn = options?.fetchFn ?? fetch;

  const rows = db
    .prepare(
      `SELECT id, title, location_label, facets_json
       FROM items
       WHERE owner_id = ? AND kind = 'place' AND archived_at IS NULL
       ORDER BY created_at DESC`
    )
    .all(ownerId) as Array<{
      id: string;
      title: string;
      location_label: string | null;
      facets_json: string;
    }>;

  const idFilter = options?.itemIds ? new Set(options.itemIds) : null;
  const targets = rows.filter((r) => {
    if (idFilter && !idFilter.has(r.id)) return false;
    try {
      const f = JSON.parse(r.facets_json || "{}") as Record<string, unknown>;
      return typeof f.lat !== "number" || typeof f.lng !== "number";
    } catch {
      return true;
    }
  });

  let enrichedCount = 0;
  let skippedCount = 0;
  const slice = targets.slice(0, maxItems);

  for (const row of slice) {
    try {
      const resolved = await resolvePlace(row.title, {
        locationHint: row.location_label,
        fetchFn,
      });
      if (!resolved) {
        skippedCount++;
        continue;
      }
      const csd = (resolved.coreStructuredData ?? {}) as Record<string, unknown>;
      const lat =
        typeof resolved.coordinates?.latitude === "number"
          ? resolved.coordinates.latitude
          : typeof csd.latitude === "number"
          ? csd.latitude
          : typeof csd.lat === "number"
          ? csd.lat
          : undefined;
      const lng =
        typeof resolved.coordinates?.longitude === "number"
          ? resolved.coordinates.longitude
          : typeof csd.longitude === "number"
          ? csd.longitude
          : typeof csd.lng === "number"
          ? csd.lng
          : undefined;
      const city =
        resolved.city || (typeof csd.city === "string" && csd.city ? csd.city : undefined);
      const country =
        resolved.country || (typeof csd.country === "string" && csd.country ? csd.country : undefined);
      const address =
        resolved.address || (typeof csd.address === "string" && csd.address ? csd.address : undefined);
      const placeCategory =
        resolved.category || (typeof csd.category === "string" && csd.category ? csd.category : undefined);

      if (lat === undefined && lng === undefined && !city && !address) {
        skippedCount++;
        continue;
      }

      updateItem(
        db,
        row.id,
        ownerId,
        {
          facetsPatch: {
            ...(lat !== undefined ? { lat } : {}),
            ...(lng !== undefined ? { lng } : {}),
            ...(city ? { city } : {}),
            ...(country ? { country } : {}),
            ...(address ? { address } : {}),
            ...(placeCategory ? { placeCategory } : {}),
          },
          ...(address && !row.location_label ? { locationLabel: address } : {}),
        },
        { source: "sync", sourceSystem: "place_geo_enrich" }
      );

      if (
        typeof resolved.canonicalExternalId === "string" &&
        resolved.canonicalExternalId.startsWith("osm:")
      ) {
        const osmVal = resolved.canonicalExternalId.replace(/^osm:/, "").trim();
        if (osmVal) {
          upsertIdentifiers(db, {
            ownerId,
            itemId: row.id,
            identifiers: [{ namespace: "osm_id", value: osmVal, confidence: 0.9 }],
          });
        }
      }
      enrichedCount++;
    } catch {
      skippedCount++;
    }
  }

  return {
    scannedCount: slice.length,
    enrichedCount,
    skippedCount,
  };
}
