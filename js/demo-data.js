// AQUA-AI — RAW DATA data source for local UI testing only.
//
// Loads sample-data/simulated-device-data.json and feeds it to the dashboard
// through the same interface as the real database. It never loads the
// Firebase SDK and never sends anything anywhere. app.js only offers this
// mode when the page is opened from localhost.

export const SAMPLE_DATA_URL = "sample-data/simulated-device-data.json";
export const DEMO_PATHS = ["info", "status", "current", "history"];

export function isLocalHost(hostname) {
  return ["localhost", "127.0.0.1", "[::1]", "::1"].includes(hostname) || hostname.endsWith(".localhost");
}

/**
 * Replaces every {"$relativeSeconds": n} in the sample file with the Unix
 * time (ms) n seconds from nowMs, so the "online" scenario looks recent.
 */
export function materialize(value, nowMs) {
  if (Array.isArray(value)) return value.map((v) => materialize(v, nowMs));
  if (value !== null && typeof value === "object") {
    const keys = Object.keys(value);
    if (keys.length === 1 && keys[0] === "$relativeSeconds") return nowMs + value.$relativeSeconds * 1000;
    return Object.fromEntries(keys.map((k) => [k, materialize(value[k], nowMs)]));
  }
  return value;
}

/** Checks the sample file is explicitly marked as RAW DATA. */
export function assertRawData(file) {
  if (file?.["RAW DATA"] !== true || !file.scenarios || typeof file.scenarios !== "object") {
    throw new Error(`${SAMPLE_DATA_URL} is not marked "RAW DATA": true, so it will not be used.`);
  }
  return file;
}

export async function loadSampleFile(fetchImpl = fetch) {
  const response = await fetchImpl(SAMPLE_DATA_URL, { cache: "no-store" });
  if (!response.ok) throw new Error(`Could not load ${SAMPLE_DATA_URL} (HTTP ${response.status}).`);
  return assertRawData(await response.json());
}

/** Same interface as the Firebase source in app.js, backed by one scenario. */
export function createDemoSource(file, scenarioId, nowMs = Date.now()) {
  const scenario = file.scenarios[scenarioId];
  if (!scenario) throw new Error(`Unknown RAW DATA scenario "${scenarioId}".`);
  const device = materialize(scenario.device ?? {}, nowMs);
  const denied = new Set(scenario.deniedPaths ?? []);

  function later(fn) {
    const timer = setTimeout(fn, 120);
    return () => clearTimeout(timer);
  }

  return {
    kind: "demo",
    subscribe(path, onData, onError) {
      return later(() => {
        if (denied.has(path)) {
          onError({ code: "PERMISSION_DENIED", message: `permission_denied at /${path} (RAW DATA)` });
        } else {
          onData(device[path] ?? null);
        }
      });
    },
    // RAW DATA mode never connects to Firebase.
    watchConnection: (callback) => later(() => callback(false)),
    watchServerOffset: (callback) => later(() => callback(0)),
  };
}
