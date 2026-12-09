/** Trusted browser worker; uses the existing Creative Studio graphic renderer.
 * Motion Canvas owns scene time and frame playback; native layers remain the sole source. */
import {makeScene2D,Node} from "@motion-canvas/2d";
import {Logger,PlaybackManager,PlaybackState,PlaybackStatus,SharedWebGLContext,Stage,Vector2,ValueDispatcher,waitFor} from "@motion-canvas/core";
import {ReadOnlyTimeEvents} from "@motion-canvas/core/lib/scenes/timeEvents/index.js";
import {drawLayers} from "../../../web/src/lib/studioLayers.ts";
import type {StudioBrand,StudioLayer} from "../../src/studiolayers.ts";
type Job={duration:number;layers:StudioLayer[];width:number;height:number;fps:number;brand?:StudioBrand;beats?:number[];offset?:number};
const host=window as unknown as {renderMotion?: (job:Job)=>Promise<number>;writeMotionFrame:(index:number,png:string)=>Promise<void>};
host.renderMotion=async(job)=>{
 const {width:W,height:H,fps,duration}=job;
 const playback=new PlaybackManager();playback.fps=fps;playback.state=PlaybackState.Rendering;
 const status=new PlaybackStatus(playback),logger=new Logger(),shared=new SharedWebGLContext(logger),size=new Vector2(W,H);
 class NativeGraphics extends Node{
  protected draw(ctx:CanvasRenderingContext2D){
   ctx.save();ctx.translate(-W/2,-H/2);
   try{drawLayers(ctx,job.layers,{time:status.time,brand:job.brand,beats:job.beats,offset:job.offset},W,H);}
   finally{ctx.restore();}
  }
 }
 const desc=makeScene2D(function* (view){view.add(new NativeGraphics({key:"native-graphics"}));yield* waitFor(duration+1/fps);});
 const scene=new desc.klass({...desc,name:"sklubot-native",size,resolutionScale:1,playback:status,logger,onReplaced:new ValueDispatcher(desc),timeEventsClass:ReadOnlyTimeEvents,sharedWebGLContext:shared,experimentalFeatures:false} as any);
 const stage=new Stage();stage.configure({size,resolutionScale:1,colorSpace:"srgb",background:null});
 const frames=Math.ceil(duration*fps);
 try{
  playback.setup([scene]);await playback.recalculate();await playback.reset();
  for(let i=0;i<frames;i++){
   await playback.seek(i);await stage.render(playback.currentScene,playback.previousScene);
   const failure=logger.history.find(x=>x.level==="error");if(failure)throw Error(failure.message);
   await host.writeMotionFrame(i,stage.finalBuffer.toDataURL("image/png"));
  }
  return frames;
 }finally{shared.dispose();}
};
