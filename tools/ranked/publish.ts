import { createHash } from "node:crypto";
import { access, copyFile, mkdir, readdir, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { publishView } from "../../src/lib/ranked/publish-view.ts";
import type { Draft } from "../../src/lib/ranked/types.ts";

/** A share picture that was not drawn, or was drawn before the last change. */
export class PicturesMissing extends Error {}

/** The share pictures publishing needs, by name. */
export const picturesNeeded = (d: Draft): string[] => {
  const { pictures } = publishView(d);
  return pictures.length ? [...pictures.flatMap((p) => [`${p.id}-story`, `${p.id}-wide`]), "all-wide"] : [];
};

/** Copies what is ready into the tracked folders. Committing and deploying stay separate. */
export async function publish(root: string, d: Draft, pictures: Map<string, Buffer>): Promise<void> {
  const from = join(root, ".ranked/2026/covers");
  const to = join(root, "public/illustrations/ranked/2026");
  const data = join(root, "src/data");
  const { view, files } = publishView(d);

  for (const f of files.values())
    await access(join(from, f.from)).catch(() => {
      throw new Error(`The cover file for "${f.title}" is missing. Pick its cover again, then publish.`);
    });

  // the name changes with the picture, so nobody is shown an old one from a cache
  const shared = new Map<string, string>();
  for (const name of picturesNeeded(d)) {
    const data = pictures.get(name);
    if (!data) throw new PicturesMissing("The share pictures are missing or out of date. Open Publish again.");
    shared.set(name, `share-${name}-${createHash("sha256").update(data).digest("hex").slice(0, 8)}.jpg`);
  }
  if (shared.size) view.share = shared.get("all-wide");
  for (const c of view.categories) if (c.items.length) c.share = { story: shared.get(`${c.id}-story`)!, wide: shared.get(`${c.id}-wide`)! };
  const keep = new Set([...files.keys(), ...shared.values()]);

  await mkdir(to, { recursive: true });
  await mkdir(data, { recursive: true });
  for (const [name, f] of files) await copyFile(join(from, f.from), join(to, name));
  for (const [name, file] of shared) await writeFile(join(to, file), pictures.get(name)!);
  const tmp = join(data, "ranked-2026.json.tmp");
  await writeFile(tmp, `${JSON.stringify(view, null, 1)}\n`);
  await rename(tmp, join(data, "ranked-2026.json"));
  for (const f of await readdir(to)) if (!keep.has(f)) await rm(join(to, f));
}
