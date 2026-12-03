"use client";

import React from "react";
import { AppWindow, Code2, CalendarClock } from "lucide-react";
import { CardFooterWaterfall } from "../CardFooterWaterfall";
import { DisambiguationBar } from "../DisambiguationBar";
import type { SilhouetteCardProps } from "./VinylDiscCard";

const MAX_PLATFORM_PILLS = 3;

export function SoftwareAppCard({
  save,
  entity,
  primarySource,
  creatorAffiliateTags,
  onSwapped,
}: SilhouetteCardProps) {
  const data = (typeof entity.coreStructuredData === "object" && entity.coreStructuredData) || {};
  const userVals = (typeof save.userCustomValues === "object" && save.userCustomValues) || {};

  const developer =
    (typeof data.developer === "string" && data.developer) || entity.brandOrCreator || null;
  const category = typeof data.category === "string" ? data.category : null;
  const licenseType = typeof data.licenseType === "string" ? data.licenseType : null;
  const pricingModel = typeof data.pricingModel === "string" ? data.pricingModel : null;
  const billingCycle = typeof data.billingCycle === "string" ? data.billingCycle : null;
  const renewalDate =
    typeof userVals.renewalDate === "string" && userVals.renewalDate ? userVals.renewalDate : null;
  const openSourceRepoUrl =
    typeof data.openSourceRepoUrl === "string" && data.openSourceRepoUrl.startsWith("http")
      ? data.openSourceRepoUrl
      : null;

  let platforms: string[] = [];
  if (Array.isArray(data.platforms) && data.platforms.length > 0) {
    platforms = data.platforms.map(String).filter(Boolean);
  } else if (typeof data.platform === "string" && data.platform.trim()) {
    platforms = [data.platform.trim()];
  }
  const visiblePlatforms = platforms.slice(0, MAX_PLATFORM_PILLS);
  const overflowPlatforms = Math.max(0, platforms.length - visiblePlatforms.length);

  const metaParts = [
    developer,
    category,
    licenseType || (pricingModel ? pricingModel.replace(/_/g, " ") : null),
    billingCycle && billingCycle !== "free" ? billingCycle.replace(/_/g, " ") : null,
  ].filter(Boolean);

  return (
    <div
      data-testid="software-app-card"
      className="curio-gallery-card group relative flex flex-col justify-between overflow-hidden"
    >
      <div className="p-4 flex flex-col gap-3">
        {/* Clean Header with App Icon Tile */}
        <div className="flex items-start gap-3.5">
          <div className="w-12 h-12 rounded-xl bg-[var(--well-surface)] border border-[var(--gallery-hairline)] overflow-hidden flex items-center justify-center shrink-0">
            {entity.heroImageUrl ? (
              <img
                src={entity.heroImageUrl}
                alt={entity.title}
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover"
              />
            ) : (
              <AppWindow className="w-5 h-5 text-[var(--brand)]" aria-hidden="true" />
            )}
          </div>

          <div className="min-w-0 flex-1">
            <h3 className="text-sm sm:text-[15px] font-medium text-foreground leading-snug line-clamp-1">
              {entity.title}
            </h3>
            {metaParts.length > 0 && (
              <p className="text-xs text-muted-foreground mt-0.5 truncate">
                {metaParts.join(" · ")}
              </p>
            )}
          </div>
        </div>

        {/* Description when available */}
        {entity.summary && (
          <p className="text-xs text-muted-foreground leading-relaxed line-clamp-2">
            {entity.summary}
          </p>
        )}

        {/* Platform Badges, Repo Link & Renewal */}
        {(visiblePlatforms.length > 0 || renewalDate || openSourceRepoUrl) && (
          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[var(--gallery-hairline)] text-xs">
            <div className="flex flex-wrap items-center gap-1">
              {visiblePlatforms.map((plat) => (
                <span
                  key={plat}
                  className="text-[11px] font-mono px-1.5 py-0.5 rounded bg-[var(--well-surface)] text-muted-foreground border border-[var(--gallery-hairline)]"
                >
                  {plat}
                </span>
              ))}
              {overflowPlatforms > 0 && (
                <span className="text-[11px] font-mono tabular-nums text-muted-foreground">
                  +{overflowPlatforms}
                </span>
              )}
            </div>

            <div className="flex items-center gap-2 ml-auto">
              {renewalDate && (
                <span
                  data-testid="software-renewal-date"
                  className="inline-flex items-center gap-1 text-[11px] font-mono tabular-nums text-muted-foreground"
                >
                  <CalendarClock className="w-3 h-3" aria-hidden="true" />
                  <span>{renewalDate}</span>
                </span>
              )}
              {openSourceRepoUrl && (
                <a
                  href={openSourceRepoUrl}
                  target="_blank"
                  rel="noreferrer"
                  onClick={(e) => e.stopPropagation()}
                  className="inline-flex items-center gap-1 text-[11px] font-mono text-[var(--brand)] hover:underline"
                >
                  <Code2 className="w-3 h-3" aria-hidden="true" />
                  <span>Source</span>
                </a>
              )}
            </div>
          </div>
        )}

        <DisambiguationBar
          saveId={save.id}
          candidates={save.candidateFallbacks || []}
          onSwapped={() => onSwapped?.(save)}
        />
      </div>

      <div className="curio-hover-footer">
        <CardFooterWaterfall
          entity={{
            ...entity,
            typePath: entity.typePath || "/product/software",
          }}
          primarySource={primarySource}
          creatorAffiliateTags={creatorAffiliateTags}
          customUtilityLabel={entity.canonicalUrl ? "Open App" : undefined}
          isWishlist={Boolean(save.wishlist)}
        />
      </div>
    </div>
  );
}
