/** Shared by the local ranking board, its API and the public page. Type-only apart from the lists. */
export type CategoryId = "games" | "screen" | "books" | "manga";
/** `slug` is the category's own address, /media/2026/movies. */
export const CATEGORIES: { id: CategoryId; title: string; slug: string }[] = [
  { id: "games", title: "Games", slug: "games" },
  { id: "screen", title: "Movies & Shows", slug: "movies" },
  { id: "books", title: "Books", slug: "books" },
  { id: "manga", title: "Manga", slug: "manga" },
];

export type Tier = "S" | "A" | "B" | "C" | "D" | "F";
export const TIERS: Tier[] = ["S", "A", "B", "C", "D", "F"];
const TO_D = TIERS.filter((t) => t !== "F");
/** Only movies and shows go down to F. */
export const TIERS_OF: Record<CategoryId, Tier[]> = { games: TO_D, screen: TIERS, books: TO_D, manga: TO_D };

export type Label = "dropped" | "playing" | "replayed";
/** Labels with a row of their own under the tiers. Unlike dropped games, these can still be given a tier. */
export type RowLabel = Exclude<Label, "dropped">;
export const ROWS: RowLabel[] = ["playing", "replayed"];
export const ROWS_OF: Record<CategoryId, RowLabel[]> = { games: ROWS, screen: ["playing"], books: [], manga: [] };
export type Kind = "game" | "film" | "show" | "book" | "manga";
export type SeriesStatus = "ongoing" | "finished";
/** File names; `w` and `h` are the size of `large`. */
export type Cover = { large: string; small: string; w: number; h: number };
export type Match = "none" | "unchecked" | "checked" | "needs-name";
/** What the note now says, waiting for a yes on the board. */
export type Suggestion = { label?: Label | null; seriesStatus?: SeriesStatus; comment?: string };

export type Item = {
  id: string;
  category: CategoryId;
  /** The line as it stands in the note. */
  raw: string;
  /** How the line is recognised on the next import. */
  key: string;
  title: string;
  part?: string;
  by: string;
  year: string;
  link: string;
  kind?: Kind;
  label?: Label;
  seriesStatus?: SeriesStatus;
  comment: string;
  hint?: string;
  source?: string;
  cover?: Cover;
  match: Match;
  missing?: true;
  /** Added on the board, so an import does not expect it in the note. */
  byHand?: true;
  /** Details he typed himself; an automatic lookup leaves these alone. */
  edited?: string[];
  suggestion?: Suggestion;
  /** What the note said last time, so a suggestion he ignored is not made again. */
  noted?: { label?: Label; seriesStatus?: SeriesStatus; comment?: string };
};

export type Draft = {
  version: 1;
  year: 2026;
  revision: number;
  items: Record<string, Item>;
  /** F came later, so it is only there once something was put in it. */
  tiers: Record<CategoryId, Record<Exclude<Tier, "F">, string[]> & { F?: string[] }>;
  /** Where a dropped game was ranked, in case the label is undone. */
  remembered: Record<string, { tier: Tier; index: number }>;
};
