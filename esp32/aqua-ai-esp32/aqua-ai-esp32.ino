// AQUA-AI ESP32 firmware (DOIT ESP32 DEVKIT V1)
// Wi-Fi -> Firebase Email/Password sign-in
// Features:
// 1. Firebase status heartbeat
// 2. Device information upload to /info
// 3. Raw diagnostics and valid calibrated readings to /current and /history
// 4. Secure HTTPS with certificate verification
//
// Tabs required:
// config.h
// measurements.h
// sensors.ino
// display.ino
// secrets.h
//
// NOTE:
// - No pump/relay control is implemented.
// - Raw voltages are uploaded only for sensors enabled in config.h; calibrated values are uploaded only when valid.
// - Keep secrets.h private.

#include <WiFi.h>
#include <WiFiClientSecure.h>
#include <HTTPClient.h>

#include "secrets.h"
#include "config.h"
#include "measurements.h"

// --------------------------------------------------
// FIREBASE CONFIGURATION
// --------------------------------------------------

const char* API_KEY =
    "AIzaSyBcOIhSPuv4Cljl3K-ovMbbiaocG8vTJiU";

const char* DB_URL =
    "https://solar-power-desalination-default-rtdb.asia-southeast1.firebasedatabase.app";

const char* DEVICE_PATH = "/devices/test-device";

// --------------------------------------------------
// TIMING
// --------------------------------------------------

const unsigned long HEARTBEAT_MS = 30000;
const unsigned long TOKEN_RENEW_MS = 50UL * 60 * 1000;

// --------------------------------------------------
// ROOT CERTIFICATES
// --------------------------------------------------

const char* ROOT_CA = R"PEM(
-----BEGIN CERTIFICATE-----
MIIFVzCCAz+gAwIBAgINAgPlk28xsBNJiGuiFzANBgkqhkiG9w0BAQwFADBHMQsw
CQYDVQQGEwJVUzEiMCAGA1UEChMZR29vZ2xlIFRydXN0IFNlcnZpY2VzIExMQzEU
MBIGA1UEAxMLR1RTIFJvb3QgUjEwHhcNMTYwNjIyMDAwMDAwWhcNMzYwNjIyMDAw
MDAwWjBHMQswCQYDVQQGEwJVUzEiMCAGA1UEChMZR29vZ2xlIFRydXN0IFNlcnZp
Y2VzIExMQzEUMBIGA1UEAxMLR1RTIFJvb3QgUjEwggIiMA0GCSqGSIb3DQEBAQUA
A4ICDwAwggIKAoICAQC2EQKLHuOhd5s73L+UPreVp0A8of2C+X0yBoJx9vaMf/vo
27xqLpeXo4xL+Sv2sfnOhB2x+cWX3u+58qPpvBKJXqeqUqv4IyfLpLGcY9vXmX7w
Cl7raKb0xlpHDU0QM+NOsROjyBhsS+z8CZDfnWQpJSMHobTSPS5g4M/SCYe7zUjw
TcLCeoiKu7rPWRnWr4+wB7CeMfGCwcDfLqZtbBkOtdh+JhpFAz2weaSUKK0Pfybl
qAj+lug8aJRT7oM6iCsVlgmy4HqMLnXWnOunVmSPlk9orj2XwoSPwLxAwAtcvfaH
szVsrBhQf4TgTM2S0yDpM7xSma8ytSmzJSq0SPly4cpk9+aCEI3oncKKiPo4Zor8
Y/kB+Xj9e1x3+naH+uzfsQ55lVe0vSbv1gHR6xYKu44LtcXFilWr06zqkUspzBmk
MiVOKvFlRNACzqrOSbTqn3yDsEB750Orp2yjj32JgfpMpf/VjsPOS+C12LOORc92
wO1AK/1TD7Cn1TsNsYqiA94xrcx36m97PtbfkSIS5r762DL8EGMUUXLeXdYWk70p
aDPvOmbsB4om3xPXV2V4J95eSRQAogB/mqghtqmxlbCluQ0WEdrHbEg8QOB+DVrN
VjzRlwW5y0vtOUucxD/SVRNuJLDWcfr0wbrM7Rv1/oFB2ACYPTrIrnqYNxgFlQID
AQABo0IwQDAOBgNVHQ8BAf8EBAMCAYYwDwYDVR0TAQH/BAUwAwEB/zAdBgNVHQ4E
FgQU5K8rJnEaK0gnhS9SZizv8IkTcT4wDQYJKoZIhvcNAQEMBQADggIBAJ+qQibb
C5u+/x6Wki4+omVKapi6Ist9wTrYggoGxval3sBOh2Z5ofmmWJyq+bXmYOfg6LEe
QkEzCzc9zolwFcq1JKjPa7XSQCGYzyI0zzvFIoTgxQ6KfF2I5DUkzps+GlQebtuy
h6f88/qBVRRiClmpIgUxPoLW7ttXNLwzldMXG+gnoot7TiYaelpkttGsN/H9oPM4
7HLwEXWdyzRSjeZ2axfG34arJ45JK3VmgRAhpuo+9K4l/3wV3s6MJT/KYnAK9y8J
ZgfIPxz88NtFMN9iiMG1D53Dn0reWVlHxYciNuaCp+0KueIHoI17eko8cdLiA6Ef
MgfdG+RCzgwARWGAtQsgWSl4vflVy2PFPEz0tv/bal8xa5meLMFrUKTX5hgUvYU/
Z6tGn6D/Qqc6f1zLXbBwHSs09dR2CQzreExZBfMzQsNhFRAbd03OIozUhfJFfbdT
6u9AWpQKXCBfTkBdYiJ23//OYb2MI3jSNwLgjt7RETeJ9r/tSQdirpLsQBqvFAnZ
0E6yove+7u7Y/9waLd64NnHi/Hm3lCXRSHNboTXns5lndcEZOitHTtNCjv0xyBZm
2tIMPNuzjsmhDYAPexZ3FL//2wmUspO8IFgV6dtxQ/PeEMMA3KgqlbbC1j+Qa3bb
bP6MvPJwNQzcmRk13NfIRmPVNnGuV/u3gm3c
-----END CERTIFICATE-----
-----BEGIN CERTIFICATE-----
MIICCTCCAY6gAwIBAgINAgPlwGjvYxqccpBQUjAKBggqhkjOPQQDAzBHMQswCQYD
VQQGEwJVUzEiMCAGA1UEChMZR29vZ2xlIFRydXN0IFNlcnZpY2VzIExMQzEUMBIG
A1UEAxMLR1RTIFJvb3QgUjQwHhcNMTYwNjIyMDAwMDAwWhcNMzYwNjIyMDAwMDAw
WjBHMQswCQYDVQQGEwJVUzEiMCAGA1UEChMZR29vZ2xlIFRydXN0IFNlcnZpY2Vz
IExMQzEUMBIGA1UEAxMLR1RTIFJvb3QgUjQwdjAQBgcqhkjOPQIBBgUrgQQAIgNi
AATzdHOnaItgrkO4NcWBMHtLSZ37wWHO5t5GvWvVYRg1rkDdc/eJkTBa6zzuhXyi
QHY7qca4R9gq55KRanPpsXI5nymfopjTX15YhmUPoYRlBtHci8nHc8iMai/lxKvR
HYqjQjBAMA4GA1UdDwEB/wQEAwIBhjAPBgNVHRMBAf8EBTADAQH/MB0GA1UdDgQW
BBSATNbrdP9JNqPV2Py1PsVq8JQdjDAKBggqhkjOPQQDAwNpADBmAjEA6ED/g94D
9J+uHXqnLrmvT/aDHQ4thQEd0dlq7A/Cr8deVl5c1RxYIigL9zC2L7F8AjEA8GE8
p/SgguMh1YQdc4acLa/KNJvxn7kjNuK8YAOdgLOaVsjh4rsUecrNIdSUtUlD
-----END CERTIFICATE-----
)PEM";

// --------------------------------------------------
// GLOBAL VARIABLES
// --------------------------------------------------

String idToken;
String cloudState = "no login";

unsigned long tokenAt = 0;
unsigned long lastBeat = 0;
unsigned long lastRead = 0;
unsigned long lastHistory = 0;
unsigned long lastRawDiag = 0;

Readings readings;

float rawPinV[3] = {0, 0, 0};
String rawFlowText = "off";

// --------------------------------------------------
// JSON HELPER
// --------------------------------------------------

String jsonField(const String& body, const char* key) {
  int i = body.indexOf(String("\"") + key + "\"");

  if (i < 0) {
    return "";
  }

  i = body.indexOf(':', i);

  if (i < 0) {
    return "";
  }

  i = body.indexOf('"', i);

  if (i < 0) {
    return "";
  }

  return body.substring(i + 1, body.indexOf('"', i + 1));
}

// --------------------------------------------------
// WI-FI
// --------------------------------------------------

bool connectWifi() {
  if (WiFi.status() == WL_CONNECTED) {
    return true;
  }

  Serial.print("Wi-Fi: connecting");

  WiFi.mode(WIFI_STA);
  WiFi.begin(WIFI_SSID, WIFI_PASSWORD);

  for (int i = 0;
       i < 40 && WiFi.status() != WL_CONNECTED;
       i++) {
    delay(500);
    Serial.print('.');
  }

  if (WiFi.status() == WL_CONNECTED) {
    Serial.println(
        " OK, RSSI " + String(WiFi.RSSI()) + " dBm");
  } else {
    Serial.println(" FAILED");
  }

  return WiFi.status() == WL_CONNECTED;
}

// --------------------------------------------------
// HTTPS REQUEST
// --------------------------------------------------

int request(
    const char* method,
    const String& url,
    const String& body,
    String& reply) {

  WiFiClientSecure client;
  client.setCACert(ROOT_CA);

  HTTPClient http;

  if (!http.begin(client, url)) {
    reply = "HTTP begin failed";
    return -1;
  }

  http.addHeader("Content-Type", "application/json");

  int code = http.sendRequest(method, body);

  reply = http.getString();

  http.end();

  return code;
}

// --------------------------------------------------
// FIREBASE SIGN-IN
// --------------------------------------------------

bool signIn() {
  String reply;

  String body =
      String("{\"email\":\"") +
      DEVICE_EMAIL +
      "\",\"password\":\"" +
      DEVICE_PASSWORD +
      "\",\"returnSecureToken\":true}";

  int code = request(
      "POST",
      String(
          "https://identitytoolkit.googleapis.com/v1/accounts:"
          "signInWithPassword?key=") +
          API_KEY,
      body,
      reply);

  if (code != 200) {
    Serial.printf(
        "Firebase sign-in FAILED (HTTP %d): %s\n",
        code,
        jsonField(reply, "message").c_str());

    cloudState = "login failed";
    return false;
  }

  idToken = jsonField(reply, "idToken");
  tokenAt = millis();

  Serial.println(
      "Firebase sign-in OK. Device UID (put this in the rules): " +
      jsonField(reply, "localId"));

  return idToken.length() > 0;
}

// --------------------------------------------------
// FIREBASE DATABASE WRITE
// --------------------------------------------------

bool writeDb(
    const char* method,
    const char* path,
    const String& body) {

  if (idToken.isEmpty()) {
    Serial.printf(
        "Firebase %s %s: FAILED (no ID token)\n",
        method,
        path);

    cloudState = "no token";
    return false;
  }

  String reply;

  int code = request(
      method,
      String(DB_URL) +
          DEVICE_PATH +
          path +
          ".json?auth=" +
          idToken,
      body,
      reply);

  if (code == 200) {
    Serial.printf(
        "Firebase %s %s: OK\n",
        method,
        path);

    cloudState = "OK";
    return true;
  }

  if (code == 401 || code == 403) {
    Serial.printf(
        "Firebase %s %s: DENIED (HTTP %d). "
        "Check the published rules and device UID.\n",
        method,
        path,
        code);

    cloudState = "denied";
  } else {
    Serial.printf(
        "Firebase %s %s: failed (HTTP %d): %s\n",
        method,
        path,
        code,
        reply.c_str());

    cloudState = "error " + String(code);
  }

  return false;
}

// --------------------------------------------------
// STATUS HEARTBEAT
// --------------------------------------------------

void sendHeartbeat() {
  // pump_on is intentionally not sent.
  // Pump/relay control is not implemented.

  String body =
      String("{\"last_seen\":{\".sv\":\"timestamp\"},"
             "\"wifi_connected\":true,\"wifi_rssi\":") +
      WiFi.RSSI() +
      ",\"uptime_s\":" +
      (millis() / 1000) +
      "}";

  writeDb("PATCH", "/status", body);
}

// --------------------------------------------------
// DEVICE INFORMATION
// --------------------------------------------------

void sendDeviceInfo() {
  String body =
      "{\"name\":\"AQUA-AI Desalination System\","
      "\"firmware\":\"1.0.0\","
      "\"hardware\":\"ESP32 DevKit V1\"}";

  writeDb("PATCH", "/info", body);
}

// --------------------------------------------------
// SENSOR JSON
// --------------------------------------------------

String readingsJson(const Readings& r) {
  String fields;

  // Upload RAW pin voltages for physically connected sensors so the dashboard can
  // show real diagnostics before calibration. These are NOT pH, ppm, or NTU.
  if (r.tds.wired) {
    fields += ",\"tds_raw_v\":" + String(r.tds.raw, 3);
    if (r.tds.valid) fields += ",\"tds_ppm\":" + String(r.tds.value, 1);
  }

  if (r.ph.wired) {
    fields += ",\"ph_raw_v\":" + String(r.ph.raw, 3);
    if (r.ph.valid) fields += ",\"ph\":" + String(r.ph.value, 2);
  }

  if (r.turbidity.wired) {
    fields += ",\"turbidity_raw_v\":" + String(r.turbidity.raw, 3);
    if (r.turbidity.valid) fields += ",\"turbidity_ntu\":" + String(r.turbidity.value, 1);
  }

  if (r.flow.wired) {
    fields += ",\"flow_raw_hz\":" + String(r.flow.raw, 3);
    if (r.flow.valid) {
      fields += ",\"flow_rate\":" + String(r.flow.value, 2) +
                ",\"flow_unit\":\"L/min\"";
    }
  }

  // Do not write a timestamp-only object if no sensors are enabled.
  if (fields.isEmpty()) return "";

  return String("{\"ts\":{\".sv\":\"timestamp\"}") + fields + "}";
}

// --------------------------------------------------
// UPLOAD SENSOR READINGS
// --------------------------------------------------

void uploadReadings(const Readings& r) {
  String json = readingsJson(r);

  if (json.isEmpty()) {
    // No calibrated readings available.
    // Avoid sending fake sensor values.
    return;
  }

  bool currentOK =
      writeDb("PUT", "/current", json);

  if (!currentOK) {
    return;
  }

  if (lastHistory == 0 ||
      millis() - lastHistory >= HISTORY_MS) {

    if (writeDb("POST", "/history", json)) {
      lastHistory = millis();
    }
  }
}

// --------------------------------------------------
// SETUP
// --------------------------------------------------

void setup() {
  Serial.begin(115200);

  delay(500);

  Serial.println();
  Serial.println("AQUA-AI ESP32 firmware starting...");

  if (strstr(
          WIFI_SSID WIFI_PASSWORD DEVICE_EMAIL DEVICE_PASSWORD,
          "PASTE_")) {

    Serial.println(
        "ERROR: secrets.h still has PASTE_ placeholders.");

    Serial.println(
        "Fill in secrets.h and upload again. Stopping.");

    while (true) {
      delay(1000);
    }
  }

  beginSensors();
  beginDisplay();

  Serial.println("Sensor initialization complete.");
  Serial.println("Pump/relay control is not implemented.");
}

// --------------------------------------------------
// MAIN LOOP
// --------------------------------------------------

void loop() {
  // Read sensors on the configured interval.
  if (lastRead == 0 ||
      millis() - lastRead >= READ_MS) {

    lastRead = millis();

    readSensors(readings);
    printReadings(readings);
  }

  // Raw diagnostic output.
  if (RAW_DIAGNOSTIC &&
      (lastRawDiag == 0 ||
       millis() - lastRawDiag >= RAW_DIAG_MS)) {

    lastRawDiag = millis();

    printRawDiagnostics();
  }

  // Update LCD.
  updateDisplay(readings);

  // Heartbeat interval.
  if (lastBeat != 0 &&
      millis() - lastBeat < HEARTBEAT_MS) {
    return;
  }

  lastBeat = millis();

  // Wi-Fi connection.
  if (!connectWifi()) {
    cloudState = "no WiFi";
    return;
  }

  // Firebase sign-in and token renewal.
  if (idToken.isEmpty() ||
      millis() - tokenAt > TOKEN_RENEW_MS) {

    if (!signIn()) {
      return;
    }
  }

  // Upload status and device information.
  sendHeartbeat();
  sendDeviceInfo();

  // Upload only valid, calibrated sensor readings.
  uploadReadings(readings);
}