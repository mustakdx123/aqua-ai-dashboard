# AQUA-AI Realtime Database structure

This file is the contract between the ESP32 firmware (which writes) and the
dashboard (which only reads). The firmware does not exist yet, so the firmware
must follow this file. If the firmware ends up using different names or units,
**write the mismatch down here first**, then decide which side to change.
Don't silently change one side.

Database: `https://solar-power-desalination-default-rtdb.asia-southeast1.firebasedatabase.app`

```
/devices
  /test-device
    /info       → static description of the device (written rarely)
    /status     → heartbeat, Wi-Fi and pump state (written every upload)
    /current    → latest sensor readings (overwritten every upload)
    /history    → one entry per logged reading (append-only)
        /<pushId>
        /<pushId>
        ...
```

The device ID `test-device` comes from `js/settings.js` (`deviceId`).

---

## Timestamps (read this first)

All times are **Unix time in milliseconds** (for example `1761206400000`).

The easiest and most reliable option: let Firebase fill in the time by writing
the special value `{".sv": "timestamp"}` instead of a number. Firebase
replaces it with the server time, so the ESP32 clock doesn't matter.

If the firmware sends its own time, it must sync the clock with NTP first.
Never send `millis()` (time since boot). The dashboard detects timestamps
before 2020 and reports "device clock not set" instead of guessing.

The dashboard also accepts Unix **seconds** and ISO date strings, but the
proposed rules only accept milliseconds.

---

## `/devices/test-device/info`

Optional text fields, shown in the "Device info" card.

| Field              | Type   | Example                 |
|--------------------|--------|-------------------------|
| `name`             | string | `"AQUA-AI prototype"`   |
| `location`         | string | `"College lab, roof"`   |
| `firmware_version` | string | `"0.1.0"`               |
| `hardware`         | string | `"ESP32 DevKit V1"`     |

## `/devices/test-device/status`

| Field            | Type    | Required | Meaning |
|------------------|---------|----------|---------|
| `last_seen`      | number  | yes      | Time of this status update (ms). Acts as the heartbeat. |
| `wifi_connected` | boolean | yes      | `true` when the ESP32 has Wi-Fi. |
| `pump_on`        | boolean | yes      | `true` when the pump is actually running (as the firmware knows it). Display only. |
| `wifi_rssi`      | number  | no       | Wi-Fi signal strength in dBm (negative, e.g. `-61`). |
| `uptime_s`       | number  | no       | Seconds since the ESP32 booted. |

## `/devices/test-device/current`

Latest readings. Overwrite the whole object on every upload.

| Field           | Type   | Unit             | Valid range | Notes |
|-----------------|--------|------------------|-------------|-------|
| `tds_ppm`       | number | ppm (mg/L)       | ≥ 0         | Temperature-compensated TDS if available. |
| `ph`            | number | pH units         | 0–14        | **The calibrated pH value, never the probe voltage.** |
| `turbidity_ntu` | number | NTU              | ≥ 0         | Calibrated turbidity, not raw ADC or voltage. |
| `flow_rate`     | number | see `flow_unit`  | ≥ 0         | |
| `flow_unit`     | string | —                | ≤ 16 chars  | Exactly what the device measures, e.g. `"L/min"` or `"mL/min"`. The dashboard never assumes a unit. |
| `ts`            | number | ms               | after 2020  | Time the readings were taken. |

If a sensor is not fitted or a reading failed, **leave the field out**. Don't
send `0` or a made-up value. The dashboard then shows "No data yet" for that
reading.

## `/devices/test-device/history/<pushId>`

Same fields as `current` (`ts` required, the rest optional). Add a new entry
with a Firebase *push* (POST) for every reading you want to keep, for example
once a minute. Never overwrite or delete entries from the device; the proposed
rules block that.

The dashboard downloads the newest `historyLimit` entries (`js/settings.js`,
default 200), sorted by `ts`. That query needs the index
`".indexOn": ["ts"]`, which is included in the proposed rules.

---

## Example (what the database should look like)

```json
{
  "devices": {
    "test-device": {
      "info": {
        "name": "AQUA-AI prototype",
        "location": "College lab",
        "firmware_version": "0.1.0",
        "hardware": "ESP32 DevKit V1"
      },
      "status": {
        "last_seen": 1761206400000,
        "wifi_connected": true,
        "wifi_rssi": -61,
        "pump_on": false,
        "uptime_s": 5400
      },
      "current": {
        "tds_ppm": 0,
        "ph": 0,
        "turbidity_ntu": 0,
        "flow_rate": 0,
        "flow_unit": "L/min",
        "ts": 1761206400000
      },
      "history": {
        "-Nabc123": { "ts": 1761206340000, "tds_ppm": 0, "ph": 0, "turbidity_ntu": 0, "flow_rate": 0, "flow_unit": "L/min" }
      }
    }
  }
}
```

The `0` values above are **placeholders that only show the shape**. They are
not readings.

---

## How the dashboard decides "online" / "offline"

* It takes the newest valid timestamp from `current/ts` and `status/last_seen`.
* Newer than `offlineAfterSeconds` (default 60 s, `js/settings.js`) means **Device online**.
* Older means **Device offline**. The last readings stay visible but are marked as "last known value".
* No data at all means **No data yet**.
* Timestamps missing, before 2020, or more than 2 minutes in the future mean
  **Status unknown**, and Diagnostics explains why.

## Mismatch checks built into the dashboard

The Diagnostics section lists:

* required fields that are **missing** (e.g. firmware writes `tds` instead of `tds_ppm`),
* fields it does **not recognise**,
* values that are not numbers, are sent as text, or are physically impossible (pH outside 0–14, negative TDS),
* history entries skipped because `ts` is missing or invalid.

Use that list to compare the firmware with this document.

## Known mismatches

Add rows here if the firmware differs from this document:

| Path | Firmware sends | Schema expects | Decision |
|------|----------------|----------------|----------|
| `info/firmware_version` | `info/firmware` | `firmware_version` | Dashboard accepts both; `firmware_version` wins if both exist. |
| `status/pump_on` | Nothing | Required boolean | Not sent until pump sensing/control is verified. Dashboard shows "No data yet" and Diagnostics lists it as missing. |
