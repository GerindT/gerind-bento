import { createEffect, createMemo, createSignal, For, onCleanup, onMount, Show } from "solid-js";
import { dropped, inRow, inTier, joinable, ranked, unranked, type Op } from "../../../src/lib/ranked/draft.ts";
import type { LeftOut, PicturePlan } from "../../../src/lib/ranked/publish-view.ts";
import { CATEGORIES, ROWS, ROWS_OF, TIERS_OF, type CategoryId, type Draft, type RowLabel, type Tier } from "../../../src/lib/ranked/types.ts";
import type { ImportReport } from "../merge.ts";
import { createClient, type SaveState, type Setup } from "./client.ts";
import { Details } from "./Details.tsx";
import { makePictures, makePosts, type Picture } from "../../../src/lib/ranked/pictures.ts";

type Filter = "all" | "unchecked" | "needs-name" | "missing";
const FILTERS: { id: Filter; label: string }[] = [
  { id: "all", label: "All" },
  { id: "unchecked", label: "Cover not checked" },
  { id: "needs-name", label: "Needs a name" },
  { id: "missing", label: "Not in the note" },
];
const LABELS = { dropped: "Dropped", playing: "Ongoing", replayed: "Replayed" } as const;
const COVERS = "/__ranked/covers/";
const tierKey = (c: CategoryId, k: string) => TIERS_OF[c].find((t) => t === k.toUpperCase());

/** Where a cover can be dropped; null is the pile. */
type Spot = Tier | RowLabel | null;
const isRow = (s: Spot): s is RowLabel => ROWS.includes(s as RowLabel);
const ROW_KEYS: Record<string, RowLabel> = { o: "playing", r: "replayed" };

export function Board() {
  const [draft, setDraft] = createSignal<Draft>();
  const [setup, setSetup] = createSignal<Setup>();
  const [save, setSave] = createSignal<SaveState>();
  const [notice, setNotice] = createSignal("");
  const [tab, setTab] = createSignal<CategoryId>("games");
  const [filter, setFilter] = createSignal<Filter>("all");
  const [search, setSearch] = createSignal("");
  const [open, setOpen] = createSignal<string | null>(null);
  const [drag, setDrag] = createSignal<string | null>(null);
  const [mark, setMark] = createSignal<{ tier: Spot; index: number } | null>(null);
  const [report, setReport] = createSignal<ImportReport | null>(null);
  const [leaving, setLeaving] = createSignal<{ shown: number; leftOut: LeftOut[]; revision: number; pictures: PicturePlan[] } | null>(null);
  const [pictures, setPictures] = createSignal<(Picture & { url: string })[]>();
  const [posts, setPosts] = createSignal<{ title: string; list?: (Picture & { url: string })[] } | null>(null);
  const [publishing, setPublishing] = createSignal(false);
  const [hunt, setHunt] = createSignal<{ done: number; total: number; failed: string[]; running: boolean } | null>(null);

  const client = createClient({ fetch: (...a) => fetch(...a), onDraft: setDraft, onState: setSave });
  const say = (e: unknown) => setNotice(e instanceof Error ? e.message : String(e));
  /** True when the change made sense. */
  const op = (o: Op) => {
    try {
      client.op(o);
      setNotice("");
      return true;
    } catch (e) {
      say(e);
      return false;
    }
  };

  onMount(() => {
    client.start().then(setSetup, say);
    const leave = (e: BeforeUnloadEvent) => client.busy() && e.preventDefault();
    const undoKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.key.toLowerCase() !== "z" || e.shiftKey) return;
      if ((e.target as HTMLElement).closest("input, textarea, select")) return;
      e.preventDefault();
      undo();
    };
    addEventListener("beforeunload", leave);
    addEventListener("keydown", undoKey);
    onCleanup(() => {
      removeEventListener("beforeunload", leave);
      removeEventListener("keydown", undoKey);
    });
  });

  const item = (id: string) => draft()?.items[id];
  const places = createMemo(() => new Map(draft() ? ranked(draft()!, tab()).map((r) => [r.id, r.place]) : []));
  const pile = createMemo(() => {
    const d = draft();
    if (!d) return [];
    const words = search().trim().toLowerCase();
    return unranked(d, tab())
      .filter((i) => (filter() === "all" ? true : filter() === "missing" ? i.missing : filter() === "needs-name" ? i.match === "needs-name" : i.match === "unchecked" || i.match === "none"))
      .filter((i) => !words || `${i.title} ${i.raw} ${i.by}`.toLowerCase().includes(words))
      .sort((a, b) => a.title.localeCompare(b.title))
      .map((i) => i.id);
  });
  const droppedIds = createMemo(() => (draft() ? dropped(draft()!, tab()).map((i) => i.id) : []));
  const rowIds = createMemo(() => Object.fromEntries(ROWS.map((l) => [l, draft() ? inRow(draft()!, tab(), l).map((i) => i.id) : []])) as Record<RowLabel, string[]>);
  const counts = (c: CategoryId) => {
    const d = draft();
    if (!d) return "";
    const done = ranked(d, c).length;
    return `${done}/${done + unranked(d, c).length}`;
  };

  const focus = (id?: string) => id && queueMicrotask(() => document.querySelector<HTMLElement>(`[data-cell="${CSS.escape(id)}"]`)?.focus());

  const place = (id: string, to: Spot, index?: number) => {
    if (isRow(to)) return rowIds()[to].includes(id) || op({ type: "row", id, label: to });
    // from a row, the way back to the pile is losing the label
    if (to === null && ROWS.some((l) => rowIds()[l].includes(id))) return op({ type: "label", id, label: null });
    return op({ type: "place", id, tier: to, index });
  };
  const undo = () => client.save("undo").catch(say);

  const onKey = (e: KeyboardEvent, id: string) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const tier = tierKey(tab(), e.key);
    const at = pile().indexOf(id);
    const next = at >= 0 ? (pile()[at + 1] ?? pile()[at - 1]) : id;
    const row = ROWS_OF[tab()].find((l) => l === ROW_KEYS[e.key.toLowerCase()]);
    if (tier || row || e.key.toLowerCase() === "u") {
      e.preventDefault();
      if (place(id, tier ?? row ?? null)) focus(next);
    } else if (e.key.toLowerCase() === "y") {
      e.preventDefault();
      op({ type: "check", id, checked: item(id)?.match !== "checked" });
      // the filter may just have taken this cover away
      if (at >= 0 && !pile().includes(id)) focus(next);
    } else if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
      const cells = Array.from((e.currentTarget as HTMLElement).closest("[data-row]")!.querySelectorAll<HTMLElement>("[data-cell]"));
      const to = cells[cells.indexOf(e.currentTarget as HTMLElement) + (e.key === "ArrowRight" ? 1 : -1)];
      if (to) {
        e.preventDefault();
        to.focus();
      }
    }
  };

  /** Where a drop would land: before the first cover the pointer is above or left of. The dragged cover does not count. */
  const indexAt = (row: HTMLElement, x: number, y: number) => {
    const cells = Array.from(row.querySelectorAll<HTMLElement>("[data-cell]")).filter((c) => c.dataset.cell !== drag());
    const i = cells.findIndex((c) => {
      const r = c.getBoundingClientRect();
      return y < r.top || (y <= r.bottom && x < r.left + r.width / 2);
    });
    return i < 0 ? cells.length : i;
  };
  const over = (e: DragEvent, tier: Spot) => {
    if (!drag()) return;
    e.preventDefault();
    e.dataTransfer!.dropEffect = "move";
    const index = tier && !isRow(tier) ? indexAt(e.currentTarget as HTMLElement, e.clientX, e.clientY) : 0;
    const m = mark();
    if (m?.tier !== tier || m.index !== index) setMark({ tier, index });
  };
  const drop = (e: DragEvent) => {
    const id = drag();
    const m = mark();
    if (!id || !m) return;
    e.preventDefault();
    stop();
    place(id, m.tier, m.tier ? m.index : undefined);
  };
  const stop = () => {
    setDrag(null);
    setMark(null);
  };
  /** The cover that shows the insertion line on its left, if any. */
  const markedBefore = (tier: Tier, id: string) => {
    const m = mark();
    if (m?.tier !== tier) return false;
    return inTier(draft()!, tab(), tier).filter((x) => x !== drag())[m.index] === id;
  };
  const markedEnd = (tier: Tier) => {
    const m = mark();
    return m?.tier === tier && m.index >= inTier(draft()!, tab(), tier).filter((x) => x !== drag()).length;
  };

  const doImport = async () => {
    try {
      setReport((await client.save<{ report: ImportReport }>("import")).report);
      setNotice("");
    } catch (e) {
      say(e);
    }
  };

  const waiting = createMemo(() => Object.values(draft()?.items ?? {}).filter((i) => i.match === "none"));
  const findCovers = async () => {
    const list = waiting().map((i) => i.id);
    setHunt({ done: 0, total: list.length, failed: [], running: true });
    for (const id of list) {
      if (!hunt()!.running) break;
      const it = item(id);
      let bad = "";
      if (it?.match === "none") {
        try {
          const r = await client.ask<{ found: boolean; ticket?: string; problems: string[] }>("lookup", { id });
          if (r.ticket) await client.save("use", { ticket: r.ticket });
          if (!r.found) bad = [`${it.title}: nothing found`, ...r.problems].join(". ");
          else if (!item(id)?.cover) bad = [`${it.title}: no picture`, ...r.problems].join(". ");
        } catch (e) {
          bad = `${it.title}: ${(e as Error).message}`;
        }
      }
      setHunt((h) => ({ ...h!, done: h!.done + 1, failed: bad ? [...h!.failed, bad] : h!.failed }));
      await new Promise((r) => setTimeout(r, 1000));
    }
    setHunt((h) => ({ ...h!, running: false }));
  };

  /** Counts openings of the Publish dialog, so a drawing that finishes late cannot end up in a newer one. */
  let opening = 0;
  const closePublish = () => {
    opening++;
    setLeaving(null);
  };
  const askPublish = async () => {
    if (hunt()?.running) return say("Covers are still being found. Wait for that or press Stop, then publish.");
    const mine = ++opening;
    try {
      await client.idle();
      const plan = await client.ask<NonNullable<ReturnType<typeof leaving>>>("publish");
      if (mine !== opening) return;
      pictures()?.forEach((p) => URL.revokeObjectURL(p.url));
      setPictures(undefined);
      setLeaving(plan);
      const made = await makePictures(plan.pictures, COVERS);
      if (mine === opening) setPictures(made.map((p) => ({ ...p, url: URL.createObjectURL(p.blob) })));
    } catch (e) {
      if (mine !== opening) return;
      closePublish();
      say(e);
    }
  };
  let drawing = 0;
  const closePosts = () => {
    drawing++;
    posts()?.list?.forEach((p) => URL.revokeObjectURL(p.url));
    setPosts(null);
  };
  const askPosts = async () => {
    const mine = ++drawing;
    const c = CATEGORIES.find((x) => x.id === tab())!;
    setPosts({ title: c.title });
    try {
      await client.idle();
      const plan = (await client.ask<{ pictures: PicturePlan[] }>("publish")).pictures.find((p) => p.id === c.id);
      if (!plan) throw new Error(`Nothing in ${c.title} is both ranked and confirmed yet, so there is nothing to draw.`);
      const made = await makePosts(plan, COVERS);
      if (mine === drawing) setPosts({ title: c.title, list: made.map((p) => ({ ...p, url: URL.createObjectURL(p.blob) })) });
    } catch (e) {
      if (mine !== drawing) return;
      closePosts();
      say(e);
    }
  };
  const doPublish = async () => {
    // kept here: the dialog may be closed while this runs
    const { revision } = leaving()!;
    const list = pictures()!;
    setPublishing(true);
    try {
      for (const p of list) await client.ask(`picture?name=${p.name}&revision=${revision}`, p.blob);
      await client.save("publish");
      closePublish();
      setNotice("Published into the project. It is not online until you commit and deploy.");
    } catch (e) {
      closePublish();
      say(e);
    } finally {
      setPublishing(false);
    }
  };

  const Cell = (p: { id: string; before?: boolean }) => (
    <Show when={item(p.id)}>
      {(it) => (
        <button
          type="button"
          class="cell"
          classList={{ "cell--mark": p.before, "cell--drag": drag() === p.id }}
          data-cell={p.id}
          draggable={it().label !== "dropped"}
          onDragStart={(e) => {
            e.dataTransfer!.setData("text/plain", p.id);
            e.dataTransfer!.effectAllowed = "move";
            setDrag(p.id);
          }}
          onDragEnd={stop}
          onKeyDown={(e) => onKey(e, p.id)}
          onClick={() => setOpen(p.id)}
        >
          <span class="cell__art">
            <Show when={it().cover} fallback={<span class="cell__plate">{it().title}</span>}>
              {(c) => <img src={`/__ranked/covers/${c().small}`} alt="" draggable={false} loading="lazy" />}
            </Show>
            <Show when={(places().get(p.id) ?? 99) <= 10}>
              <b class="cell__place">{places().get(p.id)}</b>
            </Show>
            <Show when={it().match !== "checked"}>
              <span class="cell__flag">{it().match === "needs-name" ? "Name?" : it().match === "none" ? "No match" : "Check"}</span>
            </Show>
          </span>
          <span class="cell__title">
            {it().title}
            <Show when={it().part}> · {it().part}</Show>
          </span>
          <Show when={it().missing || it().suggestion || it().label}>
            <span class="cell__note">{it().missing ? "Not in the note" : it().suggestion ? "Note changed" : LABELS[it().label!]}</span>
          </Show>
        </button>
      )}
    </Show>
  );

  const stateText = () => {
    const s = save();
    if (!s) return "";
    if (s.kind === "saving") return "Saving…";
    if (s.kind === "saved") return `Saved ${s.at.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`;
    if (s.kind === "stale") return "This board was changed in another tab. You are now seeing the newest version, and your last move was not kept.";
    return s.message;
  };
  const trouble = () => save()?.kind === "failed" || save()?.kind === "stale";

  return (
    <Show when={draft()} fallback={<p class="board__wait" role="status">{notice() || "Opening the board…"}</p>}>
      <div class="board">
        <header class="board__bar">
          <div class="board__tabs" role="group" aria-label="Category">
            <For each={CATEGORIES}>
              {(c) => (
                <button type="button" aria-pressed={tab() === c.id} onClick={() => setTab(c.id)}>
                  {c.title} <span>{counts(c.id)}</span>
                </button>
              )}
            </For>
          </div>
          <div class="board__actions">
            <button type="button" onClick={doImport}>Import from Obsidian</button>
            <Show
              when={hunt()?.running}
              fallback={
                <button type="button" disabled={!waiting().length} onClick={findCovers}>
                  Find covers ({waiting().length})
                </button>
              }
            >
              <button type="button" onClick={() => setHunt((h) => ({ ...h!, running: false }))}>
                Stop ({hunt()!.done}/{hunt()!.total})
              </button>
            </Show>
            <button type="button" onClick={undo}>Undo</button>
            <button type="button" onClick={askPosts}>Pictures…</button>
            <button type="button" onClick={askPublish}>Publish…</button>
          </div>
          <p class="board__state" classList={{ "board__state--bad": trouble() }} role="status">{stateText()}</p>
        </header>

        <div class="board__notes">
          <Show when={notice()}>
            <p role="alert">{notice()} <button type="button" onClick={() => setNotice("")}>OK</button></p>
          </Show>
          <Show when={setup() && !setup()!.noteFound}>
            <p>Your media note was not found at <code>{setup()!.notePath}</code>. If it moved, put <code>RANKED_NOTE_PATH=…</code> in the project's .env file and restart the dev server.</p>
          </Show>
          <Show when={setup() && !setup()!.tmdb}>
            <p>No TMDB key, so film posters will be small. Put <code>TMDB_TOKEN=…</code> in the project's .env file and restart the dev server.</p>
          </Show>
          <Show when={hunt() && !hunt()!.running && hunt()!.failed.length > 0}>
            <details open>
              <summary>{hunt()!.failed.length} titles need you</summary>
              <ul><For each={hunt()!.failed}>{(f) => <li>{f}</li>}</For></ul>
              <button type="button" onClick={() => setHunt(null)}>OK</button>
            </details>
          </Show>
        </div>

        <main class="board__main">
          <section class="board__tiers" aria-label="Tiers">
            <For each={TIERS_OF[tab()]}>
              {(t) => (
                <div class="tier" data-tier={t}>
                  <h2 class="tier__letter">{t}</h2>
                  <div class="tier__row" classList={{ "tier__row--end": markedEnd(t), "tier__row--over": mark()?.tier === t }} data-row onDragOver={(e) => over(e, t)} onDrop={drop}>
                    <For each={inTier(draft()!, tab(), t)}>{(id) => <Cell id={id} before={markedBefore(t, id)} />}</For>
                  </div>
                </div>
              )}
            </For>
            <For each={ROWS_OF[tab()]}>
              {(l) => (
                <div class="tier tier--label">
                  <h2 class="tier__letter">{LABELS[l]}</h2>
                  <div class="tier__row" classList={{ "tier__row--over": mark()?.tier === l }} data-row onDragOver={(e) => over(e, l)} onDrop={drop}>
                    <For each={rowIds()[l]}>{(id) => <Cell id={id} />}</For>
                  </div>
                </div>
              )}
            </For>
            <Show when={droppedIds().length}>
              <div class="tier tier--label">
                <h2 class="tier__letter">Dropped</h2>
                <div class="tier__row" data-row><For each={droppedIds()}>{(id) => <Cell id={id} />}</For></div>
              </div>
            </Show>
          </section>

          <section class="board__pile" aria-label="Unranked" onDragOver={(e) => over(e, null)} onDrop={drop}>
            <div class="pile__head">
              <h2>Unranked ({draft() ? unranked(draft()!, tab()).length : 0})</h2>
              <select aria-label="Show" value={filter()} onChange={(e) => setFilter(e.currentTarget.value as Filter)}>
                <For each={FILTERS}>{(f) => <option value={f.id}>{f.label}</option>}</For>
              </select>
              <input type="search" aria-label="Search unranked" placeholder="Search" value={search()} onInput={(e) => setSearch(e.currentTarget.value)} />
            </div>
            <p class="pile__help">Drag a cover into a tier, or select it and press {tab() === "screen" ? "S, A, B, C, D or F" : "S, A, B, C or D"}.{tab() === "games" ? " O puts it in Ongoing, R in Replayed." : tab() === "screen" ? " O puts it in Ongoing." : ""} U puts it back here. Y means the match and cover are right. Enter opens it.</p>
            <div class="pile__grid" data-row>
              <For each={pile()} fallback={<p>{Object.keys(draft()!.items).length ? "Nothing here." : "Press “Import from Obsidian” to start."}</p>}>{(id) => <Cell id={id} />}</For>
            </div>
          </section>
        </main>

        <Show when={open() && item(open()!)}>
          <Details
            item={item(open()!)!}
            others={item(open()!)!.missing ? joinable(draft()!, open()!) : []}
            client={client}
            op={op}
            onClose={() => {
              const id = open()!;
              setOpen(null);
              focus(id);
            }}
          />
        </Show>

        <Modal open={Boolean(report())} title="Imported" onClose={() => setReport(null)}>
          <ul>
            <li>{report()?.added.length} new</li>
            <li>{report()?.missing.length} no longer in the note (kept here, marked “Not in the note”)</li>
            <li>{report()?.returned.length} back in the note</li>
            <li>{report()?.suggested.length} changed in the note (marked “Note changed”, open them to decide)</li>
          </ul>
          <Show when={report()?.merged.length}>
            <p>Listed more than once, kept as one: {report()!.merged.join(", ")}</p>
          </Show>
          <Show when={report()?.skipped.length}>
            <h3>Lines I could not place</h3>
            <ul><For each={report()!.skipped}>{(s) => <li>{s.raw} ({s.reason})</li>}</For></ul>
          </Show>
        </Modal>

        <Modal open={Boolean(posts())} title={`Pictures of ${posts()?.title ?? ""}`} onClose={closePosts}>
          <p>Only ranked titles with a confirmed match are in them. Press a picture to save it.</p>
          <Show when={posts()?.list} fallback={<p role="status">Drawing the pictures…</p>}>
            {(list) => <div class="pics pics--save"><For each={list()}>{(p) => <a href={p.url} download={p.name}><img src={p.url} alt="" /><span>Save “{p.title}”</span></a>}</For></div>}
          </Show>
        </Modal>

        <Modal open={Boolean(leaving())} title="Publish" onClose={closePublish}>
          <p>{leaving()?.shown} items go on the page. {leaving()?.leftOut.length} stay behind.</p>
          <Show when={leaving()?.leftOut.some((l) => l.shiftsPlaces)}>
            <p class="modal__warn">Some of them are in a top 10, so everything below moves up a place: {leaving()!.leftOut.filter((l) => l.shiftsPlaces).map((l) => l.title).join(", ")}.</p>
          </Show>
          <details>
            <summary>What stays behind</summary>
            <ul><For each={leaving()?.leftOut}>{(l) => <li>{l.title}: {l.reason}</li>}</For></ul>
          </details>
          <Show when={leaving()?.pictures.length}>
            <h3>Pictures for sharing</h3>
            <Show when={pictures()} fallback={<p role="status">Drawing the pictures…</p>}>
              <div class="pics"><For each={pictures()}>{(p) => <a href={p.url} target="_blank"><img src={p.url} alt="" />{p.title}</a>}</For></div>
            </Show>
          </Show>
          <p>This writes the files into the project. It does not put them online.</p>
          <button type="button" class="modal__go" disabled={!leaving()?.shown || !pictures() || publishing()} onClick={doPublish}>Publish {leaving()?.shown} items</button>
        </Modal>
      </div>
    </Show>
  );
}

export function Modal(p: { open: boolean; title: string; onClose: () => void; children: any }) {
  let dlg!: HTMLDialogElement;
  createEffect(() => {
    if (p.open && !dlg.open) dlg.showModal();
    else if (!p.open && dlg.open) dlg.close();
  });
  return (
    <dialog ref={dlg} class="modal" aria-label={p.title} onClose={() => p.open && p.onClose()} onClick={(e) => e.target === dlg && p.onClose()}>
      <div class="modal__in">
        <header><h2>{p.title}</h2><button type="button" onClick={() => p.onClose()}>Close</button></header>
        <Show when={p.open}>{p.children}</Show>
      </div>
    </dialog>
  );
}
