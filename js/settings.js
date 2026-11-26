// AQUA-AI — dashboard behaviour settings.
// Nothing here is secret. Edit, save, and reload the page.

export const settings = {
  // The dashboard reads /devices/<deviceId>/info, /status, /current, /history.
  deviceId: "test-device",

  // If no new timestamp arrives from the device for this many seconds, the
  // dashboard shows "Device offline". Make it a few times longer than the
  // firmware's upload interval (e.g. firmware uploads every 10 s → 60 s here).
  offlineAfterSeconds: 60,

  // Maximum number of history entries downloaded for the graph.
  historyLimit: 200,

  // Only used to warn you if firebase-config.js belongs to a different project.
  expectedProjectId: "solar-power-desalination",

  // Reference limits shown as a small label under each reading, for
  // orientation only. They come from the Indian drinking-water standard
  // IS 10500:2012 (acceptable / permissible limits). Check them against the
  // edition you cite in your report. Set referenceLimits to null to hide them.
  referenceLimits: {
    source: "IS 10500:2012",
    tds_ppm: { acceptableMax: 500, permissibleMax: 2000 },
    ph: { min: 6.5, max: 8.5 },
    turbidity_ntu: { acceptableMax: 1, permissibleMax: 5 },
  },
};
