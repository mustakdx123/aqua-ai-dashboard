// AQUA-AI hardware configuration. Edit only after checking the real wiring (see README.md).
//
// Safety model:
//  * A sensor is not read, shown or uploaded until its *_WIRED flag is true.
//  * A wired but uncalibrated sensor is shown as a raw value ("1.23V raw") on Serial/LCD
//    and is NEVER uploaded to Firebase.
//  * The relay pins are reserved: this firmware never configures them, so the pump cannot start.
#pragma once

// ---------- ESP32 pins. Analog sensors use ADC1 only (ADC2 does not work while Wi-Fi is on). ----------
#define PIN_TDS        34  // TDS Meter V1.0 "A" output          (ADC1, input-only pin)
#define PIN_PH         35  // pH module "Po" output              (ADC1, input-only) - via voltage divider
#define PIN_TURBIDITY  32  // turbidity module "OUT"             (ADC1)             - via voltage divider
#define PIN_FLOW       27  // flow sensor signal (pulses)        (interrupt, internal pull-up) - divider if output is 5 V
#define PIN_LCD_SDA    21  // LCD I2C backpack SDA                                  - 3.3 V-safe I2C only
#define PIN_LCD_SCL    22  // LCD I2C backpack SCL
// RESERVED, never touched by this firmware: relay IN1 = GPIO26, relay IN2 = GPIO25.

// ---------- What is physically connected. Set true only after measuring the voltage at the ESP32 pin. ----------
#define TDS_WIRED        true
#define PH_WIRED         true
#define TURBIDITY_WIRED  true
#define FLOW_WIRED       false
#define LCD_WIRED        true   // LCD reported physically connected (2026-10-29). Backpack pulls SDA/SCL to 5 V: use a level shifter.

// ---------- RAW diagnostic mode (no calibration needed, nothing uploaded) ----------
// Every RAW_DIAG_MS: prints sensor name, GPIO, raw ADC count, pin voltage and a status line on
// Serial, and shows RAW pin voltages on the LCD. ADC pins are only read (high impedance): no
// pull-up, no output. Turn off (false) once the sensors are calibrated.
#define RAW_DIAGNOSTIC   true
#define RAW_DIAG_MS      1000UL

// ---------- Calibration. 0 = not calibrated (raw only, nothing uploaded). Values come from YOUR tests. ----------
// TDS: K factor from a standard solution (README "Calibrate TDS"). Assumes 25 C: there is no temperature sensor.
#define TDS_K                 0.0f
// Module voltage / pin voltage. 1.0 = no divider (keep 1.0 if the TDS output never exceeds 3.0 V).
#define TDS_DIVIDER_RATIO     1.0f
// Highest TDS the module is rated for. Readings above it are shown INVALID, never uploaded.
// 1000 ppm is the usual TDS Meter V1.0 rating: CHECK your module's datasheet and change if different.
#define TDS_MAX_PPM           1000.0f
// pH: voltage at the ESP32 pin (shown on Serial) in pH 7.00 and pH 4.00 buffer solutions.
#define PH_V_AT_7             1.8f
#define PH_V_AT_4             0.0f
// Turbidity: pin voltage in clear water (0 NTU) and in a standard of known turbidity.
#define TURB_V_CLEAR          0.0f
#define TURB_V_STANDARD       0.0f
#define TURB_NTU_STANDARD     0.0f
// Flow: pulses per litre from a bucket test (README). Datasheet values are not trusted.
#define FLOW_PULSES_PER_LITRE 0.0f

// ---------- Timing ----------
#define READ_MS      5000UL   // read sensors
#define LCD_PAGE_MS  3000UL   // switch LCD page
#define HISTORY_MS   60000UL  // add one history entry (only if a calibrated reading exists)
