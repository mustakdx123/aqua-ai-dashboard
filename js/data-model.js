// AQUA-AI — device data model.
//
// Pure functions that parse, validate and describe what the ESP32 writes to
// the Realtime Database (field list: docs/DATABASE_SCHEMA.md). Nothing here
// touches the page or Firebase, so it is unit-tested with Node (tests/).
//
// Rule: if a value is missing, malformed or physically impossible we report
// that. We never substitute, estimate or "fix" a reading.

/** Timestamps earlier than this mean the device clock was never set. */
export const MIN_VALID_TIME_MS = Date.UTC(2020, 0, 1);

/** Device timestamps further than this in the future mean a wrong clock. */
export const MAX_FUTURE_SKEW_MS = 2 * 60 * 1000;

/** Numbers below this are treated as Unix seconds, larger ones as milliseconds. */
const SECONDS_CUTOFF = 1e11;

export const METRICS = {
  tds_ppm: { label: "TDS", unit: "ppm", decimals: 0, min: 0, max: null },
  ph: { label: "pH", unit: "pH", decimals: 2, min: 0, max: 14 },
  turbidity_ntu: { label: "Turbidity", unit: "NTU", decimals: 1, min: 0, max: null },
  // Flow has no fixed unit: the device must send it in `flow_unit`.
  flow_rate: { label: "Flow rate", unit: null, decimals: 2, min: 0, max: null },
};

export const METRIC_KEYS = Object.keys(METRICS);

/** Field names per node. `required` fields are reported when missing. */
export const SCHEMA = {
  info: { expected: ["name", "location", "firmware_version", "firmware", "hardware"], required: [] },
  status: {
    expected: ["wifi_connected", "wifi_rssi", "pump_on", "last_seen", "uptime_s"],
    required: ["wifi_connected", "pump_on", "last_seen"],
  },
  current: { expected: [...METRIC_KEYS, "flow_unit", "ts"], required: [...METRIC_KEYS, "flow_unit", "ts"] },
  history: { expected: [...METRIC_KEYS, "flow_unit", "ts"], required: ["ts"] },
};

export const TIMESTAMP_PROBLEMS = {
  missing: "no timestamp was sent",
  unreadable: "the timestamp is not a number or date",
  "before-2020":
    "the timestamp is before 2020, so the device clock is probably not set (use NTP or the Firebase server timestamp)",
  future: "the timestamp is in the future, so the device clock is wrong",
};

function isPlainObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function shapeProblem(raw) {
  if (raw === null || raw === undefined || isPlainObject(raw)) return null;
  return `expected an object with named fields, but found ${Array.isArray(raw) ? "a list" : `a ${typeof raw}`}`;
}

function cleanText(raw, maxLength) {
  if (typeof raw === "number" && Number.isFinite(raw)) return String(raw);
  if (typeof raw !== "string" || raw.trim() === "") return null;
  return raw.trim().slice(0, maxLength);
}

function preview(raw) {
  const text = JSON.stringify(raw) ?? String(raw);
  return text.length > 30 ? `${text.slice(0, 27)}...` : text;
}

/**
 * Accepts Unix milliseconds (preferred), Unix seconds, numeric strings or
 * ISO date strings. Returns {ms, problem}; problem is null when usable.
 */
export function parseTimestamp(raw) {
  if (raw === undefined || raw === null || raw === "") return { ms: null, problem: "missing" };
  let ms;
  if (typeof raw === "number" || (typeof raw === "string" && /^\s*\d+(\.\d+)?\s*$/.test(raw))) {
    const n = Number(raw);
    if (!Number.isFinite(n)) return { ms: null, problem: "unreadable" };
    ms = n < SECONDS_CUTOFF ? n * 1000 : n;
  } else if (typeof raw === "string") {
    ms = Date.parse(raw);
    if (Number.isNaN(ms)) return { ms: null, problem: "unreadable" };
  } else {
    return { ms: null, problem: "unreadable" };
  }
  if (ms < MIN_VALID_TIME_MS) return { ms, problem: "before-2020" };
  return { ms, problem: null };
}

/** Numbers pass; numeric strings pass with a note; anything else fails. */
export function parseNumber(raw) {
  if (raw === undefined || raw === null || raw === "") return { value: null, problem: "missing", note: null };
  if (typeof raw === "number") {
    return Number.isFinite(raw) ? { value: raw, problem: null, note: null } : { value: null, problem: "not-a-number", note: null };
  }
  if (typeof raw === "string" && raw.trim() !== "" && Number.isFinite(Number(raw))) {
    return { value: Number(raw), problem: null, note: "sent as text instead of a number" };
  }
  return { value: null, problem: "not-a-number", note: null };
}

/** Booleans pass; "on"/"off", "true"/"false", 1/0 pass with a note. */
export function parseBool(raw) {
  if (raw === undefined || raw === null || raw === "") return { value: null, problem: "missing", note: null };
  if (typeof raw === "boolean") return { value: raw, problem: null, note: null };
  const text = String(raw).trim().toLowerCase();
  const note = `sent as ${typeof raw} instead of true/false`;
  if (["true", "on", "1", "yes"].includes(text)) return { value: true, problem: null, note };
  if (["false", "off", "0", "no"].includes(text)) return { value: false, problem: null, note };
  return { value: null, problem: "unreadable", note: null };
}

/**
 * Validates one sensor value against the physically possible range.
 * status: "ok" | "missing" | "invalid".
 */
export function validateMetric(key, raw) {
  const spec = METRICS[key];
  const parsed = parseNumber(raw);
  if (parsed.problem === "missing") return { status: "missing", value: null, message: "not reported by the device", note: null };
  if (parsed.problem) return { status: "invalid", value: null, message: `${preview(raw)} is not a number`, note: null };
  const v = parsed.value;
  const belowMin = spec.min !== null && v < spec.min;
  const aboveMax = spec.max !== null && v > spec.max;
  if (belowMin || aboveMax) {
    const range = spec.max === null ? `${spec.min} or more` : `${spec.min}–${spec.max}`;
    let message = `${v} is outside the possible range (${range})`;
    if (key === "ph") message += "; check the pH calibration in the firmware";
    return { status: "invalid", value: null, message, note: null };
  }
  return { status: "ok", value: v, message: null, note: parsed.note };
}

/** Required fields that are absent, and field names the dashboard does not know. */
export function schemaReport(node, schemaKey) {
  const spec = SCHEMA[schemaKey];
  if (!isPlainObject(node)) return { missing: node == null ? [] : [...spec.required], unknown: [] };
  const keys = Object.keys(node);
  return {
    missing: spec.required.filter((k) => !keys.includes(k)),
    unknown: keys.filter((k) => !spec.expected.includes(k)),
  };
}

/** Parses /devices/<id>/current. */
export function parseCurrent(raw) {
  const node = isPlainObject(raw) ? raw : null;
  const metrics = {};
  for (const key of METRIC_KEYS) metrics[key] = validateMetric(key, node?.[key]);
  return {
    exists: raw !== null && raw !== undefined,
    shapeProblem: shapeProblem(raw),
    metrics,
    flowUnit: cleanText(node?.flow_unit, 16),
    ts: parseTimestamp(node?.ts),
    schema: schemaReport(raw, "current"),
  };
}

/** Parses /devices/<id>/status. */
export function parseStatus(raw) {
  const node = isPlainObject(raw) ? raw : null;
  const rssi = parseNumber(node?.wifi_rssi);
  const uptime = parseNumber(node?.uptime_s);
  return {
    exists: raw !== null && raw !== undefined,
    shapeProblem: shapeProblem(raw),
    wifiConnected: parseBool(node?.wifi_connected),
    wifiRssi: rssi.problem ? null : rssi.value,
    pumpOn: parseBool(node?.pump_on),
    lastSeen: parseTimestamp(node?.last_seen),
    uptimeS: uptime.problem ? null : uptime.value,
    schema: schemaReport(raw, "status"),
  };
}

/** Parses /devices/<id>/info (all fields optional, shown as text). */
export function parseInfo(raw) {
  const node = isPlainObject(raw) ? raw : null;
  return {
    exists: raw !== null && raw !== undefined,
    shapeProblem: shapeProblem(raw),
    name: cleanText(node?.name, 80),
    location: cleanText(node?.location, 80),
    firmwareVersion: cleanText(node?.firmware_version ?? node?.firmware, 40),  // firmware 1.0.0 writes "firmware"
    hardware: cleanText(node?.hardware, 80),
    schema: schemaReport(raw, "info"),
  };
}

/**
 * How old a parsed timestamp is. live = within offlineAfterMs.
 * Small negative ages (device clock slightly ahead) count as zero.
 */
export function readingFreshness(ts, nowMs, offlineAfterMs) {
  if (ts.problem) return { live: false, ageMs: null, problem: ts.problem };
  const age = nowMs - ts.ms;
  if (age < -MAX_FUTURE_SKEW_MS) return { live: false, ageMs: age, problem: "future" };
  const ageMs = Math.max(0, age);
  return { live: ageMs <= offlineAfterMs, ageMs, problem: null };
}

/**
 * Overall device state from the newest valid timestamp in current/status.
 * state: "no-data" | "unknown" | "online" | "offline".
 */
export function computeDeviceState({ current, status, nowMs, offlineAfterMs }) {
  if (!current.exists && !status.exists) {
    return { state: "no-data", lastUpdateMs: null, ageMs: null, reason: "the device has not written any data yet" };
  }
  const valid = [current.ts, status.lastSeen].filter((t) => t.problem === null);
  if (valid.length === 0) {
    const problem = [current.ts, status.lastSeen].find((t) => t.problem !== "missing")?.problem ?? "missing";
    return {
      state: "unknown",
      lastUpdateMs: null,
      ageMs: null,
      reason: `Cannot tell if the device is online: ${TIMESTAMP_PROBLEMS[problem]}.`,
    };
  }
  const newest = valid.reduce((a, b) => (b.ms > a.ms ? b : a));
  const fresh = readingFreshness(newest, nowMs, offlineAfterMs);
  if (fresh.problem === "future") {
    return {
      state: "unknown",
      lastUpdateMs: newest.ms,
      ageMs: fresh.ageMs,
      reason: `Cannot tell if the device is online: ${TIMESTAMP_PROBLEMS.future} (${formatDuration(-fresh.ageMs)} ahead).`,
    };
  }
  return {
    state: fresh.live ? "online" : "offline",
    lastUpdateMs: newest.ms,
    ageMs: fresh.ageMs,
    reason: fresh.live ? null : `no update for ${formatDuration(fresh.ageMs)}`,
  };
}

/**
 * Without a live link to Firebase the dashboard gets no new timestamps, so ageing data says
 * nothing about the device: report "unknown" instead of a false "offline" or "online".
 */
export function applyDashboardLink(device, dashboardConnected) {
  if (dashboardConnected !== false) return device;
  return {
    ...device,
    state: "unknown",
    reason: "This dashboard has lost its connection to Firebase, so the device status cannot be checked. Values below may be old.",
  };
}

/**
 * Turns /devices/<id>/history (object of entries, or a list) into points
 * sorted by time. Entries without a valid `ts` are skipped and counted;
 * invalid sensor values become null (a gap in the graph), never a guess.
 */
export function normalizeHistory(raw, { limit = Infinity } = {}) {
  const result = { points: [], total: 0, skipped: 0, invalidValues: 0, flowUnit: null, unknownFields: [] };
  if (!isPlainObject(raw) && !Array.isArray(raw)) return result;

  const entries = (Array.isArray(raw) ? raw : Object.values(raw)).filter((e) => e !== null && e !== undefined);
  const unknown = new Set();
  let flowUnitTs = -Infinity;
  result.total = entries.length;

  for (const entry of entries) {
    if (!isPlainObject(entry)) {
      result.skipped++;
      continue;
    }
    for (const key of schemaReport(entry, "history").unknown) unknown.add(key);
    const ts = parseTimestamp(entry.ts);
    if (ts.problem) {
      result.skipped++;
      continue;
    }
    const point = { ts: ts.ms };
    for (const key of METRIC_KEYS) {
      const m = validateMetric(key, entry[key]);
      point[key] = m.value;
      if (m.status === "invalid") result.invalidValues++;
    }
    const unit = cleanText(entry.flow_unit, 16);
    if (unit && ts.ms > flowUnitTs) {
      result.flowUnit = unit;
      flowUnitTs = ts.ms;
    }
    result.points.push(point);
  }

  result.points.sort((a, b) => a.ts - b.ts);
  if (result.points.length > limit) result.points = result.points.slice(-limit);
  result.unknownFields = [...unknown];
  return result;
}

/**
 * Compares a valid reading with the reference limits from settings.js.
 * Returns {level: "good"|"warn"|"bad", text} or null when there is no limit.
 */
export function assessReference(key, value, limits) {
  const ref = limits?.[key];
  if (!ref || value === null || value === undefined) return null;
  if (ref.min !== undefined || ref.max !== undefined) {
    const lo = ref.min ?? -Infinity;
    const hi = ref.max ?? Infinity;
    const range = `${ref.min ?? "…"}–${ref.max ?? "…"}`;
    return value >= lo && value <= hi
      ? { level: "good", text: `Within reference range ${range}` }
      : { level: "bad", text: `Outside reference range ${range}` };
  }
  if (ref.acceptableMax === undefined) return null;
  if (value <= ref.acceptableMax) return { level: "good", text: `Within acceptable limit (≤ ${ref.acceptableMax})` };
  if (ref.permissibleMax !== undefined && value <= ref.permissibleMax) {
    return { level: "warn", text: `Above acceptable, within permissible (≤ ${ref.permissibleMax})` };
  }
  return {
    level: "bad",
    text: ref.permissibleMax !== undefined
      ? `Above permissible limit (${ref.permissibleMax})`
      : `Above acceptable limit (${ref.acceptableMax})`,
  };
}

/** Wi-Fi signal label from RSSI in dBm (null when not a plausible RSSI). */
export function describeRssi(dbm) {
  if (typeof dbm !== "number" || !Number.isFinite(dbm) || dbm >= 0) return null;
  if (dbm >= -55) return "Excellent";
  if (dbm >= -67) return "Good";
  if (dbm >= -75) return "Fair";
  return "Weak";
}

export function formatNumber(value, decimals) {
  return Number(value).toFixed(decimals);
}

/** 42000 → "42 s", 600000 → "10 min", 7200000 → "2 h 0 min". */
export function formatDuration(ms) {
  const totalSeconds = Math.max(0, Math.round(ms / 1000));
  if (totalSeconds < 60) return `${totalSeconds} s`;
  const minutes = Math.floor(totalSeconds / 60);
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 48) return `${hours} h ${minutes % 60} min`;
  return `${Math.floor(hours / 24)} days`;
}

export function formatAge(ms) {
  return ms < 1500 ? "just now" : `${formatDuration(ms)} ago`;
}

const DATE_TIME = new Intl.DateTimeFormat(undefined, {
  year: "numeric",
  month: "short",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
});

export function formatDateTime(ms) {
  return DATE_TIME.format(new Date(ms));
}
