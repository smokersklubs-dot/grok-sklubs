import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

// The Studio's home lists the owner's video projects (studioprojects.ts): newest first, with title, length, format,
// and only the owner's own: another account never sees them, and an ordinary page is not a video project.
process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "sklubot-studio-projects-"));
process.env.SESSION_SECRET = "test-secret-test-secret-test-secret";
process.env.NO_SCHEDULER = "1";
process.env.COMPUTER = "browser";
process.env.OPEN_SIGNUP = "1";
process.env.EMAIL_VERIFICATION = "0";
process.env.PUBLIC_URL = "https://bots.example.test";
delete process.env.MAX_BOTS;
delete process.env.HOSTED_MODE;

const { api } = await import("../src/routes.js");
const { bots } = await import("../src/store.js");
const { storeBytes } = await import("../src/computer.js");

function client() {
  let cookie = "";
  return async (method: string, url: string, body?: unknown) => {
    const res = await api.request(url, { method, headers: { "content-type": "application/json", origin: process.env.PUBLIC_URL!, host: "bots.example.test", ...(cookie ? { cookie } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
    const set = res.headers.get("set-cookie");
    if (set?.startsWith("sklubot_session=")) cookie = set.split(";")[0];
    const text = await res.text();
    let json: any = null; try { json = JSON.parse(text); } catch { /* not JSON */ }
    return { status: res.status, json, text };
  };
}

test("the home lists the owner's montages, newest first, and nobody else's", async () => {
  const owner = client(), other = client();
  const user = (await owner("POST", "/auth/signup", { email: "accueil@example.com", name: "Accueil", password: "mot-de-passe-test", locale: "fr", acceptTerms: true })).json.user.id;
  await other("POST", "/auth/signup", { email: "autre@example.com", name: "Autre", password: "mot-de-passe-test", locale: "fr", acceptTerms: true });
  const bot = bots.list(user).find(x => x.kind === "agent")!.id;
  const story = (title: string, aspect: string, seconds: number[]) => ({ title, aspect, audio: "", offset: 0, muted: false,
    scenes: seconds.map((s, i) => ({ style: "draw", text: "Plan " + (i + 1), seconds: s, media: "" })) });

  assert.deepEqual((await owner("GET", "/video-studio/projects")).json, { projects: [] });
  const first = await owner("POST", "/bots/" + bot + "/video-studio", { key: "11111111-1111-4111-8111-111111111111", story: story("Visite atelier", "vertical", [3, 4.5]) });
  assert.equal(first.status, 200, first.text);
  await new Promise(r => setTimeout(r, 1100));
  const second = await owner("POST", "/bots/" + bot + "/video-studio", { key: "22222222-2222-4222-8222-222222222222", story: story("Déballage", "square", [2]) });
  assert.equal(second.status, 200, second.text);

  const listed = (await owner("GET", "/video-studio/projects")).json.projects;
  assert.deepEqual(listed.map((p: any) => [p.title, p.aspect, p.seconds, p.exported, p.botId]),
    [["Déballage", "square", 2, false, bot], ["Visite atelier", "vertical", 7.5, false, bot]]);
  assert.equal(listed[0].token, second.json.token);
  assert.equal(listed[0].thumb, undefined, "no picture in the film: no thumbnail");

  assert.deepEqual((await other("GET", "/video-studio/projects")).json, { projects: [] }, "another account sees none");
  assert.equal((await client()("GET", "/video-studio/projects")).status, 401);
});


test("the first owned visual source may be a video or a visible overlay, never another account's file", async () => {
  const owner = client(), other = client();
  const user = (await owner("POST", "/auth/signup", { email: "thumb-owner@example.com", name: "Owner", password: "password-123", locale: "fr", acceptTerms: true })).json.user.id;
  const outsider = (await other("POST", "/auth/signup", { email: "thumb-other@example.com", name: "Other", password: "password-123", locale: "fr", acceptTerms: true })).json.user.id;
  const bot = bots.list(user).find(x => x.kind === "agent")!.id;
  const otherBot = bots.list(outsider).find(x => x.kind === "agent")!.id;
  storeBytes(bot, "uploads", "intro.mp4", Buffer.from("fixture"));
  storeBytes(bot, "uploads", "overlay.png", Buffer.from("fixture"));
  storeBytes(otherBot, "uploads", "secret.png", Buffer.from("fixture"));
  const story = (title: string, media: string, clips: any[] = []) => ({ title, aspect: "portrait", audio: "", offset: 0, muted: false, scenes: [{ style: "draw", text: "", seconds: 2, media }], clips });
  const put = async (id: string, value: any) => {
    const res = await owner("POST", "/bots/" + bot + "/video-studio", { key: id, story: value });
    assert.equal(res.status, 200, res.text);
  };
  await put("11111111-1111-4111-8111-111111111112", story("Video", "uploads/intro.mp4"));
  await put("22222222-2222-4222-8222-222222222223", story("Overlay", "", [{ id: "c1", kind: "visual", name: "Logo", path: "uploads/overlay.png", start: 0, inPoint: 0, outPoint: 1 }]));
  const foreign = await owner("POST", "/bots/" + bot + "/video-studio", { key: "33333333-3333-4333-8333-333333333334", story: story("Foreign", "uploads/secret.png") });
  assert.equal(foreign.status, 400, "another bot’s file is not a valid source");
  const list = (await owner("GET", "/video-studio/projects")).json.projects;
  assert.equal(list.find((p: any) => p.title === "Video").thumbVideo, "uploads/intro.mp4");
  assert.equal(list.find((p: any) => p.title === "Overlay").thumb, "uploads/overlay.png");
  assert.equal(list.find((p: any) => p.title === "Foreign"), undefined);
  assert.deepEqual((await other("GET", "/video-studio/projects")).json, { projects: [] });
});
