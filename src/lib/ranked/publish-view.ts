import { slugify } from "../slug.ts";
import { dropped, inRow, ranked, unranked } from "./draft.ts";
import { CATEGORIES, TIERS, type CategoryId, type Cover, type Draft, type Item, type Kind, type Label, type SeriesStatus, type Tier } from "./types.ts";

export type PublishedItem = {
  id: string;
  title: string;
  part?: string;
  by: string;
  year: string;
  link: string;
  kind?: Kind;
  label?: Label;
  seriesStatus?: SeriesStatus;
  comment: string;
  cover?: Cover;
  tier?: Tier;
  /** 1 to 10 only. */
  place?: number;
};

export type Published = {
  year: 2026;
  usesTmdb: boolean;
  /** Picture for links to the whole page. */
  share?: string;
  categories: { id: CategoryId; title: string; items: PublishedItem[]; playing: PublishedItem[]; replayed: PublishedItem[]; dropped: PublishedItem[]; share?: { story: string; wide: string } }[];
};

export type Drawn = { title: string; cover?: string };
/** What the pictures of one category show: the top 10, and every tier that has something. `cover` is a file name. */
export type PicturePlan = { id: string; title: string; slug: string; items: Drawn[]; tiers: { tier: string; /** 0 is the best tier. */ at: number; items: Drawn[] }[] };

export type LeftOut = {
  id: string;
  title: string;
  reason: "unranked" | "cover not checked" | "needs a name";
  /** It would have been in the top 10, so everything below it moves up. */
  shiftsPlaces: boolean;
};

const TOP = 10;

/** Everything a category shows: ranked first, then its rows. */
export const everyItem = (c: Pick<Published["categories"][number], "items" | "playing" | "replayed" | "dropped">) => [...c.items, ...c.playing, ...c.replayed, ...c.dropped];

/** Ids come from the note, typos and all. The page gets addresses made from the corrected titles. */
const addresses = (d: Draft) => {
  const byId = new Map<string, string>();
  const taken = new Set<string>();
  // sorted, so moving things around on the board does not swap two addresses
  for (const it of Object.values(d.items).filter((i) => i.match === "checked").sort((a, b) => (a.id < b.id ? -1 : 1))) {
    const base = `${it.category}-${slugify(`${it.title} ${it.part ?? ""}`) || "item"}`;
    let id = base;
    for (let n = 2; taken.has(id); n++) id = `${base}-${n}`;
    taken.add(id);
    byId.set(it.id, id);
  }
  return byId;
};
const rename = (it: Item, id: string, file: string) => `${id}-${file.startsWith(`${it.id}-`) ? file.slice(it.id.length + 1) : file}`;

// Named one by one, so a new private field can never slip into the public file.
const pick = (it: Item, id: string): PublishedItem => ({
  id,
  title: it.title,
  ...(it.part && { part: it.part }),
  by: it.by,
  year: it.year,
  link: it.link,
  ...(it.kind && { kind: it.kind }),
  ...(it.label && { label: it.label }),
  ...(it.seriesStatus && { seriesStatus: it.seriesStatus }),
  comment: it.comment,
  ...(it.cover && { cover: { large: rename(it, id, it.cover.large), small: rename(it, id, it.cover.small), w: it.cover.w, h: it.cover.h } }),
});

export const drawnOf = (it: PublishedItem, file = (f: string) => f): Drawn => ({ title: it.part ? `${it.title} · ${it.part}` : it.title, ...(it.cover && { cover: file(it.cover.large) }) });

/** `file` turns a public cover name into the one to draw from. */
export const picturePlans = (categories: Published["categories"], file?: (f: string) => string): PicturePlan[] =>
  categories
    .filter((c) => c.items.length)
    .map((c) => ({
      id: c.id,
      title: c.title,
      slug: CATEGORIES.find((k) => k.id === c.id)!.slug,
      items: c.items.slice(0, TOP).map((it) => drawnOf(it, file)),
      tiers: TIERS.map((tier, at) => ({ tier, at, items: c.items.filter((it) => it.tier === tier).map((it) => drawnOf(it, file)) })).filter((t) => t.items.length),
    }));

/** What the public page shows, what stays behind, and which cover file becomes which public one. */
export function publishView(d: Draft): { view: Published; leftOut: LeftOut[]; files: Map<string, { from: string; title: string }>; pictures: PicturePlan[] } {
  const leftOut: LeftOut[] = [];
  const files = new Map<string, { from: string; title: string }>();
  const address = addresses(d);
  const show = (it: Item) => {
    const out = pick(it, address.get(it.id)!);
    if (it.cover) for (const size of ["large", "small"] as const) files.set(out.cover![size], { from: it.cover[size], title: it.title });
    return out;
  };
  let usesTmdb = false;
  const shown = (it: Item) => {
    if (it.match === "checked") {
      usesTmdb ||= it.source === "tmdb";
      return true;
    }
    return false;
  };
  const leave = (it: Item, reason: LeftOut["reason"], shiftsPlaces = false) =>
    leftOut.push({ id: it.id, title: it.title, reason: it.match === "needs-name" ? "needs a name" : reason, shiftsPlaces });

  const categories = CATEGORIES.map((c) => {
    const items: PublishedItem[] = [];
    for (const r of ranked(d, c.id)) {
      const it = d.items[r.id];
      if (!shown(it)) {
        leave(it, "cover not checked", items.length < TOP);
        continue;
      }
      const place = items.length + 1;
      items.push({ ...show(it), tier: r.tier, ...(place <= TOP && { place }) });
    }
    for (const it of unranked(d, c.id)) leave(it, "unranked");
    const row = (list: Item[]) =>
      list.flatMap((it) => {
        if (shown(it)) return [show(it)];
        leave(it, "cover not checked");
        return [];
      });
    return { id: c.id, title: c.title, items, playing: row(inRow(d, c.id, "playing")), replayed: row(inRow(d, c.id, "replayed")), dropped: row(dropped(d, c.id)) };
  }).filter((c) => everyItem(c).length);

  const pictures = picturePlans(categories, (f) => files.get(f)!.from);

  return { view: { year: d.year, usesTmdb, categories }, leftOut, files, pictures };
}

/** The same page before publishing: the covers are still under their private names. */
export function previewView(d: Draft): { view: Published; leftOut: LeftOut[] } {
  const { view, leftOut, files } = publishView(d);
  for (const c of view.categories)
    for (const it of everyItem(c))
      if (it.cover) it.cover = { ...it.cover, large: files.get(it.cover.large)!.from, small: files.get(it.cover.small)!.from };
  return { view, leftOut };
}
