import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import type { IncomingMessage, ServerResponse } from "node:http";
import { join } from "node:path";
import { applyOp, applyUndo, OpError, undoFor, type Op, type Undo } from "../../src/lib/ranked/draft.ts";
import { everyItem, publishView } from "../../src/lib/ranked/publish-view.ts";
import type { Draft, Item, Kind } from "../../src/lib/ranked/types.ts";
import { CoverRejected, fetchImage, MAX_BYTES, saveCover } from "./covers.ts";
import { ImportRefused, mergeNote, type ImportReport } from "./merge.ts";
import { isHome } from "./lan.ts";
import { PicturesMissing, publish } from "./publish.ts";
import sharp from "sharp";
import { SIZES, type Shape } from "../../src/lib/ranked/pictures.ts";
import { bestMatch, findCandidates, type Candidate, type Query } from "./sources.ts";
import { DraftDamaged, openStore, StaleRevision } from "./store.ts";

const BASE = "/__ranked/";
const BOARD_OPS: Op["type"][] = ["place", "label", "row", "edit", "check", "suggestion", "join", "remove"];

/** The request makes no sense; the message is shown on the board. */
class BadRequest extends Error {}

type Hint = { text?: string; kind?: Kind; year?: string; title?: string; by?: string };
/** A match or picture that is downloaded and ready, waiting for its turn to be saved. */
type Prepared = { id: string; fields: Partial<Item>; by: "lookup" | "pick" | "picture"; title: string };

const isLocal = (host: string | undefined) => /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(host ?? "");

const readBody = async (req: IncomingMessage, max: number) => {
  const parts: Buffer[] = [];
  let size = 0;
  for await (const p of req) {
    size += p.length;
    if (size > max) throw new BadRequest("That file is larger than 15 MB");
    parts.push(p);
  }
  return Buffer.concat(parts);
};

const readJson = async (req: IncomingMessage): Promise<any> => {
  try {
    const v = JSON.parse((await readBody(req, 1024 * 1024)).toString("utf8"));
    if (v && typeof v === "object") return v;
  } catch (e) {
    if (e instanceof BadRequest) throw e;
  }
  throw new BadRequest("That request could not be read");
};

const asCandidate = (c: any): Candidate => {
  const strings = c && [c.source, c.title, c.by, c.year, c.link].every((v) => typeof v === "string");
  if (!strings || !c.title.trim() || !(c.coverUrl === null || typeof c.coverUrl === "string")) throw new BadRequest("That match is incomplete");
  return c;
};

/** The board's local endpoints. Only ever mounted by the dev server. */
export function createApi(o: { /** Let computers of the home network in. */ lan?: boolean; root: string; notePath: string; tmdbToken?: string; fetch?: typeof fetch }) {
  const dir = join(o.root, ".ranked/2026");
  const covers = join(dir, "covers");
  const store = openStore(dir);
  const prepared = new Map<string, Prepared>();
  let lastUndo: Undo | null = null;
  /** Share pictures the board drew, for one revision only. */
  let drawn = { revision: -1, files: new Map<string, Buffer>() };

  const itemOf = async (id: unknown): Promise<Item> => {
    const d = await store.load();
    if (typeof id !== "string" || !Object.hasOwn(d.items, id)) throw new BadRequest("There is no such item");
    return d.items[id];
  };

  const hintFor = async (id: string): Promise<Hint> => {
    const text = await readFile(join(dir, "hints.json"), "utf8").catch(() => "{}");
    try {
      return JSON.parse(text)[id] ?? {};
    } catch {
      throw new BadRequest("hints.json cannot be read");
    }
  };

  const search = async (it: Item, hint: Hint, text?: string) => {
    const season = Number(it.part?.match(/^Seasons? (\d+)/)?.[1]) || undefined;
    const q: Query = { text: text?.trim() || (!it.edited?.includes("title") && hint.text) || it.title, category: it.category, kind: hint.kind ?? it.kind, season, year: text ? undefined : hint.year };
    return { q, ...(await findCandidates(q, { tmdbToken: o.tmdbToken }, o.fetch)) };
  };

  const details = (c: Candidate, hint: Hint = {}): Partial<Item> => ({
    title: hint.title ?? c.title,
    by: hint.by ?? c.by,
    year: c.year,
    link: c.link,
    ...(c.kind && { kind: c.kind }),
    source: c.source,
  });

  const ticketFor = (p: Prepared) => {
    const ticket = randomUUID();
    prepared.set(ticket, p);
    return ticket;
  };

  const download = async (id: string, url: string) => saveCover(covers, id, await fetchImage(url, o.fetch));

  const routes: Record<string, (req: IncomingMessage, url: URL) => Promise<unknown>> = {
    "GET draft": async () => ({ draft: await store.load(), setup: { tmdb: Boolean(o.tmdbToken), noteFound: existsSync(o.notePath), notePath: o.notePath } }),

    "POST op": async (req) => {
      const { revision, op } = await readJson(req);
      if (!op || !BOARD_OPS.includes(op.type)) throw new BadRequest("The board cannot do that");
      let undo: Undo | null = null;
      const draft = await store.update(revision, (d) => {
        undo = undoFor(d, op);
        return applyOp(d, op);
      });
      lastUndo = undo;
      return { draft };
    },

    "POST undo": async (req) => {
      const { revision } = await readJson(req);
      const draft = await store.update(revision, (d) => {
        if (!lastUndo) throw new BadRequest("There is nothing to undo");
        return applyUndo(d, lastUndo);
      });
      lastUndo = null;
      return { draft };
    },

    "POST import": async (req) => {
      const { revision } = await readJson(req);
      const text = await readFile(o.notePath, "utf8").catch(() => {
        throw new BadRequest(`The note was not found at ${o.notePath}`);
      });
      let report: ImportReport | undefined;
      const draft = await store.update(revision, (d) => {
        const r = mergeNote(d, text);
        report = r.report;
        return r.draft;
      });
      lastUndo = null;
      return { draft, report };
    },

    "POST candidates": async (req) => {
      const { id, text } = await readJson(req);
      const it = await itemOf(id);
      const { candidates, problems } = await search(it, await hintFor(it.id), text);
      return { candidates, problems };
    },

    "POST lookup": async (req) => {
      const it = await itemOf((await readJson(req)).id);
      const hint = await hintFor(it.id);
      const { q, candidates, problems } = await search(it, hint);
      const best = bestMatch(q.text, candidates);
      if (!best) return { found: false, problems };
      const fields = details(best, hint);
      if (best.coverUrl)
        await download(it.id, best.coverUrl).then(
          (cover) => (fields.cover = cover),
          (e) => problems.push(e instanceof CoverRejected ? e.message : "The cover could not be saved")
        );
      return { found: true, problems, ticket: ticketFor({ id: it.id, title: it.title, fields, by: "lookup" }) };
    },

    "POST cover": async (req) => {
      const { id, candidate, url } = await readJson(req);
      const it = await itemOf(id);
      if (candidate === undefined) return { ticket: ticketFor({ id: it.id, title: it.title, fields: { cover: await download(it.id, String(url ?? "")) }, by: "picture" }) };
      const c = asCandidate(candidate);
      // no picture: clear the old one, it belonged to another match
      const cover = c.coverUrl ? await download(it.id, c.coverUrl) : undefined;
      return { ticket: ticketFor({ id: it.id, title: it.title, fields: { ...details(c), cover }, by: "pick" }) };
    },

    "POST cover-file": async (req, url) => {
      const it = await itemOf(url.searchParams.get("id"));
      return { ticket: ticketFor({ id: it.id, title: it.title, fields: { cover: await saveCover(covers, it.id, await readBody(req, MAX_BYTES)) }, by: "picture" }) };
    },

    "POST use": async (req) => {
      const { revision, ticket } = await readJson(req);
      const p = prepared.get(ticket);
      if (!p) throw new BadRequest("That match has expired, look it up again");
      let undo = lastUndo;
      const draft = await store.update(revision, (d) => {
        const it = d.items[p.id];
        if (!it) throw new BadRequest("There is no such item");
        // he settled it or corrected its title while the lookup ran
        if (p.by === "lookup" && (it.match !== "none" || it.title !== p.title)) return { ...d, revision: d.revision + 1 };
        const fields = { ...p.fields };
        if (p.by === "lookup") for (const k of it.edited ?? []) delete fields[k as keyof Item];
        const op: Op = { type: "proposal", id: p.id, fields, checked: p.by === "pick" || (p.by === "picture" && it.match === "checked") };
        if (p.by !== "lookup") undo = undoFor(d, op);
        else if (undo?.items[p.id]) {
          // an earlier move can still be undone without losing this cover
          const earlier = undo.items[p.id]!;
          undo = { ...undo, items: { ...undo.items, [p.id]: { ...earlier, ...fields, match: "unchecked" } } };
        }
        return applyOp(d, op);
      });
      prepared.delete(ticket);
      lastUndo = undo;
      return { draft };
    },

    "GET publish": async () => {
      const draft = await store.load();
      const { view, leftOut, pictures } = publishView(draft);
      return { revision: draft.revision, pictures, shown: view.categories.reduce((n, c) => n + everyItem(c).length, 0), leftOut };
    },

    "POST picture": async (req, url) => {
      const name = url.searchParams.get("name") ?? "";
      const revision = Number(url.searchParams.get("revision"));
      const d = await store.load();
      if (d.revision !== revision) throw new StaleRevision(d);
      if (!/^(games|screen|books|manga)-(story|wide)$|^all-wide$/.test(name)) throw new BadRequest("There is no such picture");
      const size = SIZES[name.split("-")[1] as Shape];
      const body = await readBody(req, MAX_BYTES);
      const meta = await sharp(body).metadata().catch(() => null);
      if (meta?.width !== size.w || meta.height !== size.h) throw new BadRequest("That picture has the wrong size");
      const jpeg = await sharp(body).jpeg({ quality: 84, mozjpeg: true }).toBuffer();
      if (drawn.revision !== revision) drawn = { revision, files: new Map() };
      drawn.files.set(name, jpeg);
      return { kept: true };
    },

    "POST publish": async (req) => {
      const { revision } = await readJson(req);
      const d: Draft = await store.load();
      if (d.revision !== revision) throw new StaleRevision(d);
      await publish(o.root, d, drawn.revision === revision ? drawn.files : new Map());
      return { published: true };
    },
  };

  const answer = (res: ServerResponse, status: number, body: unknown) => {
    res.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
    res.end(JSON.stringify(body));
  };

  const handle = async (req: IncomingMessage, res: ServerResponse) => {
    const { origin, host } = req.headers;
    // Another website open in the same browser must not be able to reach this.
    if (!(isLocal(host) || (o.lan && isHome(host))) || (origin !== undefined && origin !== `http://${host}`)) return answer(res, 403, { error: "Only this computer can use the board" });
    const url = new URL(req.url!, "http://localhost");
    const path = url.pathname.slice(BASE.length);

    const file = path.match(/^covers\/([a-z0-9-]+\.webp)$/);
    if (req.method === "GET" && file) {
      const data = await readFile(join(covers, file[1])).catch(() => null);
      if (!data) return answer(res, 404, { error: "No such cover" });
      res.writeHead(200, { "content-type": "image/webp", "cache-control": "max-age=31536000, immutable" });
      return res.end(data);
    }

    const route = `${req.method} ${path}`;
    if (!Object.hasOwn(routes, route)) return answer(res, 404, { error: "No such address" });
    answer(res, 200, await routes[route](req, url));
  };

  return (req: IncomingMessage, res: ServerResponse, next: () => void): void => {
    if (!req.url?.startsWith(BASE)) return next();
    handle(req, res).catch((e) => {
      if (e instanceof StaleRevision) return answer(res, 409, { error: e.message, draft: e.current });
      if (e instanceof BadRequest || e instanceof OpError || e instanceof ImportRefused || e instanceof PicturesMissing || e instanceof CoverRejected) return answer(res, 400, { error: e.message });
      if (!(e instanceof DraftDamaged)) console.error("[ranked]", e);
      answer(res, 500, { error: e instanceof Error ? e.message : "Something went wrong" });
    });
  };
}
