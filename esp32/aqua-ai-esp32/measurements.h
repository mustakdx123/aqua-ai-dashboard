// Sensor value types and the pure conversion formulas.
// The static_asserts at the bottom are checked by the compiler on every build.
#pragma once

// One sensor reading. valid == true is the only state that may be shown as a measurement or uploaded.
struct Measure {
  bool wired = false;       // *_WIRED in config.h
  bool calibrated = false;  // calibration values in config.h are filled in
  bool valid = false;       // value is a calibrated, in-range measurement
  float raw = 0;            // pin voltage (V), or pulse frequency (Hz) for flow
  float value = 0;          // converted value (ppm, pH, NTU, L/min); meaningful only when valid
};

struct Readings { Measure tds, ph, turbidity, flow; };

// ESP32 ADC (11 dB attenuation) measures up to about 3.1 V; above that the reading is clipped.
constexpr float ADC_MAX_V = 3.1f;
// pH and turbidity modules never output close to 0 V in normal use; below this the wire is
// probably off (pin floating or pulled to GND), so the reading is rejected instead of converted.
constexpr float NO_SIGNAL_V = 0.15f;

// DFRobot Gravity TDS conversion (vendor formula), scaled by the K factor from your calibration.
constexpr float tdsPpm(float moduleV, float k) {
  return (133.42f * moduleV * moduleV * moduleV - 255.86f * moduleV * moduleV + 857.39f * moduleV) * k * 0.5f;
}
// Two-point line through the pH 7 and pH 4 buffer voltages.
constexpr float phValue(float v, float v7, float v4) { return 7.0f + (v - v7) * 3.0f / (v7 - v4); }
// Two-point line: clear water = 0 NTU, standard = known NTU.
constexpr float turbidityNtu(float v, float vClear, float vStd, float ntuStd) {
  return ntuStd * (vClear - v) / (vClear - vStd);
}
constexpr float flowLpm(float pulsesPerSecond, float pulsesPerLitre) { return pulsesPerSecond * 60.0f / pulsesPerLitre; }

constexpr bool near(float a, float b) { return a - b < 0.01f && b - a < 0.01f; }
static_assert(near(phValue(2.50f, 2.50f, 3.00f), 7.0f) && near(phValue(3.00f, 2.50f, 3.00f), 4.0f), "pH line");
static_assert(near(turbidityNtu(3.0f, 3.0f, 2.0f, 100), 0) && near(turbidityNtu(2.0f, 3.0f, 2.0f, 100), 100), "NTU line");
static_assert(near(tdsPpm(1.0f, 1.0f), 367.475f), "TDS vendor formula");
static_assert(near(flowLpm(7.5f, 450), 1.0f), "flow");
