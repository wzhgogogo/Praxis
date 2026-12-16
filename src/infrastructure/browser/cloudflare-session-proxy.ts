import {Worker} from 'node:worker_threads';
import type {BrowserSession,BrowserSessionMetadata,BrowserResponseHeaders} from './browser-runtime.js';
import {BrowserRuntimeError,BrowserSessionOpenError,checkedBrowserOpenFailure,browserTransportError,type BrowserRuntimeFailureCode} from './browser-runtime-errors.js';
import type {RemoteStart,RemoteMethod,RemoteState,Reply,Recording} from './cloudflare-session-protocol.js';
type Methods=Required<Pick<BrowserSession,RemoteMethod>>;
/** One remote CDP connection per worker. Fatal Playwright assertions never enter the HTTP host. */
export class IsolatedCloudflareSession implements BrowserSession {
 private readonly worker:Worker;private sequence=0;private failure:BrowserRuntimeError|undefined;private state:RemoteState={closed:false,entries:[]};
 private connected = false;
 private cleanup: Promise<void> | undefined;
 private shutdownFinished: (() => void) | undefined;
 private latestClickId: number | undefined;
 private submitFailureStage: RemoteState['submitFailureStage'];
 private readonly pending=new Map<number,{resolve:(value:unknown)=>void;reject:(error:Error)=>void;timer:ReturnType<typeof setTimeout>}>();
 private readonly ready:Promise<void>;private readonly abort:()=>void;metadata!:BrowserSessionMetadata;
 private constructor(config:RemoteStart,private signal:AbortSignal,record?:Recording,onResponseHeaders?:(response:BrowserResponseHeaders)=>void){
  const source=import.meta.url.endsWith('.ts');
  const bootstrap=`const {workerData}=require('node:worker_threads');(async()=>{if(workerData.source){const {register}=await import(workerData.tsx);register();}await import(workerData.module);})()`;
  this.worker=new Worker(bootstrap,{eval:true,execArgv:[],workerData:{...config,record:!!record,observeResponseHeaders:!!onResponseHeaders,source,module:new URL(source?'./cloudflare-browser-worker.ts':'./cloudflare-browser-worker.js',import.meta.url).href,...(source?{tsx:import.meta.resolve('tsx/esm/api')}:{})}});
  this.ready=new Promise<void>((resolve,reject)=>{const timer=setTimeout(()=>this.fail(new BrowserSessionOpenError({ engine: config.engine, reason: "WORKER_INIT_TIMEOUT" }), 1000),config.timeoutMs+5000);this.worker.once('error',error=>{clearTimeout(timer);reject(new BrowserSessionOpenError({ engine: config.engine, reason: "WORKER_INIT_FAILED" }));});this.worker.once('exit',()=>{clearTimeout(timer);if(!this.metadata)reject(this.failure??new BrowserSessionOpenError({ engine: config.engine, reason: "WORKER_INIT_FAILED" }));});
   this.worker.on('message',(message:Reply)=>{
    if (message.kind === 'shutdown-complete') { this.shutdownFinished?.(); return; }
    if (message.kind === 'record') {
      void Promise.resolve().then(() => record?.(message.value)).then(
        () => this.worker.postMessage({kind:'recorded',id:message.id}),
        () => this.worker.postMessage({kind:'recorded',id:message.id,failed:true}),
      );
      return;
    }
    if (message.kind === 'connected') { this.connected = true; return; }
    if(this.failure)return;
    if (message.kind === 'open-failed') {
     clearTimeout(timer);
     const failure = checkedBrowserOpenFailure({ engine: config.engine, reason: message.reason });
     reject(new BrowserSessionOpenError(failure ?? { engine: config.engine, reason: "WORKER_INIT_FAILED" }));
     return;
    }
    if (message.kind === 'closed') {
      this.state = {...message.state,closed:true};
      this.submitFailureStage = this.state.submitFailureStage;
      void this.fail(new BrowserRuntimeError('BROWSER_RUNTIME_FAILED','Remote browser session closed'),1000);
      return;
    }
    if(message.kind==='ready'){clearTimeout(timer);this.metadata=message.metadata;resolve();return;}
    if(message.kind==='response-headers'){
      try { onResponseHeaders?.(message.value); } catch { /* Passive observation cannot interrupt browser work. */ }
      return;
    }
    this.state=message.state;const pending=this.pending.get(message.id);if(!pending)return;
    if(message.id===this.latestClickId)this.submitFailureStage=message.state.submitFailureStage;
    this.pending.delete(message.id);clearTimeout(pending.timer);if(message.error)pending.reject(new BrowserRuntimeError(message.error.code as BrowserRuntimeFailureCode,message.error.message,message.error.detail));else pending.resolve(message.value);
   });
  });
  this.worker.on('error',error=>this.fail(this.metadata
    ? new BrowserRuntimeError('BROWSER_RUNTIME_FAILED','Remote browser worker failed',browserTransportError(error))
    : new BrowserSessionOpenError({ engine: config.engine, reason: "WORKER_INIT_FAILED" })));
  this.worker.on('exit',()=>{this.shutdownFinished?.();if(!this.state.closed)this.fail(new BrowserRuntimeError('BROWSER_RUNTIME_FAILED','Remote browser worker exited'));});
  this.abort=()=>{void this.fail(new BrowserRuntimeError('BROWSER_ABORTED','Remote browser session aborted'),1000);};signal.addEventListener('abort',this.abort,{once:true});if(signal.aborted)this.abort();
 }
 static async open(config:RemoteStart,signal:AbortSignal,record?:Recording,onResponseHeaders?:(response:BrowserResponseHeaders)=>void,creationSignal?:AbortSignal) {
  const session=new IsolatedCloudflareSession(config,signal,record,onResponseHeaders);
  const cancelOpening=()=>{if(!session.metadata)session.abort();};
  creationSignal?.addEventListener("abort",cancelOpening,{once:true});
  if(creationSignal?.aborted)cancelOpening();
  try { await session.ready; return session; }
  catch(error) { await session.close(); throw error; }
  finally { creationSignal?.removeEventListener("abort",cancelOpening); }
 }
 private fail(error: BrowserRuntimeError, graceMs = 0): Promise<void> {
  if (this.cleanup) return this.cleanup;
  this.failure = error;
  this.state.closed = true;
  this.signal.removeEventListener('abort',this.abort);
  for (const request of this.pending.values()) {
   clearTimeout(request.timer);
   request.reject(error);
  }
  this.pending.clear();
  return this.cleanup = this.closeWorker(this.metadata || this.connected ? graceMs : 0);
 }

 private async closeWorker(graceMs: number): Promise<void> {
  if (graceMs) {
   await new Promise<void>(resolve => {
    const timer = setTimeout(() => this.shutdownFinished?.(), graceMs);
    timer.unref();
    this.shutdownFinished = () => {
     clearTimeout(timer);
     this.shutdownFinished = undefined;
     resolve();
    };
    try { this.worker.postMessage({kind:'shutdown'}); } catch { this.shutdownFinished?.(); }
   });
  }
  await this.worker.terminate();
 }
 private async call<K extends RemoteMethod>(method:K,args:Parameters<Methods[K]>):Promise<Awaited<ReturnType<Methods[K]>>>{if(this.failure)throw this.failure;const id=++this.sequence;const timeout=args.find(arg=>typeof arg==='object'&&arg!==null&&'timeoutMs'in arg) as {timeoutMs?:number}|undefined;return new Promise<Awaited<ReturnType<Methods[K]>>>((resolve,reject)=>{const timer=setTimeout(()=>this.fail(new BrowserRuntimeError('BROWSER_TIMEOUT','Remote browser operation timed out'),1000),(timeout?.timeoutMs??30000)+5000);this.pending.set(id,{resolve:value=>resolve(value as Awaited<ReturnType<Methods[K]>>),reject,timer});this.worker.postMessage({kind:'call',id,method,args});});}
 entryNavigationEvents(){return this.state.entries;}
 settlementDiagnostics(){return this.state.settlement;}
 lastSubmitFailureStage(){return this.submitFailureStage;}
 isClosed(){return this.state.closed || this.failure !== undefined;}
 beginReadScope(){void this.call('beginReadScope',[]).catch(error=>this.fail(error as BrowserRuntimeError));}
 close():Promise<void>{return this.fail(new BrowserRuntimeError('BROWSER_RUNTIME_FAILED','Remote browser session closed'),1500);}
 navigate(...args:Parameters<Methods['navigate']>){return this.call('navigate',args);}
 prepareNavigation(...args:Parameters<Methods['prepareNavigation']>){return this.call('prepareNavigation',args);}
 prepareObservedNavigation(...args:Parameters<Methods['prepareObservedNavigation']>){return this.call('prepareObservedNavigation',args);}
 snapshot(...args:Parameters<Methods['snapshot']>){return this.call('snapshot',args);}
 snapshotAndControls(...args:Parameters<Methods['snapshotAndControls']>){return this.call('snapshotAndControls',args);}
 flushRecordedResponses(...args:Parameters<Methods['flushRecordedResponses']>){return this.call('flushRecordedResponses',args);}
 captureResponses(...args:Parameters<Methods['captureResponses']>){return this.call('captureResponses',args);}
 observeControls(...args:Parameters<Methods['observeControls']>){return this.call('observeControls',args);}
 click(...args:Parameters<Methods['click']>){
  this.submitFailureStage=undefined;
  this.latestClickId=this.sequence+1;
  return this.call('click',args);
 }
 openLink(...args:Parameters<Methods['openLink']>){return this.call('openLink',args);}
 fill(...args:Parameters<Methods['fill']>){return this.call('fill',args);}
 select(...args:Parameters<Methods['select']>){return this.call('select',args);}
 setChecked(...args:Parameters<Methods['setChecked']>){return this.call('setChecked',args);}
 press(...args:Parameters<Methods['press']>){return this.call('press',args);}
 pressEscape(...args:Parameters<Methods['pressEscape']>){return this.call('pressEscape',args);}
 scroll(...args:Parameters<Methods['scroll']>){return this.call('scroll',args);}
 dismissTransientObstruction(...args:Parameters<Methods['dismissTransientObstruction']>){return this.call('dismissTransientObstruction',args);}
 waitFor(...args:Parameters<Methods['waitFor']>){return this.call('waitFor',args);}
 waitForSettled(...args:Parameters<Methods['waitForSettled']>){return this.call('waitForSettled',args);}
 screenshot(...args:Parameters<Methods['screenshot']>){return this.call('screenshot',args);}
 screenshotLayoutOnly(...args:Parameters<Methods['screenshotLayoutOnly']>){return this.call('screenshotLayoutOnly',args);}
}
