// AQUA-AI — Firebase Web App configuration
// =========================================
//
// WHERE TO GET THESE VALUES
//   1. Open https://console.firebase.google.com and choose the project
//      "solar-power-desalination".
//   2. Click the gear icon (top left) → "Project settings" → "General" tab.
//   3. Scroll to "Your apps" and select the Web app "AQUA-AI-Dashboard".
//   4. Under "SDK setup and configuration" choose "Config".
//   5. Copy each value from that snippet into the matching line below,
//      replacing the PASTE_..._HERE text (keep the quotes and commas).
//   6. Save this file and reload the dashboard.
//
// Copy ONLY the values. Do not paste the "import ..." or "initializeApp(...)"
// lines from the Firebase snippet into this file.
//
// SECURITY
//   These values identify your Firebase project to the browser. They are not
//   passwords — real protection comes from Firebase Authentication plus the
//   Realtime Database rules. Still, NEVER put a password, auth token, or
//   service-account key in this file (or anywhere in this folder): every file
//   here is downloaded by every visitor's browser.

export const firebaseConfig = {
  apiKey: "AIzaSyBcOIhSPuv4Cljl3K-ovMbbiaocG8vTJiU",
  authDomain: "solar-power-desalination.firebaseapp.com",
  // You supplied this URL (Realtime Database → Data tab, top of the page).
  databaseURL: "https://solar-power-desalination-default-rtdb.asia-southeast1.firebasedatabase.app",
  // You supplied this project ID.
  projectId: "solar-power-desalination",
  storageBucket: "solar-power-desalination.firebasestorage.app",
  messagingSenderId: "760068269983",
  appId: "1:760068269983:web:267b3ebff59b00b60dffaa",
  // If the Firebase snippet also shows measurementId, you may paste it here;
  // the dashboard does not use it.
};
