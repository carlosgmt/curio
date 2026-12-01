import { describe, expect, it } from "bun:test";
import { matchesAutoRules } from "@/lib/lists/service";
import type { GlobalEntity, UserSave } from "@/db";

function makeRecord(opts: {
  typePath?: string | null;
  coreType?: string;
  autoTags?: string[];
  isPrivateMemo?: boolean;
}): { save: UserSave; entity: GlobalEntity } {
  return {
    save: {
      id: "save-1",
      userId: "user-1",
      entityId: "ent-1",
      customTypeId: null,
      typeId: null,
      typePath: opts.typePath ?? null,
      preferredSourceId: null,
      isPrivateMemo: opts.isPrivateMemo ?? false,
      wishlist: false,
      privateTitle: null,
      personalNotes: null,
      userCustomValues: {},
      candidateFallbacks: [],
      autoTags: opts.autoTags ?? [],
      hasConvertedPurchase: false,
      enrichmentStatus: "ENRICHED",
      visibility: "PRIVATE",
      privateEmbedding: null,
      createdAt: "2026-12-01T00:00:00Z",
    },
    entity: {
      id: "ent-1",
      parentEntityId: null,
      canonicalExternalId: null,
      identityFingerprint: null,
      brandOrCreator: null,
      typePath: opts.typePath ?? null,
      urlHash: "hash-1",
      entityKey: "key-1",
      canonicalUrl: "https://example.com",
      coreType: opts.coreType ?? "ARTICLE",
      title: "Sample",
      summary: null,
      heroImageUrl: null,
      coreStructuredData: {},
      extendedAttributes: {},
      ucpSkuId: null,
      priceCents: null,
      bestPriceCents: null,
      currency: "EUR",
      priceVerifiedAt: null,
      embedding: null,
      createdAt: "2026-12-01T00:00:00Z",
      updatedAt: "2026-12-01T00:00:00Z",
    },
  };
}

describe("matchesAutoRules", () => {
  it("matches OR typePathPrefixes and respects tagsInclude", () => {
    const rules = {
      tagsInclude: ["instagram"],
      typePathPrefixes: ["/product/garment", "/style"],
    };

    expect(
      matchesAutoRules(rules, makeRecord({ typePath: "/product/garment", autoTags: ["instagram"] }))
    ).toBe(true);
    expect(
      matchesAutoRules(rules, makeRecord({ typePath: "/style/outfit", autoTags: ["instagram"] }))
    ).toBe(true);
    expect(
      matchesAutoRules(rules, makeRecord({ typePath: "/product/garment", autoTags: [] }))
    ).toBe(false);
    expect(
      matchesAutoRules(rules, makeRecord({ typePath: "/product/watch", autoTags: ["instagram"] }))
    ).toBe(false);
  });

  it("enforces excludeTypePathPrefixes on broad category buckets", () => {
    const rules = {
      tagsInclude: ["instagram"],
      typePathPrefixes: ["/product"],
      excludeTypePathPrefixes: ["/product/watch", "/product/garment", "/product/art"],
    };

    expect(
      matchesAutoRules(rules, makeRecord({ typePath: "/product/electronics", autoTags: ["instagram"] }))
    ).toBe(true);
    expect(
      matchesAutoRules(rules, makeRecord({ typePath: "/product", autoTags: ["instagram"] }))
    ).toBe(true);
    expect(
      matchesAutoRules(rules, makeRecord({ typePath: "/product/watch", autoTags: ["instagram"] }))
    ).toBe(false);
    expect(
      matchesAutoRules(rules, makeRecord({ typePath: "/product/art/print", autoTags: ["instagram"] }))
    ).toBe(false);
  });

  it("matches PLACE coreType across /place, /place/*, and PLACE with null typePath", () => {
    const rules = { coreType: "PLACE" };

    expect(
      matchesAutoRules(rules, makeRecord({ typePath: "/place", coreType: "PLACE" }))
    ).toBe(true);
    expect(
      matchesAutoRules(rules, makeRecord({ typePath: "/place/restaurant", coreType: "PLACE" }))
    ).toBe(true);
    expect(
      matchesAutoRules(rules, makeRecord({ typePath: null, coreType: "PLACE" }))
    ).toBe(true);
    expect(
      matchesAutoRules(rules, makeRecord({ typePath: "/place/cafe", coreType: "INSTAGRAM_POST" }))
    ).toBe(true);
    expect(
      matchesAutoRules(rules, makeRecord({ typePath: "/product/watch", coreType: "PRODUCT" }))
    ).toBe(false);
  });
});
