import { createSocket } from "node:dgram";
import { resolve } from "node:path";

/** For `pnpm dev:lan`: the board on another computer in the same home network. */

/** Numbers only: a name could be pointed here by another website. */
export const isHome = (host: string | undefined) => /^(192\.168|10\.\d{1,3}|172\.(1[6-9]|2\d|3[01]))(\.\d{1,3}){2}(:\d+)?$/.test(host ?? "");

/** The dev server can hand out any project file, so other computers are kept from private ones. */
export function mayRead(url: string, root: string): boolean {
  let path = url.split("?")[0];
  try {
    for (let i = 0; i < 3; i++) path = decodeURIComponent(path);
  } catch {
    return false;
  }
  if (path.includes("..") || path.includes("\\") || /\/(\.env|\.git|\.ranked|docs)(?![a-z0-9])/i.test(path)) return false;
  const fs = path.match(/^\/+@fs(\/.*)?$/);
  return !fs || resolve(fs[1] ?? "/").startsWith(`${root}/`);
}

/** This computer's address in the network it uses now. Nothing is sent. */
export const homeAddress = () =>
  new Promise<string | null>((done) => {
    const s = createSocket("udp4");
    s.on("error", () => (s.close(), done(null)));
    s.connect(53, "1.1.1.1", () => {
      const { address } = s.address();
      s.close();
      done(address);
    });
  });
