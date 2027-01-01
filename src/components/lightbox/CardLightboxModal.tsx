"use client";

import React, { useState, useEffect, useCallback, useMemo, useRef, useId } from "react";
import Link from "next/link";
import dynamic from "next/dynamic";
import {
  CURATED_CLOTH_PALETTES,
  type PressPalette,
  formatSpineMeta,
  getArchetypeSpec,
  getDeterministicClothPalette,
  resolveSameOriginImageUrl,
} from "@/lib/press/archetypes";
import { extractPaletteFromImageUrl } from "@/lib/press/palette";
import {
  CurioShareModal,
  buildCurioShareTargetFromCard,
  type CurioShareTarget,
} from "@/components/share/CurioShareModal";

const Hero3DInspector = dynamic(() => import("./Hero3DInspector"), {
  ssr: false,
  loading: () => (
    <div className="flex h-full min-h-[300px] sm:min-h-[420px] items-center justify-center font-mono text-xs uppercase tracking-widest opacity-65">
      Loading 3D Stage...
    </div>
  ),
});
import {
  X,
  Share2,
  Trash2,
  Save,
  Check,
  Code2,
  FolderPlus,
  Sparkles,
  ChevronDown,
  ChevronUp,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Loader2,
  Disc3,
  Music,
  Film,
  BookOpen,
  Box,
  Wine,
  Frame,
  UtensilsCrossed,
  MapPin,
  Lock,
  Watch,
  ShoppingBag,
  Shirt,
  Pencil,
  BookmarkCheck,
  Quote as QuoteIcon,
  ListTodo,
  Plane,
  User,
  Camera,
  Globe,
  Gamepad2,
  Layers,
  Cpu,
  Link2,
} from "lucide-react";
import { Heart } from "lucide-react";
import { wishLabel } from "@/lib/wishlist";
import { canMarkBought, canWishlist } from "@/lib/cards/capabilities";
import type { CardData } from "../cards/PolymorphicCard";
import { CinemaCulturalMode } from "./modes/CinemaCulturalMode";
import { BookCulturalMode } from "./modes/BookCulturalMode";
import { VinylCulturalMode } from "./modes/VinylCulturalMode";
import { RecipeCulturalMode } from "./modes/RecipeCulturalMode";
import { apiFetch, getApiUrl } from "@/lib/apiClient";
import { PlaceCulturalMode } from "./modes/PlaceCulturalMode";
import { WineSommelierMode } from "./modes/WineSommelierMode";
import { GalleryPlateMode } from "./modes/GalleryPlateMode";
import { GameCulturalMode } from "./modes/GameCulturalMode";
import { PrivateMemoCard } from "../cards/silhouettes/PrivateMemoCard";
import { ProductCard } from "../cards/silhouettes/ProductCard";
import { GarmentCard } from "../cards/silhouettes/GarmentCard";
import { OutfitCard } from "../cards/silhouettes/OutfitCard";
import { CosmeticsCard } from "../cards/silhouettes/CosmeticsCard";
import { ElectronicsCard } from "../cards/silhouettes/ElectronicsCard";
import { SoftwareAppCard } from "../cards/silhouettes/SoftwareAppCard";
import { QuoteCard } from "../cards/silhouettes/QuoteCard";
import { ChecklistCard } from "../cards/silhouettes/ChecklistCard";
import { TravelPassCard } from "../cards/silhouettes/TravelPassCard";
import { CreatorProfileCard } from "../cards/silhouettes/CreatorProfileCard";
import { PhotoCard } from "../cards/silhouettes/PhotoCard";
import { WebLinkCard } from "../cards/silhouettes/WebLinkCard";
import { PlaceSpotCard } from "../cards/silhouettes/PlaceSpotCard";
import { SynapsePill } from "../connections/SynapsePill";
import { CustomFieldsSection, hasVisibleCustomFields } from "../cards/CustomFieldsSection";
import { DisambiguationBar } from "../cards/DisambiguationBar";
import { AddToListPopover } from "../lists/AddToListPopover";
import type { ConnectedItem } from "@/lib/connections/service";
import { partitionConnections } from "@/lib/connections/classify";
import type { UserAffiliateTags } from "@/lib/commerce/affiliate";
import { resolveExperienceDeepLink } from "@/lib/commerce/utilityDeepLinks";

export interface CardLightboxModalProps {
  card: CardData | null;
  isOpen: boolean;
  initialPresentation?: "standard" | "press";
  onClose: () => void;
  creatorAffiliateTags?: UserAffiliateTags | null;
  readOnly?: boolean;
  suppressEscape?: boolean;
  onConnect?: (card: CardData) => void;
  onUnlink?: (connectionId: string) => void;
  onCardUpdated?: (updatedSave: any, updatedEntity?: any) => void;
  onCardDeleted?: (saveId: string) => void;
  onListUpdated?: () => void;
  onNavigateToBoard?: (slug: string) => void;
  hasPrev?: boolean;
  hasNext?: boolean;
  positionLabel?: string | null;
  onPrev?: () => void;
  onNext?: () => void;
  onSelectConnectedSave?: (saveId: string) => void;
  hopHistory?: Array<{ id: string; title: string }>;
  onHopBack?: (saveId: string) => void;
}

const PURCHASE_HUB_CATEGORIES = [
  "Furniture",
  "Electronics",
  "Home & Kitchen",
  "Appliances",
  "Tools & DIY",
  "Sports & Outdoors",
  "Office & Tech",
  "Books & Media",
  "Other",
] as const;

function guessPurchaseHubCategory(card: CardData | null): string {
  if (!card) return "Other";
  const ext = card.entity?.extendedAttributes as Record<string, unknown> | null | undefined;
  const existingCat = typeof ext?.category === "string" ? ext.category : "";
  if (existingCat && (PURCHASE_HUB_CATEGORIES as readonly string[]).includes(existingCat)) {
    return existingCat;
  }
  const tp = (card.entity?.typePath || card.save.typePath || "").toLowerCase();
  const titleText = (card.save.privateTitle || card.entity?.title || "").toLowerCase();
  const tagsText = (card.save.autoTags || []).join(" ").toLowerCase();
  const combined = `${tp} ${titleText} ${tagsText}`;
  if (/furniture|chair|sofa|table|desk|lamp|shelf|cabinet|bed|rug|stool|bench|mirror/.test(combined)) {
    return "Furniture";
  }
  if (/book|film|movie|vinyl|album|music|videogame|game/.test(combined)) {
    return "Books & Media";
  }
  if (/electronic|camera|headphone|speaker|monitor|phone|laptop|tablet|keyboard|mouse/.test(combined)) {
    return "Electronics";
  }
  if (/kitchen|coffee|espresso|pan|pot|mug|plate|glass/.test(combined)) {
    return "Home & Kitchen";
  }
  if (/appliance|vacuum|washer|dryer|fridge|oven|blender/.test(combined)) {
    return "Appliances";
  }
  if (/tool|drill|saw|wrench|hammer/.test(combined)) {
    return "Tools & DIY";
  }
  if (/bike|camp|tent|hike|ski|sport|fitness/.test(combined)) {
    return "Sports & Outdoors";
  }
  if (/office|notebook|pen|dock/.test(combined)) {
    return "Office & Tech";
  }
  return "Other";
}

function isSafeHttpOrRelativeUrl(url: unknown): url is string {
  if (typeof url !== "string") return false;
  const trimmed = url.trim();
  return trimmed.startsWith("https://") || trimmed.startsWith("http://") || trimmed.startsWith("/");
}

type ArchetypeOption = {
  id: string;
  label: string;
  typePath: string;
  icon: React.ReactNode;
};

const BUILTIN_ARCHETYPES: ArchetypeOption[] = [
  { id: "cinema", label: "Film", typePath: "/media/film", icon: <Film className="w-3.5 h-3.5" /> },
  { id: "book", label: "Book", typePath: "/product/book", icon: <BookOpen className="w-3.5 h-3.5" /> },
  { id: "album", label: "Album", typePath: "/media/music/album", icon: <Disc3 className="w-3.5 h-3.5" /> },
  { id: "song", label: "Song", typePath: "/media/music/song", icon: <Music className="w-3.5 h-3.5" /> },
  { id: "videogame", label: "Video Game", typePath: "/media/videogame", icon: <Gamepad2 className="w-3.5 h-3.5" /> },
  { id: "watch", label: "Watch", typePath: "/product/watch", icon: <Watch className="w-3.5 h-3.5" /> },
  { id: "product", label: "Product", typePath: "/product", icon: <ShoppingBag className="w-3.5 h-3.5" /> },
  { id: "garment", label: "Garment", typePath: "/product/garment", icon: <Shirt className="w-3.5 h-3.5" /> },
  { id: "outfit", label: "Outfit", typePath: "/style/outfit", icon: <Layers className="w-3.5 h-3.5" /> },
  { id: "cosmetics", label: "Cosmetics", typePath: "/product/cosmetics", icon: <Sparkles className="w-3.5 h-3.5" /> },
  { id: "electronics", label: "Electronics", typePath: "/product/electronics", icon: <Cpu className="w-3.5 h-3.5" /> },
  { id: "software_app", label: "Software", typePath: "/product/software", icon: <Layers className="w-3.5 h-3.5" /> },
  { id: "wine", label: "Wine", typePath: "/product/beverage/wine", icon: <Wine className="w-3.5 h-3.5" /> },
  { id: "recipe", label: "Recipe", typePath: "/culinary/recipe", icon: <UtensilsCrossed className="w-3.5 h-3.5" /> },
  { id: "place", label: "Place", typePath: "/place", icon: <MapPin className="w-3.5 h-3.5" /> },
  { id: "art", label: "Art", typePath: "/product/art", icon: <Frame className="w-3.5 h-3.5" /> },
  { id: "quote", label: "Quote", typePath: "/quote", icon: <QuoteIcon className="w-3.5 h-3.5" /> },
  { id: "checklist", label: "Checklist", typePath: "/memo/list", icon: <ListTodo className="w-3.5 h-3.5" /> },
  { id: "travel", label: "Travel Pass", typePath: "/travel/transit", icon: <Plane className="w-3.5 h-3.5" /> },
  { id: "creator", label: "Creator Profile", typePath: "/person", icon: <User className="w-3.5 h-3.5" /> },
  { id: "photo", label: "Photo", typePath: "/media/image", icon: <Camera className="w-3.5 h-3.5" /> },
  { id: "link", label: "Web Link", typePath: "/link", icon: <Globe className="w-3.5 h-3.5" /> },
  { id: "memo", label: "Text Note", typePath: "/memo/personal", icon: <Lock className="w-3.5 h-3.5" /> },
];

function detectInitialArchetypeId(card: CardData): string {
  const typePath = (card.entity?.typePath || card.save.typePath || "").toLowerCase();
  const coreType = (card.entity?.coreType || "").toUpperCase();
  const tags = (card.save.autoTags || []).map((t) => t.toLowerCase());

  if (typePath === "/memo/list" || typePath === "/memo/checklist" || tags.includes("checklist")) {
    return "checklist";
  }

  if (typePath.startsWith("/travel") || typePath.includes("transit") || coreType === "TRAVEL") {
    return "travel";
  }

  if (typePath.startsWith("/person") || coreType === "CREATOR") {
    return "creator";
  }

  if (typePath === "/media/image" || typePath.includes("photo") || typePath.includes("image")) {
    return "photo";
  }

  if (typePath === "/link" || typePath.startsWith("/link") || typePath.includes("article/web") || coreType === "LINK") {
    return "link";
  }

  if (typePath.includes("quote") || typePath.startsWith("/quote") || typePath.startsWith("/culture/quote")) {
    return "quote";
  }

  if (card.save.isPrivateMemo || !card.entity) {
    return "memo";
  }

  if (typePath.startsWith("/style/outfit") || typePath.includes("outfit") || tags.includes("outfit")) {
    return "outfit";
  }
  if (typePath.includes("/media/music/song") || typePath.includes("track")) {
    return "song";
  }
  if (typePath.includes("vinyl") || typePath.includes("music") || typePath.includes("album") || coreType === "VINYL" || coreType === "MUSIC") {
    return "album";
  }
  if (typePath.includes("videogame") || typePath.includes("game") || coreType === "VIDEOGAME") {
    return "videogame";
  }
  if (typePath.includes("film") || typePath.includes("movie") || coreType === "MEDIA") {
    return "cinema";
  }
  if (typePath.includes("watch")) {
    return "watch";
  }
  if (typePath.includes("garment") || typePath.includes("apparel") || typePath.includes("clothing") || tags.includes("garment")) {
    return "garment";
  }
  if (typePath.includes("cosmetics") || typePath.includes("skincare") || typePath.includes("beauty")) {
    return "cosmetics";
  }
  if (typePath.includes("electronics") || typePath.includes("hardware") || typePath.includes("gadget")) {
    return "electronics";
  }
  if (typePath.includes("software") || typePath.startsWith("/product/software")) {
    return "software_app";
  }
  if (typePath.includes("wine") || typePath.includes("beverage")) {
    return "wine";
  }
  if (typePath.includes("recipe") || typePath.includes("culinary") || coreType === "CULINARY") {
    return "recipe";
  }
  if (typePath.includes("place") || typePath.includes("trail") || coreType === "PLACE") {
    return "place";
  }
  if (typePath.includes("art")) {
    return "art";
  }
  if (typePath.includes("book")) {
    return "book";
  }
  if (typePath.startsWith("/product") || coreType === "PRODUCT") {
    return "product";
  }
  return "book";
}

const QUOTE_HIDDEN_KEYS = ["text", "quote_text", "quotetext", "author", "speaker", "date", "year", "era", "work", "source", "publication"];

export function CardLightboxModal({
  card,
  isOpen,
  initialPresentation = "standard",
  onClose,
  creatorAffiliateTags,
  readOnly = false,
  suppressEscape = false,
  onConnect,
  onUnlink,
  onCardUpdated,
  onCardDeleted,
  onListUpdated,
  onNavigateToBoard,
  hasPrev = false,
  hasNext = false,
  positionLabel = null,
  onPrev,
  onNext,
  onSelectConnectedSave,
  hopHistory,
  onHopBack,
}: CardLightboxModalProps) {
  const [title, setTitle] = useState("");
  const [brandOrCreator, setBrandOrCreator] = useState("");
  const [summary, setSummary] = useState("");
  const [heroImageUrl, setHeroImageUrl] = useState("");
  const [isEditingDetails, setIsEditingDetails] = useState(false);
  const [personalNotes, setPersonalNotes] = useState("");
  const [activeArchetype, setActiveArchetype] = useState<string>("book");
  const [presentation, setPresentation] = useState<"standard" | "press">(initialPresentation);
  const [pressPalette, setPressPalette] = useState<PressPalette>(CURATED_CLOTH_PALETTES[0]);
  const [hasChangedArchetype, setHasChangedArchetype] = useState(false);
  const [isEditingType, setIsEditingType] = useState(false);
  const [customTypes, setCustomTypes] = useState<ArchetypeOption[]>([]);
  const [memberBoards, setMemberBoards] = useState<Array<{ id: string; title: string; slug: string }>>([]);
  const [isJsonDrawerOpen, setIsJsonDrawerOpen] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [copiedJson, setCopiedJson] = useState(false);
  const [isAddToListOpen, setIsAddToListOpen] = useState(false);
  const [wished, setWished] = useState(false);
  useEffect(() => {
    setWished(Boolean(card?.save.wishlist));
  }, [card?.save.id, card?.save.wishlist]);
  const [connections, setConnections] = useState<ConnectedItem[]>([]);
  const [inferredSuggestions, setInferredSuggestions] = useState<
    Array<{
      edgeId: string;
      relationType: string;
      confidence: number;
      item: { id: string; title: string; kind: string; primaryDomain: string | null };
    }>
  >([]);
  const [edgeActionBusyId, setEdgeActionBusyId] = useState<string | null>(null);
  const [promotingOwned, setPromotingOwned] = useState(false);
  const [promoteOwnedMsg, setPromoteOwnedMsg] = useState<string | null>(null);
  const [isWearHistoryOpen, setIsWearHistoryOpen] = useState(false);
  const [isKitPickerOpen, setIsKitPickerOpen] = useState(false);
  const [availableKits, setAvailableKits] = useState<Array<{ id: string; title: string; memberCount: number }>>([]);
  const [newKitTitle, setNewKitTitle] = useState("");
  const [kitBusy, setKitBusy] = useState(false);
  const [showAllWearLinks, setShowAllWearLinks] = useState(false);
  const [showAllAutoCoWear, setShowAllAutoCoWear] = useState(false);
  const [igCarouselIdx, setIgCarouselIdx] = useState(0);
  const touchStartRef = useRef<{ x: number; y: number } | null>(null);
  const { wearLinks, autoCoWearPairs, curatedPairs } = React.useMemo(
    () => partitionConnections(connections),
    [connections]
  );
  const [isMarkBoughtOpen, setIsMarkBoughtOpen] = useState(false);
  const [boughtPrice, setBoughtPrice] = useState("");
  const [boughtCurrency, setBoughtCurrency] = useState("CHF");
  const [boughtDate, setBoughtDate] = useState("");
  const [boughtRetailer, setBoughtRetailer] = useState("");
  const [boughtCategory, setBoughtCategory] = useState("Other");
  const [boughtOwnerScope, setBoughtOwnerScope] = useState<"home" | "personal">("home");
  const [boughtLocation, setBoughtLocation] = useState("");
  const [boughtLogToPurchaseHub, setBoughtLogToPurchaseHub] = useState(true);
  const [isMarkingBought, setIsMarkingBought] = useState(false);
  const [markBoughtError, setMarkBoughtError] = useState<string | null>(null);
  const [markBoughtResult, setMarkBoughtResult] = useState<{
    targetBoardSlug: string;
    purchaseHubSynced: boolean;
    purchaseHubError?: string;
  } | null>(null);
  const [relatedVaultItems, setRelatedVaultItems] = useState<
    Array<{
      targetSaveId: string;
      targetTitle: string;
      targetBrandOrCreator?: string | null;
      targetHeroImageUrl?: string | null;
      cosineSimilarity?: number;
    }>
  >([]);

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

  useEffect(() => {
    if (!isOpen || readOnly || !card || card.save.isPrivateMemo) {
      setRelatedVaultItems([]);
      return;
    }
    let cancelled = false;
    apiFetch(
      `/api/v1/graph/serendipity?saveId=${encodeURIComponent(card.save.id)}&limit=5`
    )
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (cancelled) return;
        if (Array.isArray(data?.recommendations)) {
          setRelatedVaultItems(
            data.recommendations.filter(
              (r: Record<string, unknown>) =>
                typeof r.targetSaveId === "string" &&
                typeof r.targetTitle === "string"
            )
          );
        } else {
          setRelatedVaultItems([]);
        }
      })
      .catch(() => {
        if (!cancelled) setRelatedVaultItems([]);
      });
    return () => {
      cancelled = true;
    };
  }, [isOpen, readOnly, card?.save.id, card?.save.isPrivateMemo]);

  const loadBoardMemberships = useCallback(
    (targetCard: CardData) => {
      if (readOnly) {
        setMemberBoards([]);
        return;
      }
      apiFetch(`/api/v1/lists/memberships?saveId=${encodeURIComponent(targetCard.save.id)}`)
        .then((r) => (r.ok ? r.json() : null))
        .then((data) => {
          if (Array.isArray(data?.boards)) {
            const matched = data.boards
              .filter((b: any) => b.isMember || b.isAutoMatched)
              .map((b: any) => ({ id: b.id, title: b.title, slug: b.slug }));
            setMemberBoards(matched);
          }
        })
        .catch(() => {});
    },
    [readOnly]
  );

  // Load custom types from ontology (owner-only)
  useEffect(() => {
    if (!isOpen || readOnly) return;
    let cancelled = false;
    apiFetch("/api/v1/types")
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (cancelled) return;
        if (Array.isArray(data?.types)) {
          const builtinPaths = new Set(BUILTIN_ARCHETYPES.map((a) => a.typePath.toLowerCase()));
          const extras: ArchetypeOption[] = data.types
            .filter((t: any) => (t.isCustom || t.userId) && t.typePath && !builtinPaths.has(String(t.typePath).toLowerCase()))
            .map((t: any) => ({
              id: `custom:${t.typePath}`,
              label: t.name,
              typePath: t.typePath,
              icon: <Sparkles className="w-3.5 h-3.5" />,
            }));
          setCustomTypes(extras);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [isOpen, readOnly]);

  const headingId = useId();
  const initializedKeyRef = useRef<string | null>(null);
  const [shareTarget, setShareTarget] = useState<CurioShareTarget | null>(null);

  useEffect(() => {
    if (isOpen) {
      setPresentation(initialPresentation);
    }
  }, [isOpen, initialPresentation, card?.save.id]);

  // Dynamic cover palette extraction when in Press Stage
  useEffect(() => {
    if (!isOpen || !card || presentation !== "press") return;
    let cancelled = false;
    const fallback = getDeterministicClothPalette(card, activeArchetype);
    setPressPalette(fallback);
    const imgUrl = resolveSameOriginImageUrl(heroImageUrl || card.entity?.heroImageUrl);
    if (!imgUrl) return;
    void extractPaletteFromImageUrl(imgUrl, fallback).then((pal) => {
      if (!cancelled) setPressPalette(pal);
    });
    return () => {
      cancelled = true;
    };
  }, [isOpen, card, presentation, activeArchetype, heroImageUrl]);

  // Sync connections when parent refreshes card.connections (e.g. after PairingModal completes)
  useEffect(() => {
    if (!isOpen || !card) return;
    if (card.connections !== undefined) {
      setConnections(card.connections);
    }
  }, [isOpen, card?.save.id, card?.connections]);

  // Detect initial archetype from card (only when opening, switching saveId, or upgrading readOnly -> owner)
  useEffect(() => {
    if (!isOpen || !card) {
      initializedKeyRef.current = null;
      setIsMarkBoughtOpen(false);
      setMarkBoughtError(null);
      setMarkBoughtResult(null);
      return;
    }
    const initKey = `${card.save.id}:${readOnly ? "ro" : "rw"}`;
    if (initializedKeyRef.current === initKey) {
      return;
    }
    initializedKeyRef.current = initKey;

    setTitle(card.save.privateTitle || card.entity?.title || "");
    setBrandOrCreator(card.entity?.brandOrCreator || "");
    setSummary(card.entity?.summary || "");
    setHeroImageUrl(card.entity?.heroImageUrl || "");
    setIsEditingDetails(false);
    setPersonalNotes(card.save.personalNotes || "");
    setIsEditingType(false);
    setHasChangedArchetype(false);
    setActiveArchetype(detectInitialArchetypeId(card));
    setPresentation(initialPresentation);
    setIsMarkBoughtOpen(false);
    setMarkBoughtError(null);
    setMarkBoughtResult(null);
    setIsWearHistoryOpen(false);
    setShowAllWearLinks(false);
    setShowAllAutoCoWear(false);
    setIgCarouselIdx(0);
    const ext = card.entity?.extendedAttributes as Record<string, unknown> | null | undefined;
    const primarySource = card.primarySource as Record<string, unknown> | null | undefined;
    setBoughtPrice(
      typeof card.entity?.priceCents === "number" && card.entity.priceCents > 0
        ? (card.entity.priceCents / 100).toFixed(2)
        : ""
    );
    setBoughtCurrency((card.entity?.currency || "CHF").toUpperCase());
    setBoughtDate(new Date().toISOString().slice(0, 10));
    setBoughtRetailer(
      typeof primarySource?.merchantName === "string" ? primarySource.merchantName : ""
    );
    setBoughtCategory(guessPurchaseHubCategory(card));
    setBoughtOwnerScope(ext?.ownerScope === "personal" ? "personal" : "home");
    setBoughtLocation(typeof ext?.location === "string" ? ext.location : "");
    setBoughtLogToPurchaseHub(true);
    loadBoardMemberships(card);

    // Load connections if not already hydrated on card
    let cancelled = false;
    if (card.connections !== undefined) {
      setConnections(card.connections);
    } else if (card.save.isPrivateMemo || readOnly) {
      setConnections([]);
    } else {
      apiFetch(`/api/v1/connections?saveId=${card.save.id}`)
        .then((res) => (res.ok ? res.json() : null))
        .then((data) => {
          if (!cancelled && data?.connections) {
            setConnections(data.connections);
          }
        })
        .catch(() => {});
    }

    setPromoteOwnedMsg(null);
    if (card.save.isPrivateMemo || readOnly) {
      setInferredSuggestions([]);
    } else {
      apiFetch(`/api/v1/edges?itemId=${encodeURIComponent(card.save.id)}`)
        .then((res) => (res.ok ? res.json() : null))
        .then((data) => {
          if (cancelled) return;
          const suggestions = Array.isArray(data?.partitioned?.inferredSuggestions)
            ? data.partitioned.inferredSuggestions
            : [];
          setInferredSuggestions(suggestions);
        })
        .catch(() => {
          if (!cancelled) setInferredSuggestions([]);
        });
    }
    return () => {
      cancelled = true;
    };
  }, [card, isOpen, readOnly, loadBoardMemberships]);

  const handleEdgeReview = async (edgeId: string, action: "confirm" | "dismiss") => {
    if (!card || edgeActionBusyId) return;
    setEdgeActionBusyId(edgeId);
    try {
      const res = await apiFetch(`/api/v1/edges/${encodeURIComponent(edgeId)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      });
      if (res.ok) {
        setInferredSuggestions((prev) => prev.filter((s) => s.edgeId !== edgeId));
        if (action === "confirm") {
          const connRes = await apiFetch(`/api/v1/connections?saveId=${card.save.id}`);
          if (connRes.ok) {
            const connData = await connRes.json().catch(() => null);
            if (connData?.connections) setConnections(connData.connections);
          }
        }
      }
    } finally {
      setEdgeActionBusyId(null);
    }
  };

  const handlePromoteOwned = async () => {
    if (!card || promotingOwned) return;
    setPromotingOwned(true);
    setPromoteOwnedMsg(null);
    try {
      const res = await apiFetch(`/api/v1/items/${encodeURIComponent(card.save.id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ stance: "owned" }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setPromoteOwnedMsg(data?.error || "Could not mark owned.");
        return;
      }
      setWished(false);
      setPromoteOwnedMsg(
        data?.purchaseHubSync
          ? "Marked owned · synced to Purchase Hub"
          : "Marked owned (queued for Purchase Hub)"
      );
      onCardUpdated?.({ ...card.save, wishlist: false }, card.entity);
    } finally {
      setPromotingOwned(false);
    }
  };

  const handleUnlinkConnection = async (connectionId: string) => {
    try {
      const res = await apiFetch(`/api/v1/connections?connectionId=${connectionId}`, {
        method: "DELETE",
      });
      if (res.ok) {
        setConnections((prev) => prev.filter((c) => c.connectionId !== connectionId));
        onUnlink?.(connectionId);
      }
    } catch (err) {
      console.error("Failed to delete connection:", err);
    }
  };

  // ESC + ArrowLeft / ArrowRight keyboard listener
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (!isOpen || suppressEscape || isAddToListOpen || Boolean(shareTarget)) return;
      if (e.key === "Escape") {
        onClose();
        return;
      }
      if (isEditingDetails) return;
      const active = document.activeElement as HTMLElement | null;
      if (
        active &&
        (active.tagName === "INPUT" ||
          active.tagName === "TEXTAREA" ||
          active.tagName === "SELECT" ||
          active.isContentEditable)
      ) {
        return;
      }
      if (e.key === "ArrowLeft" && hasPrev && onPrev) {
        e.preventDefault();
        onPrev();
      } else if (e.key === "ArrowRight" && hasNext && onNext) {
        e.preventDefault();
        onNext();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [
    isOpen,
    onClose,
    suppressEscape,
    isAddToListOpen,
    shareTarget,
    isEditingDetails,
    hasPrev,
    hasNext,
    onPrev,
    onNext,
  ]);

  if (!isOpen || !card) return null;

  const cardExt = card.entity?.extendedAttributes as Record<string, unknown> | null | undefined;
  const cardStructured = card.entity?.coreStructuredData as Record<string, unknown> | null | undefined;
  const isSyncedClosetOrPurchaseHub = Boolean(
    cardExt?.purchaseHubProductId || cardStructured?.closetId
  );

  const customFieldHiddenKeys: string[] = [];
  if (cardExt?.purchaseHubProductId) {
    customFieldHiddenKeys.push(
      "retailers",
      "firstbought",
      "lastbought",
      "warrantyuntil",
      "location",
      "modelnumber",
      "collections"
    );
  }
  if (activeArchetype === "garment" || activeArchetype === "outfit") {
    customFieldHiddenKeys.push(
      "timesworn",
      "lastworn",
      "inlaundry",
      "isfavorite",
      "isretired",
      "iswaterproof",
      "purchasedate",
      "datesworn",
      "weathercondition",
      "temperature",
      "subtype",
      "size",
      "season"
    );
  }
  if (activeArchetype === "quote") {
    customFieldHiddenKeys.push(...QUOTE_HIDDEN_KEYS);
  }
  if (activeArchetype === "book") {
    customFieldHiddenKeys.push(
      "author",
      "publisher",
      "isbn",
      "pagecount",
      "pages",
      "numberofpagesmedian",
      "releaseyear",
      "firstpublishyear",
      "rating"
    );
  }
  if (activeArchetype === "cinema") {
    customFieldHiddenKeys.push(
      "director",
      "distributor",
      "runtimeminutes",
      "cinematographer",
      "releaseyear",
      "year",
      "rating",
      "tmdbrating"
    );
  }
  if (activeArchetype === "recipe") {
    customFieldHiddenKeys.push("time", "complexity", "yieldservings");
  }
  const hasVisibleAttributes = hasVisibleCustomFields(
    card.save.userCustomValues,
    card.entity?.extendedAttributes,
    customFieldHiddenKeys
  );

  const allArchetypes: ArchetypeOption[] = [...BUILTIN_ARCHETYPES, ...customTypes];
  const currentArchetypeOption =
    allArchetypes.find((a) => a.id === activeArchetype) ||
    allArchetypes.find((a) => a.typePath === (card.entity?.typePath || card.save.typePath)) ||
    BUILTIN_ARCHETYPES[1];

  const handleSaveChanges = async () => {
    setIsSaving(true);
    try {
      const payload: Record<string, unknown> = {
        privateTitle: title.trim() || null,
        title: title.trim() || null,
        brandOrCreator: brandOrCreator.trim() || null,
        summary: summary.trim() || null,
        heroImageUrl: heroImageUrl.trim() || null,
        personalNotes: personalNotes.trim() || null,
      };
      if (hasChangedArchetype && currentArchetypeOption?.typePath) {
        payload.typePath = currentArchetypeOption.typePath;
      }

      const res = await apiFetch(`/api/v1/saves/${card.save.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      if (res.ok) {
        const updated = await res.json();
        if (card.entity && updated.entity) {
          Object.assign(card.entity, updated.entity);
        }
        onCardUpdated?.(updated.save, updated.entity);
        onClose();
      }
    } catch (err) {
      console.error("Failed to save card changes:", err);
    } finally {
      setIsSaving(false);
    }
  };

  const handleMarkBoughtSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!card) return;
    const trimmedPrice = boughtPrice.trim();
    const numericPrice = trimmedPrice === "" ? null : Number(trimmedPrice);
    if (numericPrice !== null && (Number.isNaN(numericPrice) || numericPrice < 0)) {
      setMarkBoughtError("Enter a valid non-negative price.");
      return;
    }
    setIsMarkingBought(true);
    setMarkBoughtError(null);
    try {
      const res = await apiFetch(`/api/v1/saves/${card.save.id}/mark-bought`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          price: numericPrice,
          currency: (boughtCurrency.trim() || "CHF").toUpperCase(),
          orderDate: boughtDate.trim() || undefined,
          retailer: boughtRetailer.trim() || undefined,
          category: boughtCategory || "Other",
          ownerScope: boughtOwnerScope,
          location: boughtLocation.trim() || undefined,
          notes: personalNotes.trim() || undefined,
          logToPurchaseHub: boughtLogToPurchaseHub,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setMarkBoughtError(data?.error || "Failed to mark item as bought.");
        return;
      }
      setWished(false);
      setIsMarkBoughtOpen(false);
      setMarkBoughtResult({
        targetBoardSlug: data.targetBoardSlug || "my-stuff",
        purchaseHubSynced: Boolean(data.purchaseHubSynced),
        purchaseHubError: data.purchaseHubError,
      });
      if (card.entity && data.entity) {
        Object.assign(card.entity, data.entity);
      }
      onCardUpdated?.(
        data.save || { ...card.save, wishlist: false, hasConvertedPurchase: true },
        data.entity
      );
      onListUpdated?.();
      loadBoardMemberships(card);
    } catch {
      setMarkBoughtError("Network error while promoting item.");
    } finally {
      setIsMarkingBought(false);
    }
  };

  const handleDelete = async () => {
    if (!confirm("Are you sure you want to delete this card from your library?")) return;

    setIsDeleting(true);
    try {
      const res = await apiFetch(`/api/v1/saves/${card.save.id}`, {
        method: "DELETE",
      });

      if (res.ok) {
        onCardDeleted?.(card.save.id);
        onClose();
      }
    } catch (err) {
      console.error("Failed to delete card:", err);
    } finally {
      setIsDeleting(false);
    }
  };

  const handleCopyShareLink = () => {
    if (typeof window !== "undefined") {
      const url = `${window.location.origin}${getApiUrl(`/card/${card.save.id}`)}`;
      navigator.clipboard.writeText(url);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2000);
    }
  };

  const handleCopyJson = () => {
    const jsonLd = {
      "@context": "https://schema.org",
      "@type": card.entity?.coreType || "Thing",
      name: card.entity?.title || card.save.privateTitle,
      description: card.entity?.summary,
      image: card.entity?.heroImageUrl,
      url: card.entity?.canonicalUrl,
      coreStructuredData: card.entity?.coreStructuredData,
      extendedAttributes: card.entity?.extendedAttributes,
    };
    navigator.clipboard.writeText(JSON.stringify(jsonLd, null, 2));
    setCopiedJson(true);
    setTimeout(() => setCopiedJson(false), 2000);
  };

  const previewEntity = card.entity
    ? {
        ...card.entity,
        typePath: hasChangedArchetype
          ? currentArchetypeOption.typePath
          : card.entity.typePath || currentArchetypeOption.typePath,
      }
    : null;

  const renderLeftStage = () => {
    switch (activeArchetype) {
      case "cinema":
        return <CinemaCulturalMode save={card.save} entity={previewEntity} primarySource={card.primarySource} creatorAffiliateTags={creatorAffiliateTags} />;
      case "book":
        return <BookCulturalMode save={card.save} entity={previewEntity} primarySource={card.primarySource} creatorAffiliateTags={creatorAffiliateTags} />;
      case "album":
      case "song":
      case "vinyl":
        return (
          <VinylCulturalMode
            save={card.save}
            entity={previewEntity}
            primarySource={card.primarySource}
            creatorAffiliateTags={creatorAffiliateTags}
            readOnly={readOnly}
            onVinylUpdated={(patch) => {
              const nextCustom = {
                ...(card.save.userCustomValues || {}),
                owned: patch.isOwned,
              };
              onCardUpdated?.({ ...card.save, userCustomValues: nextCustom }, card.entity);
            }}
            onQuickLink={onConnect ? () => onConnect(card) : undefined}
          />
        );
      case "videogame":
        return (
          <GameCulturalMode
            save={card.save}
            entity={previewEntity}
            primarySource={card.primarySource}
            creatorAffiliateTags={creatorAffiliateTags}
            readOnly={readOnly}
            onGameUpdated={(patch) => {
              const nextCustom = {
                ...(card.save.userCustomValues || {}),
                ...(patch.playStatus !== undefined ? { playStatus: patch.playStatus } : {}),
                ...(patch.hoursPlayed !== undefined ? { hoursPlayed: patch.hoursPlayed } : {}),
                ...(patch.ownedPlatform !== undefined ? { ownedPlatform: patch.ownedPlatform } : {}),
              };
              onCardUpdated?.({ ...card.save, userCustomValues: nextCustom }, card.entity);
            }}
            onQuickLink={onConnect ? () => onConnect(card) : undefined}
          />
        );
      case "software_app":
        return previewEntity ? (
          <SoftwareAppCard
            save={card.save}
            entity={previewEntity as any}
            primarySource={card.primarySource}
            creatorAffiliateTags={creatorAffiliateTags}
          />
        ) : (
          <PrivateMemoCard save={card.save} />
        );
      case "outfit":
        return previewEntity ? (
          <OutfitCard
            save={card.save}
            entity={previewEntity as any}
            primarySource={card.primarySource}
            creatorAffiliateTags={creatorAffiliateTags}
          />
        ) : (
          <PrivateMemoCard save={card.save} />
        );
      case "garment":
        return previewEntity ? (
          <GarmentCard
            save={card.save}
            entity={previewEntity as any}
            primarySource={card.primarySource}
            creatorAffiliateTags={creatorAffiliateTags}
            wearLinkCount={wearLinks.length}
          />
        ) : (
          <PrivateMemoCard save={card.save} />
        );
      case "cosmetics":
        return previewEntity ? (
          <CosmeticsCard
            save={card.save}
            entity={previewEntity as any}
            primarySource={card.primarySource}
            creatorAffiliateTags={creatorAffiliateTags}
          />
        ) : (
          <PrivateMemoCard save={card.save} />
        );
      case "electronics":
        return previewEntity ? (
          <ElectronicsCard
            save={card.save}
            entity={previewEntity as any}
            primarySource={card.primarySource}
            creatorAffiliateTags={creatorAffiliateTags}
          />
        ) : (
          <PrivateMemoCard save={card.save} />
        );
      case "watch":
      case "product":
        return previewEntity ? (
          <ProductCard
            save={card.save}
            entity={previewEntity as any}
            primarySource={card.primarySource}
            creatorAffiliateTags={creatorAffiliateTags}
          />
        ) : (
          <PrivateMemoCard save={card.save} />
        );
      case "recipe":
        return <RecipeCulturalMode save={card.save} entity={previewEntity} primarySource={card.primarySource} />;
      case "place":
        return <PlaceCulturalMode save={card.save} entity={previewEntity} primarySource={card.primarySource} />;
      case "wine":
        return (
          <WineSommelierMode
            save={card.save}
            entity={previewEntity as any}
            primarySource={card.primarySource}
            creatorAffiliateTags={creatorAffiliateTags}
            readOnly={readOnly}
            onWineUpdated={(patch) => {
              const nextCustom = {
                ...(card.save.userCustomValues || {}),
                ...(patch.bottleQty !== undefined ? { bottleQty: patch.bottleQty } : {}),
                ...(patch.tastingLogs !== undefined ? { tastingLogs: patch.tastingLogs } : {}),
                ...(patch.cellarEvents !== undefined ? { cellarEvents: patch.cellarEvents } : {}),
              };
              onCardUpdated?.({ ...card.save, userCustomValues: nextCustom }, card.entity);
            }}
            onQuickLink={onConnect ? () => onConnect(card) : undefined}
          />
        );
      case "art":
        return (
          <GalleryPlateMode
            save={card.save}
            entity={previewEntity as any}
            primarySource={card.primarySource}
            readOnly={readOnly}
            onArtworkUpdated={(patch) => {
              if (patch.card) {
                onCardUpdated?.(patch.card.save, patch.card.entity);
                return;
              }
              const nextCustom = {
                ...(card.save.userCustomValues || {}),
                ...(patch.seenInPerson !== undefined ? { seenInPerson: patch.seenInPerson } : {}),
              };
              onCardUpdated?.({ ...card.save, userCustomValues: nextCustom }, card.entity);
            }}
            onArtistLinked={() => {
              apiFetch(`/api/v1/connections?saveId=${card.save.id}`)
                .then((res) => (res.ok ? res.json() : null))
                .then((data) => {
                  if (data?.connections) setConnections(data.connections);
                })
                .catch(() => {});
            }}
            onQuickLink={onConnect ? () => onConnect(card) : undefined}
          />
        );
      case "quote":
        return (
          <QuoteCard
            save={card.save}
            entity={previewEntity as any}
            primarySource={card.primarySource}
            creatorAffiliateTags={creatorAffiliateTags}
          />
        );
      case "checklist":
        return (
          <ChecklistCard
            save={card.save}
            entity={previewEntity as any}
            primarySource={card.primarySource}
            creatorAffiliateTags={creatorAffiliateTags}
          />
        );
      case "travel":
        return (
          <TravelPassCard
            save={card.save}
            entity={previewEntity as any}
            primarySource={card.primarySource}
            creatorAffiliateTags={creatorAffiliateTags}
          />
        );
      case "creator":
        return (
          <CreatorProfileCard
            save={card.save}
            entity={previewEntity as any}
            primarySource={card.primarySource}
            creatorAffiliateTags={creatorAffiliateTags}
          />
        );
      case "photo":
        return (
          <PhotoCard
            save={card.save}
            entity={previewEntity as any}
            primarySource={card.primarySource}
            creatorAffiliateTags={creatorAffiliateTags}
          />
        );
      case "link":
        return (
          <WebLinkCard
            save={card.save}
            entity={previewEntity as any}
            primarySource={card.primarySource}
            creatorAffiliateTags={creatorAffiliateTags}
          />
        );
      case "memo":
        return <PrivateMemoCard save={card.save} />;
      default:
        if (currentArchetypeOption.typePath.startsWith("/product") && previewEntity) {
          return (
            <ProductCard
              save={card.save}
              entity={previewEntity as any}
              primarySource={card.primarySource}
              creatorAffiliateTags={creatorAffiliateTags}
            />
          );
        }
        return <BookCulturalMode save={card.save} entity={previewEntity} primarySource={card.primarySource} creatorAffiliateTags={creatorAffiliateTags} />;
    }
  };

  const titleInputId = `${headingId}-title`;
  const notesInputId = `${headingId}-notes`;

  const typeSwitcher = (
    <>
      {/* Prominent Active Type Badge + Edit Type Toggle */}
      <div className="mb-4 shrink-0">
        <div className="flex items-center justify-between gap-2">
          <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full text-xs font-semibold bg-[var(--brand)] text-[var(--brand-foreground)]">
            <span aria-hidden="true">{currentArchetypeOption.icon}</span>
            <span>{currentArchetypeOption.label}</span>
          </div>

          {!readOnly && (
            <button
              type="button"
              data-testid="edit-type-toggle"
              onClick={() => setIsEditingType((prev) => !prev)}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-mono font-medium text-neutral-600 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-neutral-100 bg-white/80 dark:bg-neutral-900/80 border border-neutral-200 dark:border-neutral-800 transition cursor-pointer"
            >
              <Pencil className="w-3 h-3" aria-hidden="true" />
              <span>{isEditingType ? "Done" : "Edit Type"}</span>
            </button>
          )}
        </div>

        {!readOnly && isEditingType && (
          <div className="mt-2.5 p-2.5 rounded-2xl bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 flex flex-wrap gap-1.5 animate-in fade-in duration-150">
            {allArchetypes.map((arch) => (
              <button
                key={arch.id}
                data-archetype-btn={arch.id}
                type="button"
                onClick={() => {
                  setActiveArchetype(arch.id);
                  setHasChangedArchetype(true);
                  setIsEditingType(false);
                }}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium whitespace-nowrap transition cursor-pointer ${
                  activeArchetype === arch.id
                    ? "bg-[var(--brand)] text-[var(--brand-foreground)]"
                    : "bg-neutral-50 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 text-neutral-600 dark:text-neutral-300 hover:text-neutral-900"
                }`}
              >
                <span aria-hidden="true">{arch.icon}</span>
                <span>{arch.label}</span>
              </button>
            ))}
          </div>
        )}
      </div>

    </>
  );

  const rightPane = (
    <div className="md:col-span-6 flex flex-col p-4 sm:p-6 md:overflow-y-auto overscroll-contain space-y-6">
      {markBoughtResult && (
        <div
          data-testid="mark-bought-confirmation"
          className="p-3 rounded-2xl border border-emerald-200 dark:border-emerald-800/60 bg-emerald-50/80 dark:bg-emerald-950/30 text-xs flex flex-wrap items-center justify-between gap-2"
        >
          <div className="text-emerald-900 dark:text-emerald-200">
            <span className="font-semibold">Promoted to My Stuff.</span>{" "}
            <span className="text-emerald-700 dark:text-emerald-300">
              {markBoughtResult.purchaseHubSynced
                ? "Logged in Purchase Hub."
                : markBoughtResult.purchaseHubError
                ? `Saved in Curio (Purchase Hub note: ${markBoughtResult.purchaseHubError}).`
                : "Saved in Curio."}
            </span>
          </div>
          {onNavigateToBoard && (
            <button
              type="button"
              data-testid="mark-bought-open-board"
              onClick={() => onNavigateToBoard(markBoughtResult.targetBoardSlug)}
              className="px-2.5 py-1 rounded-xl font-semibold bg-emerald-700 text-white hover:bg-emerald-800 transition cursor-pointer"
            >
              Open board →
            </button>
          )}
        </div>
      )}

      {!readOnly && isMarkBoughtOpen && (
        <form
          onSubmit={handleMarkBoughtSubmit}
          data-testid="mark-bought-form"
          className="p-3.5 rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-neutral-950/60 space-y-3 text-xs"
        >
          <div className="flex items-center justify-between">
            <span className="font-mono text-xs uppercase tracking-wider font-bold text-neutral-500">
              Bought it → Promote to My Stuff
            </span>
            <button
              type="button"
              onClick={() => setIsMarkBoughtOpen(false)}
              className="text-xs text-neutral-400 hover:text-neutral-700 dark:hover:text-neutral-200 cursor-pointer"
            >
              Close
            </button>
          </div>
          {markBoughtError && (
            <p className="text-xs text-rose-600 dark:text-rose-400 font-medium">
              {markBoughtError}
            </p>
          )}
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
            <div>
              <label className="block text-xs font-mono uppercase tracking-wider text-neutral-400 mb-1">
                Price
              </label>
              <input
                type="number"
                step="0.01"
                min="0"
                data-testid="mark-bought-price"
                value={boughtPrice}
                onChange={(e) => setBoughtPrice(e.target.value)}
                placeholder="0.00"
                className="w-full px-2.5 py-1.5 rounded-xl bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 text-neutral-900 dark:text-neutral-100 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-mono uppercase tracking-wider text-neutral-400 mb-1">
                Currency
              </label>
              <input
                type="text"
                maxLength={3}
                value={boughtCurrency}
                onChange={(e) => setBoughtCurrency(e.target.value.toUpperCase())}
                className="w-full px-2.5 py-1.5 rounded-xl bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 text-neutral-900 dark:text-neutral-100 font-mono uppercase focus:outline-none"
              />
            </div>
            <div className="col-span-2 sm:col-span-1">
              <label className="block text-xs font-mono uppercase tracking-wider text-neutral-400 mb-1">
                Order Date
              </label>
              <input
                type="date"
                value={boughtDate}
                onChange={(e) => setBoughtDate(e.target.value)}
                className="w-full px-2.5 py-1.5 rounded-xl bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 text-neutral-900 dark:text-neutral-100 focus:outline-none"
              />
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <div>
              <label className="block text-xs font-mono uppercase tracking-wider text-neutral-400 mb-1">
                Retailer / Merchant
              </label>
              <input
                type="text"
                data-testid="mark-bought-retailer"
                value={boughtRetailer}
                onChange={(e) => setBoughtRetailer(e.target.value)}
                placeholder="e.g. Vitra, Galaxus..."
                className="w-full px-2.5 py-1.5 rounded-xl bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 text-neutral-900 dark:text-neutral-100 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-mono uppercase tracking-wider text-neutral-400 mb-1">
                Category
              </label>
              <select
                data-testid="mark-bought-category"
                value={boughtCategory}
                onChange={(e) => setBoughtCategory(e.target.value)}
                className="w-full px-2.5 py-1.5 rounded-xl bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 text-neutral-900 dark:text-neutral-100 focus:outline-none"
              >
                {PURCHASE_HUB_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <div>
              <label className="block text-xs font-mono uppercase tracking-wider text-neutral-400 mb-1">
                Owner
              </label>
              <select
                value={boughtOwnerScope}
                onChange={(e) => setBoughtOwnerScope(e.target.value === "personal" ? "personal" : "home")}
                className="w-full px-2.5 py-1.5 rounded-xl bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 text-neutral-900 dark:text-neutral-100 focus:outline-none"
              >
                <option value="home">home</option>
                <option value="personal">personal</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-mono uppercase tracking-wider text-neutral-400 mb-1">
                Room / Location (optional)
              </label>
              <input
                type="text"
                value={boughtLocation}
                onChange={(e) => setBoughtLocation(e.target.value)}
                placeholder="e.g. Living room, Study"
                className="w-full px-2.5 py-1.5 rounded-xl bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 text-neutral-900 dark:text-neutral-100 focus:outline-none"
              />
            </div>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <label className="inline-flex items-center gap-2 text-xs text-neutral-700 dark:text-neutral-300 cursor-pointer">
              <input
                type="checkbox"
                data-testid="mark-bought-log-ph"
                checked={boughtLogToPurchaseHub}
                onChange={(e) => setBoughtLogToPurchaseHub(e.target.checked)}
                className="rounded border-neutral-300 dark:border-neutral-700"
              />
              <span>Log in Purchase Hub</span>
            </label>
            <button
              type="submit"
              data-testid="mark-bought-submit"
              disabled={isMarkingBought}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl font-semibold bg-emerald-600 text-white hover:bg-emerald-700 disabled:opacity-50 transition cursor-pointer"
            >
              {isMarkingBought ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <Check className="w-3.5 h-3.5" aria-hidden="true" />
              )}
              <span>Confirm Purchase</span>
            </button>
          </div>
        </form>
      )}
      {/* Editable Title & Inline Entity Metadata Editor */}
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          {readOnly ? (
            <span className="block text-xs font-mono uppercase tracking-wider text-neutral-400 font-bold">
              Curated Item
            </span>
          ) : (
            <label
              htmlFor={titleInputId}
              className="block text-xs font-mono uppercase tracking-wider text-neutral-400 font-bold"
            >
              Curator Title
            </label>
          )}
          {!readOnly && !card.save.isPrivateMemo && (
            <button
              type="button"
              data-testid="edit-card-details-toggle"
              onClick={() => setIsEditingDetails((prev) => !prev)}
              className="inline-flex items-center gap-1 text-xs font-mono text-neutral-500 hover:text-neutral-900 dark:hover:text-neutral-100 transition cursor-pointer"
            >
              <Pencil className="w-3 h-3" aria-hidden="true" />
              <span>{isEditingDetails ? "Hide Details" : "Edit Card Details"}</span>
            </button>
          )}
        </div>
        {readOnly ? (
          <div className="space-y-1.5">
            <h2 className="text-xl sm:text-2xl font-serif font-bold text-neutral-900 dark:text-neutral-50 pb-1 border-b border-neutral-200 dark:border-neutral-800">
              {title || card.entity?.title || "Untitled Curio"}
            </h2>
            {brandOrCreator && (
              <p className="text-xs font-medium text-neutral-500 dark:text-neutral-400">
                {brandOrCreator}
              </p>
            )}
            {summary && (
              <p className="text-xs font-serif leading-relaxed text-neutral-700 dark:text-neutral-300 pt-1">
                {summary}
              </p>
            )}
          </div>
        ) : (
          <input
            id={titleInputId}
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Give this curation a personal title..."
            className="w-full text-xl sm:text-2xl font-serif font-bold text-neutral-900 dark:text-neutral-50 bg-transparent border-b border-neutral-200 dark:border-neutral-800 focus:border-neutral-400 focus:outline-none pb-1"
          />
        )}
        {!readOnly && isEditingDetails && (
          <div className="grid grid-cols-1 gap-2.5 p-3 rounded-2xl bg-neutral-50 dark:bg-neutral-950/60 border border-neutral-200 dark:border-neutral-800 text-xs">
            <div>
              <label className="block text-xs font-mono uppercase tracking-wider text-neutral-400 mb-1">
                Creator / Director / Author / Artist / Location
              </label>
              <input
                type="text"
                value={brandOrCreator}
                onChange={(e) => setBrandOrCreator(e.target.value)}
                placeholder="e.g. Alejandro G. Iñárritu, Enrique Morente..."
                className="w-full px-2.5 py-1.5 rounded-xl bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 text-neutral-900 dark:text-neutral-100 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-mono uppercase tracking-wider text-neutral-400 mb-1">
                Cover / Poster Image URL
              </label>
              <input
                type="text"
                value={heroImageUrl}
                onChange={(e) => setHeroImageUrl(e.target.value)}
                placeholder="https://..."
                className="w-full px-2.5 py-1.5 rounded-xl bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 text-neutral-900 dark:text-neutral-100 font-mono text-xs focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-mono uppercase tracking-wider text-neutral-400 mb-1">
                Summary / Description
              </label>
              <textarea
                rows={2}
                value={summary}
                onChange={(e) => setSummary(e.target.value)}
                placeholder="Brief editorial summary..."
                className="w-full px-2.5 py-1.5 rounded-xl bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 text-neutral-900 dark:text-neutral-100 focus:outline-none"
              />
            </div>
          </div>
        )}
        {!readOnly && !card.save.isPrivateMemo && !isSyncedClosetOrPurchaseHub && (
          <div className="flex justify-start">
            <DisambiguationBar
              saveId={card.save.id}
              candidates={card.save.candidateFallbacks || []}
              initialQuery={title}
              alwaysShowTrigger
              onSwapped={async () => {
                try {
                  const res = await apiFetch(`/api/v1/saves/${encodeURIComponent(card.save.id)}`);
                  if (res.ok) {
                    const data = await res.json();
                    if (data?.save) {
                      onCardUpdated?.(data.save, data.entity);
                      return;
                    }
                  }
                } catch {
                  // Non-fatal fallback
                }
                onCardUpdated?.(card.save);
              }}
            />
          </div>
        )}
      </div>

      {/* Editable Personal Notes (owner-only unless explicitly populated) */}
      {(!readOnly || Boolean(personalNotes)) && (
        <div>
          {readOnly ? (
            <>
              <span className="block text-xs font-mono uppercase tracking-wider text-neutral-400 font-bold mb-1">
                Curator Notes
              </span>
              <p className="text-xs font-serif leading-relaxed p-3 rounded-2xl bg-neutral-50 dark:bg-neutral-950/60 border border-neutral-200 dark:border-neutral-800 text-neutral-800 dark:text-neutral-200">
                {personalNotes}
              </p>
            </>
          ) : (
            <>
              <label
                htmlFor={notesInputId}
                className="block text-xs font-mono uppercase tracking-wider text-neutral-400 font-bold mb-1"
              >
                Personal Reflections & Tasting Notes
              </label>
              <textarea
                id={notesInputId}
                rows={4}
                value={personalNotes}
                onChange={(e) => setPersonalNotes(e.target.value)}
                placeholder="Where were you? What did it evoke? Unfiltered personal memory..."
                className="w-full text-xs font-serif leading-relaxed p-3 rounded-2xl bg-neutral-50 dark:bg-neutral-950/60 border border-neutral-200 dark:border-neutral-800 text-neutral-800 dark:text-neutral-200 focus:outline-none focus:ring-1 focus:ring-neutral-400"
              />
            </>
          )}
        </div>
      )}

      {/* Curated Board Memberships */}
      {(!readOnly || memberBoards.length > 0) && (
        <div>
          <span className="block text-xs font-mono uppercase tracking-wider text-neutral-400 font-bold mb-2">
            Curated Board Memberships
          </span>

          <div className="flex flex-wrap items-center gap-1.5">
            {memberBoards.map((board) => (
              <span
                key={board.id}
                className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-medium bg-[var(--brand)] text-[var(--brand-foreground)]"
              >
                <BookmarkCheck className="w-3 h-3" aria-hidden="true" />
                <span>{board.title}</span>
              </span>
            ))}
            {!readOnly && (
              <button
                type="button"
                onClick={() => setIsAddToListOpen(true)}
                className="inline-flex items-center gap-1 px-3 py-1 rounded-full text-xs font-medium bg-neutral-100 dark:bg-neutral-800 text-neutral-700 dark:text-neutral-300 hover:border-neutral-400 border border-dashed border-neutral-300 dark:border-neutral-700 transition cursor-pointer"
              >
                <FolderPlus className="w-3.5 h-3.5 text-neutral-500" aria-hidden="true" />
                <span>+ Manage Boards</span>
              </button>
            )}
          </div>
        </div>
      )}

      {/* Curated Synaptic Pairs */}
      {(curatedPairs.length > 0 || (!readOnly && !card.save.isPrivateMemo && Boolean(onConnect))) && (
        <div>
          <span className="block text-xs font-mono uppercase tracking-wider text-neutral-400 font-bold mb-2">
            Synaptic Memory Pairs ({curatedPairs.length})
          </span>
          <div className="flex flex-wrap items-center gap-1.5">
            {curatedPairs.map((conn) => (
              <SynapsePill
                key={conn.connectionId}
                connection={conn}
                onUnlink={!readOnly && (onConnect || onUnlink) ? handleUnlinkConnection : undefined}
                onClick={() => {
                  if (onSelectConnectedSave) {
                    onSelectConnectedSave(conn.saveId);
                    return;
                  }
                  onClose();
                  const el = document.getElementById(`save-${conn.saveId}`);
                  if (el) {
                    el.scrollIntoView({ behavior: "smooth", block: "center" });
                    el.classList.add("ring-2", "ring-neutral-400");
                    setTimeout(() => el.classList.remove("ring-2", "ring-neutral-400"), 2000);
                  }
                }}
              />
            ))}
            {!readOnly && !card.save.isPrivateMemo && onConnect && (
              <button
                type="button"
                data-testid="lightbox-pair-btn"
                onClick={() => onConnect(card)}
                className="inline-flex items-center gap-1 px-3 py-1 rounded-full text-xs font-medium bg-neutral-100 dark:bg-neutral-800 text-neutral-700 dark:text-neutral-300 hover:border-neutral-400 border border-dashed border-neutral-300 dark:border-neutral-700 transition cursor-pointer"
              >
                <Link2 className="w-3.5 h-3.5 text-neutral-500" aria-hidden="true" />
                <span>+ Pair</span>
              </button>
            )}
            {!readOnly &&
              !card.save.isPrivateMemo &&
              ["product", "electronics", "garment", "software_app"].includes(activeArchetype) && (
                <button
                  type="button"
                  data-testid="lightbox-add-kit-btn"
                  onClick={async () => {
                    const nextOpen = !isKitPickerOpen;
                    setIsKitPickerOpen(nextOpen);
                    if (nextOpen && availableKits.length === 0) {
                      const res = await apiFetch("/api/v1/kits").catch(() => null);
                      if (res?.ok) {
                        const data = await res.json().catch(() => null);
                        if (Array.isArray(data?.kits)) setAvailableKits(data.kits);
                      }
                    }
                  }}
                  className="inline-flex items-center gap-1 px-3 py-1 rounded-full text-xs font-medium bg-[var(--well-surface)] text-foreground border border-[var(--gallery-hairline)] hover:border-foreground/30 transition-colors duration-150 cursor-pointer"
                >
                  <Layers className="w-3.5 h-3.5 text-[var(--brand)]" aria-hidden="true" />
                  <span>Add to Kit</span>
                </button>
              )}
          </div>
          {isKitPickerOpen && !readOnly && (
            <div
              data-testid="kit-picker-drawer"
              className="mt-2.5 p-3 rounded-xl bg-[var(--well-surface)] border border-[var(--gallery-hairline)] space-y-2 text-xs"
            >
              {availableKits.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {availableKits.map((k) => (
                    <button
                      key={k.id}
                      type="button"
                      disabled={kitBusy}
                      onClick={async () => {
                        setKitBusy(true);
                        try {
                          const r = await apiFetch("/api/v1/kits", {
                            method: "POST",
                            headers: { "Content-Type": "application/json" },
                            body: JSON.stringify({ kitId: k.id, memberItemId: card.save.id }),
                          });
                          if (r.ok) {
                            const connRes = await apiFetch(`/api/v1/connections?saveId=${card.save.id}`);
                            const connData = connRes.ok ? await connRes.json().catch(() => null) : null;
                            if (connData?.connections) setConnections(connData.connections);
                            setIsKitPickerOpen(false);
                          }
                        } finally {
                          setKitBusy(false);
                        }
                      }}
                      className="px-2.5 py-1 rounded-full bg-card border border-[var(--gallery-hairline)] hover:border-[var(--brand)] text-foreground transition-colors duration-150 cursor-pointer"
                    >
                      {k.title} ({k.memberCount})
                    </button>
                  ))}
                </div>
              )}
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  const t = newKitTitle.trim();
                  if (!t || kitBusy) return;
                  setKitBusy(true);
                  try {
                    const r = await apiFetch("/api/v1/kits", {
                      method: "POST",
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify({ title: t, memberItemIds: [card.save.id] }),
                    });
                    if (r.ok) {
                      const data = await r.json().catch(() => null);
                      if (data?.kit) setAvailableKits((prev) => [data.kit, ...prev]);
                      setNewKitTitle("");
                      setIsKitPickerOpen(false);
                    }
                  } finally {
                    setKitBusy(false);
                  }
                }}
                className="flex items-center gap-1.5"
              >
                <input
                  type="text"
                  value={newKitTitle}
                  onChange={(e) => setNewKitTitle(e.target.value)}
                  placeholder="New kit name (e.g. Travel Camera Kit)..."
                  className="flex-1 px-2.5 py-1 rounded bg-card border border-[var(--gallery-hairline)] text-foreground focus:outline-none focus-visible:ring-1 focus-visible:ring-[var(--brand)]"
                />
                <button
                  type="submit"
                  disabled={kitBusy || !newKitTitle.trim()}
                  className="px-2.5 py-1 rounded bg-[var(--brand)] text-[var(--brand-foreground)] font-medium disabled:opacity-50 cursor-pointer"
                >
                  Create
                </button>
              </form>
            </div>
          )}
        </div>
      )}

      {/* v2 Suggested Connections (Confirm / Dismiss) */}
      {!readOnly && inferredSuggestions.length > 0 && (
        <div
          data-testid="inferred-edges-panel"
          className="p-3 rounded-2xl bg-neutral-50 dark:bg-neutral-950/60 border border-neutral-200 dark:border-neutral-800 space-y-2 text-xs"
        >
          <span className="block text-xs font-mono uppercase tracking-wider text-neutral-400 font-bold">
            Suggested Connections ({inferredSuggestions.length})
          </span>
          <div className="divide-y divide-neutral-200/70 dark:divide-neutral-800">
            {inferredSuggestions.map((s) => {
              const relLabel =
                s.relationType === "MOUNTED_ON"
                  ? "Mounted on"
                  : s.relationType === "ACCESSORY_FOR"
                  ? "Accessory for"
                  : s.relationType === "USED_WITH"
                  ? "Used with"
                  : s.relationType === "COMPATIBLE_WITH"
                  ? "Compatible"
                  : s.relationType === "ABOUT"
                  ? "Referenced"
                  : s.relationType.toLowerCase().replace(/_/g, " ");
              const busy = edgeActionBusyId === s.edgeId;
              return (
                <div key={s.edgeId} className="py-1.5 first:pt-0 last:pb-0 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <span className="text-xs font-mono text-amber-600 dark:text-amber-400 mr-1.5">
                      {relLabel}
                    </span>
                    <span className="font-medium text-neutral-800 dark:text-neutral-200 truncate">
                      {s.item.title}
                    </span>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleEdgeReview(s.edgeId, "confirm")}
                      className="px-2 py-0.5 rounded-md text-xs font-medium bg-neutral-900 text-white dark:bg-neutral-100 dark:text-neutral-900 hover:opacity-90 disabled:opacity-50 transition-opacity duration-150 cursor-pointer"
                    >
                      Confirm
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleEdgeReview(s.edgeId, "dismiss")}
                      className="px-2 py-0.5 rounded-md text-xs font-medium border border-neutral-300 dark:border-neutral-700 text-neutral-600 dark:text-neutral-300 hover:bg-neutral-200/60 dark:hover:bg-neutral-800 disabled:opacity-50 transition-colors duration-150 cursor-pointer"
                    >
                      Dismiss
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Related in Vault (1024-dim semantic neighbors replacing /graph) */}
      {!readOnly && relatedVaultItems.length > 0 && (
        <div
          data-testid="related-in-vault-strip"
          className="pt-2 border-t border-border space-y-2"
        >
          <div className="flex items-center justify-between text-xs font-mono text-muted-foreground">
            <span className="font-semibold text-foreground">Related in Vault</span>
            <span>1024-dim semantic</span>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {relatedVaultItems.map((rel) => (
              <button
                key={rel.targetSaveId}
                type="button"
                onClick={() => {
                  if (onSelectConnectedSave) {
                    onSelectConnectedSave(rel.targetSaveId);
                  } else {
                    window.location.href = getApiUrl(
                      `/card/${encodeURIComponent(rel.targetSaveId)}`
                    );
                  }
                }}
                className="inline-flex items-center gap-2 px-2.5 py-1.5 rounded-[10px] bg-secondary text-foreground hover:opacity-90 transition-opacity text-xs max-w-full"
              >
                {rel.targetHeroImageUrl && (
                  <img
                    src={rel.targetHeroImageUrl}
                    alt=""
                    className="w-5 h-5 rounded object-cover shrink-0"
                  />
                )}
                <span className="font-medium truncate max-w-[180px]">
                  {rel.targetTitle}
                </span>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Closet Wear History (collapsed by default to keep Lightbox uncluttered) */}
      {(wearLinks.length > 0 || autoCoWearPairs.length > 0) && (
        <div
          data-testid="closet-wear-history-drawer"
          className="pt-2 border-t border-neutral-200 dark:border-neutral-800"
        >
          <button
            type="button"
            data-testid="closet-wear-history-toggle"
            aria-expanded={isWearHistoryOpen}
            onClick={() => setIsWearHistoryOpen((prev) => !prev)}
            className="flex items-center justify-between w-full text-xs font-mono text-neutral-600 dark:text-neutral-300 hover:text-neutral-900 dark:hover:text-neutral-100 transition-colors duration-150 cursor-pointer py-1"
          >
            <div className="flex items-center gap-1.5 min-w-0">
              <Shirt className="w-3.5 h-3.5 text-neutral-400 shrink-0" aria-hidden="true" />
              <span className="font-semibold">Closet Wear History</span>
              <span className="text-neutral-400 tabular-nums truncate">
                ·{" "}
                {[
                  wearLinks.length > 0
                    ? `${wearLinks.length} ${wearLinks.length === 1 ? "outfit" : "outfits"}`
                    : null,
                  autoCoWearPairs.length > 0
                    ? `${autoCoWearPairs.length} co-worn ${
                        autoCoWearPairs.length === 1 ? "piece" : "pieces"
                      }`
                    : null,
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </span>
            </div>
            {isWearHistoryOpen ? (
              <ChevronUp className="w-3.5 h-3.5 shrink-0 text-neutral-400" aria-hidden="true" />
            ) : (
              <ChevronDown className="w-3.5 h-3.5 shrink-0 text-neutral-400" aria-hidden="true" />
            )}
          </button>

          {isWearHistoryOpen && (
            <div className="mt-2.5 space-y-3 pl-1">
              {wearLinks.length > 0 && (
                <div>
                  <span className="block text-xs font-mono uppercase tracking-wider text-neutral-400 font-bold mb-1.5">
                    Outfits worn in ({wearLinks.length})
                  </span>
                  <div className="max-h-48 overflow-y-auto flex flex-wrap gap-1.5 pr-1">
                    {(showAllWearLinks ? wearLinks : wearLinks.slice(0, 12)).map((conn) => (
                      <SynapsePill
                        key={conn.connectionId}
                        connection={conn}
                        onClick={() => {
                          if (onSelectConnectedSave) {
                            onSelectConnectedSave(conn.saveId);
                            return;
                          }
                          onClose();
                          const el = document.getElementById(`save-${conn.saveId}`);
                          if (el) {
                            el.scrollIntoView({ behavior: "smooth", block: "center" });
                            el.classList.add("ring-2", "ring-neutral-400");
                            setTimeout(() => el.classList.remove("ring-2", "ring-neutral-400"), 2000);
                          }
                        }}
                      />
                    ))}
                  </div>
                  {wearLinks.length > 12 && !showAllWearLinks && (
                    <button
                      type="button"
                      onClick={() => setShowAllWearLinks(true)}
                      className="mt-1.5 text-xs font-mono text-neutral-500 hover:text-neutral-900 dark:hover:text-neutral-100 underline underline-offset-2 cursor-pointer"
                    >
                      Show all {wearLinks.length} outfits
                    </button>
                  )}
                </div>
              )}

              {autoCoWearPairs.length > 0 && (
                <div>
                  <span className="block text-xs font-mono uppercase tracking-wider text-neutral-400 font-bold mb-1.5">
                    Co-worn pieces ({autoCoWearPairs.length})
                  </span>
                  <div className="max-h-48 overflow-y-auto flex flex-wrap gap-1.5 pr-1">
                    {(showAllAutoCoWear ? autoCoWearPairs : autoCoWearPairs.slice(0, 12)).map((conn) => (
                      <SynapsePill
                        key={conn.connectionId}
                        connection={conn}
                        onClick={() => {
                          if (onSelectConnectedSave) {
                            onSelectConnectedSave(conn.saveId);
                            return;
                          }
                          onClose();
                          const el = document.getElementById(`save-${conn.saveId}`);
                          if (el) {
                            el.scrollIntoView({ behavior: "smooth", block: "center" });
                            el.classList.add("ring-2", "ring-neutral-400");
                            setTimeout(() => el.classList.remove("ring-2", "ring-neutral-400"), 2000);
                          }
                        }}
                      />
                    ))}
                  </div>
                  {autoCoWearPairs.length > 12 && !showAllAutoCoWear && (
                    <button
                      type="button"
                      onClick={() => setShowAllAutoCoWear(true)}
                      className="mt-1.5 text-xs font-mono text-neutral-500 hover:text-neutral-900 dark:hover:text-neutral-100 underline underline-offset-2 cursor-pointer"
                    >
                      Show all {autoCoWearPairs.length} co-worn pieces
                    </button>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Instagram Archive Metadata */}
      {(() => {
        const ext = card.entity?.extendedAttributes as Record<string, any> | null | undefined;
        const ig = ext?.instagram as Record<string, any> | undefined;
        if (!ig) return null;
        const permalink = isSafeHttpOrRelativeUrl(ig.permalink) ? ig.permalink : null;
        const collections = Array.isArray(ig.collections) ? ig.collections : [];
        const externalLinks = Array.isArray(ig.externalLinks)
          ? ig.externalLinks.filter((u: unknown): u is string => isSafeHttpOrRelativeUrl(u))
          : [];
        const captionText = typeof ig.caption === "string" ? ig.caption.trim() : "";
        return (
          <div
            data-testid="instagram-archive-metadata"
            className="p-3 rounded-2xl bg-neutral-50 dark:bg-neutral-950/60 border border-neutral-200 dark:border-neutral-800 space-y-2.5 text-xs"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-mono uppercase tracking-wider text-neutral-400 font-bold">
                Instagram Archive {ig.authorUsername ? `· @${ig.authorUsername}` : ""}
              </span>
              {permalink && (
                <a
                  href={permalink}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 text-xs font-mono text-neutral-700 dark:text-neutral-200 hover:underline"
                >
                  <span>Open on Instagram</span>
                  <ExternalLink className="w-3 h-3" aria-hidden="true" />
                </a>
              )}
            </div>

            {collections.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {collections.map((c: any, idx: number) => (
                  <span
                    key={`${c?.id || idx}`}
                    className="px-2 py-0.5 rounded-full text-xs font-mono bg-neutral-200/70 dark:bg-neutral-800 text-neutral-700 dark:text-neutral-300"
                  >
                    {String(c?.name || c)}
                  </span>
                ))}
              </div>
            )}

            {externalLinks.length > 0 && (
              <div className="space-y-1">
                <span className="block text-xs font-mono uppercase tracking-wider text-neutral-400">
                  Preserved Links
                </span>
                <div className="flex flex-col gap-1">
                  {externalLinks.map((url: string) => (
                    <a
                      key={url}
                      href={url}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 text-xs font-mono text-blue-600 dark:text-blue-400 hover:underline truncate"
                    >
                      <ExternalLink className="w-3 h-3 shrink-0" aria-hidden="true" />
                      <span className="truncate">{url}</span>
                    </a>
                  ))}
                </div>
              </div>
            )}

            {captionText && (
              <details className="pt-1">
                <summary className="text-xs font-mono text-neutral-500 hover:text-neutral-900 dark:hover:text-neutral-100 cursor-pointer select-none">
                  Original Instagram Caption
                </summary>
                <p className="mt-1.5 text-xs leading-relaxed text-neutral-700 dark:text-neutral-300 whitespace-pre-wrap break-words max-h-40 overflow-y-auto">
                  {captionText}
                </p>
              </details>
            )}
          </div>
        );
      })()}

      {/* Purchase Hub Ownership Metadata */}
      {(() => {
        const ext = card.entity?.extendedAttributes as Record<string, unknown> | null | undefined;
        if (!ext?.purchaseHubProductId) return null;
        const retailers = Array.isArray(ext.retailers)
          ? ext.retailers.map(String).filter(Boolean).join(", ")
          : typeof ext.retailers === "string"
          ? ext.retailers
          : "";
        const purchaseDate =
          typeof ext.lastBought === "string" && ext.lastBought
            ? ext.lastBought
            : typeof ext.firstBought === "string"
            ? ext.firstBought
            : "";
        const warrantyUntil = typeof ext.warrantyUntil === "string" ? ext.warrantyUntil : "";
        const location = typeof ext.location === "string" ? ext.location : "";
        const ownerScope = typeof ext.ownerScope === "string" ? ext.ownerScope : "";
        const modelNumber = typeof ext.modelNumber === "string" ? ext.modelNumber : "";
        const manualUrl = isSafeHttpOrRelativeUrl(ext.manualUrl) ? ext.manualUrl.trim() : null;
        return (
          <div
            data-testid="purchase-hub-metadata"
            className="p-3 rounded-2xl bg-neutral-50 dark:bg-neutral-950/60 border border-neutral-200 dark:border-neutral-800 space-y-2 text-xs"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-mono uppercase tracking-wider text-neutral-400 font-bold">
                Ownership &amp; Purchase Hub
              </span>
              <a
                href={`/my-stuff/item/${encodeURIComponent(String(ext.purchaseHubProductId))}`}
                target="_blank"
                rel="noreferrer"
                className="text-xs font-mono text-neutral-600 dark:text-neutral-300 hover:underline"
              >
                Open in My Stuff ↗
              </a>
            </div>
            <div className="grid grid-cols-2 gap-x-4 gap-y-1.5 text-xs">
              {retailers && (
                <div>
                  <span className="text-neutral-400 font-mono uppercase text-xs block">Retailer</span>
                  <span className="text-neutral-800 dark:text-neutral-200">{retailers}</span>
                </div>
              )}
              {purchaseDate && (
                <div>
                  <span className="text-neutral-400 font-mono uppercase text-xs block">Acquired</span>
                  <span className="text-neutral-800 dark:text-neutral-200 font-mono tabular-nums">{purchaseDate}</span>
                </div>
              )}
              {warrantyUntil && (
                <div>
                  <span className="text-neutral-400 font-mono uppercase text-xs block">Warranty Until</span>
                  <span className="text-emerald-700 dark:text-emerald-400 font-mono tabular-nums">{warrantyUntil}</span>
                </div>
              )}
              {location && (
                <div>
                  <span className="text-neutral-400 font-mono uppercase text-xs block">Location</span>
                  <span className="text-neutral-800 dark:text-neutral-200">{location}</span>
                </div>
              )}
              {ownerScope && (
                <div>
                  <span className="text-neutral-400 font-mono uppercase text-xs block">Scope</span>
                  <span className="text-neutral-800 dark:text-neutral-200 font-mono">{ownerScope}</span>
                </div>
              )}
              {modelNumber && (
                <div>
                  <span className="text-neutral-400 font-mono uppercase text-xs block">Model</span>
                  <span className="text-neutral-800 dark:text-neutral-200 font-mono">{modelNumber}</span>
                </div>
              )}
            </div>
            {manualUrl && (
              <div className="pt-1">
                <a
                  href={manualUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 text-xs font-mono text-neutral-700 dark:text-neutral-200 underline hover:opacity-80"
                >
                  Open Product Manual ↗
                </a>
              </div>
            )}
          </div>
        );
      })()}

      {/* Sources & Provenance (v2 observations) + Owned Promotion */}
      {(() => {
        const ext = card.entity?.extendedAttributes as Record<string, any> | null | undefined;
        const obsList = Array.isArray(ext?.observations) ? ext.observations : [];
        const stance = typeof ext?.stance === "string" ? ext.stance : null;
        const coreType = (card.entity?.coreType || "").toUpperCase();
        const canPromoteOwned =
          !readOnly &&
          !card.save.isPrivateMemo &&
          !ext?.purchaseHubProductId &&
          stance !== "owned" &&
          (coreType === "PRODUCT" || coreType === "BOOK" || coreType === "MEDIA");

        if (obsList.length === 0 && !canPromoteOwned && !promoteOwnedMsg) return null;

        const sourceLabel = (src: string) => {
          switch (src) {
            case "purchase_hub":
              return "Purchase Hub";
            case "closet":
              return "Closet";
            case "chef":
              return "Chef";
            case "instagram":
              return "Instagram";
            case "goodreads":
              return "Goodreads";
            case "letterboxd":
              return "Letterboxd";
            case "filmaffinity":
              return "FilmAffinity";
            case "manual_form":
            case "manual":
              return "Manual";
            default:
              return src;
          }
        };

        return (
          <div
            data-testid="item-provenance-panel"
            className="p-3 rounded-2xl bg-neutral-50 dark:bg-neutral-950/60 border border-neutral-200 dark:border-neutral-800 space-y-2 text-xs"
          >
            {obsList.length > 0 && (
              <div className="space-y-1.5">
                <span className="block text-xs font-mono uppercase tracking-wider text-neutral-400 font-bold">
                  Sources &amp; Provenance ({obsList.length})
                </span>
                <div className="space-y-1">
                  {obsList.map((o: any, idx: number) => {
                    const srcUrl = isSafeHttpOrRelativeUrl(o?.sourceUrl) ? o.sourceUrl : null;
                    return (
                      <div key={`${o?.sourceSystem || idx}-${idx}`} className="flex items-center justify-between gap-2 text-xs">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span className="px-2 py-0.5 rounded-full bg-neutral-200/70 dark:bg-neutral-800 font-medium text-neutral-800 dark:text-neutral-200">
                            {sourceLabel(String(o?.sourceSystem || "unknown"))}
                          </span>
                          {o?.sourceRole && (
                            <span className="text-xs font-mono text-neutral-400 truncate">
                              {String(o.sourceRole).replace(/_/g, " ")}
                            </span>
                          )}
                        </div>
                        {srcUrl && (
                          <a
                            href={srcUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 text-xs font-mono text-neutral-600 dark:text-neutral-300 hover:underline shrink-0"
                          >
                            <span>Source</span>
                            <ExternalLink className="w-3 h-3" aria-hidden="true" />
                          </a>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {(canPromoteOwned || promoteOwnedMsg) && (
              <div className="pt-1 flex items-center justify-between gap-2">
                {canPromoteOwned && (
                  <button
                    type="button"
                    disabled={promotingOwned}
                    onClick={handlePromoteOwned}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-medium border border-neutral-300 dark:border-neutral-700 hover:bg-neutral-200/60 dark:hover:bg-neutral-800 disabled:opacity-50 transition-colors duration-150 cursor-pointer"
                  >
                    <ShoppingBag className="w-3 h-3" aria-hidden="true" />
                    <span>{promotingOwned ? "Syncing..." : "Mark Owned -> Purchase Hub"}</span>
                  </button>
                )}
                {promoteOwnedMsg && (
                  <span className="text-xs text-emerald-700 dark:text-emerald-400">
                    {promoteOwnedMsg}
                  </span>
                )}
              </div>
            )}
          </div>
        );
      })()}

      {/* Curio Learns: Custom Attributes Grid */}
      {(!readOnly || hasVisibleAttributes) && (
        <div>
          <span className="block text-xs font-mono uppercase tracking-wider text-neutral-400 font-bold mb-1">
            Custom Attributes & Specifications
          </span>
          <CustomFieldsSection
            saveId={card.save.id}
            readOnly={readOnly}
            userCustomValues={card.save.userCustomValues}
            extendedAttributes={card.entity?.extendedAttributes}
            hiddenKeys={customFieldHiddenKeys}
          />
        </div>
      )}

      {/* Collapsible Agent JSON-LD Drawer */}
      <div className="pt-2 border-t border-neutral-200 dark:border-neutral-800">
        <button
          type="button"
          onClick={() => setIsJsonDrawerOpen(!isJsonDrawerOpen)}
          className="flex items-center justify-between w-full text-xs font-mono text-neutral-500 hover:text-neutral-800 dark:hover:text-neutral-200 transition cursor-pointer"
        >
          <div className="flex items-center gap-1.5">
            <Code2 className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Agent JSON-LD / Schema.org</span>
          </div>
          {isJsonDrawerOpen ? (
            <ChevronUp className="w-3.5 h-3.5" aria-hidden="true" />
          ) : (
            <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
          )}
        </button>

        {isJsonDrawerOpen && (
          <div className="mt-2.5 p-3 rounded-2xl bg-neutral-900 text-neutral-300 font-mono text-xs leading-relaxed relative animate-in fade-in">
            <button
              type="button"
              onClick={handleCopyJson}
              className="absolute top-2 right-2 px-2 py-1 rounded bg-neutral-800 hover:bg-neutral-700 text-white text-xs transition cursor-pointer"
            >
              {copiedJson ? "Copied" : "Copy JSON"}
            </button>
            <pre className="overflow-x-auto max-h-40">
              {JSON.stringify(
                {
                  "@context": "https://schema.org",
                  "@type": card.entity?.coreType || "Thing",
                  name: card.entity?.title || title,
                  description: card.entity?.summary,
                  image: card.entity?.heroImageUrl,
                  url: card.entity?.canonicalUrl,
                  coreStructuredData: card.entity?.coreStructuredData,
                  extendedAttributes: card.entity?.extendedAttributes,
                },
                null,
                2
              )}
            </pre>
          </div>
        )}
      </div>

      {/* Bottom Actions */}
      <div className="pt-4 border-t border-neutral-200 dark:border-neutral-800 flex items-center justify-between mt-auto">
        {readOnly ? (
          <div className="ml-auto">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl text-xs font-medium text-neutral-600 dark:text-neutral-400 hover:bg-neutral-100 dark:hover:bg-neutral-800 transition cursor-pointer"
            >
              Close
            </button>
          </div>
        ) : (
          <>
            <button
              type="button"
              onClick={handleDelete}
              disabled={isDeleting}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Delete</span>
            </button>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-xl text-xs font-medium text-neutral-600 dark:text-neutral-400 hover:bg-neutral-100 dark:hover:bg-neutral-800 transition cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleSaveChanges}
                disabled={isSaving}
                className="inline-flex items-center gap-1.5 px-5 py-2 rounded-xl text-xs font-semibold bg-[var(--brand)] text-[var(--brand-foreground)] hover:opacity-90 transition-opacity cursor-pointer"
              >
                {isSaving ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <Save className="w-3.5 h-3.5" aria-hidden="true" />
                )}
                <span>Save Changes</span>
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );

  const isQuote = activeArchetype === "quote";
  const supportsPressStage = ["book", "vinyl", "cinema", "videogame"].includes(activeArchetype);
  const isPressStage = presentation === "press" && supportsPressStage;
  const pressSpec = getArchetypeSpec(card, activeArchetype);
  const basePressMeta = formatSpineMeta(card);
  const pressMeta = {
    title: title.trim() || basePressMeta.title,
    creator: brandOrCreator.trim() || basePressMeta.creator,
    yearOrPrice: basePressMeta.yearOrPrice,
    subtitle: summary.trim() || basePressMeta.subtitle,
    isWishlist: wished,
  };
  const pressImageUrl = resolveSameOriginImageUrl(
    heroImageUrl.trim() || card.entity?.heroImageUrl
  );
  const quoteLayout = (
    <div className="flex-1 overflow-y-auto overscroll-contain p-4 sm:p-8 bg-[#f9f8f6] dark:bg-neutral-950/80">
      <div className="max-w-2xl mx-auto space-y-5">
        <QuoteCard
          save={card.save}
          entity={previewEntity as any}
          primarySource={card.primarySource}
          creatorAffiliateTags={creatorAffiliateTags}
          onQuoteSaved={
            readOnly
              ? undefined
              : (id, cv, privateTitle) => {
                  setTitle(privateTitle);
                  onCardUpdated?.({ ...card.save, id, userCustomValues: cv, privateTitle });
                }
          }
        />
        {!readOnly && (
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-1.5 flex-wrap">
              {memberBoards.map((board) => (
                <span key={board.id} className="px-2.5 py-0.5 rounded-full text-xs bg-neutral-900 text-white dark:bg-neutral-100 dark:text-neutral-900">
                  {board.title}
                </span>
              ))}
              <button
                type="button"
                onClick={() => setIsAddToListOpen(true)}
                className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs border border-dashed border-neutral-300 dark:border-neutral-700 text-neutral-600 dark:text-neutral-300 cursor-pointer"
              >
                <FolderPlus className="w-3 h-3" aria-hidden="true" /> Boards
              </button>
              {!card.save.isPrivateMemo && onConnect && (
                <button
                  type="button"
                  data-testid="lightbox-quote-pair-btn"
                  onClick={() => onConnect(card)}
                  className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs border border-dashed border-neutral-300 dark:border-neutral-700 text-neutral-600 dark:text-neutral-300 cursor-pointer"
                >
                  <Link2 className="w-3 h-3" aria-hidden="true" /> Pair
                </button>
              )}
            </div>
            <button
              type="button"
              onClick={handleDelete}
              disabled={isDeleting}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" aria-hidden="true" /> Delete
            </button>
          </div>
        )}
        <details className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900">
          <summary className="px-4 py-2.5 text-xs font-mono text-neutral-500 cursor-pointer select-none">More</summary>
          <div className="border-t border-neutral-200 dark:border-neutral-800">
            <div className="p-4">{typeSwitcher}</div>
            {rightPane}
          </div>
        </details>
      </div>
    </div>
  );

  return (
    <div
      data-lightbox-modal="true"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
      className="fixed inset-0 z-50 flex items-center justify-center p-0 sm:p-6 bg-black/65 animate-in fade-in duration-150 overscroll-contain"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={headingId}
        onTouchStart={(e) => {
          if (e.touches.length === 1) {
            touchStartRef.current = {
              x: e.touches[0].clientX,
              y: e.touches[0].clientY,
            };
          } else {
            touchStartRef.current = null;
          }
        }}
        onTouchEnd={(e) => {
          const start = touchStartRef.current;
          touchStartRef.current = null;
          if (!start || e.changedTouches.length === 0) return;
          const dx = e.changedTouches[0].clientX - start.x;
          const dy = e.changedTouches[0].clientY - start.y;
          if (Math.abs(dx) > 64 && Math.abs(dx) > Math.abs(dy) * 1.5) {
            if (dx < 0 && hasNext && onNext) onNext();
            else if (dx > 0 && hasPrev && onPrev) onPrev();
          }
        }}
        style={
          isPressStage
            ? {
                borderColor: pressPalette.rule,
              }
            : undefined
        }
        className="relative w-full max-w-5xl h-[100dvh] sm:h-[92vh] rounded-none sm:rounded-3xl pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] sm:pt-0 sm:pb-0 bg-background text-foreground flex flex-col overflow-hidden"
      >
        {/* Top Lightbox Navigation Bar */}
        <div
          style={
            isPressStage
              ? {
                  backgroundColor: pressPalette.surfaceSecondary,
                  color: pressPalette.ink,
                  borderColor: pressPalette.rule,
                }
              : undefined
          }
          className="flex items-center justify-between gap-2 px-3 sm:px-6 py-3 sm:py-3.5 border-b border-neutral-200 dark:border-neutral-800 shrink-0 bg-neutral-50/50 dark:bg-neutral-950/40 transition-colors duration-300"
        >
          <div className="flex items-center gap-2 min-w-0">
            {hopHistory && hopHistory.length > 0 && onHopBack && (
              <button
                type="button"
                data-testid="lightbox-hop-back"
                onClick={() => onHopBack(hopHistory[hopHistory.length - 1].id)}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-mono bg-[var(--brand-soft)] text-[var(--brand)] hover:opacity-85 transition cursor-pointer max-w-[140px] shrink-0"
                title={`Back to ${hopHistory[hopHistory.length - 1].title}`}
              >
                <ChevronLeft className="w-3 h-3 shrink-0" aria-hidden="true" />
                <span className="truncate">{hopHistory[hopHistory.length - 1].title}</span>
              </button>
            )}
            {(hasPrev || hasNext) && (
              <div className="inline-flex items-center gap-0.5 rounded-full border border-neutral-200 dark:border-neutral-800 bg-white/80 dark:bg-neutral-900/80 px-1 py-0.5 shrink-0">
                <button
                  type="button"
                  data-testid="lightbox-prev"
                  disabled={!hasPrev}
                  onClick={onPrev}
                  aria-label="Previous item"
                  className="p-1 rounded-full text-neutral-600 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-800 disabled:opacity-30 cursor-pointer disabled:cursor-default"
                >
                  <ChevronLeft className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
                {positionLabel && (
                  <span className="px-1.5 text-xs font-mono tabular-nums text-neutral-500">
                    {positionLabel}
                  </span>
                )}
                <button
                  type="button"
                  data-testid="lightbox-next"
                  disabled={!hasNext}
                  onClick={onNext}
                  aria-label="Next item"
                  className="p-1 rounded-full text-neutral-600 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-800 disabled:opacity-30 cursor-pointer disabled:cursor-default"
                >
                  <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </div>
            )}
            {isPressStage && (
              <span
                className="font-mono text-xs uppercase tracking-[0.14em] px-2 py-0.5 rounded border shrink-0"
                style={{
                  borderColor: pressPalette.rule,
                  color: pressPalette.accent,
                }}
              >
                {pressSpec.label}
              </span>
            )}
            <span
              id={headingId}
              style={isPressStage ? { color: pressPalette.ink } : undefined}
              className={`truncate ${
                isPressStage
                  ? "font-serif-editorial text-lg sm:text-xl font-normal tracking-tight"
                  : "font-mono text-xs uppercase tracking-wider text-neutral-500 dark:text-neutral-400 font-bold"
              }`}
            >
              {title || card.entity?.title || card.save.privateTitle || "Card Lightbox Inspector"}
            </span>
          </div>

          <div className="flex items-center gap-2">
            {experienceLink &&
              (experienceLink.external ? (
                <a
                  href={experienceLink.fullHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  data-testid="lightbox-experience-cta"
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[12px] bg-[var(--brand)] text-[var(--brand-foreground)] text-xs font-mono hover:opacity-90 transition-opacity shrink-0"
                >
                  <span>{experienceLink.label}</span>
                  <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                </a>
              ) : (
                <Link
                  href={experienceLink.href}
                  onClick={onClose}
                  data-testid="lightbox-experience-cta"
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[12px] bg-[var(--brand)] text-[var(--brand-foreground)] text-xs font-mono hover:opacity-90 transition-opacity shrink-0"
                >
                  <span>{experienceLink.label}</span>
                </Link>
              ))}

            {supportsPressStage && (
              <button
                type="button"
                data-testid="toggle-press-stage"
                aria-pressed={isPressStage}
                onClick={() =>
                  setPresentation((prev) => (prev === "press" ? "standard" : "press"))
                }
                style={
                  isPressStage
                    ? {
                        backgroundColor: pressPalette.accent,
                        color: pressPalette.surfaceSecondary,
                      }
                    : undefined
                }
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full font-mono text-xs uppercase tracking-wider font-medium transition cursor-pointer ${
                  isPressStage
                    ? "hover:opacity-90"
                    : "text-neutral-700 dark:text-neutral-200 bg-neutral-100 dark:bg-neutral-800 hover:bg-neutral-200 dark:hover:bg-neutral-700"
                }`}
                title={isPressStage ? "Return to Standard Card View" : "Inspect in 3D Press Stage"}
              >
                <Box className="w-3.5 h-3.5" aria-hidden="true" />
                <span className="hidden sm:inline">
                  {isPressStage ? "Standard View" : "Press Stage"}
                </span>
                <span className="sm:hidden">{isPressStage ? "Card" : "3D"}</span>
              </button>
            )}

            {!readOnly && wished && canMarkBought(card) && (
              <button
                type="button"
                data-testid="lightbox-mark-bought"
                onClick={() => {
                  setMarkBoughtError(null);
                  setIsMarkBoughtOpen((prev) => !prev);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold bg-[var(--brand)] text-[var(--brand-foreground)] hover:opacity-90 transition-opacity cursor-pointer"
              >
                <ShoppingBag className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Bought it</span>
              </button>
            )}

            {!readOnly && canWishlist(card) && (
              <button
                type="button"
                data-testid="lightbox-wish-toggle"
                aria-pressed={wished}
                onClick={async () => {
                  const next = !wished;
                  setWished(next);
                  if (!next) setIsMarkBoughtOpen(false);
                  try {
                    const res = await apiFetch(`/api/v1/saves/${card.save.id}`, {
                      method: "PATCH",
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify({ wishlist: next }),
                    });
                    if (!res.ok) throw new Error("fail");
                    const updated = await res.json();
                    onCardUpdated?.({ ...card.save, ...updated.save, wishlist: next });
                  } catch {
                    setWished(!next);
                  }
                }}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium transition cursor-pointer ${
                  wished
                    ? "bg-[var(--brand)] text-[var(--brand-foreground)]"
                    : "text-neutral-600 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-neutral-100 hover:bg-neutral-100 dark:hover:bg-neutral-800"
                }`}
              >
                <Heart className={`w-3.5 h-3.5 ${wished ? "fill-current" : ""}`} aria-hidden="true" />
                <span className="whitespace-nowrap"><span className="sm:hidden">{wished ? "Wished" : "Wish"}</span><span className="hidden sm:inline">{wished ? "On wishlist" : wishLabel(card.entity?.typePath || card.save.typePath, card.entity?.coreType)}</span></span>
              </button>
            )}
            {(() => {
              const candidateShare = !readOnly ? buildCurioShareTargetFromCard(card) : null;
              if (candidateShare) {
                return (
                  <button
                    type="button"
                    data-testid="lightbox-curio-share"
                    onClick={() => setShareTarget(candidateShare)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium text-muted-foreground hover:text-foreground hover:bg-muted transition cursor-pointer"
                    title="Share redacted link or editorial card"
                  >
                    <Share2 className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Share</span>
                  </button>
                );
              }
              if (readOnly) {
                return (
                  <button
                    type="button"
                    onClick={handleCopyShareLink}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium text-muted-foreground hover:text-foreground hover:bg-muted transition cursor-pointer"
                    title="Copy shareable link"
                  >
                    {copiedLink ? (
                      <Check className="w-3.5 h-3.5 text-[var(--brand)]" aria-hidden="true" />
                    ) : (
                      <Share2 className="w-3.5 h-3.5" aria-hidden="true" />
                    )}
                    <span>{copiedLink ? "Copied" : "Share"}</span>
                  </button>
                );
              }
              return null;
            })()}

            <button
              type="button"
              onClick={onClose}
              aria-label="Close card inspector"
              className="p-1.5 rounded-full text-neutral-400 hover:text-neutral-900 dark:hover:text-neutral-100 hover:bg-neutral-100 dark:hover:bg-neutral-800 transition cursor-pointer"
            >
              <X className="w-5 h-5" aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* Two-Stage Split Stage View */}
        {isQuote && !isPressStage ? quoteLayout : (
        <div className="flex-1 min-h-0 grid grid-cols-1 md:grid-cols-12 md:grid-rows-[minmax(0,1fr)] overflow-y-auto overscroll-contain md:overflow-hidden">
          {/* Left Stage: Press Stage 3D Hero or Cultural Mode Preview */}
          {isPressStage ? (
            <div
              data-testid="press-stage-pane"
              style={{
                backgroundColor: pressPalette.surface,
                color: pressPalette.ink,
                borderColor: pressPalette.rule,
              }}
              className="md:col-span-6 flex flex-col border-b md:border-b-0 md:border-r transition-colors duration-300 overflow-hidden"
            >
              <div
                className="px-4 sm:px-6 pt-4 pb-3 border-b shrink-0 space-y-1"
                style={{ borderColor: pressPalette.rule }}
              >
                <div className="flex items-center justify-between gap-2 font-mono text-xs uppercase tracking-[0.14em]">
                  <span style={{ color: pressPalette.accent }}>
                    {pressMeta.creator}
                  </span>
                  {pressMeta.yearOrPrice && (
                    <span className="tabular-nums" style={{ color: pressPalette.muted }}>
                      {pressMeta.yearOrPrice}
                    </span>
                  )}
                </div>
                <h2 className="font-serif-editorial text-2xl sm:text-3xl leading-[1.12] font-normal">
                  {pressMeta.title}
                </h2>
              </div>

              <div className="flex-1 min-h-[300px] flex flex-col">
                <Hero3DInspector
                  spec={pressSpec}
                  meta={pressMeta}
                  palette={pressPalette}
                  imageUrl={pressImageUrl}
                />
              </div>
            </div>
          ) : (
            <div className="md:col-span-6 flex flex-col p-4 sm:p-6 border-b md:border-b-0 md:border-r border-border bg-secondary/40 md:overflow-y-auto overscroll-contain">
              {typeSwitcher}

              {/* Cultural Mode Stage Display + Archived Instagram Reel/Carousel */}
              <div className="flex-1 flex flex-col justify-center gap-4">
                {(() => {
                  const ig = (card.entity?.extendedAttributes as Record<string, any> | null | undefined)?.instagram;
                  if (!ig) return null;
                  const slides = Array.isArray(ig.carouselItems) ? ig.carouselItems : [];
                  if (slides.length > 1) {
                    const activeIdx = Math.min(igCarouselIdx, slides.length - 1);
                    const activeSlide = slides[activeIdx];
                    const slideSrc = resolveSameOriginImageUrl(activeSlide?.url) || activeSlide?.url;
                    return (
                      <div data-testid="instagram-carousel-player" className="rounded-2xl overflow-hidden bg-black border border-neutral-800">
                        <div className="relative flex items-center justify-center bg-black min-h-[240px] max-h-[380px]">
                          {activeSlide?.kind === "video" ? (
                            <video
                              key={slideSrc}
                              src={slideSrc}
                              controls
                              playsInline
                              preload="metadata"
                              className="w-full max-h-[380px] object-contain"
                            />
                          ) : (
                            <img
                              src={slideSrc}
                              alt={`Slide ${activeIdx + 1} of ${slides.length}`}
                              className="w-full max-h-[380px] object-contain"
                            />
                          )}
                          <button
                            type="button"
                            aria-label="Previous slide"
                            onClick={() => setIgCarouselIdx((prev) => (prev - 1 + slides.length) % slides.length)}
                            className="absolute left-2 top-1/2 -translate-y-1/2 p-1.5 rounded-full bg-black/60 text-white hover:bg-black/80 cursor-pointer"
                          >
                            <ChevronLeft className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            aria-label="Next slide"
                            onClick={() => setIgCarouselIdx((prev) => (prev + 1) % slides.length)}
                            className="absolute right-2 top-1/2 -translate-y-1/2 p-1.5 rounded-full bg-black/60 text-white hover:bg-black/80 cursor-pointer"
                          >
                            <ChevronRight className="w-4 h-4" />
                          </button>
                          <span className="absolute bottom-2 right-2 px-2 py-0.5 rounded-full bg-black/70 text-white font-mono text-xs">
                            {activeIdx + 1} / {slides.length}
                          </span>
                        </div>
                      </div>
                    );
                  }
                  if (ig.videoUrl) {
                    const videoSrc = resolveSameOriginImageUrl(ig.videoUrl) || ig.videoUrl;
                    const posterSrc = ig.coverUrl ? resolveSameOriginImageUrl(ig.coverUrl) || ig.coverUrl : undefined;
                    return (
                      <div data-testid="instagram-reel-player" className="rounded-2xl overflow-hidden bg-black border border-neutral-800">
                        <video
                          src={videoSrc}
                          poster={posterSrc}
                          controls
                          playsInline
                          preload="metadata"
                          className="w-full max-h-[400px] object-contain"
                        />
                      </div>
                    );
                  }
                  return null;
                })()}
                {renderLeftStage()}
              </div>
            </div>
          )}

          {/* Right Stage: Curator's Voice, Synapses, Board Memberships & Metadata */}
          {rightPane}
        </div>
        )}

        {/* Add To List Popover */}
        {!readOnly && (
          <AddToListPopover
            saveId={card.save.id}
            isOpen={isAddToListOpen}
            onClose={() => setIsAddToListOpen(false)}
            onListUpdated={() => {
              loadBoardMemberships(card);
              onListUpdated?.();
            }}
          />
        )}

        <CurioShareModal
          target={shareTarget}
          onClose={() => setShareTarget(null)}
        />
      </div>
    </div>
  );
}
