// AQUA-AI — validation for js/firebase-config.js and js/settings.js.
// Runs before anything talks to Firebase, so a half-filled config produces a
// clear "Setup required" screen instead of confusing SDK errors.

const REQUIRED_KEYS = ["apiKey", "authDomain", "databaseURL", "projectId", "appId"];
const PLACEHOLDER = /PASTE_|REPLACE_|YOUR_|<[^>]*>/i;

/** True when a config value is empty or still a placeholder. */
export function isMissingValue(value) {
  return typeof value !== "string" || value.trim() === "" || PLACEHOLDER.test(value);
}

function databaseUrlProblem(value) {
  let url;
  try {
    url = new URL(value.trim());
  } catch {
    return '"databaseURL" is not a valid web address.';
  }
  if (url.protocol !== "https:") return '"databaseURL" must start with https://';
  if (!/(\.firebasedatabase\.app|\.firebaseio\.com)$/.test(url.hostname)) {
    return '"databaseURL" must be a Realtime Database URL ending in .firebasedatabase.app or .firebaseio.com.';
  }
  if (url.pathname !== "/" || url.search || url.hash) {
    return '"databaseURL" must not contain a path — remove everything after ".app".';
  }
  return null;
}

/**
 * Checks the Firebase web config object.
 * @returns {{ok: boolean, errors: string[], warnings: string[]}}
 */
export function checkFirebaseConfig(config, { expectedProjectId } = {}) {
  const errors = [];
  const warnings = [];

  if (!config || typeof config !== "object") {
    errors.push(
      'js/firebase-config.js must export an object named firebaseConfig — keep the line "export const firebaseConfig = {".',
    );
    return { ok: false, errors, warnings };
  }

  for (const key of REQUIRED_KEYS) {
    if (isMissingValue(config[key])) errors.push(`"${key}" is not filled in yet.`);
  }

  if (!isMissingValue(config.databaseURL)) {
    const problem = databaseUrlProblem(config.databaseURL);
    if (problem) errors.push(problem);
  }

  if (!isMissingValue(config.apiKey) && !/^AIza[0-9A-Za-z_-]{35}$/.test(config.apiKey.trim())) {
    warnings.push('"apiKey" does not look like a Firebase Web API key (they start with "AIza" and are 39 characters long). Copy it again.');
  }
  if (!isMissingValue(config.appId) && !/^1:\d+:web:[0-9a-f]+$/i.test(config.appId.trim())) {
    warnings.push('"appId" does not look like a Web app ID ("1:<number>:web:<letters/numbers>"). Make sure you copied the config of the Web app "AQUA-AI-Dashboard".');
  }
  if (expectedProjectId && !isMissingValue(config.projectId) && config.projectId.trim() !== expectedProjectId) {
    warnings.push(`"projectId" is "${config.projectId.trim()}", but this dashboard expects "${expectedProjectId}".`);
  }
  if (
    !isMissingValue(config.projectId) &&
    !isMissingValue(config.databaseURL) &&
    !config.databaseURL.includes(config.projectId.trim())
  ) {
    warnings.push('"databaseURL" does not contain the projectId — check that both come from the same Firebase project.');
  }
  for (const [key, value] of Object.entries(config)) {
    if (typeof value === "string" && value !== value.trim()) {
      warnings.push(`"${key}" has extra spaces at the start or end.`);
    }
  }

  return { ok: errors.length === 0, errors, warnings };
}

/**
 * Checks js/settings.js.
 * @returns {{ok: boolean, errors: string[]}}
 */
export function checkSettings(settings) {
  if (!settings || typeof settings !== "object") {
    return { ok: false, errors: ["js/settings.js must export an object named settings."] };
  }
  const errors = [];
  if (typeof settings.deviceId !== "string" || !/^[A-Za-z0-9_-]{1,64}$/.test(settings.deviceId)) {
    errors.push('settings.deviceId must be a simple name such as "test-device" (letters, numbers, "-" or "_").');
  }
  if (!(Number.isFinite(settings.offlineAfterSeconds) && settings.offlineAfterSeconds >= 5)) {
    errors.push("settings.offlineAfterSeconds must be a number of at least 5.");
  }
  if (!(Number.isInteger(settings.historyLimit) && settings.historyLimit >= 2 && settings.historyLimit <= 5000)) {
    errors.push("settings.historyLimit must be a whole number between 2 and 5000.");
  }
  return { ok: errors.length === 0, errors };
}
