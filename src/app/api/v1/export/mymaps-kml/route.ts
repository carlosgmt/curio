import { NextRequest, NextResponse } from "next/server";
import { db, smartLists, listItems, userSaves, globalEntities, sqlite } from "@/db";
import { shouldUseV2 } from "@/db/v2/runtime";
import { eq, or } from "drizzle-orm";
import { AuthError, getOptionalAuth, requireAuth } from "@/lib/auth/service";
import { handleV2ExportMyMaps } from "@/lib/v2/api/graphExport";

function escapeXml(str: string): string {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const boardId = searchParams.get("boardId") || searchParams.get("slug");
    const format = searchParams.get("format") || "kml";

    if (!boardId) {
      return NextResponse.json(
        { success: false, error: "boardId or slug query parameter is required" },
        { status: 400 }
      );
    }

    let board: { title: string; slug: string; description: string | null };
    let places: Array<{
      id: string;
      title: string;
      description: string;
      address: string;
      curatorNote: string | null;
      lat: number;
      lng: number;
      canonicalUrl: string | null;
    }>;

    if (shouldUseV2(sqlite)) {
      const optAuth = await getOptionalAuth(req);
      const isStrictOrSession =
        optAuth?.session !== null ||
        process.env.NODE_ENV === "production" ||
        req.headers.get("x-strict-auth") === "true";
      const res = handleV2ExportMyMaps(
        sqlite,
        boardId,
        optAuth?.user.id ?? null,
        Boolean(isStrictOrSession)
      );
      if (res.status !== 200) {
        return NextResponse.json(res.body, { status: res.status });
      }
      board = res.body.board as typeof board;
      places = res.body.places as typeof places;
    } else {
      const [v1Board] = await db
        .select()
        .from(smartLists)
        .where(or(eq(smartLists.id, boardId), eq(smartLists.slug, boardId)))
        .limit(1);

      if (!v1Board) {
        return NextResponse.json(
          { success: false, error: "Board not found" },
          { status: 404 }
        );
      }

      let isOwner = false;
      if (v1Board.visibility === "PRIVATE") {
        const auth = await requireAuth(req);
        const isStrictOrSession =
          auth.session !== null ||
          process.env.NODE_ENV === "production" ||
          req.headers.get("x-strict-auth") === "true";
        if (isStrictOrSession && auth.user.id !== v1Board.userId) {
          return NextResponse.json(
            { success: false, error: "Forbidden" },
            { status: 403 }
          );
        }
        isOwner = !isStrictOrSession || auth.user.id === v1Board.userId;
      } else {
        const optAuth = await getOptionalAuth(req);
        isOwner = optAuth?.user.id === v1Board.userId;
      }

      const rows = await db
        .select({
          listItem: listItems,
          save: userSaves,
          entity: globalEntities,
        })
        .from(listItems)
        .innerJoin(userSaves, eq(listItems.saveId, userSaves.id))
        .leftJoin(globalEntities, eq(userSaves.entityId, globalEntities.id))
        .where(eq(listItems.listId, v1Board.id));

      board = v1Board;
      places = rows
        .filter((r) => {
          const type = r.entity?.coreType?.toUpperCase() || "";
          const path = r.entity?.typePath?.toLowerCase() || "";
          const ext = (r.entity?.extendedAttributes as any) || {};
          return (
            type === "PLACE" ||
            path.includes("place") ||
            path.includes("spot") ||
            ext.latitude != null ||
            ext.address != null ||
            ext.coordinates != null
          );
        })
        .map((r, idx) => {
          const ext = (r.entity?.extendedAttributes as any) || {};
          const title = r.entity?.title || (isOwner ? r.save.privateTitle : null) || `Spot ${idx + 1}`;
          const description = r.entity?.summary || r.listItem?.curatorNote || "";
          const address = ext.address || ext.location || "";
          const lat = ext.latitude ?? (Array.isArray(ext.coordinates) ? ext.coordinates[1] : 37.7749);
          const lng = ext.longitude ?? (Array.isArray(ext.coordinates) ? ext.coordinates[0] : -122.4194);

          return {
            id: r.save.id,
            title,
            description,
            address,
            curatorNote: r.listItem?.curatorNote || (isOwner ? r.save.personalNotes : null) || null,
            lat: Number(lat) || 0,
            lng: Number(lng) || 0,
            canonicalUrl: r.entity?.canonicalUrl || null,
          };
        });
    }

    // --- GEOJSON FORMAT ---
    if (format === "geojson") {
      const featureCollection = {
        type: "FeatureCollection",
        name: board.title,
        features: places.map((p) => ({
          type: "Feature",
          id: p.id,
          geometry: {
            type: "Point",
            coordinates: [p.lng, p.lat],
          },
          properties: {
            title: p.title,
            description: p.description,
            address: p.address,
            curatorNote: p.curatorNote,
            canonicalUrl: p.canonicalUrl,
          },
        })),
      };

      return new NextResponse(JSON.stringify(featureCollection, null, 2), {
        status: 200,
        headers: {
          "Content-Type": "application/geo+json; charset=utf-8",
          "Content-Disposition": `attachment; filename="${board.slug || 'curio-spots'}.geojson"`,
        },
      });
    }

    // --- KML FORMAT (Google MyMaps Standard) ---
    const placemarksXml = places
      .map(
        (p) => `      <Placemark>
        <name>${escapeXml(p.title)}</name>
        <description>${escapeXml(p.description)}</description>
        <ExtendedData>
          <Data name="address"><value>${escapeXml(p.address)}</value></Data>
          <Data name="curatorNote"><value>${escapeXml(p.curatorNote || "")}</value></Data>
          <Data name="canonicalUrl"><value>${escapeXml(p.canonicalUrl || "")}</value></Data>
        </ExtendedData>
        <Point>
          <coordinates>${p.lng},${p.lat},0</coordinates>
        </Point>
      </Placemark>`
      )
      .join("\n");

    const kmlXml = `<?xml version="1.0" encoding="UTF-8"?>
<kml xmlns="http://www.opengis.net/kml/2.2">
  <Document>
    <name>${escapeXml(board.title)}</name>
    <description>${escapeXml(board.description || "Curated spots on Curio")}</description>
${placemarksXml}
  </Document>
</kml>`;

    return new NextResponse(kmlXml, {
      status: 200,
      headers: {
        "Content-Type": "application/vnd.google-earth.kml+xml; charset=utf-8",
        "Content-Disposition": `attachment; filename="${board.slug || 'curio-spots'}.kml"`,
      },
    });
  } catch (error: any) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.statusCode });
    }
    return NextResponse.json(
      { success: false, error: error.message || "Failed to generate KML/GeoJSON export" },
      { status: 500 }
    );
  }
}
