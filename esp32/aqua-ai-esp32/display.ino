// 16x2 LCD with PCF8574 I2C backpack. Disabled unless LCD_WIRED is true.
#include <Wire.h>
#include <LiquidCrystal_I2C.h>

LiquidCrystal_I2C* lcd = nullptr;
unsigned long lcdPageAt = 0;
int lcdPage = 0;

// Prints every device on the bus; returns the first PCF8574 (0x20-0x27) or PCF8574A (0x38-0x3F) address.
uint8_t scanI2c() {
  uint8_t lcdAddress = 0;
  int found = 0;
  Serial.printf("I2C scan on SDA=GPIO%d SCL=GPIO%d:\n", PIN_LCD_SDA, PIN_LCD_SCL);
  for (uint8_t a = 1; a < 127; a++) {
    Wire.beginTransmission(a);
    if (Wire.endTransmission() != 0) continue;
    found++;
    bool backpack = (a >= 0x20 && a <= 0x27) || (a >= 0x38 && a <= 0x3F);
    Serial.printf("  device at 0x%02X%s\n", a, backpack ? " (LCD backpack type)" : "");
    if (backpack && !lcdAddress) lcdAddress = a;
  }
  if (!found) Serial.println("  no I2C devices found");
  return lcdAddress;
}

void beginDisplay() {
  if (!LCD_WIRED) {
    Serial.println("LCD: disabled (LCD_WIRED = false in config.h)");
    return;
  }
  Wire.begin(PIN_LCD_SDA, PIN_LCD_SCL);
  uint8_t address = scanI2c();
  if (!address) {
    Serial.println("LCD ERROR: no LCD backpack answered. Check: VCC = 5 V and GND, SDA->GPIO21, SCL->GPIO22 "
                   "(not swapped), common GND, level shifter wiring. The LCD stays off.");
    return;
  }
  Serial.printf("LCD: backpack answered at 0x%02X. Showing test screen.\n", address);
  lcd = new LiquidCrystal_I2C(address, 16, 2);
  lcd->init();
  lcd->backlight();
  showLines("AQUA-AI LCD TEST", "I2C 0x" + String(address, HEX));
  Serial.println("LCD: if the screen is lit but shows no text or only blocks, turn the contrast potentiometer "
                 "on the backpack. An answering address only proves the backpack chip responds, not the display.");
  delay(3000);  // keep the test screen readable before the normal pages start
}

// pH line: the calibrated pH, or the reason there is none. Never shows a voltage.
String phLcd(const Measure& m) {
  if (!m.wired) return "pH: off";
  if (!m.calibrated) return "pH: CAL ERROR";            // PH_V_AT_7 / PH_V_AT_4 missing or equal
  if (m.valid) return "pH: " + String(m.value, 2);
  if (m.raw < NO_SIGNAL_V) return "pH: NO SIGNAL";       // wire off or output ~0 V
  if (m.raw >= ADC_MAX_V) return "pH: OVER RANGE";       // ADC clipped: check the divider
  return "pH: CAL ERROR";                                 // result outside 0-14 with this calibration
}

// Short LCD form: "off", "1.23V raw", "INVALID", or the calibrated value with unit.
String lcdValue(const Measure& m, const char* rawUnit, const char* unit, int decimals) {
  if (!m.wired) return "off";
  if (!m.calibrated) return String(m.raw, 2) + rawUnit + " raw";
  if (!m.valid) return "INVALID";
  return String(m.value, decimals) + unit;
}

void showLines(String a, String b) {
  while (a.length() < 16) a += ' ';
  while (b.length() < 16) b += ' ';
  lcd->setCursor(0, 0);
  lcd->print(a.substring(0, 16));
  lcd->setCursor(0, 1);
  lcd->print(b.substring(0, 16));
}

void updateDisplay(const Readings& r) {
  if (!lcd || millis() - lcdPageAt < LCD_PAGE_MS) return;
  lcdPageAt = millis();
  if (RAW_DIAGNOSTIC && lcdPage < 2) {
    // RAW pin voltages, not measurements: no ppm / pH / NTU units.
    if (lcdPage == 0) showLines("RAW TDS " + String(rawPinV[0], 2) + "V", phLcd(r.ph));  // pH raw V stays on Serial
    if (lcdPage == 1) showLines("RAW TURB " + String(rawPinV[2], 2) + "V", "RAW FLOW " + rawFlowText);
  } else {
    if (lcdPage == 0) showLines("TDS " + lcdValue(r.tds, "V", " ppm", 0), phLcd(r.ph));
    if (lcdPage == 1) showLines("Turb " + lcdValue(r.turbidity, "V", " NTU", 1), "Flow " + lcdValue(r.flow, "Hz", " L/min", 2));
  }
  if (lcdPage == 2) {
    showLines(WiFi.status() == WL_CONNECTED ? "WiFi " + String(WiFi.RSSI()) + " dBm" : "WiFi offline",
              "Dasboard " + cloudState);
  }
  lcdPage = (lcdPage + 1) % 3;
}
