import { after, test } from "node:test";
import assert from "node:assert/strict";
import { createServer, request, type Server } from "node:http";
import { mkdir, mkdtemp, readFile, readdir, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AddressInfo } from "node:net";
import sharp from "sharp";
import { createApi } from "../../tools/ranked/api.ts";

const servers: Server[] = [];
after(() => servers.forEach((s) => s.close()));

const png = await sharp({ create: { width: 300, height: 450, channels: 3, background: "#369" } }).png().toBuffer();
/** Open Library knows every title; pictures come from img.test. */
const fakeWeb = (async (u: string) => {
  const url = new URL(u);
  if (url.host === "openlibrary.org") return Response.json({ docs: [{ key: "/works/1", title: "Found title", author_name: ["Author"], first_publish_year: 2020, cover_i: 5 }] });
  if (url.host === "covers.openlibrary.org" || url.href === "https://img.test/ok.png") return new Response(png, { headers: { "content-type": "image/png" } });
  if (url.host === "img.test") return new Response("<html>", { headers: { "content-type": "text/html" } });
  return Response.json({});
}) as typeof fetch;

const start = async (note: string | null = "#Books\nOne\nTwo\nThree", f = fakeWeb, lan = false) => {
  const root = await mkdtemp(join(tmpdir(), "ranked-api-"));
  const notePath = join(root, "note.md");
  if (note !== null) await writeFile(notePath, note);
  const api = createApi({ root, notePath, fetch: f, lan });
  const server = createServer((req, res) => api(req, res, () => res.writeHead(418).end()));
  servers.push(server);
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const { port } = server.address() as AddressInfo;
  // node:http rather than fetch: these tests set Host and send unnormalised paths.
  const call = (method: string, path: string, body?: unknown, headers: Record<string, string> = {}) =>
    new Promise<{ status: number; body: any }>((done, fail) => {
      const req = request({ host: "127.0.0.1", port, method, path: `/__ranked/${path}`, headers }, (res) => {
        const parts: Buffer[] = [];
        res.on("data", (p) => parts.push(p));
        res.on("end", () => {
          const raw = Buffer.concat(parts);
          done({ status: res.statusCode!, body: res.headers["content-type"]?.includes("json") ? JSON.parse(raw.toString()) : raw });
        });
      });
      req.on("error", fail);
      if (body !== undefined) req.write(Buffer.isBuffer(body) ? body : JSON.stringify(body));
      req.end();
    });
  return { root, notePath, port, get: (p: string, h?: Record<string, string>) => call("GET", p, undefined, h), post: (p: string, b: unknown, h?: Record<string, string>) => call("POST", p, b, h) };
};
const imported = async (f?: typeof fetch) => {
  const s = await start(undefined, f);
  const r = await s.post("import", { revision: 0 });
  assert.equal(r.status, 200);
  return s;
};
const place = (tier: string | null, id = "books-one") => ({ type: "place", id, tier });

test("a change is saved; repeating it with the old revision gets the current board", async () => {
  const s = await imported();
  const ok = await s.post("op", { revision: 1, op: place("S") });
  assert.deepEqual([ok.status, ok.body.draft.revision, ok.body.draft.tiers.books.S], [200, 2, ["books-one"]]);
  const old = await s.post("op", { revision: 1, op: place("A") });
  assert.deepEqual([old.status, old.body.draft], [409, ok.body.draft]);
});

test("other websites cannot use the board", async () => {
  const s = await imported();
  const here = { host: `localhost:${s.port}` };
  const body = { revision: 1, op: place("S") };
  assert.equal((await s.post("op", body, { ...here, origin: "https://evil.test" })).status, 403);
  assert.equal((await s.post("op", body, { host: "evil.test" })).status, 403);
  assert.equal((await s.get("draft", { host: "evil.test" })).status, 403);
  assert.equal((await s.post("op", body, { ...here, origin: "null" })).status, 403);
  assert.equal((await s.post("op", body, { ...here, origin: `http://localhost:${s.port}` })).status, 200);
});

test("only cover files are served", async () => {
  const s = await imported();
  for (const p of ["covers/..%2fdraft.json", "covers/../draft.json", "covers/%2e%2e/draft.json", "covers/nope-600.webp"]) assert.equal((await s.get(p)).status, 404, p);
});

test("a missing note is an error and creates nothing", async () => {
  const s = await start(null);
  const r = await s.post("import", { revision: 0 });
  assert.equal(r.status, 400);
  assert.match(r.body.error, /note/i);
  assert.deepEqual(await readdir(s.root), []);
  assert.deepEqual((await s.get("draft")).body.setup, { tmdb: false, noteFound: false, notePath: s.notePath });
});

test("importing never touches the note", async () => {
  const s = await start();
  const before = [await readFile(s.notePath, "utf8"), (await stat(s.notePath)).mtimeMs];
  await s.post("import", { revision: 0 });
  assert.deepEqual([await readFile(s.notePath, "utf8"), (await stat(s.notePath)).mtimeMs], before);
});

test("a lookup proposes a match and cover, not yet checked", async () => {
  const s = await imported();
  const found = await s.post("lookup", { id: "books-one" });
  assert.equal(found.body.found, true);
  assert.equal((await s.get("draft")).body.draft.revision, 1, "nothing changes until it is used");
  const { draft } = (await s.post("use", { revision: 1, ticket: found.body.ticket })).body;
  const it = draft.items["books-one"];
  assert.deepEqual([it.title, it.by, it.year, it.match, it.source], ["Found title", "Author", "2020", "unchecked", "openlibrary"]);
  const file = await s.get(`covers/${it.cover.small}`);
  assert.deepEqual([file.status, (await sharp(file.body).metadata()).format], [200, "webp"]);
});

test("an automatic lookup does not overwrite what was settled by hand meanwhile", async () => {
  const s = await imported();
  const { ticket } = (await s.post("lookup", { id: "books-one" })).body;
  await s.post("op", { revision: 1, op: { type: "check", id: "books-one", checked: true } });
  const { draft } = (await s.post("use", { revision: 2, ticket })).body;
  assert.equal(draft.items["books-one"].title, "One");
});

test("a lookup that finds nothing says so", async () => {
  const s = await imported((async () => Response.json({})) as unknown as typeof fetch);
  const r = await s.post("lookup", { id: "books-one" });
  assert.deepEqual([r.status, r.body.found, r.body.ticket], [200, false, undefined]);
});

test("hints steer the lookup", async () => {
  const asked: string[] = [];
  const s = await imported((async (u: string) => (asked.push(decodeURIComponent(u)), fakeWeb(u))) as typeof fetch);
  await writeFile(join(s.root, ".ranked/2026/hints.json"), JSON.stringify({ "books-one": { text: "The Real One", title: "Shown Title", by: "Shown Author" } }));
  const { ticket } = (await s.post("lookup", { id: "books-one" })).body;
  assert.ok(asked.some((u) => u.includes("The Real One")));
  const it = (await s.post("use", { revision: 1, ticket })).body.draft.items["books-one"];
  assert.deepEqual([it.title, it.by, it.year], ["Shown Title", "Shown Author", "2020"]);
});

const candidate = { source: "openlibrary", title: "Picked", by: "Me", year: "1999", link: "https://openlibrary.org/x", kind: "book", coverUrl: "https://img.test/ok.png" };

test("a match picked by hand is checked", async () => {
  const s = await imported();
  const { ticket } = (await s.post("cover", { id: "books-one", candidate })).body;
  const it = (await s.post("use", { revision: 1, ticket })).body.draft.items["books-one"];
  assert.deepEqual([it.title, it.match, it.cover.w], ["Picked", "checked", 300]);
});

test("a pasted picture address changes only the cover", async () => {
  const s = await imported();
  const { ticket } = (await s.post("cover", { id: "books-one", url: "https://img.test/ok.png" })).body;
  const it = (await s.post("use", { revision: 1, ticket })).body.draft.items["books-one"];
  assert.deepEqual([it.title, it.match, it.cover.w], ["One", "unchecked", 300]);
});

test("a picture file can be dropped in", async () => {
  const s = await imported();
  const { ticket } = (await s.post("cover-file?id=books-one", png)).body;
  assert.equal((await s.post("use", { revision: 1, ticket })).body.draft.items["books-one"].cover.w, 300);
});

test("an address that is a web page is refused and the old cover stays", async () => {
  const s = await imported();
  const { ticket } = (await s.post("cover", { id: "books-one", candidate })).body;
  const before = (await s.post("use", { revision: 1, ticket })).body.draft;
  const bad = await s.post("cover", { id: "books-one", url: "https://img.test/page" });
  assert.equal(bad.status, 400);
  assert.match(bad.body.error, /not a picture/);
  assert.deepEqual((await s.get("draft")).body.draft, before);
});

test("the browser cannot send a proposal, rubbish, or an unknown ticket", async () => {
  const s = await imported();
  assert.equal((await s.post("op", { revision: 1, op: { type: "proposal", id: "books-one", fields: {}, checked: true } })).status, 400);
  assert.equal((await s.post("op", Buffer.from("{nope"))).status, 400);
  assert.equal((await s.post("op", { revision: 1 })).status, 400);
  assert.equal((await s.post("use", { revision: 1, ticket: "x" })).status, 400);
  assert.equal((await s.get("whatever")).status, 404);
});

test("undo takes back the last change, once", async () => {
  const s = await imported();
  await s.post("op", { revision: 1, op: place("S") });
  const back = await s.post("undo", { revision: 2 });
  assert.deepEqual(back.body.draft.tiers.books.S, []);
  assert.equal((await s.post("undo", { revision: 3 })).status, 400);
});

test("undo keeps a cover that arrived later for the same item", async () => {
  const s = await imported();
  const { ticket } = (await s.post("lookup", { id: "books-one" })).body;
  await s.post("op", { revision: 1, op: place("S") });
  await s.post("use", { revision: 2, ticket });
  const { draft } = (await s.post("undo", { revision: 3 })).body;
  assert.deepEqual([draft.tiers.books.S, draft.items["books-one"].title, Boolean(draft.items["books-one"].cover)], [[], "Found title", true]);
});

test("publishing shows what is left out, then writes the public files", async () => {
  const s = await imported();
  await s.post("op", { revision: 1, op: place("S") });
  const { ticket } = (await s.post("cover", { id: "books-one", candidate })).body;
  await s.post("use", { revision: 2, ticket });
  const look = (await s.get("publish")).body;
  assert.deepEqual([look.shown, look.leftOut.map((l: any) => l.id)], [1, ["books-two", "books-three"]]);
  assert.equal((await s.post("publish", { revision: 1 })).status, 409);
  assert.deepEqual(look.pictures[0].items, [{ title: "Picked", cover: look.pictures[0].items[0].cover }]);
  assert.equal((await s.get(`covers/${look.pictures[0].items[0].cover}`)).status, 200);
  const early = await s.post("publish", { revision: 3 });
  assert.deepEqual([early.status, /picture/i.test(early.body.error)], [400, true]);
  for (const [name, w, h] of [["books-story", 1080, 1920], ["books-wide", 1200, 630], ["all-wide", 1200, 630]] as const)
    assert.equal((await s.post(`picture?name=${name}&revision=3`, await drawn(w, h))).status, 200, name);
  assert.equal((await s.post("publish", { revision: 3 })).status, 200);
  assert.equal(JSON.parse(await readFile(join(s.root, "src/data/ranked-2026.json"), "utf8")).categories[0].items[0].title, "Picked");
});

test("a damaged ranking file is reported and left alone", async () => {
  const s = await start();
  await mkdir(join(s.root, ".ranked/2026"), { recursive: true });
  await writeFile(join(s.root, ".ranked/2026/draft.json"), "{oops");
  const r = await s.post("import", { revision: 0 });
  assert.equal(r.status, 500);
  assert.match(r.body.error, /damaged/);
  assert.equal(await readFile(join(s.root, ".ranked/2026/draft.json"), "utf8"), "{oops");
});

test("other addresses are passed on to the site", async () => {
  const s = await start();
  const res = await fetch(`http://127.0.0.1:${s.port}/media`);
  assert.equal(res.status, 418);
});

test("a lookup keeps the details he typed himself", async () => {
  const s = await imported();
  await s.post("op", { revision: 1, op: { type: "edit", id: "books-one", fields: { by: "My author" } } });
  const { ticket } = (await s.post("lookup", { id: "books-one" })).body;
  const it = (await s.post("use", { revision: 2, ticket })).body.draft.items["books-one"];
  assert.deepEqual([it.title, it.by, it.year], ["Found title", "My author", "2020"]);
});

test("a lookup for a title he corrected meanwhile is not used", async () => {
  const s = await imported();
  const { ticket } = (await s.post("lookup", { id: "books-one" })).body;
  await s.post("op", { revision: 1, op: { type: "edit", id: "books-one", fields: { title: "Uno" } } });
  const it = (await s.post("use", { revision: 2, ticket })).body.draft.items["books-one"];
  assert.deepEqual([it.title, it.by, it.cover, it.match], ["Uno", "", undefined, "none"]);
});

test("a corrected title is searched instead of the hint", async () => {
  const asked: string[] = [];
  const s = await imported((async (u: string) => (asked.push(decodeURIComponent(u)), fakeWeb(u))) as typeof fetch);
  await writeFile(join(s.root, ".ranked/2026/hints.json"), JSON.stringify({ "books-one": { text: "Wrong guess" } }));
  await s.post("op", { revision: 1, op: { type: "edit", id: "books-one", fields: { title: "Uno" } } });
  await s.post("lookup", { id: "books-one" });
  assert.deepEqual([asked.some((u) => u.includes("Uno")), asked.some((u) => u.includes("Wrong guess"))], [true, false]);
});

test("a match picked by hand replaces typed details", async () => {
  const s = await imported();
  await s.post("op", { revision: 1, op: { type: "edit", id: "books-one", fields: { by: "My author" } } });
  const { ticket } = (await s.post("cover", { id: "books-one", candidate })).body;
  assert.equal((await s.post("use", { revision: 2, ticket })).body.draft.items["books-one"].by, "Me");
});

const drawn = (width: number, height: number) => sharp({ create: { width, height, channels: 3, background: "#e4112a" } }).png().toBuffer();

test("a picture of the wrong size, name or kind is refused", async () => {
  const s = await imported();
  assert.equal((await s.post("picture?name=books-story&revision=1", await drawn(1200, 630))).status, 400);
  assert.equal((await s.post("picture?name=..%2Fx&revision=1", await drawn(1200, 630))).status, 400);
  assert.equal((await s.post("picture?name=books-wide&revision=1", Buffer.from("<html>"))).status, 400);
});

test("pictures drawn before a later change are not published", async () => {
  const s = await imported();
  const { ticket } = (await s.post("cover", { id: "books-one", candidate })).body;
  await s.post("use", { revision: 1, ticket });
  await s.post("op", { revision: 2, op: place("S") });
  for (const [name, w, h] of [["books-story", 1080, 1920], ["books-wide", 1200, 630], ["all-wide", 1200, 630]] as const) await s.post(`picture?name=${name}&revision=3`, await drawn(w, h));
  await s.post("op", { revision: 3, op: place("A") });
  const r = await s.post("publish", { revision: 4 });
  assert.deepEqual([r.status, /picture/i.test(r.body.error)], [400, true]);
});

test("a game can be moved to the ongoing row, and counts as shown once confirmed", async () => {
  const s = await start("#Games\nOne\nTwo");
  await s.post("import", { revision: 0 });
  assert.equal((await s.post("op", { revision: 1, op: { type: "row", id: "games-one", label: "playing" } })).status, 200);
  assert.equal((await s.post("op", { revision: 2, op: { type: "check", id: "games-one", checked: true } })).status, 200);
  const { body } = await s.get("publish");
  assert.deepEqual([body.shown, body.leftOut.map((l: any) => l.id)], [1, ["games-two"]]);
});

test("a computer on the home network gets in only when that was asked for", async () => {
  const home = { host: "192.168.1.49:4321" };
  const closed = await start();
  assert.equal((await closed.get("draft", home)).status, 403);
  const open = await start(undefined, undefined, true);
  assert.equal((await open.get("draft", home)).status, 200);
  assert.equal((await open.post("import", { revision: 0 }, { ...home, origin: "http://192.168.1.49:4321" })).status, 200);
  assert.equal((await open.post("import", { revision: 1 }, { ...home, origin: "https://evil.test" })).status, 403);
  assert.equal((await open.get("draft", { host: "evil.test" })).status, 403);
});
