// AQUA-AI dashboard — main script (runs in the browser).
//
// Flow: check settings + Firebase config → load the Firebase SDK → sign in →
// listen to /devices/<deviceId>/{info,status,current,history} → render.
//
// READ-ONLY: this file never writes to the database and has no pump or relay
// controls. Only reading functions are taken from the database SDK.

import { checkFirebaseConfig, checkSettings } from "./config-check.js";
import {
  METRICS,
  METRIC_KEYS,
  TIMESTAMP_PROBLEMS,
  applyDashboardLink,
  assessReference,
  computeDeviceState,
  describeRssi,
  formatAge,
  formatDateTime,
  formatDuration,
  formatNumber,
  normalizeHistory,
  parseCurrent,
  parseInfo,
  parseStatus,
  readingFreshness,
} from "./data-model.js";
import { describeAuthError, describeDbError, describeModuleLoadError } from "./errors.js";
import { createDemoSource, isLocalHost, loadSampleFile } from "./demo-data.js";
import { chartLibraryAvailable, createHistoryChart } from "./history-chart.js";

const FIREBASE_SDK_VERSION = "12.4.0";
const FIREBASE_SDK_URL = `https://www.gstatic.com/firebasejs/${FIREBASE_SDK_VERSION}`;
const PATHS = ["info", "status", "current", "history"];
const SCREENS = ["setup", "login", "dashboard"];

const $ = (id) => document.getElementById(id);

const app = {
  mode: null, // "firebase" | "demo"
  settings: null,
  configCheck: null,
  sdk: { status: "not-loaded", message: "Not loaded." },
  fb: null,
  user: null,
  source: null,
  unsubscribers: [],
  tick: null,
  paths: {},
  history: normalizeHistory(null),
  dashboardConnected: null,
  serverOffsetMs: 0,
  chart: null,
  chartMetric: "tds_ppm",
  sampleFile: null,
  scenarioId: null,
  runtimeErrors: [],
  lastDiagText: "",
};

// ---------------------------------------------------------------- start-up

window.__aquaBooted = true;
boot().catch((err) => {
  console.error(err);
  showSetup("The dashboard could not start", [String(err?.message || err)]);
});

async function boot() {
  $("boot-fallback").hidden = true;
  wireEvents();

  const local = isLocalHost(location.hostname);
  for (const el of document.querySelectorAll("[data-local-only]")) el.hidden = !local;

  let settings;
  try {
    ({ settings } = await import("./settings.js"));
  } catch (err) {
    return showSetup("Settings file problem", [describeModuleLoadError("js/settings.js", err)]);
  }
  const settingsCheck = checkSettings(settings);
  if (!settingsCheck.ok) return showSetup("Settings file problem", settingsCheck.errors);
  app.settings = settings;
  for (const el of document.querySelectorAll("[data-device-path]")) el.textContent = `/${devicePath()}`;
  $("device-id").textContent = settings.deviceId;
  $("reference-source").textContent = settings.referenceLimits?.source
    ? `Reference labels: ${settings.referenceLimits.source} drinking-water limits, for orientation only.`
    : "";

  let firebaseConfig = null;
  try {
    ({ firebaseConfig } = await import("./firebase-config.js"));
    app.configCheck = checkFirebaseConfig(firebaseConfig, { expectedProjectId: settings.expectedProjectId });
  } catch (err) {
    app.configCheck = { ok: false, errors: [describeModuleLoadError("js/firebase-config.js", err)], warnings: [] };
  }

  const demo = new URLSearchParams(location.search).get("demo");
  if (demo !== null && local) return startDemo(demo);

  if (!app.configCheck.ok) {
    return showSetup("Setup required", app.configCheck.errors, app.configCheck.warnings);
  }
  return startFirebase(firebaseConfig);
}

function devicePath() {
  return `devices/${app.settings.deviceId}`;
}

function showScreen(name) {
  for (const screen of SCREENS) $(`screen-${screen}`).hidden = screen !== name;
}

function fillList(list, items) {
  list.replaceChildren(
    ...items.map((text) => {
      const li = document.createElement("li");
      li.textContent = text;
      return li;
    }),
  );
  list.hidden = items.length === 0;
}

function showSetup(title, errors, warnings = []) {
  $("setup-title").textContent = title;
  fillList($("setup-errors"), errors);
  fillList($("setup-warnings"), warnings);
  showScreen("setup");
}

// ---------------------------------------------------------------- Firebase

async function startFirebase(firebaseConfig) {
  app.mode = "firebase";
  showScreen("login");
  setLoginBusy(true, "Connecting to Firebase…");
  if (app.configCheck.warnings.length) {
    $("login-config-warning").hidden = false;
    $("login-config-warning").textContent = `Config warning: ${app.configCheck.warnings.join(" ")}`;
  }

  try {
    const [appSdk, authSdk, dbSdk] = await Promise.all([
      import(`${FIREBASE_SDK_URL}/firebase-app.js`),
      import(`${FIREBASE_SDK_URL}/firebase-auth.js`),
      import(`${FIREBASE_SDK_URL}/firebase-database.js`),
    ]);
    const firebaseApp = appSdk.initializeApp(firebaseConfig);
    const { getAuth, onAuthStateChanged, signInWithEmailAndPassword, signOut } = authSdk;
    const { getDatabase, ref, onValue, query, orderByChild, limitToLast } = dbSdk;
    app.fb = {
      auth: getAuth(firebaseApp),
      db: getDatabase(firebaseApp),
      onAuthStateChanged,
      signInWithEmailAndPassword,
      signOut,
      ref,
      onValue,
      query,
      orderByChild,
      limitToLast,
    };
    app.sdk = { status: "loaded", message: `Firebase JS SDK ${FIREBASE_SDK_VERSION} loaded and initialised.` };
  } catch (err) {
    console.error(err);
    app.sdk = { status: "failed", message: `Could not load or start the Firebase SDK: ${err?.message || err}` };
    setLoginBusy(false);
    setLoginEnabled(false);
    showLoginError(`${app.sdk.message}. Check your internet connection and reload. If it keeps failing, re-check js/firebase-config.js.`);
    return;
  }

  app.fb.onAuthStateChanged(app.fb.auth, (user) => {
    setLoginBusy(false);
    if (user) enterDashboard(user);
    else leaveDashboard();
  });
}

function firebaseSource() {
  const { db, ref, onValue, query, orderByChild, limitToLast } = app.fb;
  const base = devicePath();
  return {
    kind: "firebase",
    subscribe(path, onData, onError) {
      const target =
        path === "history"
          ? query(ref(db, `${base}/history`), orderByChild("ts"), limitToLast(app.settings.historyLimit))
          : ref(db, `${base}/${path}`);
      return onValue(target, (snapshot) => onData(snapshot.val()), onError);
    },
    watchConnection: (callback) => onValue(ref(db, ".info/connected"), (s) => callback(s.val() === true)),
    watchServerOffset: (callback) => onValue(ref(db, ".info/serverTimeOffset"), (s) => callback(Number(s.val()) || 0)),
  };
}

function enterDashboard(user) {
  app.user = user;
  $("login-password").value = "";
  $("user-label").textContent = user.email || "Signed in";
  $("account-email").textContent = user.email || "(no email)";
  $("account-uid").textContent = user.uid;
  $("copy-uid").hidden = false;
  showScreen("dashboard");
  startListening(firebaseSource());
}

function leaveDashboard() {
  stopListening();
  app.user = null;
  showScreen("login");
  $("login-email").focus();
}

// ---------------------------------------------------------------- login form

function setLoginBusy(busy, text) {
  const button = $("login-submit");
  button.disabled = busy;
  button.textContent = busy ? text : "Sign in";
  $("login-email").disabled = busy;
  $("login-password").disabled = busy;
}

function setLoginEnabled(enabled) {
  for (const id of ["login-email", "login-password", "login-submit"]) $(id).disabled = !enabled;
}

function showLoginError(message) {
  const el = $("login-error");
  el.textContent = message;
  el.hidden = false;
}

async function onLoginSubmit(event) {
  event.preventDefault();
  $("login-error").hidden = true;
  const email = $("login-email").value.trim();
  const password = $("login-password").value;
  if (!email || !password) return showLoginError("Enter your email and password.");
  if (!app.fb) return showLoginError("Firebase is not ready yet. Reload the page.");

  setLoginBusy(true, "Signing in…");
  try {
    await app.fb.signInWithEmailAndPassword(app.fb.auth, email, password);
  } catch (err) {
    console.warn("Sign-in failed:", err?.code || err);
    showLoginError(describeAuthError(err));
  } finally {
    setLoginBusy(false);
  }
}

// ---------------------------------------------------------------- RAW DATA mode

async function startDemo(requested) {
  app.mode = "demo";
  document.body.classList.add("is-demo");
  try {
    app.sampleFile = await loadSampleFile();
  } catch (err) {
    return showSetup("RAW DATA could not be loaded", [err.message]);
  }
  const ids = Object.keys(app.sampleFile.scenarios);
  $("demo-scenario").replaceChildren(...ids.map((id) => new Option(app.sampleFile.scenarios[id].label || id, id)));
  $("demo-banner").hidden = false;
  $("user-label").textContent = "RAW DATA (not signed in)";
  $("signout-btn").textContent = "Exit RAW DATA mode";
  $("account-email").textContent = "Not signed in (RAW DATA mode)";
  $("account-uid").textContent = "—";
  showScreen("dashboard");
  switchScenario(ids.includes(requested) ? requested : ids[0]);
}

function switchScenario(id) {
  app.scenarioId = id;
  $("demo-scenario").value = id;
  history.replaceState(null, "", `?demo=${encodeURIComponent(id)}`);
  startListening(createDemoSource(app.sampleFile, id));
}

// ---------------------------------------------------------------- listening

function startListening(source) {
  stopListening();
  app.source = source;
  app.paths = Object.fromEntries(PATHS.map((p) => [p, { status: "waiting", raw: null, error: null }]));
  app.history = normalizeHistory(null);
  app.dashboardConnected = null;
  app.serverOffsetMs = 0;
  app.lastDiagText = "";

  for (const path of PATHS) {
    app.unsubscribers.push(
      source.subscribe(
        path,
        (raw) => onPathData(path, raw),
        (err) => onPathError(path, err),
      ),
    );
  }
  app.unsubscribers.push(
    source.watchConnection((connected) => {
      app.dashboardConnected = connected;
      render();
    }),
    source.watchServerOffset((offset) => {
      app.serverOffsetMs = offset;
      render();
    }),
  );
  app.tick = setInterval(render, 1000);
  render();
  updateChart();
}

function stopListening() {
  for (const off of app.unsubscribers.splice(0)) {
    try {
      off();
    } catch (err) {
      console.warn(err);
    }
  }
  clearInterval(app.tick);
  app.tick = null;
  app.source = null;
  if (app.chart) {
    app.chart.destroy();
    app.chart = null;
  }
}

function onPathData(path, raw) {
  app.paths[path] = { status: "ok", raw, error: null };
  if (path === "history") {
    app.history = normalizeHistory(raw, { limit: app.settings.historyLimit });
    updateChart();
  }
  render();
}

function onPathError(path, err) {
  // Firebase removes a listener after a read error; nothing more arrives for
  // this path until the page is reloaded (for example after changing rules).
  console.warn(`Read of /${devicePath()}/${path} failed:`, err?.message || err);
  app.paths[path] = { status: "error", raw: null, error: describeDbError(err) };
  if (path === "history") updateChart();
  render();
}

// ---------------------------------------------------------------- rendering

function setText(el, text) {
  if (el.textContent !== text) el.textContent = text;
}

function derive() {
  const nowMs = Date.now() + app.serverOffsetMs;
  const offlineAfterMs = app.settings.offlineAfterSeconds * 1000;
  const current = parseCurrent(app.paths.current.raw);
  const status = parseStatus(app.paths.status.raw);
  const info = parseInfo(app.paths.info.raw);
  const measured = computeDeviceState({ current, status, nowMs, offlineAfterMs });
  const device = app.mode === "firebase" ? applyDashboardLink(measured, app.dashboardConnected) : measured;
  return { nowMs, offlineAfterMs, current, status, info, device };
}

function render() {
  if (!app.source) return;
  const d = derive();
  const overall = overallView(d);
  const pill = $("overall-pill");
  pill.dataset.state = overall.state;
  setText(pill, overall.label);
  setText($("last-update"), lastUpdateText(overall, d));
  renderCallout(calloutView(overall, d));
  for (const key of METRIC_KEYS) renderCard(document.querySelector(`[data-metric="${key}"]`), metricView(key, d));
  renderCard($("sys-pump"), pumpView(d));
  renderCard($("sys-wifi"), wifiView(d));
  renderCard($("sys-device-link"), deviceLinkView(d));
  renderCard($("sys-dashboard-link"), dashboardLinkView());
  renderInfo(d);
  renderDiagnostics(d);
}

function overallView(d) {
  const { current, status } = app.paths;
  if (current.status === "waiting" && status.status === "waiting") {
    return { state: "loading", label: app.dashboardConnected === false && app.mode === "firebase" ? "Connecting…" : "Loading…" };
  }
  if (current.status === "error" && status.status === "error") {
    return current.error.kind === "permission-denied"
      ? { state: "denied", label: "Access denied" }
      : { state: "error", label: "Read error" };
  }
  const labels = { online: "Device online", offline: "Device offline", "no-data": "No data yet", unknown: "Status unknown" };
  return { state: d.device.state, label: labels[d.device.state] };
}

function lastUpdateText(overall, d) {
  if (overall.state === "loading") return "—";
  if (overall.state === "denied" || overall.state === "error") return "Unavailable";
  if (d.device.lastUpdateMs === null) return d.device.state === "no-data" ? "Never" : "Unknown (invalid timestamp)";
  const age = d.device.ageMs < 0 ? "in the future" : formatAge(d.device.ageMs);
  return `${formatDateTime(d.device.lastUpdateMs)} (${age})`;
}

function calloutView(overall, d) {
  const where = `/${devicePath()}`;
  const rawDataSuffix = app.mode === "demo" ? " (RAW DATA scenario)" : "";
  switch (overall.state) {
    case "denied":
      return {
        level: "bad",
        title: `Permission denied${rawDataSuffix}`,
        text: `You are signed in, but the database rules do not allow this account to read ${where}. This is expected while the database is in locked mode. See README → "Step 5: Database rules", then reload this page.`,
      };
    case "error":
      return { level: "bad", title: "Could not read device data", text: app.paths.current.error.message };
    case "no-data":
      return {
        level: "info",
        title: `No data yet${rawDataSuffix}`,
        text: `Firebase answered, but nothing has been written to ${where} yet. Readings will appear when the ESP32 starts uploading.`,
      };
    case "offline":
      return {
        level: "warn",
        title: `Device offline${rawDataSuffix}`,
        text: `No update from the device for ${formatDuration(d.device.ageMs)}. The values below are the last ones received, not live readings.`,
      };
    case "unknown":
      return { level: "warn", title: `Device status unknown${rawDataSuffix}`, text: d.device.reason };
    default:
      return null;
  }
}

function renderCallout(view) {
  const box = $("callout");
  box.hidden = !view;
  if (!view) return;
  box.dataset.level = view.level;
  setText($("callout-title"), view.title);
  setText($("callout-text"), view.text);
}

/** view: {state, value, unit?, note, chip?} → a metric or system card. */
function renderCard(card, view) {
  card.dataset.state = view.state;
  setText(card.querySelector(".card-value"), view.value);
  const unit = card.querySelector(".card-unit");
  if (unit) setText(unit, view.unit ?? "");
  setText(card.querySelector(".card-note"), view.note);
  const chip = card.querySelector(".chip");
  if (chip) {
    chip.hidden = !view.chip;
    if (view.chip) {
      chip.dataset.level = view.chip.level;
      setText(chip, view.chip.text);
    }
  }
}

function pathProblemView(path) {
  const p = app.paths[path];
  if (p.status === "waiting") {
    const note = app.mode === "firebase" && app.dashboardConnected === false ? "Waiting for Firebase connection…" : "Loading…";
    return { state: "loading", value: "…", note };
  }
  if (p.status === "error") {
    return {
      state: "error",
      value: "—",
      note: p.error.kind === "permission-denied" ? "Permission denied" : "Could not read data",
    };
  }
  return null;
}

function metricView(key, d) {
  const problem = pathProblemView("current");
  if (problem) return problem;
  if (d.current.shapeProblem) return { state: "error", value: "—", note: `Wrong data format: ${d.current.shapeProblem}` };
  if (!d.current.exists) return { state: "empty", value: "—", note: "No data yet" };

  const metric = d.current.metrics[key];
  if (metric.status === "missing") return { state: "empty", value: "—", note: "No data yet (not reported by the device)" };
  if (metric.status === "invalid") return { state: "error", value: "Invalid", note: `Not shown: ${metric.message}.` };

  const spec = METRICS[key];
  const unit = key === "flow_rate" ? d.current.flowUnit ?? "" : spec.unit;
  const fresh = readingFreshness(d.current.ts, d.nowMs, d.offlineAfterMs);
  let note;
  if (fresh.problem) note = `Time of reading unknown: ${TIMESTAMP_PROBLEMS[fresh.problem]}`;
  else if (fresh.live) note = `Updated ${formatAge(fresh.ageMs)}`;
  else if (d.device.state === "offline") note = `Last known value · ${formatAge(fresh.ageMs)} · device offline`;
  else note = `Reading not updated for ${formatDuration(fresh.ageMs)}`;
  if (key === "flow_rate" && !d.current.flowUnit) note = `Unit not reported by the device · ${note}`;

  return {
    state: fresh.live ? "ok" : "stale",
    value: formatNumber(metric.value, spec.decimals),
    unit,
    note,
    chip: assessReference(key, metric.value, app.settings.referenceLimits),
  };
}

function lastReportedSuffix(d) {
  const fresh = readingFreshness(d.status.lastSeen, d.nowMs, d.offlineAfterMs);
  return fresh.ageMs !== null && fresh.ageMs >= 0 ? ` (${formatAge(fresh.ageMs)})` : "";
}

const UNREADABLE_BOOL_VIEW = { state: "error", value: "Unreadable", note: "Device sent something other than true/false (see Diagnostics)" };

function pumpView(d) {
  const problem = pathProblemView("status");
  if (problem) return problem;
  const pump = d.status.pumpOn;
  if (pump.problem === "unreadable") return UNREADABLE_BOOL_VIEW;
  if (pump.value === null) return { state: "empty", value: "No data yet", note: "Not reported by the device" };
  const label = pump.value ? "Running" : "Stopped";
  if (d.device.state !== "online") {
    return { state: "stale", value: "Unknown", note: `Device not online · last reported: ${label}${lastReportedSuffix(d)}` };
  }
  return { state: pump.value ? "on" : "off", value: label, note: "As reported by the device · display only" };
}

function wifiView(d) {
  const problem = pathProblemView("status");
  if (problem) return problem;
  const wifi = d.status.wifiConnected;
  if (wifi.problem === "unreadable") return UNREADABLE_BOOL_VIEW;
  if (wifi.value === null) return { state: "empty", value: "No data yet", note: "Not reported by the device" };
  const rssi = d.status.wifiRssi;
  const quality = describeRssi(rssi);
  const signal = rssi !== null ? `${rssi} dBm${quality ? ` · ${quality}` : ""}` : "Signal strength not reported";
  const label = wifi.value ? "Connected" : "Disconnected";
  if (d.device.state !== "online") {
    return { state: "stale", value: "Unknown", note: `Device not online · last reported: ${label}${lastReportedSuffix(d)}` };
  }
  return { state: wifi.value ? "on" : "off", value: label, note: signal };
}

function deviceLinkView(d) {
  const { current, status } = app.paths;
  if (current.status === "waiting" && status.status === "waiting") return { state: "loading", value: "…", note: "Loading…" };
  if (current.status === "error" && status.status === "error") {
    return { state: "error", value: "Unknown", note: "Cannot check: no read access" };
  }
  switch (d.device.state) {
    case "online":
      return { state: "on", value: "Sending data", note: `Last update ${formatAge(d.device.ageMs)}` };
    case "offline":
      return { state: "off", value: "No recent data", note: `Last update ${formatAge(d.device.ageMs)}` };
    case "no-data":
      return { state: "empty", value: "Never connected", note: "Nothing written by the device yet" };
    default:
      return { state: "error", value: "Unknown", note: d.device.reason ?? "See Diagnostics" };
  }
}

function dashboardLinkView() {
  if (app.mode === "demo") return { state: "empty", value: "Not used", note: "RAW DATA mode: Firebase is not contacted" };
  if (app.dashboardConnected === true) return { state: "on", value: "Connected", note: "Realtime connection to Firebase is open" };
  if (!navigator.onLine) return { state: "off", value: "Offline", note: "This computer has no network connection" };
  if (app.dashboardConnected === false) return { state: "off", value: "Not connected", note: "Trying to reach Firebase…" };
  return { state: "loading", value: "…", note: "Checking…" };
}

function renderInfo(d) {
  const problem = pathProblemView("info");
  const fields = [
    ["info-name", d.info.name],
    ["info-location", d.info.location],
    ["info-firmware", d.info.firmwareVersion],
    ["info-hardware", d.info.hardware],
  ];
  for (const [id, value] of fields) setText($(id), value ?? "—");
  let note = "";
  if (problem) note = problem.note;
  else if (!d.info.exists) note = "No device info yet.";
  else if (d.info.shapeProblem) note = `Wrong data format: ${d.info.shapeProblem}.`;
  setText($("info-note"), note);
  $("info-note").hidden = note === "";
}

// ---------------------------------------------------------------- history graph

function chartMessage(text) {
  $("chart-wrap").hidden = true;
  const empty = $("chart-empty");
  empty.hidden = false;
  setText(empty, text);
  setText($("chart-meta"), "");
}

function updateChart() {
  const p = app.paths.history;
  if (!p || p.status === "waiting") return chartMessage("Loading history…");
  if (p.status === "error") {
    return chartMessage(
      p.error.kind === "permission-denied" ? "History unavailable: permission denied." : `History could not be read. ${p.error.message}`,
    );
  }
  const h = app.history;
  if (h.total === 0) {
    return chartMessage(`No history data yet. The graph appears once the device writes entries to /${devicePath()}/history.`);
  }

  const key = app.chartMetric;
  const spec = METRICS[key];
  const valid = h.points.filter((pt) => pt[key] !== null);
  if (valid.length < 2) {
    return chartMessage(
      `Not enough ${spec.label} history for a graph yet (${valid.length} valid point${valid.length === 1 ? "" : "s"}, at least 2 needed).`,
    );
  }
  if (!chartLibraryAvailable()) {
    return chartMessage(`The chart library (Chart.js) could not be loaded. Check your internet connection and reload. ${valid.length} history points are available.`);
  }

  $("chart-empty").hidden = true;
  $("chart-wrap").hidden = false;
  if (!app.chart) app.chart = createHistoryChart($("history-canvas"));
  const flowUnit = h.flowUnit ?? parseCurrent(app.paths.current.raw).flowUnit;
  const unit = key === "flow_rate" ? flowUnit ?? "unit not reported" : spec.unit;
  app.chart.show(h.points, { key, label: spec.label, unit, decimals: spec.decimals });
  $("history-canvas").setAttribute(
    "aria-label",
    `${spec.label} history graph, ${valid.length} points from ${formatDateTime(valid[0].ts)} to ${formatDateTime(valid[valid.length - 1].ts)}.`,
  );

  const parts = [`${valid.length} points`, `${formatDateTime(valid[0].ts)} – ${formatDateTime(valid[valid.length - 1].ts)}`];
  if (h.skipped) parts.push(`${h.skipped} entr${h.skipped === 1 ? "y" : "ies"} skipped (no valid timestamp)`);
  setText($("chart-meta"), parts.join(" · "));
}

function selectChartMetric(key) {
  app.chartMetric = key;
  for (const tab of document.querySelectorAll("[data-chart-metric]")) {
    tab.setAttribute("aria-selected", String(tab.dataset.chartMetric === key));
  }
  updateChart();
}

// ---------------------------------------------------------------- diagnostics

function diagnosticsRows(d) {
  const rows = [];
  const add = (level, label, detail) => rows.push({ level, label, detail });
  const base = `/${devicePath()}`;

  if (app.mode === "demo") {
    add("warn", "Data source", `RAW DATA sample data, scenario "${app.scenarioId}". Nothing is read from or sent to Firebase.`);
  }

  const cc = app.configCheck;
  if (!cc) add("info", "Firebase config", "Not checked.");
  else if (!cc.ok) add("error", "Firebase config", cc.errors.join(" "));
  else if (cc.warnings.length) add("warn", "Firebase config", cc.warnings.join(" "));
  else add("ok", "Firebase config", "All required values are filled in (js/firebase-config.js).");

  if (app.mode === "firebase") {
    add(app.sdk.status === "loaded" ? "ok" : "error", "Firebase SDK", app.sdk.message);
    add(app.user ? "ok" : "info", "Signed in", app.user ? `${app.user.email ?? "(no email)"} · UID ${app.user.uid}` : "No");
    const link = dashboardLinkView();
    add(link.state === "on" ? "ok" : link.state === "loading" ? "info" : "warn", "Dashboard ↔ Firebase", `${link.value}. ${link.note}.`);
    if (Math.abs(app.serverOffsetMs) > 5000) {
      add("info", "Computer clock", `This computer's clock differs from Firebase by ${formatDuration(Math.abs(app.serverOffsetMs))}; the dashboard corrects for it.`);
    }
  }

  for (const path of PATHS) {
    const p = app.paths[path];
    const label = `Read ${base}/${path}`;
    if (p.status === "waiting") add("info", label, "Waiting for an answer…");
    else if (p.status === "error") add("error", label, `${p.error.message} Reload the page after changing the rules.`);
    else if (p.raw === null) add("warn", label, "Allowed, but there is no data at this path yet.");
    else add("ok", label, "Allowed, data received.");
  }

  const timestamps = [
    ["current/ts", d.current.ts, d.current.exists],
    ["status/last_seen", d.status.lastSeen, d.status.exists],
  ];
  for (const [field, ts, exists] of timestamps) {
    if (!exists) continue;
    if (ts.problem) add("warn", `Timestamp ${field}`, `Not usable: ${TIMESTAMP_PROBLEMS[ts.problem]}.`);
    else add("ok", `Timestamp ${field}`, formatDateTime(ts.ms));
  }
  if (d.device.state === "unknown" && d.device.reason) add("warn", "Online check", d.device.reason);

  const nodes = [
    ["info", d.info],
    ["status", d.status],
    ["current", d.current],
  ];
  for (const [name, parsed] of nodes) {
    if (!parsed.exists) continue;
    if (parsed.shapeProblem) {
      add("error", `Fields in ${name}`, `Wrong format: ${parsed.shapeProblem}.`);
      continue;
    }
    const { missing, unknown } = parsed.schema;
    if (!missing.length && !unknown.length) {
      add("ok", `Fields in ${name}`, "Match docs/DATABASE_SCHEMA.md.");
      continue;
    }
    const parts = [];
    if (missing.length) parts.push(`missing: ${missing.join(", ")}`);
    if (unknown.length) parts.push(`not recognised: ${unknown.join(", ")}`);
    add("warn", `Fields in ${name}`, `${parts.join("; ")}. Compare the firmware with docs/DATABASE_SCHEMA.md.`);
  }

  if (d.current.exists && !d.current.shapeProblem) {
    for (const key of METRIC_KEYS) {
      const m = d.current.metrics[key];
      if (m.status === "invalid") add("error", `Value current/${key}`, `${m.message}.`);
      else if (m.note) add("warn", `Value current/${key}`, `Shown, but ${m.note}.`);
    }
    if (d.current.metrics.flow_rate.status === "ok" && !d.current.flowUnit) {
      add("warn", "Value current/flow_unit", "Missing, so flow rate is shown without a unit.");
    }
  }
  if (d.status.exists) {
    for (const [field, parsed] of [["pump_on", d.status.pumpOn], ["wifi_connected", d.status.wifiConnected]]) {
      if (parsed.problem === "unreadable") add("error", `Value status/${field}`, "Unreadable; expected true or false.");
      else if (parsed.note) add("warn", `Value status/${field}`, `Shown, but ${parsed.note}.`);
    }
  }

  const hp = app.paths.history;
  if (hp?.status === "ok" && hp.raw !== null) {
    const h = app.history;
    const parts = [`${h.points.length} usable of ${h.total} entries (limit ${app.settings.historyLimit})`];
    if (h.skipped) parts.push(`${h.skipped} skipped because "ts" is missing or invalid`);
    if (h.invalidValues) parts.push(`${h.invalidValues} impossible values left out of the graph`);
    if (h.unknownFields.length) parts.push(`fields not recognised: ${h.unknownFields.join(", ")}`);
    add(h.skipped || h.invalidValues || h.unknownFields.length ? "warn" : "ok", "History entries", `${parts.join("; ")}.`);
  }

  add(chartLibraryAvailable() ? "ok" : "warn", "Chart library", chartLibraryAvailable() ? "Chart.js loaded." : "Chart.js did not load (CDN unreachable?). Readings still work.");
  add(navigator.onLine ? "ok" : "error", "Browser network", navigator.onLine ? "Online." : "This computer reports no network connection.");
  for (const message of app.runtimeErrors) add("error", "Script error", message);
  return rows;
}

function renderDiagnostics(d) {
  const rows = diagnosticsRows(d);
  const text = rows.map((r) => `[${r.level.toUpperCase()}] ${r.label}: ${r.detail}`).join("\n");
  if (text === app.lastDiagText) return;
  app.lastDiagText = text;

  $("diag-list").replaceChildren(
    ...rows.map((row) => {
      const li = document.createElement("li");
      li.dataset.level = row.level;
      const badge = document.createElement("span");
      badge.className = "diag-badge";
      badge.textContent = { ok: "OK", warn: "Check", error: "Problem", info: "Info" }[row.level];
      const label = document.createElement("span");
      label.className = "diag-label";
      label.textContent = row.label;
      const detail = document.createElement("span");
      detail.className = "diag-detail";
      detail.textContent = row.detail;
      li.append(badge, label, detail);
      return li;
    }),
  );
  const problems = rows.filter((r) => r.level === "error").length;
  const checks = rows.filter((r) => r.level === "warn").length;
  $("diag-summary").textContent =
    problems || checks
      ? `${problems} problem${problems === 1 ? "" : "s"}, ${checks} item${checks === 1 ? "" : "s"} to check`
      : "No problems found";
}

function diagnosticsReport() {
  const header = [
    "AQUA-AI dashboard diagnostics",
    `Generated: ${new Date().toISOString()}`,
    `Mode: ${app.mode === "demo" ? `RAW DATA (${app.scenarioId})` : "Firebase"}`,
    `Device path: /${devicePath()}`,
    `Page: ${location.origin}${location.pathname}`,
    "",
  ];
  // The email address is left out on purpose; the UID is needed for the rules.
  return header.join("\n") + app.lastDiagText.replace(/Signed in: [^\n]*· UID/, "Signed in: UID");
}

async function copyText(text, button) {
  const original = button.textContent;
  try {
    await navigator.clipboard.writeText(text);
    button.textContent = "Copied";
  } catch {
    button.textContent = "Copy failed: select and copy manually";
  }
  setTimeout(() => {
    button.textContent = original;
  }, 2000);
}

// ---------------------------------------------------------------- events

function wireEvents() {
  $("login-form").addEventListener("submit", onLoginSubmit);
  $("login-show-password").addEventListener("change", (e) => {
    $("login-password").type = e.target.checked ? "text" : "password";
  });
  for (const button of document.querySelectorAll("[data-open-demo]")) {
    button.addEventListener("click", () => {
      location.search = "?demo=online";
    });
  }
  $("demo-scenario").addEventListener("change", (e) => switchScenario(e.target.value));
  $("signout-btn").addEventListener("click", async () => {
    if (app.mode === "demo") {
      location.href = location.pathname;
      return;
    }
    stopListening();
    try {
      await app.fb?.signOut(app.fb.auth);
    } catch (err) {
      console.warn("Sign-out failed:", err);
    }
  });
  for (const tab of document.querySelectorAll("[data-chart-metric]")) {
    tab.addEventListener("click", () => selectChartMetric(tab.dataset.chartMetric));
  }
  $("copy-uid").addEventListener("click", (e) => copyText(app.user?.uid ?? "", e.currentTarget));
  $("copy-diagnostics").addEventListener("click", (e) => copyText(diagnosticsReport(), e.currentTarget));
  window.addEventListener("online", render);
  window.addEventListener("offline", render);
  window.addEventListener("error", (e) => recordRuntimeError(e.message));
  window.addEventListener("unhandledrejection", (e) => recordRuntimeError(e.reason?.message || String(e.reason)));
}

function recordRuntimeError(message) {
  app.runtimeErrors = [...app.runtimeErrors, String(message)].slice(-5);
  try {
    render();
  } catch (err) {
    console.error(err); // never let the error handler raise another error event
  }
}
