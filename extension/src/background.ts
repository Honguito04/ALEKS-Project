import { WRITER_VERSION } from './writer-version';
import { BACKEND, ALEKS_ORIGINS, MAX_ASSIST_FIELDS, allowedTab, simulatorURL, exerciseSchema, limitsSchema, runSchema, solutionSchema, assistContextSchema,assistResultSchema,assistChoiceKeysSchema,type AssistView,type Run } from './shared';
import { clickNativePalette,typeNativeAnswer,withNativePlot,type NativePlotClick } from './native-keyboard';
import { parabolaPointsSchema } from './parabola-answer';
import { parseSupportedAnswer } from './answer-format';
import { parseQuadraticAnswer } from './quadratic-answer';
import { palettePlanSchema, paletteSchema, type PaletteStep } from './palette-plan';
import { AleksAutomation,automationLimitsSchema,type AutomationView } from './aleks-automation';
import { answerPayload,captureFillPolicy,requireAssistImage,proposalFillMessages,fillBlockerMessages } from './assist-readiness';
import { WebBridge,BRIDGE_WEB_ORIGIN } from './web-bridge';

// El paquete de Chrome fija este valor en false. Las pruebas históricas
// de teclado ejercitan el mismo controlador con el transporte anterior.
declare const __TEST_LEGACY_EXTENSION__: boolean;
const legacyTests = typeof __TEST_LEGACY_EXTENSION__ !== 'undefined' && __TEST_LEGACY_EXTENSION__;

type Auth = {token:string;mode:'demo'|'google'};
type Consent = {origin:string;activity:string;limits:ReturnType<typeof limitsSchema.parse>};
const assistProposals=new Map<number,AssistView>();
const assistJobs=new Map<number,string>();
const assistWriters=new Set<number>();
const assistRemoteJobs=new Map<number,string>();
const automations=new Map<number,AleksAutomation>();
const automationStarting=new Map<number,AbortController>();
const nativeTabs=new Set<number>();
let nativeEpoch=0;
const nativeTabEpoch=new Map<number,number>();
function cancelNative(id:number) {
  nativeTabEpoch.set(id,(nativeTabEpoch.get(id)||0)+1);
  nativeWrites.get(id)?.abort.abort();
  nativePlots.get(id)?.abort.abort();
  choiceWrites.delete(id);
}
type PaletteProgress={steps:PaletteStep[];checks:number;runId?:string;pending?:'digits'|'click'};
type NativeWrite={id:string;url:string;values:string[];index:number;used:boolean;abort:AbortController;current:()=>boolean;
  documentId?:string;format?:'quadratic';checkedForSubmit?:boolean;
  palette?:PaletteProgress};
const nativeWrites=new Map<number,NativeWrite>();
type NativePlot={id:string;url:string;documentId:string;next:number;busy:boolean;abort:AbortController;
  click?:NativePlotClick;checkBeforeSubmit?:()=>Promise<void>;checkedForSubmit?:boolean;current:()=>boolean};
const nativePlots=new Map<number,NativePlot>();
type ChoiceWrite={id:string;url:string;documentId:string;next:number;checks:number;busy:boolean;current:()=>boolean};
const choiceWrites=new Map<number,ChoiceWrite>();
const aleksDocuments=new Map<number,string>();
let webBridge:WebBridge|undefined;
async function deliverParabola(id:number,type:'drawParabola'|'automationSubmitParabola',data:Record<string,unknown>,current:()=>boolean) {
  const points=parabolaPointsSchema.parse(data.points),t=await tab(id);
  if(!webBridge?.ownsTab(id) || !ALEKS_ORIGINS.includes(new URL(t.url).origin) || typeof data.fingerprint!=='string' ||
    !/^[a-f0-9]{64}$/u.test(data.fingerprint) || (type==='automationSubmitParabola' && typeof data.runId!=='string')) {
    throw Error('El dibujo no corresponde a la actividad vinculada.');
  }
  const documentId=aleksDocuments.get(id);
  if(!documentId)throw Error('Vuelve a vincular la pestaña para identificar el documento de ALEKS antes de dibujar.');
  if(nativePlots.has(id) || nativeWrites.has(id) || choiceWrites.has(id) || !current())throw Error('Ya hay una operación de entrada o se detuvo el dibujo.');
  const plot:NativePlot={id:crypto.randomUUID(),url:t.url,documentId,next:0,busy:false,abort:new AbortController(),
    current:()=>current() && nativePlots.get(id)===plot && !plot.abort.signal.aborted};
  nativePlots.set(id,plot);
  try {
    return await withNativePlot(id,{signal:plot.abort.signal,isCurrent:plot.current,check:()=>checkNativeTab(id,t.url,plot.current)},async(click,check)=>{
      plot.click=click;
      if(type==='automationSubmitParabola')plot.checkBeforeSubmit=check;
      const result=await send(id,type,{fingerprint:data.fingerprint,points,nativeWriteId:plot.id,
        ...(type==='automationSubmitParabola'?{runId:data.runId}:{})},plot.current,plot.documentId);
      if(!plot.current() || plot.next!==7 || (type==='automationSubmitParabola' && !plot.checkedForSubmit)) {
        throw Error('El dibujo no completó todas sus etapas. Revisa la cuadrícula en ALEKS.');
      }
      return result;
    });
  } finally {
    plot.abort.abort();
    if(nativePlots.get(id)===plot)nativePlots.delete(id);
  }
}
async function deliverAnswer(id:number,type:string,data:Record<string,unknown>,current=()=>true) {
  if(type==='drawParabola' || type==='automationSubmitParabola')return deliverParabola(id,type,data,current);
  if(type==='automationSubmitChoice')return deliverChoice(id,data,current);
  if(type==='applyToolPlan' || type==='automationSubmitPalette')return deliverToolPlan(id,type,data,current);
  const quadratic=type==='automationSubmitQuadratic';
  const documentId=quadratic?aleksDocuments.get(id):undefined;
  if(quadratic && (!documentId || !webBridge?.ownsTab(id) || typeof data.value!=='string')) {
    throw Error('La potencia no corresponde a la actividad vinculada.');
  }
  if(!nativeTabs.has(id)) {
    if(legacyTests)return send(id,type,data,current);
    throw Error('Los controles de Chrome dejaron de estar autorizados para esta pestaña.');
  }
  const epoch=nativeEpoch,tabEpoch=nativeTabEpoch.get(id)||0;
  const allowed=()=>current() && nativeTabs.has(id) && epoch===nativeEpoch && tabEpoch===(nativeTabEpoch.get(id)||0);
  const t=await tab(id);
  const payload=data.value;
  if(Array.isArray(payload) && (!payload.length || payload.length>MAX_ASSIST_FIELDS))throw Error('Cantidad de recuadros no admitida por el teclado de Chrome.');
  const values=Array.isArray(payload) ? Array.from({length:payload.length},(_,i)=>{
    const key=payload.length===1?'answer':`field_${i+1}`;
    return payload.find(answer=>answer?.field_key===key)?.value as unknown;
  }) : [payload];
  const parsed=values.map(value=>typeof value==='string'?
    (quadratic?parseQuadraticAnswer(value):parseSupportedAnswer(value)?.value):undefined);
  if(!ALEKS_ORIGINS.includes(new URL(t.url).origin) || parsed.some(value=>!value))throw Error('Respuesta no admitida por el teclado de Chrome.');
  if(!allowed() || nativeWrites.has(id) || nativePlots.has(id) || choiceWrites.has(id))throw Error('Ya hay otra escritura o el recorrido se detuvo.');
  if(!await chrome.permissions.contains({permissions:['debugger']}))throw Error('Recarga la extensión actualizada y concede el permiso de depuración de Chrome.');
  if(!allowed())throw Error('Escritura cancelada.');
  const write:NativeWrite={id:crypto.randomUUID(),url:t.url,values:parsed as string[],index:0,used:false,abort:new AbortController(),current:allowed,
    ...(quadratic?{format:'quadratic',documentId}:{})};
  nativeWrites.set(id,write);
  try{
    const result=await send(id,type,{...data,nativeWriteId:write.id},()=>allowed() && !write.abort.signal.aborted,documentId);
    if(quadratic && !write.checkedForSubmit)throw Error('No se confirmó la autorización de la función.');
    return result;
  }
  finally {write.abort.abort();if(nativeWrites.get(id)===write)nativeWrites.delete(id);}
}
async function deliverToolPlan(id:number,type:'applyToolPlan'|'automationSubmitPalette',data:Record<string,unknown>,current:()=>boolean) {
  const plan=palettePlanSchema.parse(data.plan);
  const inventory=paletteSchema.parse(data.palette);
  const runId=typeof data.runId==='string'?data.runId:undefined;
  const automated=type==='automationSubmitPalette';
  const t=await tab(id),documentId=aleksDocuments.get(id);
  if(!documentId || !webBridge?.ownsTab(id) || !ALEKS_ORIGINS.includes(new URL(t.url).origin) ||
    typeof data.fingerprint!=='string' || !/^[a-f0-9]{64}$/u.test(data.fingerprint))throw Error('Plan sin actividad vinculada.');
  if(automated && (!runId || !nativeTabs.has(id)))throw Error('El plan no corresponde a un recorrido autorizado.');
  const allowed=()=>current() && (!automated || nativeTabs.has(id));
  if(nativeWrites.has(id) || nativePlots.has(id) || choiceWrites.has(id) || !allowed())throw Error('Hay otra operación de entrada o el plan se detuvo.');
  const palette:PaletteProgress={steps:plan,checks:0,runId:automated?runId:undefined};
  const write:NativeWrite={id:crypto.randomUUID(),url:t.url,documentId,values:plan.flatMap(step=>'digits' in step?[step.digits]:[]),
    index:0,used:false,abort:new AbortController(),palette,
    current:()=>allowed() && !write.abort.signal.aborted && nativeWrites.get(id)===write && aleksDocuments.get(id)===documentId};
  nativeWrites.set(id,write);
  try {
    await checkNativeTab(id,t.url,write.current);
    const result=await send(id,type,{fingerprint:data.fingerprint,plan,palette:inventory,nativeWriteId:write.id,
      ...(automated?{runId}:{})},write.current,documentId);
    if(!write.current() || !completedToolPlan(write,palette))throw Error('El plan no confirmó todos sus pasos y la respuesta visible.');
    if(automated) {
      if(!write.checkedForSubmit || result?.status!=='accepted')throw Error('ALEKS no confirmó la entrega del plan.');
      return {status:'accepted'};
    }
    const expected=plan.map(step=>'digits' in step?step.digits:step.insert).join('');
    if(result?.written!==true || result.display!==expected)throw Error('El plan no confirmó la respuesta visible.');
    return {written:true,display:expected};
  } finally {
    write.abort.abort();
    if(nativeWrites.get(id)===write)nativeWrites.delete(id);
  }
}
function completedToolPlan(write:NativeWrite,palette:PaletteProgress) {
  return !palette.pending && palette.checks===palette.steps.length+1 && write.index===write.values.length;
}
async function deliverChoice(id:number,data:Record<string,unknown>,current:()=>boolean) {
  const keys=assistChoiceKeysSchema.parse(data.keys),t=await tab(id),documentId=aleksDocuments.get(id);
  if(!webBridge?.ownsTab(id) || !nativeTabs.has(id) || !documentId || typeof data.fingerprint!=='string' ||
    !/^[a-f0-9]{64}$/u.test(data.fingerprint) || typeof data.runId!=='string') {
    throw Error('La selección no corresponde al documento de ALEKS vinculado.');
  }
  if(choiceWrites.has(id) || nativeWrites.has(id) || nativePlots.has(id) || !current()) {
    throw Error('Ya hay una operación de entrada o se detuvo la selección.');
  }
  const write:ChoiceWrite={id:crypto.randomUUID(),url:t.url,documentId,next:0,checks:keys.length+1,busy:false,
    current:()=>current() && nativeTabs.has(id) && choiceWrites.get(id)===write};
  choiceWrites.set(id,write);
  try {
    const result=await send(id,'automationSubmitChoice',{fingerprint:data.fingerprint,runId:data.runId,keys,
      choiceWriteId:write.id},write.current,documentId);
    if(!write.current() || write.next!==write.checks)throw Error('La selección no terminó todas sus comprobaciones. Revisa ALEKS.');
    return result;
  } finally {
    if(choiceWrites.get(id)===write)choiceWrites.delete(id);
  }
}
const automationKey=(id:number)=>`aleksAutomation:${id}`;
async function cancelTabAssist(id:number) {
  cancelNative(id);
  if(!legacyTests) {
    await chrome.tabs.sendMessage(id,{scope:'adapter',type:'stop'}).catch(()=>{});
    return;
  }
  automationStarting.get(id)?.abort();
  assistJobs.delete(id);assistProposals.delete(id);
  const remote=assistRemoteJobs.get(id);assistRemoteJobs.delete(id);
  await Promise.allSettled([
    chrome.tabs.sendMessage(id,{scope:'adapter',type:'stop'}),
    ...(remote?[api(`/assist/jobs/${remote}`,'DELETE',undefined,true)]:[])
  ]);
}
async function automationStatus(id:number):Promise<AutomationView|undefined> {
  const live=automations.get(id);if(live)return live.view;
  const stored=(await chrome.storage.session.get(automationKey(id)))[automationKey(id)] as AutomationView|undefined;
  if(!stored)return;
  if(stored.active || stored.canContinue) {
    // No repetir una entrega cuyo resultado se perdió al reiniciar el worker.
    // La confirmación necesaria para continuar vive en la instancia anterior,
    // no se reconstruye a partir del contador guardado o un Correcta visible.
    const interrupted={...stored,active:false,busy:false,canContinue:false,phase:stored.active?'DETENIDO' as const:stored.phase,
      message:stored.active?'La extensión se reinició. Revisa ALEKS antes de iniciar otro recorrido.':
        'La extensión se reinició después de la respuesta correcta. Pulsa Siguiente en ALEKS y lee el nuevo ejercicio para iniciar otro recorrido.'};
    await chrome.storage.session.set({[automationKey(id)]:interrupted});
    await cancelTabAssist(id);return interrupted;
  }
  return {...stored,canContinue:false};
}
// El modo automático de panel omite activeTab en Chromium. El clic de action
// concede el permiso antes de este evento. Abrir de forma directa conserva su
// gesto de usuario; no esperar operaciones asíncronas antes de sidePanel.open.
chrome.sidePanel.setPanelBehavior({openPanelOnActionClick:false}).catch(()=>{});
chrome.action.onClicked.addListener(tab=>{
  if(typeof tab.id==='number' && tab.id>=0)void chrome.sidePanel.open({tabId:tab.id}).catch(()=>{});
});
chrome.runtime.onInstalled.addListener(()=>{ void chrome.storage.session.setAccessLevel({accessLevel:'TRUSTED_CONTEXTS'}); });
// Retención mínima también después de restaurar Chrome o reactivar el worker.
if(legacyTests)void chrome.storage.local.get(null).then(entries=>{
  const expired=Object.entries(entries).filter(([key,value])=>key.startsWith('run:') && (value as Run).started<Date.now()-7*86400_000).flatMap(([key])=>[key,`consent:${key.slice(4)}`]);
  if(expired.length) return chrome.storage.local.remove(expired);
});

async function auth():Promise<Auth|undefined> {return (await chrome.storage.session.get('auth')).auth as Auth|undefined;}
async function api(path:string,method='GET',body?:unknown,authenticated=false,timeout=35_000) {
  const session=authenticated ? await auth():undefined;
  if(authenticated && !session) throw Error('Inicia sesión en la aplicación o entra en demostración');
  const response=await fetch(BACKEND+path,{method,headers:{'Content-Type':'application/json',...(session ? {Authorization:`Bearer ${session.token}`}:{})},
    body:body===undefined ? undefined:JSON.stringify(body),signal:AbortSignal.timeout(timeout),credentials:'omit',redirect:'error'});
  if(!response.ok) {
    const detail=await response.json().catch(()=>({detail:'No se pudo conectar con el backend'}));
    throw Error(typeof detail.detail==='string' ? detail.detail:`Petición rechazada (${response.status})`);
  }
  return response.json();
}
async function permitted() {return chrome.permissions.contains({origins:[`${BACKEND}/*`]});}
async function tab(id:unknown) {
  if(typeof id!=='number' || !Number.isInteger(id)) throw Error('Selecciona una pestaña');
  const t=await chrome.tabs.get(id);
  if(!t.url || !(legacyTests ? allowedTab(t.url) : ALEKS_ORIGINS.includes(new URL(t.url).origin))) throw Error('Pestaña fuera de los dominios admitidos');
  if(!await chrome.permissions.contains({origins:[`${new URL(t.url).origin}/*`]})) throw Error('Falta el permiso del sitio');
  return t as chrome.tabs.Tab & {id:number;url:string};
}
async function checkNativeTab(id:number,url:string,isCurrent:()=>boolean,requiresDebugger=true) {
  const cancelled=()=>{if(!isCurrent())throw Error('La operación de entrada fue cancelada o perdió su autorización.');};
  cancelled();
  const current=await tab(id);cancelled();
  if(current.url!==url)throw Error('La página de ALEKS cambió. Lee de nuevo la actividad antes de escribir.');
  const authorized = webBridge?.ownsTab(id) ? await webBridge.authorized(id) : legacyTests && Boolean(await auth());
  if(!authorized)throw Error('La sesión del asistente terminó. Vuelve a vincular la pestaña.');
  if(requiresDebugger && !await chrome.permissions.contains({permissions:['debugger']}))throw Error('Falta el permiso de depuración de Chrome. Recarga la extensión y revisa sus permisos.');
  cancelled();
  const active=await chrome.tabs.query({active:true,windowId:current.windowId});cancelled();
  if(active.length!==1 || active[0].id!==id)throw Error('La pestaña seleccionada en el asistente no es la pestaña activa de esa ventana. Activa la pestaña ALEKS seleccionada.');
  const browserWindow=await chrome.windows.get(current.windowId);cancelled();
  if(!browserWindow.focused)throw Error('La ventana de Chrome que contiene ALEKS no está en primer plano. Vuelve a esa ventana y revisa el recuadro antes de iniciar de nuevo.');
}
async function send(id:number,type:string,data:Record<string,unknown>={},isCurrent=()=>true,documentId?:string) {
  const t=await tab(id);if(!isCurrent())throw Error('Recorrido detenido.');
  const sendToAdapter=(message:Record<string,unknown>)=>documentId
    ? chrome.tabs.sendMessage(id,message,{documentId})
    : chrome.tabs.sendMessage(id,message);
  // Read-only handshake before a write: an old adapter must never receive it.
  if(!simulatorURL(t.url) && ['assistFill','automationReset','automationSubmit','automationNext','drawParabola','automationSubmitParabola','automationSubmitChoice','automationSubmitQuadratic','applyToolPlan','automationSubmitPalette'].includes(type)) {
    const version=await sendToAdapter({scope:'adapter',type:'writerVersion'}).catch(()=>undefined);
    if(version?.writerVersion!==WRITER_VERSION)throw Error(`La pestaña ALEKS conserva un adaptador antiguo. Recarga ALEKS para cargar la versión ${WRITER_VERSION} y vuelve a leer el ejercicio.`);
    if(!isCurrent())throw Error('Recorrido detenido.');
  }
  const response=await sendToAdapter({scope:'adapter',type,...data}).catch(error=>{
    if(!simulatorURL(t.url))throw Error('La pestaña ALEKS no responde a la extensión actual. Recarga esa pestaña y vuelve a vincularla antes de iniciar otro recorrido.');
    throw error;
  });
  if(!simulatorURL(t.url) && !['stop','pause'].includes(type) && response?.writerVersion!==WRITER_VERSION)throw Error(`La pestaña ALEKS conserva un adaptador antiguo. Recarga ALEKS para cargar la versión ${WRITER_VERSION} y vuelve a leer el ejercicio.`);
  if(!response?.ok) throw Error(response?.error || 'El adaptador no respondió');return response.data;
}
async function attach(id:unknown) {
  const t=await tab(id);
  const injected=await chrome.scripting.executeScript({target:{tabId:t.id},files:['content.js']});
  const documentId=injected?.find(result=>result.frameId===0)?.documentId;
  if(!simulatorURL(t.url)) {
    if(documentId)aleksDocuments.set(t.id,documentId);
    else aleksDocuments.delete(t.id);
  }
  return {...await send(t.id,'status',{},()=>true,documentId),tab:{id:t.id,title:t.title || 'Actividad matemática',url:t.url}};
}
async function stopAll() {
  await webBridge?.stopAll('Se cambió la sesión o los permisos del asistente.');
  nativeEpoch++;nativeTabs.clear();for(const write of nativeWrites.values())write.abort.abort();
  for(const plot of nativePlots.values())plot.abort.abort();
  for(const starting of automationStarting.values())starting.abort();
  await Promise.allSettled([...automations.values()].map(run=>run.stop('Recorrido detenido por cambio de sesión o permisos.')));
  const activeAssist=[...assistWriters];
  const jobs=[...assistRemoteJobs.values()];assistRemoteJobs.clear();
  assistProposals.clear();assistJobs.clear();
  const entries=await chrome.storage.local.get(null);
  const ids=new Set([...Object.keys(entries).filter(k=>k.startsWith('run:')).map(k=>Number(k.slice(4))),...activeAssist]);
  await Promise.allSettled([...ids].map(id=>chrome.tabs.sendMessage(id,{scope:'adapter',type:'stop'})).concat(
    jobs.map(id=>api(`/assist/jobs/${id}`,'DELETE',undefined,true))));
}
const random=()=>{const bytes=crypto.getRandomValues(new Uint8Array(32));return btoa(String.fromCharCode(...bytes)).replaceAll('+','-').replaceAll('/','_').replaceAll('=','');};
async function sha(text:string) {return btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text))))).replaceAll('+','-').replaceAll('/','_').replaceAll('=','');}

async function handleUI(m:Record<string,unknown>,automated=false,isCurrent=()=>true):Promise<any> {
  if(typeof m.tabId==='number' && webBridge?.ownsTab(m.tabId) &&
    !['status','attach'].includes(String(m.type)))throw Error('La pestaña está vinculada a la web. Detén y desvincula ese control antes de usar el panel.');
  if(!automated && ['assist','assistFill','start'].includes(String(m.type)) &&
    (automations.get(Number(m.tabId))?.view.active || automationStarting.has(Number(m.tabId))))throw Error('Detén el recorrido automático antes de iniciar otra operación.');
  switch(m.type) {
    case 'health': return api('/health');
    case 'session': return await auth() ? api('/auth/session','GET',undefined,true):{mode:null};
    case 'demo': {
      await stopAll();const result=await api('/auth/demo','POST');
      await chrome.storage.session.set({auth:{token:result.token,mode:result.mode}});return {mode:result.mode};
    }
    case 'google': {
      await stopAll();const verifier=random(),state=random();
      const started=await api('/auth/google/start','POST',{extension_id:chrome.runtime.id,handoff_challenge:await sha(verifier),client_state:state});
      const url=new URL(started.authorization_url);
      if(url.origin!=='https://accounts.google.com') throw Error('Origen OAuth inesperado');
      // La promesa del evento mantiene viva esta operación durante launchWebAuthFlow.
      const final=await chrome.identity.launchWebAuthFlow({url:url.href,interactive:true});
      if(!final) throw Error('Autorización cancelada');
      const returned=new URL(final),expected=new URL(chrome.identity.getRedirectURL('oauth'));
      if(returned.origin!==expected.origin || returned.pathname!==expected.pathname) throw Error('Redirección OAuth incorrecta');
      const params=new URLSearchParams(returned.hash.slice(1));
      if(params.get('state')!==state || !params.get('code')) throw Error('Respuesta OAuth no vinculada a esta extensión');
      const result=await api('/auth/google/complete','POST',{code:params.get('code'),verifier,extension_id:chrome.runtime.id});
      await chrome.storage.session.set({auth:{token:result.token,mode:result.mode}});return {mode:result.mode};
    }
    case 'logout': case 'unlink': {
      await stopAll();
      try { if(await auth()) await api(m.type==='unlink'?'/auth/link':'/auth/logout',m.type==='unlink'?'DELETE':'POST',undefined,true); }
      finally {await chrome.storage.session.remove('auth');}
      return true;
    }
    case 'clear': {
      await stopAll();if(await auth()) await api('/history','DELETE',undefined,true);
      await chrome.storage.local.clear();return true;
    }
    case 'revoke': {
      await stopAll();await chrome.storage.local.clear();
      await chrome.permissions.remove({origins:[`${BACKEND}/*`,...ALEKS_ORIGINS.map(origin=>`${origin}/*`)]});return true;
    }
    case 'tabs': {
      const [all,active]=await Promise.all([chrome.tabs.query({}),chrome.tabs.query({active:true,lastFocusedWindow:true})]);
      return all.filter(t=>t.id && t.url && allowedTab(t.url)).map(t=>({id:t.id,title:t.title,url:t.url,active:active.length===1 && active[0].id===t.id}));
    }
    case 'attach': {const result=await attach(m.tabId);return {...result,nativeKeyboard:nativeTabs.has(result.tab.id),automation:await automationStatus(result.tab.id)};}
    case 'status': {const t=await tab(m.tabId);return {...await send(t.id,'status'),nativeKeyboard:nativeTabs.has(t.id),automation:await automationStatus(t.id)};}
    case 'nativeKeyboard': {
      const t=await tab(m.tabId);
      if(!ALEKS_ORIGINS.includes(new URL(t.url).origin) || typeof m.enabled!=='boolean')throw Error('Selecciona una pestaña ALEKS.');
      if(assistWriters.has(t.id) || automations.get(t.id)?.view.active || automationStarting.has(t.id))throw Error('Detén la operación antes de cambiar el método de escritura.');
      if(m.enabled) {
        if(!await auth() || !await chrome.permissions.contains({permissions:['debugger']}))throw Error('Inicia sesión en el asistente y recarga la extensión con el permiso de depuración.');
        nativeTabs.add(t.id);
      }else nativeTabs.delete(t.id);
      return nativeTabs.has(t.id);
    }
    case 'automationStart': {
      const t=await tab(m.tabId);
      if(!ALEKS_ORIGINS.includes(new URL(t.url).origin) || !await auth())throw Error('Selecciona ALEKS e inicia sesión en el asistente.');
      if(automationStarting.has(t.id) || (automations.get(t.id)?.view.active || automations.get(t.id)?.view.busy) || assistJobs.has(t.id) || assistWriters.has(t.id))throw Error('Ya hay una operación en curso en esta pestaña.');
      const starting=new AbortController();automationStarting.set(t.id,starting);
      let resetRequested=false;
      try {
        const limits=automationLimitsSchema.parse(m.limits);
        await automationStatus(t.id);starting.signal.throwIfAborted();
        if(nativeTabs.has(t.id))await checkNativeTab(t.id,t.url,()=>!starting.signal.aborted && nativeTabs.has(t.id));
        const context=assistContextSchema.parse(await send(t.id,'assistContext'));
        starting.signal.throwIfAborted();
        if(!context.can_fill_integer && !context.can_fill_fraction) {
          if(context.fill_blockers.includes('result_present'))throw Error(automations.get(t.id)?.view.canContinue?
            'La respuesta anterior ya fue confirmada. Aumenta el máximo de ejercicios y pulsa Continuar desde la respuesta correcta.':
            'ALEKS muestra un resultado anterior. Pulsa Siguiente en ALEKS y lee el nuevo ejercicio antes de iniciar otro recorrido.');
          throw Error(context.fill_blockers.map(blocker=>fillBlockerMessages[blocker]).join(' ') || 'El recorrido necesita uno o dos recuadros vacíos compatibles y un enunciado legible.');
        }
        const seed=m.proposalId===undefined?undefined:assistProposals.get(t.id);
        if(m.proposalId!==undefined && (!seed || seed.id!==m.proposalId || seed.context.fingerprint!==context.fingerprint))throw Error('La propuesta cambió; vuelve a consultar.');
        const ensureTab=async()=>{const current=await tab(t.id);if(current.url!==t.url || !await auth())throw Error('La pestaña o la sesión cambió. Se detuvo el recorrido.');};
        const run:AleksAutomation=new AleksAutomation(limits,{
          now:()=>Date.now(),
          solve:async()=>{await ensureTab();if(!run.view.active)throw Error('Recorrido detenido.');return handleUI({type:'assist',tabId:t.id,includeImage:false},true,()=>run.view.active);},
          submit:async proposal=>{
            await ensureTab();if(!run.view.active)throw Error('Recorrido detenido.');assistProposals.delete(t.id);assistWriters.add(t.id);
            try{return await deliverAnswer(t.id,'automationSubmit',{fingerprint:proposal.context.fingerprint,value:answerPayload(proposal),runId:run.view.id},()=>run.view.active);}
            finally{assistWriters.delete(t.id);}
          },
          next:async()=>{await ensureTab();if(!run.view.active)throw Error('Recorrido detenido.');return send(t.id,'automationNext',{runId:run.view.id},()=>run.view.active);},
          cancel:()=>cancelTabAssist(t.id),
          save:async view=>{
            // Solo progreso: nunca guardar el enunciado, imagen ni respuesta.
            const {answer,...progress}=view;
            await chrome.storage.session.set({[automationKey(t.id)]:{...progress,message:view.phase==='DETENIDO'?'Recorrido detenido. Revisa el resultado en ALEKS.':view.message}});
          }
        },seed);
        await ensureTab();starting.signal.throwIfAborted();
        // El inicio nuevo solo reemplaza el anterior después de validar todos
        // los datos. Un error de límites/editor no borra una aceptación previa.
        resetRequested=true;automations.set(t.id,run);
        await send(t.id,'automationReset',{runId:run.view.id},()=>!starting.signal.aborted);starting.signal.throwIfAborted();
        assistProposals.delete(t.id);
        const {answer,...progress}=run.view;await chrome.storage.session.set({[automationKey(t.id)]:progress});
        return run.view;
      }catch(error){
        if(resetRequested)await automations.get(t.id)?.stop(error instanceof Error?error.message:'No se pudo iniciar el recorrido.');
        throw error;
      }
      finally{automationStarting.delete(t.id);}
    }
    case 'automationContinue': {
      const t=await tab(m.tabId),run=automations.get(t.id);
      if(!ALEKS_ORIGINS.includes(new URL(t.url).origin) || !await auth())throw Error('Selecciona ALEKS e inicia sesión en el asistente.');
      if(!run || run.view.id!==m.runId)throw Error('No queda una confirmación vigente para continuar. Pulsa Siguiente en ALEKS y lee el nuevo ejercicio.');
      if(automationStarting.has(t.id) || run.view.active || run.view.busy || assistJobs.has(t.id) || assistWriters.has(t.id))throw Error('Ya hay una operación en curso en esta pestaña.');
      if(nativeTabs.has(t.id))await checkNativeTab(t.id,t.url,()=>automations.get(t.id)===run && run.view.canContinue && nativeTabs.has(t.id));
      // Mantener runId y la evidencia pendiente en content.ts. next() vuelve a
      // comprobar el enunciado, Correcta y el botón antes de hacer un solo clic.
      return run.continue(automationLimitsSchema.parse(m.limits));
    }
    case 'automationStep': {
      const t=await tab(m.tabId),run=automations.get(t.id);
      if(!run || run.view.id!==m.runId)throw Error('El recorrido ya no está activo. Vuelve a leer su estado.');
      return run.step();
    }
    case 'automationStop': {
      automationStarting.get(Number(m.tabId))?.abort();
      if(typeof m.tabId!=='number' || !Number.isInteger(m.tabId))throw Error('Selecciona una pestaña');
      const id=m.tabId,run=automations.get(id);
      if(run)return run.stop();
      await cancelTabAssist(id);return automationStatus(id);
    }
    case 'editorDiagnostics': return send((await tab(m.tabId)).id,'editorDiagnostics');
    case 'localAIStatus': return api('/ai/local/status','GET',undefined,true);
    case 'assist': {
      const t=await tab(m.tabId);
      if(!ALEKS_ORIGINS.includes(new URL(t.url).origin) || typeof m.includeImage!=='boolean')throw Error('Selecciona una pestaña ALEKS para la consulta local.');
      if(m.needsImage!==undefined && typeof m.needsImage!=='boolean')throw Error('Indicación de dibujo inválida.');
      if(m.image!==undefined && (m.includeImage || typeof m.image!=='string' || m.image.length>1_333_359 || !/^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/.test(m.image)))throw Error('Adjunta una única captura JPEG válida y acotada.');
      const hasImage=m.includeImage || m.image!==undefined;
      if(!await auth())throw Error('Entra en demostración o inicia sesión en la aplicación.');
      if(!isCurrent())throw Error('Recorrido detenido.');
      if(assistJobs.has(t.id))throw Error('Ya hay una consulta de IA en curso en esta pestaña.');
      const job=crypto.randomUUID();assistJobs.set(t.id,job);assistProposals.delete(t.id);let remoteId:string|undefined;
      try {
        const observed=assistContextSchema.parse(await send(t.id,'assistContext',{allowImage:hasImage}));
        const context=requireAssistImage(observed,m.needsImage===true);
        if(context.diagram_required && !hasImage)throw Error('El ejercicio necesita el dibujo. Incluye la captura visible o adjunta una imagen antes de consultar; no se llamó al modelo.');
        let image=m.image as string|undefined;
        if(m.includeImage) {
          const active=async()=>{
            const current=await tab(t.id),selected=await chrome.tabs.query({active:true,windowId:t.windowId});
            if(current.url!==t.url || selected.length!==1 || selected[0].id!==t.id)throw Error('Activa la pestaña ALEKS seleccionada para capturarla.');
          };
          await active();
          try{image=await chrome.tabs.captureVisibleTab(t.windowId,{format:'jpeg',quality:65});}
          catch(error){
            if(/activeTab|<all_urls>/i.test(error instanceof Error?error.message:String(error)))throw Error('Chrome no concedió permiso para capturar esta pestaña. Activa la pestaña ALEKS y pulsa el icono del asistente en la barra de Chrome; después vuelve a consultar. También puedes usar «Adjuntar imagen del ejercicio». No se llamó al modelo.');
            throw Error('Chrome no pudo capturar la pestaña. Puedes usar «Adjuntar imagen del ejercicio» y volver a consultar. No se llamó al modelo.');
          }
          await active();
          if(image.length>1_333_359)throw Error('La captura es demasiado grande; reduce el tamaño de la ventana o adjunta un recorte del ejercicio.');
        }
        // Peticiones cortas: MV3 puede terminar un worker cuyo fetch no recibe
        // respuesta durante 30 s. No mantenemos un fetch abierto a la inferencia.
        // Los motivos de escritura son diagnóstico local, no datos del modelo.
        const {fill_blockers,can_fill_fraction,can_draw_parabola,can_select_options,choice_diagnostic,response_controls,fixed_unit,can_fill_quadratic,power_control,palette,...modelContext}=context;
        if(!isCurrent() || assistJobs.get(t.id)!==job)throw Error('Consulta cancelada.');
        const started=await api('/assist/jobs','POST',{context:modelContext,...(image?{image}:{})},true);
        if(typeof started?.id!=='string' || !/^[a-f0-9-]{36}$/.test(started.id))throw Error('Identificador de consulta inválido.');
        remoteId=started.id;
        if(assistJobs.get(t.id)!==job)throw Error('Consulta cancelada.');
        assistRemoteJobs.set(t.id,started.id);
        const deadline=Date.now()+240_000;let response:unknown;
        while(Date.now()<deadline) {
          if(assistJobs.get(t.id)!==job)throw Error('Consulta cancelada.');
          const state=await api(`/assist/jobs/${started.id}`,'GET',undefined,true);
          if(state.status==='completed'){response=state.result;break;}
          if(state.status==='error')throw Error('Ollama no produjo una propuesta válida. Comprueba el servicio, modelo y tiempo disponible.');
          if(state.status!=='pending')throw Error('Estado de consulta inválido.');
          await new Promise(resolve=>setTimeout(resolve,1000));
        }
        if(response===undefined)throw Error('El modelo tardó más de cuatro minutos. Revisa los recursos y el modelo local disponibles.');
        const result=assistResultSchema.parse(response);
        const current=await tab(t.id),fresh=assistContextSchema.parse(await send(t.id,'assistContext',{allowImage:hasImage}));
        if(assistJobs.get(t.id)!==job || current.url!==t.url || context.fingerprint!==fresh.fingerprint || result.fingerprint!==context.fingerprint)throw Error('El ejercicio cambió durante la consulta; se descartó la propuesta.');
        const expected=context.fields.map(field=>field.key).sort().join(',');
        if(result.proposal.status==='proposed' && result.proposal.answers.map(answer=>answer.field_key).sort().join(',')!==expected)throw Error('Las respuestas de IA no corresponden a los campos actuales.');
        // El comprobador de premios usa solo texto. Las propuestas que dependen
        // de la captura conservan la introducción manual.
        const proposal:AssistView={id:crypto.randomUUID(),context:captureFillPolicy(context,result,hasImage),result};
        assistProposals.set(t.id,proposal);return proposal;
      } finally {
        if(assistRemoteJobs.get(t.id)===remoteId)assistRemoteJobs.delete(t.id);
        if(remoteId)await api(`/assist/jobs/${remoteId}`,'DELETE',undefined,true).catch(()=>{});
        if(assistJobs.get(t.id)===job)assistJobs.delete(t.id);
      }
    }
    case 'assistFill': {
      const t=await tab(m.tabId),proposal=assistProposals.get(t.id);
      assistProposals.delete(t.id);
      if(!ALEKS_ORIGINS.includes(new URL(t.url).origin) || !await auth() || !proposal || proposal.id!==m.proposalId)throw Error('No hay una propuesta vigente que se pueda introducir.');
      const blockers=proposalFillMessages(proposal);
      if(blockers.length)throw Error(blockers.join(' '));
      const answers=proposal.result.proposal.answers;
      assistWriters.add(t.id);
      try{return await deliverAnswer(t.id,'assistFill',{fingerprint:proposal.context.fingerprint,value:answerPayload(proposal)});}
      finally{assistWriters.delete(t.id);}
    }
    case 'start': {
      const t=await tab(m.tabId);if(!simulatorURL(t.url)) throw Error('ALEKS aún no está validado. Solo se permite el simulador.');
      if(!await auth()) throw Error('Inicia sesión o selecciona demostración');
      await api('/auth/session','GET',undefined,true);
      const limits=limitsSchema.parse(m.limits);
      const observed=await send(t.id,'status');
      if(m.activity!==observed.detection.activity) throw Error('La actividad cambió; vuelve a conectarla');
      const consent:Consent={origin:new URL(t.url).origin,activity:String(m.activity),limits};
      await chrome.storage.local.set({[`consent:${t.id}`]:consent});
      return send(t.id,'start',{limits,authorization:consent});
    }
    case 'pause': case 'resume': case 'stop': case 'cancelAssist': {
      const t=await tab(m.tabId);cancelNative(t.id);await automations.get(t.id)?.stop();assistProposals.delete(t.id);assistJobs.delete(t.id);
      const remote=assistRemoteJobs.get(t.id);assistRemoteJobs.delete(t.id);
      if(remote)await api(`/assist/jobs/${remote}`,'DELETE',undefined,true).catch(()=>{});
      return send(t.id,m.type==='cancelAssist'?'stop':String(m.type));
    }
    default: throw Error('Comando desconocido');
  }
}
async function handleContent(m:Record<string,unknown>,sender:chrome.runtime.MessageSender) {
  if(!sender.tab?.id || sender.frameId!==0) throw Error('Marco no autorizado');
  const t=await tab(sender.tab.id);
  if(m.type==='choiceCheck') {
    const write=choiceWrites.get(t.id);
    if(!write || !write.current() || m.writeId!==write.id || write.busy || write.next>=write.checks || m.step!==write.next) {
      throw Error('La autorización de esta opción dejó de estar vigente.');
    }
    const origin=new URL(write.url).origin;
    if(t.url!==write.url || sender.documentId!==write.documentId || !sender.url || new URL(sender.url).origin!==origin ||
      (sender.origin!==undefined && sender.origin!==origin) || (sender.documentLifecycle && sender.documentLifecycle!=='active')) {
      throw Error('El documento de ALEKS cambió. Vuelve a vincular la pestaña y lee las opciones.');
    }
    write.busy=true;
    try {
      await checkNativeTab(t.id,write.url,write.current,false);
      if(!write.current())throw Error('La selección fue cancelada.');
      write.next++;
      return true;
    } finally {write.busy=false;}
  }
  if(m.type==='nativeGraphClick' || m.type==='nativeGraphCheck') {
    const plot=nativePlots.get(t.id);
    if(!plot?.click || !plot.current() || m.writeId!==plot.id) {
      throw Error('El permiso de dibujo ya no está vigente. Revisa ALEKS y vuelve a leer la actividad.');
    }
    const origin=new URL(plot.url).origin;
    // Chrome puede informar en sender.url la URL que tenía el mismo documento
    // al inyectar el script. Validar su identidad y la URL viva por separado.
    if(t.url!==plot.url || sender.documentId!==plot.documentId || !sender.url || new URL(sender.url).origin!==origin ||
      (sender.origin!==undefined && sender.origin!==origin) || (sender.documentLifecycle && sender.documentLifecycle!=='active')) {
      throw Error('El documento de ALEKS cambió. Vuelve a vincular la pestaña y lee la actividad antes de dibujar.');
    }
    if(m.type==='nativeGraphCheck') {
      if(plot.busy || !plot.checkBeforeSubmit || plot.next!==7 || plot.checkedForSubmit) {
        throw Error('El dibujo no está preparado para verificar. Revisa la cuadrícula en ALEKS.');
      }
      plot.busy=true;
      await plot.checkBeforeSubmit();
      plot.checkedForSubmit=true;
      plot.busy=false;
      return true;
    }
    if(plot.busy || plot.next>6 || m.step!==plot.next) {
      throw Error('La secuencia de dibujo se interrumpió. Revisa los puntos en ALEKS antes de continuar.');
    }
    plot.busy=true;
    await plot.click(()=>send(t.id,'nativeGraphTarget',{writeId:plot.id,step:plot.next},plot.current,plot.documentId));
    plot.next++;
    plot.busy=false;
    return true;
  }
  if(m.type==='nativeType' || m.type==='nativeQuadraticCheck' || m.type==='paletteCheck' || m.type==='paletteClick' || m.type==='paletteSubmitCheck') {
    const write=nativeWrites.get(t.id);
    const origin=new URL(t.url).origin;
    if(!write || write.used || m.writeId!==write.id || (!write.palette && !nativeTabs.has(t.id)) || t.url!==write.url ||
      !ALEKS_ORIGINS.includes(origin) || (write.documentId
        ? sender.documentId!==write.documentId || !sender.url || new URL(sender.url).origin!==origin ||
          (sender.origin!==undefined && sender.origin!==origin) || (sender.documentLifecycle && sender.documentLifecycle!=='active')
        : sender.url!==write.url))throw Error('No hay una escritura de teclado autorizada para esta pestaña.');
    const check=async()=>{
      write.abort.signal.throwIfAborted();
      await checkNativeTab(t.id,write.url,()=>!write.abort.signal.aborted && nativeWrites.get(t.id)===write && write.current() &&
        (Boolean(write.palette) || nativeTabs.has(t.id)));
      write.abort.signal.throwIfAborted();
    };
    if(m.type==='paletteCheck') {
      const palette=write.palette;
      if(!palette || m.step!==palette.checks || palette.checks>palette.steps.length || palette.pending) {
        throw Error('El paso solicitado no corresponde a la secuencia autorizada.');
      }
      write.used=true;
      try {
        await check();
        const step=palette.steps[palette.checks++];
        if(step)palette.pending='digits' in step?'digits':'click';
        return true;
      } finally {write.used=false;}
    }
    if(m.type==='paletteClick') {
      const palette=write.palette;
      if(!palette || palette.pending!=='click' || m.step!==palette.checks-1 || !write.documentId) {
        throw Error('El clic no corresponde a la herramienta autorizada.');
      }
      write.used=true;
      try {
        await clickNativePalette(t.id,afterPress=>send(t.id,'paletteTarget',{writeId:write.id,step:m.step,afterPress},
          write.current,write.documentId),{signal:write.abort.signal,check,isCurrent:write.current});
        await check();
        delete palette.pending;
        return true;
      } catch(error) {
        write.abort.abort();
        throw error;
      } finally {write.used=false;}
    }
    if(m.type==='paletteSubmitCheck') {
      const palette=write.palette;
      if(!palette?.runId || palette.runId!==m.runId || write.checkedForSubmit || !completedToolPlan(write,palette)) {
        throw Error('El plan ejecutado no está preparado para verificar.');
      }
      write.used=true;
      try {
        await check();
        write.checkedForSubmit=true;
        return true;
      } finally {write.used=false;}
    }
    if(m.type==='nativeQuadraticCheck') {
      if(write.format!=='quadratic' || write.index!==1 || write.checkedForSubmit)throw Error('No se confirmó una escritura de potencia vigente.');
      write.used=true;
      try {
        await check();
        write.checkedForSubmit=true;
        return true;
      } finally {write.used=false;}
    }
    if(write.index>=write.values.length || (m.fieldIndex??0)!==write.index || (write.palette && write.palette.pending!=='digits'))throw Error('No hay un recuadro autorizado para esta tecla.');
    write.used=true;
    await typeNativeAnswer(t.id,write.values[write.index++],{signal:write.abort.signal,check,
      guard:async()=>{await send(t.id,'nativeGuard',{writeId:write.id},()=>!write.abort.signal.aborted && write.current(),write.documentId);}},write.format);
    if(write.palette)delete write.palette.pending;
    write.used=false;
    return true;
  }
  if(!legacyTests || !sender.url || new URL(sender.url).origin!==new URL(t.url).origin || !simulatorURL(t.url)) throw Error('Origen del adaptador no autorizado');
  const key=`run:${t.id}`,consentKey=`consent:${t.id}`;
  const entries=await chrome.storage.local.get([key,consentKey]);
  const consent=entries[consentKey] as Consent|undefined;
  if(m.type==='load') return entries[key];
  if(m.type==='permitted') return await permitted() && Boolean(await auth());
  if(!consent) throw Error('No existe autorización para esta pestaña');
  if(m.type==='save') {
    const run=runSchema.parse(m.run);
    if(run.origin!==consent.origin || run.activity!==consent.activity) throw Error('Actividad fuera de la autorización');
    // El almacenamiento puede devolver las propiedades en otro orden.
    // La autorización depende de sus valores, no del orden de serialización.
    const authorized=limitsSchema.parse(consent.limits);
    if(run.limits.maxExercises!==authorized.maxExercises || run.limits.maxMinutes!==authorized.maxMinutes ||
      run.limits.maxAICalls!==authorized.maxAICalls || run.limits.preview!==authorized.preview) throw Error('Los límites no coinciden con la autorización');
    await chrome.storage.local.set({[key]:run});return true;
  }
  if(m.type==='solve') {
    const exercise=exerciseSchema.parse(m.exercise);
    const run=entries[key] as Run|undefined;
    if(!run || exercise.activity_id!==consent.activity || exercise.source!=='simulator' || run.state!=='RESOLVIENDO') throw Error('Ejercicio fuera de la ejecución autorizada');
    if(typeof m.allowAI!=='boolean' || (m.allowAI && (run.aiCalls>consent.limits.maxAICalls || !run.aiCalls))) throw Error('Límite de IA no autorizado');
    return solutionSchema.parse(await api('/solve','POST',{exercise,allow_ai:m.allowAI},true));
  }
  throw Error('Operación de contenido no permitida');
}
chrome.runtime.onMessage.addListener((message,sender,reply)=>{
  if(sender.id!==chrome.runtime.id || !message || typeof message!=='object') return;
  let result:Promise<unknown>;
  if(message.scope==='content') result=handleContent(message,sender);
  else if(legacyTests && message.scope==='ui' && !sender.tab?.url?.startsWith('http') && sender.url?.startsWith(chrome.runtime.getURL(''))) result=handleUI(message);
  else return;
  result.then(data=>reply({ok:true,data})).catch(error=>reply({ok:false,error:error instanceof Error?error.message:'Operación rechazada'}));
  return true;
});
if(legacyTests)chrome.permissions.onRemoved.addListener(()=>{void stopAll();});
chrome.tabs.onRemoved.addListener(id=>{
  aleksDocuments.delete(id);
  nativeTabs.delete(id);cancelNative(id);
  if(!legacyTests)return;
  void automations.get(id)?.stop('La pestaña se cerró.').finally(()=>chrome.storage.session.remove(automationKey(id)));automations.delete(id);
  assistProposals.delete(id);assistJobs.delete(id);assistWriters.delete(id);
  const remote=assistRemoteJobs.get(id);assistRemoteJobs.delete(id);if(remote)void api(`/assist/jobs/${remote}`,'DELETE',undefined,true).catch(()=>{});
  void chrome.storage.local.remove([`run:${id}`,`consent:${id}`]);
});

webBridge=new WebBridge(BRIDGE_WEB_ORIGIN,{
  tab,attach,
  send:(id,type,data,current)=>send(id,type,data,current,aleksDocuments.get(id)),
  deliver:deliverAnswer,cancel:cancelTabAssist,
  setNative:(id,enabled)=>{if(enabled)nativeTabs.add(id);else{nativeTabs.delete(id);cancelNative(id);}},
  legacyBusy:id=>nativeWrites.has(id) || nativePlots.has(id) || choiceWrites.has(id) ||
    (legacyTests && Boolean(automations.get(id)?.view.active || automationStarting.has(id) || assistJobs.has(id) || assistWriters.has(id))),
  focus:async id=>{
    const current=await tab(id);
    await chrome.windows.update(current.windowId,{focused:true});await chrome.tabs.update(id,{active:true});
    const selected=await chrome.tabs.query({active:true,windowId:current.windowId}),window=await chrome.windows.get(current.windowId);
    if(selected.length!==1 || selected[0].id!==id || !window.focused)throw Error('No se pudo activar la pestaña ALEKS seleccionada.');
  }
});
