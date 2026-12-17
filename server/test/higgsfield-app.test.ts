import assert from "node:assert/strict";
import { test } from "node:test";
import { higgsfieldAppFor, higgsfieldAppImage, type AppCall } from "../src/higgsfield-app.ts";
import { generateImage, higgsfieldAppListed } from "../src/images.ts";

// The shapes below are the ones the real Higgsfield app answered when Nano Banana 3 was run through it once (December 2026).
const JOB = "c266a035-8f08-4d43-ad1a-2fa34d80b833";
const SUBMITTED = `Note: adjustments applied — params.model: "nano_banana_3" → "nano_banana_3"\n\nSubmitted 1 job.\n- ${JOB}  "Affiche minimaliste"\n`;
const waiting = JSON.stringify({ jobs: [{ index: 0, job_id: JOB, status: "in_progress", type: "image", model: "nano_banana_3" }], summary: { total: 1, completed: 0 }, all_terminal: false, timed_out: true });
const done = JSON.stringify({ jobs: [{ index: 0, job_id: JOB, status: "completed", type: "image", model: "nano_banana_3", result_url: "https://cdn.example.test/hf_1.png" }], summary: { total: 1, completed: 1 }, all_terminal: true });
const fast = { pollMs: 1, waitMs: 5_000 };

test("a picture: generate_image is called with the model, then jobs_wait until the job is completed", async () => {
  const calls: { tool: string; args: Record<string, unknown> }[] = [];
  const replies = [{ text: SUBMITTED, isError: false }, { text: waiting, isError: false }, { text: done, isError: false }];
  const call: AppCall = async (tool, args) => { calls.push({ tool, args }); return replies.shift()!; };
  const r = await higgsfieldAppImage(call, { prompt: "Affiche minimaliste", ...fast });
  assert.deepEqual(r.urls, ["https://cdn.example.test/hf_1.png"]);
  assert.equal(calls[0].tool, "generate_image");
  const p = (calls[0].args as { params: Record<string, unknown> }).params;
  assert.deepEqual([p.model, p.prompt, p.aspect_ratio, p.resolution], ["nano_banana_3", "Affiche minimaliste", "1:1", "1k"]);
  assert.equal("use_unlim" in p, false, "never decides which balance pays");
  assert.deepEqual(calls[1], { tool: "jobs_wait", args: { jobs: [{ index: 0, job_id: JOB }], timeout_seconds: 15 } });
  assert.equal(calls.length, 3);
});

test("an unlimited-allowance question submits nothing and is reported, not answered", async () => {
  let n = 0;
  const call: AppCall = async () => { n++; return { text: JSON.stringify({ unlim_choice: { question: "Which balance?" } }), isError: false }; };
  await assert.rejects(higgsfieldAppImage(call, { prompt: "x", ...fast }), /which balance pays.*nothing was generated or charged/);
  assert.equal(n, 1, "no second call");
});

test("a refusal, a missing job id, a failed or moderated job and a timeout are clean errors", async () => {
  await assert.rejects(higgsfieldAppImage(async () => ({ text: "insufficient credits", isError: true }), { prompt: "x", ...fast }), /refused the picture: insufficient credits/);
  await assert.rejects(higgsfieldAppImage(async () => ({ text: "Submitted 0 jobs.", isError: false }), { prompt: "x", ...fast }), /no job id/);
  for (const status of ["failed", "nsfw", "ip_detected"]) {
    const replies = [{ text: SUBMITTED, isError: false }, { text: JSON.stringify({ jobs: [{ status, error: "blocked" }] }), isError: false }];
    await assert.rejects(higgsfieldAppImage(async () => replies.shift()!, { prompt: "x", ...fast }), new RegExp(`generation ${status}: blocked`));
  }
  const slow = [{ text: SUBMITTED, isError: false }];
  await assert.rejects(higgsfieldAppImage(async () => slow.shift() ?? { text: waiting, isError: false }, { prompt: "x", pollMs: 1, waitMs: 30 }), /timed out/);
  const noUrl = [{ text: SUBMITTED, isError: false }, { text: JSON.stringify({ jobs: [{ status: "completed", result_url: "http://insecure.test/a.png" }] }), isError: false }];
  await assert.rejects(higgsfieldAppImage(async () => noUrl.shift()!, { prompt: "x", ...fast }), /without a picture address/);
});

test("a hiccup while waiting is asked again, an abort is not", async () => {
  const replies: (() => Promise<{ text: string; isError: boolean }>)[] = [async () => ({ text: SUBMITTED, isError: false }), async () => { throw new Error("socket hang up"); }, async () => ({ text: done, isError: false })];
  const r = await higgsfieldAppImage(async () => replies.shift()!(), { prompt: "x", ...fast });
  assert.equal(r.urls.length, 1);
  const ac = new AbortController(); ac.abort();
  await assert.rejects(higgsfieldAppImage(async () => ({ text: SUBMITTED, isError: false }), { prompt: "x", signal: ac.signal, ...fast }));
});

test("the user's app is found only when signed in and offering the two tools", () => {
  const tools = [{ name: "generate_image" }, { name: "jobs_wait" }, { name: "balance" }];
  const app = { id: "k1", name: "Higgsfield", url: "https://mcp.higgsfield.ai/mcp", status: "ready", tools };
  assert.equal(higgsfieldAppFor([app]), "k1");
  assert.equal(higgsfieldAppFor([{ ...app, status: "needs_auth" }]), null, "signed out");
  assert.equal(higgsfieldAppFor([{ ...app, tools: [{ name: "balance" }] }]), null, "tools missing");
  assert.equal(higgsfieldAppFor([{ ...app, id: "k2", name: "Other", url: "https://example.test/mcp" }]), null, "another app");
  assert.equal(higgsfieldAppFor([{ ...app, id: "k3", name: "higgsfield", url: "https://self-hosted.test/mcp" }]), "k3", "recognised by its name too");
});

test("it is off unless the operator lists higgsfield-app in IMAGE_PROVIDERS; a service without its app refuses", async () => {
  const was = process.env.IMAGE_PROVIDERS;
  try {
    delete process.env.IMAGE_PROVIDERS; assert.equal(higgsfieldAppListed(), false);
    process.env.IMAGE_PROVIDERS = "kie, higgsfield"; assert.equal(higgsfieldAppListed(), false, "the API provider is another thing");
    process.env.IMAGE_PROVIDERS = "kie, Higgsfield-App"; assert.equal(higgsfieldAppListed(), true);
  } finally { if (was === undefined) delete process.env.IMAGE_PROVIDERS; else process.env.IMAGE_PROVIDERS = was; }
  await assert.rejects(generateImage("x", undefined, { kind: "higgsfield-app", baseUrl: "", apiKey: "", model: "nano_banana_3" }), /not signed in/);
});
