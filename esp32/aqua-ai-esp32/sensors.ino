// Sensor reading. Only pins marked *_WIRED in config.h are touched (as inputs).

volatile uint32_t flowPulses = 0;
uint32_t flowTotalPulses = 0;  // since boot; used for the bucket calibration test
unsigned long flowSince = 0;

void IRAM_ATTR onFlowPulse() { flowPulses = flowPulses + 1; }

void beginSensors() {
  if (FLOW_WIRED) {
    // Internal pull-up to 3.3 V keeps an open-collector output from floating (noise = fake flow).
    // A 5 V push-pull output still needs the divider from the README.
    pinMode(PIN_FLOW, INPUT_PULLUP);
    attachInterrupt(digitalPinToInterrupt(PIN_FLOW), onFlowPulse, FALLING);
    flowSince = millis();
  }
}

// Average of 32 calibrated ADC samples, in volts at the ESP32 pin.
float pinVolts(int pin) {
  uint32_t mv = 0;
  for (int i = 0; i < 32; i++) { mv += analogReadMilliVolts(pin); delay(1); }
  return mv / 32 / 1000.0f;
}

Measure analogSensor(bool wired, int pin, bool calibrated) {
  Measure m;
  m.wired = wired;
  m.calibrated = calibrated;
  if (wired) m.raw = pinVolts(pin);
  return m;
}

// True when the pin voltage cannot be trusted: clipped at the ADC top, or (for sensors that never
// output ~0 V) so low that the wire is probably disconnected.
bool outsideAdc(float volts, bool needsSignal) { return volts >= ADC_MAX_V || (needsSignal && volts < NO_SIGNAL_V); }

// Marks the value valid only when it is calibrated, not clipped by the ADC, and physically possible.
void finish(Measure& m, float value, float minValue, float maxValue, bool clipped) {
  m.value = value;
  m.valid = m.wired && m.calibrated && !clipped && value >= minValue && value <= maxValue;
}

void readSensors(Readings& r) {
  r.tds = analogSensor(TDS_WIRED, PIN_TDS, TDS_K > 0);
  // Below NO_SIGNAL_V the ESP32 ADC is unreliable and a loose wire reads ~0 V, so very low TDS
  // (roughly < 60 ppm) is shown INVALID rather than uploaded as a possibly fake "0 ppm".
  if (r.tds.calibrated) finish(r.tds, tdsPpm(r.tds.raw * TDS_DIVIDER_RATIO, TDS_K), 0, TDS_MAX_PPM, outsideAdc(r.tds.raw, true));

  r.ph = analogSensor(PH_WIRED, PIN_PH, PH_V_AT_7 > 0 && PH_V_AT_4 > 0 && PH_V_AT_7 != PH_V_AT_4);
  if (r.ph.calibrated) finish(r.ph, phValue(r.ph.raw, PH_V_AT_7, PH_V_AT_4), 0, 14, outsideAdc(r.ph.raw, true));

  r.turbidity = analogSensor(TURBIDITY_WIRED, PIN_TURBIDITY,
                             TURB_V_CLEAR > 0 && TURB_V_STANDARD > 0 && TURB_NTU_STANDARD > 0 && TURB_V_CLEAR != TURB_V_STANDARD);
  if (r.turbidity.calibrated) {
    finish(r.turbidity, turbidityNtu(r.turbidity.raw, TURB_V_CLEAR, TURB_V_STANDARD, TURB_NTU_STANDARD), 0, 1e9,
           outsideAdc(r.turbidity.raw, true));
  }

  r.flow = Measure();
  r.flow.wired = FLOW_WIRED;
  r.flow.calibrated = FLOW_PULSES_PER_LITRE > 0;
  if (FLOW_WIRED) {
    noInterrupts();
    uint32_t pulses = flowPulses;
    flowPulses = 0;
    interrupts();
    flowTotalPulses += pulses;
    unsigned long now = millis();
    r.flow.raw = pulses * 1000.0f / max(1UL, now - flowSince);  // Hz
    flowSince = now;
    if (r.flow.calibrated) finish(r.flow, flowLpm(r.flow.raw, FLOW_PULSES_PER_LITRE), 0, 1e9, false);
  }
}

// "off" | "1.234 V raw" | "INVALID (1.234 V)" | "367.4 ppm"
String describe(const Measure& m, const char* rawUnit, const char* unit, int decimals) {
  if (!m.wired) return "off";
  if (!m.calibrated) return String(m.raw, 3) + " " + rawUnit + " raw (not calibrated)";
  if (!m.valid) {
    const char* why = m.raw >= ADC_MAX_V ? ", ADC clipped" : (m.raw < NO_SIGNAL_V && strcmp(rawUnit, "V") == 0 ? ", no signal?" : "");
    return String("INVALID (") + String(m.raw, 3) + " " + rawUnit + why + ")";
  }
  return String(m.value, decimals) + " " + unit + " (RAW " + String(m.raw, 3) + " " + rawUnit + ")";
}

// RAW diagnostic: reads the three ADC pins passively (no pull-up, no output) whatever *_WIRED says,
// because reading a high-impedance input does not change anything electrically. Prints RAW values only.
void printRawDiagnostics() {
  struct { const char* name; int pin; bool wired; } pins[] = {
    {"TDS", PIN_TDS, TDS_WIRED}, {"pH", PIN_PH, PH_WIRED}, {"TURBIDITY", PIN_TURBIDITY, TURBIDITY_WIRED}};
  Serial.println("---- RAW DIAGNOSTIC (pin voltages, NOT ppm/pH/NTU; never uploaded) ----");
  for (int i = 0; i < 3; i++) {
    int count = analogRead(pins[i].pin);                  // 0-4095
    float volts = analogReadMilliVolts(pins[i].pin) / 1000.0f;  // calibrated voltage AT THE ESP32 PIN
    rawPinV[i] = volts;
    const char* status = volts < NO_SIGNAL_V ? "NO SIGNAL (<0.15 V): not connected, or output near 0 V"
                         : volts >= ADC_MAX_V ? "AT ADC LIMIT (>=3.1 V): CHECK DIVIDER - possible over-voltage"
                                              : "SIGNAL present (RAW, uncalibrated; a floating pin can also read here)";
    Serial.printf("RAW %-9s GPIO%-2d count=%4d pin=%.3f V  %s  [%s_WIRED=%s]\n", pins[i].name, pins[i].pin, count, volts,
                  status, pins[i].name, pins[i].wired ? "true" : "false");
  }
  if (FLOW_WIRED) {
    // Pin level and pulse total only; L/min needs FLOW_PULSES_PER_LITRE from the bucket test.
    rawFlowText = String(digitalRead(PIN_FLOW) ? "HIGH " : "LOW ") + String(flowTotalPulses + flowPulses) + "p";
    Serial.printf("RAW FLOW      GPIO%-2d level=%s total pulses=%lu\n", PIN_FLOW, digitalRead(PIN_FLOW) ? "HIGH" : "LOW",
                  (unsigned long)(flowTotalPulses + flowPulses));
  } else {
    rawFlowText = "off";
    Serial.printf("RAW FLOW      GPIO%-2d NOT ENABLED (FLOW_WIRED=false: pin not configured, no pull-up)\n", PIN_FLOW);
  }
  Serial.println("Module voltage = pin voltage x your divider ratio. Ratios are NOT confirmed: measure before converting.");
}

void printReadings(const Readings& r) {
  Serial.println("TDS: " + describe(r.tds, "V", "ppm", 0) + " | pH: " + describe(r.ph, "V", "pH", 2) +
                 " | Turbidity: " + describe(r.turbidity, "V", "NTU", 1) + " | Flow: " + describe(r.flow, "Hz", "L/min", 2) +
                 (r.flow.wired ? " (total " + String(flowTotalPulses) + " pulses)" : ""));
}
