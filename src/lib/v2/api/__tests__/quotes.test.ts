import { describe, expect, test } from "bun:test";
import Database from "better-sqlite3";
import { applyV2Schema } from "@/db/v2/ddl";
import { seedV2Defaults } from "@/db/v2/seeds";
import { createCollection, addItemToCollection } from "@/lib/v2/collections/service";
import { createItem, getItemDetails } from "@/lib/v2/items/service";
import {
  computeChildAge,
  handleV2CaptureQuote,
  handleV2NormalizeExistingMSaid,
  isMatildaSpeaker,
  resolveQuoteLocation,
} from "../quotes";
import { handleLegacyPatchV2Save } from "../saves";
import { toLegacyCardProjectionFromDetails } from "@/lib/v2/projection/legacyCard";
import { computeQuoteAgeLabel, isMatildaSpeakerClient } from "@/lib/quotes/format";

function setupMemoryDb(): { db: Database.Database; userId: string } {
  const db = new Database(":memory:");
  applyV2Schema(db, { isMemory: true });
  seedV2Defaults(db);
  const userId = "user-quotes-test";
  db.prepare(
    `INSERT INTO users (id, email, username, display_name, is_admin) VALUES (?, ?, ?, ?, ?)`
  ).run(userId, "carlos@test.local", "carlos", "Carlos", 1);
  return { db, userId };
}

describe("Curio v2 Matilda Quotes (M said)", () => {
  test("computes exact age from Matilda DOB 2024-06-03", () => {
    expect(computeChildAge("2026-10-20")).toEqual({ ageLabel: "2y 4m", ageMonths: 28 });
    expect(computeChildAge("2026-12-03")).toEqual({ ageLabel: "2y 6m", ageMonths: 30 });
    expect(computeChildAge("2026-12-22")).toEqual({ ageLabel: "2y 6m", ageMonths: 30 });
    expect(computeChildAge("2025-05-01")).toEqual({ ageLabel: "10m", ageMonths: 10 });
    expect(computeChildAge("2024-01-01")).toBeNull();
    expect(computeQuoteAgeLabel("2026-12-22")).toBe("2y 6m");
    expect(isMatildaSpeaker("Matilda")).toBe(true);
    expect(isMatildaSpeaker("m")).toBe(true);
    expect(isMatildaSpeaker("Elena")).toBe(false);
    expect(isMatildaSpeakerClient("matilda")).toBe(true);
  });

  test("maps home GPS coordinates strictly to 'Home · Zürich' without leaking street address", async () => {
    const res = await resolveQuoteLocation({
      lat: 47.34085,
      lng: 8.51942,
      fetchFn: (async () => {
        throw new Error("Should not hit Nominatim for home coords");
      }) as unknown as typeof fetch,
    });
    expect(res).toEqual({ locationLabel: "Home · Zürich", city: "Zürich" });
  });

  test("captures quote into PRIVATE M said board, projects to QuoteCard, and returns sanitized ack", () => {
    const { db, userId } = setupMemoryDb();
    try {
      const res = handleV2CaptureQuote(db, userId, {
        quoteText: "Papi, las nubes tienen pijama",
        context: "Looking out the window after bath",
        spokenAt: "2026-12-22",
        locationLabel: "Home · Zürich",
        city: "Zürich",
        audioUrl: "/curio/api/v1/media/quotes/quote-123.m4a",
        audioDurationSec: 6.4,
        capturedBy: "Carlos",
        captureChannel: "voice_pwa",
        language: "es",
      });

      expect(res.status).toBe(201);
      expect(res.body.sanitizedAck).toEqual({
        saved: true,
        id: res.body.entity_id,
        age_label: "2y 6m",
        city: "Zürich",
        board: "m-said",
      });
      // Ensure no raw GPS or street leaks into sanitizedAck
      expect(Object.keys(res.body.sanitizedAck).sort()).toEqual([
        "age_label",
        "board",
        "city",
        "id",
        "saved",
      ]);

      const col = db
        .prepare(`SELECT visibility FROM collections WHERE owner_id = ? AND slug = 'm-said'`)
        .get(userId) as { visibility: string };
      expect(col.visibility).toBe("PRIVATE");

      const details = getItemDetails(db, res.body.entity_id)!;
      expect(details.item.visibility).toBe("PRIVATE");
      expect(details.item.silhouette).toBe("landscape_label");
      expect(details.item.owner_scope).toBe("family");

      const card = toLegacyCardProjectionFromDetails(details);
      const custom = card.save.userCustomValues as Record<string, unknown>;
      expect(custom.text).toBe("Papi, las nubes tienen pijama");
      expect(custom.author).toBe("Matilda");
      expect(custom.date).toBe("2026-12-22");
      expect(custom.ageLabel).toBe("2y 6m");
      expect(custom.location).toBe("Home · Zürich");
      expect(custom.context).toBe("Looking out the window after bath");
      expect(custom.audioUrl).toBe("/curio/api/v1/media/quotes/quote-123.m4a");
      expect(custom.audioDurationSec).toBe(6.4);
      expect(custom.capturedBy).toBe("Carlos");
    } finally {
      db.close();
    }
  });

  test("saves PATCH edits back into note facets and recomputes age while preserving audioUrl", async () => {
    const { db, userId } = setupMemoryDb();
    try {
      const created = handleV2CaptureQuote(db, userId, {
        quoteText: "Initial quote",
        spokenAt: "2026-12-22",
        locationLabel: "Home · Zürich",
        audioUrl: "/curio/api/v1/media/quotes/audio-keep.m4a",
        audioDurationSec: 4.2,
        capturedBy: "Carlos",
        captureChannel: "voice_pwa",
      });

      const patchRes = await handleLegacyPatchV2Save(db, created.body.entity_id, userId, {
        privateTitle: "Edited quote",
        userCustomValues: {
          text: "Edited quote",
          author: "Matilda",
          date: "2026-10-20",
          location: "Parque Greencity",
          context: "Playing on the swings",
        },
      });
      expect(patchRes.status).toBe(200);

      const updated = getItemDetails(db, created.body.entity_id)!;
      const facets = JSON.parse(updated.item.facets_json) as Record<string, unknown>;
      expect(facets.quoteText).toBe("Edited quote");
      expect(facets.spokenAt).toBe("2026-10-20");
      expect(facets.ageLabel).toBe("2y 4m");
      expect(facets.ageMonths).toBe(28);
      expect(facets.locationLabel).toBe("Parque Greencity");
      expect(facets.context).toBe("Playing on the swings");
      expect(facets.audioUrl).toBe("/curio/api/v1/media/quotes/audio-keep.m4a");
      expect(facets.capturedBy).toBe("Carlos");
    } finally {
      db.close();
    }
  });

  test("normalizes legacy M said board to PRIVATE and parses dated/-M quote formats", () => {
    const { db, userId } = setupMemoryDb();
    try {
      const col = createCollection(db, userId, {
        title: "M said",
        slug: "m-said",
        visibility: "PUBLIC",
      });

      const q1 = createItem(db, {
        ownerId: userId,
        kind: "note",
        subtype: "quote",
        silhouette: "product_card",
        title: "Matilda 20261203: papi, cuando eras pequeñito a que jugabas tú?",
        visibility: "PUBLIC",
      });
      const q2 = createItem(db, {
        ownerId: userId,
        kind: "note",
        subtype: "quote",
        silhouette: "landscape_label",
        title: '"Oye, que cuchilada" -M',
        brandOrCreator: "M",
        visibility: "PUBLIC",
        facets: { quoteText: "Oye, que cuchilada" },
      });
      db.prepare(`UPDATE items SET created_at = '2026-10-20 17:04:54' WHERE id = ?`).run(q2.item.id);
      addItemToCollection(db, col.id, q1.item.id);
      addItemToCollection(db, col.id, q2.item.id);

      const norm = handleV2NormalizeExistingMSaid(db, userId);
      expect(norm.updatedCount).toBe(2);

      const colRow = db.prepare(`SELECT visibility FROM collections WHERE id = ?`).get(col.id) as {
        visibility: string;
      };
      expect(colRow.visibility).toBe("PRIVATE");

      const d1 = getItemDetails(db, q1.item.id)!;
      const f1 = JSON.parse(d1.item.facets_json) as Record<string, unknown>;
      expect(d1.item.silhouette).toBe("landscape_label");
      expect(d1.item.brand_or_creator).toBe("Matilda");
      expect(f1.quoteText).toBe("papi, cuando eras pequeñito a que jugabas tú?");
      expect(f1.spokenAt).toBe("2026-12-03");
      expect(f1.ageLabel).toBe("2y 6m");
      expect(f1.city).toBe("Zürich");

      const d2 = getItemDetails(db, q2.item.id)!;
      const f2 = JSON.parse(d2.item.facets_json) as Record<string, unknown>;
      expect(d2.item.brand_or_creator).toBe("Matilda");
      expect(f2.quoteText).toBe("Oye, que cuchilada");
      expect(f2.spokenAt).toBe("2026-10-20");
      expect(f2.ageLabel).toBe("2y 4m");
    } finally {
      db.close();
    }
  });

  test("omits audioUrl and audioDurationSec when capturing text-only quote", () => {
    const { db, userId } = setupMemoryDb();
    try {
      const res = handleV2CaptureQuote(db, userId, {
        quoteText: "Mamá, el cielo es azul de día",
        spokenAt: "2026-12-22",
        locationLabel: "Home · Zürich",
        city: "Zürich",
        capturedBy: "Carlos",
        captureChannel: "voice_pwa",
      });
      const details = getItemDetails(db, res.body.entity_id)!;
      const facets = JSON.parse(details.item.facets_json) as Record<string, unknown>;
      expect(facets.audioUrl).toBeUndefined();
      expect(facets.audioDurationSec).toBeUndefined();

      const card = toLegacyCardProjectionFromDetails(details);
      const custom = card.save.userCustomValues as Record<string, unknown>;
      expect(custom.audioUrl).toBeUndefined();
      expect(custom.audioDurationSec).toBeUndefined();
      expect(custom.text).toBe("Mamá, el cielo es azul de día");
    } finally {
      db.close();
    }
  });
});
