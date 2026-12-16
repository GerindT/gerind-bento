import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * 2026 Ranked. In dev: the ranking board, its local API and the draft page.
 * In a build: only /media/2026, and only once something has been published.
 */
export default function ranked() {
  let root = "";
  let dev = false;
  const has = (p) => existsSync(join(root, p));
  return {
    name: "ranked",
    hooks: {
      "astro:config:setup": ({ command, config, injectRoute, updateConfig }) => {
        root = fileURLToPath(config.root);
        dev = command === "dev";
        const page = "src/views/media-2026.astro";
        const board = "tools/ranked/board/page.astro";
        if (has(page) && (dev || has("src/data/ranked-2026.json"))) {
          injectRoute({ pattern: "/media/2026", entrypoint: page });
          injectRoute({ pattern: "/media/2026/[category]", entrypoint: "src/views/media-2026-category.astro" });
        }
        if (!dev) return;
        if (has(board)) injectRoute({ pattern: "/ranked-board", entrypoint: board });
        updateConfig({ vite: { server: { watch: { ignored: ["**/.ranked/**"] } } } });
      },
      "astro:server:setup": async ({ server }) => {
        if (!dev) return;
        const [{ createApi }, { loadEnv }] = await Promise.all([import("./api.ts"), import("vite")]);
        const env = loadEnv("development", root, "");
        server.middlewares.use(
          createApi({
            root,
            tmdbToken: env.TMDB_TOKEN || undefined,
            notePath: env.RANKED_NOTE_PATH || join(homedir(), "Documents/Obsidian Vault/Media 2026.md"),
          })
        );
      },
    },
  };
}
