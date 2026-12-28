import assert from "node:assert/strict";
import { createServer } from "node:http";
import { once } from "node:events";
import { test } from "node:test";
import { collectAudio } from "../src/voice/pcmstream.ts";
import { SpeechQueue } from "../src/voice/speechqueue.ts";
import { wavDurationMs, wavOf, wavPlaybackDurationMs } from "../src/voice/vad.ts";

function tone() {
  const pcm = new Int16Array(4800);
  for (let i = 0; i < pcm.length; i++) pcm[i] = Math.round(Math.sin(i * 2 * Math.PI * 440 / 24000) * 4000);
  return wavOf(pcm, 24000);
}
function decorated(wav: Buffer) {
  const chunk = Buffer.from([0x4a,0x55,0x4e,0x4b,3,0,0,0,1,2,3,0]); // odd-sized JUNK, with pad
  const out = Buffer.concat([wav.subarray(0,36),chunk,wav.subarray(36)]);
  out.writeUInt32LE(out.length-8,4);
  return out;
}

test("whole-file TTS over HTTP: reject incomplete WAVs without captions/credit, then play the next valid audio", async () => {
  const valid = decorated(tone());
  const truncated = Buffer.from(valid.subarray(0, valid.length - 2));
  const noData = Buffer.from(valid); noData.write("JUNK",48);
  const invalidFmt = Buffer.from(valid); invalidFmt.writeUInt32LE(0,28);
  const empty = Buffer.from(valid); empty.writeUInt32LE(0,52);
  const tiny = wavOf(new Int16Array([2]), 24000);
  const files = [truncated, noData, invalidFmt, empty, valid, tiny];
  const called: number[]=[];
  const server=createServer((req,res)=>{
    const id=Number(req.url?.slice(1)); called.push(id);
    res.writeHead(200,{"content-type":"audio/wav"}); res.end(files[id]);
  });
  server.listen(0,"127.0.0.1"); await once(server,"listening");
  const port=(server.address() as {port:number}).port;
  const audio: {id:number;wav:Buffer;text:string}[]=[];
  const errors: unknown[]=[];
  const queue=new SpeechQueue(async(text,signal)=>{
    const res=await fetch(`http://127.0.0.1:${port}/${text}`,{signal});
    return collectAudio(res.body,signal);
  },{audio:(id,wav,text)=>{audio.push({id,wav,text});queue.played(id);},error:e=>errors.push(e)});
  try {
    for (let i=0;i<files.length;i++) queue.enqueue(String(i));
    await queue.idle();
    assert.deepEqual(called.slice().sort(),[0,1,2,3,4,5]);
    assert.equal(errors.length,4,"malformed audio is a reported provider failure, not a played sentence");
    assert.deepEqual(audio.map(x=>[x.id,x.text]),[[1,"4"],[2,"5"]]);
    assert.deepEqual(audio[0].wav,valid);
    assert.deepEqual(audio[1].wav,tiny);
    assert.equal(wavDurationMs(audio[0].wav),200);
    assert.equal(wavDurationMs(audio[1].wav),0,"valid sub-ms tail is distinct from invalid audio");
    assert.equal(queue.speaking,false);
  } finally { queue.close(); server.closeAllConnections(); await new Promise<void>(r=>server.close(()=>r())); }
});


test("WAV playback duration distinguishes invalid chunks from a valid rounded zero", () => {
  const one=wavOf(new Int16Array([2]),24000);
  assert.equal(wavPlaybackDurationMs(one),0);
  const badFrame=Buffer.from(one); badFrame.writeUInt32LE(1,40); // one byte plus pad, not a 16-bit sample
  const shortFmt=Buffer.from(one); shortFmt.writeUInt32LE(4,16);
  const trailing=Buffer.concat([one,Buffer.from("JUNK")]); trailing.writeUInt32LE(trailing.length-8,4);
  for(const broken of [badFrame,shortFmt,trailing]) {
    assert.equal(wavPlaybackDurationMs(broken),null);
    assert.equal(wavDurationMs(broken),0);
  }
});
