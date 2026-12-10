const whenNear = (el, fn) => { const io = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) { io.disconnect(); fn(); } }, { rootMargin: "600px 0px" }); io.observe(el); };
const root = document.querySelector("[data-acc]");
const SVG = "http://www.w3.org/2000/svg";
const SIMS = [
  { key: "newton_hydro", short: "Tactile simulation (ours)", cls: "ours" },
];

const simsOf = (ex) => SIMS.filter((sim) => ex.simulators[sim.key] && sim.cls === "ours");
const AXIS = { fx: 0, fy: 1, fz: 2 };
const AXIS_LABEL = { fx: "Fx (N)", fy: "Fy (N)", fz: "Fz (N)" };

const INDENTER_ORDER = ["plate", "hemisphere_D4", "cylinder_D1", "edge_1", "pyramid_8.5"];
const INDENTER_NAME = {
  plate: "Flat plate",
  hemisphere_D4: "Hemisphere",
  cylinder_D1: "Cylinder",
  edge_1: "Edge",
  "pyramid_8.5": "Pyramid",
};

const fmt = (v, d = 1) => v.toLocaleString("en-US", { maximumFractionDigits: d, minimumFractionDigits: d });

function s(tag, attrs = {}, text) {
  const node = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  if (text !== undefined) node.textContent = text;
  return node;
}

function h(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === "text") node.textContent = v;
    else node.setAttribute(k, v);
  }
  node.append(...children);
  return node;
}

function niceStep(raw) {
  const mag = 10 ** Math.floor(Math.log10(raw));
  return [1, 2, 2.5, 5, 10].map((m) => m * mag).find((m) => m >= raw);
}

function axisOf(ex, comp) {
  if (comp !== "main") return comp;
  const peak = [0, 1, 2].map((i) => Math.max(...ex.hardware.wrench.map((w) => Math.abs(w[i]))));
  return ["fx", "fy", "fz"][peak.indexOf(Math.max(...peak))];
}

const LUT = (() => {
  const stops = [[0, "#232A50"], [0.22, "#2B2C7C"], [0.42, "#6A2A85"], [0.6, "#B3306E"], [0.78, "#E46A45"], [0.9, "#F2A33A"], [1, "#FCE7B0"]]
    .map(([t, hex]) => [t, [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16))]);
  const lut = new Uint8ClampedArray(256 * 3);
  for (let v = 0; v < 256; v++) {
    const t = v / 255;
    let k = 1;
    while (k < stops.length - 1 && t > stops[k][0]) k++;
    const [t0, c0] = stops[k - 1], [t1, c1] = stops[k];
    const f = Math.min(Math.max((t - t0) / (t1 - t0), 0), 1);
    for (let j = 0; j < 3; j++) lut[v * 3 + j] = c0[j] + (c1[j] - c0[j]) * f;
  }
  return lut;
})();

const MAP_SOURCES = [
  { key: "hardware", title: "Hardware ground truth", cls: "hw" },
  { key: "newton_hydro", title: "Tactile simulation", cls: "ours" },
];
const mapSourcesOf = (ex) => MAP_SOURCES.filter((src) => src.key === "hardware" || (src.key === "newton_hydro" && ex.simulators[src.key]));

const DATA_VERSION = new URL(root?.dataset.acc ?? "", location.href).search;
const seqCache = new Map();

async function loadSequence(ex) {
  const info = ex.maps_seq;
  if (!info) return null;
  if (!seqCache.has(info.file)) {
    seqCache.set(info.file, fetch(`data/benchmarks/${info.file.replace(/^.*benchmarks\//, "")}${DATA_VERSION}`)
      .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(r.status))))
      .then((buf) => new Uint8Array(buf)));
  }
  const bytes = await seqCache.get(info.file);
  const per = info.bytes_per_frame;
  if (bytes.length < per * info.frames) throw new Error("short map file");
  return {
    frames: info.frames,
    mmMax: info.mm_max,
    frameIndex: info.frame_index_into_wrench ?? Array.from({ length: info.frames }, (_, i) => i),
    has: (key) => info.maps_60x60.includes(key),
    big: (f, key) => { const s = info.maps_60x60.indexOf(key); return bytes.subarray(f * per + s * 3600, f * per + (s + 1) * 3600); },
  };
}

function paint(canvas, values, rows, cols) {
  const ctx = canvas.getContext("2d");
  const img = ctx.createImageData(cols, rows);
  for (let i = 0; i < rows * cols; i++) {
    const v = values[i];
    img.data[i * 4] = LUT[v * 3]; img.data[i * 4 + 1] = LUT[v * 3 + 1]; img.data[i * 4 + 2] = LUT[v * 3 + 2]; img.data[i * 4 + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
}


function mapStrip(ex) {
  const sources = mapSourcesOf(ex);
  const canvases = sources.map((src) => h("canvas", { width: "60", height: "60", role: "img", "aria-label": `${src.title} deformation map` }));
  const scale = h("span", { class: "acc-map-scale" });
  const strip = h("div", { class: "acc-strip", style: `--maps: ${sources.length}` },
    ...sources.map((src, k) => h("figure", {}, canvases[k], h("figcaption", { text: src.title }))),
    h("p", { class: "acc-scale" }, h("span", { class: "ramp", "aria-hidden": "true" }), scale));
  let seq = null;
  const draw = (f) => {
    if (!seq) return;
    sources.forEach((src, k) => { if (seq.has(src.key)) paint(canvases[k], seq.big(f, src.key), 60, 60); });
  };
  const ready = loadSequence(ex).then((loaded) => {
    seq = loaded;
    scale.textContent = `0 to ${fmt(seq.mmMax, 2)} mm${seq.frames === 1 ? ", at the frame of largest force" : ""}`;
    draw(0);
    return seq;
  });
  return { strip, draw, ready };
}

function series(ex, comp, scale) {
  const i = AXIS[comp];
  const out = [{ cls: "hw", name: "Hardware ground truth", values: ex.hardware.wrench.map((w) => w[i]) }];
  for (const sim of simsOf(ex)) {
    const d = ex.simulators[sim.key];

    if (scale === "native" && d.force_units_as_configured !== "N") continue;
    const k = scale === "native" ? 1 : d[scale];
    out.push({ cls: sim.cls, name: sim.short, values: d.wrench_as_configured.map((w) => w[i] * k) });
  }
  return out;
}

function rmsTotal(ex, scale) {
  const hw = ex.hardware.wrench;
  return simsOf(ex).flatMap((sim) => {
    const d = ex.simulators[sim.key];
    if (scale === "native" && d.force_units_as_configured !== "N") return [];
    const k = scale === "native" ? 1 : d[scale];
    let sum = 0;
    d.wrench_as_configured.forEach((w, f) => { for (let i = 0; i < 3; i++) sum += (w[i] * k - hw[f][i]) ** 2; });
    return [{ sim, rms: Math.sqrt(sum / hw.length) }];
  });
}

function rmsRow(ex, scale) {
  const [row] = rmsTotal(ex, scale);
  return row ? h("span", { class: "acc-rms" }, "Total RMS error ", h("b", { text: `${fmt(row.rms, 2)} N` })) : h("span");
}

function plot(holder, ex, comp, scale) {
  const W = 420, H = 236, M = { top: 12, right: 10, bottom: 38, left: 56 };
  const lines = series(ex, comp, scale);
  const n = lines[0].values.length;

  let { lo, hi } = RANGE;
  const x = (i) => M.left + (W - M.left - M.right) * i / (n - 1);
  const y = (v) => M.top + (H - M.top - M.bottom) * (1 - (v - lo) / (hi - lo));
  const svg = s("svg", { viewBox: `0 0 ${W} ${H}`, role: "img", "aria-label": `${AXIS_LABEL[comp]} over the presses: hardware ground truth and tactile simulation` });

  const step = niceStep((hi - lo) / 4);
  const d = step < 1 ? (step < 0.1 ? 2 : 1) : 0;
  const grid = s("g", { class: "grid" });
  for (let v = Math.ceil(lo / step) * step; v <= hi + 1e-9; v += step) {
    const zero = Math.abs(v) < step * 1e-6;
    grid.append(s("line", { x1: M.left, x2: W - M.right, y1: y(v), y2: y(v), class: zero ? "zero" : "" }));
    grid.append(s("text", { x: M.left - 9, y: y(v) + 6, "text-anchor": "end" }, fmt(zero ? 0 : v, d)));
  }
  svg.append(grid);
  const cycle = ex.steps_per_cycle;
  const axis = s("g", { class: "axis" });
  for (let k = 0; k * cycle < n; k++) {
    axis.append(s("text", { x: x(Math.min((k + 0.5) * cycle, n - 1)), y: H - M.bottom + 26, "text-anchor": "middle" }, `Press ${k + 1}`));
    if (k > 0) grid.append(s("line", { x1: x(k * cycle - 0.5), x2: x(k * cycle - 0.5), y1: M.top, y2: H - M.bottom, class: "cycle" }));
  }
  const midY = (M.top + H - M.bottom) / 2;
  axis.append(s("text", { x: 13, y: midY, "text-anchor": "middle", transform: `rotate(-90 13 ${midY})`, class: "axis-title" }, AXIS_LABEL[comp]));
  svg.append(axis);

  for (const l of [...lines.slice(1), lines[0]]) {
    const path = l.values.map((v, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join("");
    svg.append(s("path", { d: path, class: `line ${l.cls}` }));
  }
  const playhead = s("line", { class: "playhead", y1: M.top, y2: H - M.bottom, visibility: "hidden" });
  const cross = s("line", { class: "cross", y1: M.top, y2: H - M.bottom, visibility: "hidden" });
  svg.append(playhead);
  const hit = s("rect", { x: M.left, y: M.top, width: W - M.left - M.right, height: H - M.top - M.bottom, class: "hit" });
  svg.append(cross, hit);
  holder.append(svg);

  const tip = h("div", { class: "chart-tip" });
  tip.hidden = true;
  holder.append(tip);
  hit.addEventListener("pointermove", (ev) => {
    const box = svg.getBoundingClientRect();
    const i = Math.round(((ev.clientX - box.left) * W / box.width - M.left) / (W - M.left - M.right) * (n - 1));
    if (i < 0 || i >= n) return;
    cross.setAttribute("x1", x(i)); cross.setAttribute("x2", x(i)); cross.setAttribute("visibility", "visible");
    tip.innerHTML = lines.map((l) => `<span><i class="key key-${l.cls}"></i>${l.name} ${fmt(l.values[i], 2)} N</span>`).join("");
    tip.hidden = false;
    tip.style.left = `${Math.min(Math.max(x(i) / W * 100, 22), 78)}%`;
  });
  hit.addEventListener("pointerleave", () => { tip.hidden = true; cross.setAttribute("visibility", "hidden"); holder.dispatchEvent(new CustomEvent("scrub", { detail: null })); });
  hit.addEventListener("pointermove", (ev) => {
    const box = svg.getBoundingClientRect();
    const i = Math.round(((ev.clientX - box.left) * W / box.width - M.left) / (W - M.left - M.right) * (n - 1));
    if (i >= 0 && i < n) holder.dispatchEvent(new CustomEvent("scrub", { detail: i }));
  });
  return (i) => {
    if (i === null) { playhead.setAttribute("visibility", "hidden"); return; }
    playhead.setAttribute("x1", x(i)); playhead.setAttribute("x2", x(i)); playhead.setAttribute("visibility", "visible");
  };
}

let RANGE = { lo: 0, hi: 1 };

const players = new Set();
const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)");

function card(ex, chosen, scale) {
  const comp = axisOf(ex, chosen);
  const holder = h("div", { class: "chart-plot acc-plot" });
  const setPlayhead = plot(holder, ex, comp, scale);
  const peak = Math.max(...ex.hardware.wrench.map((w) => Math.hypot(w[0], w[1], w[2])));
  const maps = mapStrip(ex);
  const fig = h("figure", { class: "acc-card" },
    h("div", { class: "acc-card-head" }, h("h4", { text: INDENTER_NAME[ex.case] ?? ex.case.replace(/_/g, " ") }), rmsRow(ex, scale)),
    holder,
    maps.strip);

  const player = { frame: 0, scrub: null, seq: null, fig };
  maps.ready.then((seq) => {
    player.seq = seq;
    if (seq.frames > 1) players.add(player);
  });
  player.show = (f) => {
    maps.draw(f);
    setPlayhead(player.seq.frameIndex ? player.seq.frameIndex[f] : null);
  };
  holder.addEventListener("scrub", (ev) => {
    player.scrub = ev.detail;
    if (!player.seq || player.seq.frames === 1) return;
    if (ev.detail !== null) {
      const fi = player.seq.frameIndex;
      let best = 0;
      for (let k = 1; k < fi.length; k++) if (Math.abs(fi[k] - ev.detail) < Math.abs(fi[best] - ev.detail)) best = k;
      player.frame = best;
      player.show(best);
    }
  });
  return fig;
}

function onScreen(el) {
  const box = el.getBoundingClientRect();
  return box.bottom > 0 && box.top < innerHeight && box.width > 0;
}

setInterval(() => {
  if (document.hidden) return;
  for (const p of players) {
    if (!p.fig.isConnected) { players.delete(p); continue; }
    if (p.scrub !== null || reduceMotion.matches || !onScreen(p.fig)) continue;
    p.frame = (p.frame + 1) % p.seq.frames;
    try {
      p.show(p.frame);
    } catch (err) {
      players.delete(p);
      console.error("accuracy maps:", err);
    }
  }
}, 1000 / 12);

async function main() {
  const data = await (await fetch(root.dataset.acc)).json();

  const state = { family: "general", comp: "main", scale: "trial_scale" };
  const vals = data.examples.flatMap((e) => [0, 1, 2].flatMap((i) => series(e, ["fx", "fy", "fz"][i], state.scale).flatMap((l) => l.values)));
  const lo = Math.min(0, ...vals), hi = Math.max(0, ...vals), pad = (hi - lo) * 0.04;
  RANGE = { lo: lo < 0 ? lo - pad : 0, hi: hi + pad };
  const grid = root.querySelector(".acc-grid");
  const render = () => {
    const examples = data.examples
      .filter((e) => e.family === state.family)
      .sort((a, b) => INDENTER_ORDER.indexOf(a.case) - INDENTER_ORDER.indexOf(b.case));
    grid.replaceChildren(...examples.map((e) => card(e, state.comp, state.scale)));
  };
  const family = root.querySelector("[data-acc-family]");
  family.addEventListener("click", (ev) => {
    const b = ev.target.closest("button");
    if (!b) return;
    for (const o of family.querySelectorAll("button")) o.setAttribute("aria-pressed", String(o === b));
    state.family = b.dataset.v;
    render();
  });

  const comp = root.querySelector("[data-acc-comp]");
  comp.addEventListener("click", (ev) => {
    const b = ev.target.closest("button");
    if (!b) return;
    state.comp = state.comp === b.dataset.v ? "main" : b.dataset.v;
    for (const o of comp.querySelectorAll("button")) o.setAttribute("aria-pressed", String(o.dataset.v === state.comp));
    render();
  });
  render();
}

if (root) whenNear(root, () => main().catch((err) => {
  root.querySelector(".acc-grid").textContent = `Could not load the accuracy data (${err.message}).`;
}));
