import { test } from "node:test";
import assert from "node:assert/strict";
import { fitBlock, fitText, layout, SIZES, STORY_TIERS, tierLayout, type Box } from "../../src/lib/ranked/pictures.ts";

const inside = (b: Box, o: Box) => b.x >= o.x && b.y >= o.y && b.x + b.w <= o.x + o.w && b.y + b.h <= o.y + o.h;
const apart = (a: Box, b: Box) => a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y;

for (const shape of ["story", "wide", "post"] as const)
  for (let n = 1; n <= 10; n++)
    test(`${shape} with ${n}: everything fits and nothing overlaps`, () => {
      const l = layout(shape, n);
      const { w, h } = SIZES[shape];
      // Instagram puts its own buttons over the top and bottom of a Story
      const free = shape === "story" ? { x: 40, y: 250, w: w - 80, h: h - 250 - 340 } : { x: 30, y: 30, w: w - 60, h: h - 60 };
      const boxes = [l.strip, l.title, l.address, l.first, ...l.rest];
      assert.equal(l.rest.length, n - 1);
      for (const [i, b] of boxes.entries()) {
        assert.ok(inside(b, free), `box ${i} is outside`);
        for (const c of boxes.slice(i + 1)) assert.ok(apart(b, c), `box ${i} overlaps`);
      }
      for (const b of [l.cover, l.number, l.name]) assert.ok(inside(b, l.first));
      assert.ok(apart(l.cover, l.number) && apart(l.cover, l.name) && apart(l.number, l.name));
    });

const measure = (t: string) => t.length * 10;
test("text wraps on words and ends in an ellipsis when there is too much", () => {
  assert.deepEqual(fitText("Alan Wake 2", 90, 2, measure), ["Alan Wake", "2"]);
  assert.deepEqual(fitText("one two three four five", 90, 2, measure), ["one two", "three…"]);
  assert.deepEqual(fitText("Supercalifragilistic", 90, 2, measure), ["Supercal…"]);
  assert.deepEqual(fitText("", 90, 2, measure), []);
});

test("a long title gets smaller before it is cut", () => {
  const at = (px: number) => (t: string) => t.length * px * 0.6;
  const long = "100 Ghost Stories That Will Lead to My Own Death";
  const b = fitBlock(long, { x: 0, y: 0, w: 430, h: 134 }, at);
  assert.equal(b.lines.join(" "), long);
  assert.ok(b.lines.length * b.px * 1.08 <= 134 && b.px >= 24);
  assert.ok(fitBlock("Rez", { x: 0, y: 0, w: 430, h: 134 }, at).px > b.px);
  assert.match(fitBlock(`${long} `.repeat(9), { x: 0, y: 0, w: 430, h: 134 }, at).lines.at(-1)!, /…$/);
});

test("a short Story keeps its address close", () => {
  assert.ok(layout("story", 4).address.y < layout("story", 10).address.y - 200);
});

const { w: W, h: H } = SIZES.post;
for (const counts of [[1], [6, 17, 15, 4], [0, 3, 0, 1], [17, 17, 17, 17, 17], [85], [2, 0, 60, 1, 22], [1, 1, 1, 1, 1], [40, 40, 40, 40, 40]])
  test(`a tier list of ${counts.join(", ")} fits the picture`, () => {
    const l = tierLayout(counts);
    const free = { x: 30, y: 30, w: W - 60, h: H - 60 };
    assert.deepEqual(l.tiers.map((t) => t.covers.length), counts.filter((n) => n));
    assert.deepEqual(l.tiers.map((t) => t.at), counts.flatMap((n, i) => (n ? [i] : [])));
    const boxes = [l.strip, l.title, l.address, ...l.tiers.flatMap((t) => [t.letter, ...t.covers])];
    for (const [i, b] of boxes.entries()) {
      assert.ok(b.w > 0 && b.h > 0 && inside(b, free), `box ${i} is outside`);
      for (const c of boxes.slice(i + 1)) assert.ok(apart(b, c), `box ${i} overlaps`);
    }
    for (const t of l.tiers) for (const c of t.covers) assert.ok(c.y >= t.letter.y && c.y + c.h <= t.letter.y + t.letter.h && Math.abs(c.h / c.w - 1.5) < 0.01);
  });

test("covers in a tier list are as large as the space allows", () => {
  const w = (counts: number[]) => tierLayout(counts).tiers[0].covers[0].w;
  assert.ok(w([6, 4]) > w([6, 17, 15, 4]) && w([6, 17, 15, 4]) > w([17, 17, 17, 17, 17]));
});

for (const counts of [[1], [6, 18, 15, 4], [17, 17, 17, 17, 17], [40, 40, 40, 40, 40]])
  test(`a tier list of ${counts.join(", ")} fits a Story, clear of Instagram's buttons`, () => {
    const l = tierLayout(counts, STORY_TIERS);
    const boxes = l.tiers.flatMap((t) => [t.letter, ...t.covers]);
    assert.equal(boxes.length, counts.length + counts.reduce((a, b) => a + b));
    for (const b of boxes) assert.ok(inside(b, STORY_TIERS) && b.y >= 250 && b.y + b.h <= 1500);
  });
