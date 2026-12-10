const root = document.querySelector("[data-perf]");
const SVG = "http://www.w3.org/2000/svg";
const W = 520, H = 300, M = { top: 28, right: 20, bottom: 42, left: 70 };
const fmt = (v, d = 0) => v.toLocaleString("en-US", { maximumFractionDigits: d, minimumFractionDigits: d });

function s(tag, attrs = {}, text) {
  const node = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  if (text !== undefined) node.textContent = text;
  return node;
}

function niceTicks(max, count = 4) {
  const raw = max / count;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((m) => m >= raw);
  const ticks = [];
  for (let v = 0; v <= max + 1e-9; v += step) ticks.push(v);
  if (ticks.at(-1) < max) ticks.push(ticks.at(-1) + step);
  return ticks;
}

function frame(plot, label, yTicks, yFmt, xs, yTitle) {
  const svg = s("svg", { viewBox: `0 0 ${W} ${H}`, role: "img", "aria-label": label });
  const y = (v) => M.top + (H - M.top - M.bottom) * (1 - v / yTicks.at(-1));
  const grid = s("g", { class: "grid" });
  for (const t of yTicks) {
    grid.append(s("line", { x1: M.left, x2: W - M.right, y1: y(t), y2: y(t) }));
    grid.append(s("text", { x: M.left - 8, y: y(t) + 4, "text-anchor": "end" }, yFmt(t)));
  }
  svg.append(grid);
  const midY = (M.top + H - M.bottom) / 2;
  svg.append(s("text", { x: 14, y: midY, "text-anchor": "middle", transform: `rotate(-90 14 ${midY})`, class: "axis-title" }, yTitle));
  const axis = s("g", { class: "axis" });
  for (const p of xs) axis.append(s("text", { x: p.x, y: H - M.bottom + 20, "text-anchor": "middle" }, fmt(p.worlds)));
  axis.append(s("text", { x: (M.left + W - M.right) / 2, y: H - 6, "text-anchor": "middle", class: "axis-title" }, "Parallel worlds"));
  svg.append(axis);
  plot.append(svg);
  return { svg, y };
}

function tooltip(plot) {
  const tip = document.createElement("div");
  tip.className = "chart-tip";
  tip.hidden = true;
  plot.append(tip);
  return (html, xFrac) => {
    if (html === null) { tip.hidden = true; return; }
    tip.innerHTML = html;
    tip.hidden = false;
    tip.style.left = `${Math.min(Math.max(xFrac * 100, 18), 82)}%`;
  };
}

function hitColumns(svg, centers, half, show, html) {
  centers.forEach((cx, i) => {
    const r = s("rect", { x: cx - half, y: M.top, width: half * 2, height: H - M.top - M.bottom, class: "hit", tabindex: "0" });
    const on = () => show(html(i), cx / W);
    r.addEventListener("pointerenter", on);
    r.addEventListener("focus", on);
    r.addEventListener("pointerleave", () => show(null));
    r.addEventListener("blur", () => show(null));
    svg.append(r);
  });
}

const spread = (sim) => {
  const r = sim.world_steps_per_s_range;
  return r && r[1] > r[0] ? ` (${fmt(r[0])}–${fmt(r[1])})` : "";
};

const SERIES = [
  { key: "physx", cls: "base", name: "PhysX + TacMap" },
  { key: "tacsl", cls: "tsl", name: "PhysX + TacSL" },
  { key: "mjlab", cls: "mj", name: "mjlab" },
  { key: "newton", cls: "ours", name: "Newton (ours)" },
];
const has = (v) => v && typeof v.world_steps_per_s === "number";
const oom = (v) => v && v.status === "oom";
const present = (points) => SERIES.filter((sr) => points.some((p) => has(p[sr.key]) || oom(p[sr.key])));
const tipLine = (sr, v, text) => `<span><i class="key key-${sr.cls}"></i>${sr.name} ${oom(v) ? "out of memory" : has(v) ? text(v) : "not run"}</span>`;

function throughputChart(plot, points) {
  const series = present(points);
  const lo = Math.log2(points[0].worlds), hi = Math.log2(points.at(-1).worlds);
  const xs = points.map((p) => ({ worlds: p.worlds, x: M.left + 24 + (W - M.left - M.right - 48) * (Math.log2(p.worlds) - lo) / (hi - lo) }));
  const ticks = niceTicks(Math.max(...points.flatMap((p) => series.map((sr) => (has(p[sr.key]) ? p[sr.key].world_steps_per_s : 0)))) * 1.08);
  const { svg, y } = frame(plot, `Line chart of world-steps per second against parallel worlds for ${series.map((sr) => sr.name).join(", ")}`, ticks, (v) => fmt(v), xs, "World-steps per second");
  const cross = s("line", { class: "cross", y1: M.top, y2: H - M.bottom, visibility: "hidden" });
  svg.append(cross);
  for (const sr of series) {
    const cls = sr.cls;
    const idx = points.map((p, i) => i).filter((i) => has(points[i][sr.key]));
    const d = idx.map((i, k) => `${k ? "L" : "M"}${xs[i].x},${y(points[i][sr.key].world_steps_per_s)}`).join("");
    svg.append(s("path", { d, class: `line ${cls}` }));
    for (const i of idx) {
      const range = points[i][sr.key].world_steps_per_s_range;
      if (range && range[1] > range[0]) svg.append(s("line", { x1: xs[i].x, x2: xs[i].x, y1: y(range[0]), y2: y(range[1]), class: `whisker ${cls}` }));
    }
    for (const i of idx) svg.append(s("circle", { cx: xs[i].x, cy: y(points[i][sr.key].world_steps_per_s), r: 4.5, class: `dot ${cls}` }));

    points.forEach((p, i) => {
      if (!oom(p[sr.key])) return;
      const yy = y(0) - 8 - 12 * series.indexOf(sr);
      svg.append(s("path", { d: `M${xs[i].x - 4},${yy - 4}l8,8m0,-8l-8,8`, class: `oom ${cls}` }));
    });
  }
  points.forEach((p, i) => {
    if (has(p.newton) && typeof p.throughput_ratio === "number") svg.append(s("text", { x: xs[i].x, y: y(p.newton.world_steps_per_s) - 12, "text-anchor": "middle", class: "ratio" }, `${fmt(p.throughput_ratio, 1)}×`));
  });
  const show = tooltip(plot);
  hitColumns(svg, xs.map((p) => p.x), 22, (html, f) => {
    show(html, f);
    if (html === null) cross.setAttribute("visibility", "hidden");
    else { cross.setAttribute("x1", f * W); cross.setAttribute("x2", f * W); cross.setAttribute("visibility", "visible"); }
  }, (i) => {
    const p = points[i];
    return `<b>${fmt(p.worlds)} worlds</b>
      ${[...series].reverse().map((sr) => tipLine(sr, p[sr.key], (v) => `${fmt(v.world_steps_per_s)}/s${spread(v)}`)).join("")}
      ${typeof p.throughput_ratio === "number" ? `<span>Newton ${fmt(p.throughput_ratio, 1)}× TacMap</span>` : ""}`;
  });
}

function memoryChart(plot, points, capacity) {
  const series = present(points);
  const band = (W - M.left - M.right) / points.length;
  const gap = 2;
  const bar = Math.min(22, (band * 0.7 - gap * (series.length - 1)) / series.length);
  const centers = points.map((_, i) => M.left + band * (i + 0.5));
  const ticks = niceTicks(capacity, 5);
  const xs = points.map((p, i) => ({ worlds: p.worlds, x: centers[i] }));
  const { svg, y } = frame(plot, `Grouped bar chart of GPU memory in gigabytes per parallel world count for ${series.map((sr) => sr.name).join(", ")}`, ticks, (v) => fmt(v), xs, "GPU memory (GB)");
  const cap = y(capacity);
  svg.append(s("line", { x1: M.left, x2: W - M.right, y1: cap, y2: cap, class: "cap" }));
  svg.append(s("text", { x: W - M.right, y: cap - 6, "text-anchor": "end", class: "cap-label" }, `${capacity} GB card`));
  const base = y(0);
  const rounded = (x, top, w) => {
    const r = Math.min(4, (base - top) / 2);
    return `M${x},${base}V${top + r}Q${x},${top} ${x + r},${top}H${x + w - r}Q${x + w},${top} ${x + w},${top + r}V${base}Z`;
  };

  const order = [series.find((sr) => sr.key === "newton"), ...series.filter((sr) => sr.key !== "newton")].filter(Boolean);
  points.forEach((p, i) => {
    const total = order.length * bar + (order.length - 1) * gap;
    let tops = [];
    order.forEach((sr, k) => {
      const x0 = centers[i] - total / 2 + k * (bar + gap);
      const v = p[sr.key];
      const cls = sr.cls;
      if (has(v)) { svg.append(s("path", { d: rounded(x0, y(v.gpu_used_gb), bar), class: `bar ${cls}` })); tops.push(y(v.gpu_used_gb)); }
      else if (oom(v)) svg.append(s("path", { d: `M${x0 + bar / 2 - 4},${base - 12}l8,8m0,-8l-8,8`, class: `oom ${cls}` }));
    });
    if (has(p.newton) && has(p.physx) && typeof p.gpu_memory_ratio === "number") {
      const pct = Math.round((p.gpu_memory_ratio - 1) * 100);
      svg.append(s("text", { x: centers[i], y: Math.min(...tops) - 8, "text-anchor": "middle", class: "ratio" }, pct > 0 ? `+${pct}%` : `−${-pct}%`));
    }
  });
  const show = tooltip(plot);
  hitColumns(svg, centers, band / 2, show, (i) => {
    const p = points[i];
    const pct = typeof p.gpu_memory_ratio === "number" ? Math.round((p.gpu_memory_ratio - 1) * 100) : null;
    return `<b>${fmt(p.worlds)} worlds</b>
      ${order.map((sr) => tipLine(sr, p[sr.key], (v) => `${fmt(v.gpu_used_gb, 1)} GB`)).join("")}
      ${pct !== null ? `<span>Newton ${pct > 0 ? `${pct}% more` : `${-pct}% less`} than TacMap</span>` : ""}`;
  });
}

async function main() {
  const data = await (await fetch(root.dataset.perf)).json();
  const points = data.points;
  const at = points.find((p) => p.worlds === data.headline.worlds);
  const fill = (key, text) => document.querySelectorAll(`[data-k="${key}"]`).forEach((n) => { n.textContent = text; });
  fill("throughput", `${fmt(at.throughput_ratio, 1)}×`);
  fill("tactile", `${fmt(at.tactile_readout_ratio, 0)}×`);
  fill("memory", `${Math.round((1 - at.gpu_memory_ratio) * 100)}%`);
  for (const sr of present(points)) {
    for (const li of root.querySelectorAll(`[data-series="${sr.key}"]`)) {
      li.hidden = false;
    }
  }
  throughputChart(root.querySelector('[data-chart="throughput"] .chart-plot'), points);
  memoryChart(root.querySelector('[data-chart="memory"] .chart-plot'), points, 48);
}

if (root) main().catch((err) => {
  root.querySelector(".perf-at").textContent = `Could not load the benchmark data (${err.message}).`;
});
