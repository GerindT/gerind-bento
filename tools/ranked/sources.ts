import type { CategoryId, Kind } from "../../src/lib/ranked/types.ts";
import { AGENT } from "./covers.ts";

export type Candidate = {
  source: "steam" | "tmdb" | "tvmaze" | "openlibrary" | "anilist" | "mangadex" | "wikipedia";
  title: string;
  by: string;
  year: string;
  link: string;
  kind?: Kind;
  coverUrl: string | null;
};
export type Query = { text: string; category: CategoryId; kind?: Kind; season?: number; year?: string };
type Env = { tmdbToken?: string };
type Get = (url: string, init?: RequestInit) => Promise<any>;
type Source = { name: string; limit: number; find: (q: Query, get: Get, env: Env) => Promise<Candidate[]> };

const enc = encodeURIComponent;
const yearOf = (date?: string | number | null) => String(date ?? "").match(/\b(1[89]|20)\d\d\b/)?.[0] ?? "";
const list = (v: any): any[] => (Array.isArray(v) ? v : []);

const getter = (f: typeof fetch): Get => {
  const once = (url: string, init: RequestInit) =>
    f(url, { ...init, headers: { "user-agent": AGENT, accept: "application/json", ...init.headers }, signal: AbortSignal.timeout(20_000) });
  return async (url, init = {}) => {
    let res = await once(url, init);
    if (res.status === 429) {
      const wait = Number(res.headers.get("retry-after") ?? 5);
      await new Promise((r) => setTimeout(r, Math.min(Number.isFinite(wait) ? wait : 5, 60) * 1000));
      res = await once(url, init);
    }
    if (!res.ok) throw new Error(`answered ${res.status}`);
    return res.json();
  };
};

const steam: Source = {
  name: "Steam",
  limit: 5,
  async find(q, get) {
    const found = list((await get(`https://store.steampowered.com/api/storesearch/?cc=us&l=english&term=${enc(q.text)}`)).items).filter((i) => i.type === "app").slice(0, 5);
    if (!found.length) return [];
    const input = {
      ids: found.map((i) => ({ appid: i.id })),
      context: { language: "english", country_code: "US" },
      data_request: { include_assets: true, include_basic_info: true, include_release: true },
    };
    const items = list((await get(`https://api.steampowered.com/IStoreBrowseService/GetItems/v1/?input_json=${enc(JSON.stringify(input))}`)).response?.store_items);
    return found.map((i) => {
      const d = items.find((x) => x.appid === i.id);
      const file = d?.assets?.library_capsule_2x ?? d?.assets?.library_capsule ?? d?.assets?.header;
      const sold = d?.release?.steam_release_date;
      return {
        source: "steam",
        title: String(d?.name ?? i.name).replace(/[™®©]/g, "").trim(),
        by: list(d?.basic_info?.developers).slice(0, 2).map((x) => x.name).join(", "),
        year: sold ? String(new Date(sold * 1000).getUTCFullYear()) : "",
        link: `https://store.steampowered.com/app/${i.id}`,
        kind: "game",
        coverUrl: file && d.assets.asset_url_format ? `https://shared.akamai.steamstatic.com/store_item_assets/${d.assets.asset_url_format.replace("${FILENAME}", file)}` : null,
      };
    });
  },
};

const tmdb: Source = {
  name: "TMDB",
  limit: 4,
  async find(q, get, env) {
    if (!env.tmdbToken) throw new Error("needs a key: add TMDB_TOKEN to the .env file");
    const api = (path: string) => get(`https://api.themoviedb.org/3/${path}`, { headers: { authorization: `Bearer ${env.tmdbToken}` } });
    const poster = (p?: string | null) => (p ? `https://image.tmdb.org/t/p/w780${p}` : null);
    const only = q.season || q.kind === "show" ? "tv" : q.kind === "film" ? "movie" : null;
    const results = list((await api(`search/${only ?? "multi"}?query=${enc(q.text)}`)).results)
      .map((r) => ({ ...r, type: only ?? r.media_type }))
      .filter((r) => r.type === "tv" || r.type === "movie")
      .slice(0, 4);
    return Promise.all(
      results.map(async (r): Promise<Candidate> => {
        if (r.type === "movie") {
          const d = await api(`movie/${r.id}?append_to_response=credits`);
          const directors = list(d.credits?.crew).filter((c) => c.job === "Director").map((c) => c.name);
          return { source: "tmdb", title: r.title, by: directors.join(", "), year: yearOf(r.release_date), link: `https://www.themoviedb.org/movie/${r.id}`, kind: "film", coverUrl: poster(r.poster_path) };
        }
        const d = await api(`tv/${r.id}${q.season ? `?append_to_response=season/${q.season}` : ""}`);
        const s = q.season ? d[`season/${q.season}`] : undefined;
        return {
          source: "tmdb",
          title: r.name,
          by: list(d.created_by).map((c) => c.name).join(", "),
          year: yearOf(s?.air_date) || yearOf(r.first_air_date),
          link: `https://www.themoviedb.org/tv/${r.id}${s ? `/season/${q.season}` : ""}`,
          kind: "show",
          coverUrl: poster(s?.poster_path ?? r.poster_path),
        };
      })
    );
  },
};

const tvmaze: Source = {
  name: "TVmaze",
  limit: 2,
  async find(q, get) {
    if (q.kind === "film") return [];
    return list(await get(`https://api.tvmaze.com/search/shows?q=${enc(q.text)}`)).map(({ show }) => ({
      source: "tvmaze",
      title: show.name,
      by: show.network?.name ?? show.webChannel?.name ?? "",
      year: yearOf(show.premiered),
      link: show.url,
      kind: "show",
      coverUrl: show.image?.original ?? null,
    }));
  },
};

const openlibrary: Source = {
  name: "Open Library",
  limit: 5,
  async find(q, get) {
    const { docs } = await get(`https://openlibrary.org/search.json?limit=10&fields=key,title,author_name,cover_i,first_publish_year&q=${enc(q.text)}`);
    return list(docs).map((d) => ({
      source: "openlibrary",
      title: d.title,
      by: list(d.author_name).slice(0, 2).join(", "),
      year: yearOf(d.first_publish_year),
      link: `https://openlibrary.org${d.key}`,
      kind: "book",
      coverUrl: d.cover_i ? `https://covers.openlibrary.org/b/id/${d.cover_i}-L.jpg` : null,
    }));
  },
};

const ANILIST = `query($s:String){Page(perPage:4){media(search:$s,type:MANGA){siteUrl title{english romaji} startDate{year} coverImage{extraLarge} staff(perPage:4){edges{role node{name{full}}}}}}}`;
const anilist: Source = {
  name: "AniList",
  limit: 4,
  async find(q, get) {
    const r = await get("https://graphql.anilist.co", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ query: ANILIST, variables: { s: q.text } }) });
    return list(r.data?.Page?.media).map((m) => {
      const staff = list(m.staff?.edges);
      const author = staff.find((e) => /story/i.test(e.role)) ?? staff[0];
      return { source: "anilist", title: m.title.english ?? m.title.romaji, by: author?.node.name.full ?? "", year: yearOf(m.startDate?.year), link: m.siteUrl, kind: "manga", coverUrl: m.coverImage?.extraLarge ?? null };
    });
  },
};

const mangadex: Source = {
  name: "MangaDex",
  limit: 2,
  async find(q, get) {
    const r = await get(`https://api.mangadex.org/manga?limit=4&order[relevance]=desc&includes[]=cover_art&includes[]=author&title=${enc(q.text)}`);
    return list(r.data).map((m) => {
      const rel = (type: string) => list(m.relationships).find((x) => x.type === type)?.attributes;
      const file = rel("cover_art")?.fileName;
      return {
        source: "mangadex",
        title: m.attributes.title.en ?? Object.values<string>(m.attributes.title)[0] ?? "",
        by: rel("author")?.name ?? "",
        year: yearOf(m.attributes.year),
        link: `https://mangadex.org/title/${m.id}`,
        kind: "manga",
        coverUrl: file ? `https://uploads.mangadex.org/covers/${m.id}/${file}.512.jpg` : null,
      };
    });
  },
};

const WIKI_WORD: Record<CategoryId, string> = { games: "video game", screen: "film", books: "novel", manga: "manga" };
const WIKI_KIND: Record<CategoryId, Kind | undefined> = { games: "game", screen: undefined, books: "book", manga: "manga" };
const wikipedia: Source = {
  name: "Wikipedia",
  limit: 3,
  async find(q, get) {
    const word = q.season || q.kind === "show" ? "television series" : WIKI_WORD[q.category];
    const r = await get(
      `https://en.wikipedia.org/w/api.php?action=query&format=json&generator=search&gsrlimit=6&prop=pageimages|description|info&inprop=url&piprop=original&pilicense=any&gsrsearch=${enc(`${q.text} ${word}`)}`
    );
    return Object.values<any>(r.query?.pages ?? {})
      .filter((p) => !/^lists? of /i.test(p.title))
      .sort((a, b) => a.index - b.index)
      .map((p) => {
        const about: string = p.description ?? "";
        const screen: Kind | undefined = /series|sitcom|television/i.test(about) ? "show" : /film/i.test(about) ? "film" : q.kind;
        const kind = q.category === "screen" ? screen : WIKI_KIND[q.category];
        return { source: "wikipedia", title: p.title.replace(/\s+\([^)]*\)$/, ""), by: "", year: yearOf(about), link: p.fullurl, ...(kind && { kind }), coverUrl: p.original?.source?.split("?")[0] ?? null };
      });
  },
};

const ORDER: Record<CategoryId, Source[]> = {
  games: [steam, wikipedia],
  screen: [tmdb, tvmaze, wikipedia],
  books: [openlibrary, wikipedia],
  manga: [anilist, mangadex, wikipedia],
};

/** Looks everywhere that fits the category. A source that fails is named in `problems`; the rest still answer. */
export async function findCandidates(q: Query, env: Env, f: typeof fetch = fetch): Promise<{ candidates: Candidate[]; problems: string[] }> {
  const get = getter(f);
  const problems: string[] = [];
  const answers = await Promise.all(
    ORDER[q.category].map(async (s) => {
      try {
        return (await s.find(q, get, env)).slice(0, s.limit);
      } catch (e) {
        const why = e instanceof Error && /^(needs|answered)/.test(e.message) ? e.message : "did not answer";
        problems.push(`${s.name} ${why}`);
        return [];
      }
    })
  );
  const all = answers.flat().slice(0, 8);
  if (q.year) all.sort((a, b) => Number(b.year === q.year) - Number(a.year === q.year));
  return { candidates: all, problems };
}

const plain = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[^\p{L}\p{N}]/gu, "");

/** "Astrobot" means "Astro Bot", not "ASTROBOTANICA": an exact title anywhere beats the first result. */
export function bestMatch(text: string, candidates: Candidate[]): Candidate | null {
  return candidates.find((c) => plain(c.title) === plain(text)) ?? candidates[0] ?? null;
}
