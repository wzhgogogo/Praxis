import {AsyncLocalStorage} from 'node:async_hooks';
import {channel} from 'node:diagnostics_channel';
import type {ClientRequest,IncomingMessage} from 'node:http';

export interface NodeReadProgress {tracked:boolean;receivedBodyBytes:number;status?:number;retryAfter?:string;finished:boolean;}
interface Scope {url:URL;signal:AbortSignal;progress:NodeReadProgress;observe:(value:NodeReadProgress)=>void;headersTimeoutMs?:number;}
const scopes=new AsyncLocalStorage<Scope>();

// Passive Node HTTP observations. Only Retry-After on a 429 is projected.
// Body bytes are counted without consuming the stream. Async scope AND the actual ClientRequest identify one route.fetch;
// CDP request ids are never guessed from URLs or arrival order.
channel('http.client.request.start').subscribe(value=>{
 const scope=scopes.getStore(),request=(value as {request:ClientRequest}).request;
 if(!scope||request.method!=='GET'||request.getHeader('host')!==scope.url.host
  ||![scope.url.pathname+scope.url.search,scope.url.href].includes(request.path))return;
 const publish=()=>{try{scope.observe({...scope.progress});}catch{/* Diagnostics cannot change transport. */}};
 scope.progress.tracked=true;publish();
 const abort=()=>request.destroy(Object.assign(new Error('Document transport aborted'),{name:'AbortError'}));
 if(scope.signal.aborted)abort();else scope.signal.addEventListener('abort',abort,{once:true});
 const timer=scope.headersTimeoutMs===undefined?undefined:setTimeout(()=>request.destroy(Object.assign(new Error('Document headers timed out'),{name:'TimeoutError'})),scope.headersTimeoutMs);
 request.once('close',()=>{clearTimeout(timer);scope.signal.removeEventListener('abort',abort);});
 request.once('response',(response:IncomingMessage)=>{
  clearTimeout(timer);
  if(response.statusCode!==undefined)scope.progress.status=response.statusCode;
  const retryAfter = response.headers['retry-after'];
  if (response.statusCode === 429 && typeof retryAfter === 'string') scope.progress.retryAfter = retryAfter.slice(0, 128);
  publish();
  // A data listener would start flowing before cookie/redirect handling. Tap
  // the parser's existing push instead: count even buffered, unread body bytes,
  // consume nothing and preserve the original backpressure/return value.
  const push=response.push;
  response.push=function(chunk:unknown,encoding?:BufferEncoding):boolean{
   if(Buffer.isBuffer(chunk)||typeof chunk==='string'){scope.progress.receivedBodyBytes+=Buffer.byteLength(chunk);publish();}
   if(chunk===null){scope.progress.finished=true;publish();}
   return push.call(this,chunk,encoding);
  };
  response.once('close',()=>{response.push=push;});
 });
});

export function observeNodeRead<T>(url:URL,signal:AbortSignal,observe:Scope['observe'],operation:()=>Promise<T>,headersTimeoutMs?:number):Promise<T>{
 return scopes.run({url,signal,observe,progress:{tracked:false,receivedBodyBytes:0,finished:false},...(headersTimeoutMs===undefined?{}:{headersTimeoutMs})},operation);
}
