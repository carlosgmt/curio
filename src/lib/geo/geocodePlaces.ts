import type Database from "better-sqlite3";
import { and, eq } from "drizzle-orm";
import { db, globalEntities, sqlite, userSaves } from "@/db";
import { shouldUseV2 } from "@/db/v2/runtime";
import { updateItem } from "@/lib/v2/items/service";

export interface ArchiveHygieneSummary {
  totalSaves: number;
  missingImages: number;
  placesTotal: number;
  placesMissingCoords: number;
}

function safeParseFacets(raw: string | null | undefined): Record<string, any> {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? (parsed as Record<string, any>) : {};
  } catch {
    return {};
  }
}

function hasValidLatLng(structured: any, ext: any): boolean {
  const candidates = [structured, ext, ext?.location, ext?.instagram?.location];
  for (const c of candidates) {
    if (!c || typeof c !== "object") continue;
    const rawLat = c.lat ?? c.latitude ?? c.coordinates?.lat;
    const rawLng = c.lng ?? c.lon ?? c.longitude ?? c.coordinates?.lng;
    const lat = typeof rawLat === "string" ? Number(rawLat) : rawLat;
    const lng = typeof rawLng === "string" ? Number(rawLng) : rawLng;
    if (
      typeof lat === "number" &&
      typeof lng === "number" &&
      Number.isFinite(lat) &&
      Number.isFinite(lng) &&
      lat >= -90 &&
      lat <= 90 &&
      lng >= -180 &&
      lng <= 180 &&
      !(lat === 0 && lng === 0)
    ) {
      return true;
    }
  }
  return false;
}

function isPlaceSave(
  saveTypePath: string | null,
  entityCoreType: string | null,
  entityTypePath: string | null
): boolean {
  if ((entityCoreType || "").toUpperCase() === "PLACE") return true;
  const tp = (saveTypePath || entityTypePath || "").toLowerCase();
  return tp === "/place" || tp.startsWith("/place/");
}

function deduplicateSegments(rawSegments: Array<string | null | undefined>): string | null {
  const parts: string[] = [];
  for (const raw of rawSegments) {
    const seg = String(raw || "").trim();
    if (!seg) continue;
    if (!parts.some((p) => p.toLowerCase() === seg.toLowerCase())) {
      parts.push(seg);
    }
  }
  return parts.length > 0 ? parts.join(", ") : null;
}

export function buildPlaceGeocodeQuery(
  save: { privateTitle?: string | null },
  entity: {
    title?: string | null;
    coreStructuredData?: any;
    extendedAttributes?: any;
  } | null
): string | null {
  const structured = (entity?.coreStructuredData as Record<string, any> | null) || {};
  const ext = (entity?.extendedAttributes as Record<string, any> | null) || {};
  const igLoc = (ext.instagram?.location as Record<string, any> | null) || {};

  return deduplicateSegments([
    igLoc.name || save.privateTitle || entity?.title || "",
    structured.address || ext.address || igLoc.address || "",
    structured.neighborhood || ext.neighborhood || "",
    structured.city || ext.city || igLoc.city || "",
    structured.country || ext.country || "",
  ]);
}

export function buildV2PlaceGeocodeQuery(row: {
  title: string;
  location_label: string | null;
  facets_json: string | null;
}): string | null {
  const facets = safeParseFacets(row.facets_json);
  return deduplicateSegments([
    row.title,
    facets.address,
    row.location_label,
    facets.city,
    facets.country,
  ]);
}

async function fetchNominatimCoordinates(
  query: string,
  fetchFn: typeof fetch
): Promise<{
  lat: number;
  lng: number;
  city?: string;
  country?: string;
} | null> {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3500);
    const url = `https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(
      query
    )}&format=json&limit=1&addressdetails=1`;
    const res = await fetchFn(url, {
      signal: controller.signal,
      headers: {
        "User-Agent": "Curio/3.2 (https://github.com/curio-app; places-geocoder)",
        Accept: "application/json",
      },
    });
    clearTimeout(timer);

    if (!res.ok) return null;
    const data = (await res.json().catch(() => [])) as any[];
    const top = Array.isArray(data) ? data[0] : null;
    const lat = Number(top?.lat);
    const lng = Number(top?.lon);
    if (
      !Number.isFinite(lat) ||
      !Number.isFinite(lng) ||
      lat < -90 ||
      lat > 90 ||
      lng < -180 ||
      lng > 180 ||
      (lat === 0 && lng === 0)
    ) {
      return null;
    }

    const addr = (top?.address as Record<string, string> | undefined) || {};
    const city =
      addr.city || addr.town || addr.village || addr.municipality || undefined;
    const country = addr.country || undefined;

    return { lat, lng, city, country };
  } catch {
    return null;
  }
}

export function getArchiveHygieneSummaryV2(
  dbConn: Database.Database,
  ownerId: string
): ArchiveHygieneSummary {
  const rows = dbConn
    .prepare(
      `SELECT id, kind, subtype, hero_image_url, facets_json
       FROM items
       WHERE owner_id = ? AND archived_at IS NULL AND is_encrypted = 0
         AND NOT (kind = 'note' AND subtype = 'memo')`
    )
    .all(ownerId) as Array<{
    id: string;
    kind: string;
    subtype: string | null;
    hero_image_url: string | null;
    facets_json: string | null;
  }>;

  let missingImages = 0;
  let placesTotal = 0;
  let placesMissingCoords = 0;

  for (const row of rows) {
    if (typeof row.hero_image_url !== "string" || row.hero_image_url.trim().length === 0) {
      missingImages++;
    }
    if (row.kind === "place") {
      placesTotal++;
      const facets = safeParseFacets(row.facets_json);
      if (!hasValidLatLng(facets, null)) {
        placesMissingCoords++;
      }
    }
  }

  return {
    totalSaves: rows.length,
    missingImages,
    placesTotal,
    placesMissingCoords,
  };
}

export async function geocodeMissingPlacesV2(
  dbConn: Database.Database,
  ownerId: string,
  opts?: { limit?: number; fetchFn?: typeof fetch; delayMs?: number }
): Promise<{
  checked: number;
  geocoded: number;
  remaining: number;
  updatedIds: string[];
}> {
  const limit = Math.max(1, Math.min(25, opts?.limit ?? 15));
  const fetchFn = opts?.fetchFn ?? fetch;
  const delayMs = opts?.delayMs ?? 1100;

  const rows = dbConn
    .prepare(
      `SELECT id, title, location_label, facets_json
       FROM items
       WHERE owner_id = ? AND archived_at IS NULL AND is_encrypted = 0 AND kind = 'place'`
    )
    .all(ownerId) as Array<{
    id: string;
    title: string;
    location_label: string | null;
    facets_json: string | null;
  }>;

  const candidates = rows.filter((row) => !hasValidLatLng(safeParseFacets(row.facets_json), null));
  const batch = candidates.slice(0, limit);
  const updatedIds: string[] = [];

  for (let i = 0; i < batch.length; i++) {
    const row = batch[i];
    const query = buildV2PlaceGeocodeQuery(row);
    if (!query) continue;

    const coords = await fetchNominatimCoordinates(query, fetchFn);
    if (coords) {
      const prevFacets = safeParseFacets(row.facets_json);
      const city = prevFacets.city || coords.city;
      const country = prevFacets.country || coords.country;
      updateItem(
        dbConn,
        row.id,
        ownerId,
        {
          facetsPatch: {
            lat: coords.lat,
            lng: coords.lng,
            ...(city ? { city } : {}),
            ...(country ? { country } : {}),
          },
        },
        { source: "sync", sourceSystem: "nominatim" }
      );
      updatedIds.push(row.id);
    }

    if (delayMs > 0 && i < batch.length - 1) {
      await new Promise((r) => setTimeout(r, delayMs));
    }
  }

  return {
    checked: batch.length,
    geocoded: updatedIds.length,
    remaining: Math.max(0, candidates.length - updatedIds.length),
    updatedIds,
  };
}

export async function getArchiveHygieneSummary(userId: string): Promise<ArchiveHygieneSummary> {
  if (shouldUseV2(sqlite, userId)) {
    return getArchiveHygieneSummaryV2(sqlite, userId);
  }

  const rows = await db
    .select({ save: userSaves, entity: globalEntities })
    .from(userSaves)
    .leftJoin(globalEntities, eq(userSaves.entityId, globalEntities.id))
    .where(and(eq(userSaves.userId, userId), eq(userSaves.isPrivateMemo, false)));

  let missingImages = 0;
  let placesTotal = 0;
  let placesMissingCoords = 0;

  for (const { save, entity } of rows) {
    const img = entity?.heroImageUrl;
    if (typeof img !== "string" || img.trim().length === 0) {
      missingImages++;
    }
    if (isPlaceSave(save.typePath, entity?.coreType || null, entity?.typePath || null)) {
      placesTotal++;
      if (!hasValidLatLng(entity?.coreStructuredData, entity?.extendedAttributes)) {
        placesMissingCoords++;
      }
    }
  }

  return {
    totalSaves: rows.length,
    missingImages,
    placesTotal,
    placesMissingCoords,
  };
}

export async function geocodeMissingPlaces(
  userId: string,
  opts?: { limit?: number; fetchFn?: typeof fetch; delayMs?: number }
): Promise<{
  checked: number;
  geocoded: number;
  remaining: number;
  updatedIds: string[];
}> {
  if (shouldUseV2(sqlite, userId)) {
    return geocodeMissingPlacesV2(sqlite, userId, opts);
  }

  const limit = Math.max(1, Math.min(25, opts?.limit ?? 15));
  const fetchFn = opts?.fetchFn ?? fetch;
  const delayMs = opts?.delayMs ?? 1100;

  const rows = await db
    .select({ save: userSaves, entity: globalEntities })
    .from(userSaves)
    .innerJoin(globalEntities, eq(userSaves.entityId, globalEntities.id))
    .where(and(eq(userSaves.userId, userId), eq(userSaves.isPrivateMemo, false)));

  const candidates = rows.filter(
    ({ save, entity }) =>
      isPlaceSave(save.typePath, entity.coreType, entity.typePath) &&
      !hasValidLatLng(entity.coreStructuredData, entity.extendedAttributes)
  );

  const batch = candidates.slice(0, limit);
  const updatedIds: string[] = [];

  for (let i = 0; i < batch.length; i++) {
    const { save, entity } = batch[i];
    const query = buildPlaceGeocodeQuery(save, entity);
    if (!query) continue;

    const coords = await fetchNominatimCoordinates(query, fetchFn);
    if (coords) {
      const prevStructured =
        (entity.coreStructuredData as Record<string, unknown> | null) || {};
      const city = prevStructured.city || coords.city;
      const country = prevStructured.country || coords.country;

      await db
        .update(globalEntities)
        .set({
          coreStructuredData: {
            ...prevStructured,
            lat: coords.lat,
            lng: coords.lng,
            ...(city ? { city } : {}),
            ...(country ? { country } : {}),
          },
        })
        .where(eq(globalEntities.id, entity.id));

      updatedIds.push(save.id);
    }

    if (delayMs > 0 && i < batch.length - 1) {
      await new Promise((r) => setTimeout(r, delayMs));
    }
  }

  return {
    checked: batch.length,
    geocoded: updatedIds.length,
    remaining: Math.max(0, candidates.length - updatedIds.length),
    updatedIds,
  };
}
