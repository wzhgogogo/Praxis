import type {BrowserEngine,BrowserReadNetworkPolicy,BrowserResponseHeaders,BrowserSession,BrowserEntryNavigationEvent,BrowserSettlementDiagnostics} from './browser-runtime.js';
import type {BrowserOpenFailureReason,BrowserSubmitStage} from './browser-runtime-errors.js';
export const remoteMethods=['navigate','prepareNavigation','prepareObservedNavigation','beginReadScope','snapshot','snapshotAndControls','flushRecordedResponses','captureResponses','observeControls','click','openLink','fill','select','setChecked','press','pressEscape','scroll','dismissTransientObstruction','waitFor','waitForSettled','screenshot','screenshotLayoutOnly'] as const;
export type RemoteMethod=typeof remoteMethods[number];
export type Recording=NonNullable<Parameters<import('./browser-runtime.js').BrowserRuntime['openSession']>[0]['recordResponse']>;
export interface RemoteStart {endpoint:string;apiToken:string;engine:BrowserEngine;timeoutMs:number;networkPolicy?:BrowserReadNetworkPolicy;record?:boolean;observeResponseHeaders?:boolean;}
export interface RemoteState {closed:boolean;entries:readonly BrowserEntryNavigationEvent[];settlement?:BrowserSettlementDiagnostics;submitFailureStage?:BrowserSubmitStage;}
export type Call={kind:'call';id:number;method:RemoteMethod;args:unknown[]};
export type Shutdown={kind:'shutdown'};
export type Reply={kind:'connected'}|{kind:'open-failed';reason:BrowserOpenFailureReason}|{kind:'closed';state:RemoteState}|{kind:'shutdown-complete'}|{kind:'response-headers';value:BrowserResponseHeaders}|{kind:'ready';metadata:BrowserSession['metadata']}|{kind:'reply';id:number;value?:unknown;error?:{code:string;message:string;detail?:import('./browser-runtime-errors.js').BrowserTransportError};state:RemoteState}|{kind:'record';id:number;value:Parameters<Recording>[0]};
