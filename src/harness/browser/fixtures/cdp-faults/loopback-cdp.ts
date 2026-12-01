import {createServer, type IncomingMessage, type ServerResponse} from 'node:http';
import type {Duplex} from 'node:stream';
import {createHash} from 'node:crypto';
import {spawn} from 'node:child_process';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {once} from 'node:events';
import {chromium} from 'playwright-core';
type Mode='HEALTHY'|'INIT'|'READ';
function latch(){let resolve!:()=>void;const promise=new Promise<void>(r=>{resolve=r;});return{promise,resolve};}
/** Minimal test-only RFC6455 endpoint. Every CDP reply comes from real installed Chromium. */
class Wire {
 private buffer=Buffer.alloc(0);private fragments:Buffer[]=[];
 constructor(private socket:Duplex,private receive:(text:string)=>void){socket.on('data',(b:Buffer)=>this.feed(b));socket.on('error',()=>{});}
 feed(b:Buffer){this.buffer=Buffer.concat([this.buffer,b]);while(this.buffer.length>=2){const first=this.buffer[0]!,second=this.buffer[1]!;let n=second&127,offset=2;if(n===126){if(this.buffer.length<4)return;n=this.buffer.readUInt16BE(2);offset=4;}else if(n===127){if(this.buffer.length<10)return;n=Number(this.buffer.readBigUInt64BE(2));offset=10;}if(n>16_000_000){this.socket.destroy();return;}const masked=!!(second&128);if(this.buffer.length<offset+(masked?4:0)+n)return;const mask=this.buffer.subarray(offset,offset+4);if(masked)offset+=4;const body=Buffer.from(this.buffer.subarray(offset,offset+n));this.buffer=this.buffer.subarray(offset+n);if(masked)for(let i=0;i<body.length;i++)body[i]=body[i]!^mask[i%4]!;const op=first&15;if(op===8){this.socket.end();return;}if(op===9){this.send(body,10);continue;}if(op===1||op===0){this.fragments.push(body);if(first&128){this.receive(Buffer.concat(this.fragments).toString());this.fragments=[];}}}}
 send(text:string|Buffer,op=1){const b=Buffer.isBuffer(text)?text:Buffer.from(text);const h=Buffer.alloc(b.length<126?2:b.length<65536?4:10);h[0]=128|op;if(h.length===2)h[1]=b.length;else if(h.length===4){h[1]=126;h.writeUInt16BE(b.length,2);}else{h[1]=127;h.writeBigUInt64BE(BigInt(b.length),2);}if(!this.socket.destroyed)this.socket.write(Buffer.concat([h,b]));}
}
async function launchFixtureChromium() {
 const folder = await mkdtemp(join(tmpdir(), 'praxis-cdp-fault-'));
 const child = spawn(chromium.executablePath(), [
  '--headless', '--no-sandbox', '--no-proxy-server', '--disable-background-networking',
  '--disable-component-update', '--remote-debugging-port=0', '--remote-debugging-address=127.0.0.1',
  '--user-data-dir=' + folder, 'about:blank',
 ], {stdio: ['ignore', 'ignore', 'pipe']});
 const exited = new Promise<void>(resolve => child.once('close', () => resolve()));
 const close = async () => {
  if (child.pid && child.exitCode === null && child.signalCode === null) child.kill('SIGTERM');
  await exited;
  await rm(folder, {recursive: true, force: true});
 };
 let stderr = '';
 try {
  const endpoint = await new Promise<string>((resolve, reject) => {
   const timer = setTimeout(() => reject(Error('Local Chromium CDP startup timed out')), 10_000);
   const fail = (error: Error) => { clearTimeout(timer); reject(error); };
   child.once('error', fail);
   child.once('exit', () => fail(Error('Local Chromium exited')));
   child.stderr.on('data', chunk => {
    stderr += String(chunk);
    const match = stderr.match(/DevTools listening on (ws:\/\/127\.0\.0\.1:[^\s]+)/);
    if (match) { clearTimeout(timer); resolve(match[1]!); }
   });
  });
  return {endpoint, close};
 } catch (error) {
  await close();
  throw error;
 }
}

export async function loopbackCdp(
 pageHtml = '<title>Healthy CDP source</title><h1>Controlled read succeeded</h1>',
 handleRequest?: (request: IncomingMessage, response: ServerResponse) => boolean,
 options: { oneWayDelayMs?: number } = {},
){
 // Each Browser Run connection owns the Chromium process affected by Browser.close.
 const browsers = new Set<Promise<Awaited<ReturnType<typeof launchFixtureChromium>>>>();
 const queue:Mode[]=[],sockets=new Set<Duplex>(),upstreams=new Set<WebSocket>(),events:Array<{connection:number;mode:Mode;event:string;sessionId?:string;targetId?:string}>=[];let count=0,held:(()=>void)|undefined,waiting=latch();
 const requestCounts = new Map<string, number>();
 const uncoverCommandId = 2_000_000_000;
 let uncoverId: string | undefined;
 let holdEvidence = false;
 const deliver=(send:()=>void)=>{if(options.oneWayDelayMs)setTimeout(send,options.oneWayDelayMs).unref();else send();};
 const server=createServer((request,response)=>{
  if (handleRequest?.(request, response)) return;
  response.setHeader('content-type','text/html');
  if(request.url==='/rate-limited'){
   response.writeHead(429,{'retry-after':'60'});
   response.end('<title>Too Many Requests</title>');
   return;
  }
  response.end(pageHtml);
 });
 server.on('upgrade',async (request,socket,head)=>{
  sockets.add(socket);socket.on('close',()=>sockets.delete(socket));
  const connection=++count,mode=queue.shift()??'HEALTHY';
  const started = launchFixtureChromium();
  browsers.add(started);
  const browser = await started.catch(() => undefined);
  if (!browser) { socket.destroy(); return; }
  if (socket.destroyed) return;
  const key=request.headers['sec-websocket-key']!;socket.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: '+createHash('sha1').update(key+'258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64')+'\r\n\r\n');
  events.push({connection,mode,event:'CONNECTED'});const upstream=new WebSocket(browser.endpoint);upstreams.add(upstream);const attachments=new Map<string,{text:string;targetId:string}>();let faulted=false,navigated=false;const pending:string[]=[];
  const forward=(text:string)=>{
   const {method} = JSON.parse(text) as {method?: string};
   if (method) requestCounts.set(method, (requestCounts.get(method) ?? 0) + 1);
   deliver(()=>{if(upstream.readyState===WebSocket.OPEN)upstream.send(text);else if(upstream.readyState===WebSocket.CONNECTING)pending.push(text);});
  };
  const wire=new Wire(socket,text=>{const message=JSON.parse(text) as {id?:number;method?:string;sessionId?:string};
   if(message.method==='Page.navigate')navigated=true;const attachment=message.sessionId?attachments.get(message.sessionId):undefined;if(mode==='READ'&&navigated&&!faulted&&attachment&&message.method==='Runtime.callFunctionOn'){faulted=true;const sessionId=message.sessionId!,targetId=attachment.targetId,duplicate=attachment.text;events.push({connection,mode,event:'HELD_READ',sessionId,targetId});held=()=>{events.push({connection,mode,event:'DUPLICATE_DURING_READ',sessionId,targetId});wire.send(duplicate);forward(text);};waiting.resolve();return;}forward(text);});if(head.length)wire.feed(head);
  upstream.addEventListener('open',()=>{for(const text of pending.splice(0))upstream.send(text);});
  upstream.addEventListener('message',event=>{
   const text=String(event.data);
   const message=JSON.parse(text) as {id?:number;method?:string;sessionId?:string;result?:{result?:{value?:unknown}};params?:{sessionId?:string;name?:string;payload?:string;targetInfo?:{type?:string;targetId?:string};frame?:{parentId?:string;url?:string}}};
   if (message.id === uncoverCommandId) return;
   if (holdEvidence && message.method === "Runtime.bindingCalled" && message.params?.name?.startsWith("__keenwayFormEvidence_")
     && JSON.parse(message.params.payload ?? "{}").admitted === true) {
    holdEvidence = false;
    events.push({connection,mode,event:"HELD_FORM_EVIDENCE"});
    return;
   }
   deliver(()=>wire.send(text));
   const frame = message.params?.frame;
   if (message.method === "Page.frameNavigated" && !frame?.parentId && frame?.url?.endsWith("/terminal")) {
    events.push({connection,mode,event:"TERMINAL_COMMIT"});
   }
   const value = message.result?.result?.value;
   // Let Playwright receive the actual failed hit test, then remove the
   // fixture layer before its own retry. No error or receipt is injected.
   if (uncoverId && message.sessionId && typeof value === "string" && value.startsWith('<div') && value.includes('id="' + uncoverId + '"')) {
    upstream.send(JSON.stringify({id:uncoverCommandId,sessionId:message.sessionId,method:"Runtime.evaluate",
      params:{expression:"document.getElementById(" + JSON.stringify(uncoverId) + ")?.remove()"}}));
    events.push({connection,mode,event:"OBSTRUCTION_HIT",sessionId:message.sessionId});
    uncoverId = undefined;
   }
   if(message.method==='Target.attachedToTarget'&&message.sessionId===undefined&&message.params?.targetInfo?.type==='page'){
    if(message.params.sessionId&&message.params.targetInfo.targetId)attachments.set(message.params.sessionId,{text,targetId:message.params.targetInfo.targetId});
    if(mode==='INIT'&&!faulted){faulted=true;events.push({connection,mode,event:'DUPLICATE_DURING_INIT'});wire.send(text);}
   }
  });
  upstream.addEventListener('close',()=>{upstreams.delete(upstream);socket.end();});upstream.addEventListener('error',()=>socket.destroy());socket.on('close',()=>upstream.close());
 });server.listen(0,'127.0.0.1');await once(server,'listening');const origin='http://127.0.0.1:'+(server.address() as import('node:net').AddressInfo).port;
 return {endpoint:origin.replace('http:','ws:')+'/devtools',page:origin+'/page',events,requestCounts,
  uncoverAfterHit(id:string){uncoverId=id;},
  holdNextFormEvidence(){holdEvidence=true;},
  plan(...modes:Mode[]){queue.push(...modes);},waitForRead(){return Promise.race([waiting.promise,new Promise<never>((_,reject)=>{const timer=setTimeout(()=>reject(Error('No held CDP read')),10000);timer.unref();})]);},releaseRead(){held?.();held=undefined;waiting=latch();},async close(){
  held?.();
  for(const u of upstreams)u.close();
  for(const s of sockets)s.destroy();
  server.closeAllConnections();
  await new Promise<void>(r=>server.close(()=>r()));
  await Promise.all([...browsers].map(async started => {
   const browser = await started.catch(() => undefined);
   await browser?.close();
  }));
 }};
}
