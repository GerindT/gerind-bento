# gerind.dev

My portfolio. I'm Gerind, a software engineer in Tirana. This is where I put the stuff I've built,
what I'm reading and watching, and the places I've been.

Live at https://gerind.dev

![Portfolio preview](./public/og.png)

## What's in it

- **Home:** a calling-card hero, a ticker, the keyboard-driven "Where to?" menu with a live preview, selected work and a contact card.
- **Projects:** pause-menu tabs for Personal & freelance, Innovation4Albania, Detag, Friends' sites and Early days (switch with ←/→ or Q/E). Pictured work gets a poster, the rest a compact row.
- **About:** profile, tools, career plates, education and a spinning globe of visited countries.
- **Media:** books, movies and manga I keep coming back to.
- **2026 Ranked:** the games, films, shows, books and manga of 2026, in tiers from S to D. It appears once I publish it.
- **Photos:** a photography gallery. It only appears once there are photos in `src/assets/photos/`.
- **Extras:** accent colour picker, dark and light mode, optional menu sound, keyboard shortcuts (press `?`, can be switched off in Style), a mascot swap on the hero, scroll reveals and cross-document view transitions. Everything respects reduced motion.

The look is inspired by Persona 5's calling cards: ink black, one accent colour, slanted paper cut-outs. I drew it all myself, no game art or logos.

## Stack

- [Astro](https://astro.build) 4, static output, served from Cloudflare Workers static assets at [gerind.dev](https://gerind.dev)
- UnoCSS reset plus hand-written CSS in `src/style.css`
- Solid (globe) and d3 for the map
- Self-hosted Cabinet Grotesk and Satoshi (woff2)

## Run it locally

```sh
git clone https://github.com/GerindT/gerind-bento.git
cd gerind-bento
pnpm install
pnpm dev        # http://localhost:4321
pnpm build      # static site in dist/
pnpm preview    # serve the build
pnpm test       # tests for the ranking tools
```

## Where to change things

| To change | Edit |
| --- | --- |
| Projects | `src/lib/projects.ts` (each one has a `group`, a one-line `blurb`, an optional `role` and the live `site`; screenshots go in `public/illustrations/projects/` as 1280×800 WebP, with a `.webp.json` note of where each came from) |
| Career, education, languages | `src/lib/career.ts` |
| Books, movies, manga | `src/lib/media.ts` |
| 2026 Ranked | the ranking board, see below |
| Countries on the globe | `src/lib/places.ts` |
| Links, name and site URL | `src/lib/constants.ts` |
| Photos | drop images in `src/assets/photos/` and describe them in `src/lib/photos.ts` |
| CV PDFs | replace `public/Gerind_Tershana_EN.pdf` and `public/Gerind_Tershana_AL.pdf` |
| Share image | regenerate `public/og.png` (1200×630) after big hero changes |
| Colours and theme | CSS variables at the top of `src/style.css` |

## Ranking a year of media

Run `pnpm dev` and open http://localhost:4321/ranked-board. The board only exists on my machine.

1. **Import from Obsidian** reads my media note. It never writes to it, and importing again keeps every ranking.
2. **Find covers** looks titles up on Steam, TMDB, Open Library, AniList and a few others.
3. Drag covers into tiers, or select one and press `S`, `A`, `B`, `C` or `D`. `O` and `R` put a game in the Ongoing or Replayed row (shows only have Ongoing), `U` puts it back, `Y` confirms the match and cover are right, `Enter` opens it. The first ten are the top 10.
4. **Publish** writes `src/data/ranked-2026.json` and `public/illustrations/ranked/2026/`. Only ranked, ongoing, replayed or dropped titles with a confirmed match go in. The dialog first shows the share pictures it drew: a tall one for Stories and a wide one for link previews, per category. Then commit and deploy as usual.

**Pictures…** draws PNGs of the open tab to save: an Instagram post (2160×2700) with the top 10, one with the whole tier list, and the Story. It does not publish anything. The page has the same button for visitors, and a **wrap-up**: Story pictures with the numbers, number ones, S tier, every tier list, makers and dropped games of the year, drawn in their browser from what is published.

`/rank` is the same idea for visitors: they add their own pictures, sort them into tiers and save the images. It runs in the browser only (`src/components/TierMaker.tsx`, `src/lib/tiers/`); the list and pictures are kept in IndexedDB and nothing is uploaded.

To rank from another computer in the same home network, run `pnpm dev:lan` and open the address it prints. Anyone on that Wi-Fi can then change the board, so only do this at home, and stop it afterwards.

The draft, its daily backups and all covers live in `.ranked/`, which git ignores. Two optional settings go in `.env`: `TMDB_TOKEN` (TMDB's API Read Access Token, for film posters) and `RANKED_NOTE_PATH` (where the note is). `http://localhost:4321/media/2026` previews the page; its Share buttons appear once it is published. Each category also has its own address, such as `/media/2026/games`, so a shared link shows that category's picture.

## Project layout

```
src/
  assets/photos/     photography (optional)
  components/        header, footer, poster card, project row, theme picker, globe
  layouts/           BasicLayout (head, SEO, structured data) and Layout
  lib/               data and helpers
  views/             2026 Ranked, only routed once published
  pages/             index, projects, about, media, photos, 404
tools/ranked/        the local ranking board and its import, cover search and publishing
tests/               node --test
public/              fonts, CVs, gifs, illustrations, icons, _headers, _redirects
```

## Deploy

`pnpm run deploy` builds with Astro and uploads `dist/` to the `gerind` Worker (static assets only, see `wrangler.jsonc`; the custom domain is gerind.dev). Run `npx wrangler login` once first. `wrangler.jsonc` pins my own Cloudflare account, so the deploy never asks which account to use when the login also has access to a client's. Caching rules live in `public/_headers` and redirects in `public/_redirects`. The old Netlify site only redirects to gerind.dev (`netlify.toml`).

## Obligatory GIF

![Toss a coin to your Witcher](./.github/witcher.gif)
