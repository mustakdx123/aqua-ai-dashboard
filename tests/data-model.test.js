import test from "node:test";
import assert from "node:assert/strict";
import {
  MIN_VALID_TIME_MS,
  assessReference,
  computeDeviceState,
  describeRssi,
  formatAge,
  formatDuration,
  normalizeHistory,
  parseBool,
  parseCurrent,
  parseStatus,
  parseTimestamp,
  readingFreshness,
  validateMetric,
} from "../js/data-model.js";

const NOW = Date.UTC(2026, 9, 23, 12, 0, 0);
const OFFLINE_MS = 60_000;

test("parseTimestamp accepts milliseconds, seconds, numeric strings and ISO dates", () => {
  assert.deepEqual(parseTimestamp(NOW), { ms: NOW, problem: null });
  assert.deepEqual(parseTimestamp(NOW / 1000), { ms: NOW, problem: null });
  assert.deepEqual(parseTimestamp(String(NOW)), { ms: NOW, problem: null });
  assert.deepEqual(parseTimestamp("2026-10-23T12:00:00Z"), { ms: NOW, problem: null });
});

test("parseTimestamp reports missing, unreadable and unset-clock values", () => {
  assert.equal(parseTimestamp(undefined).problem, "missing");
  assert.equal(parseTimestamp(null).problem, "missing");
  assert.equal(parseTimestamp("").problem, "missing");
  assert.equal(parseTimestamp("yesterday").problem, "unreadable");
  assert.equal(parseTimestamp({ ".sv": "timestamp" }).problem, "unreadable");
  // millis() since boot, e.g. 845 s of uptime, must not be taken as a real date
  assert.equal(parseTimestamp(845123).problem, "before-2020");
  assert.equal(parseTimestamp(MIN_VALID_TIME_MS - 1).problem, "before-2020");
});

test("validateMetric never turns an impossible pH into a reading", () => {
  assert.deepEqual(validateMetric("ph", 7.02), { status: "ok", value: 7.02, message: null, note: null });
  const tooHigh = validateMetric("ph", 19.6);
  assert.equal(tooHigh.status, "invalid");
  assert.equal(tooHigh.value, null);
  assert.match(tooHigh.message, /0–14/);
  assert.equal(validateMetric("ph", -0.1).status, "invalid");
  assert.equal(validateMetric("ph", 0).status, "ok");
  assert.equal(validateMetric("ph", 14).status, "ok");
});

test("validateMetric handles missing, text and non-numeric values", () => {
  assert.equal(validateMetric("tds_ppm", undefined).status, "missing");
  assert.equal(validateMetric("tds_ppm", -5).status, "invalid");
  assert.equal(validateMetric("tds_ppm", "abc").status, "invalid");
  assert.equal(validateMetric("tds_ppm", NaN).status, "invalid");
  assert.equal(validateMetric("tds_ppm", { value: 3 }).status, "invalid");
  const text = validateMetric("turbidity_ntu", "1.2");
  assert.equal(text.status, "ok");
  assert.equal(text.value, 1.2);
  assert.match(text.note, /text/);
  // large TDS (e.g. sea water) is allowed: no artificial upper limit
  assert.equal(validateMetric("tds_ppm", 35000).status, "ok");
});

test("parseBool accepts booleans and common text forms, rejects others", () => {
  assert.deepEqual(parseBool(true), { value: true, problem: null, note: null });
  assert.equal(parseBool("ON").value, true);
  assert.equal(parseBool(0).value, false);
  assert.equal(parseBool("maybe").problem, "unreadable");
  assert.equal(parseBool(undefined).problem, "missing");
});

test("parseCurrent reports schema mismatches instead of guessing field names", () => {
  const parsed = parseCurrent({ tds: 205.4, ph: 7.1, ts: NOW });
  assert.equal(parsed.metrics.tds_ppm.status, "missing");
  assert.deepEqual(parsed.schema.unknown, ["tds"]);
  assert.ok(parsed.schema.missing.includes("tds_ppm"));
  assert.ok(parsed.schema.missing.includes("flow_unit"));
  assert.equal(parsed.flowUnit, null);
});

test("parseCurrent flags a node that is not an object", () => {
  const parsed = parseCurrent(42);
  assert.equal(parsed.exists, true);
  assert.match(parsed.shapeProblem, /number/);
  assert.equal(parseCurrent(null).exists, false);
  assert.equal(parseCurrent(null).shapeProblem, null);
});

test("parseCurrent keeps the device-supplied flow unit", () => {
  const parsed = parseCurrent({ flow_rate: 1.3, flow_unit: " mL/min ", ts: NOW });
  assert.equal(parsed.flowUnit, "mL/min");
  assert.equal(parsed.metrics.flow_rate.value, 1.3);
});

test("computeDeviceState: no data, online, offline", () => {
  const empty = { current: parseCurrent(null), status: parseStatus(null), nowMs: NOW, offlineAfterMs: OFFLINE_MS };
  assert.equal(computeDeviceState(empty).state, "no-data");

  const fresh = computeDeviceState({
    current: parseCurrent({ ts: NOW - 5_000 }),
    status: parseStatus({ last_seen: NOW - 20_000 }),
    nowMs: NOW,
    offlineAfterMs: OFFLINE_MS,
  });
  assert.equal(fresh.state, "online");
  assert.equal(fresh.lastUpdateMs, NOW - 5_000);

  const old = computeDeviceState({
    current: parseCurrent({ ts: NOW - 25 * 60_000 }),
    status: parseStatus(null),
    nowMs: NOW,
    offlineAfterMs: OFFLINE_MS,
  });
  assert.equal(old.state, "offline");
  assert.equal(old.ageMs, 25 * 60_000);
});

test("computeDeviceState: unknown when timestamps are unusable or in the future", () => {
  const unset = computeDeviceState({
    current: parseCurrent({ ts: 845123 }),
    status: parseStatus({ last_seen: 845123 }),
    nowMs: NOW,
    offlineAfterMs: OFFLINE_MS,
  });
  assert.equal(unset.state, "unknown");
  assert.match(unset.reason, /before 2020/);

  const future = computeDeviceState({
    current: parseCurrent({ ts: NOW + 60 * 60_000 }),
    status: parseStatus(null),
    nowMs: NOW,
    offlineAfterMs: OFFLINE_MS,
  });
  assert.equal(future.state, "unknown");
  assert.match(future.reason, /future/);

  // a few seconds of clock difference is tolerated
  const slightlyAhead = computeDeviceState({
    current: parseCurrent({ ts: NOW + 3_000 }),
    status: parseStatus(null),
    nowMs: NOW,
    offlineAfterMs: OFFLINE_MS,
  });
  assert.equal(slightlyAhead.state, "online");
});

test("readingFreshness reports live, stale and invalid timestamps", () => {
  assert.equal(readingFreshness(parseTimestamp(NOW - 1000), NOW, OFFLINE_MS).live, true);
  assert.equal(readingFreshness(parseTimestamp(NOW - 120_000), NOW, OFFLINE_MS).live, false);
  assert.equal(readingFreshness(parseTimestamp(undefined), NOW, OFFLINE_MS).problem, "missing");
});

test("normalizeHistory sorts, skips entries without valid ts, and keeps gaps", () => {
  const h = normalizeHistory(
    {
      b: { ts: NOW - 1000, tds_ppm: 200, ph: 7.1, flow_unit: "L/min" },
      a: { ts: NOW - 2000, tds_ppm: 199, ph: 21 },
      c: { timestamp: NOW, tds_ppm: 201 },
      d: "garbage",
    },
    { limit: 10 },
  );
  assert.equal(h.total, 4);
  assert.equal(h.skipped, 2);
  assert.equal(h.invalidValues, 1);
  assert.deepEqual(h.points.map((p) => p.ts), [NOW - 2000, NOW - 1000]);
  assert.equal(h.points[0].ph, null, "impossible pH becomes a gap, not a value");
  assert.equal(h.points[1].ph, 7.1);
  assert.equal(h.flowUnit, "L/min");
  assert.deepEqual(h.unknownFields, ["timestamp"]);
});

test("normalizeHistory applies the limit to the newest entries and accepts lists", () => {
  const list = [null, { ts: NOW - 3000 }, { ts: NOW - 2000 }, { ts: NOW - 1000 }];
  const h = normalizeHistory(list, { limit: 2 });
  assert.equal(h.total, 3);
  assert.deepEqual(h.points.map((p) => p.ts), [NOW - 2000, NOW - 1000]);
  assert.deepEqual(normalizeHistory(null).points, []);
  assert.deepEqual(normalizeHistory("text").points, []);
});

test("assessReference compares against the configured limits only", () => {
  const limits = {
    tds_ppm: { acceptableMax: 500, permissibleMax: 2000 },
    ph: { min: 6.5, max: 8.5 },
  };
  assert.equal(assessReference("tds_ppm", 200, limits).level, "good");
  assert.equal(assessReference("tds_ppm", 800, limits).level, "warn");
  assert.equal(assessReference("tds_ppm", 2500, limits).level, "bad");
  assert.equal(assessReference("ph", 7.0, limits).level, "good");
  assert.equal(assessReference("ph", 9.1, limits).level, "bad");
  assert.equal(assessReference("flow_rate", 1.2, limits), null);
  assert.equal(assessReference("ph", 7.0, null), null);
  assert.equal(assessReference("ph", null, limits), null);
});

test("formatting helpers", () => {
  assert.equal(formatDuration(42_000), "42 s");
  assert.equal(formatDuration(10 * 60_000), "10 min");
  assert.equal(formatDuration(125 * 60_000), "2 h 5 min");
  assert.equal(formatDuration(3 * 24 * 3600_000), "3 days");
  assert.equal(formatAge(500), "just now");
  assert.equal(formatAge(30_000), "30 s ago");
  assert.equal(describeRssi(-50), "Excellent");
  assert.equal(describeRssi(-80), "Weak");
  assert.equal(describeRssi(10), null);
  assert.equal(describeRssi(null), null);
});
