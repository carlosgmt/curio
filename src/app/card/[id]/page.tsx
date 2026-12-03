import React from "react";
import { notFound } from "next/navigation";
import { cookies, headers } from "next/headers";
import { sqlite } from "@/db";
import { shouldUseV2 } from "@/db/v2/runtime";
import { canViewPublicly } from "@/db/v2/visibility";
import { getSaveDetailsForViewer } from "@/lib/saves/service";
import { getItemDetailsForViewer } from "@/lib/v2/items/service";
import { toLegacySaveDetailsFromViewer } from "@/lib/v2/projection/legacyViews";
import { getOptionalAuth } from "@/lib/auth/service";
import { SESSION_COOKIE_NAME } from "@/lib/auth/session";
import { generateEntityJsonLd } from "@/lib/federation/jsonld";
import { generateV2ItemJsonLd } from "@/lib/federation/v2";
import { CardDeepLinkClient } from "./CardDeepLinkClient";

export default async function CardPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;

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

  if (shouldUseV2(sqlite, viewerUserId)) {
    const view = getItemDetailsForViewer(sqlite, id, viewerUserId);
    if (view.status === "not_found") {
      notFound();
    }
    const legacy = toLegacySaveDetailsFromViewer(sqlite, view);
    const isPublicJsonLd =
      view.status === "ok" &&
      (!view.isOwner || canViewPublicly(sqlite, view.details.item, null));
    const jsonLd =
      isPublicJsonLd && legacy.publicItem
        ? generateV2ItemJsonLd(legacy.publicItem, legacy.details?.owner || null)
        : null;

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
        <CardDeepLinkClient
          saveId={id}
          initialDetails={legacy.details}
          initialIsOwner={legacy.isOwner}
        />
      </>
    );
  }

  const access = await getSaveDetailsForViewer(id, viewerUserId);

  if (access.status === "not_found") {
    notFound();
  }

  const details = access.status === "ok" ? access.details : null;
  const isOwner = access.status === "ok" ? access.isOwner : false;

  const jsonLd =
    details && !details.save.isPrivateMemo && details.entity
      ? generateEntityJsonLd(
          details.entity,
          details.sources?.[0] || null,
          details.owner || null
        )
      : null;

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
      <CardDeepLinkClient
        saveId={id}
        initialDetails={details}
        initialIsOwner={isOwner}
      />
    </>
  );
}

