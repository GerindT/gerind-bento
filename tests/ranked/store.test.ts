import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, readdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DraftDamaged, openStore, StaleRevision } from "../../tools/ranked/store.ts";
import { applyOp, emptyDraft } from "../../src/lib/ranked/draft.ts";
import type { Draft } from "../../src/lib/ranked/types.ts";
import { item } from "./helpers.ts";

const dir = () => mkdtemp(join(tmpdir(), "ranked-store-"));
const addA = (d: Draft): Draft => ({ ...d, revision: d.revision + 1, items: { ...d.items, a: item("a") } });
const toTier = (tier: "S" | "A" | "B") => (d: Draft) => applyOp(d, { type: "place", id: "a", tier });

test("a saved draft comes back the same", async () => {
  const at = await dir();
  assert.deepEqual(await openStore(at).load(), emptyDraft());
  const saved = await openStore(at).update(0, addA);
  assert.deepEqual(await openStore(at).load(), saved);
  assert.deepEqual((await readdir(at)).sort(), ["backups", "draft.json"]);
});

for (const [name, bytes] of [
  ["broken JSON", '{"version":1,'],
  ["an empty file", ""],
  ["a missing tier", JSON.stringify({ ...emptyDraft(), tiers: { games: { S: [] } } })],
  ["another version", JSON.stringify({ ...emptyDraft(), version: 2 })],
  ["a tier holding an unknown item", JSON.stringify({ ...emptyDraft(), tiers: { ...emptyDraft().tiers, games: { S: ["ghost"], A: [], B: [], C: [], D: [] } } })],
] as const)
  test(`a damaged draft is never overwritten: ${name}`, async () => {
    const at = await dir();
    await writeFile(join(at, "draft.json"), bytes);
    const store = openStore(at);
    await assert.rejects(store.load(), DraftDamaged);
    await assert.rejects(store.update(0, addA), DraftDamaged);
    assert.equal(await readFile(join(at, "draft.json"), "utf8"), bytes);
  });

test("an old revision is refused and gets the current draft", async () => {
  const at = await dir();
  const store = openStore(at);
  const saved = await store.update(0, addA);
  const bytes = await readFile(join(at, "draft.json"), "utf8");
  await assert.rejects(store.update(0, addA), (e) => e instanceof StaleRevision && assert.deepEqual(e.current, saved) === undefined);
  assert.equal(await readFile(join(at, "draft.json"), "utf8"), bytes);
});

test("a change that fails leaves the file alone and the next one works", async () => {
  const at = await dir();
  const store = openStore(at);
  await store.update(0, addA);
  const bytes = await readFile(join(at, "draft.json"), "utf8");
  await assert.rejects(store.update(1, () => { throw new Error("no"); }), /no/);
  assert.equal(await readFile(join(at, "draft.json"), "utf8"), bytes);
  assert.equal((await store.update(1, toTier("S"))).revision, 2);
});

test("updates sent together run one at a time", async () => {
  const store = openStore(await dir());
  await store.update(0, addA);
  const results = await Promise.allSettled([store.update(1, toTier("S")), store.update(1, toTier("A")), store.update(2, toTier("B"))]);
  assert.deepEqual(results.map((r) => r.status), ["fulfilled", "rejected", "fulfilled"]);
  assert.deepEqual((await store.load()).tiers.games.B, ["a"]);
});

test("the first save of a day keeps a copy of the day before", async () => {
  const at = await dir();
  let today = new Date(2026, 11, 21, 10);
  const store = openStore(at, () => today);
  await store.update(0, addA);
  await store.update(1, toTier("S"));
  const monday = await store.load();
  today = new Date(2026, 11, 22, 0, 30);
  await store.update(2, toTier("A"));
  await store.update(3, toTier("B"));
  assert.deepEqual((await readdir(join(at, "backups"))).sort(), ["draft-2026-12-21.json", "draft-2026-12-22.json"]);
  assert.deepEqual(JSON.parse(await readFile(join(at, "backups", "draft-2026-12-22.json"), "utf8")), monday);
});

test("a draft opens with and without an F tier, but not with a broken one", async () => {
  const at = await dir();
  const write = (tiers: object) => writeFile(join(at, "draft.json"), JSON.stringify({ ...emptyDraft(), tiers: { ...emptyDraft().tiers, screen: { ...emptyDraft().tiers.screen, ...tiers } } }));
  await write({});
  assert.equal((await openStore(at).load()).tiers.screen.F, undefined);
  await write({ F: [] });
  assert.deepEqual((await openStore(at).load()).tiers.screen.F, []);
  await write({ F: ["ghost"] });
  await assert.rejects(openStore(at).load(), DraftDamaged);
});
