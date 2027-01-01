"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Compass,
  ExternalLink,
  MapPin,
  Minus,
  Plus,
  Crosshair,
  ChevronDown,
  ChevronUp,
  LocateFixed,
} from "lucide-react";
import type { CardData } from "@/components/cards/PolymorphicCard";
import {
  getSurroundingTiles,
  latLonToTile,
  parseCoordinates,
  tileToLatLon,
} from "@/lib/geo/slippyMap";
import {
  clusterProjectedMarkers,
  computeCityBuckets,
  extractPlaceCity,
} from "@/lib/geo/mapClusters";

export interface PlaceCoordinate {
  lat: number;
  lng: number;
}

function isValidCoordinate(lat: unknown, lng: unknown): PlaceCoordinate | null {
  const numLat = typeof lat === "string" ? Number(lat) : lat;
  const numLng = typeof lng === "string" ? Number(lng) : lng;
  if (
    typeof numLat !== "number" ||
    typeof numLng !== "number" ||
    !Number.isFinite(numLat) ||
    !Number.isFinite(numLng)
  ) {
    return null;
  }
  if (numLat < -90 || numLat > 90 || numLng < -180 || numLng > 180) {
    return null;
  }
  if (numLat === 0 && numLng === 0) {
    return null;
  }
  return { lat: numLat, lng: numLng };
}

function tryObjectCoords(candidate: unknown): PlaceCoordinate | null {
  if (!candidate || typeof candidate !== "object") return null;
  const rec = candidate as Record<string, unknown>;
  const direct =
    isValidCoordinate(rec.lat, rec.lng) ||
    isValidCoordinate(rec.lat, rec.lon) ||
    isValidCoordinate(rec.latitude, rec.longitude);
  if (direct) return direct;

  if (rec.coordinates) {
    const nested = tryObjectCoords(rec.coordinates);
    if (nested) return nested;
    const parsed = parseCoordinates(rec.coordinates);
    if (parsed) {
      const checked = isValidCoordinate(parsed.latitude, parsed.longitude);
      if (checked) return checked;
    }
  }
  return null;
}

/**
 * Extracts validated geographic coordinates from a Curio CardData record.
 */
export function extractPlaceCoordinates(item: CardData): PlaceCoordinate | null {
  const custom = (item.save.userCustomValues as Record<string, unknown> | null) || null;
  const structured = (item.entity?.coreStructuredData as Record<string, unknown> | null) || null;
  const ext = (item.entity?.extendedAttributes as Record<string, unknown> | null) || null;
  const ig = (ext?.instagram as Record<string, unknown> | null) || null;

  const candidates: unknown[] = [
    custom,
    structured,
    ext,
    ext?.location,
    ig?.location,
  ];

  for (const c of candidates) {
    const found = tryObjectCoords(c);
    if (found) return found;
  }

  return null;
}

function computeInitialViewport(
  mapped: Array<{ card: CardData; coords: PlaceCoordinate }>,
  width: number,
  height: number
): { lat: number; lng: number; zoom: number } {
  if (mapped.length === 0) {
    return { lat: 37.1773, lng: -3.5986, zoom: 5 };
  }
  if (mapped.length === 1) {
    return { lat: mapped[0].coords.lat, lng: mapped[0].coords.lng, zoom: 13 };
  }

  let minLat = Infinity;
  let maxLat = -Infinity;
  let minLng = Infinity;
  let maxLng = -Infinity;

  for (const m of mapped) {
    if (m.coords.lat < minLat) minLat = m.coords.lat;
    if (m.coords.lat > maxLat) maxLat = m.coords.lat;
    if (m.coords.lng < minLng) minLng = m.coords.lng;
    if (m.coords.lng > maxLng) maxLng = m.coords.lng;
  }

  const centerLat = (minLat + maxLat) / 2;
  const centerLng = (minLng + maxLng) / 2;

  const padW = Math.max(240, width - 96);
  const padH = Math.max(200, height - 112);

  for (let z = 14; z >= 2; z--) {
    const nw = latLonToTile(maxLat, minLng, z);
    const se = latLonToTile(minLat, maxLng, z);
    const spanX = Math.abs(se.exactX - nw.exactX) * 256;
    const spanY = Math.abs(se.exactY - nw.exactY) * 256;
    if (spanX <= padW && spanY <= padH) {
      return { lat: centerLat, lng: centerLng, zoom: z };
    }
  }

  return { lat: centerLat, lng: centerLng, zoom: 2 };
}

function resolvePlaceSubtitle(card: CardData): string {
  const s = (card.entity?.coreStructuredData as Record<string, any> | null) || {};
  const ext = (card.entity?.extendedAttributes as Record<string, any> | null) || {};
  const parts = [
    s.neighborhood || ext.neighborhood,
    s.city || ext.city,
    s.category || s.cuisine || card.entity?.brandOrCreator,
  ]
    .map((p) => (typeof p === "string" ? p.trim() : ""))
    .filter(Boolean);
  return parts.join(" · ");
}

function buildMapsHref(card: CardData, coords: PlaceCoordinate): string {
  const title = card.save.privateTitle || card.entity?.title || "";
  const query = title ? `${title} @ ${coords.lat},${coords.lng}` : `${coords.lat},${coords.lng}`;
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;
}

export interface PlacesMapLayoutProps {
  items: CardData[];
  focusItemId?: string | null;
  onOpenObject?: (card: CardData) => void;
}

export function PlacesMapLayout({
  items,
  focusItemId,
  onOpenObject,
}: PlacesMapLayoutProps) {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const focusedPinRef = useRef<string | null>(null);
  const [stageSize, setStageSize] = useState({ width: 960, height: 560 });
  const [isDark, setIsDark] = useState(false);

  const { mapped, unmapped } = useMemo(() => {
    const withCoords: Array<{ card: CardData; coords: PlaceCoordinate }> = [];
    const withoutCoords: CardData[] = [];
    for (const card of items) {
      const coords = extractPlaceCoordinates(card);
      if (coords) {
        withCoords.push({ card, coords });
      } else {
        withoutCoords.push(card);
      }
    }
    return { mapped: withCoords, unmapped: withoutCoords };
  }, [items]);

  const [activeCity, setActiveCity] = useState<string | null>(null);
  const cityBuckets = useMemo(() => computeCityBuckets(mapped), [mapped]);

  const visibleMapped = useMemo(() => {
    if (!activeCity) return mapped;
    const target = activeCity.toLowerCase();
    return mapped.filter((m) => extractPlaceCity(m.card)?.toLowerCase() === target);
  }, [mapped, activeCity]);

  const initialView = useMemo(
    () => computeInitialViewport(visibleMapped, stageSize.width, stageSize.height),
    [visibleMapped, stageSize.width, stageSize.height]
  );

  const [viewport, setViewport] = useState<{ lat: number; lng: number; zoom: number }>(initialView);
  const [selectedSaveId, setSelectedSaveId] = useState<string | null>(
    visibleMapped[0]?.card.save.id || null
  );
  const [showUnmapped, setShowUnmapped] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [userCoords, setUserCoords] = useState<PlaceCoordinate | null>(null);
  const [hasGeoSupport, setHasGeoSupport] = useState(false);

  useEffect(() => {
    setHasGeoSupport(typeof navigator !== "undefined" && "geolocation" in navigator);
  }, []);

  const dragOriginRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    startLat: number;
    startLng: number;
    zoom: number;
    moved: boolean;
  } | null>(null);

  useEffect(() => {
    const root = document.documentElement;
    const sync = () => setIsDark(root.classList.contains("dark"));
    sync();
    const observer = new MutationObserver(sync);
    observer.observe(root, { attributes: true, attributeFilter: ["class"] });
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const el = stageRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const w = Math.round(entry.contentRect.width);
        const h = Math.round(entry.contentRect.height);
        if (w > 0 && h > 0) {
          setStageSize({ width: w, height: h });
        }
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Re-fit bounds when visible mapped set or active city changes
  const mappedSignature = useMemo(
    () => `${activeCity || "ALL"}::${visibleMapped.map((m) => m.card.save.id).join(",")}`,
    [activeCity, visibleMapped]
  );
  useEffect(() => {
    setViewport(computeInitialViewport(visibleMapped, stageSize.width, stageSize.height));
    setSelectedSaveId((cur) =>
      cur && visibleMapped.some((m) => m.card.save.id === cur)
        ? cur
        : visibleMapped[0]?.card.save.id || null
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mappedSignature]);

  // Auto-focus target place pin when arriving via /?board=places&view=map&item=<id>
  useEffect(() => {
    if (mapped.length === 0) return;
    const urlItem =
      focusItemId ||
      (typeof window !== "undefined"
        ? new URLSearchParams(window.location.search).get("item")?.trim() || null
        : null);
    if (!urlItem || focusedPinRef.current === urlItem) return;
    const hit = mapped.find(
      (m) => m.card.save.id === urlItem || m.card.entity?.id === urlItem
    );
    if (!hit) return;
    focusedPinRef.current = urlItem;
    setActiveCity(null);
    setSelectedSaveId(hit.card.save.id);
    setViewport({ lat: hit.coords.lat, lng: hit.coords.lng, zoom: 14 });
  }, [mapped, focusItemId]);

  const centerTile = useMemo(
    () => latLonToTile(viewport.lat, viewport.lng, viewport.zoom),
    [viewport.lat, viewport.lng, viewport.zoom]
  );

  const tiles = useMemo(
    () =>
      getSurroundingTiles(
        viewport.lat,
        viewport.lng,
        viewport.zoom,
        stageSize.width + 128,
        stageSize.height + 128
      ),
    [viewport.lat, viewport.lng, viewport.zoom, stageSize.width, stageSize.height]
  );

  const projectedMarkers = useMemo(() => {
    return visibleMapped.map((entry) => {
      const t = latLonToTile(entry.coords.lat, entry.coords.lng, viewport.zoom);
      const dx = (t.exactX - centerTile.exactX) * 256;
      const dy = (t.exactY - centerTile.exactY) * 256;
      return {
        ...entry,
        dx,
        dy,
      };
    });
  }, [visibleMapped, viewport.zoom, centerTile.exactX, centerTile.exactY]);

  const clusteredNodes = useMemo(
    () => clusterProjectedMarkers(projectedMarkers, viewport.zoom),
    [projectedMarkers, viewport.zoom]
  );

  const userProjected = useMemo(() => {
    if (!userCoords) return null;
    const t = latLonToTile(userCoords.lat, userCoords.lng, viewport.zoom);
    return {
      dx: (t.exactX - centerTile.exactX) * 256,
      dy: (t.exactY - centerTile.exactY) * 256,
    };
  }, [userCoords, viewport.zoom, centerTile.exactX, centerTile.exactY]);

  const selectedEntry = useMemo(
    () => visibleMapped.find((m) => m.card.save.id === selectedSaveId) || null,
    [visibleMapped, selectedSaveId]
  );

  const handleFitAll = useCallback(() => {
    setViewport(computeInitialViewport(visibleMapped, stageSize.width, stageSize.height));
  }, [visibleMapped, stageSize.width, stageSize.height]);

  const handleNearMe = useCallback(() => {
    if (typeof navigator === "undefined" || !navigator.geolocation) return;
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const next = { lat: pos.coords.latitude, lng: pos.coords.longitude };
        setUserCoords(next);
        setViewport({ lat: next.lat, lng: next.lng, zoom: 14 });
      },
      () => {
        // Ignore denied or unavailable geolocation
      },
      { enableHighAccuracy: false, timeout: 6000 }
    );
  }, []);

  const handleZoomDelta = useCallback((delta: number) => {
    setViewport((prev) => ({
      ...prev,
      zoom: Math.max(2, Math.min(17, prev.zoom + delta)),
    }));
  }, []);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest("button, a")) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    dragOriginRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      startLat: viewport.lat,
      startLng: viewport.lng,
      zoom: viewport.zoom,
      moved: false,
    };
    setIsDragging(true);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragOriginRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    const dx = e.clientX - drag.startX;
    const dy = e.clientY - drag.startY;
    if (Math.abs(dx) > 2 || Math.abs(dy) > 2) {
      drag.moved = true;
    }
    const startTile = latLonToTile(drag.startLat, drag.startLng, drag.zoom);
    const next = tileToLatLon(
      startTile.exactX - dx / 256,
      startTile.exactY - dy / 256,
      drag.zoom
    );
    setViewport((prev) => ({
      ...prev,
      lat: next.lat,
      lng: next.lon,
    }));
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragOriginRef.current;
    if (drag && drag.pointerId === e.pointerId) {
      try {
        e.currentTarget.releasePointerCapture(e.pointerId);
      } catch {
        // Ignore if capture was already released
      }
      dragOriginRef.current = null;
      setIsDragging(false);
    }
  };

  return (
    <div data-testid="places-map-layout" className="space-y-3">
      {/* City / Region Quick-Jump Strip */}
      {cityBuckets.length >= 2 && (
        <div
          data-testid="places-city-chips"
          className="flex items-center gap-1.5 overflow-x-auto scrollbar-none pb-0.5"
        >
          <button
            type="button"
            onClick={() => setActiveCity(null)}
            className={`inline-flex items-baseline gap-1.5 px-3 py-1 rounded-full text-xs font-mono border transition-colors cursor-pointer shrink-0 ${
              activeCity === null
                ? "bg-[var(--brand)] text-[var(--brand-foreground)] border-[var(--brand)]"
                : "bg-card border-border text-muted-foreground hover:text-foreground"
            }`}
          >
            <span>All Cities</span>
            <span className="text-xs tabular-nums opacity-80">{mapped.length}</span>
          </button>
          {cityBuckets.map((bucket) => {
            const active = activeCity?.toLowerCase() === bucket.city.toLowerCase();
            return (
              <button
                key={bucket.city}
                type="button"
                onClick={() => setActiveCity(active ? null : bucket.city)}
                className={`inline-flex items-baseline gap-1.5 px-3 py-1 rounded-[14px] text-xs font-mono transition-colors cursor-pointer shrink-0 ${
                  active
                    ? "bg-[var(--brand)] text-[var(--brand-foreground)]"
                    : "bg-secondary text-muted-foreground hover:text-foreground"
                }`}
              >
                <span>{bucket.city}</span>
                <span className="text-xs tabular-nums opacity-80">{bucket.count}</span>
              </button>
            );
          })}
        </div>
      )}

      <div
        ref={stageRef}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        className={`relative w-full h-[500px] sm:h-[580px] rounded-2xl overflow-hidden border border-[var(--gallery-hairline)] bg-secondary select-none touch-none ${
          isDragging ? "cursor-grabbing" : "cursor-grab"
        }`}
      >
        {/* Slippy Raster Tile Layer */}
        <div className="absolute inset-0 pointer-events-none overflow-hidden">
          {tiles.map((tile) => (
            <img
              key={tile.key}
              src={isDark ? tile.darkUrl : tile.url}
              alt=""
              draggable={false}
              decoding="async"
              className="absolute pointer-events-none max-w-none"
              style={{
                width: 256,
                height: 256,
                left: `calc(50% + ${tile.offsetFromCenterX}px)`,
                top: `calc(50% + ${tile.offsetFromCenterY}px)`,
              }}
              onError={(e) => {
                const img = e.currentTarget;
                if (img.src !== tile.osmUrl) {
                  img.src = tile.osmUrl;
                }
              }}
            />
          ))}
        </div>

        {/* Top-Left Summary Pill */}
        <div className="absolute top-3 left-3 z-20 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[14px] bg-card border border-border text-xs font-mono tabular-nums text-foreground">
          <Compass className="w-3.5 h-3.5 text-[var(--brand)]" aria-hidden="true" />
          <span>
            {visibleMapped.length} of {items.length} places mapped
          </span>
        </div>

        {/* Top-Right Map Controls */}
        <div className="absolute top-3 right-3 z-20 flex flex-col gap-1.5">
          <div className="flex flex-col rounded-xl bg-card border border-border overflow-hidden">
            <button
              type="button"
              onClick={() => handleZoomDelta(1)}
              aria-label="Zoom in"
              title="Zoom in"
              className="p-2 text-foreground hover:bg-secondary transition-colors cursor-pointer border-b border-border/70"
            >
              <Plus className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => handleZoomDelta(-1)}
              aria-label="Zoom out"
              title="Zoom out"
              className="p-2 text-foreground hover:bg-secondary transition-colors cursor-pointer"
            >
              <Minus className="w-4 h-4" />
            </button>
          </div>
          {visibleMapped.length > 0 && (
            <button
              type="button"
              onClick={handleFitAll}
              aria-label="Fit all mapped places"
              title="Fit all places"
              className="p-2 rounded-xl bg-card border border-border text-foreground hover:bg-secondary transition-colors cursor-pointer"
            >
              <Crosshair className="w-4 h-4" />
            </button>
          )}
          {hasGeoSupport && (
            <button
              type="button"
              data-testid="places-near-me-btn"
              onClick={handleNearMe}
              aria-label="Center map near me"
              title="Near Me"
              className="p-2 rounded-xl bg-card border border-border text-[var(--brand)] hover:bg-secondary transition-colors cursor-pointer"
            >
              <LocateFixed className="w-4 h-4" />
            </button>
          )}
        </div>

        {/* Optional Current Location Dot */}
        {userProjected && (
          <div
            aria-hidden="true"
            style={{
              left: `calc(50% + ${Math.round(userProjected.dx)}px)`,
              top: `calc(50% + ${Math.round(userProjected.dy)}px)`,
            }}
            className="absolute -translate-x-1/2 -translate-y-1/2 z-20 pointer-events-none"
          >
            <span className="block w-3.5 h-3.5 rounded-full bg-[var(--brand)] border-2 border-card" />
          </div>
        )}

        {/* Interactive Place Pins & Clusters */}
        {clusteredNodes.map((node) => {
          if (node.kind === "cluster") {
            return (
              <button
                key={node.id}
                type="button"
                data-testid="map-cluster-pin"
                onClick={() =>
                  setViewport((prev) => ({
                    lat: node.centerLat,
                    lng: node.centerLng,
                    zoom: Math.min(16, prev.zoom + 2),
                  }))
                }
                aria-label={`Zoom into ${node.count} places`}
                style={{
                  left: `calc(50% + ${Math.round(node.dx)}px)`,
                  top: `calc(50% + ${Math.round(node.dy)}px)`,
                }}
                className="absolute -translate-x-1/2 -translate-y-1/2 z-20 w-8 h-8 rounded-full bg-[var(--brand)] text-[var(--brand-foreground)] border-2 border-card text-xs font-mono tabular-nums font-medium flex items-center justify-center hover:scale-110 transition-transform cursor-pointer"
              >
                {node.count}
              </button>
            );
          }

          const { card, coords } = node.item;
          const isSelected = card.save.id === selectedSaveId;
          const title = card.save.privateTitle || card.entity?.title || "Saved Place";
          return (
            <button
              key={card.save.id}
              type="button"
              data-testid={`map-pin-${card.save.id}`}
              onClick={() => {
                setSelectedSaveId(card.save.id);
                setViewport((prev) => ({
                  ...prev,
                  lat: coords.lat,
                  lng: coords.lng,
                }));
              }}
              aria-label={title}
              style={{
                left: `calc(50% + ${Math.round(node.dx)}px)`,
                top: `calc(50% + ${Math.round(node.dy)}px)`,
              }}
              className={`absolute -translate-x-1/2 -translate-y-full cursor-pointer transition-transform duration-150 ${
                isSelected ? "z-30 scale-115" : "z-10 hover:z-20 hover:scale-110"
              }`}
            >
              <span className="flex flex-col items-center">
                {isSelected && (
                  <span className="mb-1 px-2 py-0.5 rounded-[10px] bg-card border border-border text-xs font-medium text-foreground max-w-[180px] truncate whitespace-nowrap">
                    {title}
                  </span>
                )}
                <span
                  className={`w-7 h-7 rounded-full flex items-center justify-center border-2 border-card transition-colors ${
                    isSelected
                      ? "bg-[var(--brand)] text-[var(--brand-foreground)]"
                      : "bg-card text-[var(--brand)] hover:bg-[var(--brand)] hover:text-[var(--brand-foreground)]"
                  }`}
                >
                  <MapPin className="w-3.5 h-3.5" aria-hidden="true" />
                </span>
              </span>
            </button>
          );
        })}

        {/* Empty Geocoded Overlay */}
        {mapped.length === 0 && (
          <div className="absolute inset-0 z-10 flex items-center justify-center p-6 pointer-events-none">
            <div className="pointer-events-auto max-w-sm text-center px-5 py-4 rounded-2xl bg-card border border-border space-y-1.5">
              <p className="font-serif-editorial text-lg font-medium text-foreground">
                No coordinates archived yet
              </p>
              <p className="text-xs text-muted-foreground">
                Places with saved latitude/longitude appear on the map automatically. Inspect any place below to inspect or add details.
              </p>
            </div>
          </div>
        )}

        {/* Selected Place Editorial Card */}
        {selectedEntry && (
          <div
            data-testid="places-map-selected-card"
            className="absolute bottom-3 left-3 right-3 sm:right-auto sm:w-[380px] z-30 rounded-xl bg-card border border-border p-3 flex items-center gap-3"
          >
            {selectedEntry.card.entity?.heroImageUrl && (
              <img
                src={selectedEntry.card.entity.heroImageUrl}
                alt={selectedEntry.card.save.privateTitle || selectedEntry.card.entity.title}
                className="w-16 h-16 rounded-lg object-cover shrink-0 border border-border"
              />
            )}
            <div className="min-w-0 flex-1">
              <h4 className="font-serif-editorial text-base font-medium text-foreground truncate">
                {selectedEntry.card.save.privateTitle ||
                  selectedEntry.card.entity?.title ||
                  "Saved Place"}
              </h4>
              {resolvePlaceSubtitle(selectedEntry.card) && (
                <p className="text-xs text-muted-foreground truncate mt-0.5">
                  {resolvePlaceSubtitle(selectedEntry.card)}
                </p>
              )}
              <div className="flex items-center gap-2 mt-2">
                {onOpenObject && (
                  <button
                    type="button"
                    onClick={() => onOpenObject(selectedEntry.card)}
                    className="px-2.5 py-1 rounded-[10px] text-xs font-mono bg-[var(--brand)] text-[var(--brand-foreground)] hover:opacity-90 transition-opacity cursor-pointer"
                  >
                    Inspect
                  </button>
                )}
                <a
                  href={buildMapsHref(selectedEntry.card, selectedEntry.coords)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-[10px] text-xs font-mono bg-secondary text-muted-foreground hover:text-foreground transition-colors"
                >
                  <span>Open in Maps</span>
                  <ExternalLink className="w-3 h-3" aria-hidden="true" />
                </a>
              </div>
            </div>
          </div>
        )}

        {/* Tile Attribution */}
        <div className="hidden sm:block absolute bottom-2 right-3 z-20 pointer-events-none">
          <span className="text-xs font-mono text-muted-foreground/80 bg-card px-1.5 py-0.5 rounded">
            © CARTO · © OpenStreetMap
          </span>
        </div>
      </div>

      {/* Collapsible Strip for Places Without Coordinates */}
      {unmapped.length > 0 && (
        <div className="border-t border-border pt-3">
          <button
            type="button"
            onClick={() => setShowUnmapped((v) => !v)}
            className="inline-flex items-center gap-1.5 text-xs font-mono text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
          >
            {showUnmapped ? (
              <ChevronUp className="w-3.5 h-3.5" aria-hidden="true" />
            ) : (
              <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
            )}
            <span>Unmapped places ({unmapped.length})</span>
          </button>

          {showUnmapped && (
            <div className="mt-2.5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
              {unmapped.map((card) => {
                const title = card.save.privateTitle || card.entity?.title || "Saved Place";
                const sub = resolvePlaceSubtitle(card);
                return (
                  <button
                    key={card.save.id}
                    type="button"
                    onClick={() => onOpenObject?.(card)}
                    className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl border border-border bg-card hover:border-[var(--brand)]/50 text-left transition-colors cursor-pointer"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-medium text-foreground truncate">{title}</div>
                      {sub && (
                        <div className="text-xs text-muted-foreground truncate">{sub}</div>
                      )}
                    </div>
                    <MapPin className="w-3.5 h-3.5 text-muted-foreground shrink-0" aria-hidden="true" />
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
