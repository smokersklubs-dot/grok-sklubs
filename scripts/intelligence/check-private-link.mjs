/** Read-only preflight. Exit 2 means the private link works but no verified engine is ready. */
import { pathToFileURL } from "node:url";
const HOST = "ollobu-preprod-orchestrator";
const allowedAliases = new Set(["qwen4-35b-a3b", "deepseek-9b", "kimi-k3-9b", "venus"]);

export async function checkPrivateLink({env = process.env, request = fetch} = {}) {
  const host = env.CONTABO_ORCHESTRATOR_HOST;
  const port = Number(env.CONTABO_ORCHESTRATOR_PORT || 8000);
  const token = env.CONTABO_ORCHESTRATOR_TOKEN;
  const report = {network: false, auth: false, engine: false, idle: false, models: [], reason: "configuration_invalid"};
  if (host !== HOST || port !== 8000 || typeof token !== "string" ||
      token.length < 32 || token.length > 512 || /[^!-~]/.test(token)) return report;
  const get = (path, authenticated = false) => request(`http://${host}:${port}${path}`, {
    method: "GET", redirect: "error", signal: AbortSignal.timeout(10000),
    headers: authenticated ? {Authorization: "Bearer " + token, Accept: "application/json"} : {Accept: "application/json"}
  });
  try {
    const health = await get("/healthz");
    if (health.status !== 200 || (await health.json()).status !== "ok") return {...report, reason: "health_failed"};
    report.network = true;
    const denied = await get("/v1/capabilities");
    if (![401, 403].includes(denied.status)) return {...report, reason: "unauthenticated_access_not_refused"};
    const cap = await get("/v1/capabilities", true);
    if (cap.status !== 200) return {...report, reason: "authenticated_capabilities_failed"};
    const data = await cap.json();
    if (data.client !== "qualification") return {...report, reason: "unexpected_client"};
    report.auth = true;
    if (!Array.isArray(data.models) || data.models.some(x => typeof x !== "string")) return {...report, reason: "invalid_inventory"};
    report.models = [...new Set(data.models.filter(x => allowedAliases.has(x)))];
    if (data.engine_reachable !== true || !report.models.includes(data.model)) return {...report, reason: "no_verified_engine"};
    report.engine = true;
    report.idle = data.active === 0 && data.queued === 0;
    return {...report, reason: report.idle ? "ready_for_qualification" : "engine_occupied"};
  } catch {
    // Network errors never leak host details, tokens or upstream bodies.
    return {...report, reason: "private_link_unavailable"};
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const report = await checkPrivateLink();
  console.log(JSON.stringify(report));
  process.exitCode = !report.network || !report.auth ? 1 : !report.engine || !report.idle ? 2 : 0;
}
