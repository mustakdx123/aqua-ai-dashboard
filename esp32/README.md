# AQUA-AI ESP32 firmware

Firmware for the DOIT ESP32 DEVKIT V1 in the AQUA-AI Solar Powered Smart
Desalination System. It reads the water sensors, shows them on a 16x2 LCD and
sends **calibrated** readings to Firebase for the dashboard
(`Desktop\aqua-ai-dashboard`).

Open `aqua-ai-esp32\aqua-ai-esp32.ino` in the Arduino IDE (the other files open as tabs).

| File | What it is |
|------|------------|
| `aqua-ai-esp32.ino` | Wi-Fi, Firebase sign-in, uploads, main loop |
| `config.h` | **The file you edit**: pins, which sensors are wired, calibration values |
| `sensors.ino` | Reads the sensors |
| `display.ino` | LCD pages |
| `measurements.h` | Conversion formulas (checked by the compiler) |
| `secrets.h` | Wi-Fi + Firebase device login. Never share it (git-ignored) |
| `../backups/` | Copy of the earlier connectivity-only firmware |

## Safety rules built into the firmware

* A sensor is **not read** until you set its `*_WIRED` flag to `true` in `config.h`.
* A wired sensor that is **not calibrated** shows only its raw voltage (e.g. `1.23V raw`)
  on Serial and LCD. It is **never uploaded** to Firebase.
* Impossible values (pH outside 0-14, negative values, ADC clipped at about 3.1 V) are
  shown as `INVALID` and not uploaded.
* **Disconnected sensor check:** a pH, turbidity or TDS pin below 0.15 V is treated as "no
  signal" (`INVALID`). pH and turbidity modules never output close to 0 V; for TDS the
  ESP32 ADC is unreliable there, so very low TDS (roughly below 60 ppm) shows `INVALID`
  instead of a possibly fake "0 ppm". Fit a **100 kΩ
  resistor from each analog pin to GND** so a loose wire reads 0 V instead of random noise.
* TDS readings above `TDS_MAX_PPM` (default 1000 ppm, the usual TDS Meter V1.0 rating;
  check your datasheet) are `INVALID`: the module cannot measure higher, e.g. sea water.
* The flow pin uses the ESP32's internal pull-up, so an unconnected or open-collector
  output does not float and count noise as flow.
* **Pump/relay control is not implemented.** GPIO25 and GPIO26 are reserved and never
  configured, so the pump cannot start at boot or at any other time.
* No random, demo or default readings exist in the firmware.

## Pin map

The ESP32 pins are fixed in `config.h`. Everything on the sensor side must be checked on
**your** modules: the voltages below are typical values, not measured ones.

| Device | ESP32 pin | Module pin | Typical supply | Typical output | Before connecting |
|--------|-----------|-----------|----------------|----------------|-------------------|
| TDS Meter V1.0 | GPIO34 (ADC1) | A | 3.3-5.5 V | 0-2.3 V | Power it from **3.3 V**; then its output cannot exceed 3.3 V |
| pH module (BNC) | GPIO35 (ADC1) | Po | 5 V | up to about 5 V | **Voltage divider required** |
| Turbidity (VCC/OUT/GND) | GPIO32 (ADC1) | OUT | 5 V | up to about 4.5 V | **Voltage divider required** |
| Water flow sensor | GPIO27 (internal pull-up on) | signal (often yellow) | 5 V | pulses up to 5 V | **Divider required** if the high level is above 3.3 V; for long wires add an external 10 kΩ pull-up to 3.3 V |
| 16x2 LCD I2C backpack | GPIO21 SDA, GPIO22 SCL | SDA, SCL | 5 V | I2C pulled up to 5 V on most backpacks | **I2C level shifter** (or remove the backpack's 5 V pull-ups) |
| 2-channel relay (reserved) | GPIO26 IN1, GPIO25 IN2 | IN1, IN2 | 5 V | - | **Do not connect yet** (see "Pump") |

All grounds (ESP32, sensors, LCD, relay) must be connected together.

### Voltage divider (pH, turbidity, flow)

ESP32 pins are 3.3 V only. A 5 V signal can damage the pin. Use two resistors:

```
sensor OUT ──[ 10 kΩ ]──┬── ESP32 pin
                        │
                     [ 15 kΩ ]
                        │
                       GND
```

5 V becomes 5 × 15 / (10 + 15) = **3.0 V**. Because pH and turbidity are calibrated with
the voltage **at the ESP32 pin**, the divider is automatically included in the calibration.
Keep the same resistors after calibrating.

## Setup

1. Fill in `secrets.h` (Wi-Fi name and password, Firebase **device** account email and password).
2. Arduino IDE: **Tools → Board → esp32 → DOIT ESP32 DEVKIT V1** (ESP32 core 3.3.12 is installed).
3. The LCD needs the **LiquidCrystal I2C** library (already installed). It is written for AVR;
   the compiler prints a harmless warning about that.
4. **Verify** (✓) to compile, then upload and open **Serial Monitor at 115200 baud**.

## Test procedure: one device at a time

For each sensor:

1. Power everything off. Wire the module's VCC and GND only.
2. Power on. With a multimeter, measure the module's output (OUT/Po/A to GND) in water,
   including the highest value you can produce. Write it down.
3. If the highest value is above **3.0 V**, build the divider above and measure again at the
   divider's middle point.
4. Power off, connect the output (or divider middle point) to the ESP32 pin from the table.
5. In `config.h` set the sensor's `*_WIRED` to `true`. Upload.
6. Serial Monitor shows, every 5 s, a line like
   `TDS: 0.812 V raw (not calibrated) | pH: off | Turbidity: off | Flow: off`.
   Check that the value changes sensibly (for example: TDS rises in salty water).
7. Calibrate (below), enter the values in `config.h`, upload again.
8. Serial now shows e.g. `TDS: 412 ppm`. The value is uploaded to Firebase **only if** the
   database rules allow it (see "Firebase").

## Calibration

Use the voltage printed on Serial ("x.xxx V raw"). Wait until it is stable (about 1 minute).
Rinse probes with distilled water between solutions.

**TDS** (needs a standard solution, e.g. 707 ppm or 1413 µS/cm, at about 25 °C):
1. Put the probe in the standard. Read the voltage `V`.
2. `TDS_K = (2 × standard_ppm) / (133.42·V³ − 255.86·V² + 857.39·V)`
3. Enter `TDS_K` in `config.h`. The firmware assumes 25 °C (no temperature sensor), so
   readings at other temperatures are less accurate.

**pH** (needs pH 7.00 and pH 4.00 buffers):
1. Probe in pH 7.00 buffer → `PH_V_AT_7` = voltage.
2. Rinse, probe in pH 4.00 buffer → `PH_V_AT_4` = voltage.
3. Upload, put the probe back in pH 7.00 and check that Serial shows about 7.00.
4. Do **not** turn the module's potentiometers after calibrating.

**Turbidity** (needs clear water and a turbidity standard of known NTU):
1. Sensor in clear distilled water → `TURB_V_CLEAR` = voltage.
2. Sensor in the standard → `TURB_V_STANDARD` = voltage, `TURB_NTU_STANDARD` = its NTU.
3. Without a real standard, leave these at 0: the LCD shows raw volts and nothing is
   uploaded. Do not use a generic formula from the internet as a "calibration".

**Flow** (bucket test):
1. Note the `total N pulses` shown on Serial.
2. Run water through the sensor into a measuring jug until it holds exactly 1.0 L (or more).
3. Note the new total. `FLOW_PULSES_PER_LITRE = (new total − old total) / litres`.
4. Repeat 3 times and use the average. The datasheet value is not used.

## RAW diagnostic mode (`RAW_DIAGNOSTIC true` in `config.h`)

Every second, Serial prints one line per sensor, for example
`RAW pH        GPIO35 count=2310 pin=1.912 V  SIGNAL present (RAW, uncalibrated...)  [pH_WIRED=false]`.

* These are **voltages at the ESP32 pin**, not ppm, pH, NTU or L/min. They are never uploaded.
* `NO SIGNAL (<0.15 V)`: nothing connected, or the output is near 0 V.
* `AT ADC LIMIT (>=3.1 V)`: the signal may be above 3.3 V. Disconnect it and check the divider.
* An unconnected pin without a 100 kΩ pull-down can "float" and show random voltages.
* Flow shows its pin level and pulse count only when `FLOW_WIRED` is true.
* The LCD alternates `RAW TDS 1.23V` / `RAW pH 1.91V` and `RAW TURB 2.40V` / `RAW FLOW off`.
* At start the LCD shows `AQUA-AI LCD TEST` / `I2C 0x27` (the address really found) for 3 s, and
  Serial lists every I2C device found.

Set `RAW_DIAGNOSTIC false` after calibration for the normal pages.

## LCD pages (change every 3 s)

| Page | Line 1 | Line 2 |
|------|--------|--------|
| 1 | `TDS 412 ppm` | `pH 7.02` |
| 2 | `Turb 3.4 NTU` | `Flow 1.25 L/min` |
| 3 | `WiFi -61 dBm` | `Cloud OK` (or `denied`, `login failed`, `no WiFi`) |

Each value can also read `off` (not wired), `1.23V raw` (not calibrated) or `INVALID`.
The LCD address is found by scanning I2C at start (Serial prints it). If Serial says
"no I2C backpack found", check wiring, power and the level shifter.

## Firebase

Writes go to `/devices/test-device` (same schema as the dashboard,
`aqua-ai-dashboard/docs/DATABASE_SCHEMA.md`):

| Path | When | Fields |
|------|------|--------|
| `status` (PATCH) | every 30 s | `last_seen` (server time), `wifi_connected`, `wifi_rssi`, `uptime_s` |
| `current` (PUT) | every 30 s, only if at least one reading is calibrated | `ts` + only the valid ones of `tds_ppm`, `ph`, `turbidity_ntu`, `flow_rate` + `flow_unit` ("L/min") |
| `history` (POST) | every 60 s, same condition | same as `current` |

**Rules dependency (not changed by this firmware):** the published rules allow the device
account to write `status` only. `current` and `history` still contain
`REPLACE_WITH_ESP32_DEVICE_UID`, so those writes are refused and Serial prints
`DENIED (401)`. Allowing them is your decision: put the device UID in those two rules,
test in the Rules Playground, then publish.

## Pump

Not implemented, on purpose. Before any pump code is written, confirm:
which relay input drives the pump, whether the relay is active LOW or HIGH, whether a
3.3 V signal switches it reliably (JD-VCC jumper / optocoupler), the pump's own power
supply and current, and the safety conditions (dry-run protection, tank level, manual
stop). Until then leave the relay inputs **disconnected** from the ESP32.

## Still to verify on real hardware

Every module's real output voltage, the LCD I2C address, TDS/pH/turbidity calibration,
the flow sensor's pulses per litre, and the Firebase writes from the actual board.
Nothing above has been tested on the physical ESP32 yet.
