import { test } from "node:test";
import assert from "node:assert/strict";
import { previewView } from "../../src/lib/ranked/publish-view.ts";
import { makersOf, wrapOf } from "../../src/lib/ranked/wrap.ts";
import { mosaic, type Box } from "../../src/lib/ranked/pictures.ts";
import { applyOp } from "../../src/lib/ranked/draft.ts";
import type { Item } from "../../src/lib/ranked/types.ts";
import { item, tierOf, withItems } from "./helpers.ts";

const ok = (id: string, over: Partial<Item> = {}) => item(id, { match: "checked", ...over });
const wrap = (...items: Item[]) => wrapOf(previewView(tierOf("S", ...items)).view);

test("company endings are not makers of their own", () => {
  assert.deepEqual(makersOf("CAPCOM Co., Ltd."), ["CAPCOM"]);
  assert.deepEqual(makersOf("KOEI TECMO GAMES CO., LTD."), ["KOEI TECMO GAMES"]);
  assert.deepEqual(makersOf("Monstars Inc., Resonair"), ["Monstars", "Resonair"]);
  assert.deepEqual(makersOf("Scott Snyder, Nick Dragotta"), ["Scott Snyder", "Nick Dragotta"]);
  assert.deepEqual(makersOf(""), []);
});

test("the wrap-up counts everything on the page, ranked or not", () => {
  let d = withItems(ok("a", { year: "2026" }), ok("b", { year: "1908", title: "Old" }), ok("c", { label: "dropped", comment: "clunky" }), ok("d", { label: "playing" }), item("secret", { title: "Secret" }));
  d = applyOp(d, { type: "place", id: "a", tier: "A" });
  d = applyOp(d, { type: "place", id: "b", tier: "S" });
  const w = wrapOf(previewView(d).view);
  assert.equal(w.total, 4);
  assert.deepEqual(w.counts, [{ title: "Games", n: 4 }]);
  assert.deepEqual(w.ones.map((o) => [o.category, o.item.title]), [["Games", "Old"]]);
  assert.deepEqual([w.best.items.map((i) => i.title), w.best.of], [["Old"], 2]);
  assert.deepEqual(w.dropped.map((i) => [i.title, i.comment]), [["c", "clunky"]]);
  assert.ok(!JSON.stringify(w).includes("Secret"));
});

test("the oldest title and the share of new ones ignore titles without a year", () => {
  const w = wrap(ok("a", { year: "2026" }), ok("b", { year: "1908" }), ok("c", { year: "" }), ok("d", { year: "2026" }));
  assert.deepEqual([w.time?.fresh, w.time?.dated, w.time?.oldest.title, w.time?.oldest.year], [2, 3, "b", "1908"]);
  assert.equal(wrap(ok("a")).time, undefined);
});

test("a maker counts from three different titles; seasons of one show are one title", () => {
  const by = (id: string, name: string, title = id) => ok(id, { by: name, title });
  assert.deepEqual(wrap(by("a", "Junji Ito"), by("b", "Junji Ito")).makers, []);
  assert.deepEqual(wrap(by("a", "X", "Show"), by("b", "X", "Show"), by("c", "X", "Show")).makers, []);
  const w = wrap(by("a", "CAPCOM Co., Ltd."), by("b", "Capcom"), by("c", "CAPCOM"), by("d", "Other"));
  assert.deepEqual(w.makers.map((m) => [m.name, m.items.length]), [["CAPCOM", 3]]);
});

test("tops list the first five of each category", () => {
  const w = wrap(...Array.from({ length: 7 }, (_, i) => ok(`g${i}`)));
  assert.deepEqual(w.tops, [{ title: "Games", items: [{ title: "g0" }, { title: "g1" }, { title: "g2" }, { title: "g3" }, { title: "g4" }] }]);
});

test("nothing published gives an empty wrap-up", () => {
  const w = wrapOf(previewView(withItems()).view);
  assert.deepEqual([w.total, w.ones, w.makers, w.dropped, w.time], [0, [], [], [], undefined]);
});

const area: Box = { x: 60, y: 500, w: 960, h: 900 };
for (const n of [1, 2, 3, 5, 12, 13, 40, 100])
  test(`a mosaic of ${n} covers stays in its box`, () => {
    const l = mosaic(n, area, 16);
    assert.equal(l.length, n);
    for (const [i, b] of l.entries()) {
      assert.ok(b.x >= area.x - 0.01 && b.y >= area.y - 0.01 && b.x + b.w <= area.x + area.w + 0.01 && b.y + b.h <= area.y + area.h + 0.01, `cover ${i}`);
      assert.ok(Math.abs(b.h / b.w - 1.5) < 0.01);
      for (const c of l.slice(i + 1)) assert.ok(b.x + b.w <= c.x + 0.01 || c.x + c.w <= b.x + 0.01 || b.y + b.h <= c.y + 0.01 || c.y + c.h <= b.y + 0.01);
    }
  });
