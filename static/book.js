// Client-side glue: math, diff folding, and widget mounting.

// ---- math (KaTeX, loaded with `defer` before this module runs)
for (const el of document.querySelectorAll(".math")) {
  if (!window.katex) break;
  try {
    window.katex.render(el.textContent, el, {
      displayMode: el.tagName === "DIV",
      throwOnError: false,
    });
  } catch (e) {
    console.warn("katex:", e);
  }
}

// ---- diffs: click "⋯ N unchanged lines" to reveal, or "expand all"
document.addEventListener("click", (ev) => {
  const fold = ev.target.closest("tbody.fold-btn button");
  if (fold) {
    const tb = fold.closest("tbody");
    tb.nextElementSibling.hidden = false;
    tb.remove();
    return;
  }
  const all = ev.target.closest(".cb-expand");
  if (all) {
    const block = all.closest(".codeblock");
    block.querySelectorAll("tbody.folded").forEach((t) => (t.hidden = false));
    block.querySelectorAll("tbody.fold-btn").forEach((t) => t.remove());
    all.remove();
  }
});

// ---- widgets: ```widget name``` -> import <page>/widgets/name.js, call default(el, props)
//
// A widget module looks like:
//   export default function mount(el, props) { ... draw into el ... }
// Use CSS variables (getComputedStyle(document.body).getPropertyValue("--accent"))
// so diagrams follow light/dark mode.
for (const el of document.querySelectorAll(".widget-mount")) {
  const name = el.dataset.src.split("/").pop();
  const props = JSON.parse(el.dataset.props || "{}");
  import(new URL(el.dataset.src, document.baseURI).href)
    .then((mod) => mod.default(el, props))
    .catch((err) => {
      el.innerHTML = `<div class="widget-error">widget "${name}" failed: ${err.message}</div>`;
      console.error(err);
    });
}

// ---- manim videos: `animate` ones play once when scrolled into view, then stay on their
// last frame. `loop` ones just loop.
const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
const seen = new IntersectionObserver((entries) => {
  for (const e of entries) {
    if (e.isIntersecting && !still) { e.target.play(); seen.unobserve(e.target); }
  }
}, { threshold: 0.6 });
for (const v of document.querySelectorAll("figure.anim > video")) {
  if (still) { v.autoplay = false; v.controls = true; v.pause(); }
  if (v.hasAttribute("data-once")) seen.observe(v);
}

// ---- flashcards: reveal the answer
document.addEventListener("click", (ev) => {
  const btn = ev.target.closest(".card-reveal");
  if (!btn) return;
  btn.nextElementSibling.hidden = false;
  btn.remove();
});

// ---- cockpit: tick an item -> POST to the dev server -> progress.json -> rebuild + reload
document.addEventListener("click", async (ev) => {
  const tick = ev.target.closest(".tick");
  if (!tick) return;
  const done = tick.getAttribute("aria-pressed") !== "true";
  tick.setAttribute("aria-pressed", String(done));
  tick.closest(".item").classList.toggle("is-done", done);
  const root = new URL(document.querySelector("nav.site a").getAttribute("href"), location.href);
  const res = await fetch(new URL("__progress", root), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ id: tick.dataset.id, done }),
  }).catch(() => null);
  if (!res || !res.ok) {
    tick.setAttribute("aria-pressed", String(!done));
    tick.closest(".item").classList.toggle("is-done", !done);
    alert("Couldn't save. Is `uv run site/build.py` running?");
  }
});

// ---- steppers (```steps git snapshots, and Manim Steps scenes): ◀ ▶, step chips, ← → keys.
// For Manim steps that move, ▶ plays the transition clip into the next step and ◀ plays the
// same clip reversed; jumping several steps switches instantly.
for (const box of document.querySelectorAll(".steps")) {
  const panels = [...box.querySelectorAll(":scope > .step")];
  const chips = [...box.querySelectorAll(".steps-list button")];
  const [prev, next] = [box.querySelector(".steps-prev"), box.querySelector(".steps-next")];
  let i = 0, run = 0;
  const label = () => {
    chips.forEach((c, n) => c.classList.toggle("on", n === i));
    box.querySelector(".steps-label").textContent = panels[i].dataset.label;
    const tag = panels[i].dataset.tag;
    box.querySelector(".steps-count").textContent = `${i + 1} / ${panels.length}` + (tag ? ` · ${tag}` : "");
    prev.disabled = i === 0;
    next.disabled = i === panels.length - 1;
  };
  const still = (k) => {
    panels.forEach((p, n) => {
      p.hidden = n !== k;
      p.querySelectorAll("video").forEach((v) => { v.pause(); v.hidden = true; });
      const img = p.querySelector("img");
      if (img) img.hidden = false;
    });
  };
  // Play a transition clip. The old frame stays on screen until the clip is actually
  // playing, then the clip takes its place, so there is never a blank or flashing frame.
  const play = (panel, cls, me) => new Promise((done) => {
    const v = panel.querySelector(`video.${cls}`);
    v.onended = () => done();
    v.currentTime = 0;
    v.play().then(() => {
      if (me !== run) { v.pause(); return done(); }
      panels.forEach((p) => (p.hidden = p !== panel));
      panel.querySelector("img").hidden = true;
      v.hidden = false;
    }).catch(() => done());
  });
  const show = async (k) => {
    k = Math.max(0, Math.min(panels.length - 1, k));
    if (k === i) return;
    const from = i, me = ++run;
    i = k;
    label();
    if (k === from + 1 && panels[k].querySelector("video.fwd")) await play(panels[k], "fwd", me);
    else if (k === from - 1 && panels[from].querySelector("video.rev")) await play(panels[from], "rev", me);
    if (me === run) still(i);
  };
  prev.addEventListener("click", () => show(i - 1));
  next.addEventListener("click", () => show(i + 1));
  chips.forEach((c, n) => c.addEventListener("click", () => show(n)));
  label();
  still(0);
  // ← → step through the stepper under the mouse
  box.addEventListener("mouseenter", () => (activeSteps = { prev: () => show(i - 1), next: () => show(i + 1) }));
}
let activeSteps = null;
document.addEventListener("keydown", (e) => {
  if (!activeSteps || e.target.closest?.("input, textarea")) return;
  if (e.key === "ArrowLeft") activeSteps.prev();
  if (e.key === "ArrowRight") activeSteps.next();
});

// ---- knowledge graph: hover a node to light up what it builds on (up) and what it unlocks (down)
for (const svg of document.querySelectorAll("svg.dag")) {
  const edges = [...svg.querySelectorAll(".edge")];
  const up = {}, down = {};
  for (const e of edges) {
    (up[e.dataset.to] ??= []).push(e.dataset.from);
    (down[e.dataset.from] ??= []).push(e.dataset.to);
  }
  const reach = (start, adj) => {
    const seen = new Set([start]), todo = [start];
    while (todo.length) for (const n of adj[todo.pop()] ?? []) if (!seen.has(n)) { seen.add(n); todo.push(n); }
    return seen;
  };
  for (const g of svg.querySelectorAll(".node")) {
    g.addEventListener("mouseenter", () => {
      const a = reach(g.dataset.id, up), d = reach(g.dataset.id, down);
      const lit = new Set([...a, ...d]);
      svg.classList.add("hovering");
      svg.querySelectorAll(".node").forEach((n) => n.classList.toggle("lit", lit.has(n.dataset.id)));
      edges.forEach((e) => e.classList.toggle("lit",
        (a.has(e.dataset.to) && a.has(e.dataset.from)) || (d.has(e.dataset.to) && d.has(e.dataset.from))));
    });
    g.addEventListener("mouseleave", () => {
      svg.classList.remove("hovering");
      svg.querySelectorAll(".lit").forEach((n) => n.classList.remove("lit"));
    });
  }
}
