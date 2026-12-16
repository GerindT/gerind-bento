import { slugify } from "../slug.ts";
import type { Drawn, PicturePlan } from "./publish-view.ts";

export type Box = { x: number; y: number; w: number; h: number };
export type Shape = "story" | "wide" | "post";
/** A Story fills a phone; wide is the size chat apps show for a link; post is an Instagram post. */
export const SIZES: Record<Shape, { w: number; h: number }> = { story: { w: 1080, h: 1920 }, wide: { w: 1200, h: 630 }, post: { w: 1080, h: 1350 } };

export const INK = "#0a0a0d";
export const INK3 = "#1f1f27";
export const PAPER = "#f4f4f7";
export const RED = "#e4112a";
const SITE = "gerind.dev/media/2026";

/** Whose ranking it is: what the strip says, and the line at the bottom. */
export type Brand = { name: string; address: (slug?: string) => string; /** "played, watched and read" */ did: string; /** The best tier. */ top: string };
export const MINE: Brand = { name: "2026", address: (slug) => (slug ? `${SITE}/${slug}` : SITE), did: "things I played, watched and read", top: "S tier" };
const SLANT = Math.tan((7 * Math.PI) / 180);

/** A row of equal boxes, `cols` wide. */
const row = (n: number, cols: number, at: Box, gap: number): Box[] => {
  const w = (at.w - gap * (cols - 1)) / cols;
  return Array.from({ length: n }, (_, i) => ({ x: at.x + i * (w + gap), y: at.y, w, h: at.h }));
};

/** Where everything goes for the best `count` titles, 1 to 10. */
export function layout(shape: Shape, count: number) {
  const rest = count - 1;
  if (shape !== "wide") {
    // in a Story only 250 to 1580 is free of Instagram's own buttons; a short post sits in the middle
    const top = shape === "story" ? 256 : rest > 4 ? 46 : 176;
    const first = { x: 60, y: top + 264, w: rest ? 500 : 960, h: 652 };
    const right = { x: 580, w: 440, h: 318 };
    return {
      strip: { x: 60, y: top, w: 440, h: 76 },
      title: { x: 60, y: top + 96, w: 960, h: 140 },
      first,
      cover: { x: 84, y: top + 288, w: 300, h: 450 },
      number: { x: 404, y: top + 288, w: 130, h: 170 },
      name: { x: 84, y: top + 758, w: first.w - 70, h: 134 },
      rest: [
        ...row(Math.min(rest, 2), 2, { ...right, y: top + 264 }, 16),
        ...row(Math.min(Math.max(rest - 2, 0), 2), 2, { ...right, y: top + 598 }, 16),
        ...row(Math.max(rest - 4, 0), 5, { x: 60, y: top + 932, w: 960, h: 268 }, 16),
      ],
      address: { x: 60, y: top + (rest > 4 ? (shape === "story" ? 1234 : 1212) : 954), w: 960, h: shape === "story" ? 64 : 56 },
    };
  }
  return {
    strip: { x: 48, y: 40, w: 300, h: 56 },
    title: { x: 372, y: 34, w: 440, h: 68 },
    address: { x: 832, y: 40, w: 320, h: 56 },
    first: { x: 48, y: 126, w: rest ? 400 : 1104, h: 464 },
    cover: { x: 66, y: 144, w: 220, h: 330 },
    number: { x: 302, y: 144, w: 110, h: 130 },
    name: { x: 66, y: 486, w: rest ? 340 : 1000, h: 84 },
    rest: [
      ...row(Math.min(rest, 4), 4, { x: 466, y: 126, w: 686, h: 254 }, 12),
      ...row(Math.max(rest - 4, 0), 5, { x: 466, y: 393, w: 686, h: 197 }, 12),
    ],
  };
}

/** Where the tiers go in a post, and in a Story of the wrap-up. */
const POST_TIERS: Box = { x: 60, y: 178, w: 960, h: 1072 };
export const STORY_TIERS: Box = { x: 60, y: 510, w: 960, h: 970 };

/** A whole tier list, as a post unless told otherwise. Empty tiers are left out, and the covers are as large as fits. */
export function tierLayout(counts: number[], all = POST_TIERS) {
  const letter = 112;
  const gap = 8;
  const pad = 10;
  const used = counts.flatMap((n, at) => (n ? [{ n, at }] : []));
  const room = all.w - letter - pad * 2;
  const size = (cols: number) => {
    const w = (room - gap * (cols - 1)) / cols;
    const heights = used.map(({ n }) => Math.ceil(n / cols) * (w * 1.5 + gap) - gap + pad * 2);
    return { cols, w, heights, total: heights.reduce((a, b) => a + b, gap * (used.length - 1)) };
  };
  let s = size(4);
  while (s.total > all.h) s = size(s.cols + 1);
  // what is left over is shared, so the list always fills the picture
  const spare = (all.h - s.total) / used.length;
  let y = all.y;
  const tiers = used.map(({ n, at }, i) => {
    const h = s.heights[i] + spare;
    const covers = Array.from({ length: n }, (_, k) => ({
      x: all.x + letter + pad + (k % s.cols) * (s.w + gap),
      y: y + pad + spare / 2 + Math.floor(k / s.cols) * (s.w * 1.5 + gap),
      w: s.w,
      h: s.w * 1.5,
    }));
    const t = { at, letter: { x: all.x, y, w: letter, h }, covers };
    y += h + gap;
    return t;
  });
  return { strip: { x: 60, y: 60, w: 400, h: 72 }, title: { x: 490, y: 56, w: 530, h: 80 }, address: { x: 60, y: 1268, w: 960, h: 50 }, tiers };
}

/** Covers in rows, as large as fits the box and centred in it. */
export function mosaic(n: number, box: Box, gap: number): Box[] {
  let best = { cols: 1, w: 0 };
  for (let cols = 1; cols <= n; cols++) {
    const rows = Math.ceil(n / cols);
    const w = Math.min((box.w - gap * (cols - 1)) / cols, (box.h - gap * (rows - 1)) / rows / 1.5);
    if (w > best.w) best = { cols, w };
  }
  const { cols, w } = best;
  const rows = Math.ceil(n / cols);
  const top = box.y + (box.h - rows * w * 1.5 - gap * (rows - 1)) / 2;
  return Array.from({ length: n }, (_, i) => {
    const row = Math.floor(i / cols);
    const inRow = Math.min(cols, n - row * cols);
    const left = box.x + (box.w - inRow * w - gap * (inRow - 1)) / 2;
    return { x: left + (i % cols) * (w + gap), y: top + row * (w * 1.5 + gap), w, h: w * 1.5 };
  });
}

/** Breaks text into at most `max` lines; what does not fit ends in an ellipsis. */
export function fitText(text: string, width: number, max: number, measure: (t: string) => number): string[] {
  const cut = (t: string) => {
    let s = t;
    while (s && measure(`${s}…`) > width) s = s.slice(0, -1);
    return `${s.trimEnd()}…`;
  };
  const lines: string[] = [];
  let line = "";
  for (const word of text.split(/\s+/).filter(Boolean)) {
    const longer = line ? `${line} ${word}` : word;
    if (measure(longer) <= width) {
      line = longer;
      continue;
    }
    if (line && lines.length === max - 1) return [...lines, cut(line)];
    if (line) lines.push(line);
    line = word;
    if (measure(word) > width) return [...lines, cut(word)];
  }
  return line ? [...lines, line] : lines;
}

/** The largest size, down to a readable one, at which the whole text fits the box. */
export function fitBlock(text: string, b: Box, measureAt: (px: number) => (t: string) => number): { px: number; lines: string[] } {
  const least = b.h * 0.2;
  for (let px = b.h * 0.42; ; px -= 1) {
    const last = px - 1 < least;
    const lines = fitText(text, b.w, Math.floor(b.h / (px * 1.08)), measureAt(px));
    if (last || !lines.at(-1)?.endsWith("…")) return { px, lines };
  }
}

export type Ctx = CanvasRenderingContext2D;
export const heavy = (px: number) => `900 ${px}px "Cabinet Grotesk"`;

const shape = (c: Ctx, points: [number, number][], fill: string) => {
  c.beginPath();
  points.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y)));
  c.closePath();
  c.fillStyle = fill;
  c.fill();
};
/** A plate with its right end cut, like the strips on the site. */
export const plate = (c: Ctx, b: Box, fill: string, cut = b.h * 0.3) => shape(c, [[b.x, b.y], [b.x + b.w, b.y], [b.x + b.w - cut, b.y + b.h], [b.x, b.y + b.h]], fill);

/** One line of heavy text, as large as the box allows. */
export const line = (c: Ctx, text: string, b: Box, color: string, o: { align?: "left" | "center" | "right"; slant?: boolean } = {}) => {
  let px = b.h;
  c.font = heavy(px);
  px = Math.min(px, (px * b.w) / c.measureText(text).width);
  c.font = heavy(px);
  c.fillStyle = color;
  c.textAlign = "left";
  c.textBaseline = "middle";
  const w = c.measureText(text).width;
  const x = o.align === "right" ? b.x + b.w - w : o.align === "center" ? b.x + (b.w - w) / 2 : b.x;
  c.save();
  c.translate(x, b.y + b.h / 2);
  if (o.slant) c.transform(1, 0, -SLANT, 1, 0, 0);
  c.fillText(text, 0, px * 0.04);
  c.restore();
};

export const dots = (c: Ctx, w: number, h: number, color = RED) => {
  const step = w / 45;
  const reach = w * 0.62;
  c.fillStyle = color;
  for (let y = 0; y < h; y += step)
    for (let x = w - reach; x < w + step; x += step) {
      const near = 1 - Math.hypot(w - x, y) / reach;
      if (near <= 0) continue;
      c.beginPath();
      c.arc(x, y, near * step * 0.42, 0, Math.PI * 2);
      c.fill();
    }
};

export const art = (c: Ctx, b: Box, item: { title: string }, img: HTMLImageElement | null, blank = RED) => {
  c.save();
  c.beginPath();
  c.moveTo(b.x, b.y);
  c.lineTo(b.x + b.w, b.y);
  c.lineTo(b.x + b.w, b.y + b.h * 0.95);
  c.lineTo(b.x, b.y + b.h);
  c.closePath();
  c.clip();
  c.fillStyle = img ? INK3 : blank;
  c.fillRect(b.x, b.y, b.w, b.h);
  if (img) {
    const whole = img.naturalWidth / img.naturalHeight > 0.85;
    const k = (whole ? Math.min : Math.max)(b.w / img.naturalWidth, b.h / img.naturalHeight);
    const [w, h] = [img.naturalWidth * k, img.naturalHeight * k];
    c.drawImage(img, b.x + (b.w - w) / 2, b.y + (b.h - h) / 2, w, h);
  } else {
    const px = b.w / 7;
    c.font = heavy(px);
    c.fillStyle = PAPER;
    c.textAlign = "center";
    c.textBaseline = "middle";
    const lines = fitText(item.title.toUpperCase(), b.w * 0.86, 5, (t) => c.measureText(t).width);
    lines.forEach((t, i) => c.fillText(t, b.x + b.w / 2, b.y + b.h / 2 + (i - (lines.length - 1) / 2) * px * 1.05));
  }
  c.restore();
};

const place = (c: Ctx, b: Box, n: number) => {
  const h = Math.min(b.w * 0.3, 64);
  const tag = { x: b.x, y: b.y, w: h * (n > 9 ? 1.45 : 1.2), h };
  plate(c, tag, PAPER, h * 0.22);
  line(c, String(n), { x: tag.x, y: tag.y + h * 0.14, w: tag.w - h * 0.2, h: h * 0.74 }, INK, { align: "center" });
};

const load = (src: string) =>
  new Promise<HTMLImageElement>((done, fail) => {
    const img = new Image();
    img.onload = () => done(img);
    img.onerror = () => fail(new Error("A cover could not be opened"));
    img.src = src;
  });
/** The covers, from the folder `base`. */
export const open = (items: Drawn[], base: string) => Promise.all(items.map((i) => (i.cover ? load(base + i.cover) : null)));

/** Pictures to save are drawn at twice the size; the ones for links stay small, so they load fast. */
export const SHARP = 2;

export const canvas = (s: Shape, scale = 1) => {
  const { w, h } = SIZES[s];
  const el = document.createElement("canvas");
  el.width = w * scale;
  el.height = h * scale;
  const c = el.getContext("2d")!;
  c.scale(scale, scale);
  c.imageSmoothingQuality = "high";
  c.fillStyle = INK;
  c.fillRect(0, 0, w, h);
  dots(c, w, h);
  const done = () => new Promise<Blob>((ok, no) => el.toBlob((b) => (b ? ok(b) : no(new Error("The browser could not save a picture"))), "image/png")).finally(() => (el.width = el.height = 0)); // phones have little room for canvases
  return { c, done };
};

const header = (c: Ctx, l: { strip: Box; title: Box; address: Box }, title: string, address: string, right: boolean, name = MINE.name) => {
  const { strip: s } = l;
  plate(c, s, PAPER);
  line(c, `${name} RANKED`.toUpperCase(), { x: s.x + s.h * 0.3, y: s.y + s.h * 0.17, w: s.w - s.h * 0.85, h: s.h * 0.7 }, INK, { slant: true });
  if (title) line(c, title.toUpperCase(), l.title, PAPER, { slant: true });
  const a = { ...l.address, y: l.address.y + l.address.h * 0.2, h: l.address.h * 0.62 };
  if (right) {
    // a dark plate, or the dots would run through the letters
    c.font = heavy(a.h);
    const w = Math.min(c.measureText(address).width, a.w) + l.address.h * 0.7;
    const [x, end, y] = [a.x + a.w - w, a.x + a.w + l.address.h * 0.3, l.address.y];
    shape(c, [[x, y], [end, y], [end, y + l.address.h], [x - l.address.h * 0.3, y + l.address.h]], INK);
  }
  line(c, address, a, PAPER, { align: right ? "right" : "left" });
};

async function drawCategory(s: Shape, p: PicturePlan, base: string, scale = 1, brand = MINE) {
  const { c, done } = canvas(s, scale);
  const l = layout(s, p.items.length);
  const images = await open(p.items, base);
  header(c, l, p.title, s === "wide" ? "gerind.dev" : brand.address(p.slug), s === "wide", brand.name);
  plate(c, l.first, RED, 26);
  art(c, l.cover, p.items[0], images[0], INK);
  plate(c, l.number, INK, l.number.w * 0.2);
  line(c, "1", { x: l.number.x, y: l.number.y + l.number.h * 0.14, w: l.number.w * 0.86, h: l.number.h * 0.78 }, PAPER, { align: "center", slant: true });
  const measureAt = (px: number) => ((c.font = heavy(px)), (t: string) => c.measureText(t).width);
  const { px, lines } = fitBlock(p.items[0].title.toUpperCase(), l.name, measureAt);
  c.font = heavy(px);
  c.fillStyle = "#ffffff";
  c.textAlign = "left";
  c.textBaseline = "top";
  lines.forEach((t, i) => c.fillText(t, l.name.x, l.name.y + i * px * 1.08));
  l.rest.forEach((b, i) => {
    art(c, b, p.items[i + 1], images[i + 1]);
    place(c, b, i + 2);
  });
  return done();
}

/** The letters and covers of a tier list. */
export async function tierRows(c: Ctx, rows: ReturnType<typeof tierLayout>["tiers"], p: PicturePlan, base: string) {
  const images = await Promise.all(p.tiers.map((t) => open(t.items, base)));
  rows.forEach((t, i) => {
    const { tier, at, items } = p.tiers[i];
    const b = t.letter;
    c.fillStyle = "#131318";
    c.fillRect(b.x, b.y, 960, b.h);
    c.fillStyle = at === 0 ? RED : at === 1 ? PAPER : INK3;
    c.fillRect(b.x, b.y, b.w, b.h);
    const h = Math.min(80, b.h * 0.6);
    line(c, tier.toUpperCase(), { x: b.x + 16, y: b.y + (b.h - h) / 2, w: b.w - 32, h }, at === 1 ? INK : PAPER, { align: "center" });
    t.covers.forEach((box, k) => art(c, box, items[k], images[i][k], INK3));
  });
}

/** Every ranked title of a category, in its tiers. */
async function drawTiers(p: PicturePlan, base: string, brand: Brand) {
  const { c, done } = canvas("post", SHARP);
  const l = tierLayout(p.tiers.map((t) => t.items.length));
  // a dark plate, or the dots would run through the letters
  const t = l.title;
  c.font = heavy(t.h);
  const end = t.x + Math.min(c.measureText(p.title.toUpperCase()).width, t.w) + 30;
  shape(c, [[t.x - 20, t.y - 6], [end, t.y - 6], [end - 24, t.y + t.h + 6], [t.x - 20, t.y + t.h + 6]], INK);
  header(c, l, p.title, brand.address(p.slug), false, brand.name);
  await tierRows(c, l.tiers, p, base);
  return done();
}

/** The whole page: the number one of each category. */
async function drawAll(plans: PicturePlan[], base: string) {
  const { c, done } = canvas("wide");
  const images = await open(plans.map((p) => p.items[0]), base);
  header(c, { strip: { x: 48, y: 36, w: 470, h: 86 }, title: { x: 0, y: 0, w: 0, h: 0 }, address: { x: 752, y: 50, w: 400, h: 58 } }, "", SITE, true);
  row(plans.length, 4, { x: 48, y: 150, w: 1104, h: 380 }, 24).forEach((b, i) => {
    art(c, b, plans[i].items[0], images[i]);
    place(c, b, 1);
    line(c, plans[i].title.toUpperCase(), { x: b.x, y: 546, w: b.w, h: 34 }, PAPER, { slant: true });
  });
  return done();
}

export type Picture = { name: string; title: string; blob: Blob };
/** Sent to the document to open the window with pictures. */
export type PicturesEvent = { title: string; make: () => AsyncIterable<Picture> };

export const fontReady = async () => {
  await document.fonts.load(heavy(60), "2026 RANKED ō");
  if (!document.fonts.check(heavy(60))) throw new Error("The site's font did not load, so the pictures would look wrong");
};

export const fileStart = (b: Brand) => slugify(b.name) || "my";

/** The pictures of one category to save and post. `base` is the folder with the covers. */
export async function makePosts(p: PicturePlan, base: string, brand = MINE): Promise<Picture[]> {
  await fontReady();
  const name = (what: string) => `${fileStart(brand)}-${p.slug}-${what}.png`;
  return [
    { name: name("top-10"), title: "Post: the best", blob: await drawCategory("post", p, base, SHARP, brand) },
    { name: name("tier-list"), title: "Post: the tier list", blob: await drawTiers(p, base, brand) },
    { name: name("story"), title: "Story: the best", blob: await drawCategory("story", p, base, SHARP, brand) },
  ];
}

/** Draws every picture that publishing needs. */
export async function makePictures(plans: PicturePlan[], base: string): Promise<Picture[]> {
  if (!plans.length) return [];
  await fontReady();
  const out: Picture[] = [];
  for (const p of plans) for (const s of ["story", "wide"] as const) out.push({ name: `${p.id}-${s}`, title: `${p.title}, ${s === "story" ? "for Stories" : "for links"}`, blob: await drawCategory(s, p, base) });
  out.push({ name: "all-wide", title: "The whole page, for links", blob: await drawAll(plans, base) });
  return out;
}
