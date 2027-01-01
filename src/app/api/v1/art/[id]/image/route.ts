import crypto from "crypto";
import fs from "fs";
import path from "path";
import { NextRequest, NextResponse } from "next/server";
import { sqlite } from "@/db";
import { shouldUseV2 } from "@/db/v2/runtime";
import { AuthError, requireAuth } from "@/lib/auth/service";
import { convertBufferToWebp } from "@/lib/media/webp";
import { isSafeRemoteImageUrl, projectArtPieceView } from "@/lib/v2/api/art";
import { getItemDetails, updateItem } from "@/lib/v2/items/service";

const MAX_BYTES = 10 * 1024 * 1024; // 10 MB

function resolveArtworksMediaDir(): string {
  const base = process.env.MEDIA_PATH
    ? path.resolve(process.env.MEDIA_PATH)
    : fs.existsSync("/data/media")
    ? "/data/media"
    : fs.existsSync(/*turbopackIgnore: true*/ "/Users/carlosgmt/dockermounts/curio/media")
    ? path.resolve("/Users/carlosgmt/dockermounts/curio/media")
    : path.resolve(process.cwd(), "data", "media");
  return path.join(base, "artworks");
}

function extFromMimeOrUrl(mime: string | null | undefined, urlOrName?: string): string {
  const m = (mime ?? "").toLowerCase();
  if (m.includes("webp")) return "webp";
  if (m.includes("png")) return "png";
  if (m.includes("gif")) return "gif";
  if (m.includes("jpeg") || m.includes("jpg")) return "jpg";
  if (urlOrName) {
    const ext = path.extname(urlOrName.split(/[?#]/)[0] || "").replace(".", "").toLowerCase();
    if (["webp", "png", "jpg", "jpeg", "gif"].includes(ext)) return ext === "jpeg" ? "jpg" : ext;
  }
  return "png";
}

function isImageMime(mime: string | null | undefined): boolean {
  if (!mime) return false;
  return /^image\/(?:jpeg|jpg|png|webp|gif|avif|heic|heif)$/i.test(mime.split(";")[0].trim());
}

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { user } = await requireAuth(req);
    if (!shouldUseV2(sqlite, user.id)) {
      return NextResponse.json({ error: "Art gallery requires Schema v2" }, { status: 503 });
    }
    const { id } = await params;
    const existing = getItemDetails(sqlite, id);
    if (!existing || existing.item.owner_id !== user.id || existing.item.kind !== "artwork" || existing.item.archived_at) {
      return NextResponse.json({ error: "Art piece not found" }, { status: 404 });
    }

    let rawBuf: Buffer | null = null;
    let sourceExt = "png";
    const contentType = req.headers.get("content-type") || "";

    if (contentType.includes("multipart/form-data")) {
      const form = await req.formData();
      const file = form.get("file");
      if (!(file instanceof File)) {
        return NextResponse.json({ error: "Missing image file" }, { status: 400 });
      }
      if (!isImageMime(file.type)) {
        return NextResponse.json({ error: "Unsupported image MIME type" }, { status: 415 });
      }
      if (file.size <= 0 || file.size > MAX_BYTES) {
        return NextResponse.json({ error: "Image must be between 1 byte and 10 MB" }, { status: 413 });
      }
      rawBuf = Buffer.from(await file.arrayBuffer());
      sourceExt = extFromMimeOrUrl(file.type, file.name);
    } else {
      const body = (await req.json().catch(() => ({}))) as { imageUrl?: unknown };
      const imageUrl = typeof body.imageUrl === "string" ? body.imageUrl.trim() : "";
      if (!imageUrl || !isSafeRemoteImageUrl(imageUrl)) {
        return NextResponse.json({ error: "Invalid or unsafe remote image URL" }, { status: 400 });
      }
      const remoteRes = await fetch(imageUrl, {
        headers: { Accept: "image/webp,image/png,image/jpeg,*/*;q=0.8" },
        signal: AbortSignal.timeout(10_000),
      });
      if (!remoteRes.ok) {
        return NextResponse.json({ error: `Remote image fetch failed (${remoteRes.status})` }, { status: 502 });
      }
      const remoteMime = remoteRes.headers.get("content-type");
      if (!isImageMime(remoteMime)) {
        return NextResponse.json({ error: "Remote URL did not return a supported image" }, { status: 415 });
      }
      const arr = await remoteRes.arrayBuffer();
      if (arr.byteLength <= 0 || arr.byteLength > MAX_BYTES) {
        return NextResponse.json({ error: "Remote image exceeds 10 MB limit" }, { status: 413 });
      }
      rawBuf = Buffer.from(arr);
      sourceExt = extFromMimeOrUrl(remoteMime, imageUrl);
    }

    const webpBuf =
      sourceExt === "webp"
        ? rawBuf
        : await convertBufferToWebp(rawBuf, sourceExt, { quality: 86, alphaQuality: 90 });
    const finalBuf = webpBuf ?? rawBuf;
    const finalExt = webpBuf ? "webp" : sourceExt;

    const shortHash = crypto.createHash("sha256").update(finalBuf).digest("hex").slice(0, 10);
    const safeId = id.replace(/[^A-Za-z0-9_-]/g, "");
    const filename = `${safeId}-${shortHash}.${finalExt}`;
    const dir = resolveArtworksMediaDir();
    await fs.promises.mkdir(dir, { recursive: true });
    await fs.promises.writeFile(path.join(dir, filename), finalBuf);

    const heroImageUrl = `/curio/api/v1/media/artworks/${filename}`;
    updateItem(sqlite, id, user.id, { heroImageUrl });

    const updated = getItemDetails(sqlite, id)!;
    return NextResponse.json({
      heroImageUrl,
      piece: projectArtPieceView(updated),
    });
  } catch (err: unknown) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.statusCode });
    }
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to save artwork image" },
      { status: 500 }
    );
  }
}
