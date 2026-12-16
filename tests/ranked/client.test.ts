import { test } from "node:test";
import assert from "node:assert/strict";
import { applyOp } from "../../src/lib/ranked/draft.ts";
import type { Draft } from "../../src/lib/ranked/types.ts";
import { createClient, type SaveState, keepTyped } from "../../tools/ranked/board/client.ts";
import { withItems } from "./helpers.ts";

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** A slow server that behaves like the real one. `refuse` makes the next changes fail. */
const setup = async (refuse: (n: number) => Response | Error | null = () => null) => {
  let saved: Draft = withItems("a", "b", "c", "d", "e");
  let busy = 0;
  let n = 0;
  const got: { path: string; revision: number; id?: string }[] = [];
  const f = (async (path: string, init?: RequestInit) => {
    if (path.endsWith("/draft")) return Response.json({ draft: saved, setup: { tmdb: true, noteFound: true, notePath: "" } });
    const body = JSON.parse(String(init!.body));
    got.push({ path, revision: body.revision, id: body.op?.id });
    assert.equal(++busy, 1, "two saves at once");
    await wait(5);
    busy--;
    const no = refuse(++n);
    if (no instanceof Error) throw no;
    if (no) return no;
    if (body.revision !== saved.revision) return Response.json({ error: "changed", draft: saved }, { status: 409 });
    saved = body.op ? applyOp(saved, body.op) : { ...saved, revision: saved.revision + 1 };
    return Response.json({ draft: saved });
  }) as typeof fetch;
  const shown: Draft[] = [];
  const states: SaveState[] = [];
  const client = createClient({ fetch: f, onDraft: (d) => shown.push(d), onState: (s) => states.push(s) });
  await client.start();
  return { client, got, shown, states, saved: () => saved, setSaved: (d: Draft) => (saved = d) };
};
const s = (id: string) => ({ type: "place", id, tier: "S" }) as const;

test("quick moves show at once and are saved one by one, in order", async () => {
  const t = await setup();
  for (const id of ["a", "b", "c", "d", "e"]) t.client.op(s(id));
  assert.deepEqual(t.shown.at(-1)!.tiers.games.S, ["a", "b", "c", "d", "e"]);
  await t.client.idle();
  assert.deepEqual(t.got.map((g) => [g.id, g.revision]), [["a", 0], ["b", 1], ["c", 2], ["d", 3], ["e", 4]]);
  assert.deepEqual(t.saved().tiers.games.S, ["a", "b", "c", "d", "e"]);
  assert.equal(t.states.at(-1)!.kind, "saved");
});

test("a save coming back never makes a later move jump back", async () => {
  const t = await setup();
  for (const id of ["a", "b", "c"]) t.client.op(s(id));
  const before = t.shown.length;
  await t.client.idle();
  for (const d of t.shown.slice(before)) assert.deepEqual(d.tiers.games.S, ["a", "b", "c"]);
});

test("a failed save stops, goes back to what is saved, and counts what was lost", async () => {
  const t = await setup((n) => (n === 2 ? new Error("network") : null));
  for (const id of ["a", "b", "c"]) t.client.op(s(id));
  await t.client.idle();
  assert.equal(t.got.length, 2);
  assert.deepEqual(t.shown.at(-1)!.tiers.games.S, ["a"]);
  const last = t.states.at(-1)!;
  assert.equal(last.kind, "failed");
  assert.match((last as { message: string }).message, /2 changes were not saved/);
});

test("the board works again after a failure", async () => {
  const t = await setup((n) => (n === 1 ? new Error("network") : null));
  t.client.op(s("a"));
  await t.client.idle();
  t.client.op(s("b"));
  await t.client.idle();
  assert.deepEqual([t.saved().tiers.games.S, t.states.at(-1)!.kind], [["b"], "saved"]);
});

test("a change made in another tab wins, and queued moves are dropped", async () => {
  const t = await setup();
  t.setSaved(applyOp(t.saved(), { type: "place", id: "e", tier: "D" }));
  t.client.op(s("a"));
  t.client.op(s("b"));
  await t.client.idle();
  assert.equal(t.got.length, 1);
  assert.deepEqual([t.shown.at(-1)!.tiers.games.S, t.shown.at(-1)!.tiers.games.D, t.states.at(-1)!.kind], [[], ["e"], "stale"]);
});

test("other saves wait their turn and use the latest revision", async () => {
  const t = await setup();
  t.client.op(s("a"));
  await t.client.save("use", { ticket: "x" });
  assert.deepEqual(t.got.map((g) => [g.path, g.revision]), [["/__ranked/op", 0], ["/__ranked/use", 1]]);
});

test("a refused request says why", async () => {
  const t = await setup(() => Response.json({ error: "There is nothing to undo" }, { status: 400 }));
  await assert.rejects(t.client.save("undo"), /There is nothing to undo/);
});

test("a move that makes no sense is refused without being sent", async () => {
  const t = await setup();
  assert.throws(() => t.client.op({ type: "remove", id: "a" }), /still in the note/);
  await t.client.idle();
  assert.equal(t.got.length, 0);
});

test("text being typed survives a save; untouched text follows it", () => {
  assert.equal(keepTyped("half a sen", "", ""), "half a sen");
  assert.equal(keepTyped("half a sen", "", "from a lookup"), "half a sen");
  assert.equal(keepTyped("Old", "Old", "New"), "New");
});
