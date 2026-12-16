import { drawnOf, everyItem, type Drawn, type Published, type PublishedItem } from "./publish-view.ts";

/** What the wrap-up pictures show. Parts without enough to say are empty, and their picture is left out. */
export type Wrap = {
  year: number;
  total: number;
  counts: { title: string; n: number }[];
  ones: { category: string; item: Drawn }[];
  best: { items: Drawn[]; of: number };
  time?: { fresh: number; dated: number; oldest: Drawn & { year: string } };
  makers: { name: string; items: Drawn[] }[];
  dropped: (Drawn & { comment: string })[];
  tops: { title: string; items: Drawn[] }[];
  covers: Drawn[];
};

/** "CAPCOM Co., Ltd." is one maker, "Scott Snyder, Nick Dragotta" are two. */
export const makersOf = (by: string): string[] =>
  by
    .replace(/,?\s+(co|inc|ltd|llc|corp|gmbh)\b\.?(?=\s|,|$)/gi, "")
    .split(",")
    .map((n) => n.trim())
    .filter(Boolean);

const FEW = 3;

const makers = (all: PublishedItem[]) => {
  const found = new Map<string, { name: string; items: Map<string, Drawn> }>();
  for (const it of all)
    for (const name of makersOf(it.by)) {
      const key = name.toLowerCase();
      const m = found.get(key) ?? { name, items: new Map<string, Drawn>() };
      // seasons of one show are one title
      if (!m.items.has(it.title)) m.items.set(it.title, drawnOf(it));
      found.set(key, m);
    }
  return [...found.values()]
    .filter((m) => m.items.size >= FEW)
    .sort((a, b) => b.items.size - a.items.size)
    .slice(0, 2)
    .map((m) => ({ name: m.name, items: [...m.items.values()] }));
};

export function wrapOf({ year, categories }: Published): Wrap {
  const all = categories.flatMap(everyItem);
  const dated = all.filter((i) => i.year).sort((a, b) => Number(a.year) - Number(b.year));
  const best = categories.flatMap((c) => c.items.filter((i) => i.tier === "S"));
  const withRanking = categories.filter((c) => c.items.length);
  return {
    year,
    total: all.length,
    counts: categories.map((c) => ({ title: c.title, n: everyItem(c).length })),
    ones: withRanking.map((c) => ({ category: c.title, item: drawnOf(c.items[0]) })),
    best: { items: best.map((i) => drawnOf(i)), of: withRanking.reduce((n, c) => n + c.items.length, 0) },
    ...(dated.length && { time: { fresh: dated.filter((i) => i.year === String(year)).length, dated: dated.length, oldest: { ...drawnOf(dated[0]), year: dated[0].year } } }),
    makers: makers(all),
    dropped: categories.flatMap((c) => c.dropped).map((i) => ({ ...drawnOf(i), comment: i.comment })),
    tops: withRanking.map((c) => ({ title: c.title, items: c.items.slice(0, 5).map((i) => drawnOf(i)) })),
    covers: all.filter((i) => i.cover).map((i) => drawnOf(i)),
  };
}
