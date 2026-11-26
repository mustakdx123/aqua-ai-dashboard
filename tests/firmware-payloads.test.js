// Payloads shaped exactly like aqua-ai-esp32.ino writes them (values are test inputs, not readings).
import test from "node:test";
import assert from "node:assert/strict";
import {
  applyDashboardLink,
  computeDeviceState,
  normalizeHistory,
  parseCurrent,
  parseInfo,
  parseStatus,
} from "../js/data-model.js";

const NOW = Date.UTC(2026, 9, 30, 12, 0, 0);
const OFFLINE_MS = 60_000;
const state = (current, status, nowMs = NOW) =>
  computeDeviceState({ current: parseCurrent(current), status: parseStatus(status), nowMs, offlineAfterMs: OFFLINE_MS });

test("heartbeat-only firmware: online, no sensor values, pump unknown", () => {
  const status = parseStatus({ last_seen: NOW - 10_000, wifi_connected: true, wifi_rssi: -61, uptime_s: 120 });
  assert.equal(state(null, { last_seen: NOW - 10_000, wifi_connected: true }).state, "online");
  assert.equal(status.wifiConnected.value, true);
  assert.equal(status.wifiRssi, -61);
  assert.equal(status.pumpOn.value, null, "pump_on is not sent, so it must stay unknown");
  assert.deepEqual(status.schema.unknown, []);
  assert.equal(parseCurrent(null).exists, false);
});

test("partial /current: only calibrated fields are shown, the rest stay missing", () => {
  const current = parseCurrent({ ts: NOW, ph: 7.02 });
  assert.equal(current.metrics.ph.value, 7.02);
  for (const key of ["tds_ppm", "turbidity_ntu", "flow_rate"]) assert.equal(current.metrics[key].status, "missing");
});

test("/info as stored by the firmware: all fields are read, including the 'firmware' key", () => {
  const info = parseInfo({ name: "AQUA-AI Desalination System", hardware: "ESP32 DevKit V1", firmware: "1.0.0" });
  assert.equal(info.exists, true);
  assert.equal(info.name, "AQUA-AI Desalination System");
  assert.equal(info.hardware, "ESP32 DevKit V1");
  assert.equal(info.firmwareVersion, "1.0.0");
  assert.deepEqual(info.schema.unknown, []);
  assert.equal(parseInfo({ firmware_version: "2.0.0", firmware: "1.0.0" }).firmwareVersion, "2.0.0");
  assert.equal(parseInfo(null).exists, false);
});

test("heartbeat older than the limit shows the ESP32 as offline", () => {
  assert.equal(state(null, { last_seen: NOW - OFFLINE_MS - 1 }).state, "offline");
  assert.equal(state(null, { last_seen: NOW - OFFLINE_MS }).state, "online");
});

test("history entries from the firmware become graph points with no invented values", () => {
  const h = normalizeHistory({ a: { ts: NOW, ph: 7.02 } });
  assert.deepEqual(h.points, [{ ts: NOW, tds_ppm: null, ph: 7.02, turbidity_ntu: null, flow_rate: null }]);
  assert.equal(normalizeHistory(null).total, 0);
});

test("lost dashboard connection gives unknown, not a false device offline/online", () => {
  const offline = state(null, { last_seen: NOW - 600_000 });
  const lost = applyDashboardLink(offline, false);
  assert.equal(lost.state, "unknown");
  assert.match(lost.reason, /lost its connection/);
  assert.equal(lost.lastUpdateMs, offline.lastUpdateMs, "last update time is kept");
  assert.equal(applyDashboardLink(offline, true).state, "offline");
  assert.equal(applyDashboardLink(offline, null).state, "offline", "not known yet: leave as measured");
});
