import { describe, expect, test } from "bun:test";
import Database from "better-sqlite3";
import { applyV2Schema } from "@/db/v2/ddl";
import { seedV2Defaults } from "@/db/v2/seeds";
import { handleCreateCellarWine } from "./cellar";
import { handleShareCellarWine } from "./cellarShare";

function setupMemoryDb(): { db: Database.Database; userId: string } {
  const db = new Database(":memory:");
  applyV2Schema(db, { isMemory: true });
  seedV2Defaults(db);
  const userId = "user-share-test";
  db.prepare(
    `INSERT INTO users (id, email, username, display_name, is_admin) VALUES (?, ?, ?, ?, ?)`,
  ).run(userId, "share@test.local", "sharetest", "Share Test", 1);
  return { db, userId };
}

describe("handleShareCellarWine", () => {
  test("enforces home tier, validates wine ownership, and proxies mint-home", async () => {
    const { db, userId } = setupMemoryDb();
    try {
      const created = handleCreateCellarWine(db, userId, {
        title: "Vega Sicilia Unico 2012",
        winery: "Vega Sicilia",
        vintage: 2012,
        bottleQty: 2,
      });
      expect(created.status).toBe(201);
      const wineId = String((created.body as any).wine.id);

      const missing = await handleShareCellarWine(db, userId, "no-such-wine", { tier: "home" });
      expect(missing.status).toBe(404);

      for (const tier of ["public", "gated"]) {
        const forbidden = await handleShareCellarWine(db, userId, wineId, { tier, ttl_days: 30 });
        expect(forbidden.status).toBe(403);
      }

      const calls: Array<{ url: string; auth: string | null; body: unknown }> = [];
      const okRes = await handleShareCellarWine(
        db,
        userId,
        wineId,
        { tier: "home", ttl_days: null },
        {
          token: "tok-cellar-test",
          mintUrl: "http://host.docker.internal:8768/internal/shares/mint-home",
          fetchFn: (async (url: string | URL | Request, init?: RequestInit) => {
            const hdrs = new Headers(init?.headers);
            calls.push({
              url: String(url),
              auth: hdrs.get("X-Share-Internal-Auth"),
              body: JSON.parse(String(init?.body || "{}")),
            });
            return Response.json({
              ok: true,
              id: "sh_cellar",
              url: "https://data.carlosgmt.com/s/sh_cellar",
              tier: "home",
            });
          }) as typeof fetch,
        },
      );

      expect(okRes.status).toBe(200);
      expect((okRes.body as any).url).toBe("https://data.carlosgmt.com/s/sh_cellar");
      expect(calls[0]).toEqual({
        url: "http://host.docker.internal:8768/internal/shares/mint-home",
        auth: "tok-cellar-test",
        body: { app: "cellar", ref: wineId, tier: "home", ttl_days: null },
      });
    } finally {
      db.close();
    }
  });
});
