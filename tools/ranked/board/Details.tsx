import { createEffect, createSignal, For, Show } from "solid-js";
import type { Op } from "../../../src/lib/ranked/draft.ts";
import { ROWS_OF, type Item, type Kind, type Label, type RowLabel } from "../../../src/lib/ranked/types.ts";
import type { Candidate } from "../sources.ts";
import { Modal } from "./Board.tsx";
import { keepTyped, type Client } from "./client.ts";

const SOURCES: Record<Candidate["source"], string> = { steam: "Steam", tmdb: "TMDB", tvmaze: "TVmaze", openlibrary: "Open Library", anilist: "AniList", mangadex: "MangaDex", wikipedia: "Wikipedia" };
const NOTE_LABELS: Record<Label, string> = { dropped: "Dropped", playing: "Ongoing", replayed: "Replayed" };

/** Follows the saved text, but never replaces words he is typing. */
const follow = (el: HTMLInputElement | HTMLTextAreaElement, saved: () => string) => {
  let before = "";
  createEffect(() => {
    const now = saved();
    const next = keepTyped(el.value, before, now);
    if (next !== el.value) el.value = next;
    before = now;
  });
};

export function Details(p: { item: Item; others: Item[]; client: Client; op: (o: Op) => boolean; onClose: () => void }) {
  const [found, setFound] = createSignal<Candidate[]>();
  const [words, setWords] = createSignal("");
  const [url, setUrl] = createSignal("");
  const [joinTo, setJoinTo] = createSignal("");
  const [message, setMessage] = createSignal("");
  const [busy, setBusy] = createSignal(false);

  const work = async (f: () => Promise<void>) => {
    setBusy(true);
    setMessage("");
    try {
      await f();
    } catch (e) {
      setMessage((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const look = () =>
    work(async () => {
      const r = await p.client.ask<{ candidates: Candidate[]; problems: string[] }>("candidates", { id: p.item.id, text: words() || undefined });
      setFound(r.candidates);
      setMessage([...(r.candidates.length ? [] : ["Nothing found. Try other words, or paste a picture address."]), ...r.problems].join(". "));
    });
  const use = (prepare: () => Promise<{ ticket: string }>) =>
    work(async () => {
      const { ticket } = await prepare();
      await p.client.save("use", { ticket });
      setFound(undefined);
      setUrl("");
    });
  const file = (f?: File) => f && use(() => p.client.ask(`cover-file?id=${encodeURIComponent(p.item.id)}`, f));

  const edit = (key: "title" | "part" | "by" | "year" | "link" | "comment", value: string) => value !== (p.item[key] ?? "") && p.op({ type: "edit", id: p.item.id, fields: { [key]: value } });
  /** Trims on leaving the field. */
  const settle = (key: Parameters<typeof edit>[0], el: HTMLInputElement | HTMLTextAreaElement) => {
    el.value = el.value.trim();
    edit(key, el.value);
  };
  const Field = (f: { key: "title" | "part" | "by" | "year" | "link"; label: string }) => (
    <label>
      {f.label}
      <input ref={(el) => follow(el, () => p.item[f.key] ?? "")} onChange={(e) => settle(f.key, e.currentTarget)} />
    </label>
  );
  const suggested = () => {
    const s = p.item.suggestion!;
    return [
      s.label !== undefined && (s.label ? `it is now under ${NOTE_LABELS[s.label]}` : "it is no longer under a label"),
      s.seriesStatus && `the series is now ${s.seriesStatus}`,
      s.comment && `the comment is now “${s.comment}”`,
    ]
      .filter(Boolean)
      .join(", and ");
  };

  return (
    <Modal open title={p.item.title || "No title"} onClose={p.onClose}>
      <div
        class="details"
        onDragOver={(e) => e.dataTransfer?.types.includes("Files") && e.preventDefault()}
        onDrop={(e) => {
          if (!e.dataTransfer?.files.length) return;
          e.preventDefault();
          file(e.dataTransfer.files[0]);
        }}
      >
        <div class="details__cover">
          <Show when={p.item.cover} fallback={<p>No cover yet</p>}>{(c) => <img src={`/__ranked/covers/${c().large}`} alt={`Cover of ${p.item.title}`} />}</Show>
          <button type="button" class="details__ok" aria-pressed={p.item.match === "checked"} onClick={() => p.op({ type: "check", id: p.item.id, checked: p.item.match !== "checked" })}>
            {p.item.match === "checked" ? "✓ Match and cover are right" : "Match and cover are right"}
          </button>
          <Show when={!p.item.byHand}><p>In your note: “{p.item.raw}”</p></Show>
        </div>

        <div class="details__form">
          <Show when={p.item.suggestion}>
            <div class="details__ask">
              <p>Your note changed: {suggested()}. Use that here too?</p>
              <button type="button" onClick={() => p.op({ type: "suggestion", id: p.item.id, accept: true })}>Yes</button>
              <button type="button" onClick={() => p.op({ type: "suggestion", id: p.item.id, accept: false })}>No, keep it as it is</button>
            </div>
          </Show>
          <Show when={p.item.missing}>
            <div class="details__ask">
              <p>This is no longer in your note. Did you fix its spelling? Then pick the new line and everything here moves to it.</p>
              <select aria-label="New line" value={joinTo()} onChange={(e) => setJoinTo(e.currentTarget.value)}>
                <option value="">Pick a line…</option>
                <For each={p.others}>{(i) => <option value={i.id}>{i.raw}</option>}</For>
              </select>
              <button type="button" disabled={!joinTo()} onClick={() => p.op({ type: "join", missingId: p.item.id, newId: joinTo() })}>It is this one</button>
              <button type="button" onClick={() => p.op({ type: "remove", id: p.item.id }) && p.onClose()}>Remove it here too</button>
            </div>
          </Show>

          <Show when={p.item.byHand}>
            <div class="details__ask">
              <p>This was added on the board and is not in your note.</p>
              <button type="button" onClick={() => p.op({ type: "remove", id: p.item.id }) && p.onClose()}>Remove it</button>
            </div>
          </Show>

          <Field key="title" label="Title" />
          <div class="details__pair"><Field key="part" label="Season or part" /><Field key="year" label="Year" /></div>
          <Field key="by" label="Creator" />
          <Field key="link" label="Link" />
          <div class="details__pair">
            <Show when={p.item.category === "screen"}>
              <label>
                Type
                <select value={p.item.kind ?? ""} onChange={(e) => p.op({ type: "edit", id: p.item.id, fields: { kind: e.currentTarget.value as Kind } })}>
                  <option value="" disabled>Not set</option>
                  <option value="film">Film</option>
                  <option value="show">Show</option>
                </select>
              </label>
            </Show>
            <Show when={ROWS_OF[p.item.category].length}>
              <label>
                Label
                <select value={p.item.label ?? ""} onChange={(e) => p.op({ type: "label", id: p.item.id, label: (e.currentTarget.value || null) as Label | null })}>
                  <option value="">None</option>
                  <For each={Object.entries(NOTE_LABELS).filter(([id]) => p.item.category === "games" || ROWS_OF[p.item.category].includes(id as RowLabel))}>{([id, name]) => <option value={id}>{name}</option>}</For>
                </select>
              </label>
            </Show>
          </div>
          <label>
            Your comment (shown on the page)
            <textarea rows="2" ref={(el) => follow(el, () => p.item.comment)} onChange={(e) => settle("comment", e.currentTarget)} />
          </label>

          <h3>Another match or cover</h3>
          <form class="details__line" onSubmit={(e) => (e.preventDefault(), look())}>
            <input aria-label="Search words" placeholder={p.item.title} value={words()} onInput={(e) => setWords(e.currentTarget.value)} />
            <button disabled={busy()}>Search</button>
          </form>
          <form class="details__line" onSubmit={(e) => (e.preventDefault(), use(() => p.client.ask("cover", { id: p.item.id, url: url().trim() })))}>
            <input aria-label="Picture address" placeholder="Paste a picture address" value={url()} onInput={(e) => setUrl(e.currentTarget.value)} />
            <button disabled={busy() || !url().trim()}>Use picture</button>
          </form>
          <label>
            Or choose a picture file (you can also drop one here)
            <input type="file" accept="image/*" disabled={busy()} onChange={(e) => file(e.currentTarget.files?.[0])} />
          </label>
          <p class="details__message" role="status">{busy() ? "Working…" : message()}</p>
          <div class="details__found">
            <For each={found()}>
              {(c) => (
                <button type="button" class="cell" disabled={busy()} onClick={() => use(() => p.client.ask("cover", { id: p.item.id, candidate: c }))}>
                  <span class="cell__art"><Show when={c.coverUrl} fallback={<span class="cell__plate">No picture</span>}><img src={c.coverUrl!} alt="" referrerpolicy="no-referrer" onError={(e) => e.currentTarget.replaceWith("Picture did not load")} /></Show></span>
                  <span class="cell__title">{c.title}</span>
                  <span class="cell__note">{[c.year, c.by, SOURCES[c.source]].filter(Boolean).join(" · ")}</span>
                </button>
              )}
            </For>
          </div>
        </div>
      </div>
    </Modal>
  );
}
