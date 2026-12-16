import type { CategoryId, Kind, Label, SeriesStatus } from "../../src/lib/ranked/types.ts";
import { slugify } from "../../src/lib/slug.ts";

export type NoteLine = {
  raw: string;
  key: string;
  category: CategoryId;
  title: string;
  part?: string;
  hint?: string;
  label?: Label;
  seriesStatus?: SeriesStatus;
  kind?: Kind;
  comment?: string;
  needsName?: true;
};

const SECTIONS: Record<string, { category: CategoryId; label?: Label }> = {
  games: { category: "games" },
  books: { category: "books" },
  "movies/shows": { category: "screen" },
  manga: { category: "manga" },
  dropped: { category: "games", label: "dropped" },
  ongoing: { category: "games", label: "playing" },
  replayed: { category: "games", label: "replayed" },
};

const ORDINALS = ["first", "second", "third", "fourth", "fifth", "sixth", "seventh", "eighth", "ninth", "tenth"];

const seasons = (nums: number[]) => (nums.length > 1 ? `Seasons ${nums[0]}–${nums[nums.length - 1]}` : `Season ${nums[0]}`);

/** "The bear s05" -> "The bear" + "Season 5". */
const splitPart = (text: string): { title: string; part?: string; show?: boolean } => {
  const short = text.match(/^(.+?)((?:\s+s\d{1,2})+)$/i);
  if (short) return { title: short[1], part: seasons(short[2].match(/\d+/g)!.map(Number)), show: true };
  const long = text.match(/^(.+?)\s+season\s+(\d{1,2})$/i);
  if (long) return { title: long[1], part: seasons([Number(long[2])]), show: true };
  const dlc = text.match(/^(.+?)\s+dlc$/i);
  if (dlc) return { title: dlc[1], part: "DLC" };
  return { title: text };
};

const seasonInBracket = (text: string) => {
  const m = text.match(/^(\w+) season$/i);
  const n = m ? ORDINALS.indexOf(m[1].toLowerCase()) + 1 : 0;
  return n || Number(text.match(/^season (\d{1,2})$/i)?.[1] ?? 0);
};

const parseLine = (raw: string, section: { category: CategoryId; label?: Label }): NoteLine => {
  const m = raw.match(/^(.*?)\s*\((.*)\)\s*$/);
  const bracket = m && m[1] ? m[2].trim() : undefined;
  let { title, part, show } = splitPart(m && m[1] ? m[1] : raw);
  const line: NoteLine = { raw, key: "", category: section.category, title };
  if (section.label) line.label = section.label;

  if (bracket && section.label === "dropped") line.comment = bracket;
  else if (bracket && section.category === "manga") {
    const status = bracket.match(/\b(ongoing|finished)\b/i);
    if (status) line.seriesStatus = status[1].toLowerCase() as SeriesStatus;
    const rest = bracket.replace(/,?\s*\b(ongoing|finished)\b\s*,?/i, "").trim();
    if (/not the name/i.test(rest)) line.needsName = true;
    if (rest) line.hint = rest;
  } else if (bracket) {
    const n = seasonInBracket(bracket);
    if (n) {
      part = seasons([n]);
      show = true;
    } else line.hint = bracket;
  }

  if (part) line.part = part;
  if (show) line.kind = "show";
  line.key = `${slugify(title) || title.toLowerCase()}|${part ?? ""}`;
  return line;
};

/** Reads the media note. Nothing is dropped silently: lines it cannot place come back in `skipped`. */
export function parseNote(text: string): { lines: NoteLine[]; skipped: { raw: string; reason: string }[] } {
  const lines: NoteLine[] = [];
  const skipped: { raw: string; reason: string }[] = [];
  let heading: string | null = null;
  for (const full of text.split(/\r?\n/)) {
    const raw = full.trim();
    if (!raw || /^\d{1,2}\.\d{1,2}\.\d{4}$/.test(raw)) continue;
    const h = raw.match(/^#+\s*(\S.*)$/);
    if (h) {
      heading = h[1];
      continue;
    }
    const section = heading === null ? undefined : SECTIONS[heading.toLowerCase()];
    if (section) lines.push(parseLine(raw, section));
    else skipped.push({ raw, reason: heading === null ? "No heading above it" : `Unknown heading: ${heading}` });
  }
  return { lines, skipped };
}
