import { access, copyFile, mkdir, readdir, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { publishView } from "../../src/lib/ranked/publish-view.ts";
import type { Draft } from "../../src/lib/ranked/types.ts";

/** Copies what is ready into the tracked folders. Committing and deploying stay separate. */
export async function publish(root: string, d: Draft): Promise<void> {
  const from = join(root, ".ranked/2026/covers");
  const to = join(root, "public/illustrations/ranked/2026");
  const data = join(root, "src/data");
  const { view, files } = publishView(d);

  for (const f of files.values())
    await access(join(from, f.from)).catch(() => {
      throw new Error(`The cover file for "${f.title}" is missing. Pick its cover again, then publish.`);
    });

  await mkdir(to, { recursive: true });
  await mkdir(data, { recursive: true });
  for (const [name, f] of files) await copyFile(join(from, f.from), join(to, name));
  const tmp = join(data, "ranked-2026.json.tmp");
  await writeFile(tmp, `${JSON.stringify(view, null, 1)}\n`);
  await rename(tmp, join(data, "ranked-2026.json"));
  for (const f of await readdir(to)) if (!files.has(f)) await rm(join(to, f));
}
