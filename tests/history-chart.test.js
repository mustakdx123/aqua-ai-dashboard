import test from "node:test";
import assert from "node:assert/strict";
import { alignedTimeTicks, chartLibraryAvailable, niceTimeStep } from "../js/history-chart.js";

const MINUTE = 60_000;

test("niceTimeStep picks a round step that fits the available labels", () => {
  assert.equal(niceTimeStep(30 * MINUTE, 6), 5 * MINUTE);
  assert.equal(niceTimeStep(30 * MINUTE, 3), 10 * MINUTE);
  assert.equal(niceTimeStep(20_000, 6), 5_000);
  assert.equal(niceTimeStep(6 * 60 * MINUTE, 4), 2 * 60 * MINUTE);
  assert.ok(niceTimeStep(365 * 24 * 60 * MINUTE, 6) >= 7 * 24 * 60 * MINUTE);
});

test("alignedTimeTicks places ticks on round local clock times inside the range", () => {
  const min = new Date(2026, 9, 23, 19, 41, 48).getTime(); // local time
  const max = new Date(2026, 9, 23, 20, 10, 48).getTime();
  const ticks = alignedTimeTicks(min, max, 10 * MINUTE).map((t) => new Date(t.value));
  assert.deepEqual(
    ticks.map((d) => `${d.getHours()}:${String(d.getMinutes()).padStart(2, "0")}`),
    ["19:50", "20:00", "20:10"],
  );
});

test("alignedTimeTicks falls back to the range ends for very short ranges", () => {
  assert.deepEqual(alignedTimeTicks(1000, 2000, 10 * MINUTE), [{ value: 1000 }, { value: 2000 }]);
});

test("chart library check is false outside a browser", () => {
  assert.equal(chartLibraryAvailable(), false);
});
