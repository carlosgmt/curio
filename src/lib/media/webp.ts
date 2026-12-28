import { execFile } from "child_process";
import fs from "fs";
import os from "os";
import path from "path";
import { promisify } from "util";

const execFileAsync = promisify(execFile);

export async function convertBufferToWebp(
  input: Buffer,
  sourceExt: string,
  opts?: { quality?: number; alphaQuality?: number }
): Promise<Buffer | null> {
  const safeExt = sourceExt.toLowerCase().replace(/[^a-z0-9]/g, "") || "png";
  if (safeExt === "webp") return Buffer.from(input);

  const stamp = `${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const tmpIn = path.join(os.tmpdir(), `curio-webp-in-${stamp}.${safeExt}`);
  const tmpOut = path.join(os.tmpdir(), `curio-webp-out-${stamp}.webp`);

  try {
    await fs.promises.writeFile(tmpIn, input);
    const quality = String(opts?.quality ?? 85);
    const alphaQuality = String(opts?.alphaQuality ?? 90);
    await execFileAsync(
      "cwebp",
      ["-quiet", "-q", quality, "-alpha_q", alphaQuality, "-metadata", "none", tmpIn, "-o", tmpOut],
      { timeout: 15_000 }
    );
    const out = await fs.promises.readFile(tmpOut);
    return out.byteLength > 0 ? Buffer.from(out) : null;
  } catch {
    return null;
  } finally {
    await Promise.all([
      fs.promises.unlink(tmpIn).catch(() => undefined),
      fs.promises.unlink(tmpOut).catch(() => undefined),
    ]);
  }
}
