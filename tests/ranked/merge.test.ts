import { test } from "node:test";
import assert from "node:assert/strict";
import { applyOp, emptyDraft } from "../../src/lib/ranked/draft.ts";
import { ImportRefused, mergeNote } from "../../tools/ranked/merge.ts";

test("re-import keeps rankings, edits and covers", () => {
  let d = mergeNote(emptyDraft(), "#Games\nAstrobot").draft;
  d = applyOp(d, { type: "edit", id: "games-astrobot", fields: { title: "Astro Bot", comment: "x" } });
  d = applyOp(d, { type: "place", id: "games-astrobot", tier: "S" });
  const r = mergeNote(d, "#Games\nAstrobot\nFactorio");
  assert.deepEqual(r.report.added, ["games-factorio"]);
  assert.deepEqual(r.draft.items["games-astrobot"], d.items["games-astrobot"]);
  assert.deepEqual(r.draft.tiers.games.S, ["games-astrobot"]);
  assert.equal(r.draft.revision, d.revision + 1);
});

test("a new item carries what the note says", () => {
  const { draft } = mergeNote(emptyDraft(), "#Movies/Shows\nThe bear s05\n#Dropped\nReplaced (too slow)\n#Manga\nGhost opera (not the name, ongoing)\n#Books\n1984");
  const pick = (id: string) => {
    const { title, part, kind, label, comment, seriesStatus, match } = draft.items[id];
    return { title, part, kind, label, comment, seriesStatus, match };
  };
  const base = { part: undefined, label: undefined, comment: "", seriesStatus: undefined, match: "none" };
  assert.deepEqual(pick("screen-the-bear-season-5"), { ...base, title: "The bear", part: "Season 5", kind: "show" });
  assert.deepEqual(pick("games-replaced"), { ...base, title: "Replaced", kind: "game", label: "dropped", comment: "too slow" });
  assert.deepEqual(pick("manga-ghost-opera"), { ...base, title: "Ghost opera", kind: "manga", seriesStatus: "ongoing", match: "needs-name" });
  assert.deepEqual(pick("books-1984"), { ...base, title: "1984", kind: "book" });
});

test("vanished lines are flagged, never deleted, and can return", () => {
  const d = mergeNote(emptyDraft(), "#Games\nA\nB").draft;
  const gone = mergeNote(d, "#Games\nA");
  assert.equal(gone.draft.items["games-b"].missing, true);
  assert.deepEqual(gone.report.missing, ["games-b"]);
  const back = mergeNote(gone.draft, "#Games\nA\nB");
  assert.equal(back.draft.items["games-b"].missing, undefined);
  assert.deepEqual(back.report.returned, ["games-b"]);
});

test("a ranked game moved to Dropped is only suggested", () => {
  const d = applyOp(mergeNote(emptyDraft(), "#Games\nA").draft, { type: "place", id: "games-a", tier: "B" });
  const m = mergeNote(d, "#Dropped\nA (boring)");
  assert.deepEqual(m.draft.tiers.games.B, ["games-a"]);
  assert.deepEqual(m.draft.items["games-a"].suggestion, { label: "dropped", comment: "boring" });
  assert.deepEqual(m.report.suggested, ["games-a"]);
});

test("a suggestion that was ignored does not come back", () => {
  let d = mergeNote(emptyDraft(), "#Games\nA").draft;
  d = mergeNote(d, "#Dropped\nA (boring)").draft;
  d = applyOp(d, { type: "suggestion", id: "games-a", accept: false });
  const again = mergeNote(d, "#Dropped\nA (boring)");
  assert.equal(again.draft.items["games-a"].suggestion, undefined);
  assert.deepEqual(again.report.suggested, []);
});

test("a label or comment changed on the board is not argued with", () => {
  let d = mergeNote(emptyDraft(), "#Dropped\nA (borring)").draft;
  d = applyOp(d, { type: "edit", id: "games-a", fields: { comment: "boring" } });
  d = applyOp(d, { type: "label", id: "games-a", label: "playing" });
  assert.deepEqual(mergeNote(d, "#Dropped\nA (borring)").report.suggested, []);
});

test("a finished series is suggested", () => {
  const d = mergeNote(emptyDraft(), "#Manga\nShark (ongoing)").draft;
  assert.deepEqual(mergeNote(d, "#Manga\nShark (finished)").draft.items["manga-shark"].suggestion, { seriesStatus: "finished" });
});

test("listed under Games and Replayed is one labelled item", () => {
  const d = mergeNote(emptyDraft(), "#Games\nApex\n#Replayed\nApex").draft;
  assert.deepEqual(Object.values(d.items).map((i) => [i.id, i.label]), [["games-apex", "replayed"]]);
});

test("a book and a film can share a title", () => {
  const d = mergeNote(emptyDraft(), "#Books\nEast of eden\n#Movies/Shows\nEast of eden").draft;
  assert.deepEqual(Object.keys(d.items).sort(), ["books-east-of-eden", "screen-east-of-eden"]);
});

for (const bad of ["", "   \n", "just text, no headings"])
  test(`refuses a note with no items: ${JSON.stringify(bad)}`, () => {
    assert.throws(() => mergeNote(emptyDraft(), bad), ImportRefused);
  });

test("refuses when more than half the known items vanished", () => {
  const d = mergeNote(emptyDraft(), "#Games\nA\nB\nC\nD\nE\nF").draft;
  assert.throws(() => mergeNote(d, "#Games\nA\nB"), ImportRefused);
});

const dunes = "#Movies/Shows\nDune (1984)\nDune (2021)";
const hints = (d: ReturnType<typeof mergeNote>["draft"]) => Object.values(d.items).map((i) => [i.id, i.hint, i.missing]);

test("titles that differ only in brackets stay apart, in any order", () => {
  const d = mergeNote(emptyDraft(), dunes).draft;
  assert.deepEqual(hints(d), [["screen-dune", "1984", undefined], ["screen-dune-2", "2021", undefined]]);
  const turned = mergeNote(d, "#Movies/Shows\nDune (2021)\nDune (1984)");
  assert.deepEqual([turned.report.added, hints(turned.draft)], [[], hints(d)]);
});

test("removing one of two bracket titles flags the right one", () => {
  const d = mergeNote(emptyDraft(), `${dunes}\nCure`).draft;
  const m = mergeNote(d, "#Movies/Shows\nDune (2021)\nCure");
  assert.deepEqual([m.report.added, m.report.missing], [[], ["screen-dune"]]);
});

test("a second bracket title added later does not take over the first", () => {
  const d = mergeNote(emptyDraft(), "#Movies/Shows\nDune (2021)").draft;
  const m = mergeNote(d, dunes);
  assert.deepEqual(hints(m.draft), [["screen-dune", "2021", undefined], ["screen-dune-2", "1984", undefined]]);
});

test("lines kept as one item are reported", () => {
  assert.deepEqual(mergeNote(emptyDraft(), "#Games\nApex\nRez\n#Replayed\nApex").report.merged, ["Apex"]);
});

test("an unanswered suggestion survives another change in the note", () => {
  let d = mergeNote(emptyDraft(), "#Games\nA").draft;
  d = mergeNote(d, "#Dropped\nA").draft;
  d = mergeNote(d, "#Dropped\nA (boring)").draft;
  assert.deepEqual(d.items["games-a"].suggestion, { label: "dropped", comment: "boring" });
  assert.deepEqual(mergeNote(d, "#Games\nA").draft.items["games-a"].suggestion, undefined);
});

test("a title added by hand is not missing from the note, and becomes a normal one when the note gets it", () => {
  const { draft } = mergeNote(emptyDraft(), "#Games\nOne\nTwo");
  draft.items["games-three"] = { ...draft.items["games-one"], id: "games-three", raw: "Three", key: "three|", title: "Three", byHand: true };
  const same = mergeNote(draft, "#Games\nOne\nTwo");
  assert.deepEqual([same.report.missing, same.draft.items["games-three"].missing, same.draft.items["games-three"].byHand], [[], undefined, true]);
  const noted = mergeNote(draft, "#Games\nOne\nTwo\nthree");
  assert.deepEqual([noted.report.added, noted.draft.items["games-three"].byHand], [[], undefined]);
});
