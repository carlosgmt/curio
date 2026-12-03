import Database from "better-sqlite3";
import { existsSync } from "fs";
import { updateItem } from "@/lib/v2/items/service";

export interface ScroogeSoftwareSubscription {
  merchant: string;
  amountCents: number;
  currency: string;
  cadence: "monthly" | "annual" | "one_time";
  lastChargedAt?: string | null;
  nextRenewalDate?: string | null;
}

function normalizeName(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function addDaysIso(isoDate: string, days: number): string {
  const d = new Date(isoDate);
  if (Number.isNaN(d.getTime())) return isoDate;
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/**
 * Reads recurring software subscriptions from Scrooge SQLite strictly read-only.
 * Never creates or writes to Scrooge's database; returns [] cleanly if absent.
 */
export function readScroogeSoftwareSubscriptions(
  scroogeDbPath: string
): ScroogeSoftwareSubscription[] {
  if (!scroogeDbPath || !existsSync(scroogeDbPath)) return [];

  let roDb: Database.Database | null = null;
  try {
    roDb = new Database(scroogeDbPath, { readonly: true, fileMustExist: true });
    const tables = roDb
      .prepare(`SELECT name FROM sqlite_master WHERE type = 'table'`)
      .all() as Array<{ name: string }>;
    const tableNames = new Set(tables.map((t) => t.name.toLowerCase()));

    if (tableNames.has("recurring_expenses")) {
      const cols = (roDb.pragma("table_info(recurring_expenses)") as Array<{ name: string }>).map((c) =>
        c.name.toLowerCase()
      );
      const merchantCol = cols.includes("merchant")
        ? "merchant"
        : cols.includes("name")
        ? "name"
        : cols.includes("description")
        ? "description"
        : null;
      if (!merchantCol) return [];

      const rows = roDb.prepare(`SELECT * FROM recurring_expenses`).all() as Array<Record<string, unknown>>;
      return rows
        .map((r): ScroogeSoftwareSubscription | null => {
          const merchant = String(r[merchantCol] ?? "").trim();
          if (!merchant) return null;
          const freqRaw = String(r.cadence ?? r.frequency ?? r.interval ?? "monthly").toLowerCase();
          const cadence: ScroogeSoftwareSubscription["cadence"] = freqRaw.includes("year") || freqRaw.includes("annual")
            ? "annual"
            : freqRaw.includes("one")
            ? "one_time"
            : "monthly";
          const rawAmount = Number(r.amount_cents ?? r.amountCents ?? r.amount ?? 0);
          const amountCents = r.amount_cents !== undefined || r.amountCents !== undefined
            ? Math.round(Math.abs(rawAmount))
            : Math.round(Math.abs(rawAmount) * 100);
          const lastChargedAt = typeof r.last_date === "string"
            ? r.last_date
            : typeof r.last_charged_at === "string"
            ? r.last_charged_at
            : null;
          const nextRenewal = typeof r.next_date === "string"
            ? r.next_date
            : lastChargedAt
            ? addDaysIso(lastChargedAt, cadence === "annual" ? 365 : 30)
            : null;
          return {
            merchant,
            amountCents,
            currency: String(r.currency ?? "CHF").toUpperCase(),
            cadence,
            lastChargedAt,
            nextRenewalDate: nextRenewal,
          };
        })
        .filter((x): x is ScroogeSoftwareSubscription => Boolean(x));
    }
    return [];
  } catch {
    return [];
  } finally {
    try {
      roDb?.close();
    } catch {}
  }
}

export function applyScroogeSubscriptionsToSoftwareItems(
  db: Database.Database,
  ownerId: string,
  subscriptions: ScroogeSoftwareSubscription[]
): { matchedCount: number; updatedIds: string[] } {
  if (subscriptions.length === 0) return { matchedCount: 0, updatedIds: [] };

  const softwareItems = db
    .prepare(
      `SELECT id, title, brand_or_creator FROM items WHERE owner_id = ? AND kind = 'software'`
    )
    .all(ownerId) as Array<{ id: string; title: string; brand_or_creator: string | null }>;

  const updatedIds: string[] = [];
  for (const item of softwareItems) {
    const titleNorm = normalizeName(item.title);
    const devNorm = normalizeName(item.brand_or_creator || "");
    const match = subscriptions.find((s) => {
      const m = normalizeName(s.merchant);
      return (
        m.length >= 3 &&
        (titleNorm === m ||
          titleNorm.includes(m) ||
          m.includes(titleNorm) ||
          (devNorm.length >= 3 && (devNorm.includes(m) || m.includes(devNorm))))
      );
    });
    if (!match) continue;

    updateItem(
      db,
      item.id,
      ownerId,
      {
        facetsPatch: {
          billingCycle: match.cadence,
          pricingModel: "subscription",
        },
        privateStatePatch: {
          ...(match.nextRenewalDate ? { renewalDate: match.nextRenewalDate } : {}),
        },
      },
      { source: "sync", sourceSystem: "scrooge" }
    );
    updatedIds.push(item.id);
  }

  return { matchedCount: updatedIds.length, updatedIds };
}
