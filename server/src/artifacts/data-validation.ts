/** Shared storage validation for native artifact values and records, including workflow writes. */
import { countExportSecretMatches } from "../shared-secrets.js";
import { fail } from "../routeinput.js";
export function checkArtifactDataContent(value: unknown) {
  if (countExportSecretMatches(value)) fail(400, "Potential secret detected. Remove it before saving.");
}
const protectedFields = new Set([
  "prototype", "proto", "constructor", "password", "passwd", "pwd", "passcode", "secret",
  "clientsecret", "apikey", "accesskey", "secretkey", "token", "authtoken", "accesstoken",
  "refreshtoken", "sessiontoken", "authorization", "cookie", "privatekey", "bearertoken",
]);
export function serializeArtifactData(value: unknown): string {
  checkArtifactDataContent(value);
  try {
    const payload = JSON.stringify(value, (key, v) => {
      if (protectedFields.has(key.replace(/[_ -]/g, "").toLowerCase()) ||
        (typeof v === "number" && (!Number.isFinite(v) || (Number.isInteger(v) && !Number.isSafeInteger(v))))) throw new Error();
      return v;
    });
    if (typeof payload !== "string") throw new Error();
    return payload;
  } catch { return fail(400, "Invalid data or sensitive field."); }
}
