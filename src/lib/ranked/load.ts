import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { publishView, type Published } from "./publish-view";

export type Ranked = { view: Published; draft: boolean; leftOut: number; coverBase: string };

// Empty until something has been published.
const published = import.meta.glob<{ default: Published }>("../../data/ranked-2026.json", { eager: true });

/** Dev shows the private draft; a build only ever sees what was published. */
export function loadRanked(): Ranked | null {
  if (import.meta.env.DEV) {
    const file = join(process.cwd(), ".ranked/2026/draft.json");
    if (!existsSync(file)) return null;
    const { view, leftOut } = publishView(JSON.parse(readFileSync(file, "utf8")));
    return { view, draft: true, leftOut: leftOut.length, coverBase: "/__ranked/covers/" };
  }
  const view = Object.values(published)[0]?.default;
  return view ? { view, draft: false, leftOut: 0, coverBase: "/illustrations/ranked/2026/" } : null;
}
