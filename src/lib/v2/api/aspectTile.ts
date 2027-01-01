import type Database from "better-sqlite3";
import { hasV2Tables } from "@/db/v2/runtime";
import { isHardSealed, type V2ItemRow } from "@/db/v2/visibility";
import { resolvePrimaryCurioOwnerId } from "@/lib/v2/api/internalAuth";

export interface AspectTilePayload {
  schemaVersion: 1;
  appId: string;
  displayName: string;
  aspect: {
    seedHex: string;
    harmony: string;
  };
  widget: {
    enabled: boolean;
    mode: string;
    template: string;
    badge: string;
    mobilePill: string;
    headline: string;
    primaryMetric: string;
    compactMetric: string;
    compactWord: string;
    delta: string;
    deltaTone: "positive" | "neutral" | "negative";
    subtext: string;
    peek: string;
    sparkline: number[];
    items: Array<{ label: string; meta: string }>;
    media?: { paths: string[] };
    href: string;
    updatedAt: string;
    ttlSeconds: number;
  };
}

const KIND_LABELS: Record<string, string> = {
  wine: "Cellar",
  book: "Library",
  film: "Cinema",
  music: "Music",
  place: "Place",
  recipe: "Recipe",
  product: "Object",
  artwork: "Art",
  game: "Game",
  software: "Software",
  media_clip: "Clip",
  note: "Quote",
  garment: "Closet",
  outfit: "Outfit",
};

export function handleV2AspectTile(db: Database.Database): AspectTilePayload {
  const nowIso = new Date().toISOString();
  if (!hasV2Tables(db)) {
    return {
      schemaVersion: 1,
      appId: "curio",
      displayName: "Curio",
      aspect: { seedHex: "#C88E3E", harmony: "Analogous" },
      widget: {
        enabled: true,
        mode: "default",
        template: "editorial",
        badge: "Vault",
        mobilePill: "0",
        headline: "Curio Vault",
        primaryMetric: "0 items",
        compactMetric: "0",
        compactWord: "curated",
        delta: "0 this week",
        deltaTone: "neutral",
        subtext: "Personal cultural vault",
        peek: "Curio",
        sparkline: [0, 0, 0, 0, 0, 0, 0],
        items: [],
        href: "/curio",
        updatedAt: nowIso,
        ttlSeconds: 60,
      },
    };
  }

  const ownerId = resolvePrimaryCurioOwnerId(db);
  const ownerFilterSql = ownerId ? "AND owner_id = ?" : "";
  const ownerParams = ownerId ? [ownerId] : [];

  const rows = db
    .prepare(
      `SELECT id, kind, subtype, title, hero_image_url, created_at, archived_at, is_encrypted
       FROM items
       WHERE archived_at IS NULL
         AND is_encrypted = 0
         ${ownerFilterSql}
       ORDER BY created_at DESC`
    )
    .all(...ownerParams) as Array<
    Pick<
      V2ItemRow,
      | "id"
      | "kind"
      | "subtype"
      | "title"
      | "hero_image_url"
      | "created_at"
      | "archived_at"
      | "is_encrypted"
    >
  >;

  const safeRows = rows.filter((r) => !isHardSealed(r));

  let cellarCount = 0;
  let libraryCount = 0;
  let cinemaCount = 0;
  let placesCount = 0;
  let added7d = 0;

  const nowMs = Date.now();
  const dayMs = 86_400_000;
  const sparkBuckets = [0, 0, 0, 0, 0, 0, 0];

  for (const r of safeRows) {
    if (r.kind === "wine") cellarCount++;
    else if (r.kind === "book") libraryCount++;
    else if (r.kind === "film") cinemaCount++;
    else if (r.kind === "place") placesCount++;

    const createdMs = Date.parse(
      r.created_at.includes("T") ? r.created_at : `${r.created_at.replace(" ", "T")}Z`
    );
    if (Number.isFinite(createdMs)) {
      const ageDays = Math.floor((nowMs - createdMs) / dayMs);
      if (ageDays >= 0 && ageDays < 7) {
        added7d++;
        sparkBuckets[6 - ageDays] += 1;
      }
    }
  }

  // Prefer cultural/curated highlights over daily outfit wear-logs in the 4-row preview
  const highlightPool = safeRows.filter(
    (r) => r.kind !== "outfit" && r.kind !== "garment"
  );
  const previewRows = (highlightPool.length > 0 ? highlightPool : safeRows).slice(0, 4);
  const items = previewRows.map((r) => ({
    label: r.title.slice(0, 64),
    meta: KIND_LABELS[r.kind] ?? r.kind,
  }));

  const mediaPaths: string[] = [];
  for (const r of highlightPool) {
    if (mediaPaths.length >= 4) break;
    const url = (r.hero_image_url ?? "").trim();
    if (
      url.startsWith("/curio/api/v1/media/") &&
      !url.includes("..") &&
      !url.includes("\\")
    ) {
      mediaPaths.push(url);
    }
  }

  const totalItems = safeRows.length;

  return {
    schemaVersion: 1,
    appId: "curio",
    displayName: "Curio",
    aspect: {
      seedHex: "#C88E3E",
      harmony: "Analogous",
    },
    widget: {
      enabled: true,
      mode: "default",
      template: "editorial",
      badge: "Vault",
      mobilePill: String(totalItems),
      headline: `${cellarCount} wines · ${libraryCount} books · ${cinemaCount} films`,
      primaryMetric: `${totalItems.toLocaleString("en-US")} items`,
      compactMetric: String(totalItems),
      compactWord: "curated",
      delta: added7d > 0 ? `+${added7d} this week` : `${placesCount} places`,
      deltaTone: added7d > 0 ? "positive" : "neutral",
      subtext: `${placesCount} places · ${libraryCount} books · ${cellarCount} cellar`,
      peek: items[0]?.label ?? "Curio Vault",
      sparkline: sparkBuckets,
      items,
      ...(mediaPaths.length > 0 ? { media: { paths: mediaPaths } } : {}),
      href: "/curio",
      updatedAt: nowIso,
      ttlSeconds: 60,
    },
  };
}
