import assert from "node:assert/strict";
import { test } from "node:test";
import { openTerminalStream } from "../src/lib/native-terminal-stream.ts";

test("terminal reconnect observes again and never replays an unconfirmed key", async () => {
  const priorWindow=globalThis.window, priorSocket=globalThis.WebSocket;
  const timers=new Map();let seq=0;const sockets=[],observations=[],states=[];
  class Socket {
    static OPEN=1;
    readyState=1;
    sent=[];
    constructor(url){this.url=url;sockets.push(this);}
    send(s){this.sent.push(s);}
    close(code=1006){this.readyState=3;this.onclose?.({code});}
    message(value){this.onmessage?.({data:JSON.stringify(value)});}
  }
  globalThis.WebSocket=Socket;
  globalThis.window={location:{origin:"https://example.test"},setTimeout(fn){const id=++seq;timers.set(id,fn);return id;},clearTimeout(id){timers.delete(id);}};
  try {
    const transport=openTerminalStream("bot","session",s=>observations.push(s),s=>states.push(s));
    assert.equal(transport.ready(),false,"socket open is not proof of a terminal");
    sockets[0].message({type:"snapshot",output:""});
    assert.equal(transport.ready(),true);
    const input=transport.input({key:"Enter"});
    const rejected=assert.rejects(input,/not confirmed/);
    sockets[0].close();
    await rejected;
    assert.equal(sockets[0].sent.length,1);
    const [id,run]=[...timers][0];timers.delete(id);run();
    assert.equal(sockets.length,2);
    assert.deepEqual(sockets[1].sent,[]);
    sockets[1].message({type:"snapshot",output:"still alive"});
    assert.equal(transport.ready(),true);
    assert.deepEqual(observations,["","still alive"]);
    sockets[1].message({type:"unavailable"});
    assert.equal(transport.ready(),false);
    sockets[1].message({type:"snapshot",output:"still alive"});
    assert.equal(transport.ready(),true);
    const next=transport.input({key:"Tab"});
    const message=JSON.parse(sockets[1].sent[0]);
    sockets[1].message({type:"ack",id:message.id,ok:true});
    await next;
    sockets[1].close(1008);
    assert.equal(timers.size,0,"revocation is not retried");
    transport.dispose();
    assert.equal(states.at(-1),false);
  } finally {globalThis.window=priorWindow;globalThis.WebSocket=priorSocket;}
});
