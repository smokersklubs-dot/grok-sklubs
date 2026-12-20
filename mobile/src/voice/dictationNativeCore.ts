import { createDictationTranscript, type DictationSegment } from "../../../server/src/clientshared/dictationTranscript.ts";

type Job = Omit<DictationSegment,"text"|"sessionId">;
type Options = {
  sessionId: string;
  request(job: Job, wav: Uint8Array<ArrayBuffer>, signal: AbortSignal): Promise<DictationSegment>;
  onPreview(text:string): void; onFinal(text:string): void; onError(reason:unknown): void; release():void;
};
const BYTES_PER_SECOND=32000;
function wav(chunks: Uint8Array[], length: number) {
  const size=Math.max(length, BYTES_PER_SECOND/4);
  const out=new Uint8Array(44+size), v=new DataView(out.buffer);
  for(const [at,key] of [[0,"RIFF"],[8,"WAVEfmt "],[36,"data"]] as const)
    for (let i=0;i<key.length;i++) out[at+i]=key.charCodeAt(i);
  v.setUint32(4,size+36,true);v.setUint32(16,16,true);v.setUint16(20,1,true);
  v.setUint16(22,1,true);v.setUint32(24,16000,true);v.setUint32(28,BYTES_PER_SECOND,true);
  v.setUint16(32,2,true);v.setUint16(34,16,true);v.setUint32(40,size,true);
  let at=44;for(const chunk of chunks){out.set(chunk,at);at+=chunk.length;}
  return out;
}
export function draftWithDictation(current:string, dictated:string) {
  const text=dictated.trim();
  return text ? (current + (current && !/\s$/.test(current) ? " " : "") + text).slice(0,100000) : current;
}
export function startDictation(o:Options) {
  const transcript=createDictationTranscript(o.sessionId), controller=new AbortController();
  const queue:{job:Job;audio:Uint8Array<ArrayBuffer>}[]=[];
  let chunks:Uint8Array[]=[], length=0, total=0, segment=0, revision=0;
  let released=false, closed=false, stopping=false, busy=false;
  const release=()=>{if(!released){released=true;o.release();}};
  const close=()=>{closed=true;controller.abort();queue.length=0;chunks=[];release();};
  const fail=(e:unknown)=>{if(!closed){transcript.fail(String(e));close();o.onError(e);}};
  async function pump() {
    if (busy || closed) return;
    const next=queue.shift();
    if (!next) {
      const result=transcript.snapshot();
      if(stopping && result.state==="ready"){close();o.onFinal(result.text);}
      return;
    }
    busy=true;
    try {
      const result=await o.request(next.job,next.audio,controller.signal);
      if(!closed){
        if(!transcript.accept(result)) throw new Error("Invalid dictation segment");
        o.onPreview(transcript.snapshot().text);
      }
    } catch(e){fail(e);}
    finally{busy=false;void pump();}
  }
  function enqueue(final:boolean) {
    if(!length) return;
    for(let i=queue.length-1;i>=0;i--) if(queue[i].job.segment===segment) queue.splice(i,1);
    if(queue.length>=8){fail(new Error("Dictation network too slow"));return;}
    queue.push({job:{segment,revision:revision++,final},audio:wav(chunks,length)});
    if(final){segment++;revision=0;length=0;chunks=[];}
  }
  function stop(){
    if(closed || stopping) return;
    stopping=true;release();enqueue(true);
    if(!closed){transcript.stop(segment-1);void pump();}
  }
  return {
    audio(bytes:Uint8Array){
      if(closed || stopping || !bytes.length || bytes.length%2 || bytes.length>BYTES_PER_SECOND*3) return;
      chunks.push(bytes);length+=bytes.length;total+=bytes.length;
      if(length>=BYTES_PER_SECOND*9) enqueue(true);
      else if(length>=BYTES_PER_SECOND*3 && revision===0) enqueue(false);
      if(total>=BYTES_PER_SECOND*60) stop();
      else void pump();
    },
    stop, fail,
    cancel(){if(!closed){transcript.cancel();close();}},
  };
}
