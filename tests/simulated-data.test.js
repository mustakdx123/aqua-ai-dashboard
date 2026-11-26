import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { assertRawData, createDemoSource, DEMO_PATHS, isLocalHost, materialize } from "../js/demo-data.js";
import { computeDeviceState, normalizeHistory, parseCurrent, parseStatus } from "../js/data-model.js";

const file = JSON.parse(readFileSync(new URL("../sample-data/simulated-device-data.json", import.meta.url), "utf8"));
const NOW = Date.UTC(2026, 9, 23, 12, 0, 0);

function stateOf(scenarioId) {
  const device = materialize(file.scenarios[scenarioId].device, NOW);
  return computeDeviceState({
    current: parseCurrent(device.current),
    status: parseStatus(device.status),
    nowMs: NOW,
    offlineAfterMs: 60_000,
  });
}

test("sample file is explicitly marked as RAW DATA", () => {
  assert.equal(file["RAW DATA"], true);
  assert.match(file._warning, /RAW DATA/);
  assert.match(file._warning, /NOT live sensor readings/);
  for (const [id, scenario] of Object.entries(file.scenarios)) {
    assert.ok(scenario.label, `scenario ${id} needs a label`);
  }
  assert.doesNotThrow(() => assertRawData(file));
  assert.throws(() => assertRawData({ ...file, "RAW DATA": false }), /RAW DATA/);
});

test("sample file cannot be imported into Firebase as-is ($ keys are not allowed there)", () => {
  assert.match(JSON.stringify(file.scenarios.online.device), /"\$relativeSeconds"/);
});

test("RAW DATA device names say RAW DATA", () => {
  assert.match(file.scenarios.online.device.info.name, /RAW DATA/);
  assert.match(file.scenarios.offline.device.info.name, /RAW DATA/);
});

test("materialize replaces relative times and leaves everything else alone", () => {
  const out = materialize({ a: { $relativeSeconds: -4 }, b: [1, { $relativeSeconds: 10 }], c: "x" }, NOW);
  assert.deepEqual(out, { a: NOW - 4000, b: [1, NOW + 10_000], c: "x" });
});

test("each scenario produces the state it is named after", () => {
  assert.equal(stateOf("online").state, "online");
  assert.equal(stateOf("offline").state, "offline");
  assert.equal(stateOf("no-data").state, "no-data");
  assert.equal(stateOf("bad-data").state, "unknown");
});

test("online scenario history is usable for the graph", () => {
  const device = materialize(file.scenarios.online.device, NOW);
  const h = normalizeHistory(device.history);
  assert.ok(h.points.length >= 2);
  assert.equal(h.skipped, 0);
  assert.equal(h.invalidValues, 0);
  assert.equal(h.flowUnit, "L/min");
});

test("bad-data scenario is detected as bad, not shown as valid", () => {
  const device = materialize(file.scenarios["bad-data"].device, NOW);
  const current = parseCurrent(device.current);
  assert.equal(current.metrics.ph.status, "invalid");
  assert.equal(current.metrics.tds_ppm.status, "missing");
  assert.deepEqual(current.schema.unknown, ["tds"]);
  assert.equal(normalizeHistory(device.history).points.length, 0);
});

test("demo source delivers data and RAW DATA permission errors through the same interface", async () => {
  const received = {};
  const source = createDemoSource(file, "permission-denied", NOW);
  await Promise.all(
    DEMO_PATHS.map(
      (path) =>
        new Promise((resolve) => {
          source.subscribe(path, () => resolve(), (err) => {
            received[path] = err;
            resolve();
          });
        }),
    ),
  );
  for (const path of DEMO_PATHS) assert.match(received[path].code, /PERMISSION_DENIED/);

  const online = createDemoSource(file, "online", NOW);
  const current = await new Promise((resolve, reject) => online.subscribe("current", resolve, reject));
  assert.equal(current.ts, NOW - 4000);
  assert.throws(() => createDemoSource(file, "nope"), /Unknown/);
});

test("RAW DATA mode is limited to this computer", () => {
  assert.equal(isLocalHost("localhost"), true);
  assert.equal(isLocalHost("127.0.0.1"), true);
  assert.equal(isLocalHost("[::1]"), true);
  assert.equal(isLocalHost("solar-power-desalination.web.app"), false);
  assert.equal(isLocalHost("192.168.1.20"), false);
});
