import { test } from "node:test";
import assert from "node:assert/strict";
import { isHome, mayRead } from "../../tools/ranked/lan.ts";

test("only addresses of a home network count as home", () => {
  for (const h of ["192.168.1.49:4321", "10.0.0.7", "172.16.0.1:4321", "172.31.255.1"]) assert.ok(isHome(h), h);
  for (const h of [undefined, "", "evil.test", "192.168.1.49.evil.test", "8.8.8.8", "172.32.0.1", "172.15.0.1", "1921168.1.1", "x192.168.1.1", "192.168.1.49:4321@evil.test", "localhost"]) assert.ok(!isHome(h), String(h));
});

test("other computers get the site's files, never private ones or files outside the project", () => {
  const root = "/home/me/site";
  for (const u of ["/", "/rank", "/ranked-board", "/src/style.css", "/@vite/client", "/@fs/home/me/site/src/style.css?v=1", "/node_modules/.vite/deps/solid-js.js", "/__ranked/covers/a.webp", "/ranked-board?x=1"]) assert.ok(mayRead(u, root), u);
  for (const u of ["/.env", "/.env?raw??", "/.env?import&raw", "/%2eenv", "/%252eenv", "/.env.local", "/src/../.env", "/.git/config", "/.ranked/2026/draft.json", "/@fs/etc/passwd", "/@fs/etc/passwd?raw??", "/@fs/home/me/site2/a", "/@fs/home/me/site/../.ssh/id", "/@fs//etc/passwd", "/%E0%A4%A", "/docs/superpowers/x.md", "/src\\..\\.env"]) assert.ok(!mayRead(u, root), u);
});
