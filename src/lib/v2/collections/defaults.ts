import type Database from "better-sqlite3";
import {
  createCollection,
  refreshOwnerCollectionCounts,
  type CollectionRow,
} from "@/lib/v2/collections/service";

export interface EnsureV2DefaultCollectionsResult {
  placesCreated: boolean;
  placesQueryRestored: boolean;
  reparentedGranada: boolean;
  placesCollectionId: string | null;
}

export function checkpointWalAfterSync(db: Database.Database): void {
  if (db.readonly) return;
  try {
    db.pragma("wal_checkpoint(TRUNCATE)");
  } catch {
    // Safe no-op on :memory: or non-WAL SQLite connections
  }
}

/**
 * Idempotently restores `places.query_spec_json = '{"kinds":["place"]}'`,
 * creates the `places` root collection if place items or `granada` exist,
 * and nests `granada` under `places` when `granada.parent_id` is null.
 */
export function ensureV2DefaultCollections(
  db: Database.Database,
  ownerId: string
): EnsureV2DefaultCollectionsResult {
  const existingPlaces = db
    .prepare(`SELECT * FROM collections WHERE owner_id = ? AND slug = 'places' LIMIT 1`)
    .get(ownerId) as CollectionRow | undefined;
  const existingGranada = db
    .prepare(`SELECT * FROM collections WHERE owner_id = ? AND slug = 'granada' LIMIT 1`)
    .get(ownerId) as CollectionRow | undefined;

  if (db.readonly) {
    return {
      placesCreated: false,
      placesQueryRestored: false,
      reparentedGranada: false,
      placesCollectionId: existingPlaces?.id ?? null,
    };
  }

  let placesRow = existingPlaces ?? null;
  let placesCreated = false;
  let placesQueryRestored = false;
  let reparentedGranada = false;

  const canonicalPlacesSpec = JSON.stringify({ kinds: ["place"] });

  if (placesRow) {
    const rawSpec = (placesRow.query_spec_json ?? "").trim();
    if (!rawSpec || rawSpec === "{}" || rawSpec === "null") {
      db.prepare(
        `UPDATE collections
         SET query_spec_json = ?, updated_at = datetime('now')
         WHERE id = ? AND owner_id = ?`
      ).run(canonicalPlacesSpec, placesRow.id, ownerId);
      placesQueryRestored = true;
    }
  } else {
    const placeCount = (
      db
        .prepare(
          `SELECT count(*) AS c FROM items
           WHERE owner_id = ? AND archived_at IS NULL AND kind = 'place'`
        )
        .get(ownerId) as { c: number }
    ).c;

    if (placeCount > 0 || existingGranada) {
      placesRow = createCollection(db, ownerId, {
        title: "Places",
        slug: "places",
        description: "Saved restaurants, hotels, neighborhoods, and stops.",
        parentId: null,
        positionIndex:
          existingGranada && existingGranada.parent_id === null
            ? existingGranada.position_index
            : undefined,
        visibility: "PRIVATE",
        querySpec: { kinds: ["place"] },
      });
      placesCreated = true;
    }
  }

  if (
    placesRow &&
    existingGranada &&
    existingGranada.id !== placesRow.id &&
    existingGranada.parent_id === null
  ) {
    db.prepare(
      `UPDATE collections
       SET parent_id = ?, updated_at = datetime('now')
       WHERE id = ? AND owner_id = ? AND parent_id IS NULL`
    ).run(placesRow.id, existingGranada.id, ownerId);
    reparentedGranada = true;
  }

  if (placesCreated || placesQueryRestored || reparentedGranada) {
    refreshOwnerCollectionCounts(db, ownerId);
  }

  return {
    placesCreated,
    placesQueryRestored,
    reparentedGranada,
    placesCollectionId: placesRow?.id ?? null,
  };
}
