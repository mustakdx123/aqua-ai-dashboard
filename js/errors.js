// AQUA-AI — plain-language messages for Firebase and loading errors.

export function isPermissionDenied(error) {
  const text = `${error?.code ?? ""} ${error?.message ?? ""}`;
  return /permission[_ -]?denied/i.test(text);
}

/** Describes a Realtime Database read error. kind: "permission-denied" | "error". */
export function describeDbError(error) {
  if (isPermissionDenied(error)) {
    return {
      kind: "permission-denied",
      message: "Permission denied: the database rules do not allow this account to read this path.",
    };
  }
  return { kind: "error", message: `Read failed: ${error?.message || String(error)}` };
}

const WRONG_LOGIN = "Email or password is incorrect.";
const BAD_API_KEY = 'The "apiKey" in js/firebase-config.js was rejected by Firebase. Copy it again from Project Settings.';

const AUTH_MESSAGES = {
  "auth/invalid-email": "That email address is not valid.",
  "auth/missing-email": "Please enter your email address.",
  "auth/missing-password": "Please enter your password.",
  "auth/invalid-credential": WRONG_LOGIN,
  "auth/invalid-login-credentials": WRONG_LOGIN,
  "auth/wrong-password": WRONG_LOGIN,
  "auth/user-not-found": WRONG_LOGIN,
  "auth/user-disabled": "This account has been disabled in Firebase Authentication.",
  "auth/too-many-requests": "Too many attempts. Wait a few minutes, then try again.",
  "auth/network-request-failed": "Network error: check your internet connection and try again.",
  "auth/operation-not-allowed": "Email/Password sign-in is not enabled in Firebase Authentication → Sign-in method.",
  "auth/invalid-api-key": BAD_API_KEY,
  "auth/api-key-not-valid.-please-pass-a-valid-api-key.": BAD_API_KEY,
  "auth/app-not-authorized": "This app is not authorized for the Firebase project. Check the apiKey and appId in js/firebase-config.js.",
  "auth/unauthorized-domain": "This web address is not listed in Firebase Authentication → Settings → Authorized domains.",
  "auth/configuration-not-found": "Firebase Authentication is not set up for this project, or the config belongs to another project.",
};

/** Turns a Firebase Auth error into a message for the login form. */
export function describeAuthError(error) {
  const code = typeof error?.code === "string" ? error.code : "";
  if (AUTH_MESSAGES[code]) return AUTH_MESSAGES[code];
  if (code.includes("api-key")) return BAD_API_KEY;
  return `Sign-in failed${code ? ` (${code})` : ""}. Check the diagnostics below the form or the browser console (F12).`;
}

/** Explains why js/firebase-config.js or js/settings.js failed to load. */
export function describeModuleLoadError(file, error) {
  const message = error?.message || String(error);
  if (/module specifier/i.test(message)) {
    return `${file} contains an "import" line. Paste only the values (apiKey, authDomain, …) into the existing object; do not paste the import or initializeApp lines from the Firebase snippet.`;
  }
  if (error?.name === "SyntaxError") {
    return `${file} has a typing mistake (${message}). Check for a missing comma, quote or curly bracket.`;
  }
  if (/fetch|404|not found/i.test(message)) {
    return `${file} could not be found or loaded (${message}).`;
  }
  return `${file} could not be loaded: ${message}`;
}
