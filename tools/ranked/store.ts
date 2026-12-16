import { constants } from "node:fs";
import { copyFile, mkdir, open, readFile, rename } from "node:fs/promises";
import { join } from "node:path";
import { emptyDraft } from "../../src/lib/ranked/draft.ts";
import { CATEGORIES, TIERS, type Draft } from "../../src/lib/ranked/types.ts";

/** The file on disk cannot be trusted, so it is left exactly as it is. */
export class DraftDamaged extends Error {}

/** Someone (usually another tab) saved in between. */
export class StaleRevision extends Error {
  current: Draft;
  constructor(current: Draft) {
    super("The board was changed somewhere else");
    this.current = current;
  }
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

const looksRight = (d: unknown): d is Draft => {
  if (!isObject(d) || d.version !== 1 || !Number.isInteger(d.revision)) return false;
  if (!isObject(d.items) || !isObject(d.tiers) || !isObject(d.remembered)) return false;
  const { items, tiers } = d;
  if (!Object.entries(items).every(([id, it]) => isObject(it) && it.id === id && typeof it.title === "string")) return false;
  return CATEGORIES.every((c) => {
    const t = tiers[c.id];
    return isObject(t) && TIERS.every((k) => (k === "F" && t[k] === undefined) || Array.isArray(t[k]) && (t[k] as unknown[]).every((id) => typeof id === "string" && Object.hasOwn(items, id)));
  });
};

const missing = (e: unknown) => (e as NodeJS.ErrnoException)?.code === "ENOENT";
const day = (t: Date) => [t.getFullYear(), t.getMonth() + 1, t.getDate()].map((n) => String(n).padStart(2, "0")).join("-");

export function openStore(dir: string, now: () => Date = () => new Date()) {
  const file = join(dir, "draft.json");
  const backups = join(dir, "backups");
  let queue: Promise<unknown> = Promise.resolve();

  const load = async (): Promise<Draft> => {
    let text: string;
    try {
      text = await readFile(file, "utf8");
    } catch (e) {
      if (missing(e)) return emptyDraft();
      throw e;
    }
    let data: unknown;
    try {
      data = JSON.parse(text);
    } catch {
      data = null;
    }
    if (!looksRight(data)) throw new DraftDamaged(`The ranking file is damaged, so nothing will be saved over it: ${file}. Older copies are in ${backups}.`);
    return data;
  };

  const save = async (d: Draft) => {
    await mkdir(backups, { recursive: true });
    await copyFile(file, join(backups, `draft-${day(now())}.json`), constants.COPYFILE_EXCL).catch((e) => {
      // nothing saved yet, or today's copy already exists
      if (!missing(e) && e.code !== "EEXIST") throw e;
    });
    const tmp = `${file}.tmp`;
    const h = await open(tmp, "w");
    try {
      await h.writeFile(`${JSON.stringify(d, null, 1)}\n`);
      await h.sync();
    } finally {
      await h.close();
    }
    await rename(tmp, file);
  };

  return {
    load,
    /** One at a time, so two changes can never read the same starting point. */
    update(baseRevision: number, change: (d: Draft) => Draft): Promise<Draft> {
      const run = queue.then(async () => {
        const current = await load();
        if (current.revision !== baseRevision) throw new StaleRevision(current);
        const next = change(current);
        await save(next);
        return next;
      });
      queue = run.catch(() => {});
      return run;
    },
  };
}
