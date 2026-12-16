/** Pause-menu tabs, shared by Projects and 2026 Ranked. Without JS every group stays on the page, one under another. */
export function initTabs(address: (id: string) => string = (id) => `#${id}`) {
  const tablist = document.getElementById("tabs");
  const tabs = Array.from(document.querySelectorAll<HTMLAnchorElement>('[role="tab"]'));
  const panels = Array.from(document.querySelectorAll<HTMLElement>("[data-panel]"));
  const bar = document.querySelector<HTMLElement>(".tabs-bar");
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  let current = 0;

  // On phones the tabs are one scrolling row: keep the selected one in view.
  const showTab = (tab: HTMLElement) => {
    if (!tablist || tablist.scrollWidth <= tablist.clientWidth) return;
    const t = tab.getBoundingClientRect();
    const l = tablist.getBoundingClientRect();
    const pad = 16;
    let dx = 0;
    if (t.left < l.left + pad) dx = t.left - l.left - pad;
    else if (t.right > l.right - pad) dx = t.right - l.right + pad;
    if (dx) tablist.scrollBy({ left: dx, behavior: reduce ? "auto" : "smooth" });
  };

  // If the visitor has scrolled past the top of the group, bring its top back under the tabs.
  const scrollToPanel = (panel: HTMLElement) => {
    const barBottom = bar ? bar.getBoundingClientRect().bottom : 0;
    const top = panel.getBoundingClientRect().top;
    if (top >= barBottom) return;
    const header = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--header-h")) || 0;
    // scrolling up brings the header back, so leave room for it as well as the tabs
    const offset = header + (bar?.offsetHeight ?? 0);
    window.scrollTo({ top: window.scrollY + top - offset, behavior: reduce ? "auto" : "smooth" });
  };

  type How = "init" | "tabkey" | "jump" | "hash";
  const select = (i: number, how: How = "jump") => {
    const dir = i > current ? 1 : -1;
    const changed = i !== current;
    current = (i + tabs.length) % tabs.length;
    tabs.forEach((t, k) => {
      const on = k === current;
      t.setAttribute("aria-selected", String(on));
      t.tabIndex = on ? 0 : -1;
    });
    panels.forEach((p, k) => (p.hidden = k !== current));
    const panel = panels[current];
    // Reveal everything inside straight away: the panel itself is the entrance.
    panel.querySelectorAll(".reveal").forEach((el) => el.classList.add("is-in"));
    if (changed && !reduce) {
      panel.animate(
        [
          { opacity: 0, transform: `translateX(${dir * 3}rem) skewX(${dir * -6}deg)`, clipPath: dir > 0 ? "polygon(20% 0, 100% 0, 100% 100%, 0 100%)" : "polygon(0 0, 80% 0, 100% 100%, 0 100%)" },
          { opacity: 1, transform: "none", clipPath: "polygon(0 0, 100% 0, 100% 100%, 0 100%)" },
        ],
        { duration: 420, easing: "cubic-bezier(0.16, 1, 0.3, 1)" }
      );
    }
    if (changed) (window as any).sfx?.tick();
    showTab(tabs[current]);
    if (how === "init") return;
    if (how !== "hash") history.replaceState(null, "", address(panel.id));
    if (!changed) return;
    scrollToPanel(panel);
    // Arrow keys keep focus in the tablist; Q/E and clicks land on the new group's heading.
    if (how === "tabkey") tabs[current].focus();
    else if (how === "jump") panel.querySelector<HTMLElement>(".group__title")?.focus({ preventScroll: true });
  };

  const fromHash = () => {
    const i = panels.findIndex((p) => `#${p.id}` === location.hash);
    if (i >= 0) return i;
    // ?p=slug: open on the tab that holds that card
    const slug = new URLSearchParams(location.search).get("p");
    const j = slug ? panels.findIndex((p) => p.querySelector(`[data-cc-open="${CSS.escape(slug)}"]`)) : -1;
    // otherwise the tab the page came with, or the one already open
    return j < 0 ? Math.max(tabs.findIndex((t) => t.getAttribute("aria-selected") === "true"), 0) : j;
  };
  current = fromHash();
  select(current, "init");

  tabs.forEach((t, i) => {
    t.addEventListener("click", (e) => {
      e.preventDefault();
      select(i, "jump");
    });
    t.addEventListener("keydown", (e) => {
      const map: Record<string, number> = { ArrowRight: current + 1, ArrowLeft: current - 1, Home: 0, End: tabs.length - 1 };
      if (!(e.key in map)) return;
      e.preventDefault();
      select(map[e.key], "tabkey");
    });
  });

  document.addEventListener("keydown", (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey || document.documentElement.dataset.keys === "off") return;
    const t = e.target as HTMLElement;
    if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
    if (tabs.includes(t as HTMLAnchorElement)) return; // the tab's own handler moves focus too
    if (document.querySelector("dialog[open], details.theme[open]")) return;
    const k = e.key.toLowerCase();
    if (k === "q" || e.key === "ArrowLeft") select(current - 1, "jump");
    else if (k === "e" || e.key === "ArrowRight") select(current + 1, "jump");
  });

  window.addEventListener("hashchange", () => select(fromHash(), "hash"));
}
