import type Database from "better-sqlite3";
import type {
  ConsumptionState,
  IngestionChannel,
  ItemKind,
  ItemStance,
  OwnerScope,
  PrivateState,
} from "@/db/v2/facets";
import { syncItemToFts } from "@/db/v2/ddl";
import {
  createItem,
  enqueueItemEmbedJob,
  getItemDetails,
  type V2ItemDetails,
} from "@/lib/v2/items/service";
import {
  normalizePublicUrl,
  resolveExistingItem,
  upsertCommerceOffer,
  upsertIdentifiers,
  upsertObservation,
} from "@/lib/v2/ingest/resolver";
import {
  createOrPromoteOwnedItemWithPurchaseHub,
  shouldPushOwnedItemToPurchaseHub,
  type PurchaseHubPushOptions,
} from "@/lib/v2/sync/purchaseHub";

export interface V2CaptureInput {
  ownerId: string;
  channel: IngestionChannel;
  sourceSystem?: string;
  externalId?: string | null;
  kind: ItemKind;
  subtype?: string | null;
  silhouette?: string;
  title: string;
  subtitle?: string | null;
  summary?: string | null;
  brandOrCreator?: string | null;
  model?: string | null;
  year?: number | null;
  primaryDomain?: string | null;
  domains?: string[];
  heroImageUrl?: string | null;
  sourceUrl?: string | null;
  canonicalUrl?: string | null;
  stance?: ItemStance;
  consumptionState?: ConsumptionState | null;
  ownerScope?: OwnerScope;
  pricePaidCents?: number | null;
  pricePaidCurrency?: string | null;
  acquiredAt?: string | null;
  warrantyUntil?: string | null;
  locationLabel?: string | null;
  personalNotes?: string | null;
  isEncrypted?: boolean;
  facets?: Record<string, unknown>;
  privateState?: PrivateState;
  tags?: string[];
  identifiers?: Array<{ namespace: string; value: string; confidence?: number }>;
  offers?: Array<{
    merchantName: string;
    offerUrl: string;
    priceCents?: number | null;
    currency?: string;
    inStock?: boolean;
    isPreferred?: boolean;
  }>;
  sourceState?: Record<string, unknown>;
  rawPayload?: Record<string, unknown>;
  purchaseHubOptions?: PurchaseHubPushOptions;
}

export interface V2CaptureResult {
  action: "created" | "attached_observation";
  details: V2ItemDetails;
  purchaseHubProductId: string | null;
  queuedPurchaseHubPush: boolean;
}

/**
 * Unified v2 ingestion pipeline across omnibox, chrome_extension, bookmarklet,
 * share_target, audio, and batch importers (bookmarks, keep, maps).
 */
export async function captureV2Item(
  db: Database.Database,
  input: V2CaptureInput
): Promise<V2CaptureResult> {
  const sourceSystem = input.sourceSystem ?? input.channel;
  const cleanCanonical = normalizePublicUrl(input.canonicalUrl ?? input.sourceUrl);
  const cleanSourceUrl = normalizePublicUrl(input.sourceUrl) ?? input.sourceUrl ?? null;

  // Never resolve against encrypted private memos; always isolate them cleanly
  if (!input.isEncrypted) {
    const existing = resolveExistingItem(db, input.ownerId, {
      sourceSystem,
      externalId: input.externalId,
      kind: input.kind,
      subtype: input.subtype,
      year: input.year,
      title: input.title,
      brandOrCreator: input.brandOrCreator,
      canonicalUrl: cleanCanonical,
      sourceUrl: cleanSourceUrl,
      identifiers: input.identifiers,
    });

    if (existing) {
      const obsId = db.transaction(() => {
        const id = upsertObservation(db, {
          ownerId: input.ownerId,
          itemId: existing.id,
          sourceSystem,
          ingestionChannel: input.channel,
          sourceRole: input.stance === "owned" ? "authoritative_ownership" : "reference_clip",
          externalId: input.externalId ?? null,
          sourceUrl: cleanSourceUrl,
          sourceState: input.sourceState ?? {},
          rawPayload: input.rawPayload ?? {},
        });

        const idents = [
          ...(input.identifiers ?? []),
          ...(cleanCanonical ? [{ namespace: "url_canonical", value: cleanCanonical, confidence: 1.0 }] : []),
        ];
        if (idents.length > 0) {
          upsertIdentifiers(db, {
            ownerId: input.ownerId,
            itemId: existing.id,
            observationId: id,
            identifiers: idents,
          });
        }

        for (const off of input.offers ?? []) {
          upsertCommerceOffer(db, {
            itemId: existing.id,
            merchantName: off.merchantName,
            offerUrl: off.offerUrl,
            priceCents: off.priceCents,
            currency: off.currency,
            inStock: off.inStock,
            isPreferred: off.isPreferred,
          });
        }

        if (input.personalNotes && !existing.personal_notes) {
          db.prepare(`UPDATE items SET personal_notes = ?, updated_at = datetime('now') WHERE id = ?`).run(
            input.personalNotes,
            existing.id
          );
        }

        syncItemToFts(db, existing.id);
        if (existing.is_encrypted === 0) {
          enqueueItemEmbedJob(db, existing.id);
        }
        return id;
      })();

      void obsId;
      return {
        action: "attached_observation",
        details: getItemDetails(db, existing.id)!,
        purchaseHubProductId: null,
        queuedPurchaseHubPush: false,
      };
    }
  }

  const baseInput = {
    ownerId: input.ownerId,
    kind: input.kind,
    subtype: input.subtype,
    silhouette: input.silhouette,
    title: input.title,
    subtitle: input.subtitle,
    summary: input.summary,
    brandOrCreator: input.brandOrCreator,
    model: input.model,
    year: input.year,
    primaryDomain: input.primaryDomain,
    domains: input.domains,
    heroImageUrl: input.heroImageUrl,
    canonicalUrl: input.isEncrypted ? null : cleanCanonical,
    stance: input.stance ?? "saved_ref",
    consumptionState: input.consumptionState,
    ownerScope: input.ownerScope,
    visibility: input.isEncrypted ? ("PRIVATE" as const) : ("PRIVATE" as const),
    isEncrypted: input.isEncrypted,
    locationLabel: input.locationLabel,
    pricePaidCents: input.stance === "owned" ? (input.pricePaidCents ?? null) : null,
    pricePaidCurrency: input.stance === "owned" ? (input.pricePaidCurrency ?? null) : null,
    acquiredAt: input.acquiredAt,
    warrantyUntil: input.warrantyUntil,
    personalNotes: input.personalNotes,
    facets: input.facets,
    privateState: input.privateState,
    tags: input.tags,
    observation: {
      sourceSystem,
      ingestionChannel: input.channel,
      sourceRole: (input.stance === "owned" ? "authoritative_ownership" : "manual_record") as
        | "authoritative_ownership"
        | "manual_record",
      externalId: input.externalId ?? undefined,
      sourceUrl: cleanSourceUrl,
      sourceState: input.sourceState,
      rawPayload: input.rawPayload,
    },
    identifiers: [
      ...(input.identifiers ?? []),
      ...(cleanCanonical && !input.isEncrypted
        ? [{ namespace: "url_canonical", value: cleanCanonical, confidence: 1.0 }]
        : []),
    ],
    offers: (input.offers ?? [])
      .filter((o) => normalizePublicUrl(o.offerUrl) !== null)
      .map((o) => ({
        merchantSlug: o.merchantName.toLowerCase().replace(/[^a-z0-9]+/g, "_"),
        merchantName: o.merchantName,
        offerUrl: normalizePublicUrl(o.offerUrl)!,
        priceCents: o.priceCents,
        currency: o.currency,
        inStock: o.inStock,
        isPreferred: o.isPreferred,
      })),
  };

  if (shouldPushOwnedItemToPurchaseHub({ kind: input.kind, stance: input.stance ?? "saved_ref" })) {
    const pushed = await createOrPromoteOwnedItemWithPurchaseHub(
      db,
      baseInput,
      input.purchaseHubOptions
    );
    return {
      action: "created",
      details: pushed.details,
      purchaseHubProductId: pushed.purchaseHubProductId,
      queuedPurchaseHubPush: pushed.queuedRetry,
    };
  }

  const created = createItem(db, baseInput);
  return {
    action: "created",
    details: created,
    purchaseHubProductId: null,
    queuedPurchaseHubPush: false,
  };
}
