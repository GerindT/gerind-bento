import type { CategoryId, Draft, Item, Kind, Suggestion } from "../../src/lib/ranked/types.ts";
import { slugify } from "../../src/lib/slug.ts";
import { parseNote, type NoteLine } from "./note.ts";

export type ImportReport = {
  added: string[];
  missing: string[];
  returned: string[];
  suggested: string[];
  skipped: { raw: string; reason: string }[];
};

/** The note looks wrong, so nothing was changed. */
export class ImportRefused extends Error {}

const KIND: Record<CategoryId, Kind | undefined> = { games: "game", screen: undefined, books: "book", manga: "manga" };

/** One line per title: a game under both Games and Replayed is the same game, with the label. */
const unique = (lines: NoteLine[]) => {
  const byKey = new Map<string, NoteLine>();
  for (const l of lines) {
    const k = `${l.category}/${l.key}`;
    const seen = byKey.get(k);
    byKey.set(k, seen ? { ...seen, label: seen.label ?? l.label, seriesStatus: seen.seriesStatus ?? l.seriesStatus, comment: seen.comment ?? l.comment } : l);
  }
  return byKey;
};

const notedOf = (l: NoteLine): NonNullable<Item["noted"]> => ({
  ...(l.label && { label: l.label }),
  ...(l.seriesStatus && { seriesStatus: l.seriesStatus }),
  ...(l.comment && { comment: l.comment }),
});

const newId = (d: Draft, l: NoteLine) => {
  const base = `${l.category}-${slugify(`${l.title} ${l.part ?? ""}`) || "item"}`;
  let id = base;
  for (let n = 2; Object.hasOwn(d.items, id); n++) id = `${base}-${n}`;
  return id;
};

const newItem = (id: string, l: NoteLine): Item => {
  const kind = l.kind ?? KIND[l.category];
  return {
    id,
    category: l.category,
    raw: l.raw,
    key: l.key,
    title: l.title,
    ...(l.part && { part: l.part }),
    by: "",
    year: "",
    link: "",
    ...(kind && { kind }),
    ...(l.label && { label: l.label }),
    ...(l.seriesStatus && { seriesStatus: l.seriesStatus }),
    comment: l.comment ?? "",
    ...(l.hint && { hint: l.hint }),
    match: l.needsName ? "needs-name" : "none",
    noted: notedOf(l),
  };
};

/** Only what changed in the note since last time, and only where the board does not already agree. */
const suggestionFor = (it: Item, l: NoteLine): Suggestion | null => {
  const was = it.noted ?? {};
  const s: Suggestion = {};
  if (l.label !== was.label && l.label !== it.label) s.label = l.label ?? null;
  if (l.seriesStatus && l.seriesStatus !== was.seriesStatus && l.seriesStatus !== it.seriesStatus) s.seriesStatus = l.seriesStatus;
  if (l.comment && l.comment !== was.comment && l.comment !== it.comment) s.comment = l.comment;
  return Object.keys(s).length ? s : null;
};

/** Brings the note into the draft. Never deletes, and never changes a tier, title, comment or cover. */
export function mergeNote(current: Draft, text: string): { draft: Draft; report: ImportReport } {
  const { lines, skipped } = parseNote(text);
  if (!lines.length) throw new ImportRefused("No titles found in the note. Nothing was changed. Check that Obsidian has finished syncing.");

  const d = structuredClone(current);
  const report: ImportReport = { added: [], missing: [], returned: [], suggested: [], skipped };
  const incoming = unique(lines);
  const known = new Map(Object.values(d.items).map((i) => [`${i.category}/${i.key}`, i]));

  const present = Object.values(d.items).filter((i) => !i.missing);
  const gone = present.filter((i) => !incoming.has(`${i.category}/${i.key}`));
  if (gone.length > present.length / 2)
    throw new ImportRefused(`${gone.length} of ${present.length} titles are no longer in the note. Nothing was changed. Check that Obsidian has finished syncing.`);

  for (const [k, l] of incoming) {
    const it = known.get(k);
    if (!it) {
      const id = newId(d, l);
      d.items[id] = newItem(id, l);
      report.added.push(id);
      continue;
    }
    it.raw = l.raw;
    if (it.missing) {
      delete it.missing;
      report.returned.push(it.id);
    }
    const noted = notedOf(l);
    if (JSON.stringify(noted) !== JSON.stringify(it.noted ?? {})) {
      const s = suggestionFor(it, l);
      if (s) {
        it.suggestion = s;
        report.suggested.push(it.id);
      } else delete it.suggestion;
      it.noted = noted;
    }
  }
  for (const it of gone) {
    it.missing = true;
    report.missing.push(it.id);
  }
  d.revision = current.revision + 1;
  return { draft: d, report };
}
