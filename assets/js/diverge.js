const root = document.querySelector("[data-diverge]");
const SVG = "http://www.w3.org/2000/svg";
const fmt = (v, d = 2) => v.toLocaleString("en-US", { maximumFractionDigits: d, minimumFractionDigits: d });
const norm = (w) => Math.hypot(w[0], w[1], w[2]);

const SHAPES = [
  { key: "sphere", name: "Ball", short: "ball", detail: "12 mm ball" },
  { key: "flat", name: "Flat rod", short: "rod", detail: "8 mm flat rod" },
  { key: "edge", name: "Edge", short: "edge", detail: "90° edge" },
];

const SENSORS = [
  { key: "newton", name: "Newton", mech: "Shared contact isosurface", cls: "ours", mode: "force" },
  { key: "mjlab", name: "mjlab", mech: "soft-contact overlap depth", cls: "mj", mode: "volume" },
  { key: "tacmap_physx", name: "PhysX + TacMap", mech: "ray-cast penetration depth", cls: "base", mode: "volume" },
];
const OURS = SENSORS.findIndex((x) => x.key === "newton");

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

function h(tag, attrs = {}, ...kids) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === "text") node.textContent = v;
    else node.setAttribute(k, v);
  }
  node.append(...kids);
  return node;
}

function s(tag, attrs = {}, text) {
  const node = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  if (text !== undefined) node.textContent = text;
  return node;
}

async function loadCase(base, sensor, shape) {

  const fresh = { cache: "no-cache" };
  const meta = await (await fetch(`${base}${sensor.key}_${shape.key}.json`, fresh)).json();
  const bytes = new Uint8Array(await (await fetch(`${base}${sensor.key}_${shape.key}.bin`, fresh)).arrayBuffer());
  const [rows, cols] = meta.maps.shape;
  const n = rows * cols;
  if (bytes.length < meta.maps.frames * n) throw new Error(`short map file for ${sensor.key}_${shape.key}`);
  const peak = new Float32Array(meta.maps.frames);
  for (let f = 0; f < meta.maps.frames; f++) {
    let m = 0;
    for (let i = f * n; i < (f + 1) * n; i++) if (bytes[i] > m) m = bytes[i];
    peak[f] = (m / 255) * meta.maps.mm_max;
  }
  return { meta, bytes, rows, cols, peak, solver: meta.solver.wrench.map(norm), sensorForce: meta.sensor.wrench.map(norm), volume: meta.map_volume_mm3?.values ?? null };
}

function readings(cases) {
  const last = cases[0][0].solver.length - 1;
  return SENSORS.map((sensor, r) => {
    if (sensor.mode === "force") return cases[r].map((c) => c.sensorForce);
    const ball = cases[r][0];
    const gain = ball.solver[last] / ball.volume[last];
    return cases[r].map((c) => c.volume.map((v) => v * gain));
  });
}

let SHARED_MM = 1;
const GAMMA = 0.2;
const rampAt = (mm) => Math.pow(Math.min(Math.max(mm / SHARED_MM, 0), 1), GAMMA);
function paint(ctx, img, c, f) {
  const n = c.rows * c.cols, off = f * n, k = c.meta.maps.mm_max / SHARED_MM / 255;
  for (let i = 0; i < n; i++) {
    const v = Math.min(255, Math.round(Math.pow(c.bytes[off + i] * k, GAMMA) * 255));
    img.data[i * 4] = LUT[v * 3]; img.data[i * 4 + 1] = LUT[v * 3 + 1]; img.data[i * 4 + 2] = LUT[v * 3 + 2]; img.data[i * 4 + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
}

const BW = 330, ROW = 26, LEFT = 44, RIGHT = 56;

function barsFor(sensor, xMax, axis) {
  const height = SHAPES.length * ROW + (axis ? 24 : 4);
  const svg = s("svg", { viewBox: `0 0 ${BW} ${height}`, class: "dv-bars", role: "img", "aria-label": `${sensor.name}: force reported for each shape against the solver force` });
  const x = (v) => LEFT + (BW - LEFT - RIGHT) * Math.min(v, xMax) / xMax;
  const grid = s("g", { class: "grid" });
  for (let t = 0; t <= xMax + 1e-9; t += 1) grid.append(s("line", { x1: x(t), x2: x(t), y1: 0, y2: SHAPES.length * ROW }));
  svg.append(grid);
  if (axis) {
    const g = s("g", { class: "axis" });
    for (let t = 0; t <= xMax + 1e-9; t += 1) g.append(s("text", { x: x(t), y: SHAPES.length * ROW + 18, "text-anchor": "middle" }, t === 0 ? "0" : `${t} N`));
    svg.append(g);
  }
  const parts = SHAPES.map((shape, i) => {
    const y = i * ROW + 4;
    svg.append(s("text", { x: LEFT - 6, y: y + 13, "text-anchor": "end", class: "dv-shape" }, shape.short));
    const bar = s("rect", { x: LEFT, y, height: 18, width: 0, rx: 3, class: `dv-bar ${sensor.cls}` });
    const val = s("text", { y: y + 13.5, class: "dv-val" });
    svg.append(bar, val);
    return { bar, val };
  });

  const line = s("line", { y1: 0, y2: SHAPES.length * ROW, class: "dv-solver" });
  svg.append(line);
  return {
    svg,
    set(values, solver) {
      const force = x(solver.reduce((a, b) => a + b, 0) / solver.length);
      line.setAttribute("x1", force); line.setAttribute("x2", force);
      parts.forEach((p, i) => {
        const w = x(values[i]) - LEFT;
        p.bar.setAttribute("width", Math.max(w, 0));
        p.val.setAttribute("x", Math.max(x(values[i]), force) + 5);
        p.val.textContent = values[i] > xMax ? `${fmt(values[i])} ›` : `${fmt(values[i])} N`;
      });
    },
  };
}

async function main() {
  const base = root.dataset.diverge;
  const cases = await Promise.all(SENSORS.map((sensor) => Promise.all(SHAPES.map((shape) => loadCase(base, sensor, shape)))));
  const last = cases[0][0].meta.maps.frames - 1;
  SHARED_MM = Math.max(...cases.flat().map((c) => c.meta.maps.mm_max));
    const read = readings(cases);
  const xMax = Math.ceil(Math.max(...read.flat().map((v) => v[last]), 1) + 0.25);

  const grid = root.querySelector(".dv-grid");
  grid.append(h("div", { class: "dv-colhead dv-label-col" }),
    ...SHAPES.map((sh) => h("figure", { class: "dv-colhead dv-shapehead" },
      h("img", { src: `assets/img/shapes/shape_${sh.key}.webp?v=1`, alt: `The ${sh.detail} resting on the fingertip under 1 N`, width: "300", height: "300" }),
      h("figcaption", { text: sh.name }))),
    h("div", { class: "dv-colhead dv-bars-head" },
      h("span", { class: "dv-key-item" }, h("span", { class: "dv-key-bar" }), "force read from the tactile map"),
      h("span", { class: "dv-key-item" }, h("span", { class: "dv-key-solver" }), "solver contact force")));
  const views = SENSORS.map((sensor, r) => {
    grid.append(h("div", { class: "dv-label" }, h("span", { class: `key key-${sensor.cls}`, "aria-hidden": "true" }), h("b", { text: sensor.name }), h("span", { text: sensor.mech })));
    const maps = cases[r].map((c, k) => {
      const canvas = h("canvas", { width: c.cols, height: c.rows, "aria-label": `${sensor.name}, ${SHAPES[k].name}: deformation map` });
      const extent = c.meta.maps.extent_mm;
      if (extent) canvas.style.aspectRatio = `${extent[0]} / ${extent[1]}`;
      grid.append(h("figure", { class: "dv-map" }, canvas));
      const ctx = canvas.getContext("2d");
      return { c, ctx, img: ctx.createImageData(c.cols, c.rows) };
    });
    const bars = barsFor(sensor, xMax, r === SENSORS.length - 1);
    grid.append(h("div", { class: "dv-bars-cell" }, bars.svg));
    return { maps, bars };
  });

  const ticks = [0, 0.01, 0.1, 0.5, SHARED_MM].map((mm) => h("span", { class: "dv-tick", style: `left:${(rampAt(mm) * 100).toFixed(1)}%`,
    text: mm === SHARED_MM ? `${fmt(mm, 1)} mm` : `${mm}` }));
  grid.append(h("div", { class: "dv-scale" }, h("span", { class: "ramp", "aria-hidden": "true" }), h("span", { class: "dv-ticks" }, ...ticks),
    h("span", { class: "dv-scale-note", text: "Deformation, the same non-linear scale for every row" })));

  views.forEach((v, r) => {
    v.maps.forEach((m) => paint(m.ctx, m.img, m.c, last));
    v.bars.set(read[r].map((series) => series[last]), cases[r].map((c) => c.solver[last]));
  });
}

if (root) main().catch((err) => {
  root.querySelector(".dv-grid")?.replaceChildren(h("p", { text: `Could not load the example data (${err.message}).` }));
});
