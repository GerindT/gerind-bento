import type { CardItem } from "../cards";
import type { PublishedItem } from "./publish-view.ts";
import { CATEGORIES, type CategoryId, type Kind, type Label } from "./types.ts";

/** The year every Media link opens. For a new year, change the /media lines in public/_redirects too. */
export const RANKED_URL = "/media/2026";
export const categoryUrl = (id: CategoryId) => `${RANKED_URL}/${CATEGORIES.find((c) => c.id === id)!.slug}`;
export const LABELS: Record<Label, string> = { dropped: "Dropped", playing: "Ongoing", replayed: "Replayed" };
const KINDS: Record<Kind, string> = { game: "Game", film: "Film", show: "Show", book: "Book", manga: "Manga" };
const SITES: Record<string, string> = {
  "store.steampowered.com": "Steam",
  "www.themoviedb.org": "TMDB",
  "www.tvmaze.com": "TVmaze",
  "openlibrary.org": "Open Library",
  "anilist.co": "AniList",
  "mangadex.org": "MangaDex",
  "en.wikipedia.org": "Wikipedia",
};

export const fullTitle = (it: Pick<PublishedItem, "title" | "part">) => (it.part ? `${it.title} · ${it.part}` : it.title);
/** Wide art (a game banner, a square box) is shown whole instead of cropped to a book cover. */
export const isWide = (it: PublishedItem) => Boolean(it.cover && it.cover.w / it.cover.h > 0.85);

/** A ranked item as the site's detail overlay. */
export function rankedCard(it: PublishedItem, c: { id: CategoryId; title: string }, coverBase: string): CardItem {
  const title = fullTitle(it);
  const url = URL.canParse(it.link) ? new URL(it.link) : null;
  const web = url && /^https?:$/.test(url.protocol) ? url : null;
  return {
    id: it.id,
    href: `${RANKED_URL}?p=${it.id}`,
    set: c.id,
    setLabel: c.title,
    title,
    images: it.cover ? [{ src: coverBase + it.cover.large, alt: `Cover of ${it.title}` }] : [],
    portrait: Boolean(it.cover) && !isWide(it),
    contain: isWide(it),
    meta: [it.kind ? KINDS[it.kind] : c.title, it.year],
    role: it.by ? `By ${it.by}` : undefined,
    chips: [
      ...(it.place ? [{ label: `#${it.place}` }] : []),
      ...(it.tier ? [{ label: `${it.tier} tier`, hot: it.tier === "S" }] : []),
      ...(it.label ? [{ label: LABELS[it.label] }] : []),
      ...(it.seriesStatus ? [{ label: it.seriesStatus === "ongoing" ? "Ongoing" : "Finished" }] : []),
    ],
    lines: it.comment ? [it.comment] : [],
    stacks: [],
    share: `${RANKED_URL}?p=${it.id}`,
    links: web ? [{ href: web.href, label: `Open on ${SITES[web.host] ?? web.host}`, primary: true, icon: "ri:arrow-right-up-line", srLabel: `${title} (opens in new tab)` }] : [],
  };
}
