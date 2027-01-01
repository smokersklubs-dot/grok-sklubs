import { GpuDiscoveryError } from "./local-gpu-lab-client.js";
import type { Context, Hono } from "hono";
import type { TurnRequest, TurnResult } from "./llm/types.js";
import { localGpuConfig } from "./local-gpu-policy.js";
import { classifyLabJsonFailure, normalizeLabJson } from "./local-gpu-json.js";
import { TEXT_CASES, TEXT_CASE_DEFS, isTextCase, checkTextCase, localGpuQualificationPlan } from "./local-gpu-lab-cases.js";

type LabEnv = { Variables: { user: { id: string } } };
type Environment = Record<string, string | undefined>;
export const GPU_LAB_BASE = "/qualification/local-gpu";
export const MEDIA_CASES = ["flux-text", "flux-edit", "wan-text", "wan-image"] as const;
export type MediaCase = typeof MEDIA_CASES[number];
type RunText = (req: TurnRequest, jsonObject: boolean) => Promise<TurnResult>;
type RunMedia = (env: Environment, mode: MediaCase, signal: AbortSignal) => Promise<Record<string, unknown>>;
class LabError extends Error {
  constructor(readonly code: string, readonly status: 400|401|403|404|408|413|422|429|503) { super(code); }
}
async function readCase(req: Request): Promise<string> {
  if (req.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json" || !req.body)
    throw new LabError("invalid_case",400);
  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      (async () => {
        for (;;) {
          const part = await reader.read();
          if (part.done) break;
          size += part.value.byteLength;
          if (size > 128) throw new LabError("oversized_case",413);
          chunks.push(part.value);
        }
      })(),
      new Promise<never>((_,reject) => {timer = setTimeout(() => reject(new LabError("case_timeout",408)),5000);}),
    ]);
    const value: unknown = JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(Buffer.concat(chunks)));
    if (!value || Array.isArray(value) || typeof value !== "object" || Object.keys(value).join() !== "case"
      || !("case" in value) || typeof value.case !== "string") throw new LabError("invalid_case",400);
    return value.case;
  } catch (e) { if (e instanceof LabError) throw e; throw new LabError("invalid_case",400); }
  finally {clearTimeout(timer); void reader.cancel().catch(() => {});}
}

/** Mount after native session, origin, suspension and verified-email middleware.
 * Direct fixed synthetic cases only. Never invoke the agent, auxiliary models or external services. */
export function registerLocalGpuLabRoutes<E extends LabEnv>(
  api: Hono<E>, environment: () => Environment, owner: () => string | null, runText: RunText, runMedia: RunMedia,
) {
  let busy = false;
  function authorize(c: Context<E>) {
    c.header("Cache-Control","no-store");
    const env = environment();
    if (env.OLLOBU_GPU_QUALIFICATION_ENABLED !== "1" || env.OLLOBU_GPU_ISOLATED_LAB !== "1") throw new LabError("lab_disabled",404);
    const user = c.get("user");
    if (!user?.id) throw new LabError("sign_in_required",401);
    if (user.id !== owner()) throw new LabError("owner_required",403);
    if (c.req.header("sec-fetch-site") === "cross-site") throw new LabError("cross_site_refused",403);
    return {env,userId:user.id};
  }
  function failed(c: Context<E>, e: unknown) {
    const jsonFailure = classifyLabJsonFailure(e);
    const err = e instanceof LabError ? e : jsonFailure ? new LabError(jsonFailure.code, jsonFailure.status)
      : new LabError(e instanceof GpuDiscoveryError ? e.reason : "worker_unavailable_or_failed",503);
    return c.json({outcome:"failed",code:err.code,qualificationComplete:false},err.status);
  }
  api.get(GPU_LAB_BASE+"/status", c => {
    try {
      const {env} = authorize(c);
      return c.json({state:busy?"busy":"configured_unverified",model:localGpuConfig(env)?.model??null,
        textCases:TEXT_CASES,mediaCases:MEDIA_CASES,networkChecked:false,gpuUsageVerified:false,qualificationComplete:false,
        qualificationPlan:localGpuQualificationPlan()});
    } catch (e) {return failed(c,e);}
  });
  // Owner-only connectivity check. A successful discovery never certifies CUDA.
  api.post(GPU_LAB_BASE+"/probe", async c => {
    let locked=false;
    try {
      const {env,userId}=authorize(c);
      if (await readCase(c.req.raw)!=="worker-v1") throw new LabError("invalid_case",400);
      const conf=localGpuConfig(env);
      if (!conf) throw new LabError("text_not_configured",503);
      if (busy) throw new LabError("lab_busy",429);
      busy=locked=true;
      const reply=await runText({model:conf.model,userId,system:"",messages:[],tools:[],effort:"low",
        probe:true,webSearch:false,singleAttempt:true,signal:AbortSignal.any([c.req.raw.signal,AbortSignal.timeout(3500)])},false);
      if (reply.model!==conf.model || reply.stopReason!=="end" || reply.content.length!==0)
        throw new LabError("invalid_probe_response",503);
      return c.json({state:"model_listed",model:conf.model,inferencePerformed:false,
        gpuUsageVerified:false,qualificationComplete:false});
    } catch (e) {return failed(c,e);}
    finally {if(locked)busy=false;}
  });
  api.post(GPU_LAB_BASE+"/text", async c => {
    let locked = false;
    try {
      const {env,userId}=authorize(c);
      const testCase=await readCase(c.req.raw);
      if (!isTextCase(testCase)) throw new LabError("invalid_case",400);
      const conf=localGpuConfig(env);
      if (!conf) throw new LabError("text_not_configured",503);
      if (busy) throw new LabError("lab_busy",429);
      busy=locked=true;
      const jsonObject=testCase==="json-v1";
      const prompt=TEXT_CASE_DEFS[testCase].prompt;
      const start=performance.now();
      const answer=await runText({model:conf.model,userId,system:"Follow the requested output format exactly.",messages:[{role:"user",content:[{type:"text",text:prompt}]}],
        tools:[],effort:"low",maxTokens:512,webSearch:false,singleAttempt:true,signal:AbortSignal.any([c.req.raw.signal,AbortSignal.timeout(180000)])},jsonObject);
      if (answer.stopReason !== "end" || answer.model !== conf.model || answer.content.some(b=>b.type!=="text")) throw new LabError("invalid_complete_answer",422);
      const text=answer.content.map(b=>b.type==="text"?b.text:"").join("").trim();
      const normalized=jsonObject?normalizeLabJson(text):null;
      const pass=checkTextCase(testCase,text,normalized);
      return c.json({outcome:pass?"passed":"failed",case:testCase,model:conf.model,answer:jsonObject?normalized:text,
        durationMs:Math.round(performance.now()-start),usage:answer.usage,gpuUsageVerified:false,qualificationComplete:false},pass?200:422);
    } catch (e) {return failed(c,e);}
    finally {if(locked)busy=false;}
  });
  api.post(GPU_LAB_BASE+"/media", async c => {
    let locked=false;
    try {
      const {env}=authorize(c);
      const testCase=await readCase(c.req.raw);
      if (!MEDIA_CASES.some(x=>x===testCase)) throw new LabError("invalid_case",400);
      if(env.OLLOBU_GPU_MEDIA_LAB!=="1" || (testCase.startsWith("wan-")&&env.OLLOBU_GPU_WAN_LAB!=="1")) throw new LabError("media_not_enabled",404);
      if(busy)throw new LabError("lab_busy",429);
      busy=locked=true;
      const result=await runMedia(env,testCase as MediaCase,c.req.raw.signal);
      return c.json({outcome:"artifact_received",case:testCase,...result,qualificationComplete:false});
    } catch(e){return failed(c,e);}
    finally {if(locked)busy=false;}
  });
}
