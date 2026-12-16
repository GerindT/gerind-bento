import { dropped, ranked, unranked } from "./draft.ts";
import { CATEGORIES, type CategoryId, type Cover, type Draft, type Item, type Kind, type Label, type SeriesStatus, type Tier } from "./types.ts";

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
  categories: { id: CategoryId; title: string; items: PublishedItem[]; dropped: PublishedItem[] }[];
};

export type LeftOut = {
  id: string;
  title: string;
  reason: "unranked" | "cover not checked" | "needs a name";
  /** It would have been in the top 10, so everything below it moves up. */
  shiftsPlaces: boolean;
};

const TOP = 10;

// Named one by one, so a new private field can never slip into the public file.
const pick = (it: Item): PublishedItem => ({
  id: it.id,
  title: it.title,
  ...(it.part && { part: it.part }),
  by: it.by,
  year: it.year,
  link: it.link,
  ...(it.kind && { kind: it.kind }),
  ...(it.label && { label: it.label }),
  ...(it.seriesStatus && { seriesStatus: it.seriesStatus }),
  comment: it.comment,
  ...(it.cover && { cover: { large: it.cover.large, small: it.cover.small, w: it.cover.w, h: it.cover.h } }),
});

/** What the public page shows, and what stays behind. */
export function publishView(d: Draft): { view: Published; leftOut: LeftOut[] } {
  const leftOut: LeftOut[] = [];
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
      items.push({ ...pick(it), tier: r.tier, ...(place <= TOP && { place }) });
    }
    for (const it of unranked(d, c.id)) leave(it, "unranked");
    const out: PublishedItem[] = [];
    for (const it of dropped(d, c.id)) {
      if (shown(it)) out.push(pick(it));
      else leave(it, "cover not checked");
    }
    return { id: c.id, title: c.title, items, dropped: out };
  }).filter((c) => c.items.length || c.dropped.length);

  return { view: { year: d.year, usesTmdb, categories }, leftOut };
}
