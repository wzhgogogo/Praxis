import {parentPort,workerData} from 'node:worker_threads';
import type {Browser} from "playwright-core";
import {CloudflareBrowserSession,connectRemoteBrowser,closeRemoteBrowser} from './cloudflare-browser-session.js';
import {remoteMethods,type RemoteStart,type Call,type Recording,type Shutdown} from './cloudflare-session-protocol.js';
import {BrowserSessionOpenError,browserTransportError,classifyBrowserOpenFailure} from './browser-runtime-errors.js';
const port=parentPort!;const config=workerData as RemoteStart;
let sequence=0;const records=new Map<number,{resolve:()=>void;reject:(error:Error)=>void}>();
const record:Recording=value=>new Promise<void>((resolve,reject)=>{const id=++sequence;records.set(id,{resolve,reject});port.postMessage({kind:'record',id,value});});
let queue=Promise.resolve();
let shuttingDown=false;
let browser: Browser | undefined;
let session: CloudflareBrowserSession | undefined;
port.on('message',(message:Call|Shutdown|{kind:'recorded';id:number;failed?:boolean})=>{
 if(message.kind==='recorded'){const pending=records.get(message.id);records.delete(message.id);if(message.failed)pending?.reject(Error('Recording callback failed'));else pending?.resolve();return;}
 if (message.kind === 'shutdown') {
  if (shuttingDown) return;
  shuttingDown = true;
  // A hung operation in the normal RPC queue must not delay Browser.close.
  const complete = () => port.postMessage({kind:'shutdown-complete'});
  const cleanup = session?.close() ?? (browser ? closeRemoteBrowser(browser) : Promise.resolve());
  void cleanup.then(complete, complete);
  return;
 }
 if (!remoteMethods.includes(message.method) || shuttingDown) return;
 queue=queue.then(async()=>{if(shuttingDown||!session)return;try{const method=session[message.method] as (...args:unknown[])=>unknown;const value=await Reflect.apply(method,session,message.args);port.postMessage({kind:'reply',id:message.id,value,state:state()});}catch(error){port.postMessage({kind:'reply',id:message.id,error:{code:error&&typeof error==='object'&&'code'in error?String(error.code):'BROWSER_RUNTIME_FAILED',message:'Remote browser operation failed',detail:browserTransportError(error)},state:state()});}});
});
// Uncaught worker faults remain isolated from the HTTP process.
async function initialize() {
 try {
  browser=await connectRemoteBrowser(config.endpoint,{headers:{Authorization:'Bearer '+config.apiToken},timeout:config.timeoutMs});
 } catch(error) {
  port.postMessage({kind:"open-failed",reason:classifyBrowserOpenFailure(error,"CONNECT")});
  return;
 }
 port.postMessage({kind:"connected"});
 try {
  session=await CloudflareBrowserSession.create(browser,config.engine,config.networkPolicy,config.record?record:undefined,
    config.observeResponseHeaders ? value => port.postMessage({kind:'response-headers',value}) : undefined);
 } catch(error) {
  if (!shuttingDown) port.postMessage({kind:"open-failed",reason:error instanceof BrowserSessionOpenError ? error.openFailure.reason : "WORKER_INIT_FAILED"});
  return;
 }
 if (shuttingDown) return;
 browser.on('disconnected', reportClosed);
 session.onCurrentPageClosed(reportClosed);
 port.postMessage({kind:'ready',metadata:session.metadata});
 if (session.isClosed()) reportClosed();
}
const state=()=>{
 if (!session) throw new Error("Remote session is not initialized");
 const submitFailureStage=session.lastSubmitFailureStage();
 return {closed:session.isClosed(),entries:session.entryNavigationEvents(),...(session.settlementDiagnostics()?{settlement:session.settlementDiagnostics()}:{}),
  ...(submitFailureStage?{submitFailureStage}:{})};
};
let reportedClosed = false;
function reportClosed() {
 if (shuttingDown || reportedClosed) return;
 reportedClosed = true;
 port.postMessage({kind:'closed',state:{...state(),closed:true}});
}
await initialize();
