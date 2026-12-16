import { test } from "node:test";
import assert from "node:assert/strict";
import { applyOp, applyUndo, dropped, OpError, ranked, undoFor, unranked, type Op, joinable, inRow } from "../../src/lib/ranked/draft.ts";
import { ids, item, tierOf, withItems } from "./helpers.ts";

test("top 10 reads S left to right, then A", () => {
  let d = withItems("a", "b", "c");
  d = applyOp(d, { type: "place", id: "a", tier: "A" });
  d = applyOp(d, { type: "place", id: "b", tier: "S" });
  d = applyOp(d, { type: "place", id: "c", tier: "S", index: 0 });
  assert.deepEqual(ranked(d, "games"), [
    { id: "c", tier: "S", place: 1 },
    { id: "b", tier: "S", place: 2 },
    { id: "a", tier: "A", place: 3 },
  ]);
});

test("moving within a tier never duplicates or loses an item", () => {
  const d = tierOf("S", "a", "b", "c");
  for (const index of [0, 1, 2, 99]) {
    const s = ids(applyOp(d, { type: "place", id: "b", tier: "S", index }), "S");
    assert.equal(s.indexOf("b"), Math.min(index, 2));
    assert.deepEqual([...s].sort(), ["a", "b", "c"]);
  }
});

test("an operation bumps the revision and leaves the old draft alone", () => {
  const d = tierOf("S", "a", "b");
  const before = structuredClone(d);
  const next = applyOp(d, { type: "place", id: "a", tier: null });
  assert.equal(next.revision, d.revision + 1);
  assert.deepEqual(d, before);
  assert.deepEqual(unranked(next, "games").map((i) => i.id), ["a"]);
});

test("unknown items are refused", () => {
  assert.throws(() => applyOp(withItems("a"), { type: "place", id: "zzz", tier: "S" }), OpError);
});

test("dropped games are not ranked", () => {
  const d = withItems(item("a", { label: "dropped" }));
  assert.throws(() => applyOp(d, { type: "place", id: "a", tier: "S" }), /Dropped games are not ranked/);
  assert.deepEqual(unranked(d, "games"), []);
  assert.deepEqual(dropped(d, "games").map((i) => i.id), ["a"]);
});

test("dropping a ranked game and undoing the label puts it back in its place", () => {
  let d = applyOp(tierOf("B", "a", "b", "c"), { type: "label", id: "b", label: "dropped" });
  assert.deepEqual(ids(d, "B"), ["a", "c"]);
  d = applyOp(d, { type: "label", id: "b", label: null });
  assert.deepEqual(ids(d, "B"), ["a", "b", "c"]);
  assert.equal(d.items.b.label, undefined);
  assert.deepEqual(d.remembered, {});
});

test("replayed games keep their rank", () => {
  const d = applyOp(tierOf("S", "a"), { type: "label", id: "a", label: "replayed" });
  assert.deepEqual(ids(d, "S"), ["a"]);
});

test("replayed games without a tier have their own row instead of waiting in the pile", () => {
  const d = withItems(item("a", { label: "replayed" }), "b");
  assert.deepEqual(inRow(d, "games", "replayed").map((i) => i.id), ["a"]);
  assert.deepEqual(unranked(d, "games").map((i) => i.id), ["b"]);
  const placed = applyOp(d, { type: "place", id: "a", tier: "S" });
  assert.deepEqual([inRow(placed, "games", "replayed"), ids(placed, "S"), placed.items.a.label], [[], ["a"], "replayed"]);
});

test("moving a game to the replayed row takes it out of its tier, and one undo brings it back", () => {
  const before = tierOf("B", "a", "b");
  const op: Op = { type: "row", id: "a", label: "replayed" };
  const d = applyOp(before, op);
  assert.deepEqual([ids(d, "B"), inRow(d, "games", "replayed").map((i) => i.id)], [["b"], ["a"]]);
  const back = applyUndo(d, undoFor(before, op));
  assert.deepEqual([ids(back, "B"), back.items.a.label], [["a", "b"], undefined]);
});

test("a dropped game moved to the replayed row does not go back to its old tier", () => {
  const d = applyOp(applyOp(tierOf("B", "a"), { type: "label", id: "a", label: "dropped" }), { type: "row", id: "a", label: "replayed" });
  assert.deepEqual([ids(d, "B"), d.remembered, d.items.a.label], [[], {}, "replayed"]);
});

test("ongoing games have their own row too, and can move on to replayed", () => {
  const d = applyOp(tierOf("B", "a", "b"), { type: "row", id: "a", label: "playing" });
  assert.deepEqual([ids(d, "B"), inRow(d, "games", "playing").map((i) => i.id), unranked(d, "games")], [["b"], ["a"], []]);
  const later = applyOp(d, { type: "row", id: "a", label: "replayed" });
  assert.deepEqual([inRow(later, "games", "playing"), inRow(later, "games", "replayed").map((i) => i.id)], [[], ["a"]]);
});

test("a row is only for its two labels", () => {
  assert.throws(() => applyOp(withItems("a"), { type: "row", id: "a", label: "dropped" } as unknown as Op), /There is no row/);
});

test("shows can be ongoing, not replayed; books and manga have no rows", () => {
  const d = withItems(item("a", { category: "screen" }), item("b", { category: "books" }));
  assert.deepEqual(inRow(applyOp(d, { type: "row", id: "a", label: "playing" }), "screen", "playing").map((i) => i.id), ["a"]);
  assert.throws(() => applyOp(d, { type: "row", id: "a", label: "replayed" }), /There is no row/);
  assert.throws(() => applyOp(d, { type: "row", id: "b", label: "playing" }), /There is no row/);
});

test("a title added by hand can be removed although it is not missing", () => {
  const d = withItems(item("a", { byHand: true }), "b");
  assert.deepEqual(Object.keys(applyOp(d, { type: "remove", id: "a" }).items), ["b"]);
  assert.throws(() => applyOp(d, { type: "remove", id: "b" }), /still in the note/);
});

test("an item needs a real title before it can be checked", () => {
  const d = withItems(item("a", { match: "needs-name" }), item("b", { title: " " }));
  assert.throws(() => applyOp(d, { type: "check", id: "a", checked: true }), OpError);
  assert.throws(() => applyOp(d, { type: "check", id: "b", checked: true }), OpError);
  const named = applyOp(d, { type: "edit", id: "a", fields: { title: "Real name" } });
  assert.equal(named.items.a.match, "none");
  assert.equal(applyOp(named, { type: "check", id: "a", checked: true }).items.a.match, "checked");
});

test("accepting a suggestion applies it, ignoring it only clears it", () => {
  const d = tierOf("A", item("a", { suggestion: { label: "dropped", comment: "boring" } }));
  const yes = applyOp(d, { type: "suggestion", id: "a", accept: true });
  assert.deepEqual([yes.items.a.label, yes.items.a.comment, yes.items.a.suggestion, ids(yes, "A")], ["dropped", "boring", undefined, []]);
  const no = applyOp(d, { type: "suggestion", id: "a", accept: false });
  assert.deepEqual([no.items.a.label, no.items.a.suggestion, ids(no, "A")], [undefined, undefined, ["a"]]);
});

test("joining a corrected line keeps the ranked item", () => {
  let d = tierOf("S", item("old", { missing: true, title: "Astro Bot", comment: "x" }));
  d.items.new = item("new", { raw: "Astro bot", key: "astro-bot|" });
  d = applyOp(d, { type: "join", missingId: "old", newId: "new" });
  assert.deepEqual(Object.keys(d.items), ["old"]);
  assert.deepEqual([d.items.old.raw, d.items.old.key, d.items.old.title, d.items.old.comment, d.items.old.missing], ["Astro bot", "astro-bot|", "Astro Bot", "x", undefined]);
  assert.deepEqual(ids(d, "S"), ["old"]);
});

test("joining needs a missing item and the same category", () => {
  const d = withItems(item("old", { missing: true }), "here", item("film", { category: "screen" }));
  assert.throws(() => applyOp(d, { type: "join", missingId: "here", newId: "old" }), OpError);
  assert.throws(() => applyOp(d, { type: "join", missingId: "old", newId: "film" }), OpError);
});

test("only items missing from the note can be removed", () => {
  const d = tierOf("S", item("old", { missing: true }), "here");
  assert.throws(() => applyOp(d, { type: "remove", id: "here" }), OpError);
  const after = applyOp(d, { type: "remove", id: "old" });
  assert.deepEqual([Object.keys(after.items), ids(after, "S")], [["here"], ["here"]]);
});

test("undo of a move survives a cover arriving for another item", () => {
  const before = tierOf("S", "a", "b");
  const op: Op = { type: "place", id: "a", tier: "D" };
  const u = undoFor(before, op);
  let d = applyOp(before, op);
  d = applyOp(d, { type: "proposal", id: "b", fields: { year: "2024" }, checked: false });
  const revision = d.revision;
  d = applyUndo(d, u);
  assert.deepEqual(ids(d, "S"), ["a", "b"]);
  assert.equal(d.items.b.year, "2024");
  assert.equal(d.revision, revision + 1);
});

test("undo brings back a removed item and splits a join", () => {
  const d = tierOf("S", item("old", { missing: true }));
  d.items.new = item("new");
  for (const op of [{ type: "remove", id: "old" }, { type: "join", missingId: "old", newId: "new" }] as Op[]) {
    const back = applyUndo(applyOp(d, op), undoFor(d, op));
    assert.deepEqual([back.items, back.tiers], [d.items, d.tiers]);
  }
});

test("a cover alone does not name an unnamed item", () => {
  const d = withItems(item("a", { match: "needs-name" }));
  assert.equal(applyOp(d, { type: "proposal", id: "a", fields: { link: "x" }, checked: true }).items.a.match, "needs-name");
  assert.equal(applyOp(d, { type: "proposal", id: "a", fields: { title: "Found" }, checked: true }).items.a.match, "checked");
});

test("a missing item can be joined to an unranked, ongoing, replayed or dropped line, not a ranked one", () => {
  const d = withItems(item("old", { missing: true }), item("new"), item("bad", { label: "dropped" }), item("twice", { label: "replayed" }), item("now", { label: "playing" }), item("top"), item("gone", { missing: true }), item("book", { category: "books" }));
  assert.deepEqual(joinable(applyOp(d, { type: "place", id: "top", tier: "S" }), "old").map((i) => i.id), ["new", "now", "twice", "bad"]);
});

test("movies and shows have an F tier below D, also in a draft from before it existed", () => {
  const film = (id: string) => item(id, { category: "screen" });
  const before = withItems(film("a"), film("b"), film("c"));
  assert.equal(before.tiers.screen.F, undefined);
  let d = applyOp(before, { type: "place", id: "a", tier: "F" });
  d = applyOp(d, { type: "place", id: "b", tier: "F", index: 0 });
  d = applyOp(d, { type: "place", id: "c", tier: "D" });
  assert.deepEqual(ranked(d, "screen").map((r) => [r.id, r.tier, r.place]), [["c", "D", 1], ["b", "F", 2], ["a", "F", 3]]);
  assert.deepEqual(unranked(d, "screen"), []);
  assert.deepEqual(ids(applyOp(d, { type: "place", id: "a", tier: "S" }), "F", "screen"), ["b"]);
  const u = undoFor(before, { type: "place", id: "a", tier: "F" });
  assert.deepEqual(applyUndo(d, u).tiers, before.tiers);
});

test("the other categories have no F tier", () => {
  assert.throws(() => applyOp(withItems("a"), { type: "place", id: "a", tier: "F" }), OpError);
});
