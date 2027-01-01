"use client";

import React, { useRef, useState } from "react";
import { Eye, Sparkles, Landmark, Maximize2, Frame, Upload, Pencil, Check, X } from "lucide-react";
import { apiFetch } from "@/lib/apiClient";
import type { CardData } from "@/components/cards/PolymorphicCard";
import type { CulturalModeProps } from "./CinemaCulturalMode";

export interface GalleryPlateModeProps extends CulturalModeProps {
  readOnly?: boolean;
  onArtworkUpdated?: (patch: { seenInPerson?: boolean; card?: CardData }) => void;
  onArtistLinked?: (artistId: string, artistTitle: string) => void;
  onQuickLink?: (relationType: "EXHIBITED_AT" | "CONSUMED_AT") => void;
}

function isSafeImageUrl(url: unknown): url is string {
  if (typeof url !== "string") return false;
  const trimmed = url.trim();
  return trimmed.startsWith("https://") || trimmed.startsWith("http://") || trimmed.startsWith("/");
}

function formatMoney(cents: number | null, currency?: string | null): string | null {
  if (typeof cents !== "number" || !Number.isFinite(cents)) return null;
  const val = (cents / 100).toFixed(cents % 100 === 0 ? 0 : 2);
  return `${val} ${currency || "EUR"}`;
}

const ART_FORMAT_OPTIONS = [
  ["original", "Original"],
  ["print", "Print / Edition"],
  ["photography", "Photography"],
  ["engraving", "Engraving / Embossing"],
  ["sculpture", "Sculpture"],
  ["textile", "Textile / Embroidery"],
  ["poster", "Poster"],
  ["drawing", "Drawing / Sketch"],
  ["mixed_media", "Mixed Media"],
  ["other", "Other"],
] as const;

export function GalleryPlateMode({
  save,
  entity,
  readOnly = false,
  onArtworkUpdated,
  onArtistLinked,
  onQuickLink,
}: GalleryPlateModeProps) {
  const data = (typeof entity?.coreStructuredData === "object" && entity?.coreStructuredData) || {};
  const userVals = (typeof save?.userCustomValues === "object" && save?.userCustomValues) || {};

  const title = entity?.title || save?.privateTitle || "Untitled Work";
  const artist =
    (typeof data.artist === "string" && data.artist) ||
    entity?.brandOrCreator ||
    null;
  const yearCreated =
    (typeof data.yearCreated === "string" && data.yearCreated) ||
    (typeof data.yearCreated === "number" ? String(data.yearCreated) : null) ||
    (typeof data.releaseYear === "number" ? String(data.releaseYear) : null);
  const medium = typeof data.medium === "string" ? data.medium : null;
  const artFormat = typeof data.artFormat === "string" ? data.artFormat : null;
  const dimensionsCm = typeof data.dimensionsCm === "string" ? data.dimensionsCm : null;
  const movement = typeof data.movement === "string" ? data.movement : null;
  const collectionOrMuseum =
    typeof data.collectionOrMuseum === "string" ? data.collectionOrMuseum : null;
  const accessionNumber =
    typeof data.accessionNumber === "string" ? data.accessionNumber : null;
  const edition = typeof data.edition === "string" ? data.edition : null;
  const signed = typeof data.signed === "boolean" ? data.signed : null;
  const framed =
    typeof data.framed === "boolean"
      ? data.framed
      : typeof userVals.framed === "boolean"
      ? userVals.framed
      : null;
  const frameDetails = typeof data.frameDetails === "string" ? data.frameDetails : null;
  const provenance = typeof data.provenance === "string" ? data.provenance : null;
  const coa =
    typeof data.certificateOfAuthenticity === "boolean"
      ? data.certificateOfAuthenticity
      : null;

  // Private-only collector fields
  const locationLabel =
    !readOnly && typeof userVals.locationLabel === "string" ? userVals.locationLabel : null;
  const acquiredAt =
    !readOnly && typeof userVals.acquiredAt === "string" ? userVals.acquiredAt : null;
  const priceText =
    !readOnly && typeof userVals.pricePaidCents === "number"
      ? formatMoney(
          userVals.pricePaidCents,
          typeof userVals.pricePaidCurrency === "string" ? userVals.pricePaidCurrency : null
        )
      : null;
  const customsText =
    !readOnly && typeof userVals.customsCostCents === "number"
      ? formatMoney(userVals.customsCostCents, "CHF")
      : null;
  const framingCostText =
    !readOnly && typeof userVals.framingCostCents === "number"
      ? formatMoney(userVals.framingCostCents, "CHF")
      : null;
  const orderRef =
    !readOnly && typeof userVals.orderRef === "string" ? userVals.orderRef : null;

  const iiifImageUrl = isSafeImageUrl(data.iiifImageUrl) ? data.iiifImageUrl : null;
  const standardHeroUrl = isSafeImageUrl(entity?.heroImageUrl) ? entity!.heroImageUrl! : null;
  const canToggleIiif = Boolean(iiifImageUrl && iiifImageUrl !== standardHeroUrl);

  const [useIiif, setUseIiif] = useState(Boolean(iiifImageUrl && !standardHeroUrl));
  const [uploadedHeroUrl, setUploadedHeroUrl] = useState<string | null>(null);
  const activeImageUrl =
    uploadedHeroUrl || (useIiif && iiifImageUrl ? iiifImageUrl : standardHeroUrl || iiifImageUrl);

  const initialSeen = Boolean(userVals.seenInPerson);
  const [seenInPerson, setSeenInPerson] = useState(initialSeen);
  const [isUpdatingSeen, setIsUpdatingSeen] = useState(false);

  const ext = (typeof entity?.extendedAttributes === "object" && entity?.extendedAttributes) || {};
  const rawStance =
    typeof (ext as Record<string, unknown>).stance === "string"
      ? String((ext as Record<string, unknown>).stance)
      : null;
  const initialStance =
    rawStance === "owned"
      ? "owned"
      : rawStance === "wishlist" || save?.wishlist
      ? "wishlist"
      : "saved_ref";
  const [stance, setStance] = useState<"owned" | "wishlist" | "saved_ref">(initialStance);
  const [isUpdatingStance, setIsUpdatingStance] = useState(false);

  const [isUploading, setIsUploading] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [isLinkingArtist, setIsLinkingArtist] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const [editOpen, setEditOpen] = useState(false);
  const [savingEdit, setSavingEdit] = useState(false);
  const [draft, setDraft] = useState({
    artist: artist ?? "",
    yearCreated: yearCreated ?? "",
    artFormat: artFormat ?? "",
    medium: medium ?? "",
    dimensionsCm: dimensionsCm ?? "",
    edition: edition ?? "",
    framed: framed === true ? "yes" : framed === false ? "no" : "",
    frameDetails: frameDetails ?? "",
    provenance: provenance ?? "",
    locationLabel: locationLabel ?? "",
    acquiredAt: acquiredAt ?? "",
    pricePaid:
      !readOnly && typeof userVals.pricePaidCents === "number"
        ? (userVals.pricePaidCents / 100).toString()
        : "",
    pricePaidCurrency:
      (!readOnly && typeof userVals.pricePaidCurrency === "string" && userVals.pricePaidCurrency) ||
      "EUR",
    signed: signed === true,
    certificateOfAuthenticity: coa === true,
    personalNotes: (!readOnly && typeof save?.personalNotes === "string" && save.personalNotes) || "",
  });

  const handleToggleSeenInPerson = async () => {
    if (readOnly || !save?.id || isUpdatingSeen) return;
    const nextSeen = !seenInPerson;
    setSeenInPerson(nextSeen);
    setIsUpdatingSeen(true);
    try {
      const res = await apiFetch(`/api/v1/items/${encodeURIComponent(save.id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          consumptionState: nextSeen ? "consumed" : "idea",
        }),
      });
      if (res.ok) {
        onArtworkUpdated?.({ seenInPerson: nextSeen });
      } else {
        setSeenInPerson(!nextSeen);
      }
    } catch {
      setSeenInPerson(!nextSeen);
    } finally {
      setIsUpdatingSeen(false);
    }
  };

  const handleStanceChange = async (next: "owned" | "wishlist" | "saved_ref") => {
    if (readOnly || !save?.id || isUpdatingStance || next === stance) return;
    const prev = stance;
    setStance(next);
    setIsUpdatingStance(true);
    setStatusMsg(null);
    try {
      const res = await apiFetch(`/api/v1/art/${encodeURIComponent(save.id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ stance: next }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok) {
        setStance(prev);
        setStatusMsg(json?.error || "Failed to update stance.");
        return;
      }
      setStatusMsg(
        next === "owned" ? "Marked as Owned" : next === "wishlist" ? "Moved to Wishlist" : "Marked as Liked"
      );
      if (json?.piece?.card) {
        onArtworkUpdated?.({ card: json.piece.card });
      }
    } catch {
      setStance(prev);
      setStatusMsg("Network error updating stance.");
    } finally {
      setIsUpdatingStance(false);
    }
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || readOnly || !save?.id) return;
    setIsUploading(true);
    setStatusMsg(null);
    try {
      const fd = new FormData();
      fd.append("file", file);
      const res = await apiFetch(`/api/v1/art/${encodeURIComponent(save.id)}/image`, {
        method: "POST",
        body: fd,
      });
      const json = await res.json().catch(() => null);
      if (!res.ok) {
        setStatusMsg(json?.error || "Photo upload failed.");
        return;
      }
      if (typeof json?.heroImageUrl === "string") {
        setUploadedHeroUrl(json.heroImageUrl);
      }
      setStatusMsg("Photo updated");
      if (json?.piece?.card) {
        onArtworkUpdated?.({ card: json.piece.card });
      }
    } catch {
      setStatusMsg("Network error uploading photo.");
    } finally {
      setIsUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (readOnly || !save?.id || savingEdit) return;
    setSavingEdit(true);
    setStatusMsg(null);
    try {
      const parsedPrice = draft.pricePaid.trim() ? Number(draft.pricePaid.trim()) : NaN;
      const body: Record<string, unknown> = {
        artist: draft.artist.trim() || null,
        yearCreated: draft.yearCreated.trim() || null,
        artFormat: draft.artFormat || null,
        medium: draft.medium.trim() || null,
        dimensionsCm: draft.dimensionsCm.trim() || null,
        edition: draft.edition.trim() || null,
        framed: draft.framed === "yes" ? true : draft.framed === "no" ? false : null,
        frameDetails: draft.frameDetails.trim() || null,
        provenance: draft.provenance.trim() || null,
        locationLabel: draft.locationLabel.trim() || null,
        acquiredAt: draft.acquiredAt.trim() || null,
        signed: draft.signed,
        certificateOfAuthenticity: draft.certificateOfAuthenticity,
        personalNotes: draft.personalNotes.trim() || null,
      };
      if (Number.isFinite(parsedPrice) && parsedPrice >= 0) {
        body.pricePaidCents = Math.round(parsedPrice * 100);
        body.pricePaidCurrency = draft.pricePaidCurrency.trim() || "EUR";
      }
      const res = await apiFetch(`/api/v1/art/${encodeURIComponent(save.id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok) {
        setStatusMsg(json?.error || "Failed to save details.");
        return;
      }
      setEditOpen(false);
      setStatusMsg("Details saved");
      if (json?.piece?.card) {
        onArtworkUpdated?.({ card: json.piece.card });
      }
    } catch {
      setStatusMsg("Network error saving details.");
    } finally {
      setSavingEdit(false);
    }
  };

  const handleCreateOrLinkArtist = async () => {
    if (readOnly || !save?.id || !artist || isLinkingArtist) return;
    setIsLinkingArtist(true);
    setStatusMsg(null);
    try {
      const captureRes = await apiFetch("/api/v1/capture", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          input: artist,
          forcedTypePath: "/person/artist",
        }),
      });
      const captureData = await captureRes.json().catch(() => null);
      const artistId =
        captureData?.entity_id || captureData?.entity?.id || captureData?.save?.id || null;
      if (!captureRes.ok || !artistId) {
        setStatusMsg("Could not create artist profile.");
        return;
      }

      const edgeRes = await apiFetch("/api/v1/edges", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sourceItemId: save.id,
          targetItemId: artistId,
          relationType: "CREATED_BY",
        }),
      });
      if (edgeRes.ok) {
        setStatusMsg(`Linked to ${artist}`);
        onArtistLinked?.(artistId, artist);
      } else {
        setStatusMsg("Profile ready; link failed.");
      }
    } catch {
      setStatusMsg("Network error linking artist.");
    } finally {
      setIsLinkingArtist(false);
    }
  };

  const framingDisplay =
    framed === true
      ? frameDetails
        ? `Framed — ${frameDetails}`
        : "Framed"
      : framed === false
      ? "Unframed"
      : null;

  const hasDetails = Boolean(
    medium ||
      dimensionsCm ||
      movement ||
      collectionOrMuseum ||
      accessionNumber ||
      edition ||
      signed !== null ||
      framingDisplay ||
      provenance ||
      coa !== null ||
      locationLabel ||
      acquiredAt ||
      priceText ||
      orderRef
  );

  return (
    <div
      data-testid="gallery-plate-mode"
      className="h-full w-full flex flex-col justify-between bg-[var(--well-surface)] text-foreground p-6 sm:p-8 select-text overflow-y-auto"
    >
      {/* Framed Museum Plate */}
      <div className="flex-1 flex flex-col items-center justify-center min-h-[240px] py-2">
        {activeImageUrl ? (
          <div className="relative max-w-full flex flex-col items-center">
            <div className="p-3 sm:p-4 bg-card border border-[var(--gallery-hairline)] shadow-sm">
              <img
                src={activeImageUrl}
                alt={title}
                data-testid="gallery-plate-image"
                className="max-h-[400px] w-auto object-contain"
              />
            </div>
            {canToggleIiif && (
              <button
                type="button"
                data-testid="iiif-toggle-btn"
                onClick={() => setUseIiif((v) => !v)}
                className="mt-3 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-mono tabular-nums border border-[var(--gallery-hairline)] bg-card text-muted-foreground hover:text-foreground transition-colors duration-150 cursor-pointer"
              >
                <Maximize2 className="w-3 h-3" aria-hidden="true" />
                <span>{useIiif ? "IIIF High-Res Active" : "Switch to IIIF High-Res"}</span>
              </button>
            )}
          </div>
        ) : (
          <div className="w-full max-w-xs aspect-[4/3] bg-card border border-[var(--gallery-hairline)] flex flex-col items-center justify-center p-6 text-center text-muted-foreground gap-3">
            <Frame className="w-7 h-7 opacity-40" aria-hidden="true" />
            <span className="font-serif-editorial italic text-sm">Plate image unavailable</span>
            {!readOnly && (
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={isUploading}
                className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-mono border border-border bg-secondary text-foreground hover:border-foreground/30 transition-colors cursor-pointer"
              >
                <Upload className="w-3 h-3" aria-hidden="true" />
                <span>{isUploading ? "Uploading..." : "Upload Photo"}</span>
              </button>
            )}
          </div>
        )}
      </div>

      {/* Museum Wall Placard */}
      <div className="mt-5 pt-5 border-t border-[var(--gallery-hairline)] space-y-3">
        <div className="space-y-1">
          <h3 className="font-serif-editorial text-xl sm:text-2xl font-medium tracking-tight leading-snug">
            {title}
          </h3>
          {(artist || yearCreated) && (
            <p className="text-sm text-muted-foreground">
              {artist && <span className="font-medium text-foreground">{artist}</span>}
              {artist && yearCreated && <span className="mx-1.5">·</span>}
              {yearCreated && <span className="font-mono tabular-nums">{yearCreated}</span>}
            </p>
          )}
        </div>

        {!readOnly && (
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                ["owned", "Owned"],
                ["wishlist", "Wishlist"],
                ["saved_ref", "Liked"],
              ] as const
            ).map(([val, label]) => (
              <button
                key={val}
                type="button"
                disabled={isUpdatingStance}
                onClick={() => handleStanceChange(val)}
                className={`px-2.5 py-1 rounded-full text-xs font-mono border transition-colors duration-150 cursor-pointer ${
                  stance === val
                    ? "bg-[var(--brand)] text-[var(--brand-foreground)] border-transparent"
                    : "bg-card text-muted-foreground border-[var(--gallery-hairline)] hover:text-foreground"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        )}

        {hasDetails && !editOpen && (
          <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-2 text-xs pt-2 border-t border-[var(--gallery-hairline)]">
            {medium && (
              <div>
                <dt className="text-muted-foreground">Medium</dt>
                <dd className="text-foreground font-medium">{medium}</dd>
              </div>
            )}
            {dimensionsCm && (
              <div>
                <dt className="text-muted-foreground">Dimensions</dt>
                <dd className="text-foreground font-mono tabular-nums">{dimensionsCm}</dd>
              </div>
            )}
            {edition && (
              <div>
                <dt className="text-muted-foreground">Edition</dt>
                <dd className="text-foreground font-medium">
                  {edition}
                  {signed === true ? " · Signed" : ""}
                </dd>
              </div>
            )}
            {!edition && signed === true && (
              <div>
                <dt className="text-muted-foreground">Signature</dt>
                <dd className="text-foreground font-medium">Signed by artist</dd>
              </div>
            )}
            {framingDisplay && (
              <div>
                <dt className="text-muted-foreground">Framing</dt>
                <dd className="text-foreground font-medium">{framingDisplay}</dd>
              </div>
            )}
            {provenance && (
              <div>
                <dt className="text-muted-foreground">Provenance / Gallery</dt>
                <dd className="text-foreground font-medium">{provenance}</dd>
              </div>
            )}
            {coa === true && (
              <div>
                <dt className="text-muted-foreground">Certificate</dt>
                <dd className="text-foreground font-medium">Certificate of Authenticity</dd>
              </div>
            )}
            {movement && (
              <div>
                <dt className="text-muted-foreground">Movement</dt>
                <dd className="text-foreground font-medium">{movement}</dd>
              </div>
            )}
            {collectionOrMuseum && (
              <div>
                <dt className="text-muted-foreground">Collection</dt>
                <dd className="text-foreground font-medium">{collectionOrMuseum}</dd>
              </div>
            )}
            {accessionNumber && (
              <div>
                <dt className="text-muted-foreground">Accession Number</dt>
                <dd className="text-foreground font-mono tabular-nums">{accessionNumber}</dd>
              </div>
            )}
            {locationLabel && (
              <div>
                <dt className="text-muted-foreground">Room / Wall</dt>
                <dd className="text-foreground font-medium">{locationLabel}</dd>
              </div>
            )}
            {(acquiredAt || priceText) && (
              <div>
                <dt className="text-muted-foreground">Acquired</dt>
                <dd className="text-foreground font-mono tabular-nums">
                  {[acquiredAt, priceText].filter(Boolean).join(" · ")}
                </dd>
              </div>
            )}
            {(customsText || framingCostText) && (
              <div>
                <dt className="text-muted-foreground">Additional Costs</dt>
                <dd className="text-foreground font-mono tabular-nums">
                  {[
                    customsText ? `Customs ${customsText}` : null,
                    framingCostText ? `Framing ${framingCostText}` : null,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </dd>
              </div>
            )}
            {orderRef && (
              <div>
                <dt className="text-muted-foreground">Order Ref</dt>
                <dd className="text-foreground font-mono tabular-nums">{orderRef}</dd>
              </div>
            )}
          </dl>
        )}

        {!readOnly && editOpen && (
          <form
            onSubmit={handleSaveEdit}
            className="pt-3 border-t border-[var(--gallery-hairline)] grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs"
          >
            <label className="space-y-1">
              <span className="text-muted-foreground">Artist</span>
              <input
                value={draft.artist}
                onChange={(e) => setDraft((d) => ({ ...d, artist: e.target.value }))}
                className="w-full px-2.5 py-1.5 rounded-md bg-card border border-border text-foreground"
              />
            </label>
            <label className="space-y-1">
              <span className="text-muted-foreground">Year Created</span>
              <input
                value={draft.yearCreated}
                onChange={(e) => setDraft((d) => ({ ...d, yearCreated: e.target.value }))}
                className="w-full px-2.5 py-1.5 rounded-md bg-card border border-border text-foreground font-mono"
              />
            </label>
            <label className="space-y-1">
              <span className="text-muted-foreground">Format</span>
              <select
                value={draft.artFormat}
                onChange={(e) => setDraft((d) => ({ ...d, artFormat: e.target.value }))}
                className="w-full px-2.5 py-1.5 rounded-md bg-card border border-border text-foreground"
              >
                <option value="">Unspecified</option>
                {ART_FORMAT_OPTIONS.map(([val, label]) => (
                  <option key={val} value={val}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            <label className="space-y-1">
              <span className="text-muted-foreground">Medium</span>
              <input
                value={draft.medium}
                onChange={(e) => setDraft((d) => ({ ...d, medium: e.target.value }))}
                className="w-full px-2.5 py-1.5 rounded-md bg-card border border-border text-foreground"
              />
            </label>
            <label className="space-y-1">
              <span className="text-muted-foreground">Dimensions (cm)</span>
              <input
                value={draft.dimensionsCm}
                onChange={(e) => setDraft((d) => ({ ...d, dimensionsCm: e.target.value }))}
                placeholder="e.g. 70 × 100 cm"
                className="w-full px-2.5 py-1.5 rounded-md bg-card border border-border text-foreground font-mono"
              />
            </label>
            <label className="space-y-1">
              <span className="text-muted-foreground">Edition</span>
              <input
                value={draft.edition}
                onChange={(e) => setDraft((d) => ({ ...d, edition: e.target.value }))}
                placeholder="Unique, 3/25..."
                className="w-full px-2.5 py-1.5 rounded-md bg-card border border-border text-foreground"
              />
            </label>
            <label className="space-y-1">
              <span className="text-muted-foreground">Framing</span>
              <select
                value={draft.framed}
                onChange={(e) => setDraft((d) => ({ ...d, framed: e.target.value }))}
                className="w-full px-2.5 py-1.5 rounded-md bg-card border border-border text-foreground"
              >
                <option value="">Unspecified</option>
                <option value="yes">Framed</option>
                <option value="no">Unframed</option>
              </select>
            </label>
            <label className="space-y-1">
              <span className="text-muted-foreground">Frame Details</span>
              <input
                value={draft.frameDetails}
                onChange={(e) => setDraft((d) => ({ ...d, frameDetails: e.target.value }))}
                placeholder="Oak frame, UV glass..."
                className="w-full px-2.5 py-1.5 rounded-md bg-card border border-border text-foreground"
              />
            </label>
            <label className="space-y-1">
              <span className="text-muted-foreground">Provenance / Gallery</span>
              <input
                value={draft.provenance}
                onChange={(e) => setDraft((d) => ({ ...d, provenance: e.target.value }))}
                className="w-full px-2.5 py-1.5 rounded-md bg-card border border-border text-foreground"
              />
            </label>
            <label className="space-y-1">
              <span className="text-muted-foreground">Room / Wall</span>
              <input
                value={draft.locationLabel}
                onChange={(e) => setDraft((d) => ({ ...d, locationLabel: e.target.value }))}
                placeholder="Living room, Hallway..."
                className="w-full px-2.5 py-1.5 rounded-md bg-card border border-border text-foreground"
              />
            </label>
            <label className="space-y-1">
              <span className="text-muted-foreground">Acquired Date</span>
              <input
                type="date"
                value={draft.acquiredAt}
                onChange={(e) => setDraft((d) => ({ ...d, acquiredAt: e.target.value }))}
                className="w-full px-2.5 py-1.5 rounded-md bg-card border border-border text-foreground font-mono"
              />
            </label>
            <div className="grid grid-cols-[1fr_72px] gap-1.5">
              <label className="space-y-1">
                <span className="text-muted-foreground">Price</span>
                <input
                  value={draft.pricePaid}
                  onChange={(e) => setDraft((d) => ({ ...d, pricePaid: e.target.value }))}
                  placeholder="0.00"
                  className="w-full px-2.5 py-1.5 rounded-md bg-card border border-border text-foreground font-mono"
                />
              </label>
              <label className="space-y-1">
                <span className="text-muted-foreground">Curr.</span>
                <input
                  value={draft.pricePaidCurrency}
                  onChange={(e) => setDraft((d) => ({ ...d, pricePaidCurrency: e.target.value }))}
                  className="w-full px-2 py-1.5 rounded-md bg-card border border-border text-foreground font-mono"
                />
              </label>
            </div>
            <label className="sm:col-span-2 flex items-center gap-4 pt-1">
              <span className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={draft.signed}
                  onChange={(e) => setDraft((d) => ({ ...d, signed: e.target.checked }))}
                />
                Signed
              </span>
              <span className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={draft.certificateOfAuthenticity}
                  onChange={(e) =>
                    setDraft((d) => ({ ...d, certificateOfAuthenticity: e.target.checked }))
                  }
                />
                Certificate of Authenticity
              </span>
            </label>
            <label className="sm:col-span-2 space-y-1">
              <span className="text-muted-foreground">Notes</span>
              <textarea
                rows={2}
                value={draft.personalNotes}
                onChange={(e) => setDraft((d) => ({ ...d, personalNotes: e.target.value }))}
                className="w-full px-2.5 py-1.5 rounded-md bg-card border border-border text-foreground"
              />
            </label>
            <div className="sm:col-span-2 flex items-center gap-2 pt-1">
              <button
                type="submit"
                disabled={savingEdit}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-[var(--brand)] text-[var(--brand-foreground)] font-medium cursor-pointer disabled:opacity-60"
              >
                <Check className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{savingEdit ? "Saving..." : "Save Details"}</span>
              </button>
              <button
                type="button"
                onClick={() => setEditOpen(false)}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full border border-border bg-card text-muted-foreground hover:text-foreground cursor-pointer"
              >
                <X className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Cancel</span>
              </button>
            </div>
          </form>
        )}

        {!readOnly && (
          <div className="pt-3 border-t border-[var(--gallery-hairline)] flex flex-wrap items-center gap-2">
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={handleFileUpload}
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={isUploading}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium border border-[var(--gallery-hairline)] bg-card text-foreground hover:border-foreground/30 transition-colors duration-150 cursor-pointer disabled:opacity-60"
            >
              <Upload className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{isUploading ? "Uploading..." : activeImageUrl ? "Replace Photo" : "Upload Photo"}</span>
            </button>

            <button
              type="button"
              onClick={() => setEditOpen((v) => !v)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium border border-[var(--gallery-hairline)] bg-card text-foreground hover:border-foreground/30 transition-colors duration-150 cursor-pointer"
            >
              <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{editOpen ? "Close Edit" : "Edit Details"}</span>
            </button>

            <button
              type="button"
              data-testid="seen-in-person-btn"
              disabled={isUpdatingSeen}
              onClick={handleToggleSeenInPerson}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium border transition-colors duration-150 cursor-pointer ${
                seenInPerson
                  ? "bg-[var(--brand)] text-[var(--brand-foreground)] border-transparent"
                  : "bg-card text-foreground border-[var(--gallery-hairline)] hover:border-foreground/30"
              }`}
            >
              <Eye className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{seenInPerson ? "Seen in Person" : "Mark Seen in Person"}</span>
            </button>

            {artist && (
              <button
                type="button"
                data-testid="link-artist-profile-btn"
                disabled={isLinkingArtist}
                onClick={handleCreateOrLinkArtist}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium border border-[var(--gallery-hairline)] bg-card text-foreground hover:border-foreground/30 transition-colors duration-150 cursor-pointer disabled:opacity-60"
              >
                <Sparkles className="w-3.5 h-3.5 text-[var(--brand)]" aria-hidden="true" />
                <span>{isLinkingArtist ? "Linking Artist..." : "Artist Profile"}</span>
              </button>
            )}

            {onQuickLink && (
              <button
                type="button"
                data-testid="exhibited-at-btn"
                onClick={() => onQuickLink("EXHIBITED_AT")}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium border border-[var(--gallery-hairline)] bg-card text-muted-foreground hover:text-foreground transition-colors duration-150 cursor-pointer"
              >
                <Landmark className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Exhibited At</span>
              </button>
            )}

            {statusMsg && (
              <span className="text-[11px] font-mono text-muted-foreground ml-1">
                {statusMsg}
              </span>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
