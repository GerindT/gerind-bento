import { groups, statusLabels, statusHelp, type Project, type TechStack } from "./projects";
import { LINKS } from "./constants";
import { slugify } from "./slug";

/** One "calling card": the detail overlay for a project or a media item. */
export type CardItem = {
  id: string;
  /** The card's own URL: a project's page, or /media/2026?p=id. */
  href: string;
  /** Items in the same set are stepped through with ←/→ inside the card. */
  set: string;
  /** Human name of the set, shown in the card counter ("Selected 3/6"). */
  setLabel?: string;
  title: string;
  /** Main image, then extra screenshots. Empty: a typographic plate is drawn. */
  images: { src: string; alt: string }[];
  contain?: boolean;
  artBg?: string;
  /** Book/film covers are tall; the card lays out around them. */
  portrait?: boolean;
  /** Group or kind, then year. */
  meta: string[];
  role?: string;
  chips: { label: string; hot?: boolean; help?: string }[];
  lines: string[];
  /** "My part" on team projects. */
  part?: string;
  /** mailto for private work: ask for a walkthrough. */
  ask?: string;
  /** A related xkcd strip, linked from the card. */
  aside?: { href: string; label: string };
  stacks: TechStack[];
  links: { href: string; label: string; primary?: boolean; icon: string; srLabel: string }[];
  /** Share and Copy link buttons for this address. The page must run initShare(). */
  share?: string;
  /** Shown when nothing can be linked. */
  privateNote?: string;
};

export { slugify };

export const projectCard = (p: Project, set: string = p.group, setLabel?: string): CardItem => {
  const group = groups.find((g) => g.id === p.group);
  const links: CardItem["links"] = [];
  if (p.site)
    links.push({ href: p.site, label: p.siteLabel ?? "Visit site", primary: true, icon: "ri:arrow-right-up-line", srLabel: `${p.title} (opens in new tab)` });
  if (p.github)
    links.push({ href: p.github, label: "Source", primary: !p.site, icon: "ri:github-fill", srLabel: `${p.title} on GitHub (opens in new tab)` });
  if (p.paper)
    links.push({ href: p.paper, label: "Thesis", icon: "ri:file-pdf-2-line", srLabel: `${p.title} thesis, PDF (opens in new tab)` });
  return {
    id: p.slug,
    href: `/projects/${p.slug}`,
    set,
    setLabel: setLabel ?? group?.short,
    title: p.title,
    images: [...(p.img ? [{ src: p.img, alt: p.alt }] : []), ...(p.shots ?? [])],
    contain: p.contain,
    artBg: p.artBg,
    meta: [group?.title ?? "", p.year],
    role: p.role,
    chips: p.statuses.map((s) => ({ label: statusLabels[s], hot: s === "live", help: statusHelp[s] })),
    lines: [p.blurb],
    stacks: p.stacks,
    links,
    part: p.part,
    privateNote: links.length ? undefined : p.statuses.includes("offline") ? "No longer hosted, and the code is private." : "Private build, no public link.",
    aside: p.xkcd ? { href: `https://xkcd.com/${p.xkcd.num}/`, label: `Relevant xkcd: ${p.xkcd.title}` } : undefined,
    ask: links.length ? undefined : `mailto:${LINKS.email}?subject=${encodeURIComponent(`Walkthrough: ${p.title}`)}&body=${encodeURIComponent(`Hi Gerind,\n\nI saw ${p.title} on gerind.dev and would like a short walkthrough.\n\n`)}`,
  };
};
