/** The parts of the browser that sharing needs; tests pass their own. */
export type Device = {
  canShare?: (d: ShareData) => boolean;
  share?: (d: ShareData) => Promise<void>;
  copy: (text: string) => Promise<void>;
  save: (file: File) => void;
};

const nameOf = (e: unknown) => (e as { name?: string })?.name;
/** The menu was closed, or is already open from the tap before. */
const harmless = (e: unknown) => ["AbortError", "InvalidStateError"].includes(nameOf(e) ?? "");

/** Each returns what to tell the visitor; empty means nothing. */
export async function sharePicture(d: Device, file: File): Promise<string> {
  // the picture alone: with a link beside it some phones leave Instagram Stories out of the menu
  const data = { files: [file] };
  if (d.share && d.canShare?.(data)) {
    try {
      await d.share(data);
      return "";
    } catch (e) {
      if (harmless(e)) return "";
      if (nameOf(e) === "NotAllowedError") return "The picture is ready. Press Share again.";
    }
  }
  d.save(file);
  return "Saving the picture.";
}

export async function shareLink(d: Device, url: string, title: string): Promise<string> {
  try {
    await d.share!({ url, title });
    return "";
  } catch (e) {
    return harmless(e) ? "" : copyLink(d, url);
  }
}

export async function copyLink(d: Device, url: string): Promise<string> {
  try {
    await d.copy(url);
    return "Link copied.";
  } catch {
    return `Copying was blocked. The link is ${url}`;
  }
}

/** Wires every [data-share] and [data-copy] button, also the ones put on the page later. */
export function initShare() {
  const device: Device = {
    canShare: navigator.canShare?.bind(navigator),
    share: navigator.share?.bind(navigator),
    copy: async (t) => navigator.clipboard.writeText(t),
    save: (file) => {
      const a = document.createElement("a");
      a.href = URL.createObjectURL(file);
      a.download = file.name;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
    },
  };
  const root = document.documentElement;
  if (device.share) root.classList.add("can-share");
  if (device.share && device.canShare?.({ files: [new File([""], "a.jpg", { type: "image/jpeg" })] })) root.classList.add("can-share-files");

  const files = new Map<string, Promise<File>>();
  const picture = ({ sharePicture: src = "", name = "2026-ranked.jpg" }: DOMStringMap) => {
    let f = files.get(src);
    if (!f) {
      f = fetch(src).then(async (r) => {
        if (!r.ok) throw new Error(String(r.status));
        const b = await r.blob();
        return new File([b], name, { type: b.type || "image/jpeg" });
      });
      f.catch(() => files.delete(src));
      // one drawn on the page is already here, and would never be let go
      if (!src.startsWith("blob:")) files.set(src, f);
    }
    return f;
  };
  // a share only counts shortly after the tap, so the download starts before it
  const early = (e: Event) => {
    const b = (e.target as Element).closest?.<HTMLElement>("[data-share-picture]");
    if (b) picture(b.dataset).catch(() => {});
  };
  for (const t of ["pointerover", "pointerdown", "focusin"]) document.addEventListener(t, early);

  const working = new Set<Element>();
  document.addEventListener("click", async (e) => {
    const b = (e.target as Element).closest<HTMLButtonElement>("[data-share-picture], [data-share-link], [data-copy]");
    if (!b || working.has(b)) return;
    const say = (text: string) => {
      const out = b.closest("[data-share]")?.querySelector("[role=status]");
      if (out) out.textContent = text;
    };
    say("");
    const { sharePicture: src, shareLink: link, copy, title = "" } = b.dataset;
    const url = new URL(link ?? copy ?? "", location.origin).href;
    working.add(b);
    // only worth saying when it takes a moment
    const slow = src ? setTimeout(() => say("Getting the picture…"), 300) : undefined;
    try {
      if (src) {
        const file = await picture(b.dataset).catch(() => null);
        clearTimeout(slow);
        say("");
        say(file ? await sharePicture(device, file) : "The picture did not load. Check your connection and try again.");
      } else say(await (link ? shareLink(device, url, title) : copyLink(device, url)));
    } finally {
      working.delete(b);
    }
  });
}
