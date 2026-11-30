/**
 * Platform item 2: « Connecter mon téléphone ». The web app shows a QR code holding
 * sklubot://sign-in?server=<server address>&code=<one-time code> (server/src/qrsignin.ts). The phone's camera opens the
 * app on it; the app asks « Se connecter à <adresse> ? » and only then exchanges the code (POST /auth/qr-sign-in).
 * Pure parsing here (no URL global needed in tests: the link is read by hand).
 */
const CODE = /^[A-Za-z0-9_-]{32}$/;

export function parseSignInLink(url: string | null | undefined): { server: string; code: string } | null {
  if (!url) return null;
  const m = /^sklubot:\/\/sign-in\/?\?(.*)$/.exec(url.trim());
  if (!m) return null;
  const params: Record<string, string> = {};
  for (const part of m[1].split("&")) {
    const i = part.indexOf("=");
    if (i <= 0) continue;
    try { params[part.slice(0, i)] = decodeURIComponent(part.slice(i + 1).replace(/\+/g, " ")); } catch { return null; }
  }
  const code = params.code ?? "";
  const s = /^(https?):\/\/([^/?#\s]+)/i.exec(params.server ?? "");
  if (!CODE.test(code) || !s) return null;
  return { server: `${s[1].toLowerCase()}://${s[2]}`, code };
}
