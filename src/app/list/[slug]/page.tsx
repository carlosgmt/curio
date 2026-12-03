import React from "react";
import { notFound } from "next/navigation";
import { cookies, headers } from "next/headers";
import { sqlite } from "@/db";
import { shouldUseV2 } from "@/db/v2/runtime";
import { getListBySlugWithItems } from "@/lib/lists/service";
import { getCollectionBySlugWithItems } from "@/lib/v2/collections/service";
import { toLegacyListWithSections } from "@/lib/v2/projection/legacyViews";
import { getOptionalAuth } from "@/lib/auth/service";
import { SESSION_COOKIE_NAME } from "@/lib/auth/session";
import { generateListJsonLd } from "@/lib/federation/jsonld";
import { generateV2CollectionJsonLd } from "@/lib/federation/v2";
import { PublicBoardView } from "./PublicBoardView";
import Link from "next/link";
import { Lock, ArrowLeft } from "lucide-react";

export default async function ListPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;

  let viewerUserId: string | undefined;
  try {
    const cookieStore = await cookies();
    const sessionToken = cookieStore.get(SESSION_COOKIE_NAME)?.value;
    if (sessionToken) {
      const auth = await getOptionalAuth(sessionToken);
      if (auth) viewerUserId = auth.user.id;
    } else {
      const hdrs = await headers();
      const auth = await getOptionalAuth(hdrs);
      if (auth) viewerUserId = auth.user.id;
    }
  } catch {
    // Non-request context fallback
  }

  let data;
  let jsonLd: Record<string, any> | null = null;
  let isOwner = false;

  try {
    if (shouldUseV2(sqlite, viewerUserId)) {
      const v2Data = getCollectionBySlugWithItems(sqlite, slug, viewerUserId);
      if (!v2Data) {
        notFound();
      }
      data = toLegacyListWithSections(sqlite, v2Data);
      jsonLd = generateV2CollectionJsonLd(sqlite, v2Data);
      isOwner = v2Data.isOwner;
    } else {
      data = await getListBySlugWithItems(slug, viewerUserId);
      if (data) {
        const allItems = data.sections.flatMap((s) => s.items);
        jsonLd = generateListJsonLd(data.list, allItems, data.owner);
        isOwner = Boolean(viewerUserId && viewerUserId === data.list.userId);
      }
    }
  } catch (err: any) {
    if (err.message?.includes("FORBIDDEN") || err.message?.includes("PAYWALL_REQUIRED")) {
      return (
        <main className="min-h-screen bg-background text-foreground flex flex-col items-center justify-center p-6 text-center">
          <div className="w-12 h-12 rounded-full bg-[var(--brand-soft)] border border-[var(--brand)]/30 flex items-center justify-center text-[var(--brand)] mb-4">
            <Lock className="w-5 h-5" />
          </div>
          <h1 className="text-2xl font-normal font-serif-editorial text-foreground mb-2">
            Private Curated Board
          </h1>
          <p className="text-sm text-muted-foreground max-w-sm mb-6">
            This collection is set to Private by its curator and cannot be viewed publicly.
          </p>
          <Link
            href="/"
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full text-xs font-mono bg-[var(--brand)] text-[var(--brand-foreground)] hover:opacity-90 transition-opacity"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Return to Curio Feed</span>
          </Link>
        </main>
      );
    }
    throw err;
  }

  if (!data) {
    notFound();
  }

  return (
    <>
      {jsonLd && (
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{
            __html: JSON.stringify(jsonLd)
              .replace(/</g, "\\u003c")
              .replace(/>/g, "\\u003e")
              .replace(/&/g, "\\u0026")
              .replace(/\u2028/g, "\\u2028")
              .replace(/\u2029/g, "\\u2029"),
          }}
        />
      )}
      <PublicBoardView data={data} isOwner={isOwner} />
    </>
  );
}

