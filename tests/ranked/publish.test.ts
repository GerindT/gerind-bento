import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, readdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { applyOp } from "../../src/lib/ranked/draft.ts";
import { picturePlans, previewView, publishView } from "../../src/lib/ranked/publish-view.ts";
import type { Draft, Item } from "../../src/lib/ranked/types.ts";
import { picturesNeeded, publish as write } from "../../tools/ranked/publish.ts";
import { item, tierOf, withItems } from "./helpers.ts";

const ok = (id: string, over: Partial<Item> = {}) => item(id, { match: "checked", ...over });
const games = (d: Draft) => publishView(d).view.categories.find((c) => c.id === "games")!;
const cover = (id: string) => ({ large: `${id}-600.webp`, small: `${id}-240.webp`, w: 600, h: 900 });

test("an unchecked number one is left out, and the next one moves up", () => {
  const d = tierOf("S", item("a", { title: "Secret" }), ok("b"));
  const { leftOut } = publishView(d);
  assert.deepEqual(leftOut, [{ id: "a", title: "Secret", reason: "cover not checked", shiftsPlaces: true }]);
  assert.deepEqual(games(d).items.map((i) => [i.id, i.tier, i.place]), [["games-b", "S", 1]]);
});

test("the eleventh item has a tier but no number", () => {
  const { items } = games(tierOf("A", ...Array.from({ length: 11 }, (_, i) => ok(`g${i}`))));
  assert.deepEqual([items[9].place, items[10].place, items[10].tier], [10, undefined, "A"]);
});

test("leaving out something below the top 10 shifts nothing", () => {
  const d = tierOf("A", ...Array.from({ length: 10 }, (_, i) => ok(`g${i}`)), item("late"));
  assert.deepEqual(publishView(d).leftOut.map((l) => [l.id, l.shiftsPlaces]), [["late", false]]);
});

test("unranked and unnamed items say why they are left out", () => {
  const d = withItems(ok("a"), item("b", { match: "needs-name" }));
  assert.deepEqual(publishView(d).leftOut.map((l) => [l.id, l.reason, l.shiftsPlaces]), [["a", "unranked", false], ["b", "needs a name", false]]);
  assert.deepEqual(publishView(d).view.categories, []);
});

test("dropped items carry their comment and no tier", () => {
  const [a] = games(withItems(ok("a", { label: "dropped", comment: "too slow" }))).dropped;
  assert.deepEqual([a.comment, a.tier, a.place], ["too slow", undefined, undefined]);
});

test("replayed games without a tier are published in their own list", () => {
  const d = withItems(ok("a", { label: "replayed", comment: "again" }), item("b", { label: "replayed" }), ok("c", { label: "replayed" }));
  const placed = applyOp(d, { type: "place", id: "c", tier: "S" });
  const g = games(placed);
  assert.deepEqual(g.replayed.map((i) => [i.id, i.comment, i.tier, i.place]), [["games-a", "again", undefined, undefined]]);
  assert.deepEqual(g.items.map((i) => i.id), ["games-c"]);
  assert.deepEqual(publishView(placed).leftOut.map((l) => [l.id, l.reason]), [["b", "cover not checked"]]);
  assert.equal(games(d).replayed.length, 2);
});

test("ongoing games without a tier are published in their own list", () => {
  const g = games(withItems(ok("a", { label: "playing" }), ok("b", { label: "replayed" })));
  assert.deepEqual([g.playing.map((i) => i.id), g.replayed.map((i) => i.id)], [["games-a"], ["games-b"]]);
});

test("the local preview uses the private cover files, also when the title was corrected", () => {
  const { view } = previewView(tierOf("S", ok("mh", { title: "Monster Hunter", cover: cover("mh") })));
  assert.deepEqual([view.categories[0].items[0].id, view.categories[0].items[0].cover], ["games-monster-hunter", cover("mh")]);
});

test("the TMDB notice is needed only when a shown item came from there", () => {
  assert.equal(publishView(tierOf("S", ok("a", { source: "tmdb" }))).view.usesTmdb, true);
  assert.equal(publishView(tierOf("S", item("a", { source: "tmdb" }), ok("b"))).view.usesTmdb, false);
});

const publish = (at: string, d: Draft, body = "jpeg") => write(at, d, new Map(picturesNeeded(d).map((k) => [k, Buffer.from(`${k} ${body}`)])));

const root = async (covers: string[]) => {
  const at = await mkdtemp(join(tmpdir(), "ranked-publish-"));
  await mkdir(join(at, ".ranked/2026/covers"), { recursive: true });
  for (const c of covers) await writeFile(join(at, ".ranked/2026/covers", c), c);
  return at;
};
const all = (at: string) => readdir(join(at, "public/illustrations/ranked/2026")).then((l) => l.sort());
const out = (at: string) => all(at).then((l) => l.filter((f) => !f.startsWith("share-")));
const json = (at: string) => readFile(join(at, "src/data/ranked-2026.json"), "utf8");

test("nothing private is published", async () => {
  const at = await root(["a-600.webp", "a-240.webp", "b-600.webp", "b-240.webp"]);
  await publish(at, tierOf("S", ok("a", { cover: cover("a"), raw: "my own line", hint: "x", suggestion: { label: "dropped" }, noted: { comment: "note words" } }), item("b", { title: "Secret", cover: cover("b") })));
  const text = await json(at);
  for (const word of ['"raw"', '"key"', '"hint"', '"suggestion"', '"noted"', '"match"', "Secret", "my own line", "note words"]) assert.ok(!text.includes(word), word);
  assert.deepEqual(await out(at), ["games-a-240.webp", "games-a-600.webp"]);
});

test("publishing again removes covers no longer used", async () => {
  const at = await root(["a-600.webp", "a-240.webp", "b-600.webp", "b-240.webp"]);
  const d = tierOf("S", ok("a", { cover: cover("a") }), ok("b", { cover: cover("b") }));
  await publish(at, d);
  assert.equal((await out(at)).length, 4);
  await publish(at, applyOp(d, { type: "place", id: "a", tier: null }));
  assert.deepEqual(await out(at), ["games-b-240.webp", "games-b-600.webp"]);
});

test("a missing cover file stops publishing before anything changes", async () => {
  const at = await root(["a-600.webp", "a-240.webp"]);
  const good = tierOf("S", ok("a", { cover: cover("a") }));
  await publish(at, good);
  const before = [await json(at), await out(at)];
  const bad = applyOp({ ...good, items: { ...good.items, b: ok("b", { title: "Bee", cover: cover("b") }) } }, { type: "place", id: "b", tier: "S" });
  await assert.rejects(publish(at, bad), /Bee/);
  assert.deepEqual([await json(at), await out(at)], before);
});

test("addresses and file names use the corrected title, not the note's", async () => {
  const at = await root(["games-dead-pace-x1-600.webp", "games-dead-pace-x1-240.webp"]);
  await publish(at, tierOf("S", ok("games-dead-pace", { title: "Dead Space", part: "DLC", cover: cover("games-dead-pace-x1") })));
  assert.ok(!(await json(at)).includes("dead-pace"));
  assert.equal(JSON.parse(await json(at)).categories[0].items[0].id, "games-dead-space-dlc");
  assert.deepEqual(await out(at), ["games-dead-space-dlc-x1-240.webp", "games-dead-space-dlc-x1-600.webp"]);
});

test("two published items never share an address, whatever their order", () => {
  const at = (d: Draft) => Object.fromEntries(games(d).items.map((i) => [i.year, i.id]));
  const [a, b] = [ok("a", { title: "Prey", year: "2006" }), ok("b", { title: "Prey", year: "2017" })];
  assert.deepEqual(at(tierOf("S", a, b)), { 2006: "games-prey", 2017: "games-prey-2" });
  assert.deepEqual(at(tierOf("S", b, a)), { 2006: "games-prey", 2017: "games-prey-2" });
});

test("pictures list the confirmed top 10 only, best first", () => {
  const d = tierOf("S", item("hidden", { title: "Secret" }), ok("a", { title: "Aa", part: "DLC", cover: cover("a") }), ...Array.from({ length: 11 }, (_, i) => ok(`g${i}`)));
  const [p] = publishView(d).pictures;
  assert.deepEqual([p.id, p.title, p.items.length], ["games", "Games", 10]);
  assert.deepEqual(p.items[0], { title: "Aa · DLC", cover: "a-600.webp" });
  assert.deepEqual(p.tiers.map((t) => [t.tier, t.items.length]), [["S", 12]]);
  assert.ok(!JSON.stringify(p).includes("Secret"));
});

test("a category with only dropped games has no picture", () => {
  assert.deepEqual(picturesNeeded(withItems(ok("a", { label: "dropped" }))), []);
});

test("pictures are published under names that change with their content, and old ones go", async () => {
  const at = await root([]);
  const d = tierOf("S", ok("a"));
  await publish(at, d);
  const first = JSON.parse(await json(at));
  assert.match(first.categories[0].share.story, /^share-games-story-[0-9a-f]{8}\.jpg$/);
  assert.match(first.share, /^share-all-wide-[0-9a-f]{8}\.jpg$/);
  assert.deepEqual(await all(at), [first.share, first.categories[0].share.story, first.categories[0].share.wide].sort());
  await publish(at, d, "other");
  const second = JSON.parse(await json(at));
  assert.notEqual(second.share, first.share);
  assert.equal((await all(at)).length, 3);
});

test("a missing picture stops publishing before anything changes", async () => {
  const at = await root([]);
  await assert.rejects(write(at, tierOf("S", ok("a")), new Map([["games-story", Buffer.from("x")]])), /picture/i);
  assert.deepEqual((await readdir(at)).sort(), [".ranked"]);
});

test("movies and shows get a readable address", () => {
  assert.equal(publishView({ ...tierOf("S", ok("a", { category: "screen" })) }).pictures[0].slug, "movies");
});

test("the page can draw its own pictures from what is published", () => {
  const d = tierOf("S", ok("a", { title: "Aa", cover: cover("a") }));
  const { view, pictures } = publishView(d);
  assert.deepEqual(picturePlans(view.categories)[0].items, [{ title: "Aa", cover: "games-aa-600.webp" }]);
  assert.deepEqual(pictures[0].items, [{ title: "Aa", cover: "a-600.webp" }]);
});
