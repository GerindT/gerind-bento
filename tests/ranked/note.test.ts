import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { parseNote } from "../../tools/ranked/note.ts";

const one = (t: string) => parseNote(t).lines[0];

test("headings survive bad spacing", () => {
  const { lines } = parseNote(" #Games\nFactorio\n#Movies/Shows \nCure\n#Manga \nShark (ongoing)\n #Books\n1984");
  assert.deepEqual(lines.map((l) => l.category), ["games", "screen", "manga", "books"]);
});

test("dropped, ongoing and replayed are games with a label", () => {
  const { lines } = parseNote("#Dropped\nReplaced (too slow)\nMh gu\n#Ongoing\nEsoteric Ebb\n #Replayed\n Apex");
  assert.deepEqual(
    lines.map((l) => [l.category, l.label, l.comment]),
    [
      ["games", "dropped", "too slow"],
      ["games", "dropped", undefined],
      ["games", "playing", undefined],
      ["games", "replayed", undefined],
    ]
  );
});

test("seasons and DLC become the part", () => {
  const part = (s: string) => {
    const l = one(`#Movies/Shows\n${s}`);
    return [l.title, l.part, l.kind];
  };
  assert.deepEqual(part("The bear s05"), ["The bear", "Season 5", "show"]);
  assert.deepEqual(part("The boondocks s01 s02"), ["The boondocks", "Seasons 1–2", "show"]);
  assert.deepEqual(part("Gen v season 2"), ["Gen v", "Season 2", "show"]);
  assert.deepEqual(part("True Detective (First season)"), ["True Detective", "Season 1", "show"]);
  const dlc = one("#Games\nSilksong dlc");
  assert.deepEqual([dlc.title, dlc.part], ["Silksong", "DLC"]);
});

test("other brackets are hints, manga brackets are series status", () => {
  assert.equal(one("#Movies/Shows\nEvil genius (documentary)").hint, "documentary");
  const m = one("#Manga\nSmash! (Finished)");
  assert.deepEqual([m.title, m.seriesStatus, m.hint], ["Smash!", "finished", undefined]);
});

test("a reminder instead of a title needs a name", () => {
  const l = one("#Manga\nGhost opera (not the name, ongoing)");
  assert.equal(l.needsName, true);
  assert.equal(l.seriesStatus, "ongoing");
});

test("dates are ignored, unknown headings are reported", () => {
  const r = parseNote("#Games\nRez 9\n01.08.2026\n#Boardgames\nCatan");
  assert.equal(r.lines.length, 1);
  assert.deepEqual(r.skipped, [{ raw: "Catan", reason: "Unknown heading: Boardgames" }]);
});

test("key ignores brackets but not seasons", () => {
  assert.equal(one("#Manga\nShark (ongoing)").key, one("#Manga\nShark (finished)").key);
  assert.notEqual(one("#Movies/Shows\nThe bear s04").key, one("#Movies/Shows\nThe bear s05").key);
});

const real = join(homedir(), "Documents/Obsidian Vault/Media 2026.md");
test("the real note reads cleanly", { skip: !existsSync(real) }, (t) => {
  const { lines, skipped } = parseNote(readFileSync(real, "utf8"));
  const counts: Record<string, number> = {};
  for (const l of lines) counts[l.category] = (counts[l.category] ?? 0) + 1;
  t.diagnostic(JSON.stringify(counts));
  assert.equal(skipped.length, 0);
  for (const c of ["games", "screen", "books", "manga"]) assert.ok(counts[c] > 0, c);
});
