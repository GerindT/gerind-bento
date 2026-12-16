import { createHash } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import sharp from "sharp";
import type { Cover } from "../../src/lib/ranked/types.ts";

/** The picture cannot be used; the message is shown on the board. */
export class CoverRejected extends Error {}

export const AGENT = "cover-lookup/1.0";
export const MAX_BYTES = 15 * 1024 * 1024;
const LARGE = 600;
const SMALL = 240;

export async function fetchImage(url: string, f: typeof fetch = fetch): Promise<Buffer> {
  if (!URL.canParse(url) || !/^https?:$/.test(new URL(url).protocol)) throw new CoverRejected("That is not a web address");
  let res: Response;
  try {
    res = await f(url, { headers: { "user-agent": AGENT, accept: "image/*" }, signal: AbortSignal.timeout(20_000) });
  } catch {
    throw new CoverRejected("That address did not answer");
  }
  if (!res.ok || !res.body) throw new CoverRejected(`That address answered with an error (${res.status})`);
  const type = res.headers.get("content-type") ?? "";
  if (!type.startsWith("image/")) throw new CoverRejected("That address is a web page, not a picture. Open the picture itself and copy its address.");
  const parts: Uint8Array[] = [];
  let size = 0;
  const reader = res.body.getReader();
  for (;;) {
    const { done, value } = await reader.read().catch(() => {
      throw new CoverRejected("The picture stopped downloading halfway");
    });
    if (done) break;
    size += value.byteLength;
    if (size > MAX_BYTES) {
      await reader.cancel().catch(() => {});
      throw new CoverRejected("That picture is larger than 15 MB");
    }
    parts.push(value);
  }
  return Buffer.concat(parts);
}

/** Stores two WebP sizes. The name holds a hash of the picture, so a replaced cover is never served from an old cache. */
export async function saveCover(dir: string, id: string, image: Buffer): Promise<Cover> {
  const at = async (width: number) => {
    try {
      return await sharp(image).rotate().resize({ width, withoutEnlargement: true }).webp({ quality: 82 }).toBuffer({ resolveWithObject: true });
    } catch {
      throw new CoverRejected("That file is not a picture I can read");
    }
  };
  const [large, small] = [await at(LARGE), await at(SMALL)];
  const name = `${id}-${createHash("sha256").update(image).digest("hex").slice(0, 8)}`;
  const cover: Cover = { large: `${name}-${LARGE}.webp`, small: `${name}-${SMALL}.webp`, w: large.info.width, h: large.info.height };
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, cover.large), large.data);
  await writeFile(join(dir, cover.small), small.data);
  return cover;
}
