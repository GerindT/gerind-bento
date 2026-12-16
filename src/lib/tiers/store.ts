import { isList, type List } from "./list.ts";

/** The visitor's list and pictures, kept in their own browser (IndexedDB, since pictures do not fit in localStorage). */
const wait = <T>(r: IDBRequest<T>) => new Promise<T>((ok, no) => ((r.onsuccess = () => ok(r.result)), (r.onerror = () => no(r.error))));
const finished = (t: IDBTransaction) => new Promise<void>((ok, no) => ((t.oncomplete = () => ok()), (t.onabort = t.onerror = () => no(t.error))));

export async function openStore() {
  const request = indexedDB.open("tier-list", 1);
  request.onupgradeneeded = () => {
    request.result.createObjectStore("pictures");
    request.result.createObjectStore("list");
  };
  const db = await wait(request);
  const write = async (f: (pictures: IDBObjectStore, list: IDBObjectStore) => void) => {
    const t = db.transaction(["pictures", "list"], "readwrite");
    f(t.objectStore("pictures"), t.objectStore("list"));
    await finished(t);
  };
  return {
    async list(): Promise<List | null> {
      const v = await wait(db.transaction("list").objectStore("list").get("mine"));
      return isList(v) ? v : null;
    },
    async pictures(): Promise<Map<string, Blob>> {
      const s = db.transaction("pictures").objectStore("pictures");
      const [keys, blobs] = await Promise.all([wait(s.getAllKeys()), wait(s.getAll())]);
      return new Map(keys.map((k, i) => [String(k), blobs[i] as Blob]));
    },
    /** The list and any new pictures together, so neither is ever saved without the other. */
    save: (list: List, pictures: [string, Blob][] = []) =>
      write((p, l) => {
        for (const [id, blob] of pictures) p.put(blob, id);
        l.put(list, "mine");
      }),
    drop: (ids: string[]) => write((p) => ids.forEach((id) => p.delete(id))),
  };
}
export type Store = Awaited<ReturnType<typeof openStore>>;

const toBlob = (c: HTMLCanvasElement, type: string) => new Promise<Blob>((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error("The browser could not read this picture"))), type, 0.9));

/** A smaller copy of a picture, as sharp as the drawings ever need. Throws when the browser cannot open the file. */
export async function shrink(file: Blob): Promise<{ blob: Blob; w: number; h: number }> {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const k = Math.min(1, 900 / img.naturalWidth, 1350 / img.naturalHeight);
    const [w, h] = [Math.round(img.naturalWidth * k), Math.round(img.naturalHeight * k)];
    if (!w || !h) throw new Error("This picture has no size");
    const c = document.createElement("canvas");
    c.width = w;
    c.height = h;
    const g = c.getContext("2d")!;
    g.imageSmoothingQuality = "high";
    g.drawImage(img, 0, 0, w, h);
    let blob = await toBlob(c, "image/webp");
    // Safari cannot write WebP and gives a large PNG; only see-through pictures need that
    if (blob.type !== "image/webp" && g.getImageData(0, 0, w, h).data.every((v, i) => i % 4 !== 3 || v === 255)) blob = await toBlob(c, "image/jpeg");
    c.width = c.height = 0;
    return { blob, w, h };
  } finally {
    URL.revokeObjectURL(url);
  }
}

export const toDataUrl = (b: Blob) =>
  new Promise<string>((ok, no) => {
    const r = new FileReader();
    r.onload = () => ok(r.result as string);
    r.onerror = () => no(r.error);
    r.readAsDataURL(b);
  });
/** Not fetch(): a site rule against data addresses would stop it. */
export const fromDataUrl = (u: string) => {
  const [head, body] = u.split(",");
  return new Blob([Uint8Array.from(atob(body), (c) => c.charCodeAt(0))], { type: head.slice(5, head.indexOf(";")) });
};
