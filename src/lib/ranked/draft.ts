import { CATEGORIES, ROWS, ROWS_OF, TIERS, TIERS_OF, type CategoryId, type Draft, type Item, type Label, type RowLabel, type Tier } from "./types.ts";

/** Everything the board can do to a draft. Pure: each call returns a new draft. */
export type Op =
  /** `index` is the position after the item is lifted out; omitted means the end. */
  | { type: "place"; id: string; tier: Tier | null; index?: number }
  | { type: "label"; id: string; label: Label | null }
  /** Into the Ongoing or Replayed row: labelled, and out of its tier. */
  | { type: "row"; id: string; label: RowLabel }
  | { type: "edit"; id: string; fields: Partial<Pick<Item, (typeof EDITABLE)[number]>> }
  | { type: "check"; id: string; checked: boolean }
  | { type: "suggestion"; id: string; accept: boolean }
  | { type: "join"; missingId: string; newId: string }
  | { type: "remove"; id: string }
  /** A looked-up match. Made by the local API only, never accepted from the browser. */
  | { type: "proposal"; id: string; fields: Partial<Item>; checked: boolean };

const EDITABLE = ["title", "part", "by", "year", "link", "kind", "comment"] as const;

/** A request that makes no sense; the message is shown on the board. */
export class OpError extends Error {}

export function emptyDraft(): Draft {
  const tiers = {} as Draft["tiers"];
  for (const c of CATEGORIES) tiers[c.id] = { S: [], A: [], B: [], C: [], D: [] };
  return { version: 1, year: 2026, revision: 0, items: {}, tiers, remembered: {} };
}

const need = (d: Draft, id: string): Item => {
  if (!Object.hasOwn(d.items, id)) throw new OpError(`There is no item "${id}"`);
  return d.items[id];
};

export const inTier = (d: Draft, c: CategoryId, tier: Tier): string[] => d.tiers[c][tier] ?? [];

const spotOf = (d: Draft, it: Item) => {
  for (const tier of TIERS) {
    const index = inTier(d, it.category, tier).indexOf(it.id);
    if (index >= 0) return { tier, index };
  }
  return null;
};

const lift = (d: Draft, it: Item) => {
  const spot = spotOf(d, it);
  if (spot) inTier(d, it.category, spot.tier).splice(spot.index, 1);
  return spot;
};

const setLabel = (d: Draft, it: Item, label: Label | null) => {
  if (label === "dropped") {
    const spot = lift(d, it);
    if (spot) d.remembered[it.id] = spot;
  } else if (it.label === "dropped" && d.remembered[it.id]) {
    const { tier, index } = d.remembered[it.id];
    (d.tiers[it.category][tier] ??= []).splice(index, 0, it.id);
    delete d.remembered[it.id];
  }
  if (label) it.label = label;
  else delete it.label;
};

const forget = (d: Draft, it: Item) => {
  lift(d, it);
  delete d.remembered[it.id];
  delete d.items[it.id];
};

export function applyOp(current: Draft, op: Op): Draft {
  const d = structuredClone(current);
  switch (op.type) {
    case "place": {
      const it = need(d, op.id);
      if (it.label === "dropped") throw new OpError("Dropped games are not ranked");
      if (op.tier !== null && !TIERS_OF[it.category].includes(op.tier)) throw new OpError(`There is no tier "${op.tier}" here`);
      lift(d, it);
      if (op.tier) {
        const list = (d.tiers[it.category][op.tier] ??= []);
        list.splice(Math.max(0, op.index ?? list.length), 0, it.id);
      }
      break;
    }
    case "label":
      setLabel(d, need(d, op.id), op.label);
      break;
    case "row": {
      const it = need(d, op.id);
      if (!ROWS_OF[it.category].includes(op.label)) throw new OpError(`There is no row "${op.label}" here`);
      setLabel(d, it, op.label);
      lift(d, it);
      break;
    }
    case "edit": {
      const it = need(d, op.id);
      for (const k of EDITABLE) if (op.fields[k] !== undefined) {
        (it as Record<string, unknown>)[k] = op.fields[k];
        it.edited = [...new Set([...(it.edited ?? []), k])];
      }
      if (it.match === "needs-name" && op.fields.title?.trim()) it.match = "none";
      break;
    }
    case "check": {
      const it = need(d, op.id);
      if (op.checked && (it.match === "needs-name" || !it.title.trim())) throw new OpError("Give it its real title first");
      it.match = op.checked ? "checked" : "unchecked";
      break;
    }
    case "suggestion": {
      const it = need(d, op.id);
      const s = it.suggestion;
      delete it.suggestion;
      if (!op.accept || !s) break;
      if (s.label !== undefined) setLabel(d, it, s.label);
      if (s.seriesStatus) it.seriesStatus = s.seriesStatus;
      if (s.comment !== undefined) it.comment = s.comment;
      break;
    }
    case "join": {
      const old = need(d, op.missingId);
      const fresh = need(d, op.newId);
      if (!old.missing) throw new OpError("Only an item missing from the note can be joined");
      if (old.category !== fresh.category || old.id === fresh.id) throw new OpError("Both must be in the same category");
      old.raw = fresh.raw;
      old.key = fresh.key;
      delete old.missing;
      forget(d, fresh);
      break;
    }
    case "remove": {
      const it = need(d, op.id);
      if (!it.missing && !it.byHand) throw new OpError("It is still in the note, so it would come back");
      forget(d, it);
      break;
    }
    case "proposal": {
      const it = need(d, op.id);
      Object.assign(it, op.fields);
      if (it.edited) it.edited = it.edited.filter((k) => !(k in op.fields));
      if (it.match !== "needs-name" || op.fields.title?.trim()) it.match = op.checked ? "checked" : "unchecked";
      break;
    }
    default:
      throw new OpError("Unknown change");
  }
  d.revision = current.revision + 1;
  return d;
}

/** Only what one change touches, so undoing it keeps covers that arrived meanwhile for other items. */
export type Undo = {
  category: CategoryId;
  items: Record<string, Item | null>;
  tiers: Draft["tiers"][CategoryId];
  remembered: Draft["remembered"];
};

/** Take this before applying the change. */
export function undoFor(d: Draft, op: Op): Undo {
  const touched = op.type === "join" ? [op.missingId, op.newId] : [op.id];
  const category = need(d, touched[0]).category;
  return structuredClone({
    category,
    items: Object.fromEntries(touched.map((id) => [id, d.items[id] ?? null])),
    tiers: d.tiers[category],
    remembered: d.remembered,
  });
}

export function applyUndo(current: Draft, u: Undo): Draft {
  const d = structuredClone(current);
  const back = structuredClone(u);
  for (const [id, it] of Object.entries(back.items)) {
    if (it) d.items[id] = it;
    else delete d.items[id];
  }
  d.tiers[back.category] = back.tiers;
  d.remembered = back.remembered;
  d.revision = current.revision + 1;
  return d;
}

/** The one order everything uses: S left to right, then A, and so on. */
export function ranked(d: Draft, c: CategoryId): { id: string; tier: Tier; place: number }[] {
  return TIERS.flatMap((tier) => inTier(d, c, tier).map((id) => ({ id, tier }))).map((r, i) => ({ ...r, place: i + 1 }));
}

const inCategory = (d: Draft, c: CategoryId) => Object.values(d.items).filter((i) => i.category === c);

const unplaced = (d: Draft, c: CategoryId) => {
  const placed = new Set(ranked(d, c).map((r) => r.id));
  return inCategory(d, c).filter((i) => !placed.has(i.id));
};

/** Still waiting for a tier. Dropped, ongoing and replayed ones have their own rows. */
export function unranked(d: Draft, c: CategoryId): Item[] {
  return unplaced(d, c).filter((i) => i.label !== "dropped" && !ROWS.includes(i.label as RowLabel));
}

/** Ongoing or replayed ones without a tier. One that was given a tier stays there and keeps its label. */
export function inRow(d: Draft, c: CategoryId, label: RowLabel): Item[] {
  return unplaced(d, c).filter((i) => i.label === label);
}

export function dropped(d: Draft, c: CategoryId): Item[] {
  return inCategory(d, c).filter((i) => i.label === "dropped");
}

/** Lines a missing item can continue as. Ranked ones are left out: joining would throw their place away. */
export const joinable = (d: Draft, id: string): Item[] => {
  const { category } = need(d, id);
  return [...unranked(d, category), ...ROWS.flatMap((l) => inRow(d, category, l)), ...dropped(d, category)].filter((i) => i.id !== id && !i.missing);
};
