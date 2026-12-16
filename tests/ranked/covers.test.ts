import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import sharp from "sharp";
import { CoverRejected, fetchImage, saveCover } from "../../tools/ranked/covers.ts";

const image = (width: number, height: number, background = "#336699") => sharp({ create: { width, height, channels: 3, background } }).png().toBuffer();
const dir = () => mkdtemp(join(tmpdir(), "ranked-covers-"));
const widths = async (at: string, c: { large: string; small: string }) => Promise.all([c.large, c.small].map(async (f) => (await sharp(join(at, f)).metadata()).width));

test("a big cover is kept at 600 and 240 wide", async () => {
  const at = await dir();
  const c = await saveCover(at, "games-a", await image(1000, 1500));
  assert.deepEqual([c.w, c.h], [600, 900]);
  assert.deepEqual(await widths(at, c), [600, 240]);
  assert.match(c.large, /^games-a-[0-9a-f]{8}-600\.webp$/);
  assert.match(c.small, /^games-a-[0-9a-f]{8}-240\.webp$/);
});

test("a small cover is never enlarged", async () => {
  const at = await dir();
  const c = await saveCover(at, "a", await image(260, 385));
  assert.deepEqual([c.w, c.h], [260, 385]);
});

test("wide art keeps its proportions", async () => {
  const c = await saveCover(await dir(), "a", await image(460, 215));
  assert.deepEqual([c.w, c.h], [460, 215]);
});

test("a different picture gets a different file name", async () => {
  const at = await dir();
  const a = await saveCover(at, "a", await image(300, 450));
  const b = await saveCover(at, "a", await image(300, 450, "#993333"));
  assert.notEqual(a.large, b.large);
  assert.equal((await readdir(at)).length, 4);
});

test("something that is not a picture is refused", async () => {
  await assert.rejects(saveCover(await dir(), "a", Buffer.from("<html>")), CoverRejected);
});

const answering = (body: BodyInit, headers: Record<string, string>, status = 200) => (async () => new Response(body, { status, headers })) as typeof fetch;

test("a picture is downloaded", async () => {
  const png = await image(10, 10);
  assert.deepEqual(await fetchImage("https://x.test/a.png", answering(png, { "content-type": "image/png" })), png);
});

test("a web page instead of a picture is refused", async () => {
  await assert.rejects(fetchImage("https://x.test/a", answering("<html>", { "content-type": "text/html" })), CoverRejected);
});

test("a missing picture is refused", async () => {
  await assert.rejects(fetchImage("https://x.test/a", answering("", { "content-type": "image/png" }, 404)), CoverRejected);
});

test("a huge file is cut off even when it does not say how big it is", async () => {
  let sent = 0;
  const endless = new ReadableStream({
    pull(c) {
      sent += 1024 * 1024;
      c.enqueue(new Uint8Array(1024 * 1024));
    },
  });
  await assert.rejects(fetchImage("https://x.test/a", answering(endless, { "content-type": "image/png" })), CoverRejected);
  assert.ok(sent < 20 * 1024 * 1024, `${sent}`);
});

for (const url of ["file:///etc/passwd", "ftp://x.test/a.png", "not an address", "data:image/png;base64,AA"])
  test(`only web addresses are fetched: ${url}`, async () => {
    const never = (async () => assert.fail("fetched")) as unknown as typeof fetch;
    await assert.rejects(fetchImage(url, never), CoverRejected);
  });
