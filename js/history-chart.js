// AQUA-AI — sensor history graph, drawn with Chart.js.
// index.html loads Chart.js from the jsDelivr CDN as window.Chart. If that
// fails (no internet), app.js shows a text message instead of the graph.

import { formatDateTime } from "./data-model.js";

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const TICK_STEPS = [5, 10, 15, 30].map((s) => s * SECOND).concat(
  [1, 2, 5, 10, 15, 30, 60, 120, 180, 360, 720, 1440, 2880, 10080].map((m) => m * MINUTE),
);

export function chartLibraryAvailable() {
  return typeof window !== "undefined" && typeof window.Chart === "function";
}

/** Smallest "round" time step that keeps the axis at or under maxTicks labels. */
export function niceTimeStep(spanMs, maxTicks) {
  const step = TICK_STEPS.find((s) => spanMs / s <= maxTicks);
  if (step) return step;
  const largest = TICK_STEPS[TICK_STEPS.length - 1];
  return largest * Math.ceil(spanMs / maxTicks / largest);
}

/** Ticks at round local clock times (…:00, …:10, …) between min and max. */
export function alignedTimeTicks(min, max, stepMs) {
  const localOffset = -new Date(min).getTimezoneOffset() * MINUTE;
  const first = Math.ceil((min + localOffset) / stepMs) * stepMs - localOffset;
  const ticks = [];
  for (let t = first; t <= max; t += stepMs) ticks.push({ value: t });
  return ticks.length >= 2 ? ticks : [{ value: min }, { value: max }];
}

function tickLabel(ms, stepMs, spanMs) {
  const options = { hour: "2-digit", minute: "2-digit" };
  if (stepMs < MINUTE) options.second = "2-digit";
  if (spanMs > 36 * 60 * MINUTE) Object.assign(options, { month: "short", day: "numeric" });
  return new Date(ms).toLocaleString(undefined, options);
}

function cssVar(name) {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
}

export function createHistoryChart(canvas) {
  let series = { label: "", unit: "", decimals: 2 };
  let stepMs = MINUTE;
  let spanMs = 0;

  const chart = new window.Chart(canvas, {
    type: "line",
    data: {
      datasets: [
        { data: [], borderWidth: 2, pointRadius: 2, pointHoverRadius: 5, tension: 0.25, fill: true, spanGaps: false },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      animation: false,
      parsing: false,
      interaction: { mode: "nearest", axis: "x", intersect: false },
      scales: {
        x: {
          type: "linear",
          bounds: "data",
          afterBuildTicks: (axis) => {
            axis.ticks = alignedTimeTicks(axis.min, axis.max, stepMs);
          },
          ticks: { maxRotation: 0, autoSkipPadding: 12, callback: (v) => tickLabel(v, stepMs, spanMs) },
        },
        y: { title: { display: true, text: "" }, grace: "5%" },
      },
      plugins: {
        legend: { display: false },
        tooltip: {
          callbacks: {
            title: (items) => (items.length ? formatDateTime(items[0].parsed.x) : ""),
            label: (item) =>
              `${series.label}: ${item.parsed.y.toFixed(series.decimals)}${series.unit ? ` ${series.unit}` : ""}`,
          },
        },
      },
    },
  });

  function applyTheme() {
    const dataset = chart.data.datasets[0];
    dataset.borderColor = cssVar("--chart-line");
    dataset.pointBackgroundColor = dataset.borderColor;
    dataset.backgroundColor = cssVar("--chart-fill");
    const grid = cssVar("--chart-grid");
    const text = cssVar("--muted");
    for (const axis of [chart.options.scales.x, chart.options.scales.y]) {
      axis.grid = { color: grid };
      axis.border = { color: grid };
      axis.ticks.color = text;
    }
    chart.options.scales.y.title.color = text;
  }

  const darkMode = window.matchMedia("(prefers-color-scheme: dark)");
  const onSchemeChange = () => {
    applyTheme();
    chart.update();
  };
  darkMode.addEventListener("change", onSchemeChange);
  applyTheme();

  return {
    /** points: [{ts, tds_ppm, ph, ...}] sorted by ts; null values become gaps. */
    show(points, next) {
      series = next;
      const first = points[0].ts;
      const last = points[points.length - 1].ts;
      spanMs = Math.max(last - first, SECOND);
      const maxTicks = Math.max(2, Math.floor(canvas.clientWidth / 90));
      stepMs = niceTimeStep(spanMs, maxTicks);

      chart.options.scales.x.min = first;
      chart.options.scales.x.max = last;
      chart.options.scales.y.title.text = next.unit ? `${next.label} (${next.unit})` : next.label;
      chart.data.datasets[0].data = points.map((p) => ({ x: p.ts, y: p[next.key] }));
      chart.update();
    },
    destroy() {
      darkMode.removeEventListener("change", onSchemeChange);
      chart.destroy();
    },
  };
}
