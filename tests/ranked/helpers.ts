import { applyOp, emptyDraft } from "../../src/lib/ranked/draft.ts";
import type { CategoryId, Draft, Item, Tier } from "../../src/lib/ranked/types.ts";

export const item = (id: string, over: Partial<Item> = {}): Item => ({
  id,
  category: "games",
  raw: id,
  key: `${id}|`,
  title: id,
  by: "",
  year: "",
  link: "",
  comment: "",
  match: "unchecked",
  ...over,
});

/** A draft holding these games, unranked. */
export const withItems = (...items: (string | Item)[]): Draft => {
  const d = emptyDraft();
  for (const i of items) {
    const it = typeof i === "string" ? item(i) : i;
    d.items[it.id] = it;
  }
  return d;
};

/** A draft with these games placed in one tier, in order. */
export const tierOf = (tier: Tier, ...items: (string | Item)[]): Draft =>
  items.reduce((d, i) => applyOp(d, { type: "place", id: typeof i === "string" ? i : i.id, tier }), withItems(...items));

export const ids = (d: Draft, tier: Tier, c: CategoryId = "games") => d.tiers[c][tier] ?? [];
