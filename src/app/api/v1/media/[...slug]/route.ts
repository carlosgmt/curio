import { NextRequest, NextResponse } from "next/server";
import fs from "fs";
import path from "path";
import { and, eq, inArray, or, sql } from "drizzle-orm";
import { db, globalEntities, listItems, smartLists, sqlite, users, userSaves, type GlobalEntity } from "@/db";
import { shouldUseV2 } from "@/db/v2/runtime";
import { requireAuth, AuthError } from "@/lib/auth/service";
import { verifyInternalCellarAuth } from "@/lib/v2/api/internalAuth";
import { matchesAutoRules } from "@/lib/lists/service";
import { isV2PublicBoardMediaAllowed } from "@/lib/v2/api/media";

const MIME_MAP: Record<string, string> = {
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".svg": "image/svg+xml",
  ".avif": "image/avif",
  ".mp4": "video/mp4",
  ".webm": "video/webm",
  ".m4v": "video/mp4",
  ".mov": "video/quicktime",
  ".m4a": "audio/mp4",
  ".mp3": "audio/mpeg",
  ".ogg": "audio/ogg",
  ".opus": "audio/ogg",
  ".wav": "audio/wav",
  ".aac": "audio/aac",
  ".weba": "audio/webm",
  ".json": "application/json",
};

const CLOSET_BUCKETS = new Set(["garments", "cutouts", "outfits", "covers"]);

function resolveBaseMediaDir(): string {
  if (process.env.MEDIA_PATH) {
    return path.resolve(process.env.MEDIA_PATH);
  }
  if (fs.existsSync("/data/media")) {
    return "/data/media";
  }
  const localDevMedia = path.resolve(process.cwd(), "data", "media");
  if (process.env.NODE_ENV === "test") {
    return localDevMedia;
  }
  if (fs.existsSync(/*turbopackIgnore: true*/ "/Users/carlosgmt/dockermounts/curio/media")) {
    return path.resolve("/Users/carlosgmt/dockermounts/curio/media");
  }
  return localDevMedia;
}

function normalizeCandidatePath(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (/^https?:\/\//i.test(trimmed)) {
    try {
      return new URL(trimmed).pathname;
    } catch {
      return null;
    }
  }
  const noHash = trimmed.split("#")[0] || "";
  const noQuery = noHash.split("?")[0] || "";
  return noQuery || null;
}

function valueContainsMediaUrl(
  val: unknown,
  candidatePaths: Set<string>,
  depth = 0
): boolean {
  if (depth > 6 || val === null || val === undefined) return false;
  if (typeof val === "string") {
    const norm = normalizeCandidatePath(val);
    if (!norm) return false;
    if (candidatePaths.has(norm)) return true;
    try {
      const decoded = decodeURIComponent(norm);
      if (candidatePaths.has(decoded)) return true;
    } catch {
      // Ignore malformed URI sequences
    }
    return false;
  }
  if (Array.isArray(val)) {
    return val.some((item) => valueContainsMediaUrl(item, candidatePaths, depth + 1));
  }
  if (typeof val === "object") {
    return Object.values(val as Record<string, unknown>).some((v) =>
      valueContainsMediaUrl(v, candidatePaths, depth + 1)
    );
  }
  return false;
}

function entityReferencesMedia(
  entity: GlobalEntity,
  candidatePaths: Set<string>
): boolean {
  if (entity.heroImageUrl && valueContainsMediaUrl(entity.heroImageUrl, candidatePaths)) {
    return true;
  }
  if (entity.coreStructuredData && valueContainsMediaUrl(entity.coreStructuredData, candidatePaths)) {
    return true;
  }
  if (entity.extendedAttributes && valueContainsMediaUrl(entity.extendedAttributes, candidatePaths)) {
    return true;
  }
  return false;
}

async function isPublicBoardMediaAllowed(sanitizedSlug: string[]): Promise<boolean> {
  if (shouldUseV2(sqlite)) {
    return isV2PublicBoardMediaAllowed(sqlite, sanitizedSlug);
  }
  const rawRel = sanitizedSlug.join("/");
  const encodedRel = sanitizedSlug.map((s) => encodeURIComponent(s)).join("/");
  const candidatePaths = new Set<string>([
    `/curio/api/v1/media/${rawRel}`,
    `/api/v1/media/${rawRel}`,
    `/curio/api/v1/media/${encodedRel}`,
    `/api/v1/media/${encodedRel}`,
    ...(sanitizedSlug.length === 1
      ? [
          `/uploads/${rawRel}`,
          `/curio/uploads/${rawRel}`,
          `/uploads/${encodedRel}`,
          `/curio/uploads/${encodedRel}`,
        ]
      : []),
  ]);

  const leafName = sanitizedSlug[sanitizedSlug.length - 1];
  const encodedLeaf = encodeURIComponent(leafName);
  const rawPattern = `%${leafName}%`;
  const encodedPattern = `%${encodedLeaf}%`;

  // 0. Public curator avatar on a non-paywalled PUBLIC/UNLISTED board or PUBLIC/UNLISTED save
  const candidateUsers = await db
    .select({ id: users.id, avatarUrl: users.avatarUrl })
    .from(users)
    .where(
      sql`(
        coalesce(${users.avatarUrl}, '') LIKE ${rawPattern}
        OR coalesce(${users.avatarUrl}, '') LIKE ${encodedPattern}
      )`
    );
  const matchedUserIds = candidateUsers
    .filter((u) => u.avatarUrl && valueContainsMediaUrl(u.avatarUrl, candidatePaths))
    .map((u) => u.id);

  if (matchedUserIds.length > 0) {
    const [publicBoard] = await db
      .select({ id: smartLists.id })
      .from(smartLists)
      .where(
        and(
          inArray(smartLists.userId, matchedUserIds),
          inArray(smartLists.visibility, ["PUBLIC", "UNLISTED"]),
          eq(smartLists.isPaywalled, false)
        )
      )
      .limit(1);
    if (publicBoard) {
      return true;
    }

    const [publicSave] = await db
      .select({ id: userSaves.id })
      .from(userSaves)
      .where(
        and(
          inArray(userSaves.userId, matchedUserIds),
          eq(userSaves.isPrivateMemo, false),
          inArray(userSaves.visibility, ["PUBLIC", "UNLISTED"])
        )
      )
      .limit(1);
    if (publicSave) {
      return true;
    }
  }

  const candidateEntities = await db
    .select()
    .from(globalEntities)
    .where(
      sql`(
        coalesce(${globalEntities.heroImageUrl}, '') LIKE ${rawPattern}
        OR coalesce(${globalEntities.heroImageUrl}, '') LIKE ${encodedPattern}
        OR coalesce(${globalEntities.coreStructuredData}, '') LIKE ${rawPattern}
        OR coalesce(${globalEntities.coreStructuredData}, '') LIKE ${encodedPattern}
        OR coalesce(${globalEntities.extendedAttributes}, '') LIKE ${rawPattern}
        OR coalesce(${globalEntities.extendedAttributes}, '') LIKE ${encodedPattern}
      )`
    );

  const matchedEntities = candidateEntities.filter((ent) =>
    entityReferencesMedia(ent, candidatePaths)
  );
  if (matchedEntities.length === 0) {
    return false;
  }

  const entityMap = new Map(matchedEntities.map((ent) => [ent.id, ent]));
  const matchedEntityIds = Array.from(entityMap.keys());

  const linkedSaves = await db
    .select()
    .from(userSaves)
    .where(
      and(
        eq(userSaves.isPrivateMemo, false),
        inArray(userSaves.entityId, matchedEntityIds)
      )
    );

  if (linkedSaves.length === 0) {
    return false;
  }

  // 1. Standalone public/unlisted non-memo saves (/card/[id])
  if (
    linkedSaves.some(
      (s) => s.visibility === "PUBLIC" || s.visibility === "UNLISTED"
    )
  ) {
    return true;
  }

  const linkedSaveIds = linkedSaves.map((s) => s.id);

  // 2. Manual membership on a PUBLIC or UNLISTED non-paywalled board
  const manualPublicMembership = await db
    .select({ listItemId: listItems.id })
    .from(listItems)
    .innerJoin(smartLists, eq(listItems.listId, smartLists.id))
    .where(
      and(
        inArray(listItems.saveId, linkedSaveIds),
        inArray(smartLists.visibility, ["PUBLIC", "UNLISTED"]),
        eq(smartLists.isPaywalled, false)
      )
    )
    .limit(1);

  if (manualPublicMembership.length > 0) {
    return true;
  }

  // 3. Dynamic autoRules membership on a PUBLIC or UNLISTED non-paywalled board
  const ownerIds = Array.from(new Set(linkedSaves.map((s) => s.userId)));
  const publicOwnerBoards = await db
    .select()
    .from(smartLists)
    .where(
      and(
        inArray(smartLists.userId, ownerIds),
        inArray(smartLists.visibility, ["PUBLIC", "UNLISTED"]),
        eq(smartLists.isPaywalled, false)
      )
    );

  for (const board of publicOwnerBoards) {
    if (!board.autoRules && board.slug !== "films" && board.slug !== "music") {
      continue;
    }
    for (const save of linkedSaves) {
      if (save.userId !== board.userId) continue;
      const entity = save.entityId ? entityMap.get(save.entityId) ?? null : null;
      if (matchesAutoRules(board.autoRules, { save, entity }, board.slug)) {
        return true;
      }
    }
  }

  return false;
}

function parseByteRange(
  rangeHeader: string | null,
  fileSize: number
): { start: number; end: number } | "invalid" | null {
  if (!rangeHeader) return null;
  const trimmed = rangeHeader.trim();
  const match = /^bytes=(\d*)-(\d*)$/i.exec(trimmed);
  if (!match) return "invalid";
  const [, rawStart, rawEnd] = match;
  if (!rawStart && !rawEnd) return "invalid";

  if (!rawStart) {
    const suffixLen = Number.parseInt(rawEnd, 10);
    if (!Number.isFinite(suffixLen) || suffixLen <= 0 || fileSize === 0) return "invalid";
    const start = Math.max(0, fileSize - suffixLen);
    return { start, end: fileSize - 1 };
  }

  const start = Number.parseInt(rawStart, 10);
  const end = rawEnd ? Math.min(fileSize - 1, Number.parseInt(rawEnd, 10)) : fileSize - 1;
  if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || start >= fileSize || start > end) {
    return "invalid";
  }
  return { start, end };
}

function streamFileRange(
  targetPath: string,
  options?: { start: number; end: number }
): ReadableStream<Uint8Array> {
  const nodeStream = fs.createReadStream(/*turbopackIgnore: true*/ targetPath, options);
  return new ReadableStream({
    start(controller) {
      nodeStream.on("data", (chunk) =>
        controller.enqueue(typeof chunk === "string" ? Buffer.from(chunk) : chunk)
      );
      nodeStream.on("end", () => controller.close());
      nodeStream.on("error", (err) => controller.error(err));
    },
    cancel() {
      nodeStream.destroy();
    },
  });
}

async function resolveMediaRequest(
  req: NextRequest,
  slug: string[],
  allowProxyCache: boolean
): Promise<
  | { kind: "response"; response: Response }
  | { kind: "file"; targetPath: string; stat: fs.Stats; contentType: string; cacheControl: string }
> {
  let baseMediaDir = resolveBaseMediaDir();
  if (
    slug[0] === "instagram" &&
    !process.env.MEDIA_PATH &&
    process.env.NODE_ENV !== "test" &&
    !fs.existsSync(/*turbopackIgnore: true*/ "/data/media") &&
    fs.existsSync(/*turbopackIgnore: true*/ "/Volumes/Photo/CurioMedia")
  ) {
    baseMediaDir = path.resolve("/Volumes/Photo/CurioMedia");
  }
  const sanitizedSlug = slug.map((seg) => {
    try {
      return path.basename(decodeURIComponent(seg));
    } catch {
      return path.basename(seg);
    }
  });
  if (sanitizedSlug.some((seg) => !seg || seg === "." || seg === "..")) {
    return { kind: "response", response: NextResponse.json({ error: "Invalid media path" }, { status: 400 }) };
  }

  let targetPath = path.resolve(baseMediaDir, ...sanitizedSlug);

  // Guard against directory traversal
  if (!targetPath.startsWith(baseMediaDir + path.sep) && targetPath !== baseMediaDir) {
    return { kind: "response", response: NextResponse.json({ error: "Forbidden: Path traversal" }, { status: 403 }) };
  }

  if (
    sanitizedSlug[0] === "instagram" &&
    !fs.existsSync(/*turbopackIgnore: true*/ targetPath) &&
    fs.existsSync(/*turbopackIgnore: true*/ "/Volumes/Photo/CurioMedia/instagram")
  ) {
    const igRoot = path.resolve("/Volumes/Photo/CurioMedia/instagram");
    const igCandidate = path.resolve(igRoot, ...sanitizedSlug.slice(1));
    if (igCandidate.startsWith(igRoot + path.sep) && fs.existsSync(/*turbopackIgnore: true*/ igCandidate)) {
      targetPath = igCandidate;
    }
  }

  let isPublicFallback = false;
  const isScopedWineInternalAuth =
    sanitizedSlug.length === 2 &&
    sanitizedSlug[0] === "wines" &&
    verifyInternalCellarAuth(req).ok;
  if (!isScopedWineInternalAuth) {
    try {
      await requireAuth(req);
    } catch (authErr) {
      if (authErr instanceof AuthError) {
        const allowed = await isPublicBoardMediaAllowed(sanitizedSlug);
        if (!allowed) {
          throw authErr;
        }
        isPublicFallback = true;
      } else {
        throw authErr;
      }
    }
  }
  const cacheControl = isPublicFallback ? "private, max-age=300" : "private, max-age=86400";

  if (allowProxyCache) {
    // Read-through cache & proxy for Closet UI media (/api/v1/media/closet/<bucket>/<filename>)
    if (
      sanitizedSlug.length === 3 &&
      sanitizedSlug[0] === "closet" &&
      CLOSET_BUCKETS.has(sanitizedSlug[1])
    ) {
      const existsOnDisk = fs.existsSync(/*turbopackIgnore: true*/ targetPath);
      const forceRevalidate = req.nextUrl.searchParams.has("v");
      let cachedStat: fs.Stats | null = null;
      if (existsOnDisk) {
        try {
          cachedStat = await fs.promises.stat(/*turbopackIgnore: true*/ targetPath);
        } catch {
          cachedStat = null;
        }
      }
      const isStale =
        !existsOnDisk ||
        forceRevalidate ||
        !cachedStat ||
        Date.now() - cachedStat.mtimeMs > 60_000;

      if (isStale) {
        const bucket = sanitizedSlug[1];
        const filename = sanitizedSlug[2];
        const closetApiBase = (process.env.CLOSET_API_URL || "http://127.0.0.1:8710").replace(/\/+$/, "");
        const pairedBucket: Record<string, string> = {
          cutouts: "garments",
          garments: "cutouts",
          covers: "outfits",
          outfits: "covers",
        };
        const candidateBuckets = pairedBucket[bucket] ? [bucket, pairedBucket[bucket]] : [bucket];

        try {
          const controller = new AbortController();
          const timeout = setTimeout(() => controller.abort(), existsOnDisk ? 2500 : 5000);
          const headers: Record<string, string> = {};
          if (existsOnDisk && cachedStat && !forceRevalidate) {
            headers["If-Modified-Since"] = cachedStat.mtime.toUTCString();
          }

          let upstreamRes: Response | null = null;
          for (const candidateBucket of candidateBuckets) {
            const candidateUrl = `${closetApiBase}/api/media/${candidateBucket}/${encodeURIComponent(filename)}`;
            const res = await fetch(candidateUrl, { signal: controller.signal, headers });
            upstreamRes = res;
            if (res.status === 304 || res.ok) break;
          }
          clearTimeout(timeout);

          if (upstreamRes?.status === 304 && existsOnDisk) {
            try {
              const now = new Date();
              await fs.promises.utimes(/*turbopackIgnore: true*/ targetPath, now, now);
            } catch {
              // Ignore utimes permission issues
            }
          } else if (upstreamRes?.ok) {
            const bytes = Buffer.from(await upstreamRes.arrayBuffer());
            try {
              await fs.promises.mkdir(/*turbopackIgnore: true*/ path.dirname(targetPath), { recursive: true });
              await fs.promises.writeFile(/*turbopackIgnore: true*/ targetPath, bytes);
            } catch {
              // Non-fatal if media dir is read-only; serve directly from memory
              const ext = path.extname(filename).toLowerCase();
              return {
                kind: "response",
                response: new NextResponse(bytes, {
                  status: 200,
                  headers: {
                    "Content-Type": upstreamRes.headers.get("content-type") || MIME_MAP[ext] || "image/png",
                    "Content-Length": bytes.length.toString(),
                    "Accept-Ranges": "bytes",
                    "Cache-Control": cacheControl,
                  },
                }),
              };
            }
          }
        } catch {
          // Closet service temporarily unreachable; fall back to cached file or 404
        }
      }
    }

    // Read-through cache & proxy for Purchase Hub media (/api/v1/media/purchase-hub/<filename>)
    if (
      !fs.existsSync(/*turbopackIgnore: true*/ targetPath) &&
      sanitizedSlug.length === 2 &&
      sanitizedSlug[0] === "purchase-hub"
    ) {
      const filename = sanitizedSlug[1];
      const hubApiBase = (process.env.PURCHASE_HUB_API_URL || "http://127.0.0.1:8760").replace(
        /\/+$/,
        ""
      );
      const upstreamUrl = `${hubApiBase}/api/images/${encodeURIComponent(filename)}`;

      try {
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 5000);
        const upstreamRes = await fetch(upstreamUrl, { signal: controller.signal });
        clearTimeout(timeout);

        if (upstreamRes.ok) {
          const bytes = Buffer.from(await upstreamRes.arrayBuffer());
          try {
            await fs.promises.mkdir(/*turbopackIgnore: true*/ path.dirname(targetPath), {
              recursive: true,
            });
            await fs.promises.writeFile(/*turbopackIgnore: true*/ targetPath, bytes);
          } catch {
            const ext = path.extname(filename).toLowerCase();
            return {
              kind: "response",
              response: new NextResponse(bytes, {
                status: 200,
                headers: {
                  "Content-Type":
                    upstreamRes.headers.get("content-type") || MIME_MAP[ext] || "image/jpeg",
                  "Content-Length": bytes.length.toString(),
                  "Accept-Ranges": "bytes",
                  "Cache-Control": cacheControl,
                },
              }),
            };
          }
        }
      } catch {
        // Purchase Hub temporarily unreachable; fall through to 404 if uncached
      }
    }

    // Read-through cache & proxy for Chef UI media (/api/v1/media/chef/<filename>)
    if (
      !fs.existsSync(/*turbopackIgnore: true*/ targetPath) &&
      sanitizedSlug.length === 2 &&
      sanitizedSlug[0] === "chef"
    ) {
      const filename = sanitizedSlug[1];
      const chefApiBase = (process.env.CHEF_API_URL || "http://host.docker.internal:8720").replace(
        /\/+$/,
        ""
      );
      const upstreamUrl = `${chefApiBase}/api/images/${encodeURIComponent(filename)}`;

      try {
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 5000);
        const upstreamRes = await fetch(upstreamUrl, { signal: controller.signal });
        clearTimeout(timeout);

        if (upstreamRes.ok) {
          const bytes = Buffer.from(await upstreamRes.arrayBuffer());
          try {
            await fs.promises.mkdir(/*turbopackIgnore: true*/ path.dirname(targetPath), {
              recursive: true,
            });
            await fs.promises.writeFile(/*turbopackIgnore: true*/ targetPath, bytes);
          } catch {
            const ext = path.extname(filename).toLowerCase();
            return {
              kind: "response",
              response: new NextResponse(bytes, {
                status: 200,
                headers: {
                  "Content-Type":
                    upstreamRes.headers.get("content-type") || MIME_MAP[ext] || "image/jpeg",
                  "Content-Length": bytes.length.toString(),
                  "Accept-Ranges": "bytes",
                  "Cache-Control": cacheControl,
                },
              }),
            };
          }
        }
      } catch {
        // Chef UI temporarily unreachable; fall through to 404 if uncached
      }
    }
  }

  // Legacy single-filename fallback to public/uploads
  if (!fs.existsSync(/*turbopackIgnore: true*/ targetPath) && sanitizedSlug.length === 1) {
    const legacyDir = path.join(process.cwd(), "public", "uploads");
    const legacyPath = path.resolve(legacyDir, sanitizedSlug[0]);
    if (legacyPath.startsWith(legacyDir + path.sep) && fs.existsSync(/*turbopackIgnore: true*/ legacyPath)) {
      targetPath = legacyPath;
    }
  }

  if (!fs.existsSync(/*turbopackIgnore: true*/ targetPath)) {
    return { kind: "response", response: NextResponse.json({ error: "Media not found" }, { status: 404 }) };
  }

  const stat = await fs.promises.stat(/*turbopackIgnore: true*/ targetPath);
  if (!stat.isFile()) {
    return { kind: "response", response: NextResponse.json({ error: "Not a file" }, { status: 400 }) };
  }

  const ext = path.extname(targetPath).toLowerCase();
  const contentType = MIME_MAP[ext] || "application/octet-stream";
  return { kind: "file", targetPath, stat, contentType, cacheControl };
}

export async function HEAD(
  req: NextRequest,
  { params }: { params: Promise<{ slug: string[] }> }
) {
  try {
    const { slug } = await params;
    if (!slug || slug.length === 0) {
      return new Response(null, { status: 400 });
    }
    const resolved = await resolveMediaRequest(req, slug, false);
    if (resolved.kind === "response") {
      return new Response(null, { status: resolved.response.status });
    }
    return new Response(null, {
      status: 200,
      headers: {
        "Content-Type": resolved.contentType,
        "Content-Length": resolved.stat.size.toString(),
        "Accept-Ranges": "bytes",
        "Cache-Control": resolved.cacheControl,
      },
    });
  } catch (error: any) {
    if (error instanceof AuthError) {
      return new Response(null, { status: error.statusCode });
    }
    return new Response(null, { status: 500 });
  }
}

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ slug: string[] }> }
) {
  try {
    const { slug } = await params;
    if (!slug || slug.length === 0) {
      return NextResponse.json({ error: "Missing media slug" }, { status: 400 });
    }

    const resolved = await resolveMediaRequest(req, slug, true);
    if (resolved.kind === "response") {
      return resolved.response;
    }

    const { targetPath, stat, contentType, cacheControl } = resolved;
    const range = parseByteRange(req.headers.get("range"), stat.size);

    if (range === "invalid") {
      return new Response(null, {
        status: 416,
        headers: {
          "Content-Range": `bytes */${stat.size}`,
          "Accept-Ranges": "bytes",
        },
      });
    }

    if (range) {
      const chunkLen = range.end - range.start + 1;
      return new Response(streamFileRange(targetPath, { start: range.start, end: range.end }), {
        status: 206,
        headers: {
          "Content-Type": contentType,
          "Content-Range": `bytes ${range.start}-${range.end}/${stat.size}`,
          "Content-Length": chunkLen.toString(),
          "Accept-Ranges": "bytes",
          "Cache-Control": cacheControl,
        },
      });
    }

    return new Response(streamFileRange(targetPath), {
      status: 200,
      headers: {
        "Content-Type": contentType,
        "Content-Length": stat.size.toString(),
        "Accept-Ranges": "bytes",
        "Cache-Control": cacheControl,
      },
    });
  } catch (error: any) {
    if (error instanceof AuthError) {
      return NextResponse.json({ error: error.message }, { status: error.statusCode });
    }
    console.error("Media route error:", error);
    return NextResponse.json(
      { error: "Internal Server Error", message: error.message },
      { status: 500 }
    );
  }
}
