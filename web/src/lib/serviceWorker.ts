// A CDN can still serve the old worker at /sw.js after a release. Keep the
// same root scope and key the script URL to the first 12 hex digits of its SHA-256.
export const SERVICE_WORKER_URL = "/sw.js?v=8332b63400b8";
