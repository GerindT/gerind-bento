import { test } from "node:test";
import assert from "node:assert/strict";
import { addCategory, addImages, brandOf, emptyList, isList, MAX_CATEGORIES, nameFrom, place, plansOf, readCopy, removeCategory, removeImage, rename, renameCategory, setName, setTier, wrapFrom, writeCopy, type List } from "../../src/lib/tiers/list.ts";

const img = (id: string) => ({ id, name: id.toUpperCase(), w: 600, h: 900 });
const start = (...ids: string[]): List => addImages(emptyList("2026", "c1"), "c1", ids.map(img));
const c = (l: List, i = 0) => l.categories[i];
const cover = (id: string) => `blob:${id}`;

test("new pictures wait in the pile of their category", () => {
  const l = start("a", "b");
  assert.deepEqual([c(l).pile, c(l).tiers, l.images.a.name], [["a", "b"], [[], [], [], [], []], "A"]);
});

test("placing moves a picture, never copies it, and leaves the old list alone", () => {
  const l = start("a", "b", "c");
  const one = place(place(l, "a", 0), "b", 0, 0);
  assert.deepEqual([c(one).tiers[0], c(one).pile], [["b", "a"], ["c"]]);
  const two = place(one, "b", 0, 1);
  assert.deepEqual(c(two).tiers[0], ["a", "b"]);
  assert.deepEqual(c(place(two, "b", null)).pile, ["c", "b"]);
  assert.deepEqual(c(l).pile, ["a", "b", "c"]);
});

test("placing somewhere that does not exist changes nothing", () => {
  const l = start("a");
  assert.equal(place(l, "a", 9), l);
  assert.equal(place(l, "zzz", 0), l);
});

test("pictures, categories and tiers can be renamed and removed", () => {
  let l = addCategory(place(start("a", "b"), "a", 1), "c2", "Films");
  l = addImages(l, "c2", [img("x")]);
  l = setTier(setName(renameCategory(rename(l, "a", "Alpha"), "c1", "Games"), "My year"), 0, "God");
  assert.deepEqual([l.images.a.name, c(l).title, l.name, l.tiers[0]], ["Alpha", "Games", "My year", "God"]);
  l = removeImage(l, "a");
  assert.deepEqual([c(l).tiers[1], l.images.a], [[], undefined]);
  l = removeCategory(l, "c1");
  assert.deepEqual([l.categories.map((k) => k.id), Object.keys(l.images)], [["c2"], ["x"]]);
  assert.equal(removeCategory(l, "c2"), l, "the last category stays");
});

test("there is a limit to the categories", () => {
  let l = start();
  for (let i = 2; i < 20; i++) l = addCategory(l, `c${i}`, "X");
  assert.equal(l.categories.length, MAX_CATEGORIES);
});

test("the pictures show ranked titles only, best first, with the tier names", () => {
  let l = setTier(start("a", "b", "c", "d"), 2, "Fine");
  l = place(place(place(renameCategory(l, "c1", "Best Games!"), "b", 0), "a", 2), "c", 2);
  const [p] = plansOf(l, cover);
  assert.deepEqual([p.title, p.slug], ["Best Games!", "best-games"]);
  assert.deepEqual(p.items, [{ title: "B", cover: "blob:b" }, { title: "A", cover: "blob:a" }, { title: "C", cover: "blob:c" }]);
  assert.deepEqual(p.tiers.map((t) => [t.tier, t.at, t.items.length]), [["S", 0, 1], ["Fine", 2, 2]]);
  assert.deepEqual(plansOf(start("a"), cover), []);
});

test("an unnamed tier or category still gets something to show", () => {
  const [p] = plansOf(setTier(renameCategory(place(start("a"), "a", 0), "c1", "  "), 0, ""), cover);
  assert.deepEqual([p.title, p.slug, p.tiers[0].tier], ["My list", "my-list", "S"]);
});

test("the wrap-up counts what is ranked and leaves out what it cannot know", () => {
  let l = addImages(addCategory(start("a", "b"), "c2", "Films"), "c2", [img("x"), img("y")]);
  l = place(place(place(l, "a", 0), "x", 1), "y", 0);
  const w = wrapFrom(l, cover);
  assert.equal(w.total, 3);
  assert.deepEqual(w.counts, [{ title: "My list", n: 1 }, { title: "Films", n: 2 }]);
  assert.deepEqual(w.ones.map((o) => o.item.title), ["A", "Y"]);
  assert.deepEqual([w.best.items.length, w.best.of], [2, 3]);
  assert.deepEqual([w.time, w.makers, w.dropped], [undefined, [], []]);
});

test("a copy can be opened again", () => {
  const l = place(start("a", "b"), "a", 0);
  const files = { a: "data:image/webp;base64,AAAA", b: "data:image/png;base64,BBBB" };
  assert.deepEqual(readCopy(writeCopy(l, files)), { list: l, files });
});

test("a file that is not a copy, or was changed, is refused", () => {
  const l = start("a");
  const good = { a: "data:image/webp;base64,AAAA" };
  for (const bad of ["", "{}", "[]", "null", "not json", writeCopy(l, {}), writeCopy(l, { a: "https://evil.test/x.png" }), writeCopy(l, { a: "data:image/svg+xml;base64,AAAA" }), writeCopy(l, { a: 'data:image/png;base64,AA"><script>' })])
    assert.equal(readCopy(bad), null, bad.slice(0, 60));
  const twice = structuredClone(l);
  twice.categories[0].tiers[0].push("a");
  assert.equal(readCopy(writeCopy(twice, good)), null);
  const ghost = structuredClone(l);
  ghost.categories[0].pile.push("ghost");
  assert.equal(readCopy(writeCopy(ghost, good)), null);
});

test("odd values in a saved list are recognised", () => {
  const l = start("a");
  assert.ok(isList(l));
  for (const bad of [null, 3, { ...l, version: 2 }, { ...l, tiers: ["S"] }, { ...l, categories: [] }, { ...l, name: 5 }, { ...l, images: { a: { id: "b", name: "x", w: 1, h: 1 } } }, { ...l, images: {} }, { ...l, images: { ...l.images, lost: img("lost") } }]) assert.ok(!isList(bad));
});

test("a file name becomes a readable title", () => {
  assert.equal(nameFrom("hollow-knight_silksong.PNG"), "hollow knight silksong");
  assert.equal(nameFrom("Alien (1979).jpg"), "Alien (1979)");
  assert.equal(nameFrom(".png"), "Untitled");
  assert.equal(nameFrom("a".repeat(300) + ".png").length, 80);
});

test("the pictures carry the visitor's own name and where they were made", () => {
  const b = brandOf(setName(start(), "Best of 2026"));
  assert.deepEqual([b.name, b.address("games"), b.top], ["Best of 2026", "made on gerind.dev/rank", "S tier"]);
  assert.equal(brandOf(setName(start(), " ")).name, "My");
  assert.equal(brandOf(setTier(start(), 0, "Masterpieces")).top, "Masterpieces");
});
