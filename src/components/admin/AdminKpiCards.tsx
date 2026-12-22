"use client";

import React from "react";
import { KpiTile, QuotaBar, Skeleton, StatusPill } from "@/aspect/react";
import type { CurioTelemetry } from "@/lib/system/telemetry";

interface AdminKpiCardsProps {
  telemetry: CurioTelemetry | null;
}

export function AdminKpiCards({ telemetry }: AdminKpiCardsProps) {
  if (!telemetry) {
    return (
      <div className="asp-kpi-strip" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))" }}>
        {Array.from({ length: 6 }).map((_, i) => (
          <Skeleton key={i} height={124} />
        ))}
      </div>
    );
  }

  const { counts, cache, storage, process: proc } = telemetry;
  const privateMemosCount = telemetry.archetypes?.PRIVATE_MEMO ?? 0;
  const publicSavesCount = cache.totalPublicSaves;
  const totalSavesCount = counts.userSaves;
  const savesPerEntity =
    cache.uniqueEntities > 0
      ? (publicSavesCount / cache.uniqueEntities).toFixed(2)
      : "1.00";

  // Estimated compute savings: $0.025 per SERP/LLM call avoided
  const estimatedSavingsUsd = (cache.cacheHitCount * 0.025).toFixed(2);
  const uptimeStr = `${Math.floor(proc.uptimeSeconds / 60)}m ${proc.uptimeSeconds % 60}s`;

  return (
    <div className="space-y-4">
      <div
        className="asp-kpi-strip"
        style={{ gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))" }}
      >
        <KpiTile
          label="User Directory"
          value={counts.users}
          subtitle="Single-tenant Host · Pro Tier Enabled"
        />
        <KpiTile
          label="Taste Saves & Memos"
          value={totalSavesCount}
          subtitle={`${publicSavesCount} Public · ${privateMemosCount} Step-0 Memos`}
        />
        <KpiTile
          label="Canonical Entities"
          value={counts.globalEntities}
          subtitle={`Multi-source: ${cache.multiSourceEntities}`}
          delta={`${savesPerEntity}x`}
        />
        <KpiTile
          tone="pigment"
          label="Cache Efficiency"
          value={`${cache.cacheHitRatePercent}%`}
          subtitle={`${cache.cacheHitCount} hits · LLM saved`}
          delta={`+$${estimatedSavingsUsd}`}
          deltaDir="up"
        />
        <KpiTile
          label="Runtime & Memory"
          value={`${proc.memoryRssMb} MB`}
          subtitle={`Uptime ${uptimeStr} · Bun ${proc.bunVersion || "runtime"}`}
        />
        <KpiTile
          label="SQLite WAL Engine"
          value={`${storage.pageCount} pages`}
          subtitle={`WAL ${storage.walSizeMb} MB · Freelist ${storage.freelistCount}`}
        />
      </div>

      <div className="asp-card p-4 flex flex-wrap items-center justify-between gap-4">
        <div className="flex-1 min-w-[220px]">
          <QuotaBar
            label="Cache Efficiency"
            value={cache.cacheHitRatePercent}
            max={100}
            valueLabel={`${cache.cacheHitRatePercent}% (${cache.cacheHitCount} hits)`}
            footLeft="LLM Calls Saved"
            footRight={`+$${estimatedSavingsUsd} Est.`}
            warnAt={1.1}
            errAt={1.1}
          />
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <StatusPill tone="ok">Integrity</StatusPill>
        </div>
      </div>
    </div>
  );
}
