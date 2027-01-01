"use client";

import React, { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { ArrowLeft, ExternalLink, Lock } from "lucide-react";
import { CardLightboxModal } from "@/components/lightbox/CardLightboxModal";
import { PairingModal } from "@/components/connections/PairingModal";
import { apiFetch } from "@/lib/apiClient";
import { resolveExperienceDeepLink } from "@/lib/commerce/utilityDeepLinks";
import type { CardData } from "@/components/cards/PolymorphicCard";
import type { SaveDetails } from "@/lib/saves/service";

export interface CardDeepLinkClientProps {
  saveId: string;
  initialDetails: SaveDetails | null;
  initialIsOwner?: boolean;
}

export function CardDeepLinkClient({
  saveId,
  initialDetails,
  initialIsOwner = false,
}: CardDeepLinkClientProps) {
  const router = useRouter();
  const [isOwner, setIsOwner] = useState(initialIsOwner);
  const [card, setCard] = useState<CardData | null>(() =>
    initialDetails
      ? {
          save: initialDetails.save,
          entity: initialDetails.entity,
          primarySource: initialDetails.sources[0] || null,
          connections: initialDetails.connections,
          creatorAffiliateTags: initialDetails.owner?.affiliateTags,
        }
      : null
  );
  const [checkingBearerOwner, setCheckingBearerOwner] = useState(false);
  const [isPairingOpen, setIsPairingOpen] = useState(false);
  const [pairableCards, setPairableCards] = useState<CardData[]>([]);

  // Heal missing session cookie and upgrade to owner view if localStorage holds a valid Bearer token
  useEffect(() => {
    if (isOwner || typeof window === "undefined") return;
    const token = window.localStorage?.getItem("curio_token");
    if (!token) return;

    let cancelled = false;
    if (!card) {
      setCheckingBearerOwner(true);
    }

    (async () => {
      try {
        const [, saveRes] = await Promise.all([
          apiFetch("/api/v1/auth/me").catch(() => null),
          apiFetch(`/api/v1/saves/${encodeURIComponent(saveId)}`),
        ]);
        if (cancelled) return;
        if (saveRes.ok) {
          const data = await saveRes.json();
          if (data?.save) {
            setCard({
              save: data.save,
              entity: data.entity,
              primarySource: data.sources?.[0] || null,
              connections: data.connections ?? [],
              creatorAffiliateTags: data.owner?.affiliateTags,
            });
            setIsOwner(true);
          }
        }
      } catch {
        // Non-fatal
      } finally {
        if (!cancelled) {
          setCheckingBearerOwner(false);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [isOwner, saveId, card]);

  // Hydrate pairable vault cards via /api/v1/search?includeCards=1 when PairingModal opens
  useEffect(() => {
    if (!isPairingOpen || !isOwner || pairableCards.length > 0) return;
    let cancelled = false;
    (async () => {
      try {
        const res = await apiFetch("/api/v1/search?includeCards=1&limit=80");
        if (!res.ok || cancelled) return;
        const data = await res.json();
        if (!cancelled && Array.isArray(data?.cards)) {
          setPairableCards(
            (data.cards as CardData[]).filter((c) => c.save.id !== saveId)
          );
        }
      } catch {
        // Non-fatal
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [isPairingOpen, isOwner, pairableCards.length, saveId]);

  const experienceLink = useMemo(
    () =>
      card
        ? resolveExperienceDeepLink(card.entity, {
            saveId: card.save.id,
            userCustomValues:
              (card.save.userCustomValues as Record<string, unknown> | null) ?? null,
          })
        : null,
    [card]
  );

  const closeHref = useMemo(() => {
    if (experienceLink && !experienceLink.external) {
      return experienceLink.href;
    }
    const firstBoardSlug = initialDetails?.lists?.[0]?.slug;
    if (firstBoardSlug) {
      return `/?board=${encodeURIComponent(firstBoardSlug)}`;
    }
    return "/";
  }, [experienceLink, initialDetails?.lists]);

  const handleClose = () => {
    router.push(closeHref);
  };

  const handleUpdated = (updatedSave: Record<string, unknown>) => {
    setCard((prev) =>
      prev
        ? {
            ...prev,
            save: {
              ...prev.save,
              ...updatedSave,
            },
          }
        : prev
    );
  };

  const handleDeleted = () => {
    router.push(closeHref);
  };

  const refreshConnections = async () => {
    if (!card) return;
    try {
      const res = await apiFetch(
        `/api/v1/connections?saveId=${encodeURIComponent(card.save.id)}`
      );
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data?.connections)) {
          setCard((prev) =>
            prev ? { ...prev, connections: data.connections } : prev
          );
        }
      }
    } catch {
      // Non-fatal
    }
  };

  if (!card) {
    if (checkingBearerOwner) {
      return (
        <main className="min-h-screen bg-background text-foreground flex flex-col items-center justify-center p-6 text-center">
          <p className="text-xs font-mono uppercase tracking-widest text-muted-foreground">
            Verifying Vault Access...
          </p>
        </main>
      );
    }

    return (
      <main className="min-h-screen bg-background text-foreground flex flex-col items-center justify-center p-6 text-center">
        <div className="w-12 h-12 rounded-2xl bg-[var(--brand-soft)] flex items-center justify-center text-[var(--brand)] mb-4">
          <Lock className="w-6 h-6" aria-hidden="true" />
        </div>
        <h1 className="text-2xl font-bold font-serif-editorial text-foreground mb-2">
          Private Curio Save
        </h1>
        <p className="text-sm text-muted-foreground max-w-sm mb-6">
          This save is private to its curator and cannot be viewed publicly.
        </p>
        <Link
          href="/"
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-[12px] text-xs font-mono bg-[var(--brand)] text-[var(--brand-foreground)]"
        >
          <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Return to Curio</span>
        </Link>
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-background text-foreground flex flex-col justify-center items-center p-4">
      <div className="max-w-5xl w-full flex items-center justify-between py-4 gap-3">
        <Link
          href={closeHref}
          className="inline-flex items-center gap-2 text-xs font-mono text-muted-foreground hover:text-foreground transition-colors"
        >
          <ArrowLeft className="w-4 h-4" aria-hidden="true" />
          <span>
            {experienceLink && !experienceLink.external
              ? experienceLink.label
              : "Back to Curio"}
          </span>
        </Link>

        {experienceLink &&
          (experienceLink.external ? (
            <a
              href={experienceLink.fullHref}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[12px] bg-[var(--brand)] text-[var(--brand-foreground)] text-xs font-mono"
            >
              <span>{experienceLink.label}</span>
              <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
            </a>
          ) : (
            <Link
              href={experienceLink.href}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[12px] bg-[var(--brand)] text-[var(--brand-foreground)] text-xs font-mono"
            >
              <span>{experienceLink.label}</span>
            </Link>
          ))}
      </div>

      <CardLightboxModal
        card={card}
        creatorAffiliateTags={
          card.creatorAffiliateTags || initialDetails?.owner?.affiliateTags
        }
        isOpen={true}
        readOnly={!isOwner}
        suppressEscape={isPairingOpen}
        onClose={handleClose}
        onSelectConnectedSave={(targetId) => {
          router.push(`/card/${encodeURIComponent(targetId)}`);
        }}
        onConnect={
          isOwner && !card.save.isPrivateMemo
            ? () => setIsPairingOpen(true)
            : undefined
        }
        onUnlink={
          isOwner
            ? (connectionId) =>
                setCard((prev) =>
                  prev
                    ? {
                        ...prev,
                        connections: (prev.connections || []).filter(
                          (c) => c.connectionId !== connectionId
                        ),
                      }
                    : prev
                )
            : undefined
        }
        onCardUpdated={isOwner ? handleUpdated : undefined}
        onCardDeleted={isOwner ? handleDeleted : undefined}
      />

      {isOwner && (
        <PairingModal
          sourceCard={card}
          availableCards={pairableCards}
          isOpen={isPairingOpen}
          onClose={() => setIsPairingOpen(false)}
          onPaired={refreshConnections}
        />
      )}
    </main>
  );
}
