import assert from "node:assert/strict";
import { existsSync, mkdtempSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { mustRun } from "./require-env.js";

process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "sklubot-react-browser-"));
process.env.SESSION_SECRET = "react-browser-test-secret-12345678";
process.env.NO_SCHEDULER = "1";
process.env.COMPUTER = "browser";
process.env.OPEN_SIGNUP = "1";
process.env.EMAIL_VERIFICATION = "0";
process.env.PUBLIC_URL = "https://react-browser.example.test";
process.env.DEMO_MODE = "1";
delete process.env.HOSTED_MODE;

const require = createRequire(import.meta.url);
let chromium: any;
try { chromium = require("playwright").chromium; } catch { /* optional locally; installed by CI */ }
const executablePath = process.env.ARTIFACT_TEST_CHROMIUM || chromium?.executablePath();
const available = chromium && executablePath && existsSync(executablePath);

test("compiled React is interactive inside the real native artifact sandbox", { skip: mustRun("browser", !available && "Chromium is not installed; CI installs Playwright and Chromium") }, async () => {
  const { api, site } = await import("../src/routes.js");
  const { users, bots, pages } = await import("../src/store.js");
  const { pageVersions, signPage } = await import("../src/pagefiles.js");
  const { saveReactArtifact } = await import("../src/reactartifacts.js");
  const signup = await api.request("/auth/signup", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: "browser@example.test", password: "mot-de-passe-test", acceptTerms: true }) });
  assert.equal(signup.status, 200);
  const user = users.byId((await signup.json() as any).user.id)!;
  const bot = bots.list(user.id).find(b => b.kind === "agent")!;
  const source = `import {useState} from "react"; import "./style.css";
    export default function App(){ const [n,setN]=useState(0), [s,setS]=useState("");
      async function inspect(){ let cookie=false,parent=false,network=false;
        try { document.cookie; } catch { cookie=true; }
        try { window.parent.document.getElementById("private-parent"); } catch { parent=true; }
        try { await fetch("https://outside.example.test/data"); } catch { network=true; }
        setS([cookie,parent,network].every(Boolean)?"Isolated":"Isolation failed"); }
      return <main><button onClick={()=>setN(n+1)}>Count {n}</button><button onClick={inspect}>Check isolation</button><output>{s}</output></main> }`;
  const saved = await saveReactArtifact({ title: "Counter", project: { format: "sklubot-react-project", version: 1, entry: "App.tsx", files: [{ path: "App.tsx", content: source }, { path: "style.css", content: "button{color:rgb(0,0,128)}" }] } }, { user, bot });
  const artifact = pages.byToken(saved.token, process.env.PUBLIC_URL!)!;
  const version = pageVersions.list(bot.id, artifact.path)[0].id;
  let preview = `/p/${saved.token}/v/${version}/${signPage(`version:${saved.token}:${version}`)}/`;
  const browser = await chromium.launch({ executablePath, headless: true, args: ["--disable-dev-shm-usage"] });
  let outsideRequests = 0;
  try {
    const context = await browser.newContext();
    await context.addCookies([{ name: "parent-secret", value: "synthetic", domain: "react-browser.example.test", path: "/", secure: true }]);
    await context.route("**/*", async (route: any) => {
      const url = new URL(route.request().url());
      if (url.origin !== process.env.PUBLIC_URL) { outsideRequests++; return route.abort(); }
      if (url.pathname === "/test-host") return route.fulfill({ contentType: "text/html", body: `<div id="private-parent">Private</div><iframe sandbox="allow-scripts" src="${preview}"></iframe>` });
      const response = await site.request(url.pathname + url.search);
      await route.fulfill({ status: response.status, headers: Object.fromEntries(response.headers), body: await response.text() });
    });
    const page = await context.newPage();
    await page.goto(process.env.PUBLIC_URL + "/test-host");
    const frame = page.frameLocator("iframe");
    await frame.getByRole("button", { name: "Count 0", exact: true }).click();
    assert.equal(await frame.getByRole("button", { name: "Count 1", exact: true }).textContent(), "Count 1");
    assert.equal(await frame.getByRole("button", { name: "Count 1", exact: true }).evaluate((element: HTMLElement) => getComputedStyle(element).color), "rgb(0, 0, 128)");
    await frame.getByRole("button", { name: "Check isolation" }).click();
    await frame.getByText("Isolated", { exact: true }).waitFor();
    assert.equal(outsideRequests, 0, "CSP blocks the request before the network route");
    const broken = await saveReactArtifact({ title: "Runtime failure fixture", project: { format: "sklubot-react-project", version: 1, entry: "App.tsx", files: [{ path: "App.tsx", content: 'export default function App(){throw new Error("Synthetic render failure")}' }] } }, { user, bot });
    preview = `/p/${broken.token}/v/${broken.versionId}/${signPage(`version:${broken.token}:${broken.versionId}`)}/`;
    await page.reload();
    await frame.getByRole("alert").getByRole("heading", { name: "Application preview failed" }).waitFor();
    assert.equal(await frame.getByText("Synthetic render failure", {exact:true}).count(), 0, "fallback does not show the raw error");
    assert.equal(outsideRequests, 0);
  } finally { await browser.close(); }
});
