import type { CategoryId, Draft, Item, Kind, Suggestion } from "../../src/lib/ranked/types.ts";
import { slugify } from "../../src/lib/slug.ts";
import { parseNote, type NoteLine } from "./note.ts";

export type ImportReport = {
  added: string[];
  missing: string[];
  returned: string[];
  suggested: string[];
  /** Lines that were the same title as one above them, so both became one item. */
  merged: string[];
  skipped: { raw: string; reason: string }[];
};

/** The note looks wrong, so nothing was changed. */
export class ImportRefused extends Error {}

const KIND: Record<CategoryId, Kind | undefined> = { games: "game", screen: undefined, books: "book", manga: "manga" };

/**
 * "Dune (1984)" and "Dune (2021)" are two titles. The one that was there first keeps the short key,
 * so nothing already ranked changes key; the others get their bracket added.
 */
const tellApart = (lines: NoteLine[], known: Map<string, Item>): NoteLine[] => {
  const short = (l: NoteLine) => `${l.category}/${l.key}`;
  const owner = new Map<string, string>();
  for (const l of lines) {
    if (!l.hint) continue;
    const first = known.get(short(l))?.hint;
    const claimed = owner.get(short(l));
    if (claimed === undefined && !known.has(`${short(l)}|${slugify(l.hint)}`)) owner.set(short(l), first && lines.some((o) => short(o) === short(l) && o.hint === first) ? first : l.hint);
  }
  return lines.map((l) => {
    if (!l.hint || owner.get(short(l)) === l.hint) return l;
    return { ...l, key: `${l.key}|${slugify(l.hint)}` };
  });
};

/** One line per title: a game under both Games and Replayed is the same game, with the label. */
const unique = (lines: NoteLine[], merged: string[]) => {
  const byKey = new Map<string, NoteLine>();
  for (const l of lines) {
    const k = `${l.category}/${l.key}`;
    const seen = byKey.get(k);
    if (seen) merged.push(l.raw);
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

/** Only what changed in the note since last time or is still unanswered, and only where the board does not already agree. */
const suggestionFor = (it: Item, l: NoteLine): Suggestion | null => {
  const was = it.noted ?? {};
  const open = it.suggestion ?? {};
  const s: Suggestion = {};
  if ((l.label !== was.label || open.label !== undefined) && l.label !== it.label) s.label = l.label ?? null;
  if (l.seriesStatus && (l.seriesStatus !== was.seriesStatus || open.seriesStatus) && l.seriesStatus !== it.seriesStatus) s.seriesStatus = l.seriesStatus;
  if (l.comment && (l.comment !== was.comment || open.comment) && l.comment !== it.comment) s.comment = l.comment;
  return Object.keys(s).length ? s : null;
};

/** Brings the note into the draft. Never deletes, and never changes a tier, title, comment or cover. */
export function mergeNote(current: Draft, text: string): { draft: Draft; report: ImportReport } {
  const { lines, skipped } = parseNote(text);
  if (!lines.length) throw new ImportRefused("No titles found in the note. Nothing was changed. Check that Obsidian has finished syncing.");

  const d = structuredClone(current);
  const report: ImportReport = { added: [], missing: [], returned: [], suggested: [], merged: [], skipped };
  const known = new Map(Object.values(d.items).map((i) => [`${i.category}/${i.key}`, i]));
  const incoming = unique(tellApart(lines, known), report.merged);

  const present = Object.values(d.items).filter((i) => !i.missing && !i.byHand);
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
    delete it.byHand;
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
