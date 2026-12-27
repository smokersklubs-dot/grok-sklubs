/** Native chat dictation uses the existing 16 kHz PCM capture and authenticated one-shot STT route.
 * No model selection, no send operation, and one audio owner even while permission/STT is pending. */
export type NativeDictationState = "idle" | "starting" | "recording" | "transcribing";
export type NativeDictationError = "busy" | "unavailable" | "denied" | "blocked" | "capture" | "transcribe";
interface Deps {
  active(): boolean;
  available(): Promise<boolean>;
  permission(): Promise<"granted" | "denied" | "blocked">;
  begin(frame: (pcm: Uint8Array, level: number) => void, failure: () => void): () => void;
  transcribe(wav: Uint8Array): Promise<string>;
  state(state: NativeDictationState): void;
  text(text: string): void;
  error(error: NativeDictationError): void;
  setTimer(fn: () => void, ms: number): unknown;
  clearTimer(id: unknown): void;
}
const FRAME_BYTES = 640, MIN_FRAMES = 13, MIN_CUT = 100, QUIET_CUT = 30, MAX_CUT = 600;
const MAX_FRAMES = 6000, MAX_MS = 120_000;
let owner: NativeDictation | null = null;
export const dictationActive = () => owner !== null;
export function cancelActiveDictation(): void { owner?.cancel(); }

/** Canonical PCM16 mono WAV, accepted by the existing /voice/transcribe route. */
export function pcmDictationWav(frames: Uint8Array[]): Uint8Array {
  const size = frames.reduce((n, x) => n + x.length, 0), out = new Uint8Array(size + 44);
  const view = new DataView(out.buffer);
  const ascii = (at: number, x: string) => { for (let i=0;i<x.length;i++) out[at+i] = x.charCodeAt(i); };
  ascii(0,"RIFF");view.setUint32(4,size+36,true);ascii(8,"WAVE");ascii(12,"fmt ");
  view.setUint32(16,16,true);view.setUint16(20,1,true);view.setUint16(22,1,true);
  view.setUint32(24,16000,true);view.setUint32(28,32000,true);view.setUint16(32,2,true);view.setUint16(34,16,true);
  ascii(36,"data");view.setUint32(40,size,true);
  let at=44;for(const f of frames){out.set(f,at);at+=f.length;}return out;
}

/** Preserve typed text and punctuation: Chinese pieces do not need an artificial word-space. */
export function appendDictationText(draft: string, value: string, lang: string): string {
  const piece=value.trim();if(!piece)return draft;
  const join = !draft || /\s$/u.test(draft) || /^[,.;:!?，。！？、；：]/u.test(piece) ||
    (lang.toLowerCase().startsWith("zh") && /[\u3400-\u9fff，。！？、；：]$/u.test(draft) && /^[\u3400-\u9fff]/u.test(piece)) ? "" : " ";
  return (draft + join + piece).slice(0,100_000);
}

export class NativeDictation {
  private phase: NativeDictationState = "idle";
  private closed=false;
  private releaseAudio: (()=>void) | undefined;
  private noAudio: unknown;
  private maximum: unknown;
  private frames: Uint8Array[]=[];
  private count=0;
  private quiet=0;
  private heard=false;
  private tail: Promise<void>=Promise.resolve();
  private readonly d: Deps;
  constructor(d: Deps){this.d=d;}
  private active(){return !this.closed && owner===this && this.d.active();}
  private state(p: NativeDictationState){this.phase=p;this.d.state(p);}
  async start(){
    if(this.closed || this.phase!=="idle")return;
    if(owner){this.closed=true;this.d.error("busy");this.state("idle");return;}
    owner=this;this.state("starting");
    try{
      const available=await this.d.available();
      if(!this.active()){this.cancel();return;}
      if(!available){this.finish("unavailable");return;}
      const permission=await this.d.permission();
      if(!this.active()){this.cancel();return;}
      if(permission!=="granted"){this.finish(permission);return;}
      this.state("recording");
      this.noAudio=this.d.setTimer(()=>this.finish("capture"),20_000);
      this.maximum=this.d.setTimer(()=>void this.stop(),MAX_MS);
      const release=this.d.begin((pcm,level)=>this.frame(pcm,level),()=>this.finish("capture"));
      if(this.closed){release();return;}
      this.releaseAudio=release;
    } catch { if(this.active()) this.finish("capture");else this.cancel(); }
  }
  private frame(pcm: Uint8Array, level: number){
    if(!this.active()){this.cancel();return;}
    if(this.phase!=="recording" || pcm.byteLength!==FRAME_BYTES || !Number.isFinite(level))return;
    if(this.noAudio!==undefined){this.d.clearTimer(this.noAudio);this.noAudio=undefined;}
    this.frames.push(pcm.slice());this.count++;
    if(level>0.025){this.heard=true;this.quiet=0;}else this.quiet++;
    if(this.frames.length>=MAX_CUT || (this.frames.length>=MIN_CUT && this.quiet>=QUIET_CUT))this.flush();
    if(this.count>=MAX_FRAMES)void this.stop();
  }
  private flush(){
    const frames=this.frames;const heard=this.heard;this.frames=[];this.heard=false;this.quiet=0;
    if(frames.length<MIN_FRAMES || !heard)return;
    const wav=pcmDictationWav(frames);
    this.tail=this.tail.then(async()=>{
      if(!this.active())return;
      try{
        const text=(await this.d.transcribe(wav)).trim();
        if(this.active() && text)this.d.text(text);
      }catch{if(this.active())this.finish("transcribe");}
    });
  }
  private closeAudio(){
    if(this.noAudio!==undefined)this.d.clearTimer(this.noAudio);
    if(this.maximum!==undefined)this.d.clearTimer(this.maximum);
    this.noAudio=this.maximum=undefined;
    const release=this.releaseAudio;this.releaseAudio=undefined;
    try{release?.();}catch{/* audio already released */}
  }
  async stop(){
    if(this.closed)return;
    if(this.phase==="starting"){this.cancel();return;}
    if(this.phase!=="recording")return;
    this.state("transcribing");this.closeAudio();this.flush();
    await this.tail;
    if(!this.closed)this.finish();
  }
  cancel(){this.finish();}
  private finish(error?: NativeDictationError){
    if(this.closed)return;
    this.closed=true;this.frames=[];this.closeAudio();
    if(owner===this)owner=null;
    if(error && this.d.active())this.d.error(error);
    this.state("idle");
  }
}
