import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseEnv } from "node:util";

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
        const [{ createApi }, { mayRead, homeAddress }] = await Promise.all([import("./api.ts"), import("./lan.ts")]);
        const lan = Boolean(server.config.server.host); // started with --host
        if (lan) {
          const home = root.replace(/\/$/, "");
          server.middlewares.use((req, res, next) => {
            if (/^(::ffff:)?127\.|^::1$/.test(req.socket.remoteAddress ?? "") || mayRead(req.url ?? "/", home)) return next();
            res.writeHead(403).end();
          });
          server.httpServer?.once("listening", async () => {
            const { port } = server.httpServer.address();
            console.log(`\n  On your other computer: http://${(await homeAddress()) ?? "this computer's address"}:${port}/ranked-board\n  Anyone on this Wi-Fi can open it. Press Ctrl+C here when you are done.\n`);
          });
        }
        // public/_redirects does this on the live site
        server.middlewares.use((req, res, next) => (/^\/media\/?(\?|$)/.test(req.url ?? "") ? res.writeHead(302, { location: "/media/2026" }).end() : next()));
        const read = (p) => (has(p) ? parseEnv(readFileSync(join(root, p), "utf8")) : {});
        const env = { ...read(".env"), ...read(".env.local"), ...process.env };
        server.middlewares.use(
          createApi({
            lan,
            root,
            tmdbToken: env.TMDB_TOKEN || undefined,
            notePath: env.RANKED_NOTE_PATH || join(homedir(), "Documents/Obsidian Vault/Media 2026.md"),
          })
        );
      },
    },
  };
}
