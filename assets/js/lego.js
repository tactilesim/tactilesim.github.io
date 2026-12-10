const root = document.querySelector("[data-lego]");
const SVG = "http://www.w3.org/2000/svg";

function h(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === "text") node.textContent = v;
    else if (v !== null && v !== undefined && v !== false) node.setAttribute(k, v === true ? "" : v);
  }
  node.append(...children);
  return node;
}
function s(tag, attrs = {}, text) {
  const node = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  if (text !== undefined) node.textContent = text;
  return node;
}
const fmt = (v, d = 1) => v.toLocaleString("en-US", { maximumFractionDigits: d, minimumFractionDigits: d });
const median = (xs) => {
  if (!xs.length) return null;
  const a = [...xs].sort((p, q) => p - q), m = a.length >> 1;
  return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
};

function wilson(k, n) {
  if (!n) return [0, 0];
  const z = 1.96, p = k / n, d = 1 + z * z / n;
  const c = (p + z * z / (2 * n)) / d, r = z * Math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)) / d;
  return [Math.max(0, c - r), Math.min(1, c + r)];
}
function stats(cond) {
  const done = cond.trials.filter((t) => t.outcome);
  const wins = done.filter((t) => t.outcome === "success");
  const times = wins.map((t) => t.time_s).filter((t) => t != null);
  return { n: done.length, k: wins.length, times, median: median(times) };
}

const RAMP = "#020106 0%, #100C2E 8%, #330856 17%, #581166 25%, #7C1C69 33%, #982964 42%, #BC3850 50%, #CE4E3B 58%, "
  + "#E66D2E 67%, #F78F14 75%, #F9B627 83%, #F1E050 92%, #F6FDA4 100%";
const RAMP_TICKS = [[0, 0], [0.5, 35.2], [1, 49.9], [2, 70.7], [4, 100]];
function legend(key) {
  const swatch = (cls, text) => h("span", { class: "lg-item" }, h("span", { class: `lg-mark ${cls}`, "aria-hidden": "true" }), text);
  if (key === "no_tactile") return [h("span", { class: "lg-src", text: "This policy gets no tactile input, so the video shows no sensor panel." })];
  if (key === "force_point") return [
    h("span", { class: "lg-src", text: "Lower right: estimated by the real fingertip sensors" }),
    h("span", { class: "lg-row" }, swatch("lg-dot", "contact point"), swatch("lg-arrow", "contact force")),
  ];
  if (key === "binary") return [
    h("span", { class: "lg-src", text: "Lower right: the real fingertip sensors\u2019 maps, reduced to contact" }),
    h("span", { class: "lg-row" }, swatch("lg-on", "contact"), swatch("lg-off", "no contact")),
  ];
  const bar = h("span", { class: "lg-ramp", "aria-hidden": "true" });
  bar.style.background = `linear-gradient(90deg, ${RAMP})`;
  return [
    h("span", { class: "lg-src", text: "Lower right: the real fingertip sensors\u2019 deformation maps" }),
    h("span", { class: "lg-scale", role: "img", "aria-label": "Colour scale: pad deformation from 0 to 4 mm" }, bar,
      h("span", { class: "lg-ticks" }, ...RAMP_TICKS.map(([v, x]) => { const t = h("span", { text: `${v}` }); t.style.left = `${x}%`; return t; })),
      h("span", { class: "lg-unit", text: "pad deformation, mm" })),
  ];
}

function player(el, data) {
  const stage = el.querySelector(".lego-video");
  const touch = el.querySelector(".lego-touch");
  const title = el.querySelector(".lego-now-title");
  const meta = el.querySelector(".lego-now-meta");
  let unsync = () => {};

  function media(slot, src, poster, label, main) {
    slot.replaceChildren();
    slot.dataset.label = label;
    if (!src) return null;
    const v = h("video", { src, poster, playsinline: true, muted: true, preload: "none", controls: main, loop: main });
    v.muted = true;
    slot.append(v);
    if (main) {
      const io = new IntersectionObserver(([e]) => { if (!v.isConnected) return io.disconnect(); if (e.intersectionRatio >= 0.35) v.play().catch(() => {}); else v.pause(); }, { threshold: [0, 0.35] });
      io.observe(v);
    }
    return v;
  }

  return function show(cond, trial) {
    unsync();
    const where = `${cond.long ?? cond.name}, trial ${trial.n}`;
    const video = media(stage, trial.video, trial.poster, "", true);

    const inset = data.tactile_inset && trial.video;
    el.classList.toggle("has-inset", Boolean(inset));
    el.querySelector(".lego-touch-note").replaceChildren(...(inset ? legend(cond.key) : [h("span", { text: "Tactile maps recorded on the real sensors, kept in step with the video." })]));
    const tactile = inset ? null : media(touch, trial.tactile_video, null, "", false);
    title.textContent = cond.long ?? cond.name;
    const ok = trial.outcome === "success";
    meta.replaceChildren(
      h("span", { class: `lego-outcome ${ok ? "ok" : "fail"}` }, h("span", { "aria-hidden": "true", text: ok ? "✓" : "×" }), ok ? " Seated" : " Not seated"),
      h("span", { text: ok && trial.time_s != null ? `${fmt(trial.time_s)} s to seat` : trial.failure_mode ?? "" }),
    );

    if (video && tactile) {
      const follow = () => {
        if (Math.abs(tactile.currentTime - video.currentTime) > 0.04) tactile.currentTime = video.currentTime;
        tactile.playbackRate = video.playbackRate;
        if (video.paused !== tactile.paused) (video.paused ? tactile.pause() : tactile.play().catch(() => {}));
      };
      const events = ["play", "pause", "seeked", "ratechange", "timeupdate"];
      events.forEach((e) => video.addEventListener(e, follow));
      unsync = () => events.forEach((e) => video.removeEventListener(e, follow));
    }
  };
}

const ROW = 34, W = 460, M = { top: 6, right: 52, bottom: 40, left: 150 };

function rows(svg, conds, selected, onPick, draw) {
  conds.forEach((c, i) => {
    const y = M.top + i * ROW;
    const g = s("g", { class: `lego-row${c.key === selected ? " on" : ""}${c.ours ? " ours" : ""}`, tabindex: "0", role: "button", "aria-pressed": String(c.key === selected), "aria-label": `Show ${c.name}` });
    g.append(s("rect", { x: 0, y, width: W, height: ROW, class: "row-bg", rx: 6 }));
    g.append(s("text", { x: M.left - 12, y: y + ROW / 2 + 4, "text-anchor": "end", class: "row-label" }, c.name));
    draw(g, c, y + ROW / 2);
    const pick = () => onPick(c.key);
    g.addEventListener("click", pick);
    g.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); pick(); } });
    svg.append(g);
  });
}

function axis(svg, n, x, ticks, fmtTick, title) {
  const top = M.top, bottom = M.top + n * ROW;
  const g = s("g", { class: "grid" });
  for (const t of ticks) {
    g.append(s("line", { x1: x(t), x2: x(t), y1: top, y2: bottom }));
    g.append(s("text", { x: x(t), y: bottom + 16, "text-anchor": "middle" }, fmtTick(t)));
  }
  g.append(s("text", { x: (M.left + W - M.right) / 2, y: bottom + 34, "text-anchor": "middle", class: "axis-title" }, title));
  svg.prepend(g);
}

function successChart(plot, conds, selected, onPick) {
  const H = M.top + conds.length * ROW + M.bottom;
  const svg = s("svg", { viewBox: `0 0 ${W} ${H}`, role: "group", "aria-label": "Success rate per touch input, with 95% intervals" });
  const x = (p) => M.left + (W - M.left - M.right) * p;
  rows(svg, conds, selected, onPick, (g, c, cy) => {
    const st = stats(c);
    const p = st.n ? st.k / st.n : 0;
    const [lo, hi] = wilson(st.k, st.n);
    g.append(s("rect", { x: x(0), y: cy - 8, width: Math.max(0, x(p) - x(0)), height: 16, rx: 4, class: "bar" }));
    g.append(s("line", { x1: x(lo), x2: x(hi), y1: cy, y2: cy, class: "ci" }));
    for (const v of [lo, hi]) g.append(s("line", { x1: x(v), x2: x(v), y1: cy - 5, y2: cy + 5, class: "ci" }));

    if (c.sim?.success != null) {
      const sx = x(c.sim.success);
      g.append(s("path", { d: `M${sx} ${cy - 6}L${sx + 6} ${cy}L${sx} ${cy + 6}L${sx - 6} ${cy}Z`, class: "sim-mark" }));
    }
    g.append(s("text", { x: W - M.right + 8, y: cy + 4, class: "row-value" }, st.n ? `${st.k} of ${st.n}` : "–"));
  });
  axis(svg, conds.length, x, [0, 0.25, 0.5, 0.75, 1], (t) => `${Math.round(t * 100)}%`, "Rollouts that fully insert the Lego");
  plot.replaceChildren(svg);
}

function timeChart(plot, conds, selected, onPick, limit, timeout) {
  const H = M.top + conds.length * ROW + M.bottom;
  const svg = s("svg", { viewBox: `0 0 ${W} ${H}`, role: "group", "aria-label": "Time to full insertion for each successful rollout" });
  const x = (t) => M.left + (W - M.left - M.right) * Math.min(t, limit) / limit;
  const step = limit <= 20 ? 2 : limit <= 30 ? 5 : 10;
  const ticks = Array.from({ length: Math.floor(limit / step) + 1 }, (_, i) => i * step);
  rows(svg, conds, selected, onPick, (g, c, cy) => {
    const st = stats(c);

    st.times.forEach((t, i) => g.append(s("circle", { cx: x(t), cy: cy + ((i % 3) - 1) * 5, r: 3.6, class: "dot" })));
    if (st.median != null) g.append(s("line", { x1: x(st.median), x2: x(st.median), y1: cy - 12, y2: cy + 12, class: "median" }));
    g.append(s("text", { x: W - M.right + 8, y: cy + 4, class: "row-value" }, st.median != null ? `${fmt(st.median)} s` : "none"));
  });
  axis(svg, conds.length, x, ticks, (t) => `${t}`, "Seconds from rollout start to full insertion");
  if (timeout) {
    const lim = x(timeout);
    svg.append(s("line", { x1: lim, x2: lim, y1: M.top, y2: M.top + conds.length * ROW, class: "limit" }));
  }
  plot.replaceChildren(svg);
}

async function main() {
  const data = await (await fetch(root.dataset.lego)).json();

  const SHOWN = ["maps", "force_point", "binary", "no_tactile"];
  const NAMES = { maps: "Continuous maps", force_point: "Contact point", binary: "Binary maps", no_tactile: "No tactile" };
  const LONG = { maps: "Continuous deformation maps", force_point: "Contact point and force", binary: "Binary contact maps",
    no_tactile: "No tactile feedback" };
  const conds = SHOWN.map((k) => data.conditions.find((c) => c.key === k)).filter(Boolean)
    .map((c) => ({ ...c, name: NAMES[c.key] ?? c.name, long: LONG[c.key] ?? c.name }));
  const byKey = Object.fromEntries(conds.map((c) => [c.key, c]));
  const show = player(root.querySelector(".lego-player"), data);
  const state = { cond: data.featured?.[0]?.condition ?? conds[0].key, current: null };

  const play = (cond, trial, scroll) => {
    state.current = { cond: cond.key, n: trial.n };
    show(cond, trial);
    for (const b of root.querySelectorAll(".lego-key")) b.setAttribute("aria-pressed", String(b.dataset.c === cond.key && Number(b.dataset.n) === trial.n));
    if (scroll) root.querySelector(".lego-player").scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "center" });
  };

  const keys = root.querySelector(".lego-keys");
  keys.replaceChildren(...(data.featured ?? []).map((f) => {

    const cond = byKey[f.condition];
    const trial = f.clip ? { n: 0, outcome: "failure", time_s: null, failure_mode: f.failure_mode, video: f.clip, poster: f.poster }
      : cond.trials.find((t) => t.n === f.trial);
    const ok = trial.outcome === "success";
    const b = h("button", { type: "button", class: "lego-key", "data-c": cond.key, "data-n": String(trial.n), "aria-pressed": "false" },
      h("span", { class: "key-thumb" }),
      h("span", { class: "key-text" },
        h("b", { text: f.title }),
        h("span", { text: ok ? `Seated in ${fmt(trial.time_s)} s` : trial.failure_mode ? `Not seated: ${trial.failure_mode.toLowerCase()}` : "Not seated" })));
    if (trial.poster) b.querySelector(".key-thumb").style.backgroundImage = `url("${trial.poster}")`;
    b.addEventListener("click", () => { state.cond = cond.key; play(cond, trial, false); render(); });
    return b;
  }));

  const pick = (key) => { state.cond = key; render(); };

  function render() {
    successChart(root.querySelector('[data-lego-chart="success"]'), conds, state.cond, pick);
    timeChart(root.querySelector('[data-lego-chart="time"]'), conds, state.cond, pick, data.axis_max_s ?? data.timeout_s ?? 30, data.timeout_s);
  }

  const first = data.featured?.[0];
  if (first && !first.clip) play(byKey[first.condition], byKey[first.condition].trials.find((t) => t.n === first.trial), false);
  render();
}

if (root) main().catch((err) => {
  root.textContent = `Could not load the case study data (${err.message}).`;
});
