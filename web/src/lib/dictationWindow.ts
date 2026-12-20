/** Local Whisper windowed dictation only. No chat/call/tool side effects. */
import { encodeWav } from './dictationPlan';
import { createDictationTranscript } from '../../../server/src/clientshared/dictationTranscript';
export interface DictationCapability { available: boolean; mode: 'windowed'; sampleRate: number; maxWindowSeconds: number; language: string; languages: string[]; reason?: string }
export interface WindowCapture { stop(): Promise<void>; cancel(): void }
export function canWindowDictate() { return typeof AudioWorkletNode !== 'undefined' && !!navigator.mediaDevices?.getUserMedia && typeof AudioContext !== 'undefined'; }
export async function windowCapability(bot: string, lang: string, signal?: AbortSignal): Promise<DictationCapability> {
  const r = await fetch(`/api/voice/dictation?bot=${encodeURIComponent(bot)}&lang=${encodeURIComponent(lang)}`, { credentials: 'same-origin', signal });
  if (!r.ok) throw new Error('Dictation unavailable');
  return r.json();
}
interface Options { bot: string; language: string; ctx: AudioContext; onPreview(text: string): void; onFinal(text: string): void; onError(reason: string): void; onLimit(): void }
export async function startWindowCapture(o: Options, signal: AbortSignal): Promise<WindowCapture> {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true } });
  const release = () => stream.getTracks().forEach(t => t.stop());
  if (signal.aborted) { release(); throw new DOMException('Cancelled', 'AbortError'); }
  const ctx = o.ctx;
  let node: AudioWorkletNode;
  try { await ctx.audioWorklet.addModule('/voice-worklet.js'); node = new AudioWorkletNode(ctx, 'sklubot-capture'); }
  catch (e) { release(); throw e; }
  if (signal.aborted) { release(); throw new DOMException('Cancelled', 'AbortError'); }
  const source = ctx.createMediaStreamSource(stream), lp1 = ctx.createBiquadFilter(), lp2 = ctx.createBiquadFilter(), sink = ctx.createGain();
  for (const f of [lp1, lp2]) { f.type = 'lowpass'; f.frequency.value = 7000; f.Q.value = .707; }
  sink.gain.value = 0; source.connect(lp1); lp1.connect(lp2); lp2.connect(node); node.connect(sink); sink.connect(ctx.destination);
  const id = crypto.randomUUID(), transcript = createDictationTranscript(id);
  type Job = { segment: number; revision: number; final: boolean; pcm: Int16Array };
  let frames: Int16Array[] = [], size = 0, segment = 0, revision = 0, quiet = 0, voiced = 0, previewAt = 0;
  let total = 0, cancelled = false, stopping = false, failed = false, sending = false;
  const queue: Job[] = []; let pending: AbortController | null = null; let flushDone: (() => void) | null = null;
  const cleanup = () => { release(); source.disconnect(); node.disconnect(); sink.disconnect(); void ctx.close().catch(()=>undefined); };
  const fail = (reason: string) => { if (cancelled || failed) return; failed = true; pending?.abort(); queue.length = 0; transcript.fail(reason); cleanup(); o.onError(reason); };
  const pump = async () => {
    if (sending || cancelled || failed) return;
    const job = queue.shift();
    if (!job) {
      if (stopping && transcript.snapshot().state === 'ready') o.onFinal(transcript.snapshot().text);
      return;
    }
    sending = true; pending = new AbortController(); const timer = setTimeout(()=>pending?.abort(), 46_000);
    try {
      const samples = Float32Array.from(job.pcm, n=>n/32768);
      const q = new URLSearchParams({bot:o.bot,lang:o.language,sessionId:id,segment:String(job.segment),revision:String(job.revision),final:job.final?'1':'0'});
      const r = await fetch(`/api/voice/dictation?${q}`, {method:'POST',credentials:'same-origin',headers:{'content-type':'audio/wav'},body:encodeWav(samples) as Uint8Array<ArrayBuffer>,signal:pending.signal});
      const data = await r.json();
      if (!r.ok) throw new Error(data.error || 'Dictation failed');
      if (!cancelled && !failed) {
        if (!transcript.accept(data)) throw new Error('Invalid dictation response');
        o.onPreview(transcript.snapshot().text);
      }
    } catch (e) { if (!cancelled) fail(e instanceof Error ? e.message : 'Dictation failed'); }
    finally { clearTimeout(timer); pending = null; sending = false; void pump(); }
  };
  const enqueue = (final: boolean) => {
    if (!size) return;
    const pcm = new Int16Array(size); let at = 0; for (const f of frames) { pcm.set(f,at); at += f.length; }
    for (let i=queue.length-1;i>=0;i--) if (queue[i].segment === segment) queue.splice(i,1);
    if (queue.reduce((n,j)=>n+j.pcm.byteLength,pcm.byteLength) > 4_000_000) { fail('Dictation network too slow'); return; }
    queue.push({segment,revision:revision++,final,pcm}); void pump();
    if (final) { segment++; revision=0; frames=[];size=0;quiet=0;voiced=0;previewAt=0; }
  };
  const stop = async () => {
    if (stopping || cancelled || failed) return;
    stopping = true; release(); // microphone is stopped before network/drain waits
    try {
      await new Promise<void>((resolve,reject)=>{
        const timer=setTimeout(()=>reject(new Error('Audio drain timed out')),2000);
        flushDone=()=>{clearTimeout(timer);resolve();};node.port.postMessage({type:'flush'});
      });
      // Even a short last word is retained; provider enforces the minimum window.
      if (size) { if(size<4000){frames.push(new Int16Array(4000-size));size=4000;} enqueue(true); }
      transcript.stop(segment-1); cleanup(); void pump();
    } catch(e) { fail(e instanceof Error?e.message:'Audio drain failed'); }
  };
  node.port.onmessage = (e: MessageEvent<{pcm?:ArrayBuffer;level?:number;type?:string}>) => {
    if (e.data.type === 'flushed') { flushDone?.(); return; }
    if (cancelled || failed || !e.data.pcm) return;
    const pcm = new Int16Array(e.data.pcm); frames.push(pcm);size+=pcm.length;total+=pcm.length;
    if ((e.data.level??0)>.008) {voiced+=pcm.length;quiet=0;} else quiet+=pcm.length;
    // Silence remains capture time, not session completion. Retain a 300 ms pre-roll.
    if (!voiced && size>4800) { const all=new Int16Array(size);let at=0;for(const f of frames){all.set(f,at);at+=f.length;}frames=[all.slice(-4800)];size=4800; }
    if (stopping) return;
    if (voiced && quiet>=12800) enqueue(true);
    else if (voiced && size-previewAt>=48000) {previewAt=size;enqueue(false);}
    if (size>=928000 || total>=9_600_000) {o.onLimit();void stop();}
  };
  const cancel = () => { if(cancelled)return;cancelled=true;queue.length=0;pending?.abort();transcript.cancel();cleanup(); };
  signal.addEventListener('abort',cancel,{once:true});
  return {stop,cancel};
}
