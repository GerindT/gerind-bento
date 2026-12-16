import { test } from "node:test";
import assert from "node:assert/strict";
import { rankedCard } from "../../src/lib/ranked/card.ts";
import type { PublishedItem } from "../../src/lib/ranked/publish-view.ts";

const base: PublishedItem = { id: "screen-x", title: "X", by: "Someone", year: "2020", link: "https://www.themoviedb.org/movie/1", kind: "film", comment: "" };
const card = (over: Partial<PublishedItem> = {}) => rankedCard({ ...base, ...over }, { id: "screen", title: "Movies & Shows" }, "/c/");
const chips = (over: Partial<PublishedItem>) => card(over).chips.map((c) => [c.label, Boolean(c.hot)]);

test("tier and place are chips, and only S is highlighted", () => {
  assert.deepEqual(chips({ tier: "S", place: 1 }), [["#1", false], ["S tier", true]]);
  assert.deepEqual(chips({ tier: "B" }), [["B tier", false]]);
});

test("labels and series status in plain words", () => {
  assert.deepEqual(chips({ label: "dropped" }), [["Dropped", false]]);
  assert.deepEqual(chips({ label: "playing", tier: "A" }), [["A tier", false], ["Still playing", false]]);
  assert.deepEqual(chips({ label: "replayed" }), [["Replayed", false]]);
  assert.deepEqual(chips({ seriesStatus: "ongoing" }), [["Ongoing", false]]);
  assert.deepEqual(chips({ seriesStatus: "finished" }), [["Finished", false]]);
});

test("a season is part of the title", () => {
  assert.equal(card({ title: "True Detective", part: "Season 1" }).title, "True Detective · Season 1");
});

test("the card has its own address and steps through its category", () => {
  const c = card();
  assert.deepEqual([c.href, c.set, c.setLabel], ["/media/2026?p=screen-x", "screen", "Movies & Shows"]);
});

test("meta says what it is and when", () => {
  assert.deepEqual(card().meta, ["Film", "2020"]);
  assert.deepEqual(card({ kind: undefined, year: "" }).meta, ["Movies & Shows", ""]);
});

test("nothing is shown for what is empty", () => {
  const c = card({ by: "", link: "" });
  assert.deepEqual([c.role, c.lines, c.links, c.images], [undefined, [], [], []]);
  assert.deepEqual([card({ comment: "Great" }).lines, card().role], [["Great"], "By Someone"]);
});

test("only web links are linked, named after their site", () => {
  assert.deepEqual(card({ link: "javascript:alert(1)" }).links, []);
  assert.equal(card().links[0].label, "Open on TMDB");
  assert.equal(card({ link: "https://example.org/x" }).links[0].label, "Open on example.org");
});

test("tall covers fill the card, wide art is shown whole", () => {
  const tall = card({ cover: { large: "a.webp", small: "b.webp", w: 600, h: 900 } });
  assert.deepEqual([tall.images, tall.portrait, tall.contain], [[{ src: "/c/a.webp", alt: "Cover of X" }], true, false]);
  const wide = card({ cover: { large: "a.webp", small: "b.webp", w: 460, h: 215 } });
  assert.deepEqual([wide.portrait, wide.contain], [false, true]);
});
