// Static checks on the source files: read-only, no secrets, pinned CDN
// versions, valid JSON, safe proposed rules, and correct syntax.

import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (path) => readFileSync(join(ROOT, path), "utf8");

function listFiles(dir) {
  return readdirSync(join(ROOT, dir)).flatMap((name) => {
    const rel = join(dir, name);
    if (name === "node_modules" || name.startsWith(".")) return [];
    return statSync(join(ROOT, rel)).isDirectory() ? listFiles(rel) : [rel];
  });
}

const jsFiles = listFiles("js").filter((f) => f.endsWith(".js"));
const allTextFiles = listFiles(".").filter((f) => /\.(js|html|css|json|md|py|bat)$/.test(f));

test("every JavaScript file has valid syntax", () => {
  for (const file of [...jsFiles, ...listFiles("tests")]) {
    execFileSync(process.execPath, ["--check", join(ROOT, file)], { stdio: "pipe" });
  }
});

test("dashboard is read-only: only reading functions come from the database SDK", () => {
  const appJs = read("js/app.js");
  const destructured = [...appJs.matchAll(/const \{([^}]*)\} = dbSdk;/g)];
  assert.equal(destructured.length, 1, "database SDK functions must be picked in exactly one place");
  const names = destructured[0][1].split(",").map((s) => s.trim()).filter(Boolean);
  const allowed = new Set(["getDatabase", "ref", "onValue", "query", "orderByChild", "limitToLast", "orderByKey", "get"]);
  for (const name of names) assert.ok(allowed.has(name), `database function "${name}" is not a read-only function`);
  assert.equal((appJs.match(/\bdbSdk\b/g) ?? []).length, 2, "dbSdk must not be used anywhere else");
});

test("no database write, account-creation or admin APIs appear in the dashboard code", () => {
  const forbidden = [
    /\brunTransaction\b/,
    /\bonDisconnect\b/,
    /\bserverTimestamp\b/,
    /\bcreateUserWithEmailAndPassword\b/,
    /\bdeleteUser\b/,
    /\bupdatePassword\b/,
    /firebase-admin/,
    /\b(set|push|update|remove)\(\s*(ref|child)\(/,
  ];
  for (const file of jsFiles) {
    const source = read(file);
    for (const pattern of forbidden) assert.doesNotMatch(source, pattern, `${file} matches ${pattern}`);
  }
});

test("no pump or relay control exists in the page", () => {
  const html = read("index.html");
  assert.doesNotMatch(html, /<button[^>]*>(?:[^<]*)(start|stop|toggle|turn)\s+(pump|relay)/i);
  assert.doesNotMatch(html, /<input[^>]*type="(checkbox|range)"[^>]*(pump|relay)/i);
  const withoutComments = (source) => source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
  for (const file of jsFiles) assert.doesNotMatch(withoutComments(read(file)), /relay/i, `${file} has relay code`);
});

test("data from the database is never written as HTML", () => {
  for (const file of jsFiles) {
    assert.doesNotMatch(read(file), /\.(innerHTML|outerHTML)\s*=|insertAdjacentHTML|document\.write/, file);
  }
});

test("no secrets or credentials in any project file", () => {
  const patterns = [
    /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
    /"private_key"\s*:/,
    /"client_secret"\s*:/,
    /firebase-adminsdk/,
    /\bpassword\s*[:=]\s*["'][^"']{3,}["']/i,
    /\bAIza[0-9A-Za-z_-]{35}\b/, // a real-looking API key should only ever be in firebase-config.js
  ];
  for (const file of allTextFiles) {
    if (file.startsWith("tests")) continue; // tests build fake keys on purpose
    const source = read(file);
    for (const pattern of patterns) {
      if (pattern.source.startsWith("\\bAIza") && file === join("js", "firebase-config.js")) continue;
      assert.doesNotMatch(source, pattern, `${file} matches ${pattern}`);
    }
  }
});

test("CDN libraries are pinned to exact versions", () => {
  const html = read("index.html");
  assert.match(html, /chart\.js@\d+\.\d+\.\d+\//);
  assert.match(html, /integrity="sha384-[A-Za-z0-9+/=]+"/);
  assert.doesNotMatch(html, /@latest/);
  assert.match(read("js/app.js"), /FIREBASE_SDK_VERSION = "\d+\.\d+\.\d+"/);
});

test("every local file referenced by index.html exists", () => {
  const html = read("index.html");
  const refs = [...html.matchAll(/(?:src|href)="([^"#:]+)"/g)].map((m) => m[1]);
  assert.ok(refs.length >= 3);
  for (const ref of refs) assert.ok(existsSync(join(ROOT, ref)), `missing file: ${ref}`);
});

test("every element id used by app.js exists in index.html", () => {
  const html = read("index.html");
  const ids = new Set([...read("js/app.js").matchAll(/\$\("([a-z0-9-]+)"\)/g)].map((m) => m[1]));
  for (const id of ids) assert.match(html, new RegExp(`id="${id}"`), `index.html has no element with id="${id}"`);
  for (const screen of ["setup", "login", "dashboard"]) assert.match(html, new RegExp(`id="screen-${screen}"`));
});

test("all JSON files are valid", () => {
  for (const file of allTextFiles.filter((f) => f.endsWith(".json"))) {
    assert.doesNotThrow(() => JSON.parse(read(file)), `${file} is not valid JSON`);
  }
});

test("proposed database rules stay locked by default and are not permissive", () => {
  const rules = JSON.parse(read("docs/database.rules.proposed.json")).rules;
  assert.equal(rules[".read"], false);
  assert.equal(rules[".write"], false);

  const all = [];
  (function walk(node, path) {
    for (const [key, value] of Object.entries(node)) {
      if (key === ".read" || key === ".write") all.push({ path: `${path}/${key}`, rule: value });
      else if (value && typeof value === "object" && !Array.isArray(value)) walk(value, `${path}/${key}`);
    }
  })(rules, "");

  for (const { path, rule } of all) {
    if (path === "/.read" || path === "/.write") continue;
    assert.equal(typeof rule, "string", `${path} must be an expression`);
    assert.notEqual(rule.trim(), "true", `${path} allows everyone`);
    assert.notEqual(rule.replace(/\s/g, ""), "auth!=null", `${path} allows every signed-in user`);
    assert.match(rule, /auth\.uid ===/, `${path} must check a specific UID`);
  }
  // Readers (viewer) and writers (device) must be different accounts: viewer stays read-only,
  // device cannot read. Holds for placeholders and for real UIDs once they are filled in.
  const uids = (rule) => [...rule.matchAll(/auth\.uid === '([^']+)'/g)].map((m) => m[1]);
  const readers = new Set(all.filter((r) => r.path.endsWith(".read") && r.path !== "/.read").flatMap((r) => uids(r.rule)));
  const writes = all.filter((r) => r.path.endsWith(".write") && r.path !== "/.write");
  assert.ok(writes.length > 0 && readers.size > 0);
  for (const { path, rule } of writes) {
    assert.doesNotMatch(rule, /DASHBOARD_USER_UID/, `${path}: the dashboard user must not be able to write`);
    for (const uid of uids(rule)) assert.ok(!readers.has(uid), `${path}: a reading account must not be able to write`);
  }
});

test("the sample data file is only loaded by the RAW DATA-data module", () => {
  for (const file of jsFiles) {
    const mentions = read(file).includes("simulated-device-data.json");
    assert.equal(mentions, file === join("js", "demo-data.js"), `${relative(ROOT, file)} references the sample file`);
  }
  const demo = read("js/demo-data.js");
  assert.doesNotMatch(demo, /gstatic|firebasejs|import\(/, "RAW DATA mode must not load Firebase");
});
