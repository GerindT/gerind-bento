import { applyOp, type Op } from "../../../src/lib/ranked/draft.ts";
import type { Draft } from "../../../src/lib/ranked/types.ts";

export type SaveState = { kind: "saved"; at: Date } | { kind: "saving" } | { kind: "failed"; message: string } | { kind: "stale" };
export type Setup = { tmdb: boolean; noteFound: boolean; notePath: string };
type Saved = { draft?: Draft };
type Job = { op: Op } | { path: string; body: object; done: (v: any) => void; fail: (e: Error) => void };

class Refused extends Error {
  draft?: Draft;
}

/**
 * Keeps the board in step with the file. Moves show at once; saves go out one at a time, in order,
 * each with the revision the last one returned.
 */
export function createClient(o: { fetch: typeof fetch; onDraft: (d: Draft) => void; onState: (s: SaveState) => void }) {
  let saved: Draft;
  let jobs: Job[] = [];
  let running: Promise<void> | null = null;

  const send = async <T>(path: string, init?: RequestInit): Promise<T> => {
    let res: Response;
    try {
      res = await o.fetch(`/__ranked/${path}`, init);
    } catch {
      throw new Refused("The dev server is not answering. Is it still running?");
    }
    const body = await res.json().catch(() => ({}));
    if (!res.ok) throw Object.assign(new Refused(body.error ?? `The dev server answered ${res.status}`), { draft: res.status === 409 ? body.draft : undefined });
    return body;
  };
  const post = <T>(path: string, body: object) => send<T>(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

  /** What is saved, plus the moves still on their way. */
  const shown = () =>
    jobs.reduce((d, j) => {
      if (!("op" in j)) return d;
      try {
        return applyOp(d, j.op);
      } catch {
        return d;
      }
    }, saved);

  const dropAll = (e: Error) => {
    const moves = jobs.filter((j) => "op" in j).length;
    for (const j of jobs) if (!("op" in j)) j.fail(e);
    jobs = [];
    return moves;
  };

  const run = async () => {
    while (jobs.length) {
      const job = jobs[0];
      o.onState({ kind: "saving" });
      try {
        const r: Saved = "op" in job ? await post("op", { revision: saved.revision, op: job.op }) : await post(job.path, { ...job.body, revision: saved.revision });
        if (r.draft) saved = r.draft;
        jobs.shift();
        if (!("op" in job)) job.done(r);
        o.onDraft(shown());
        o.onState({ kind: "saved", at: new Date() });
      } catch (e) {
        const error = e as Refused;
        if (error.draft) {
          saved = error.draft;
          dropAll(error);
          o.onDraft(saved);
          o.onState({ kind: "stale" });
        } else if ("op" in job) {
          const lost = dropAll(error);
          o.onDraft(saved);
          o.onState({ kind: "failed", message: `${lost} ${lost === 1 ? "change was" : "changes were"} not saved. ${error.message}` });
        } else {
          // only this request was refused; the moves behind it still go
          jobs.shift();
          job.fail(error);
          o.onState({ kind: "failed", message: error.message });
        }
      }
    }
    running = null;
  };
  const push = (j: Job) => {
    jobs.push(j);
    running ??= run();
  };

  return {
    async start(): Promise<Setup> {
      const r = await send<{ draft: Draft; setup: Setup }>("draft");
      saved = r.draft;
      o.onDraft(shown());
      return r.setup;
    },
    /** Shows the change now and saves it in turn. Throws when it makes no sense. */
    op(op: Op) {
      const next = applyOp(shown(), op);
      push({ op });
      o.onDraft(next);
    },
    /** Anything else that changes the draft: waits its turn and gets the current revision. */
    save: <T = Saved>(path: string, body: object = {}) => new Promise<T>((done, fail) => push({ path, body, done, fail })),
    /** Reads and slow lookups: not queued, so dragging never waits for them. */
    ask: <T>(path: string, body?: object | Blob) => (body === undefined ? send<T>(path) : body instanceof Blob ? send<T>(path, { method: "POST", body }) : post<T>(path, body)),
    idle: async () => {
      while (running) await running;
    },
    busy: () => jobs.length > 0,
  };
}
export type Client = ReturnType<typeof createClient>;
/** What a text field should hold after a save: the saved text, unless he has typed something else since. */
export const keepTyped = (typed: string, before: string, saved: string) => (typed === before ? saved : typed);
