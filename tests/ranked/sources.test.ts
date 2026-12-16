import { test } from "node:test";
import assert from "node:assert/strict";
import { bestMatch, findCandidates, type Candidate } from "../../tools/ranked/sources.ts";

type Reply = unknown | ((url: URL, init?: RequestInit) => unknown);
/** A fake web: the first key found in the address answers. Anything else fails loudly. */
const web = (replies: Record<string, Reply>) => {
  const seen: string[] = [];
  const f = (async (u: string | URL, init?: RequestInit) => {
    const url = new URL(u);
    seen.push(url.href);
    const key = Object.keys(replies).find((k) => url.href.includes(k));
    if (!key) throw new Error(`no fake for ${url.href}`);
    const r = replies[key];
    const body = typeof r === "function" ? r(url, init) : r;
    return body instanceof Response ? body : Response.json(body);
  }) as typeof fetch;
  return Object.assign(f, { seen });
};
const status = (code: number, headers = {}) => () => new Response("", { status: code, headers });

const wiki = (...pages: [title: string, description: string][]) => ({
  query: { pages: Object.fromEntries(pages.map(([title, description], i) => [i + 10, { index: i + 1, title, description, fullurl: `https://en.wikipedia.org/wiki/${title}`, original: { source: `https://img.test/${i}.jpg?utm_source=x`, width: 260, height: 385 } }])) },
});
const steamSearch = { items: [{ type: "app", id: 7, name: "ASTROBOTANICA" }] };
const steamItem = (assets: object) => ({ response: { store_items: [{ appid: 7, name: "ASTROBOTANICA", store_url_path: "app/7/x", basic_info: { developers: [{ name: "Space Goblin" }] }, release: { steam_release_date: 1770000000 }, assets: { asset_url_format: "steam/apps/7/${FILENAME}?t=1", header: "h/header.jpg", ...assets } }] } });

test("a game comes with its portrait cover, developer and year", async () => {
  const f = web({ storesearch: steamSearch, GetItems: steamItem({ library_capsule_2x: "abc/cap2x.jpg" }), wikipedia: wiki() });
  const { candidates } = await findCandidates({ text: "Astrobotanica", category: "games" }, {}, f);
  assert.deepEqual(candidates, [{ source: "steam", title: "ASTROBOTANICA", by: "Space Goblin", year: "2026", link: "https://store.steampowered.com/app/7", kind: "game", coverUrl: "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/7/abc/cap2x.jpg?t=1" }]);
});

test("a game without a portrait cover uses its wide one", async () => {
  const f = web({ storesearch: steamSearch, GetItems: steamItem({}), wikipedia: wiki() });
  const { candidates } = await findCandidates({ text: "x", category: "games" }, {}, f);
  assert.match(candidates[0].coverUrl!, /h\/header\.jpg/);
});

test("the Astro Bot that was meant beats Steam's lookalike", async () => {
  const f = web({ storesearch: steamSearch, GetItems: steamItem({}), wikipedia: wiki(["Astro Bot", "2024 video game"]) });
  const { candidates } = await findCandidates({ text: "Astrobot", category: "games" }, {}, f);
  const best = bestMatch("Astrobot", candidates)!;
  assert.deepEqual([best.source, best.title, best.year, best.coverUrl], ["wikipedia", "Astro Bot", "2024", "https://img.test/0.jpg"]);
});

test("without an exact title the first result is offered, and nothing gives nothing", () => {
  const c = { source: "steam", title: "Other", by: "", year: "", link: "", coverUrl: null } as Candidate;
  assert.equal(bestMatch("Unknown", [c]), c);
  assert.equal(bestMatch("Unknown", []), null);
});

test("one broken source does not stop the others", async () => {
  const f = web({ storesearch: status(500), wikipedia: wiki(["Astro Bot", "2024 video game"]) });
  const { candidates, problems } = await findCandidates({ text: "Astrobot", category: "games" }, {}, f);
  assert.deepEqual(candidates.map((c) => c.title), ["Astro Bot"]);
  assert.equal(problems.length, 1);
  assert.match(problems[0], /Steam/);
});

test("films still work without a TMDB key, and say what is missing", async () => {
  const f = web({ tvmaze: [], wikipedia: wiki(["Hamnet (film)", "2025 film by Chloé Zhao"]) });
  const { candidates, problems } = await findCandidates({ text: "Hamnet", category: "screen" }, {}, f);
  assert.deepEqual([candidates[0].title, candidates[0].kind, candidates[0].year], ["Hamnet", "film", "2025"]);
  assert.match(problems.join(), /TMDB/);
});

test("a film comes with its director, and people are not films", async () => {
  const f = web({
    "search/multi": { results: [{ id: 1, media_type: "person", name: "Hamnet" }, { id: 2, media_type: "movie", title: "Hamnet", release_date: "2025-11-26", poster_path: "/p.jpg" }] },
    "movie/2": { credits: { crew: [{ job: "Editor", name: "No" }, { job: "Director", name: "Chloé Zhao" }] } },
    tvmaze: [],
    wikipedia: wiki(),
  });
  const { candidates } = await findCandidates({ text: "Hamnet", category: "screen" }, { tmdbToken: "t" }, f);
  assert.deepEqual(candidates, [{ source: "tmdb", title: "Hamnet", by: "Chloé Zhao", year: "2025", link: "https://www.themoviedb.org/movie/2", kind: "film", coverUrl: "https://image.tmdb.org/t/p/w780/p.jpg" }]);
});

test("a season uses its own poster, year and page", async () => {
  const f = web({
    "search/tv": { results: [{ id: 3, name: "The Bear", first_air_date: "2022-06-23", poster_path: "/show.jpg" }] },
    "tv/3": { created_by: [{ name: "Christopher Storer" }], "season/5": { air_date: "2026-06-25", poster_path: "/s5.jpg" } },
    tvmaze: [],
    wikipedia: wiki(),
  });
  const { candidates } = await findCandidates({ text: "The bear", category: "screen", kind: "show", season: 5 }, { tmdbToken: "t" }, f);
  assert.deepEqual(candidates[0], { source: "tmdb", title: "The Bear", by: "Christopher Storer", year: "2026", link: "https://www.themoviedb.org/tv/3/season/5", kind: "show", coverUrl: "https://image.tmdb.org/t/p/w780/s5.jpg" });
});

test("a season with no poster falls back to the show's", async () => {
  const f = web({ "search/tv": { results: [{ id: 3, name: "The Bear", first_air_date: "2022-06-23", poster_path: "/show.jpg" }] }, "tv/3": { created_by: [] }, tvmaze: [], wikipedia: wiki() });
  const { candidates } = await findCandidates({ text: "The bear", category: "screen", season: 9 }, { tmdbToken: "t" }, f);
  assert.deepEqual([candidates[0].coverUrl, candidates[0].year, candidates[0].link], ["https://image.tmdb.org/t/p/w780/show.jpg", "2022", "https://www.themoviedb.org/tv/3"]);
});

test("books and manga", async () => {
  const f = web({
    openlibrary: { docs: [{ key: "/works/OL1W", title: "Piranesi", author_name: ["Susanna Clarke"], first_publish_year: 2020, cover_i: 99 }] },
    anilist: { data: { Page: { media: [{ siteUrl: "https://anilist.co/manga/1", title: { english: null, romaji: "Shark" }, startDate: { year: 2019 }, coverImage: { extraLarge: "https://img.test/s.jpg" }, staff: { edges: [{ role: "Art", node: { name: { full: "B" } } }, { role: "Story", node: { name: { full: "A" } } }] } }] } } },
    "mangadex.org/manga": { data: [{ id: "m1", attributes: { title: { "ja-ro": "Shaaku" }, year: 2019 }, relationships: [{ type: "author", attributes: { name: "A" } }, { type: "cover_art", attributes: { fileName: "c.jpg" } }] }] },
    wikipedia: wiki(),
  });
  const book = await findCandidates({ text: "Piranesi", category: "books" }, {}, f);
  assert.deepEqual(book.candidates[0], { source: "openlibrary", title: "Piranesi", by: "Susanna Clarke", year: "2020", link: "https://openlibrary.org/works/OL1W", kind: "book", coverUrl: "https://covers.openlibrary.org/b/id/99-L.jpg" });
  const manga = await findCandidates({ text: "Shark", category: "manga" }, {}, f);
  assert.deepEqual(manga.candidates.map((c) => [c.source, c.title, c.by, c.coverUrl]), [
    ["anilist", "Shark", "A", "https://img.test/s.jpg"],
    ["mangadex", "Shaaku", "A", "https://uploads.mangadex.org/covers/m1/c.jpg.512.jpg"],
  ]);
});

test("a known year comes first", async () => {
  const f = web({ openlibrary: { docs: [{ key: "/a", title: "Same", first_publish_year: 2013 }, { key: "/b", title: "Same", first_publish_year: 2026 }] }, wikipedia: wiki() });
  const { candidates } = await findCandidates({ text: "Same", category: "books", year: "2026" }, {}, f);
  assert.deepEqual(candidates.map((c) => c.year), ["2026", "2013"]);
});

test("a busy source is asked once more", async () => {
  let n = 0;
  const f = web({ openlibrary: () => (n++ ? { docs: [{ key: "/a", title: "Cure" }] } : new Response("", { status: 429, headers: { "retry-after": "0" } })), wikipedia: wiki() });
  assert.equal((await findCandidates({ text: "Cure", category: "books" }, {}, f)).candidates.length, 1);
  assert.equal(n, 2);
});

test("never more than eight, and lists are not titles", async () => {
  const f = web({ openlibrary: { docs: Array.from({ length: 20 }, (_, i) => ({ key: `/${i}`, title: `T${i}` })) }, wikipedia: wiki(["List of books", ""], ["One", ""], ["Two", ""], ["Three", ""], ["Four", ""]) });
  const { candidates } = await findCandidates({ text: "T", category: "books" }, {}, f);
  assert.equal(candidates.length, 8);
  assert.ok(candidates.some((c) => c.source === "wikipedia"));
  assert.ok(!candidates.some((c) => c.title.startsWith("List of")));
});

test("trademark signs are left out of titles", async () => {
  const item = { ...steamItem({}).response.store_items[0], name: "Apex Legends™ II®" };
  const f = web({ storesearch: steamSearch, GetItems: { response: { store_items: [item] } }, wikipedia: wiki() });
  assert.equal((await findCandidates({ text: "x", category: "games" }, {}, f)).candidates[0].title, "Apex Legends II");
});

test("a game made by many studios names the first two", async () => {
  const item = { ...steamItem({}).response.store_items[0], basic_info: { developers: ["A", "B", "C"].map((name) => ({ name })) } };
  const f = web({ storesearch: steamSearch, GetItems: { response: { store_items: [item] } }, wikipedia: wiki() });
  assert.equal((await findCandidates({ text: "x", category: "games" }, {}, f)).candidates[0].by, "A, B");
});
