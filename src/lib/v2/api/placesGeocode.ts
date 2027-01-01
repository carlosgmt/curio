import type Database from "better-sqlite3";
import { updateItem } from "@/lib/v2/items/service";
import { ensureV2DefaultCollections } from "@/lib/v2/collections/defaults";
import { refreshOwnerCollectionCounts } from "@/lib/v2/collections/service";

export interface V2ArchiveHygieneSummary {
  totalSaves: number;
  missingImages: number;
  placesTotal: number;
  placesMissingCoords: number;
}

export interface GeocodePlaceCoordinates {
  lat: number;
  lng: number;
  city?: string;
  country?: string;
  address?: string;
  placeCategory?: string;
  source: "timeline" | "nominatim";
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

export function hasValidV2PlaceLatLng(facets: Record<string, any>): boolean {
  const rawLat = facets?.lat ?? facets?.latitude ?? facets?.coordinates?.lat;
  const rawLng = facets?.lng ?? facets?.lon ?? facets?.longitude ?? facets?.coordinates?.lng;
  const lat = typeof rawLat === "string" ? Number(rawLat) : rawLat;
  const lng = typeof rawLng === "string" ? Number(rawLng) : rawLng;
  return (
    typeof lat === "number" &&
    typeof lng === "number" &&
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    lat >= -90 &&
    lat <= 90 &&
    lng >= -180 &&
    lng <= 180 &&
    !(lat === 0 && lng === 0)
  );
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

function cleanPlaceTitle(title: string): string {
  return title.replace(/\s*\(@[A-Za-z0-9._]+\)\s*$/, "").trim();
}

export function buildV2PlaceSearchProbes(row: {
  title: string;
  location_label: string | null;
  facets_json: string | null;
}): { timelineProbes: string[]; nominatimQuery: string | null } {
  const facets = safeParseFacets(row.facets_json);
  const cleanedTitle = cleanPlaceTitle(row.title);
  const nominatimQuery = deduplicateSegments([
    cleanedTitle || row.title,
    facets.address,
    row.location_label,
    facets.city,
    facets.country,
  ]);

  const probes: string[] = [];
  const pushProbe = (val: string | null | undefined) => {
    const v = (val ?? "").trim();
    if (v.length >= 2 && !probes.some((p) => p.toLowerCase() === v.toLowerCase())) {
      probes.push(v);
    }
  };

  if (cleanedTitle && facets.city) {
    pushProbe(`${cleanedTitle} ${facets.city}`);
  }
  pushProbe(cleanedTitle);
  if (row.location_label && row.location_label !== cleanedTitle) {
    pushProbe(row.location_label);
  }
  pushProbe(nominatimQuery);

  return { timelineProbes: probes, nominatimQuery };
}

function isValidCoordinatePair(lat: number, lng: number): boolean {
  return (
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    lat >= -90 &&
    lat <= 90 &&
    lng >= -180 &&
    lng <= 180 &&
    !(lat === 0 && lng === 0)
  );
}

export async function fetchTimelineCoordinates(
  probes: string[],
  opts?: {
    fetchFn?: typeof fetch;
    timelineApiUrl?: string;
    timeoutMs?: number;
  }
): Promise<GeocodePlaceCoordinates | null> {
  if (probes.length === 0) return null;
  const fetchFn = opts?.fetchFn ?? fetch;
  const baseUrl = (
    opts?.timelineApiUrl ||
    process.env.TIMELINE_API_URL ||
    "http://host.docker.internal:8730"
  ).replace(/\/+$/, "");
  const timeoutMs = opts?.timeoutMs ?? 1500;

  for (const probe of probes) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const url = `${baseUrl}/api/places?q=${encodeURIComponent(probe)}&limit=3`;
      const res = await fetchFn(url, {
        signal: controller.signal,
        headers: { Accept: "application/json" },
      });
      if (!res.ok) continue;
      const payload = await res.json().catch(() => []);
      const candidates = Array.isArray(payload)
        ? payload
        : Array.isArray(payload?.places)
        ? payload.places
        : [];
      const top = candidates[0];
      if (!top || typeof top !== "object") continue;
      if (typeof top.name !== "string" || !top.name.trim()) continue;
      if (typeof top.score === "number" && top.score < 80) continue;

      const lat = Number(top.lat ?? top.latitude);
      const lng = Number(top.lng ?? top.longitude);
      if (!isValidCoordinatePair(lat, lng)) continue;

      return {
        lat,
        lng,
        city: typeof top.city === "string" && top.city.trim() ? top.city.trim() : undefined,
        country:
          typeof top.country === "string" && top.country.trim() ? top.country.trim() : undefined,
        address:
          typeof top.formatted_address === "string" && top.formatted_address.trim()
            ? top.formatted_address.trim()
            : typeof top.address === "string" && top.address.trim()
            ? top.address.trim()
            : undefined,
        placeCategory:
          typeof top.category === "string" && top.category.trim()
            ? top.category.trim()
            : undefined,
        source: "timeline",
      };
    } catch {
      // Timeline offline or timed out (>1.5s); stop probing Timeline and fall back cleanly
      return null;
    } finally {
      clearTimeout(timer);
    }
  }
  return null;
}

export async function fetchNominatimPlaceCoordinates(
  query: string,
  fetchFn: typeof fetch
): Promise<GeocodePlaceCoordinates | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 3500);
  try {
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
    if (!res.ok) return null;
    const data = (await res.json().catch(() => [])) as any[];
    const top = Array.isArray(data) ? data[0] : null;
    const lat = Number(top?.lat);
    const lng = Number(top?.lon);
    if (!isValidCoordinatePair(lat, lng)) {
      return null;
    }
    const addr = (top?.address as Record<string, string> | undefined) || {};
    const city =
      addr.city || addr.town || addr.village || addr.municipality || undefined;
    const country = addr.country || undefined;

    return {
      lat,
      lng,
      city,
      country,
      source: "nominatim",
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export function handleV2PlacesGeocodeGet(
  dbConn: Database.Database,
  ownerId: string
): V2ArchiveHygieneSummary {
  ensureV2DefaultCollections(dbConn, ownerId);

  const rows = dbConn
    .prepare(
      `SELECT id, kind, subtype, hero_image_url, facets_json
       FROM items
       WHERE owner_id = ? AND archived_at IS NULL AND is_encrypted = 0
         AND NOT (kind = 'note' AND subtype IN ('memo', 'child_quote'))`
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
      if (!hasValidV2PlaceLatLng(facets)) {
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

export async function handleV2PlacesGeocodePost(
  dbConn: Database.Database,
  ownerId: string,
  opts?: {
    limit?: number;
    fetchFn?: typeof fetch;
    timelineApiUrl?: string;
    timelineTimeoutMs?: number;
    delayMs?: number;
  }
): Promise<{
  checked: number;
  geocoded: number;
  timelineResolved: number;
  nominatimResolved: number;
  remaining: number;
  updatedIds: string[];
}> {
  ensureV2DefaultCollections(dbConn, ownerId);

  const limit = Math.max(1, Math.min(35, opts?.limit ?? 15));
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

  const candidates = rows.filter((row) => !hasValidV2PlaceLatLng(safeParseFacets(row.facets_json)));
  const batch = candidates.slice(0, limit);
  const updatedIds: string[] = [];
  let timelineResolved = 0;
  let nominatimResolved = 0;

  for (let i = 0; i < batch.length; i++) {
    const row = batch[i];
    const { timelineProbes, nominatimQuery } = buildV2PlaceSearchProbes(row);

    let coords = await fetchTimelineCoordinates(timelineProbes, {
      fetchFn,
      timelineApiUrl: opts?.timelineApiUrl,
      timeoutMs: opts?.timelineTimeoutMs ?? 1500,
    });

    let usedNominatim = false;
    if (!coords && nominatimQuery) {
      usedNominatim = true;
      coords = await fetchNominatimPlaceCoordinates(nominatimQuery, fetchFn);
    }

    if (coords) {
      const prevFacets = safeParseFacets(row.facets_json);
      const city = prevFacets.city || coords.city;
      const country = prevFacets.country || coords.country;
      const address = prevFacets.address || coords.address;
      const placeCategory = prevFacets.placeCategory || coords.placeCategory;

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
            ...(address ? { address } : {}),
            ...(placeCategory ? { placeCategory } : {}),
          },
        },
        {
          source: "sync",
          sourceSystem: coords.source === "timeline" ? "timeline" : "nominatim",
        }
      );
      updatedIds.push(row.id);
      if (coords.source === "timeline") timelineResolved++;
      else nominatimResolved++;
    }

    if (usedNominatim && delayMs > 0 && i < batch.length - 1) {
      await new Promise((r) => setTimeout(r, delayMs));
    }
  }

  if (updatedIds.length > 0) {
    refreshOwnerCollectionCounts(dbConn, ownerId);
  }

  return {
    checked: batch.length,
    geocoded: updatedIds.length,
    timelineResolved,
    nominatimResolved,
    remaining: Math.max(0, candidates.length - updatedIds.length),
    updatedIds,
  };
}
