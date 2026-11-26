# AQUA-AI Dashboard

**AQUA-AI: Solar Powered Smart Desalination System**, college major project.

A simple, read-only web dashboard that signs in with Firebase Authentication
(email + password) and shows live data that the ESP32 writes to the Firebase
Realtime Database:

* TDS (ppm), pH (pH units), turbidity (NTU), flow rate (unit sent by the device)
* pump status, device Wi-Fi status, Firebase connection status, last update time
* a history graph (only when real history exists)
* clear **No data yet**, **Device offline**, **Access denied** and **Status unknown** states
* a Diagnostics section that explains what is wrong

What it deliberately does **not** do:

* no buttons that start the pump or switch relays. The dashboard never writes to the database.
* no AI features. AI analysis is not implemented in the current prototype.
* no made-up readings. Missing or impossible values are shown as missing or invalid, never guessed.

Plain HTML, CSS and JavaScript. No React, no build step, nothing to install
except Python (for the local web server).

---

## Current status (be honest in your report)

| Part | Status |
|------|--------|
| Dashboard UI, all states, phone layout | Built and tested with **RAW DATA** data |
| Config validation, error messages | Built and tested (automated tests) |
| Firebase SDK loading | Tested: SDK 12.4.0 loads from gstatic.com and starts |
| Real sign-in, reading `/status` | Reported working by the project owner (Device online, Wi-Fi Connected) |
| Reading real sensor values, `/current`, `/history` | **Not verified**: no calibrated reading written yet; the rules still block those device writes |
| ESP32 firmware | In `Desktop\aqua-ai-esp32`; follows `docs/DATABASE_SCHEMA.md` (see "Known mismatches" there) |

Don't claim the Firebase integration works until you have done Step 4 to Step 6
and seen it yourself.

---

## Folder structure

```
aqua-ai-dashboard/
├── index.html                  ← the page (setup, login and dashboard screens)
├── css/styles.css              ← all styling (light + dark theme, phone layout)
├── js/
│   ├── firebase-config.js      ← YOU paste the Firebase Web App values here
│   ├── settings.js             ← device ID, offline timeout, history size, reference limits
│   ├── app.js                  ← main logic: sign-in, read-only listeners, rendering
│   ├── data-model.js           ← parsing + validation of device data (unit-tested)
│   ├── config-check.js         ← checks firebase-config.js / settings.js
│   ├── errors.js               ← plain-language error messages
│   ├── history-chart.js        ← history graph (Chart.js)
│   └── demo-data.js            ← Raw data  (localhost only)
├── sample-data/
│   └── RAW DATA-device-data.json   ← RAW DATA readings for UI testing only
├── docs/
│   ├── DATABASE_SCHEMA.md      ← the database structure contract (firmware must follow it)
│   └── database.rules.proposed.json ← proposed security rules (NOT published)
├── assets/favicon.svg
├── tests/                      ← automated tests (run with Node.js)
├── serve.py                    ← small local web server
├── start-dashboard.bat         ← double-click to start on Windows
└── package.json                ← only defines "npm test"; no dependencies
```

---

## Requirements (Windows)

1. **Python 3**, from <https://www.python.org/downloads/>. During setup tick
   **"Add python.exe to PATH"**. (Python 3.14 is already installed on this PC.)
2. **Chrome or Edge.**
3. **Internet access.** The Firebase SDK and Chart.js are loaded from CDNs.
4. *(Optional, only for running tests)* **Node.js 20 or newer** from <https://nodejs.org>.

---

## Step 1: Paste the Firebase Web App config

1. Open <https://console.firebase.google.com> → project **solar-power-desalination**.
2. Click the **gear icon** (top left) → **Project settings** → **General** tab.
3. Scroll to **Your apps** → select the Web app **AQUA-AI-Dashboard**.
4. Under **SDK setup and configuration**, choose **Config**. You will see
   something like `const firebaseConfig = { apiKey: "...", authDomain: "...", ... };`
5. Open `js/firebase-config.js` in Notepad or VS Code.
6. For each line (`apiKey`, `authDomain`, `storageBucket`, `messagingSenderId`,
   `appId`), replace the `PASTE_..._HERE` text with the value from the console.
   Keep the quotes and the commas. `databaseURL` and `projectId` are already
   filled in with the values you gave; check that they match the console.
7. Save the file.

Rules for this file:

* Copy **only the values**. Do **not** paste the `import ...` or
  `initializeApp(...)` lines. If you do, the dashboard tells you.
* These values are not passwords. They identify the project, and security
  comes from Authentication plus the database rules. They are still visible
  to anyone who opens the page.
* **Never** put a password, auth token, database secret or service-account key
  in this file or anywhere in this folder.
* Optional hardening: in Google Cloud Console → APIs & Services → Credentials
  you can restrict the browser API key to your website addresses.

If something is missing or mistyped, the dashboard shows a **Setup required**
screen that lists exactly which value is wrong.

## Step 2: Create a login for the dashboard

Accounts are created by you in the console. The dashboard has no sign-up page.

1. Firebase Console → **Build → Authentication → Users** → **Add user**.
2. Enter your email and a strong password. Keep the password to yourself.
   Don't paste it into chats, files, screenshots or reports.
3. **Recommended:** Authentication → **Settings** → **User actions** → untick
   **Enable create (sign-up)**, then save. Without this, anyone who has the
   (public) API key can create their own account through Firebase's API.
4. Later, for the ESP32, create a **second, separate** user (for example
   `esp32-test-device@...`). The ESP32 signs in with that account. Never put
   your personal password in the firmware.

## Step 3: Start the dashboard

**Easiest:** double-click **`start-dashboard.bat`**. A black window opens and
your browser opens <http://localhost:8080>. Keep the black window open while
you use the dashboard. Close it (or press `Ctrl + C`) to stop.

**Or from a terminal** in this folder:

```bash
py -3 serve.py
```

Do **not** double-click `index.html`. Browsers block JavaScript modules on
`file://` pages, so the dashboard cannot start that way (the page tells you).

If port 8080 is busy: `py -3 serve.py --port 8081`, then open
<http://localhost:8081>.

Use `localhost`, not `127.0.0.1`. `localhost` is in Firebase's list of
authorized domains by default.

## Step 4: Sign in, the first real connection test

Sign in with the account from Step 2.

**While the database is still in locked mode, you should see "Access denied".**
That is the correct and expected result. It proves that:

* your config values are right (otherwise sign-in fails with a clear message),
* sign-in works,
* the dashboard reached the database, and
* the locked rules block reading, as they should.

Look at the **Diagnostics** card at the bottom. Each row is **OK**,
**Check** or **Problem**, with an explanation. **Copy report** copies a text
version without your email address.

In the **Account & access** card, click **Copy UID**. You need it in Step 5.
A UID is not a secret.

## Step 5: Database rules (you do this, carefully)

The database is in **locked mode**:

```json
{ "rules": { ".read": false, ".write": false } }
```

Nobody can read or write through the app (the Firebase Console still can).
Nothing in this project changes or publishes rules automatically.

### Why not just use `auth != null`?

A very common shortcut is
`{ "rules": { ".read": "auth != null", ".write": "auth != null" } }`.
**Don't publish it.** It means *every* signed-in account can read **and
overwrite or delete the entire database**. Combined with public sign-up (if
you didn't switch it off in Step 2), that means anyone on the internet. They
could wipe your history, or write fake sensor readings that would make your
project results worthless.

### The proposed rules

`docs/database.rules.proposed.json` gives the least access that works:

| Who | Can do |
|-----|--------|
| Nobody (default) | Nothing, anywhere in the database |
| Your dashboard account (by UID) | **Read** `/devices/test-device` only |
| The ESP32 account (by UID) | **Write** `info`, `status`, `current`; **add** (not change or delete) `history` entries; no read access |
| Everyone else, including other signed-in users | Nothing |

They also check the data: pH must be a number from 0 to 14, TDS, turbidity and
flow must be numbers ≥ 0, timestamps must be real times in milliseconds (not
`millis()`), and `flow_unit` must be short text. They add the `ts` index that
the history graph needs.

### How to use them

1. Open `docs/database.rules.proposed.json` in a text editor.
2. Replace `REPLACE_WITH_DASHBOARD_USER_UID` with your UID from Step 4 (also
   shown in Firebase Console → Authentication → Users, column *User UID*).
3. Replace `REPLACE_WITH_ESP32_DEVICE_UID` with the ESP32 account's UID. If
   that account doesn't exist yet, **leave the placeholder**. Device writes then
   stay blocked, which is safe.
4. Firebase Console → **Realtime Database → Rules** tab. Paste the edited
   rules, but **don't publish yet**.
5. Click **Rules Playground** and test:
   * *Read*, location `/devices/test-device/current`, **Authenticated** with your
     dashboard UID → should be **allowed**.
   * Same, but *Write* → should be **denied**.
   * *Read* while **unauthenticated** → **denied**.
   * *Read* at `/` (root) → **denied**.
6. Only if all four behave as above, click **Publish**.
7. Reload the dashboard. The "Access denied" message should change to
   **No data yet** (nothing written yet) or to real readings.

To undo, paste the locked rules from the top of this step back in and publish.

Do not use legacy "database secrets" on the ESP32. Use the device account
(email/password sign-in) so the rules above apply.

## Step 6: Check with real data (needs the ESP32)

When the ESP32 writes data exactly as described in `docs/DATABASE_SCHEMA.md`:

* the status pill turns **Device online**, and readings show "Updated x s ago",
* after `offlineAfterSeconds` (default 60 s) without updates it turns
  **Device offline** and readings are marked "Last known value",
* the history graph appears once there are at least 2 entries with a valid `ts`,
* Diagnostics lists any field the firmware names differently (for example
  `tds` instead of `tds_ppm`), values sent as text, and impossible values.

If the firmware ends up with a different structure, record the difference in
the "Known mismatches" table in `docs/DATABASE_SCHEMA.md` **before** changing
either side.

*Testing the read path before the firmware exists (optional):* in the console
you could add only a text field such as `/devices/test-device/info/name` =
`"connection test"`. That shows the read permission works without creating any
sensor reading. Delete it afterwards.

---

## Raw data mode (UI testing only)

On the setup or login screen, click **Raw data**, or open
<http://localhost:8080/?demo=online>.

* Every reading carries a purple **RAW DATA** label, and a banner says the
  data is not real.
* It works **only on localhost** (this computer). On any other address the button is hidden.
* It never loads Firebase and never sends anything anywhere.
* Values come from `sample-data/RAW DATA-device-data.json`. They are invented
  for layout testing and must never be uploaded to Firebase or used as results.
  The file contains `$relativeSeconds` keys, which Firebase rejects anyway.
* Scenarios: *Online*, *Offline (25 min)*, *No data*, *Bad data* (wrong field
  names, impossible pH, clock not set) and *Permission denied*.
* The data is a snapshot. In the *Online* scenario, the dashboard switches to
  *Device offline* after 60 s, because no new data arrives. That is correct behaviour.

---

## Settings (`js/settings.js`)

| Setting | Default | Meaning |
|---------|---------|---------|
| `deviceId` | `"test-device"` | Reads `/devices/<deviceId>/...` |
| `offlineAfterSeconds` | `60` | No update for this long means "Device offline". Make it a few times the firmware upload interval. |
| `historyLimit` | `200` | Newest history entries loaded for the graph |
| `referenceLimits` | IS 10500:2012 | Small "within limit" labels under TDS, pH, turbidity. Set to `null` to hide. Check the values against the standard you cite. |

---

## Running the tests

Needs Node.js (already installed on this PC). In a terminal in this folder:

```bash
node --test
```

55 tests cover data validation, firmware-shaped payloads, offline/online logic, config checking, error
messages, the RAW DATA file, the graph's time axis, and static safety
checks: read-only code, no secrets in files, no pump/relay controls, pinned
CDN versions, safe proposed rules, and valid JavaScript/JSON. One test is
skipped until `js/firebase-config.js` is filled in. After Step 1, run the
tests again and that test checks your config too.

---

## Troubleshooting

| You see | Fix |
|---------|-----|
| "The dashboard script did not start" | Open via `start-dashboard.bat` / <http://localhost:8080>, not by double-clicking `index.html`. |
| "Setup required … is not filled in yet" | Step 1: paste the missing value into `js/firebase-config.js`. |
| "… has a typing mistake" | A comma, quote or `}` is missing in the file named. |
| "… contains an import line" | Remove the `import`/`initializeApp` lines you pasted. Keep only the values. |
| "Email or password is incorrect." | Check the account in Authentication → Users. Reset the password there if needed. |
| "apiKey … was rejected" | Copy `apiKey` again from Project settings. |
| "Email/Password sign-in is not enabled" | Authentication → Sign-in method → enable Email/Password. |
| "Access denied" / "Permission denied" | Expected while the rules are locked. See Step 5, then reload. |
| "No data yet" | Access works, but the ESP32 hasn't written to `/devices/test-device` yet. |
| "Status unknown … before 2020" | The ESP32 sends `millis()` or an unset clock. Use NTP or `{".sv": "timestamp"}`. |
| Graph says "Chart library could not be loaded" | No internet to cdn.jsdelivr.net. Readings still work. |
| "Could not start the server on port 8080" | Another program uses it: `py -3 serve.py --port 8081`. |
| `python` opens the Microsoft Store | Install Python from python.org with "Add to PATH", or use `py -3`. |

### Opening it on your phone (optional, same Wi-Fi)

```bash
py -3 serve.py --lan
```

Windows asks to allow Python through the firewall: allow **Private networks**
only. On the phone open `http://<PC IPv4 address>:8080` (find the address with
`ipconfig`). RAW DATA mode is not available there (not localhost). If sign-in
complains about the domain, add that IP in Authentication → Settings →
Authorized domains. For a permanent phone-friendly address, Firebase Hosting
can be set up later.

---

## Security summary

* No passwords, tokens or service-account keys are stored in any file.
  Accounts live only in Firebase Authentication.
* The dashboard is read-only. Only Firebase *read* functions are loaded, and a test enforces this.
* Device data is shown with `textContent`, never as HTML, so it can't inject scripts.
* Chart.js is pinned to 4.5.0 with an integrity hash. The Firebase SDK is pinned to 12.4.0.
* The proposed rules give per-UID, least-privilege access and are **not** published.
* RAW DATA is clearly marked, local-only, and cannot be imported into Firebase as-is.
