import { art, canvas, dots, fitBlock, fitText, fontReady, heavy, INK, INK3, line, mosaic, open, PAPER, plate, RED, SHARP, SITE, STORY_TIERS, tierLayout, tierRows, type Box, type Ctx, type Picture } from "./pictures.ts";
import type { PicturePlan } from "./publish-view.ts";
import type { Wrap } from "./wrap.ts";

const W = 1080;
const H = 1920;
const body = (px: number) => `500 ${px}px "Satoshi"`;

/** Heavy text over several lines, from the top left, as large as the box allows. */
const block = (c: Ctx, text: string, b: Box, color: string) => {
  const { px, lines } = fitBlock(text.toUpperCase(), b, (p) => ((c.font = heavy(p)), (t) => c.measureText(t).width));
  c.font = heavy(px);
  c.fillStyle = color;
  c.textAlign = "left";
  c.textBaseline = "top";
  lines.forEach((t, i) => c.fillText(t, b.x, b.y + i * px * 1.04));
};
const small = (c: Ctx, text: string, b: Box, px: number, color: string) => {
  c.font = body(px);
  c.fillStyle = color;
  c.textAlign = "left";
  c.textBaseline = "top";
  fitText(text, b.w, Math.floor(b.h / (px * 1.25)), (t) => c.measureText(t).width).forEach((t, i) => c.fillText(t, b.x, b.y + i * px * 1.25));
};

const title = (c: Ctx, text: string, color: string) => line(c, text.toUpperCase(), { x: 60, y: 364, w: 940, h: 112 }, color, { slant: true });

/** Background, the strip on top and the address. Only 250 to 1580 is free of Instagram's own buttons. */
const card = (w: Wrap, look: "dark" | "red" | "light") => {
  const { c, done } = canvas("story", SHARP);
  const [back, dot, text] = { dark: [INK, RED, PAPER], red: [RED, INK, "#ffffff"], light: [PAPER, RED, INK] }[look];
  c.fillStyle = back;
  c.fillRect(0, 0, W, H);
  dots(c, W, H, dot);
  const strip = { x: 60, y: 256, w: 440, h: 72 };
  plate(c, strip, look === "dark" ? PAPER : INK);
  line(c, `${w.year} WRAP-UP`, { x: 84, y: 268, w: 380, h: 50 }, look === "dark" ? INK : PAPER, { slant: true });
  line(c, SITE, { x: 60, y: 1512, w: 960, h: 40 }, text);
  return { c, done, text };
};

async function cover(w: Wrap, base: string) {
  const { c, done } = canvas("story", SHARP);
  const images = (await open(w.covers.slice(0, 40), base)).filter((i) => i !== null);
  if (images.length) {
    const [cw, ch, gap] = [206, 309, 14];
    c.save();
    c.translate(W / 2, H / 2);
    c.rotate((-9 * Math.PI) / 180);
    for (let row = 0; row < 8; row++)
      for (let col = 0; col < 7; col++) {
        const img = images[(row * 7 + col) % images.length];
        const x = (col - 3.5) * (cw + gap);
        const y = (row - 4) * (ch + gap) + (col % 2) * 90;
        const k = Math.max(cw / img.naturalWidth, ch / img.naturalHeight);
        c.save();
        c.beginPath();
        c.rect(x, y, cw, ch);
        c.clip();
        c.drawImage(img, x + (cw - img.naturalWidth * k) / 2, y + (ch - img.naturalHeight * k) / 2, img.naturalWidth * k, img.naturalHeight * k);
        c.restore();
      }
    c.restore();
    c.fillStyle = "rgb(10 10 13 / 0.62)";
    c.fillRect(0, 0, W, H);
  } else dots(c, W, H);
  plate(c, { x: 60, y: 620, w: 900, h: 330 }, PAPER, 90);
  line(c, String(w.year), { x: 110, y: 655, w: 740, h: 270 }, INK, { slant: true });
  plate(c, { x: 60, y: 966, w: 800, h: 190 }, RED, 52);
  line(c, "WRAP-UP", { x: 110, y: 990, w: 660, h: 146 }, "#ffffff", { slant: true });
  plate(c, { x: 60, y: 1172, w: 740, h: 84 }, INK, 24);
  small(c, `${w.total} things I played, watched and read`, { x: 92, y: 1192, w: 670, h: 60 }, 36, PAPER);
  plate(c, { x: 60, y: 1490, w: 520, h: 78 }, INK, 22);
  line(c, SITE, { x: 92, y: 1510, w: 430, h: 40 }, PAPER);
  return done();
}

async function numbers(w: Wrap) {
  const { c, done, text } = card(w, "light");
  block(c, "The year in numbers", { x: 60, y: 372, w: 900, h: 210 }, text);
  const h = Math.min(210, 660 / w.counts.length);
  const most = Math.max(...w.counts.map((k) => k.n));
  w.counts.forEach((k, i) => {
    const y = 620 + i * h;
    const size = h * 0.62;
    line(c, String(k.n), { x: 60, y, w: 250, h: size }, RED, { slant: true });
    line(c, k.title.toUpperCase(), { x: 330, y: y + size * 0.1, w: 690, h: size * 0.48 }, text);
    c.fillStyle = "#d9d9e0";
    c.fillRect(330, y + size * 0.72, 690, 14);
    c.fillStyle = RED;
    c.fillRect(330, y + size * 0.72, (690 * k.n) / most, 14);
  });
  plate(c, { x: 60, y: 1320, w: 780, h: 140 }, INK);
  line(c, `${w.total} IN TOTAL`, { x: 100, y: 1346, w: 640, h: 92 }, PAPER, { slant: true });
  return done();
}

async function ones(w: Wrap, base: string) {
  const { c, done, text } = card(w, "dark");
  const images = await open(w.ones.map((o) => o.item), base);
  title(c, w.ones.length > 1 ? "My number ones" : "My number one", text);
  const cols = Math.min(w.ones.length, 2);
  const rows = Math.ceil(w.ones.length / 2);
  const cell = { w: 960 / cols, h: 960 / rows };
  const ch = Math.min(cell.h - 100, 660);
  const cw = ch / 1.5;
  w.ones.forEach((o, i) => {
    const alone = cols === 2 && w.ones.length % 2 === 1 && i === w.ones.length - 1;
    const x = alone ? (W - cw) / 2 : 60 + (i % cols) * cell.w + (cell.w - cw) / 2;
    const y = 520 + Math.floor(i / cols) * cell.h;
    art(c, { x, y, w: cw, h: ch }, o.item, images[i]);
    plate(c, { x: x - 14, y: y + ch - 30, w: cw * 0.94, h: 56 }, RED);
    line(c, o.category.toUpperCase(), { x: x + 6, y: y + ch - 18, w: cw * 0.94 - 54, h: 34 }, "#ffffff", { slant: true });
  });
  return done();
}

async function best(w: Wrap, base: string) {
  const { c, done, text } = card(w, "red");
  const { items, of } = w.best;
  line(c, "S TIER", { x: 60, y: 366, w: 960, h: 210 }, text, { slant: true });
  small(c, `${items.length} of ${of} ranked made it to the top`, { x: 64, y: 592, w: 940, h: 60 }, 42, text);
  const some = items.slice(0, 30);
  const images = await open(some, base);
  mosaic(some.length, { x: 60, y: 680, w: 960, h: 790 }, 16).forEach((b, i) => art(c, b, some[i], images[i], INK));
  return done();
}

async function tiers(w: Wrap, p: PicturePlan, base: string) {
  const { c, done, text } = card(w, "dark");
  title(c, p.title, text);
  await tierRows(c, tierLayout(p.tiers.map((t) => t.items.length), STORY_TIERS).tiers, p, base);
  return done();
}

async function time(w: Wrap, base: string) {
  const { c, done, text } = card(w, "dark");
  const { oldest, fresh, dated } = w.time!;
  const [img] = await open([oldest], base);
  block(c, "The oldest goes back to", { x: 60, y: 372, w: 700, h: 150 }, text);
  line(c, oldest.year, { x: 60, y: 540, w: 960, h: 300 }, RED, { slant: true });
  art(c, { x: 60, y: 870, w: 220, h: 330 }, oldest, img);
  block(c, oldest.title, { x: 310, y: 880, w: 700, h: 180 }, text);
  const part = fresh / dated;
  line(c, `${Math.round(part * 100)}%`, { x: 60, y: 1250, w: 330, h: 150 }, text, { slant: true });
  line(c, `CAME OUT IN ${w.year}`, { x: 420, y: 1290, w: 600, h: 70 }, text);
  c.fillStyle = INK3;
  c.fillRect(60, 1426, 960, 28);
  c.fillStyle = RED;
  c.fillRect(60, 1426, 960 * part, 28);
  return done();
}

async function makers(w: Wrap, base: string) {
  const { c, done, text } = card(w, "light");
  title(c, "I kept coming back to", text);
  const h = 920 / w.makers.length;
  for (const [i, m] of w.makers.entries()) {
    const y = 560 + i * h;
    line(c, m.name.toUpperCase(), { x: 60, y, w: 760, h: 100 }, RED, { slant: true });
    line(c, `×${m.items.length}`, { x: 840, y, w: 180, h: 100 }, text, { align: "right" });
    const some = m.items.slice(0, 12);
    const images = await open(some, base);
    mosaic(some.length, { x: 60, y: y + 124, w: 960, h: h - 160 }, 14).forEach((b, k) => art(c, b, some[k], images[k], INK));
  }
  return done();
}

async function dropped(w: Wrap, base: string) {
  const { c, done, text } = card(w, "dark");
  const n = w.dropped.length;
  // the ones with a verdict are the ones worth reading
  const some = [...w.dropped].sort((a, b) => Number(Boolean(b.comment)) - Number(Boolean(a.comment))).slice(0, 5);
  const images = await open(some, base);
  title(c, `I gave up on ${n}`, text);
  some.forEach((it, i) => {
    const y = 520 + i * 186;
    art(c, { x: 60, y, w: 112, h: 168 }, it, images[i]);
    line(c, it.title.toUpperCase(), { x: 200, y: y + 8, w: 800, h: 46 }, text);
    if (it.comment) small(c, `“${it.comment}”`, { x: 200, y: y + 72, w: 800, h: 92 }, 34, "#b9b9c6");
  });
  if (n > some.length) small(c, `and ${n - some.length} more`, { x: 60, y: 1456, w: 900, h: 46 }, 34, "#b9b9c6");
  return done();
}

async function tops(w: Wrap, base: string) {
  const { c, done, text } = card(w, "dark");
  const images = await open(w.tops.map((t) => t.items[0]), base);
  title(c, "My top fives", text);
  const h = 960 / w.tops.length;
  w.tops.forEach((t, i) => {
    const y = 520 + i * h;
    const ch = Math.min(h - 28, 420);
    const cw = ch / 1.5;
    art(c, { x: 60, y, w: cw, h: ch }, t.items[0], images[i]);
    const x = 60 + cw + 32;
    const step = ch / 6;
    line(c, t.title.toUpperCase(), { x, y, w: 1020 - x, h: Math.min(step * 0.86, 56) }, RED, { slant: true });
    t.items.forEach((it, k) => {
      const px = Math.min(step * 0.72, 44);
      c.font = heavy(px);
      c.fillStyle = text;
      c.textAlign = "left";
      c.textBaseline = "middle";
      const at = y + step * (k + 1.5);
      c.fillText(String(k + 1), x, at);
      c.fillText(fitText(it.title, 1020 - x - px * 1.1, 1, (s) => c.measureText(s).width)[0] ?? "", x + px * 1.1, at);
    });
  });
  return done();
}

/** The pictures of the wrap-up, one at a time so the first is there quickly. */
export async function* drawWrap(w: Wrap, plans: PicturePlan[], base: string): AsyncGenerator<Picture> {
  await fontReady();
  await document.fonts.load(body(40), "“clunky”");
  const list: [boolean, string, string, () => Promise<Blob>][] = [
    [w.total > 0, "cover", "Cover", () => cover(w, base)],
    [w.counts.length > 0, "numbers", "The year in numbers", () => numbers(w)],
    [w.ones.length > 0, "number-ones", "My number ones", () => ones(w, base)],
    [w.best.items.length > 0, "s-tier", "S tier", () => best(w, base)],
    ...plans.map((p): [boolean, string, string, () => Promise<Blob>] => [true, p.slug, `${p.title}, ranked`, () => tiers(w, p, base)]),
    [Boolean(w.time), "years", "Old and new", () => time(w, base)],
    [w.makers.length > 0, "makers", "Who I kept coming back to", () => makers(w, base)],
    [w.dropped.length > 0, "dropped", "What I gave up on", () => dropped(w, base)],
    [w.tops.length > 0, "top-fives", "My top fives", () => tops(w, base)],
  ];
  const shown = list.filter(([has]) => has);
  for (const [i, [, name, title, draw]] of shown.entries()) yield { name: `${w.year}-wrap-up-${String(i + 1).padStart(2, "0")}-${name}.png`, title, blob: await draw() };
}
