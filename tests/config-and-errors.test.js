import test from "node:test";
import assert from "node:assert/strict";
import { checkFirebaseConfig, checkSettings, isMissingValue } from "../js/config-check.js";
import { describeAuthError, describeDbError, describeModuleLoadError, isPermissionDenied } from "../js/errors.js";
import { firebaseConfig as shippedConfig } from "../js/firebase-config.js";
import { settings as shippedSettings } from "../js/settings.js";

// Fake but correctly shaped values, used only inside these tests.
const WELL_FORMED = {
  apiKey: `AIza${"x".repeat(35)}`,
  authDomain: "solar-power-desalination.firebaseapp.com",
  databaseURL: "https://solar-power-desalination-default-rtdb.asia-southeast1.firebasedatabase.app",
  projectId: "solar-power-desalination",
  storageBucket: "solar-power-desalination.firebasestorage.app",
  messagingSenderId: "000000000000",
  appId: "1:000000000000:web:0123456789abcdef",
};

const configFilledIn = !isMissingValue(shippedConfig.apiKey) && !isMissingValue(shippedConfig.appId);

test("js/firebase-config.js has a valid databaseURL and projectId", () => {
  const result = checkFirebaseConfig(shippedConfig, { expectedProjectId: "solar-power-desalination" });
  assert.ok(!result.errors.some((e) => e.includes('"databaseURL"')), result.errors.join(" "));
  assert.ok(!result.errors.some((e) => e.includes('"projectId"')), result.errors.join(" "));
});

test(
  "js/firebase-config.js placeholders are reported as missing",
  { skip: configFilledIn && "config has been filled in" },
  () => {
    const result = checkFirebaseConfig(shippedConfig, { expectedProjectId: "solar-power-desalination" });
    assert.equal(result.ok, false);
    for (const key of ["apiKey", "authDomain", "appId"]) {
      assert.ok(result.errors.some((e) => e.includes(`"${key}"`)), `expected an error for ${key}`);
    }
  },
);

test(
  "js/firebase-config.js passes validation once filled in",
  { skip: !configFilledIn && "config still has placeholders (fill it in, then re-run)" },
  () => {
    const result = checkFirebaseConfig(shippedConfig, { expectedProjectId: "solar-power-desalination" });
    assert.deepEqual(result.errors, []);
  },
);

test("a well-formed config passes without warnings", () => {
  const result = checkFirebaseConfig(WELL_FORMED, { expectedProjectId: "solar-power-desalination" });
  assert.deepEqual(result, { ok: true, errors: [], warnings: [] });
});

test("config check catches common copy/paste mistakes", () => {
  assert.equal(checkFirebaseConfig(undefined).ok, false);
  assert.equal(checkFirebaseConfig({ ...WELL_FORMED, databaseURL: "http://x.firebasedatabase.app" }).ok, false);
  assert.equal(checkFirebaseConfig({ ...WELL_FORMED, databaseURL: "https://example.com" }).ok, false);
  assert.equal(checkFirebaseConfig({ ...WELL_FORMED, databaseURL: `${WELL_FORMED.databaseURL}/devices` }).ok, false);
  assert.equal(checkFirebaseConfig({ ...WELL_FORMED, apiKey: "" }).ok, false);

  const wrongProject = checkFirebaseConfig({ ...WELL_FORMED, projectId: "other-project" }, { expectedProjectId: "solar-power-desalination" });
  assert.equal(wrongProject.ok, true);
  assert.ok(wrongProject.warnings.some((w) => w.includes("other-project")));

  const spaces = checkFirebaseConfig({ ...WELL_FORMED, appId: ` ${WELL_FORMED.appId}` });
  assert.ok(spaces.warnings.some((w) => w.includes("extra spaces")));

  assert.ok(checkFirebaseConfig({ ...WELL_FORMED, apiKey: "12345" }).warnings.length > 0);
});

test("isMissingValue recognises placeholders", () => {
  assert.equal(isMissingValue("PASTE_API_KEY_HERE"), true);
  assert.equal(isMissingValue("<your key>"), true);
  assert.equal(isMissingValue("  "), true);
  assert.equal(isMissingValue(undefined), true);
  assert.equal(isMissingValue("solar-power-desalination"), false);
});

test("checkSettings accepts the shipped settings and rejects bad ones", () => {
  assert.deepEqual(checkSettings(shippedSettings), { ok: true, errors: [] });
  assert.equal(shippedSettings.deviceId, "test-device");
  assert.equal(checkSettings({ ...shippedSettings, deviceId: "bad/path" }).ok, false);
  assert.equal(checkSettings({ ...shippedSettings, offlineAfterSeconds: 0 }).ok, false);
  assert.equal(checkSettings({ ...shippedSettings, historyLimit: 1.5 }).ok, false);
  assert.equal(checkSettings(null).ok, false);
});

test("permission-denied database errors are recognised in all SDK spellings", () => {
  assert.equal(isPermissionDenied({ message: "permission_denied at /devices/test-device: Client doesn't have permission" }), true);
  assert.equal(isPermissionDenied({ code: "PERMISSION_DENIED" }), true);
  assert.equal(isPermissionDenied({ message: "network error" }), false);
  assert.equal(describeDbError({ code: "PERMISSION_DENIED" }).kind, "permission-denied");
  assert.equal(describeDbError(new Error("boom")).kind, "error");
  assert.equal(describeDbError(undefined).kind, "error");
});

test("auth errors become plain-language messages", () => {
  assert.equal(describeAuthError({ code: "auth/invalid-credential" }), "Email or password is incorrect.");
  assert.match(describeAuthError({ code: "auth/api-key-not-valid.-please-pass-a-valid-api-key." }), /apiKey/);
  assert.match(describeAuthError({ code: "auth/network-request-failed" }), /internet/);
  assert.match(describeAuthError({ code: "auth/something-new" }), /auth\/something-new/);
  assert.match(describeAuthError(undefined), /Sign-in failed/);
});

test("module load errors explain the likely cause", () => {
  const syntax = new SyntaxError("Unexpected string");
  assert.match(describeModuleLoadError("js/firebase-config.js", syntax), /missing comma/);
  const bare = new TypeError('Failed to resolve module specifier "firebase/app"');
  assert.match(describeModuleLoadError("js/firebase-config.js", bare), /import/);
});
