import type { Brand } from "../ranked/pictures.ts";
import type { Drawn, PicturePlan } from "../ranked/publish-view.ts";
import type { Wrap } from "../ranked/wrap.ts";
import { slugify } from "../slug.ts";

/** A visitor's own tier list. Pure data: the pictures themselves are kept beside it, by id. */
export type Img = { id: string; name: string; w: number; h: number };
export type Category = { id: string; title: string; pile: string[]; tiers: string[][] };
export type List = { version: 1; name: string; tiers: string[]; categories: Category[]; images: Record<string, Img> };

const LETTERS = ["S", "A", "B", "C", "D"];
export const MAX_CATEGORIES = 6;
export const MAX_IMAGES = 300;
const UNNAMED = "My list";

const category = (id: string, title: string): Category => ({ id, title, pile: [], tiers: LETTERS.map(() => []) });
export const emptyList = (name: string, id: string): List => ({ version: 1, name, tiers: [...LETTERS], categories: [category(id, "")], images: {} });

const change = (l: List, f: (l: List) => void): List => {
  const next = structuredClone(l);
  f(next);
  return next;
};
const rows = (c: Category) => [c.pile, ...c.tiers];
export const categoryOf = (l: List, id: string) => l.categories.find((c) => rows(c).some((r) => r.includes(id)));

// Each returns a new list, or the same one when there was nothing to change.

export const addImages = (l: List, to: string, images: Img[]): List =>
  change(l, (d) => {
    const c = d.categories.find((k) => k.id === to);
    for (const i of images.slice(0, MAX_IMAGES - Object.keys(d.images).length)) {
      d.images[i.id] = i;
      c?.pile.push(i.id);
    }
  });

/** `tier` null is the pile; `index` counts after the picture is lifted out, and is the end when left out. */
export function place(l: List, id: string, tier: number | null, index?: number): List {
  const at = categoryOf(l, id);
  if (!at || (tier !== null && !at.tiers[tier])) return l;
  return change(l, (d) => {
    const c = categoryOf(d, id)!;
    for (const r of rows(c)) if (r.includes(id)) r.splice(r.indexOf(id), 1);
    const row = tier === null ? c.pile : c.tiers[tier];
    row.splice(index ?? row.length, 0, id);
  });
}

export const rename = (l: List, id: string, name: string): List => (l.images[id] ? change(l, (d) => void (d.images[id].name = name)) : l);
export const removeImage = (l: List, id: string): List =>
  change(l, (d) => {
    for (const c of d.categories) for (const r of rows(c)) if (r.includes(id)) r.splice(r.indexOf(id), 1);
    delete d.images[id];
  });
export const addCategory = (l: List, id: string, title: string): List => (l.categories.length >= MAX_CATEGORIES ? l : change(l, (d) => void d.categories.push(category(id, title))));
export const renameCategory = (l: List, id: string, title: string): List => change(l, (d) => d.categories.forEach((c) => c.id === id && (c.title = title)));
export const removeCategory = (l: List, id: string): List =>
  l.categories.length < 2
    ? l
    : change(l, (d) => {
        for (const c of d.categories) if (c.id === id) for (const i of rows(c).flat()) delete d.images[i];
        d.categories = d.categories.filter((c) => c.id !== id);
      });
export const setTier = (l: List, at: number, label: string): List => change(l, (d) => void (d.tiers[at] = label));
export const setName = (l: List, name: string): List => change(l, (d) => void (d.name = name));

export const titleOf = (c: Category) => c.title.trim() || UNNAMED;
export const tierName = (l: List, at: number) => l.tiers[at].trim() || LETTERS[at];

export const nameFrom = (file: string) => file.replace(/\.[^.]*$/, "").replace(/[-_\s]+/g, " ").trim().slice(0, 80).trim() || "Untitled";

export const brandOf = (l: List): Brand => {
  const best = tierName(l, 0);
  return { name: l.name.trim() || "My", address: () => "made on gerind.dev/rank", did: "things I ranked", top: best.length < 3 ? `${best} tier` : best };
};

type CoverOf = (id: string) => string | undefined;
const drawn = (l: List, id: string, coverOf: CoverOf): Drawn => {
  const cover = coverOf(id);
  return { title: l.images[id].name, ...(cover && { cover }) };
};

/** What the drawing code needs for each category that has something ranked. */
export const plansOf = (l: List, coverOf: CoverOf): PicturePlan[] =>
  l.categories
    .filter((c) => c.tiers.flat().length)
    .map((c) => ({
      id: c.id,
      title: titleOf(c),
      slug: slugify(titleOf(c)) || "list",
      items: c.tiers.flat().slice(0, 10).map((i) => drawn(l, i, coverOf)),
      tiers: c.tiers.map((t, at) => ({ tier: tierName(l, at), at, items: t.map((i) => drawn(l, i, coverOf)) })).filter((t) => t.items.length),
    }));

/** Pictures say nothing about years or makers, so those parts stay empty. */
export function wrapFrom(l: List, coverOf: CoverOf): Wrap {
  const plans = plansOf(l, coverOf);
  const all = plans.flatMap((p) => p.tiers.flatMap((t) => t.items));
  return {
    total: all.length,
    counts: plans.map((p) => ({ title: p.title, n: p.tiers.reduce((n, t) => n + t.items.length, 0) })),
    ones: plans.map((p) => ({ category: p.title, item: p.items[0] })),
    best: { items: plans.flatMap((p) => p.tiers.filter((t) => t.at === 0).flatMap((t) => t.items)), of: all.length },
    makers: [],
    dropped: [],
    tops: plans.map((p) => ({ title: p.title, items: p.items.slice(0, 5) })),
    covers: all.filter((i) => i.cover),
  };
}

const isObject = (v: unknown): v is Record<string, any> => typeof v === "object" && v !== null && !Array.isArray(v);
const areTexts = (v: unknown): v is string[] => Array.isArray(v) && v.every((x) => typeof x === "string");

/** For what comes back from the browser's storage or from a file. */
export function isList(v: unknown): v is List {
  if (!isObject(v) || v.version !== 1 || typeof v.name !== "string" || !areTexts(v.tiers) || v.tiers.length !== LETTERS.length) return false;
  if (!isObject(v.images) || !Array.isArray(v.categories) || !v.categories.length || v.categories.length > MAX_CATEGORIES) return false;
  const ids = Object.keys(v.images);
  if (ids.length > MAX_IMAGES || !ids.every((id) => isObject(v.images[id]) && v.images[id].id === id && typeof v.images[id].name === "string")) return false;
  const placed: string[] = [];
  for (const c of v.categories) {
    if (!isObject(c) || typeof c.id !== "string" || typeof c.title !== "string" || !areTexts(c.pile)) return false;
    if (!Array.isArray(c.tiers) || c.tiers.length !== LETTERS.length || !c.tiers.every(areTexts)) return false;
    placed.push(...c.pile, ...c.tiers.flat());
  }
  // every picture is in exactly one place
  return placed.length === ids.length && new Set(placed).size === placed.length && placed.every((id) => Object.hasOwn(v.images, id));
}

const PICTURE = /^data:image\/(png|webp|jpeg);base64,[A-Za-z0-9+/]+=*$/;

/** One file with the list and its pictures, to keep or to move to another browser. */
export const writeCopy = (list: List, files: Record<string, string>): string => JSON.stringify({ kind: "tier-list", list, files });
export function readCopy(text: string): { list: List; files: Record<string, string> } | null {
  let v: unknown;
  try {
    v = JSON.parse(text);
  } catch {
    return null;
  }
  if (!isObject(v) || v.kind !== "tier-list" || !isList(v.list) || !isObject(v.files)) return null;
  const files: Record<string, string> = {};
  for (const id of Object.keys(v.list.images)) {
    const f = Object.hasOwn(v.files, id) ? v.files[id] : null;
    if (typeof f !== "string" || !PICTURE.test(f)) return null;
    files[id] = f;
  }
  return { list: v.list, files };
}
