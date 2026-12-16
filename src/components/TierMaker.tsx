import { createMemo, createSignal, For, Index, onCleanup, onMount, Show } from "solid-js";
import type { PicturesEvent } from "../lib/ranked/pictures.ts";
import { addCategory, addImages, brandOf, categoryOf, emptyList, MAX_CATEGORIES, MAX_IMAGES, nameFrom, place, plansOf, readCopy, removeCategory, removeImage, rename, renameCategory, setName, setTier, tierName, titleOf, wrapFrom, writeCopy, type Img, type List } from "../lib/tiers/list.ts";
import { fromDataUrl, openStore, shrink, toDataUrl, type Store } from "../lib/tiers/store.ts";
import { slugify } from "../lib/slug.ts";

const newId = () => Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) => b.toString(16).padStart(2, "0")).join("");
const fresh = () => emptyList(String(new Date().getFullYear()), newId());
const isFiles = (e: DragEvent) => Boolean(e.dataTransfer?.types.includes("Files"));

export default function TierMaker() {
  const [list, setList] = createSignal<List>(fresh());
  const [ready, setReady] = createSignal(false);
  const [tab, setTab] = createSignal("");
  const [picked, setPicked] = createSignal<string | null>(null);
  const [drag, setDrag] = createSignal<string | null>(null);
  const [mark, setMark] = createSignal<{ tier: number | null; index: number } | null>(null);
  const [files, setFiles] = createSignal(false);
  const [notice, setNotice] = createSignal("");
  const [past, setPast] = createSignal<List[]>([]);
  const blobs = new Map<string, Blob>();
  const urls = new Map<string, string>();
  let store: Store | undefined;
  let chooser!: HTMLInputElement;
  let copyChooser!: HTMLInputElement;

  const now = createMemo(() => list().categories.find((c) => c.id === tab()) ?? list().categories[0]);
  const categoryIds = createMemo(() => list().categories.map((c) => c.id), [], { equals: (a, b) => a.join() === b.join() });
  const places = createMemo(() => new Map(now().tiers.flat().map((id, i) => [id, i + 1])));
  const empty = () => !Object.keys(list().images).length;
  const rankedAny = () => list().categories.some((c) => c.tiers.flat().length);

  const keep = (id: string, blob: Blob) => {
    blobs.set(id, blob);
    urls.set(id, URL.createObjectURL(blob));
  };
  const persist = (l: List, pictures?: [string, Blob][]) =>
    store?.save(l, pictures).catch((e) => setNotice(e?.name === "QuotaExceededError" ? "This browser is out of space, so the last change was not saved. Save a backup to keep your list." : "The last change could not be saved in this browser. Save a backup to keep your list."));

  // typing in one field is one step to undo, not one for each letter
  let typing = "";
  const commit = (next: List, field = "", pictures?: [string, Blob][]) => {
    if (next === list()) return;
    if (!field || field !== typing) setPast((p) => [...p.slice(-49), list()]);
    typing = field;
    setList(next);
    if (picked() && !next.images[picked()!]) setPicked(null);
    persist(next, pictures);
  };
  const undo = () => {
    const last = past().at(-1);
    if (!last) return;
    setPast((p) => p.slice(0, -1));
    typing = "";
    setList(last);
    if (picked() && !last.images[picked()!]) setPicked(null);
    persist(last);
  };

  const load = async (first: boolean) => {
    const [saved, pictures] = [await store!.list(), await store!.pictures()];
    if (!saved) return;
    for (const [id, blob] of pictures) if (saved.images[id] && !urls.has(id)) keep(id, blob);
    // pictures stay after they are removed, so that can be undone; the next visit clears them
    const unused = [...pictures.keys()].filter((id) => !saved.images[id]);
    if (first && unused.length) store!.drop(unused).catch(() => {});
    if (JSON.stringify(saved) !== JSON.stringify(list())) {
      setPast([]);
      setPicked(null);
      setList(saved);
    }
  };

  onMount(async () => {
    try {
      store = await openStore();
      await load(true);
    } catch {
      store = undefined;
      setNotice("This browser does not let the page save anything, perhaps because the window is private. Save a backup before you leave.");
    }
    setReady(true);

    // the list may have changed in another tab
    const back = () => document.visibilityState === "visible" && store && load(false).catch(() => {});
    const paste = (e: ClipboardEvent) => {
      const got = [...(e.clipboardData?.files ?? [])];
      if (!got.length) return;
      e.preventDefault();
      add(got);
    };
    const keys = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest?.("input, textarea, dialog")) return;
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === "z") {
        e.preventDefault();
        undo();
      } else if (e.key === "Escape") setPicked(null);
    };
    document.addEventListener("visibilitychange", back);
    document.addEventListener("paste", paste);
    document.addEventListener("keydown", keys);
    onCleanup(() => {
      document.removeEventListener("visibilitychange", back);
      document.removeEventListener("paste", paste);
      document.removeEventListener("keydown", keys);
    });
  });

  const [adding, setAdding] = createSignal("");
  const add = async (chosen: File[]) => {
    if (adding()) return;
    const to = now().id;
    const room = MAX_IMAGES - Object.keys(list().images).length;
    const made: [Img, Blob][] = [];
    const bad: string[] = [];
    const take = chosen.slice(0, room);
    for (const [i, f] of take.entries()) {
      setAdding(`Adding ${i + 1} of ${take.length}…`);
      try {
        const { blob, w, h } = await shrink(f);
        made.push([{ id: newId(), name: nameFrom(f.name), w, h }, blob]);
      } catch {
        bad.push(f.name);
      }
    }
    setAdding("");
    for (const [i, blob] of made) keep(i.id, blob);
    if (made.length) {
      commit(addImages(list(), to, made.map(([i]) => i)), "", made.map(([i, b]) => [i.id, b]));
      navigator.storage?.persist?.().catch(() => {});
    }
    const say = [];
    if (bad.length) say.push(`Could not be opened as a picture: ${bad.slice(0, 5).join(", ")}${bad.length > 5 ? ` and ${bad.length - 5} more` : ""}.`);
    if (chosen.length > room) say.push(`A list holds ${MAX_IMAGES} pictures, so ${chosen.length - room} were left out.`);
    setNotice(say.join(" "));
  };

  const focus = (id?: string | null) => id && queueMicrotask(() => document.querySelector<HTMLElement>(`[data-cell="${id}"]`)?.focus());
  /** Places the picture and picks the next one that waits, so a whole pile goes quickly. */
  const send = (id: string, tier: number | null) => {
    const pile = now().pile;
    const at = pile.indexOf(id);
    const next = at >= 0 && tier !== null ? (pile[at + 1] ?? pile[at - 1] ?? null) : id;
    commit(place(list(), id, tier));
    setPicked(next);
    return next;
  };
  const move = (id: string, by: number) => {
    const tier = now().tiers.findIndex((t) => t.includes(id));
    if (tier < 0) return;
    const to = now().tiers[tier].indexOf(id) + by;
    if (to >= 0 && to < now().tiers[tier].length) commit(place(list(), id, tier, to));
  };
  const onKey = (e: KeyboardEvent, id: string) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (/^[0-5]$/.test(e.key)) {
      e.preventDefault();
      focus(send(id, e.key === "0" ? null : Number(e.key) - 1));
    } else if (e.key === "Delete") {
      e.preventDefault();
      commit(removeImage(list(), id));
    } else if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
      const by = e.key === "ArrowRight" ? 1 : -1;
      e.preventDefault();
      if (e.shiftKey) {
        move(id, by);
        return void focus(id);
      }
      const cells = [...(e.currentTarget as HTMLElement).closest("[data-row]")!.querySelectorAll<HTMLElement>("[data-cell]")];
      cells[cells.indexOf(e.currentTarget as HTMLElement) + by]?.focus();
    }
  };

  /** Where a drop would land; the dragged picture does not count. */
  const indexAt = (row: HTMLElement, x: number, y: number) => {
    const cells = [...row.querySelectorAll<HTMLElement>("[data-cell]")].filter((c) => c.dataset.cell !== drag());
    const i = cells.findIndex((c) => {
      const r = c.getBoundingClientRect();
      return y < r.top || (y <= r.bottom && x < r.left + r.width / 2);
    });
    return i < 0 ? cells.length : i;
  };
  const over = (e: DragEvent, tier: number | null) => {
    if (!drag()) return;
    e.preventDefault();
    e.dataTransfer!.dropEffect = "move";
    const index = indexAt(e.currentTarget as HTMLElement, e.clientX, e.clientY);
    const m = mark();
    if (m?.tier !== tier || m.index !== index) setMark({ tier, index });
  };
  const drop = (e: DragEvent) => {
    const [id, m] = [drag(), mark()];
    if (!id || !m) return;
    e.preventDefault();
    stop();
    commit(place(list(), id, m.tier, m.index));
  };
  const stop = () => {
    setDrag(null);
    setMark(null);
  };
  const rowOf = (tier: number | null) => (tier === null ? now().pile : now().tiers[tier]);
  const others = (tier: number | null) => rowOf(tier).filter((x) => x !== drag());
  const markedEnd = (tier: number | null) => mark()?.tier === tier && mark()!.index >= others(tier).length;

  const coverOf = (id: string) => urls.get(id);
  const openPictures = (detail: PicturesEvent) => document.dispatchEvent(new CustomEvent("pictures", { detail }));
  const pictures = () => {
    const plan = plansOf(list(), coverOf).find((p) => p.id === now().id);
    if (!plan) return setNotice("Put at least one picture in a tier first.");
    const brand = brandOf(list());
    openPictures({
      title: plan.title,
      async *make() {
        yield* await (await import("../lib/ranked/pictures.ts")).makePosts(plan, "", brand);
      },
    });
  };
  const wrapUp = () => {
    const [plans, wrap, brand] = [plansOf(list(), coverOf), wrapFrom(list(), coverOf), brandOf(list())];
    if (!plans.length) return setNotice("Put at least one picture in a tier first.");
    openPictures({
      title: `${brand.name} wrap-up`,
      async *make() {
        yield* (await import("../lib/ranked/wrap-pictures.ts")).drawWrap(wrap, plans, "", brand);
      },
    });
  };

  const saveCopy = async () => {
    const l = list();
    const data: Record<string, string> = {};
    for (const id of Object.keys(l.images)) data[id] = await toDataUrl(blobs.get(id)!);
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([writeCopy(l, data)], { type: "application/json" }));
    a.download = `${slugify(l.name) || "my"}-ranking-backup.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
  };
  const openCopy = async (f?: File) => {
    if (!f) return;
    const got = readCopy(await f.text());
    if (!got) return setNotice("That file is not a backup from this page.");
    const pictures = Object.entries(got.files).map(([id, u]): [string, Blob] => [id, fromDataUrl(u)]);
    for (const [id, blob] of pictures) keep(id, blob);
    commit(got.list, "", pictures);
    setNotice("Your backup is back, so you can go on ranking. Undo returns to what was here before.");
  };
  const startOver = () => {
    if (confirm("Remove every picture and category from this list?")) commit(fresh());
  };

  const Cell = (p: { id: string; tier: number | null }) => (
    <Show when={list().images[p.id]}>
      {(it) => (
        <button
          type="button"
          class="maker__cell"
          classList={{ "is-picked": picked() === p.id, "is-dragged": drag() === p.id, "is-marked": mark()?.tier === p.tier && others(p.tier)[mark()!.index] === p.id }}
          data-cell={p.id}
          aria-pressed={picked() === p.id}
          draggable={true}
          onDragStart={(e) => {
            e.dataTransfer!.setData("text/plain", it().name);
            e.dataTransfer!.effectAllowed = "move";
            setDrag(p.id);
          }}
          onDragEnd={stop}
          onKeyDown={(e) => onKey(e, p.id)}
          onClick={() => setPicked(picked() === p.id ? null : p.id)}
        >
          <img src={urls.get(p.id)} alt={it().name} draggable={false} />
          <Show when={(places().get(p.id) ?? 99) <= 10}>
            <b class="maker__place">{places().get(p.id)}</b>
          </Show>
        </button>
      )}
    </Show>
  );

  return (
    <div
      class="maker"
      classList={{ "maker--files": files() }}
      data-ready={ready() ? "" : undefined}
      onDragOver={(e) => {
        if (!isFiles(e)) return;
        e.preventDefault();
        setFiles(true);
      }}
      onDragLeave={(e) => !(e.currentTarget as HTMLElement).contains(e.relatedTarget as Node) && setFiles(false)}
      onDrop={(e) => {
        if (!isFiles(e)) return;
        e.preventDefault();
        setFiles(false);
        add([...e.dataTransfer!.files]);
      }}
    >
      <div class="maker__names">
        <label class="maker__field">
          <span>Name</span>
          <input type="text" maxLength={24} placeholder="2026" value={list().name} onInput={(e) => commit(setName(list(), e.currentTarget.value), "name")} />
        </label>
        <label class="maker__field">
          <span>This category</span>
          <input type="text" maxLength={24} placeholder="Games, albums, pizzas…" value={now().title} onInput={(e) => commit(renameCategory(list(), now().id, e.currentTarget.value), `title ${now().id}`)} />
        </label>
      </div>

      <div class="maker__tabs" role="group" aria-label="Categories">
        <For each={categoryIds()}>
          {(id) => {
            const c = () => list().categories.find((k) => k.id === id);
            return (
              <button
                type="button"
                aria-pressed={now().id === id}
                onClick={() => {
                  setTab(id);
                  setPicked(null);
                }}
              >
                {c() ? titleOf(c()!) : ""} <span>{c()?.tiers.flat().length}</span>
              </button>
            );
          }}
        </For>
        <Show when={list().categories.length < MAX_CATEGORIES}>
          <button
            type="button"
            class="maker__more"
            onClick={() => {
              const id = newId();
              commit(addCategory(list(), id, ""));
              setTab(id);
              setPicked(null);
            }}
          >
            + Category
          </button>
        </Show>
      </div>

      <p class="maker__say" role="status">{adding() || notice()}</p>

      <div class="maker__main">
      <div class="maker__tiers">
        <Index each={list().tiers}>
          {(label, at) => (
            <div class="maker__tier" data-at={at}>
              <input
                class="maker__letter"
                type="text"
                maxLength={10}
                aria-label={`Name of tier ${at + 1}`}
                value={label()}
                style={{ "--len": Math.max(1, label().length) }}
                onInput={(e) => commit(setTier(list(), at, e.currentTarget.value), `tier ${at}`)}
                onBlur={() => !label().trim() && commit(setTier(list(), at, tierName(list(), at)), `tier ${at}`)}
              />
              <div class="maker__row" classList={{ "is-over": mark()?.tier === at, "is-end": markedEnd(at) }} data-row onDragOver={(e) => over(e, at)} onDrop={drop}>
                <For each={now().tiers[at]}>{(id) => <Cell id={id} tier={at} />}</For>
              </div>
            </div>
          )}
        </Index>
      </div>

      <section class="maker__pile" aria-label="Not ranked yet">
        <div class="maker__pilehead">
          <button type="button" class="btn btn--primary" disabled={!ready() || Boolean(adding())} onClick={() => chooser.click()}>Add pictures</button>
          <p>{empty() ? "Choose them, drop them here or paste them." : "Drag a picture into a tier, or pick it and choose one."}</p>
        </div>
        <div class="maker__row" classList={{ "is-over": mark()?.tier === null, "is-end": Boolean(mark()) && markedEnd(null) }} data-row onDragOver={(e) => over(e, null)} onDrop={drop}>
          <For each={now().pile}>{(id) => <Cell id={id} tier={null} />}</For>
        </div>
      </section>

      </div>

      <div class="maker__foot">
        <button type="button" class="btn btn--primary" disabled={!rankedAny()} onClick={wrapUp}>Make the wrap-up</button>
        <button type="button" class="btn btn--paper" disabled={!now().tiers.flat().length} onClick={pictures}>Pictures of this category</button>
        <div class="maker__small">
          <button type="button" class="textlink" disabled={!past().length} onClick={undo}>Undo</button>
          <button type="button" class="textlink" disabled={empty()} onClick={saveCopy}>Save a backup</button>
          <button type="button" class="textlink" disabled={!ready()} onClick={() => copyChooser.click()}>Restore a backup</button>
          <Show when={list().categories.length > 1}>
            <button type="button" class="textlink" onClick={() => commit(removeCategory(list(), now().id))}>Remove this category</button>
          </Show>
          <button type="button" class="textlink" disabled={empty() && list().categories.length < 2} onClick={startOver}>Start over</button>
        </div>
        <p class="maker__hint">A backup is one file with your pictures and tiers. Restore it here or on another device to go on where you left off.</p>
      </div>

      <Show when={picked() && categoryOf(list(), picked()!)?.id === now().id && list().images[picked()!]}>
        {(it) => (
          <div class="maker__picked" role="group" aria-label={`Place ${it().name}`}>
            <img src={urls.get(it().id)} alt="" />
            <input type="text" maxLength={80} aria-label="Name of this picture" value={it().name} onInput={(e) => commit(rename(list(), it().id, e.currentTarget.value), `name ${it().id}`)} />
            <div class="maker__to">
              <Index each={list().tiers}>{(_, at) => <button type="button" data-at={at} aria-pressed={now().tiers[at].includes(it().id)} onClick={() => send(it().id, at)}>{tierName(list(), at)}</button>}</Index>
            </div>
            <div class="maker__do">
              <button type="button" aria-label="Move earlier" disabled={now().pile.includes(it().id)} onClick={() => move(it().id, -1)}>←</button>
              <button type="button" aria-label="Move later" disabled={now().pile.includes(it().id)} onClick={() => move(it().id, 1)}>→</button>
              <button type="button" disabled={now().pile.includes(it().id)} onClick={() => send(it().id, null)}>Unrank</button>
              <button type="button" onClick={() => commit(removeImage(list(), it().id))}>Remove</button>
              <button type="button" onClick={() => setPicked(null)}>Done</button>
            </div>
          </div>
        )}
      </Show>

      <input ref={chooser} type="file" accept="image/*" multiple hidden onChange={(e) => { add([...e.currentTarget.files!]); e.currentTarget.value = ""; }} />
      <input ref={copyChooser} type="file" accept=".json,application/json" hidden onChange={(e) => { openCopy(e.currentTarget.files![0]); e.currentTarget.value = ""; }} />
    </div>
  );
}
