import { WRITER_VERSION } from '../../extension/src/writer-version';
import { beforeEach,it,expect,vi } from 'vitest';
import { BACKEND,ALEKS_ACTIVITY,allowedTab,type Exercise,type Run,type Limits } from '../../extension/src/shared';

const id='fjjgjakbpjhhegekcjogilmfheaicjge';
const ext=`chrome-extension://${id}/`;
type Listener=(message:Record<string,unknown>,sender:chrome.runtime.MessageSender,reply:(response:unknown)=>void)=>unknown;
let listener:Listener;
let actionClick:(tab:chrome.tabs.Tab)=>void;
let local:Record<string,unknown>,session:Record<string,unknown>;
let url:string,permitted:boolean;
let tabsSend:ReturnType<typeof vi.fn>;
let fetchMock:ReturnType<typeof vi.fn>;
let nativeAttach:ReturnType<typeof vi.fn>,nativeCommand:ReturnType<typeof vi.fn>,nativeDetach:ReturnType<typeof vi.fn>;
let nativeFocused:boolean,nativeActiveTab:number;
const limits={maxExercises:10,maxMinutes:10,maxAICalls:0,preview:false};
const exercise:Exercise={source:'simulator',activity_id:'activity',fingerprint:'a'.repeat(64),statement:'1+1',math:{family:'arithmetic',expression:'1+1'},fields:[{id:'answer',kind:'text'}],choices:[],domain:'real',units:'',format:'exact',decimal_places:2,evidence:['test'],ambiguities:[]};
const run=(authorizedLimits:Limits=limits):Run=>({id:'00000000-0000-4000-8000-000000000001',origin:BACKEND,activity:'activity',state:'INACTIVO',limits:authorizedLimits,started:Date.now(),count:0,aiCalls:0,message:'Autorización de sesión registrada',operations:{},events:[]});
function store(data:Record<string,unknown>) {
  return {get:async(keys:string|string[]|null)=>keys===null ? structuredClone(data):Object.fromEntries((typeof keys==='string'?[keys]:keys).filter(k=>k in data).map(k=>[k,structuredClone(data[k])])),
    set:async(values:Record<string,unknown>)=>{Object.assign(data,structuredClone(values));},remove:async(keys:string|string[])=>{for(const k of typeof keys==='string'?[keys]:keys)delete data[k];},clear:async()=>{for(const k of Object.keys(data))delete data[k];},setAccessLevel:async()=>{}};
}
beforeEach(async()=>{
  vi.resetModules();vi.stubGlobal('__TEST_LEGACY_EXTENSION__',true);local={};session={auth:{token:'not-exposed-to-content',mode:'demo'}};url=BACKEND+'/simulator/';permitted=true;
  tabsSend=vi.fn(async()=>({ok:true,data:{detection:{origin:BACKEND,activity:'activity',session:true,supported:true}}}));
  fetchMock=vi.fn(async()=>Response.json({status:'ok',mode:'demo'}));vi.stubGlobal('fetch',fetchMock);
  nativeAttach=vi.fn(async()=>{});nativeCommand=vi.fn(async()=>{});nativeDetach=vi.fn(async()=>{});nativeFocused=true;nativeActiveTab=7;
  vi.stubGlobal('chrome',{
    runtime:{id,getURL:(p:string)=>ext+p,onMessage:{addListener:(fn:Listener)=>{listener=fn;}},onInstalled:{addListener:vi.fn()}},
    sidePanel:{setPanelBehavior:vi.fn(async()=>{}),open:vi.fn(async()=>{})},
    action:{onClicked:{addListener:(fn:typeof actionClick)=>{actionClick=fn;}}},storage:{local:store(local),session:store(session)},
    permissions:{contains:async()=>permitted,remove:vi.fn(async()=>true),onRemoved:{addListener:vi.fn()}},
    debugger:{attach:nativeAttach,sendCommand:nativeCommand,detach:nativeDetach,onDetach:{addListener:vi.fn(),removeListener:vi.fn()}},
    windows:{get:async()=>({id:1,focused:nativeFocused})},
    tabs:{get:async(id:number)=>({id,url,title:'Simulador',windowId:1,active:id===nativeActiveTab}),query:async()=>[{id:nativeActiveTab,url}],sendMessage:async(...args:any[])=>({writerVersion:WRITER_VERSION,...await tabsSend(...args)}),onRemoved:{addListener:vi.fn()}},
    scripting:{executeScript:async()=>{}}
  });
  await import('../../extension/src/background');
});
const ui:chrome.runtime.MessageSender={id,url:ext+'panel.html'};
const content=():chrome.runtime.MessageSender=>({id,url,tab:{id:7,url,index:0,active:true,pinned:false,highlighted:true,windowId:1,incognito:false,selected:true,discarded:false,frozen:false,autoDiscardable:true,groupId:-1},frameId:0});
async function send(message:Record<string,unknown>,sender:chrome.runtime.MessageSender=ui):Promise<any> {
  return new Promise(resolve=>{if(listener(message,sender,resolve)!==true)resolve(undefined);});
}
it.each(['completo','detener','sin foco','sin permiso','sin clic','automático','sin confirmación','sin foco al verificar','respuesta rechazada'] as const)(
  'limita el clic de herramienta al documento y la secuencia autorizados (%s)', async mode => {
  const origin='https://bridge.example.test', documentId='aleks-palette-document', fingerprint='b'.repeat(64);
  const automatic=['automático','sin confirmación','sin foco al verificar','respuesta rechazada'].includes(mode);
  const submitType=automatic?'automationSubmitPalette':'applyToolPlan';
  const palette=[{key:'tool_1',label:'Pi'}], tool={tool:'tool_1',insert:'π'};
  const plan=mode==='sin permiso'?[tool]:[{digits:'2'},tool];
  const value=mode==='sin permiso'?'π':'2π';
  url=ALEKS_ACTIVITY+'/palette-fixture';
  const context={fingerprint,statement:'Introduce el doble de pi.',fields:[{key:'answer',label:'Respuesta'}],
    diagram_required:false,can_fill_integer:true,fill_blockers:[],palette};
  let accept!:(port:chrome.runtime.Port)=>void, receive!:(message:unknown)=>void, closed!:()=>void;
  let resetRunId:unknown;
  const replies:any[]=[];
  Object.assign(chrome.runtime,{onConnectExternal:{addListener:(fn:typeof accept)=>{accept=fn;}}});
  chrome.scripting.executeScript=vi.fn(async()=>[{documentId,frameId:0}]) as any;
  chrome.windows.update=vi.fn(async()=>({id:1,focused:true})) as any;
  chrome.tabs.update=vi.fn(async()=>({id:7,url,active:true,windowId:1})) as any;
  nativeCommand.mockImplementation(async (_target, method, event)=>{
    if(method==='Page.captureScreenshot')return {data:'/9j//9k='};
    if(event?.type==='mousePressed') {
      if(mode==='detener')await command('stop');
      if(mode==='sin foco')nativeFocused=false;
    }
  });
  fetchMock.mockImplementation(async (path:string, options?:RequestInit)=>{
    if(path.endsWith('/session'))return Response.json({user:{id:'account'}});
    if(options?.method==='DELETE')return new Response(null,{status:204});
    if(options?.method==='POST')return Response.json({id:crypto.randomUUID()});
    return Response.json({status:'completed',result:{fingerprint,model:'test',provider:'gemini',provider_calls:1,verified:false,
      visual:{status:'recognized',family:'unsupported',field_count:0,option_count:0,tools:[],plan},
      proposal:{status:'proposed',answers:[{field_key:'answer',value,unit:''}],explanation:'Doble de pi.',missing_information:[]}}});
  });
  tabsSend.mockImplementation(async (_id:number, message:Record<string,unknown>, options?:chrome.tabs.MessageSendOptions)=>{
    if(message.type==='assistContext')return {ok:true,data:context};
    if(message.type==='automationReset')resetRunId=message.runId;
    if(message.type==='paletteTarget') {
      expect(options?.documentId).toBe(documentId);
      expect(message.step).toBe(1);
      const duplicate=await send({scope:'content',type:'paletteClick',writeId:message.writeId,step:1},{...content(),documentId});
      expect(duplicate.ok).toBe(false);
      return {ok:true,data:[80,45]};
    }
    if(message.type!==submitType)return {ok:true,data:true};
    expect(options?.documentId).toBe(documentId);
    expect(message).toMatchObject({fingerprint,plan,palette});
    if(automatic) {
      expect(resetRunId).toEqual(expect.any(String));
      expect(message.runId).toBe(resetRunId);
    }
    const sender={...content(),documentId};
    const check={scope:'content',type:'paletteCheck',writeId:message.nativeWriteId};
    const type={...check,type:'nativeType',fieldIndex:0};
    const click={...check,type:'paletteClick',step:1,x:999,y:999};
    const verify={...check,type:'paletteSubmitCheck',runId:message.runId};
    expect((await send(verify,sender)).ok).toBe(false);
    expect((await send(click,sender)).ok).toBe(false);
    expect((await send(type,sender)).ok).toBe(false);
    expect((await send({...check,step:0},{...sender,documentId:'other-document'})).ok).toBe(false);
    expect((await send({...check,step:0},sender)).ok).toBe(true);
    expect((await send(type,sender)).ok).toBe(true);
    expect((await send({...check,step:1},sender)).ok).toBe(true);
    expect((await send({...check,step:2},sender)).ok).toBe(false);
    expect((await send({...click,step:0},sender)).ok).toBe(false);
    expect((await send(click,{...sender,documentId:'other-document'})).ok).toBe(false);
    if(mode==='sin clic')return {ok:true,data:{written:true,display:value}};
    const actualClick=await send(click,sender);
    expect((await send(click,sender)).ok).toBe(false);
    if(!actualClick.ok)return actualClick;
    expect((await send({...check,step:2},sender)).ok).toBe(true);
    if(automatic) {
      expect((await send({...verify,runId:'otro recorrido'},sender)).ok).toBe(false);
      expect((await send(verify,{...sender,documentId:'other-document'})).ok).toBe(false);
      if(mode==='sin foco al verificar')nativeFocused=false;
      if(mode!=='sin confirmación') {
        expect((await send(verify,sender)).ok).toBe(mode!=='sin foco al verificar');
        expect((await send(verify,sender)).ok).toBe(false);
      }
      return {ok:true,data:{status:mode==='respuesta rechazada'?'rejected':'accepted'}};
    }
    expect((await send(verify,sender)).ok).toBe(false);
    return {ok:true,data:{written:true,display:'2π'}};
  });
  vi.stubGlobal('__BRIDGE_WEB_ORIGIN__',origin);
  vi.stubGlobal('__TEST_LEGACY_EXTENSION__',false);
  vi.resetModules();
  await import('../../extension/src/background');
  accept({name:'aleks-web-bridge-v1',sender:{url:origin+'/app/',origin,frameId:0,documentId:'web-document',tab:{id:99,url:origin+'/app/'}},
    onMessage:{addListener:(fn:typeof receive)=>{receive=fn;}},onDisconnect:{addListener:(fn:typeof closed)=>{closed=fn;}},
    postMessage:(message:unknown)=>replies.push(message),disconnect:()=>closed()} as any);
  async function command(name:string,data:Record<string,unknown>={}) {
    const requestId=crypto.randomUUID();
    receive({requestId,command:name,...data});
    await vi.waitFor(()=>expect(replies.some(reply=>reply.requestId===requestId)).toBe(true));
    return replies.find(reply=>reply.requestId===requestId);
  }
  try {
    expect((await command('connect',{writerVersion:WRITER_VERSION,token:'x'.repeat(43)})).ok).toBe(true);
    expect((await command('bind',{tabId:7})).ok).toBe(true);
    const read=await command('read',{includeImage:true});
    expect(read.ok,read.error).toBe(true);
    if(mode==='sin permiso')chrome.permissions.contains=vi.fn(async spec=>!spec.permissions?.includes('debugger')) as typeof chrome.permissions.contains;
    if(automatic) {
      const started=await command('start',{fingerprint,proposalId:read.value.proposal.id,includeImage:true,nativeKeyboard:true,
        limits:{maxExercises:1,maxMinutes:1,maxAICalls:2}});
      expect(started.ok,started.error).toBe(true);
      const expected=mode==='automático'?{phase:'COMPLETADO',accepted:1}:{phase:'DETENIDO',accepted:0};
      await vi.waitFor(()=>expect(replies.some(reply=>reply.value?.automation?.phase===expected.phase &&
        reply.value.automation.accepted===expected.accepted)).toBe(true));
      expect(adapterCalls('automationNext')).toHaveLength(0);
    } else {
      const applied=await command('applyTools',{proposalId:read.value.proposal.id});
      expect(applied.ok,applied.error).toBe(mode==='completo');
      if(mode==='sin permiso')expect(applied.error).toMatch(/permiso de depuración/);
      if(mode==='sin clic')expect(applied.error).toMatch(/no confirmó todos sus pasos/);
    }
    const mouse=nativeCommand.mock.calls.filter(call=>call[1]==='Input.dispatchMouseEvent').map(call=>call[2]);
    const expectedEvents=['mouseMoved','mousePressed'];
    const released=mode==='completo'||automatic;
    if(released)expectedEvents.push('mouseReleased');
    const expectsMouse=mode!=='sin permiso' && mode!=='sin clic';
    expect(mouse.map(event=>event.type)).toEqual(expectsMouse?expectedEvents:[]);
    expect(mouse.every(event=>event.x===80 && event.y===45)).toBe(true);
    const targetPhases=adapterCalls('paletteTarget').map(call=>call[1].afterPress);
    expect(targetPhases).toEqual(expectsMouse?(released?[false,false,true]:[false,false]):[]);
    expect(nativeCommand.mock.calls.filter(call=>call[2]?.type==='keyDown').map(call=>call[2].key)).toEqual(mode==='sin permiso'?[]:['2']);
    expect(adapterCalls(submitType)).toHaveLength(mode==='sin permiso'?0:1);
    expect(adapterCalls('automationSubmit')).toHaveLength(0);
  } finally {
    closed?.();
    vi.stubGlobal('__BRIDGE_WEB_ORIGIN__',undefined);
  }
});
it('en producción ni el panel ni una sesión local previa pueden consultar Ollama o arrancar el simulador',async()=>{
  vi.resetModules();vi.stubGlobal('__TEST_LEGACY_EXTENSION__',false);
  await import('../../extension/src/background');
  for(const type of ['demo','google','assist','localAIStatus','automationStart','start']) {
    expect(await send({scope:'ui',type,tabId:7})).toBeUndefined();
  }
  expect(await send({scope:'content',type:'solve',exercise,allowAI:true},content())).toEqual({
    ok:false,error:'Pestaña fuera de los dominios admitidos'
  });
  expect(fetchMock).not.toHaveBeenCalled();
  expect(tabsSend).not.toHaveBeenCalled();
});
it('el clic del icono abre el panel en esa pestaña conservando el gesto y sin capturar o consultar por su cuenta',()=>{
  // Regresión: el modo automático de Chromium no concede activeTab. Las APIs
  // están simuladas; aquí se comprueba la ruta de apertura, no el permiso nativo.
  expect(chrome.sidePanel.setPanelBehavior).toHaveBeenCalledWith({openPanelOnActionClick:false});
  chrome.tabs.captureVisibleTab=vi.fn();
  actionClick({id:7,windowId:1} as chrome.tabs.Tab);
  expect(chrome.sidePanel.open).toHaveBeenCalledWith({tabId:7}); // inmediato, sin esperar un await
  expect(fetchMock).not.toHaveBeenCalled();expect(chrome.tabs.captureVisibleTab).not.toHaveBeenCalled();
  expect(tabsSend).not.toHaveBeenCalled();expect(chrome.permissions.remove).not.toHaveBeenCalled();
});
it('no intenta abrir el panel para una pestaña sin identificador válido',()=>{
  actionClick({windowId:1} as chrome.tabs.Tab);actionClick({id:-1,windowId:1} as chrome.tabs.Tab);
  expect(chrome.sidePanel.open).not.toHaveBeenCalled();
});
it('rechaza mensajes de otra extensión, sitios web y marcos secundarios',async()=>{
  expect(await send({scope:'ui',type:'health'},{id:'foreign',url:ext+'panel.html'})).toBeUndefined();
  expect(await send({scope:'ui',type:'demo'},content())).toBeUndefined();
  expect((await send({scope:'content',type:'load'},{...content(),frameId:2})).ok).toBe(false);
  expect(fetchMock).not.toHaveBeenCalled();
});
it('no transmite sesiones a un content script ni permite que inicie OAuth',async()=>{
  expect((await send({scope:'content',type:'load'},content())).data).toBeUndefined();
  const response=await send({scope:'content',type:'google'},content());
  expect(response.ok).toBe(false);expect(JSON.stringify(response)).not.toContain('not-exposed-to-content');
});
it('rechaza pestañas externas y permisos revocados',async()=>{
  url='https://evil.example/simulator';expect((await send({scope:'ui',type:'attach',tabId:7})).ok).toBe(false);
  url=BACKEND+'/simulator/';permitted=false;expect((await send({scope:'ui',type:'attach',tabId:7})).ok).toBe(false);
});

it('marca solo la pestaña activa de la última ventana enfocada',async()=>{
  const first={id:7,url:ALEKS_ACTIVITY+'/first',title:'Primera',active:true,windowId:1};
  const second={id:8,url:ALEKS_ACTIVITY+'/second',title:'Visible',active:true,windowId:2};
  chrome.tabs.query=vi.fn(async (query:chrome.tabs.QueryInfo)=>(query.active?[second]:[first,second]) as chrome.tabs.Tab[]);
  const result=await send({scope:'ui',type:'tabs'});
  expect(result.data).toMatchObject([{id:7,active:false},{id:8,active:true}]);
  expect(chrome.tabs.query).toHaveBeenCalledWith({active:true,lastFocusedWindow:true});
});
it('registra actividad y límites autorizados antes de arrancar',async()=>{
  const response=await send({scope:'ui',type:'start',tabId:7,activity:'activity',limits});
  expect(response.ok).toBe(true);expect(local['consent:7']).toEqual({origin:BACKEND,activity:'activity',limits});
  expect(tabsSend.mock.calls.at(-1)?.[1].type).toBe('start');
});
it('guarda la ejecución aunque el almacenamiento reordene las propiedades de los mismos límites',async()=>{
  expect((await send({scope:'ui',type:'start',tabId:7,activity:'activity',limits})).ok).toBe(true);
  const consent=local['consent:7'] as {limits:Limits};
  consent.limits=Object.fromEntries(Object.entries(consent.limits).sort(([a],[b])=>a.localeCompare(b))) as Limits;
  expect(JSON.stringify(consent.limits)).not.toBe(JSON.stringify(limits));
  const current=run();
  const response=await send({scope:'content',type:'save',run:current},content());
  expect(response).toEqual({ok:true,data:true});
  expect((await send({scope:'content',type:'load'},content())).data).toEqual(current);
});
it.each([
  {maxExercises:11}, {maxMinutes:11}, {maxAICalls:1}, {preview:true}
])('rechaza un cambio real de límites %j y conserva la ejecución anterior',async(change)=>{
  local['consent:7']={origin:BACKEND,activity:'activity',limits};
  const current=run();local['run:7']=structuredClone(current);
  const response=await send({scope:'content',type:'save',run:{...current,limits:{...limits,...change}}},content());
  expect(response).toEqual({ok:false,error:'Los límites no coinciden con la autorización'});
  expect(local['run:7']).toEqual(current);
});
it('no permite iniciar en ALEKS ni con otra actividad o sin identidad',async()=>{
  url='https://latam.aleks.com/login';expect((await send({scope:'ui',type:'start',tabId:7,activity:'activity',limits})).ok).toBe(false);
  url=BACKEND+'/simulator/';expect((await send({scope:'ui',type:'start',tabId:7,activity:'foreign',limits})).ok).toBe(false);
  delete session.auth;expect((await send({scope:'ui',type:'start',tabId:7,activity:'activity',limits})).ok).toBe(false);
});
it('permite inspeccionar el origen confirmado pero bloquea inicio y transporte al solver real',async()=>{
  url=ALEKS_ACTIVITY+'/exercise-fixture';
  expect((await send({scope:'ui',type:'attach',tabId:7})).ok).toBe(true);
  expect((await send({scope:'ui',type:'start',tabId:7,activity:'activity',limits})).ok).toBe(false);
  expect((await send({scope:'content',type:'solve',exercise,allowAI:false},content())).ok).toBe(false);
  expect(fetchMock).not.toHaveBeenCalled();
  for(const untrusted of ['https://latam-awu.aleks.com.evil.example','http://latam-awu.aleks.com','https://latam-awu.aleks.com:8443'])expect(allowedTab(untrusted)).toBe(false);
  permitted=false;expect((await send({scope:'ui',type:'attach',tabId:7})).ok).toBe(false);
});
it('revoca también el permiso del origen de ejercicios confirmado',async()=>{
  expect((await send({scope:'ui',type:'revoke'})).ok).toBe(true);
  expect(chrome.permissions.remove).toHaveBeenCalledWith({origins:[`${BACKEND}/*`,'https://latam.aleks.com/*',`${ALEKS_ACTIVITY}/*`]});
});
it('solo resuelve ejercicios de la actividad autorizada durante RESOLVIENDO',async()=>{
  local['consent:7']={origin:BACKEND,activity:'activity',limits};local['run:7']={state:'RESOLVIENDO',aiCalls:0};
  fetchMock.mockResolvedValue(Response.json({status:'verified',answer:'2',values:['2'],explanation:'Exacto',provider:'deterministic',proposed_by_ai:false,provider_calls:0}));
  const response=await send({scope:'content',type:'solve',exercise,allowAI:false},content());expect(response.ok).toBe(true);
  const foreign={...exercise,activity_id:'foreign'};
  expect((await send({scope:'content',type:'solve',exercise:foreign,allowAI:false},content())).ok).toBe(false);
  expect((await send({scope:'content',type:'solve',exercise,allowAI:true},content())).ok).toBe(false);
  local['run:7']={state:'INACTIVO',aiCalls:0};expect((await send({scope:'content',type:'solve',exercise,allowAI:false},content())).ok).toBe(false);
  expect(fetchMock).toHaveBeenCalledTimes(1);
});
it('cerrar sesión detiene las pestañas y elimina el token local',async()=>{
  local['run:7']={started:Date.now()};
  const response=await send({scope:'ui',type:'logout'});expect(response.ok).toBe(true);expect(session.auth).toBeUndefined();
  expect(tabsSend).toHaveBeenCalledWith(7,{scope:'adapter',type:'stop'});
});
it('el backend que falla no crea una identidad de demostración ficticia',async()=>{
  delete session.auth;fetchMock.mockResolvedValue(Response.json({detail:'Sin conexión'},{status:503}));
  expect((await send({scope:'ui',type:'demo'})).ok).toBe(false);expect(session.auth).toBeUndefined();
});

const assistContext={fingerprint:'b'.repeat(64),statement:'4 nadadores, dos premios distintos.',fields:[{key:'answer',label:'Respuesta'}],diagram_required:false,can_fill_integer:true};
const assistResult={fingerprint:assistContext.fingerprint,model:'local-test',provider:'ollama',provider_calls:1,verified:false,verification:'none',
  proposal:{status:'proposed',answers:[{field_key:'answer',value:'12',unit:''}],explanation:'4 × 3',missing_information:[]}};
it('acepta la fracción comprobada de dos cajas y mantiene sus capacidades fuera del backend',async()=>{
  prepareAssist({...assistResult,provider:'deterministic',provider_calls:0,verified:true,verification:'independent_boxes',
    proposal:{...assistResult.proposal,answers:[{field_key:'answer',value:'1/5',unit:''}]}});
  tabsSend.mockImplementation(async(_id:number,message:Record<string,unknown>)=>({ok:true,data:message.type==='assistContext'?{...assistContext,can_fill_fraction:true}:{written:true}}));
  const response=await send({scope:'ui',type:'assist',tabId:7,includeImage:false});
  expect(response.ok).toBe(true);expect(response.data.result.verification).toBe('independent_boxes');
  expect(JSON.parse(fetchMock.mock.calls[0][1].body).context).not.toHaveProperty('can_fill_fraction');
  const filled=await send({scope:'ui',type:'assistFill',tabId:7,proposalId:response.data.id});
  expect(filled.ok).toBe(true);
  expect(tabsSend.mock.calls.at(-1)?.[1]).toMatchObject({type:'assistFill',value:'1/5'});
});
it('introduce 15/64 desde la propuesta nueva sin marcar al modelo como verificado',async()=>{
  prepareAssist({...assistResult,proposal:{...assistResult.proposal,answers:[{field_key:'answer',value:'15/64',unit:''}]}});
  tabsSend.mockImplementation(async(_id:number,message:Record<string,unknown>)=>({ok:true,data:message.type==='assistContext'?{...assistContext,can_fill_fraction:true}:{written:true}}));
  const response=await send({scope:'ui',type:'assist',tabId:7,includeImage:false});
  expect(response.ok).toBe(true);expect(response.data.result.verified).toBe(false);
  expect((await send({scope:'ui',type:'assistFill',tabId:7,proposalId:response.data.id})).ok).toBe(true);
  expect(tabsSend.mock.calls.at(-1)?.[1]).toMatchObject({type:'assistFill',value:'15/64'});
});

it('transporta la unidad predefinida en la etiqueta y escribe solo el número',async()=>{
  prepareAssist({...assistResult,proposal:{...assistResult.proposal,answers:[{field_key:'answer',value:'7',unit:'horas'}]}});
  tabsSend.mockImplementation(async(_id:number,message:Record<string,unknown>)=>({ok:true,data:message.type==='assistContext'?
    {...assistContext,fixed_unit:'h',fields:[{key:'answer',label:'Respuesta (unidad predefinida: hora(s))'}]}:{written:true}}));
  const response=await send({scope:'ui',type:'assist',tabId:7,includeImage:false});
  expect(response.ok).toBe(true);
  const sent=JSON.parse(fetchMock.mock.calls[0][1].body).context;
  expect(sent).not.toHaveProperty('fixed_unit');expect(sent.fields[0].label).toContain('hora(s)');
  expect((await send({scope:'ui',type:'assistFill',tabId:7,proposalId:response.data.id})).ok).toBe(true);
  expect(tabsSend.mock.calls.at(-1)?.[1]).toMatchObject({type:'assistFill',value:'7'});
});
it('explica el valor o unidad incompatible antes de pedir escritura al adaptador',async()=>{
  prepareAssist({...assistResult,proposal:{...assistResult.proposal,answers:[{field_key:'answer',value:'15/64',unit:'mm'}]}});
  const response=await send({scope:'ui',type:'assist',tabId:7,includeImage:false}),calls=tabsSend.mock.calls.length;
  const blocked=await send({scope:'ui',type:'assistFill',tabId:7,proposalId:response.data.id});
  expect(blocked.ok).toBe(false);expect(blocked.error).toContain('La respuesta incluye la unidad "mm"');
  expect(tabsSend).toHaveBeenCalledTimes(calls);
});
function prepareAssist(result=assistResult) {
  url=ALEKS_ACTIVITY+'/exercise-fixture';
  tabsSend.mockResolvedValue({ok:true,data:assistContext});
  fetchMock.mockImplementation(async(destination:string,request:RequestInit)=>{
    if(destination===BACKEND+'/assist/jobs')return Response.json({id:'00000000-0000-4000-8000-000000000002'});
    if(request.method==='DELETE')return Response.json({ok:true});
    return Response.json({status:'completed',result});
  });
}
it('consulta IA local solo desde el panel y conserva la propuesta fuera del almacenamiento',async()=>{
  prepareAssist();
  const result=await send({scope:'ui',type:'assist',tabId:7,includeImage:false});
  expect(result.ok).toBe(true);expect(result.data.result.verified).toBe(false);
  const [destination,request]=fetchMock.mock.calls[0];
  expect(destination).toBe(BACKEND+'/assist/jobs');expect(JSON.parse(request.body)).toEqual({context:assistContext});
  expect(request.credentials).toBe('omit');expect(JSON.stringify(local)).not.toContain('nadadores');
  expect((await send({scope:'content',type:'assist',tabId:7,includeImage:false},content())).ok).toBe(false);
});
it('introduce solo el entero aprobado en esa propuesta y la consume una vez',async()=>{
  prepareAssist();
  const proposal=(await send({scope:'ui',type:'assist',tabId:7,includeImage:false})).data;
  tabsSend.mockResolvedValue({ok:true,data:{written:true,display:'12',submitted:false}});
  expect((await send({scope:'ui',type:'assistFill',tabId:7,proposalId:proposal.id})).ok).toBe(true);
  expect(tabsSend.mock.calls.at(-1)).toEqual([7,{scope:'adapter',type:'assistFill',fingerprint:assistContext.fingerprint,value:'12'}]);
  expect((await send({scope:'ui',type:'assistFill',tabId:7,proposalId:proposal.id})).ok).toBe(false);
});
it('descarta propuestas si el contexto cambia durante el modelo',async()=>{
  prepareAssist();
  tabsSend.mockResolvedValueOnce({ok:true,data:assistContext}).mockResolvedValueOnce({ok:true,data:{...assistContext,fingerprint:'c'.repeat(64)}});
  const result=await send({scope:'ui',type:'assist',tabId:7,includeImage:false});
  expect(result.ok).toBe(false);expect(result.error).toContain('cambió');
});
it.each([{value:'alert(1)',unit:''},{value:'1/2',unit:''},{value:'12',unit:'mm'}])('no ejecuta ni introduce una propuesta fuera del entero sin unidad %j',async answer=>{
  prepareAssist({...assistResult,proposal:{...assistResult.proposal,answers:[{field_key:'answer',...answer}]}});
  const proposal=(await send({scope:'ui',type:'assist',tabId:7,includeImage:false})).data;
  const calls=tabsSend.mock.calls.length;
  expect((await send({scope:'ui',type:'assistFill',tabId:7,proposalId:proposal.id})).ok).toBe(false);
  expect(tabsSend).toHaveBeenCalledTimes(calls);
});
it('solo captura por elección explícita la pestaña activa; la propuesta con imagen es manual',async()=>{
  prepareAssist();
  const capture=vi.fn(async()=> 'data:image/jpeg;base64,/9j//9k=');chrome.tabs.captureVisibleTab=capture;
  const proposal=(await send({scope:'ui',type:'assist',tabId:7,includeImage:true})).data;
  expect(capture).toHaveBeenCalledTimes(1);expect(proposal.context.can_fill_integer).toBe(false);
  expect(proposal.context.fill_blockers).toEqual(['image_based_proposal']);
  expect(JSON.parse(fetchMock.mock.calls[0][1].body).image).toBe('data:image/jpeg;base64,/9j//9k=');
  expect((await send({scope:'ui',type:'assistFill',tabId:7,proposalId:proposal.id})).ok).toBe(false);
});
it('la comprobación exacta basada en texto no se bloquea por adjuntar una captura',async()=>{
  prepareAssist({...assistResult,model:'',provider:'deterministic',provider_calls:0,verified:true,verification:'ordered_prizes'});
  chrome.tabs.captureVisibleTab=vi.fn(async()=> 'data:image/jpeg;base64,/9j//9k=');
  const response=await send({scope:'ui',type:'assist',tabId:7,includeImage:true});
  expect(response.ok).toBe(true);expect(response.data.context).toMatchObject({can_fill_integer:true,fill_blockers:[]});
  tabsSend.mockResolvedValue({ok:true,data:{written:true,display:'12',submitted:false}});
  expect((await send({scope:'ui',type:'assistFill',tabId:7,proposalId:response.data.id})).ok).toBe(true);
});
it('explica el bloqueo del editor sin enviar diagnósticos locales al modelo ni escribir aunque el cálculo sea exacto',async()=>{
  prepareAssist({...assistResult,model:'',provider:'deterministic',provider_calls:0,verified:true,verification:'ordered_prizes'});
  tabsSend.mockResolvedValue({ok:true,data:{...assistContext,can_fill_integer:false,fill_blockers:['editor_disabled']}});
  const response=await send({scope:'ui',type:'assist',tabId:7,includeImage:false});
  expect(response.ok).toBe(true);
  expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({context:{...assistContext,can_fill_integer:false}});
  const calls=tabsSend.mock.calls.length;
  expect(await send({scope:'ui',type:'assistFill',tabId:7,proposalId:response.data.id})).toEqual({ok:false,error:'El recuadro está deshabilitado o es de solo lectura.'});
  expect(tabsSend).toHaveBeenCalledTimes(calls);
});
it('no captura otra pestaña ni consulta sin identidad',async()=>{
  prepareAssist();const capture=vi.fn();chrome.tabs.captureVisibleTab=capture;
  chrome.tabs.query=vi.fn(async()=>[{id:99,url}] as chrome.tabs.Tab[]);
  expect((await send({scope:'ui',type:'assist',tabId:7,includeImage:true})).ok).toBe(false);
  expect(capture).not.toHaveBeenCalled();expect(fetchMock).not.toHaveBeenCalled();
  delete session.auth;expect((await send({scope:'ui',type:'assist',tabId:7,includeImage:false})).ok).toBe(false);
});
it('explica el permiso activeTab ausente, no llama al modelo y permite volver a consultar adjuntando una imagen',async()=>{
  prepareAssist();
  const capture=vi.fn(async()=>{throw Error("Either the '<all_urls>' or 'activeTab' permission is required.");});
  chrome.tabs.captureVisibleTab=capture;
  const rejected=await send({scope:'ui',type:'assist',tabId:7,includeImage:true});
  expect(rejected.ok).toBe(false);expect(rejected.error).toContain('pulsa el icono del asistente');
  expect(rejected.error).toContain('Adjuntar imagen del ejercicio');expect(fetchMock).not.toHaveBeenCalled();
  const image='data:image/jpeg;base64,/9j//9k=';
  const retried=await send({scope:'ui',type:'assist',tabId:7,includeImage:false,image});
  expect(retried.ok).toBe(true);expect(capture).toHaveBeenCalledTimes(1);
  expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({context:assistContext,image});
  expect(tabsSend).toHaveBeenCalledWith(7,{scope:'adapter',type:'assistContext',allowImage:true});
  expect(retried.data.context).toMatchObject({can_fill_integer:false,fill_blockers:['image_based_proposal']});
});
it.each([false,true])('no consulta sin dibujo requerido por detección o por el usuario; indicado manualmente: %s',async manual=>{
  prepareAssist();
  if(!manual)tabsSend.mockResolvedValue({ok:true,data:{...assistContext,diagram_required:true,can_fill_integer:false,fill_blockers:['diagram_required']}});
  const response=await send({scope:'ui',type:'assist',tabId:7,includeImage:false,needsImage:manual});
  expect(response.ok).toBe(false);expect(response.error).toContain('necesita el dibujo');expect(fetchMock).not.toHaveBeenCalled();
});
it('la indicación manual de dibujo llega al backend con imagen y conserva el bloqueo de escritura',async()=>{
  prepareAssist();const image='data:image/jpeg;base64,/9j//9k=';
  const response=await send({scope:'ui',type:'assist',tabId:7,includeImage:false,needsImage:true,image});
  expect(response.ok).toBe(true);
  expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({context:{...assistContext,diagram_required:true,can_fill_integer:false},image});
  expect(response.data.context.fill_blockers).toContain('diagram_required');
});
it.each([
  {image:'https://private.invalid/image'},
  {image:'data:image/jpeg;base64,'+'a'.repeat(1_333_360)},
  {image:'data:image/jpeg;base64,/9j//9k=',includeImage:true}
])('rechaza imagen remota, excesiva o fuentes simultáneas sin capturar ni llamar al backend',async change=>{
  prepareAssist();chrome.tabs.captureVisibleTab=vi.fn();
  expect((await send({scope:'ui',type:'assist',tabId:7,includeImage:false,...change})).ok).toBe(false);
  expect(fetchMock).not.toHaveBeenCalled();expect(chrome.tabs.captureVisibleTab).not.toHaveBeenCalled();
});
it('cerrar sesión detiene una escritura asistida aunque no exista una ejecución automática',async()=>{
  prepareAssist();
  const proposal=(await send({scope:'ui',type:'assist',tabId:7,includeImage:false})).data;
  let notifyStarted:()=>void=()=>{},finish:(value:unknown)=>void=()=>{};
  const started=new Promise<void>(resolve=>{notifyStarted=resolve;});
  tabsSend.mockImplementation(async(_id:number,message:Record<string,unknown>)=>{
    if(message.type==='assistFill')return new Promise(resolve=>{finish=resolve;notifyStarted();});
    if(message.type==='writerVersion')return {ok:true,data:WRITER_VERSION};
    if(message.type==='stop'){finish({ok:false,error:'Cancelado'});return {ok:true,data:true};}
    throw Error('Operación inesperada');
  });
  const writing=send({scope:'ui',type:'assistFill',tabId:7,proposalId:proposal.id});
  await started;fetchMock.mockResolvedValue(Response.json({ok:true}));
  expect((await send({scope:'ui',type:'logout'})).ok).toBe(true);
  expect((await writing).ok).toBe(false);
  expect(tabsSend).toHaveBeenCalledWith(7,{scope:'adapter',type:'stop'});expect(session.auth).toBeUndefined();
});
it('consulta una tarea lenta sin repetir la petición de inferencia',async()=>{
  prepareAssist();const original=fetchMock.getMockImplementation()!;let polls=0;
  fetchMock.mockImplementation(async(destination:string,request:RequestInit)=>{
    if(request.method==='GET' && destination.includes('/assist/jobs/')) {
      polls++;if(polls===1)return Response.json({status:'pending'});
    }
    return original(destination,request);
  });
  expect((await send({scope:'ui',type:'assist',tabId:7,includeImage:false})).ok).toBe(true);
  expect(polls).toBe(2);
  expect(fetchMock.mock.calls.filter(([destination])=>destination===BACKEND+'/assist/jobs')).toHaveLength(1);
  expect(fetchMock.mock.calls.at(-1)?.[1].method).toBe('DELETE');
});
it('permite cancelar una consulta pendiente y no conserva una propuesta tardía',async()=>{
  prepareAssist();const original=fetchMock.getMockImplementation()!;let notify:()=>void=()=>{};
  const polled=new Promise<void>(resolve=>{notify=resolve;});
  fetchMock.mockImplementation(async(destination:string,request:RequestInit)=>{
    if(request.method==='GET' && destination.includes('/assist/jobs/')){notify();return Response.json({status:'pending'});}
    return original(destination,request);
  });
  const pending=send({scope:'ui',type:'assist',tabId:7,includeImage:false});
  await polled;
  expect((await send({scope:'ui',type:'cancelAssist',tabId:7})).ok).toBe(true);
  const result=await pending;expect(result.ok).toBe(false);expect(result.error).toContain('cancelada');
  expect(tabsSend).toHaveBeenCalledWith(7,{scope:'adapter',type:'stop'});
});
it('acepta un resultado del comprobador exacto y conserva su procedencia',async()=>{
  prepareAssist({...assistResult,model:'',provider:'deterministic',provider_calls:0,verified:true,verification:'ordered_prizes'});
  const response=await send({scope:'ui',type:'assist',tabId:7,includeImage:false});
  expect(response.ok).toBe(true);expect(response.data.result).toMatchObject({verified:true,provider:'deterministic',verification:'ordered_prizes'});
});
it('rechaza una supuesta verificación del modelo sin comprobador y un falso contexto faltante',async()=>{
  prepareAssist({...assistResult,verified:true});
  expect((await send({scope:'ui',type:'assist',tabId:7,includeImage:false})).ok).toBe(false);
  prepareAssist({...assistResult,proposal:{...assistResult.proposal,status:'needs_context',answers:[]}});
  expect((await send({scope:'ui',type:'assist',tabId:7,includeImage:false})).ok).toBe(false);
});
it('admite dos pasadas de revisión local con imagen sin atribuir verificación ni habilitar escritura',async()=>{
  prepareAssist({...assistResult,provider_calls:2});
  const response=await send({scope:'ui',type:'assist',tabId:7,includeImage:false,image:'data:image/jpeg;base64,/9j//9k='});
  expect(response.ok).toBe(true);expect(response.data.result).toMatchObject({provider_calls:2,verified:false,verification:'none'});
  expect(response.data.context.can_fill_integer).toBe(false);
  expect((await send({scope:'ui',type:'assistFill',tabId:7,proposalId:response.data.id})).ok).toBe(false);
});
it('rechaza revisiones ilimitadas o una segunda pasada que se atribuya verificación matemática',async()=>{
  prepareAssist({...assistResult,provider_calls:3});
  expect((await send({scope:'ui',type:'assist',tabId:7,includeImage:false})).ok).toBe(false);
  prepareAssist({...assistResult,provider_calls:2,verified:true});
  expect((await send({scope:'ui',type:'assist',tabId:7,includeImage:false})).ok).toBe(false);
});

const automationLimits={maxExercises:2,maxMinutes:5,maxAICalls:10};
function prepareAutomation() {
  url=ALEKS_ACTIVITY+'/exercise-fixture';
  const state={index:0,submission:{status:'accepted'},contextChange:{} as Record<string,unknown>};
  const context=()=>({...assistContext,fingerprint:(state.index?'c':'b').repeat(64),...state.contextChange});
  tabsSend.mockImplementation(async(_id:number,message:Record<string,unknown>)=>{
    if(message.type==='assistContext')return {ok:true,data:context()};
    if(message.type==='status')return {ok:true,data:{detection:{origin:ALEKS_ACTIVITY}}};
    if(message.type==='automationSubmit')return {ok:true,data:state.submission};
    if(message.type==='automationNext'){state.index++;return {ok:true,data:true};}
    if(message.type==='writerVersion' || message.type==='automationReset' || message.type==='stop')return {ok:true,data:true};
    throw Error(`Comando inesperado: ${message.type}`);
  });
  fetchMock.mockImplementation(async(destination:string,request:RequestInit)=>{
    if(destination===BACKEND+'/assist/jobs')return Response.json({id:'00000000-0000-4000-8000-000000000002'});
    if(request.method==='DELETE')return Response.json({ok:true});
    return Response.json({status:'completed',result:{...assistResult,fingerprint:context().fingerprint}});
  });
  return state;
}
const automationStart=(extra:Record<string,unknown>={})=>send({scope:'ui',type:'automationStart',tabId:7,limits:automationLimits,...extra});
const automationStep=(runId:string,extra:Record<string,unknown>={})=>send({scope:'ui',type:'automationStep',tabId:7,runId,...extra});
const automationStop=()=>send({scope:'ui',type:'automationStop',tabId:7});
const adapterCalls=(type:string)=>tabsSend.mock.calls.filter(([,message])=>message.type===type);

it('recorre dos ejercicios y avanza solamente tras la confirmación de la primera entrega',async()=>{
  prepareAutomation();
  const started=await automationStart();expect(started.ok).toBe(true);
  const runId=started.data.id;
  expect(adapterCalls('automationSubmit')).toHaveLength(0);
  expect((await automationStep(runId)).data).toMatchObject({phase:'LISTO',accepted:0});
  const submitted=await automationStep(runId,{value:'999',fingerprint:'f'.repeat(64)});
  expect(submitted.data).toMatchObject({phase:'CORRECTA',accepted:1});
  expect(adapterCalls('automationSubmit')[0]).toEqual([7,expect.objectContaining({scope:'adapter',type:'automationSubmit',fingerprint:assistContext.fingerprint,value:'12'})]);
  expect(adapterCalls('automationNext')).toHaveLength(0);
  await automationStep(runId);
  expect(adapterCalls('automationNext')).toHaveLength(1);
  await automationStep(runId);
  const finished=await automationStep(runId);
  expect(finished.data).toMatchObject({phase:'COMPLETADO',active:false,accepted:2});
  await automationStep(runId);
  expect(adapterCalls('automationSubmit')).toHaveLength(2);
  expect(adapterCalls('automationNext')).toHaveLength(1);
  expect(JSON.stringify(session)).not.toContain('nadadores');
  expect(session['aleksAutomation:7']).not.toHaveProperty('answer');
});

it('usa una propuesta vigente sin volver a consultar y no acepta respuestas inyectadas por UI',async()=>{
  prepareAutomation();
  const proposal=(await send({scope:'ui',type:'assist',tabId:7,includeImage:false})).data;
  const queries=fetchMock.mock.calls.length;
  const started=await automationStart({proposalId:proposal.id,limits:{...automationLimits,maxExercises:1},answer:'999'});
  expect(started.ok).toBe(true);
  expect((await automationStep(started.data.id)).data).toMatchObject({active:false,accepted:1});
  expect(adapterCalls('automationSubmit')[0][1].value).toBe('12');
  expect(fetchMock).toHaveBeenCalledTimes(queries);
  expect((await automationStart({proposalId:proposal.id})).ok).toBe(false);
});

it('impide consultar o escribir manualmente durante un recorrido y rechaza mensajes de contenido',async()=>{
  prepareAutomation();const started=await automationStart();
  for(const type of ['assist','assistFill','start']) {
    const reply=await send({scope:'ui',type,tabId:7,includeImage:false,proposalId:'inventada',automated:true});
    expect(reply.ok).toBe(false);expect(reply.error).toContain('Detén el recorrido');
  }
  expect((await send({scope:'content',type:'automationStart',tabId:7,limits:automationLimits},content())).ok).toBe(false);
  expect((await automationStep('otro-recorrido')).ok).toBe(false);
  expect(adapterCalls('automationSubmit')).toHaveLength(0);
  expect((await automationStop()).data).toMatchObject({active:false});
  expect((await automationStep(started.data.id)).data).toMatchObject({active:false});
});

it.each(['rejected','unknown'])('detiene una entrega %s sin avanzar ni volver a enviarla',async status=>{
  const state=prepareAutomation();state.submission={status};
  const started=await automationStart();await automationStep(started.data.id);
  expect((await automationStep(started.data.id)).data).toMatchObject({active:false,accepted:0});
  await automationStep(started.data.id);
  expect(adapterCalls('automationSubmit')).toHaveLength(1);expect(adapterCalls('automationNext')).toHaveLength(0);
});

it('detiene el recorrido si el adaptador no confirma la entrega',async()=>{
  prepareAutomation();const original=tabsSend.getMockImplementation()!;
  tabsSend.mockImplementation(async(id:number,message:Record<string,unknown>)=>message.type==='automationSubmit'?{ok:false,error:'ALEKS no confirmó la respuesta'}:original(id,message));
  const started=await automationStart();await automationStep(started.data.id);
  const failed=await automationStep(started.data.id);
  expect(failed.data).toMatchObject({active:false,accepted:0});expect(failed.data.message).toContain('no confirmó');
  expect(adapterCalls('automationNext')).toHaveLength(0);
});

it('cancelar durante una entrega impide que una confirmación tardía reactive el recorrido',async()=>{
  prepareAutomation();const original=tabsSend.getMockImplementation()!;
  let notify:()=>void=()=>{},finish:(value:unknown)=>void=()=>{};
  const pending=new Promise<void>(resolve=>{notify=resolve;});
  tabsSend.mockImplementation(async(id:number,message:Record<string,unknown>)=>{
    if(message.type==='automationSubmit')return new Promise(resolve=>{finish=resolve;notify();});
    return original(id,message);
  });
  const started=await automationStart();await automationStep(started.data.id);
  const submitting=automationStep(started.data.id);await pending;
  expect((await automationStop()).data.active).toBe(false);
  finish({ok:true,data:{status:'accepted'}});
  expect((await submitting).data.active).toBe(false);
  await automationStep(started.data.id);
  expect(adapterCalls('automationNext')).toHaveLength(0);
  expect(adapterCalls('stop').length).toBeGreaterThan(0);
});

it('rechaza un inicio sin sesión, permiso o con editor no compatible',async()=>{
  const state=prepareAutomation();
  delete session.auth;expect((await automationStart()).ok).toBe(false);
  session.auth={token:'not-exposed-to-content',mode:'demo'};permitted=false;
  expect((await automationStart()).ok).toBe(false);permitted=true;
  state.contextChange={can_fill_integer:false,fill_blockers:['multiple_editors']};
  expect((await automationStart()).ok).toBe(false);
  expect(adapterCalls('automationReset')).toHaveLength(0);expect(fetchMock).not.toHaveBeenCalled();
});

it('rechaza dos inicios concurrentes en la misma pestaña',async()=>{
  prepareAutomation();const original=tabsSend.getMockImplementation()!;
  let notify:()=>void=()=>{},resume:()=>void=()=>{};
  const entered=new Promise<void>(resolve=>{notify=resolve;}),waiting=new Promise<void>(resolve=>{resume=resolve;});
  tabsSend.mockImplementation(async(id:number,message:Record<string,unknown>)=>{
    if(message.type==='assistContext'){notify();await waiting;}
    return original(id,message);
  });
  const pending=automationStart();await entered;
  expect((await automationStart()).ok).toBe(false);
  resume();expect((await pending).ok).toBe(true);
  await automationStop();expect(adapterCalls('automationReset')).toHaveLength(1);
});

it('tras reiniciar el worker convierte un envío pendiente guardado en detenido sin reenviarlo',async()=>{
  prepareAutomation();
  session['aleksAutomation:7']={id:'previous-run',phase:'ENVIANDO',active:true,busy:true,accepted:2,aiCalls:3,started:Date.now(),limits:automationLimits,message:'Esperando Correcta'};
  const response=await send({scope:'ui',type:'status',tabId:7});
  expect(response.data.automation).toMatchObject({phase:'DETENIDO',active:false,busy:false,accepted:2});
  expect(response.data.automation.message).toContain('reinició');
  expect(adapterCalls('stop')).toHaveLength(1);expect(adapterCalls('automationSubmit')).toHaveLength(0);
  expect((await automationStep('previous-run')).ok).toBe(false);
  expect(fetchMock).not.toHaveBeenCalled();
});

it('cambio de URL tras resolver detiene el recorrido antes de escribir',async()=>{
  prepareAutomation();const started=await automationStart();await automationStep(started.data.id);
  url=ALEKS_ACTIVITY+'/different-activity';
  const response=await automationStep(started.data.id);
  expect(response.data).toMatchObject({active:false,accepted:0});
  expect(adapterCalls('automationSubmit')).toHaveLength(0);
});

it('detener durante el inicio pendiente impide que se cree después un recorrido activo',async()=>{
  prepareAutomation();const original=tabsSend.getMockImplementation()!;
  let notify:()=>void=()=>{},resume:()=>void=()=>{};
  const entered=new Promise<void>(resolve=>{notify=resolve;}),waiting=new Promise<void>(resolve=>{resume=resolve;});
  tabsSend.mockImplementation(async(id:number,message:Record<string,unknown>)=>{
    if(message.type==='assistContext'){notify();await waiting;}
    return original(id,message);
  });
  const pending=automationStart();await entered;
  await automationStop();resume();
  const started=await pending;
  expect(started.ok).toBe(false);
  expect(adapterCalls('automationReset')).toHaveLength(0);
  const current=await send({scope:'ui',type:'status',tabId:7});
  expect(current.data.automation?.active).not.toBe(true);
});

it('cerrar sesión después de resolver detiene el recorrido antes de entregar',async()=>{
  prepareAutomation();const started=await automationStart();await automationStep(started.data.id);
  delete session.auth;
  const response=await automationStep(started.data.id);
  expect(response.data).toMatchObject({active:false,accepted:0});
  expect(adapterCalls('automationSubmit')).toHaveLength(0);
});

it('Detener sigue disponible si la pestaña salió de ALEKS o perdió el permiso',async()=>{
  prepareAutomation();await automationStart();
  url='https://example.org/';permitted=false;
  const stopped=await automationStop();
  expect(stopped).toMatchObject({ok:true,data:{active:false,phase:'DETENIDO'}});
  expect(adapterCalls('stop')).toHaveLength(1);
  expect(adapterCalls('automationSubmit')).toHaveLength(0);
});

async function nativeProposal() {
  prepareAssist();
  expect((await send({scope:'ui',type:'nativeKeyboard',tabId:7,enabled:true})).ok).toBe(true);
  return (await send({scope:'ui',type:'assist',tabId:7,includeImage:false})).data;
}

it('un inicio inválido conserva Correcta y la continuación avanza en el mismo recorrido sin reenviar',async()=>{
  const state=prepareAutomation();
  const started=await automationStart({limits:{...automationLimits,maxExercises:1}}),runId=started.data.id;
  await automationStep(runId);await automationStep(runId);
  const completed=(await send({scope:'ui',type:'status',tabId:7})).data.automation;
  expect(completed).toMatchObject({phase:'COMPLETADO',canContinue:true,accepted:1});
  expect((await automationStart({limits:{...automationLimits,maxExercises:0}})).ok).toBe(false);
  state.contextChange={can_fill_integer:false,fill_blockers:['editor_not_empty','result_present']};
  const wrongStart=await automationStart();
  expect(wrongStart.ok).toBe(false);expect(wrongStart.error).toContain('Continuar desde la respuesta correcta');
  expect((await send({scope:'ui',type:'status',tabId:7})).data.automation).toEqual(completed);
  expect(adapterCalls('stop')).toHaveLength(0);expect(adapterCalls('automationReset')).toHaveLength(1);
  const continueMessage={scope:'ui',type:'automationContinue',tabId:7,runId,limits:automationLimits};
  expect((await send({...continueMessage,limits:{...automationLimits,maxExercises:1}})).ok).toBe(false);
  expect((await send(continueMessage)).data).toMatchObject({id:runId,phase:'CORRECTA',accepted:1,active:true});
  expect(adapterCalls('automationNext')).toHaveLength(0);expect(adapterCalls('automationSubmit')).toHaveLength(1);
  state.contextChange={};
  await automationStep(runId);await automationStep(runId);await automationStep(runId);
  expect(adapterCalls('automationReset')).toHaveLength(1);expect(adapterCalls('automationNext')).toHaveLength(1);
  expect(adapterCalls('automationSubmit')).toHaveLength(2);
  expect((await send({scope:'ui',type:'status',tabId:7})).data.automation).toMatchObject({phase:'COMPLETADO',accepted:2,canContinue:true});
});

it('no permite continuar desde contenido, otro runId, sin sesión o después de Detener',async()=>{
  prepareAutomation();const started=await automationStart({limits:{...automationLimits,maxExercises:1}});
  await automationStep(started.data.id);await automationStep(started.data.id);
  const message={scope:'ui',type:'automationContinue',tabId:7,runId:started.data.id,limits:automationLimits};
  expect((await send({...message,scope:'content'},content())).ok).toBe(false);
  expect((await send({...message,runId:'foreign'})).ok).toBe(false);
  delete session.auth;expect((await send(message)).ok).toBe(false);
  session.auth={token:'not-exposed-to-content',mode:'demo'};
  await automationStop();expect((await send(message)).ok).toBe(false);
  expect(adapterCalls('automationNext')).toHaveLength(0);expect(adapterCalls('automationSubmit')).toHaveLength(1);
});

it('un contador persistido tras reiniciar no recupera la evidencia para continuar',async()=>{
  prepareAutomation();
  session['aleksAutomation:7']={id:'prior-run',phase:'COMPLETADO',active:false,busy:false,canContinue:true,
    accepted:1,aiCalls:0,started:Date.now(),limits:automationLimits,message:'Correcta'};
  const status=(await send({scope:'ui',type:'status',tabId:7})).data.automation;
  expect(status).toMatchObject({phase:'COMPLETADO',accepted:1,active:false,canContinue:false});
  expect(status.message).toContain('Pulsa Siguiente');
  expect((await send({scope:'ui',type:'automationContinue',tabId:7,runId:'prior-run',limits:automationLimits})).ok).toBe(false);
  expect(adapterCalls('automationNext')).toHaveLength(0);expect(fetchMock).not.toHaveBeenCalled();
});
const nativeFill=(proposalId:string)=>send({scope:'ui',type:'assistFill',tabId:7,proposalId});

it('el teclado nativo necesita elección del panel y una operación pendiente',async()=>{
  prepareAssist();
  expect((await send({scope:'content',type:'nativeKeyboard',tabId:7,enabled:true},content())).ok).toBe(false);
  expect((await send({scope:'content',type:'nativeType',writeId:'inventado',value:'12'},content())).ok).toBe(false);
  expect((await send({scope:'ui',type:'nativeKeyboard',tabId:7,enabled:true})).ok).toBe(true);
  expect((await send({scope:'content',type:'nativeType',writeId:'inventado',value:'12'},content())).ok).toBe(false);
  expect(nativeAttach).not.toHaveBeenCalled();
});

it('el teclado usa la respuesta guardada por el worker y consume el identificador una vez',async()=>{
  const proposal=await nativeProposal();let writeId='';
  tabsSend.mockImplementation(async(_id:number,message:Record<string,unknown>)=>{
    if(message.type==='assistFill') {
      writeId=String(message.nativeWriteId);
      const response=await send({scope:'content',type:'nativeType',writeId,value:'999',commands:['Runtime.evaluate']},content());
      return response.ok?{ok:true,data:{written:true}}:response;
    }
    return {ok:true,data:true};
  });
  expect((await nativeFill(proposal.id)).ok).toBe(true);
  expect(nativeAttach).toHaveBeenCalledExactlyOnceWith({tabId:7},'1.3');
  expect(nativeCommand.mock.calls.map(call=>call[2].text).filter(Boolean)).toEqual(['1','2']);
  expect(nativeCommand.mock.calls.every(call=>call[1]==='Input.dispatchKeyEvent')).toBe(true);
  expect(nativeDetach).toHaveBeenCalledExactlyOnceWith({tabId:7});
  expect((await send({scope:'content',type:'nativeType',writeId},content())).ok).toBe(false);
  expect(nativeAttach).toHaveBeenCalledTimes(1);
});

it.each(['frame','tab','url','permission','auth','active-tab','focused-window'] as const)('no teclea si cambia la frontera %s',async reason=>{
  const proposal=await nativeProposal();
  tabsSend.mockImplementation(async(_id:number,message:Record<string,unknown>)=>{
    if(message.type!=='assistFill')return {ok:true,data:true};
    const sender=content();
    if(reason==='frame')sender.frameId=1;
    if(reason==='tab')sender.tab={...sender.tab!,id:8};
    if(reason==='url')sender.url=ALEKS_ACTIVITY+'/other-document';
    if(reason==='permission')permitted=false;
    if(reason==='auth')delete session.auth;
    if(reason==='active-tab')nativeActiveTab=8;
    if(reason==='focused-window')nativeFocused=false;
    return send({scope:'content',type:'nativeType',writeId:message.nativeWriteId},sender);
  });
  expect((await nativeFill(proposal.id)).ok).toBe(false);
  expect(nativeCommand).not.toHaveBeenCalled();
});

it.each(['active-tab','focused-window','auth'] as const)('identifica la causa del bloqueo del teclado: %s',async reason=>{
  const proposal=await nativeProposal();
  tabsSend.mockImplementation(async(_id:number,message:Record<string,unknown>)=>{
    if(message.type!=='assistFill')return {ok:true,data:true};
    if(reason==='active-tab')nativeActiveTab=8;
    if(reason==='focused-window')nativeFocused=false;
    if(reason==='auth')delete session.auth;
    return send({scope:'content',type:'nativeType',writeId:message.nativeWriteId},content());
  });
  const response=await nativeFill(proposal.id);
  expect(response.ok).toBe(false);
  expect(response.error).toContain(reason==='active-tab'?'no es la pestaña activa':reason==='focused-window'?'no está en primer plano':'sesión del asistente terminó');
  expect(nativeCommand).not.toHaveBeenCalled();
});

it.each(['active-tab','focused-window'] as const)('el recorrido con teclado comprueba %s antes de gastar IA',async reason=>{
  prepareAutomation();
  await send({scope:'ui',type:'nativeKeyboard',tabId:7,enabled:true});
  if(reason==='active-tab')nativeActiveTab=8;else nativeFocused=false;
  const response=await automationStart();
  expect(response.ok).toBe(false);
  expect(response.error).toContain(reason==='active-tab'?'no es la pestaña activa':'no está en primer plano');
  expect(fetchMock).not.toHaveBeenCalled();expect(adapterCalls('automationReset')).toHaveLength(0);
  expect(nativeAttach).not.toHaveBeenCalled();expect(nativeCommand).not.toHaveBeenCalled();
});

it('continuar sin foco conserva la confirmación y permite volver cuando Chrome está activo',async()=>{
  prepareAutomation();await send({scope:'ui',type:'nativeKeyboard',tabId:7,enabled:true});
  const started=await automationStart({limits:{...automationLimits,maxExercises:1}}),runId=started.data.id;
  await automationStep(runId);await automationStep(runId);
  const completed=(await send({scope:'ui',type:'status',tabId:7})).data.automation,queries=fetchMock.mock.calls.length;
  nativeFocused=false;
  const message={scope:'ui',type:'automationContinue',tabId:7,runId,limits:automationLimits};
  const blocked=await send(message);
  expect(blocked.ok).toBe(false);expect(blocked.error).toContain('no está en primer plano');
  expect((await send({scope:'ui',type:'status',tabId:7})).data.automation).toEqual(completed);
  expect(adapterCalls('automationNext')).toHaveLength(0);expect(fetchMock).toHaveBeenCalledTimes(queries);
  nativeFocused=true;
  expect((await send(message)).data).toMatchObject({phase:'CORRECTA',accepted:1,active:true});
});

it('detener antes de la solicitud de teclado invalida la operación pendiente',async()=>{
  const proposal=await nativeProposal();let release!:()=>void,entered!:()=>void;
  const notified=new Promise<void>(resolve=>{entered=resolve;}),waiting=new Promise<void>(resolve=>{release=resolve;});
  tabsSend.mockImplementation(async(_id:number,message:Record<string,unknown>)=>{
    if(message.type==='assistFill') {entered();await waiting;return send({scope:'content',type:'nativeType',writeId:message.nativeWriteId},content());}
    return {ok:true,data:true};
  });
  const filling=nativeFill(proposal.id);await notified;
  await send({scope:'ui',type:'cancelAssist',tabId:7});release();
  expect((await filling).ok).toBe(false);expect(nativeAttach).not.toHaveBeenCalled();
});

it('detener durante una tecla evita enviar el resto de la respuesta y desconecta',async()=>{
  const proposal=await nativeProposal();let release!:()=>void,entered!:()=>void;
  const notified=new Promise<void>(resolve=>{entered=resolve;});
  nativeCommand.mockImplementation(()=>new Promise<void>(resolve=>{release=resolve;entered();}));
  tabsSend.mockImplementation(async(_id:number,message:Record<string,unknown>)=>message.type==='assistFill'
    ?send({scope:'content',type:'nativeType',writeId:message.nativeWriteId},content()):{ok:true,data:true});
  const filling=nativeFill(proposal.id);await notified;
  await send({scope:'ui',type:'cancelAssist',tabId:7});release();
  expect((await filling).ok).toBe(false);expect(nativeCommand).toHaveBeenCalledTimes(1);expect(nativeDetach).toHaveBeenCalledTimes(1);
});

it.each(['authorized','focus-lost','capability-revoked'] as const)('web → background → teclado conserva autorización y foco: %s',async boundary=>{
  const origin='https://bridge.example.test';
  delete session.auth;url=ALEKS_ACTIVITY+'/exercise-fixture';
  const context={fingerprint:'a'.repeat(64),statement:'Hay cuatro participantes y dos premios.',fields:[{key:'answer',label:'Respuesta'}],diagram_required:false,can_fill_integer:true,fill_blockers:[]};
  let accept!:(port:chrome.runtime.Port)=>void,receive!:(message:unknown)=>void,closed!:()=>void,revoked=false;
  const replies:any[]=[];
  (chrome.runtime as any).onConnectExternal={addListener:(fn:typeof accept)=>{accept=fn;}};
  chrome.windows.update=vi.fn(async()=>({id:1,focused:true})) as any;
  chrome.tabs.update=vi.fn(async()=>({id:7,url,active:true,windowId:1})) as any;
  fetchMock.mockImplementation(async(destination:string,options?:RequestInit)=>{
    if(destination.endsWith('/session'))return revoked?Response.json({detail:'Vinculación revocada'},{status:401}):Response.json({user:{id:'account'}});
    if(options?.method==='DELETE')return new Response(null,{status:204});
    if(options?.method==='POST')return Response.json({id:'00000000-0000-4000-8000-000000000009'});
    return Response.json({status:'completed',result:{fingerprint:context.fingerprint,model:'test',provider:'gemini',provider_calls:1,verified:false,verification:'none',
      proposal:{status:'proposed',answers:[{field_key:'answer',value:'12',unit:''}],explanation:'Prueba simulada',missing_information:[]}}});
  });
  tabsSend.mockImplementation(async(_id:number,message:Record<string,unknown>)=>{
    if(message.type==='assistContext')return {ok:true,data:context};
    if(message.type==='automationSubmit'){
      expect(message.nativeWriteId).toEqual(expect.any(String));
      if(boundary==='focus-lost')nativeFocused=false;
      if(boundary==='capability-revoked')revoked=true;
      const typed=await send({scope:'content',type:'nativeType',writeId:message.nativeWriteId},content());
      return typed.ok?{ok:true,data:{status:'accepted'}}:typed;
    }
    return {ok:true,data:true};
  });
  vi.stubGlobal('__BRIDGE_WEB_ORIGIN__',origin);vi.stubGlobal('__TEST_LEGACY_EXTENSION__',false);vi.resetModules();
  await import('../../extension/src/background');
  const port={name:'aleks-web-bridge-v1',sender:{url:origin+'/app/',origin,frameId:0,documentId:'web-document',tab:{id:99,url:origin+'/app/'}},
    onMessage:{addListener:(fn:typeof receive)=>{receive=fn;}},onDisconnect:{addListener:(fn:typeof closed)=>{closed=fn;}},
    postMessage:(message:any)=>replies.push(message),disconnect:()=>closed()};
  accept(port as any);
  const command=async(name:string,data:Record<string,unknown>={})=>{
    const requestId=crypto.randomUUID();receive({requestId,command:name,...data});
    await vi.waitFor(()=>expect(replies.some(r=>r.requestId===requestId)).toBe(true));
    return replies.find(r=>r.requestId===requestId);
  };
  try {
    expect((await command('connect',{writerVersion:WRITER_VERSION,token:'x'.repeat(43)})).ok).toBe(true);
    expect((await command('bind',{tabId:7})).ok).toBe(true);
    expect((await command('start',{fingerprint:context.fingerprint,limits:{maxExercises:1,maxMinutes:1,maxAICalls:2},nativeKeyboard:true})).ok).toBe(true);
    if(boundary==='authorized'){
      await vi.waitFor(()=>expect(replies.some(r=>r.value?.automation?.phase==='COMPLETADO')).toBe(true));
      expect(nativeCommand.mock.calls.map(call=>call[2].text).filter(Boolean)).toEqual(['1','2']);
      expect(nativeCommand.mock.calls.every(call=>call[1]==='Input.dispatchKeyEvent')).toBe(true);
      expect(nativeDetach).toHaveBeenCalledWith({tabId:7});
    }else{
      await vi.waitFor(()=>expect(adapterCalls('stop').length).toBeGreaterThan(0));
      expect(nativeCommand).not.toHaveBeenCalled();
    }
    expect(chrome.windows.update).toHaveBeenCalledWith(1,{focused:true});
    expect(chrome.tabs.update).toHaveBeenCalledWith(7,{active:true});
    expect(session.auth).toBeUndefined();
  }finally{
    closed?.();
    vi.stubGlobal('__BRIDGE_WEB_ORIGIN__',undefined);
  }
});

it.each(['authorized','no-final-check','foreign-document','focus-lost-before-verify'] as const)(
  'web → background vincula la potencia y su comprobación al documento autorizado: %s',async mode=>{
    const origin='https://bridge.example.test',documentId='aleks-quadratic-document',value='x^2+7x+10';
    delete session.auth;
    url=ALEKS_ACTIVITY+'/quadratic-fixture';
    const context={...assistContext,statement:'Escribir una función cuadrática f cuyos ceros sean −5 y −2.',
      fields:[{key:'answer',label:'Función cuadrática'}],can_fill_integer:false,can_fill_fraction:false,
      can_fill_quadratic:true,power_control:{count:1,visible:1,enabled:1},fill_blockers:[]};
    let accept!:(port:chrome.runtime.Port)=>void,receive!:(message:unknown)=>void,closed!:()=>void;
    const replies:any[]=[];
    (chrome.runtime as any).onConnectExternal={addListener:(fn:typeof accept)=>{accept=fn;}};
    chrome.scripting.executeScript=vi.fn(async()=>[{documentId,frameId:0}]) as any;
    chrome.windows.update=vi.fn(async()=>({id:1,focused:true})) as any;
    chrome.tabs.update=vi.fn(async()=>({id:7,url,active:true,windowId:1})) as any;
    fetchMock.mockImplementation(async(destination:string,options?:RequestInit)=>{
      if(destination.endsWith('/session'))return Response.json({user:{id:'account'}});
      if(options?.method==='DELETE')return new Response(null,{status:204});
      if(options?.method==='POST')return Response.json({id:crypto.randomUUID()});
      return Response.json({status:'completed',result:{fingerprint:context.fingerprint,model:'',provider:'deterministic',
        provider_calls:0,verified:true,verification:'quadratic_zeros',proposal:{status:'proposed',answers:[
          {field_key:'answer',value,unit:''}
        ],explanation:'Función exacta.',missing_information:[]}}});
    });
    tabsSend.mockImplementation(async(_id:number,message:Record<string,unknown>,options?:chrome.tabs.MessageSendOptions)=>{
      if(message.type==='assistContext')return {ok:true,data:context};
      if(message.type==='nativeGuard')expect(options?.documentId).toBe(documentId);
      if(message.type!=='automationSubmitQuadratic')return {ok:true,data:true};
      expect(options?.documentId).toBe(documentId);
      expect(message).toMatchObject({value,fingerprint:context.fingerprint,runId:expect.any(String),nativeWriteId:expect.any(String)});
      const sender={...content(),origin:ALEKS_ACTIVITY,documentId:mode==='foreign-document'?'another-document':documentId};
      if(mode==='authorized')sender.url=ALEKS_ACTIVITY+'/previous-route';
      const check={scope:'content',type:'nativeQuadraticCheck',writeId:message.nativeWriteId};
      expect((await send(check,sender)).ok).toBe(false);
      const typed=await send({...check,type:'nativeType'},sender);
      expect(typed.ok).toBe(mode!=='foreign-document');
      if(mode==='focus-lost-before-verify')nativeFocused=false;
      if(mode!=='no-final-check')expect((await send(check,sender)).ok).toBe(mode==='authorized');
      if(mode==='authorized')expect((await send(check,sender)).ok).toBe(false);
      // Aunque el adaptador informe aceptación, el worker exige su propia comprobación.
      return {ok:true,data:{status:'accepted'}};
    });
    vi.stubGlobal('__BRIDGE_WEB_ORIGIN__',origin);vi.stubGlobal('__TEST_LEGACY_EXTENSION__',false);vi.resetModules();
    await import('../../extension/src/background');
    accept({name:'aleks-web-bridge-v1',sender:{url:origin+'/app/',origin,frameId:0,documentId:'web-document',tab:{id:99,url:origin+'/app/'}},
      onMessage:{addListener:(fn:typeof receive)=>{receive=fn;}},onDisconnect:{addListener:(fn:typeof closed)=>{closed=fn;}},
      postMessage:(message:any)=>replies.push(message),disconnect:()=>closed()} as any);
    async function command(name:string,data:Record<string,unknown>={}) {
      const requestId=crypto.randomUUID();receive({requestId,command:name,...data});
      await vi.waitFor(()=>expect(replies.some(reply=>reply.requestId===requestId)).toBe(true));
      return replies.find(reply=>reply.requestId===requestId);
    }
    try {
      expect((await command('connect',{writerVersion:WRITER_VERSION,token:'x'.repeat(43)})).ok).toBe(true);
      expect((await command('bind',{tabId:7})).ok).toBe(true);
      const preview=await command('preview');
      expect(preview.ok,preview.error).toBe(true);
      const started=await command('start',{fingerprint:context.fingerprint,proposalId:preview.value.proposal.id,nativeKeyboard:true,
        limits:{maxExercises:1,maxMinutes:1,maxAICalls:2}});
      expect(started.ok,started.error).toBe(true);
      const phase=mode==='authorized'?'COMPLETADO':'DETENIDO',accepted=mode==='authorized'?1:0;
      await vi.waitFor(()=>expect(replies.some(reply=>reply.value?.automation?.phase===phase && reply.value.automation.accepted===accepted)).toBe(true));
      expect(adapterCalls('automationSubmitQuadratic')).toHaveLength(1);
      if(mode==='foreign-document')expect(nativeAttach).not.toHaveBeenCalled();
      else {
        expect(nativeCommand.mock.calls.filter(call=>call[2].type==='keyDown').map(call=>call[2].key))
          .toEqual(['x','^','2','ArrowRight','+','7','x','+','1','0']);
        expect(nativeDetach).toHaveBeenCalledExactlyOnceWith({tabId:7});
      }
    } finally {
      closed?.();
      vi.stubGlobal('__BRIDGE_WEB_ORIGIN__',undefined);
    }
  });

it.each(['same-document','automatic','detached-before-verify','focus-lost-before-verify',
  'foreign-document','foreign-origin','changed-url','wrong-step','wrong-nonce','focus-lost','stopped'] as const)(
  'web → background → dibujo vincula los clics al documento principal: %s',async boundary=>{
    const origin='https://bridge.example.test',documentId='aleks-document';
    const automatic=boundary==='automatic' || boundary==='detached-before-verify' || boundary==='focus-lost-before-verify';
    delete session.auth;
    url=ALEKS_ACTIVITY+'/exercise-fixture#current';
    const context={...assistContext,can_fill_integer:false,can_fill_fraction:false,can_draw_parabola:true,fill_blockers:['graph_editor']};
    let accept!:(port:chrome.runtime.Port)=>void,receive!:(message:unknown)=>void,closed!:()=>void,resetRunId:unknown;
    const replies:any[]=[];
    (chrome.runtime as any).onConnectExternal={addListener:(fn:typeof accept)=>{accept=fn;}};
    chrome.scripting.executeScript=vi.fn(async()=>[{documentId,frameId:0}]) as any;
    let detached!:(target:chrome.debugger.Debuggee,reason:string)=>void;
    chrome.debugger.onDetach.addListener=vi.fn(listener=>{detached=listener;});
    chrome.windows.update=vi.fn(async()=>({id:1,focused:true})) as any;
    chrome.tabs.update=vi.fn(async()=>({id:7,url,active:true,windowId:1})) as any;
    fetchMock.mockImplementation(async(destination:string,options?:RequestInit)=>{
      if(destination.endsWith('/session'))return Response.json({user:{id:'account'}});
      if(options?.method==='DELETE')return new Response(null,{status:204});
      if(options?.method==='POST')return Response.json({id:'00000000-0000-4000-8000-000000000009'});
      return Response.json({status:'completed',result:{fingerprint:context.fingerprint,model:'',provider:'deterministic',
        provider_calls:0,verified:true,verification:'parabola_points',proposal:{status:'proposed',answers:[
          {field_key:'answer',value:'(-5, 1), (-7, 5), (-6, 2), (-4, 2), (-3, 5)',unit:''}
        ],explanation:'Parábola exacta.',missing_information:[]}}});
    });
    tabsSend.mockImplementation(async(_id:number,message:Record<string,unknown>,options?:chrome.tabs.MessageSendOptions)=>{
      if(message.type==='assistContext')return {ok:true,data:context};
      if(message.type==='nativeGraphTarget'){
        expect(options?.documentId).toBe(documentId);
        return {ok:true,data:[100,150]};
      }
      if(message.type==='automationReset')resetRunId=message.runId;
      if(message.type!=='drawParabola' && message.type!=='automationSubmitParabola')return {ok:true,data:true};
      expect(options?.documentId).toBe(documentId);
      if(message.type==='automationSubmitParabola'){
        expect(resetRunId).toEqual(expect.any(String));
        expect(message.runId).toBe(resetRunId);
      }
      if(boundary==='focus-lost')nativeFocused=false;
      if(boundary==='stopped')await command('stop');
      const sender={...content(),origin:ALEKS_ACTIVITY,documentId};
      if(boundary==='same-document' || boundary==='automatic')sender.url=ALEKS_ACTIVITY+'/initial-history#previous';
      if(boundary==='foreign-document')sender.documentId='other-document';
      if(boundary==='foreign-origin')sender.origin='https://other.example.test';
      if(boundary==='changed-url')url=ALEKS_ACTIVITY+'/new-activity';
      const verify={scope:'content',type:'nativeGraphCheck',writeId:message.nativeWriteId};
      if(automatic)expect((await send(verify,sender)).ok).toBe(false);
      for(let step=0;step<7;step++){
        const clicked=await send({scope:'content',type:'nativeGraphClick',step:boundary==='wrong-step'?1:step,
          writeId:boundary==='wrong-nonce'?'foreigner':message.nativeWriteId},sender);
        if(!clicked.ok)return clicked;
      }
      if(boundary==='detached-before-verify')detached({tabId:7},'canceled_by_user');
      if(boundary==='focus-lost-before-verify')nativeFocused=false;
      const verified=await send(verify,sender);
      if(!automatic)expect(verified.ok).toBe(false);
      else if(!verified.ok)return verified;
      return {ok:true,data:message.type==='automationSubmitParabola'?{status:'accepted'}:{drawn:true}};
    });
    vi.stubGlobal('__BRIDGE_WEB_ORIGIN__',origin);vi.stubGlobal('__TEST_LEGACY_EXTENSION__',false);vi.resetModules();
    await import('../../extension/src/background');
    accept({name:'aleks-web-bridge-v1',sender:{url:origin+'/app/',origin,frameId:0,documentId:'web-document',tab:{id:99,url:origin+'/app/'}},
      onMessage:{addListener:(fn:typeof receive)=>{receive=fn;}},onDisconnect:{addListener:(fn:typeof closed)=>{closed=fn;}},
      postMessage:(message:any)=>replies.push(message),disconnect:()=>closed()} as any);
    async function command(name:string,data:Record<string,unknown>={}) {
      const requestId=crypto.randomUUID();receive({requestId,command:name,...data});
      await vi.waitFor(()=>expect(replies.some(reply=>reply.requestId===requestId)).toBe(true));
      return replies.find(reply=>reply.requestId===requestId);
    }
    try {
      expect((await command('connect',{writerVersion:WRITER_VERSION,token:'x'.repeat(43)})).ok).toBe(true);
      expect((await command('bind',{tabId:7})).ok).toBe(true);
      const preview=await command('preview');
      expect(preview.ok,preview.error).toBe(true);
      const proposalId=preview.value.proposal.id;
      if(automatic){
        const started=await command('start',{fingerprint:context.fingerprint,proposalId,nativeKeyboard:true,
          limits:{maxExercises:1,maxMinutes:1,maxAICalls:2}});
        expect(started.ok,started.error).toBe(true);
        const expected=boundary==='automatic'?{phase:'COMPLETADO',accepted:1}:{phase:'DETENIDO',accepted:0};
        await vi.waitFor(()=>expect(replies.some(r=>r.value?.automation?.phase===expected.phase && r.value.automation.accepted===expected.accepted)).toBe(true));
        expect(adapterCalls('automationSubmitParabola')).toHaveLength(1);
      }else{
        const drawing=await command('draw',{proposalId});
        expect(drawing.ok,drawing.error).toBe(boundary==='same-document');
      }
      if(boundary==='same-document' || automatic){
        expect(nativeCommand.mock.calls.filter(call=>call[2].type==='mousePressed')).toHaveLength(7);
        expect(nativeCommand.mock.calls.every(call=>call[1]==='Input.dispatchMouseEvent')).toBe(true);
      }else expect(nativeCommand).not.toHaveBeenCalled();
      if(boundary==='detached-before-verify')expect(nativeDetach).not.toHaveBeenCalled();
      else expect(nativeDetach).toHaveBeenCalledExactlyOnceWith({tabId:7});
    }finally{
      closed?.();
      vi.stubGlobal('__BRIDGE_WEB_ORIGIN__',undefined);
    }
  });

it.each(['authorized','foreign-document','focus-lost','stopped'] as const)(
  'liga cada autorización de selección al documento y recorrido actuales (%s)',async mode=>{
    const origin='https://bridge.example.test',documentId='aleks-choice-document';
    delete session.auth;
    url=ALEKS_ACTIVITY+'/choice-fixture';
    const context={...assistContext,can_fill_integer:false,can_fill_fraction:false,can_select_options:true,
      choice:{mode:'multiple',options:[{key:'option_1',label:'Primera'},{key:'option_2',label:'Segunda'}]}};
    let accept!:(port:chrome.runtime.Port)=>void,receive!:(message:unknown)=>void,closed!:()=>void;
    const replies:any[]=[];
    (chrome.runtime as any).onConnectExternal={addListener:(fn:typeof accept)=>{accept=fn;}};
    chrome.scripting.executeScript=vi.fn(async()=>[{documentId,frameId:0}]) as any;
    chrome.windows.update=vi.fn(async()=>({id:1,focused:true})) as any;
    chrome.tabs.update=vi.fn(async()=>({id:7,url,active:true,windowId:1})) as any;
    fetchMock.mockImplementation(async(destination:string,options?:RequestInit)=>{
      if(destination.endsWith('/session'))return Response.json({user:{id:'account'}});
      if(options?.method==='DELETE')return new Response(null,{status:204});
      if(options?.method==='POST')return Response.json({id:crypto.randomUUID()});
      return Response.json({status:'completed',result:{...assistResult,provider:'gemini',
        fingerprint:context.fingerprint,proposal:{...assistResult.proposal,answers:[
          {field_key:'answer',value:'option_1',unit:''}
        ]}}});
    });
    tabsSend.mockImplementation(async(_id:number,message:Record<string,unknown>,options?:chrome.tabs.MessageSendOptions)=>{
      if(message.type==='assistContext')return {ok:true,data:context};
      if(message.type!=='automationSubmitChoice')return {ok:true,data:true};
      expect(options?.documentId).toBe(documentId);
      expect(message.keys).toEqual(['option_1']);
      const sender={...content(),origin:ALEKS_ACTIVITY,documentId};
      const guard={scope:'content',type:'choiceCheck',writeId:message.choiceWriteId};
      expect((await send({...guard,step:1},sender)).ok).toBe(false);
      expect((await send({...guard,step:0},sender)).ok).toBe(true);
      expect((await send({...guard,step:0},sender)).ok).toBe(false);
      if(mode==='foreign-document')sender.documentId='other-document';
      if(mode==='focus-lost')nativeFocused=false;
      if(mode==='stopped')receive({requestId:crypto.randomUUID(),command:'stop'});
      const result=await send({...guard,step:1},sender);
      return result.ok?{ok:true,data:{status:'accepted'}}:result;
    });
    vi.stubGlobal('__BRIDGE_WEB_ORIGIN__',origin);vi.stubGlobal('__TEST_LEGACY_EXTENSION__',false);vi.resetModules();
    await import('../../extension/src/background');
    accept({name:'aleks-web-bridge-v1',sender:{url:origin+'/app/',origin,frameId:0,documentId:'web-document',tab:{id:99,url:origin+'/app/'}},
      onMessage:{addListener:(fn:typeof receive)=>{receive=fn;}},onDisconnect:{addListener:(fn:typeof closed)=>{closed=fn;}},
      postMessage:(message:any)=>replies.push(message),disconnect:()=>closed()} as any);
    async function command(name:string,data:Record<string,unknown>={}) {
      const requestId=crypto.randomUUID();receive({requestId,command:name,...data});
      await vi.waitFor(()=>expect(replies.some(reply=>reply.requestId===requestId)).toBe(true));
      return replies.find(reply=>reply.requestId===requestId);
    }
    try {
      expect((await command('connect',{writerVersion:WRITER_VERSION,token:'x'.repeat(43)})).ok).toBe(true);
      expect((await command('bind',{tabId:7})).ok).toBe(true);
      const preview=await command('preview');
      expect(preview.ok,preview.error).toBe(true);
      const started=await command('start',{fingerprint:context.fingerprint,proposalId:preview.value.proposal.id,
        nativeKeyboard:true,limits:{maxExercises:1,maxMinutes:1,maxAICalls:2}});
      expect(started.ok,started.error).toBe(true);
      const phase=mode==='authorized'?'COMPLETADO':'DETENIDO',accepted=mode==='authorized'?1:0;
      await vi.waitFor(()=>expect(replies.some(reply=>reply.value?.automation?.phase===phase &&
        reply.value.automation.accepted===accepted)).toBe(true));
      expect(adapterCalls('automationSubmitChoice')).toHaveLength(1);
      expect(nativeAttach).not.toHaveBeenCalled();
    } finally {
      closed?.();
      vi.stubGlobal('__BRIDGE_WEB_ORIGIN__',undefined);
    }
  });

it.each([{count:2,units:false},{count:2,units:true},{count:3,units:false}])('escribe $count campos por separado y rechaza repetir el índice de teclado; unidades: $units',async({count,units})=>{
  const values=['12','6','8'].slice(0,count);
  const fields=values.map((_,i)=>({key:`field_${i+1}`,label:`Recuadro ${i+1}`}));
  const answers=fields.map((field,i)=>({field_key:field.key,value:values[i],unit:units?['cm','cm²'][i]:''})).reverse();
  prepareAssist({...assistResult,proposal:{...assistResult.proposal,answers}});
  const context={...assistContext,fields};
  tabsSend.mockImplementation(async(_id:number,message:Record<string,unknown>)=>({ok:true,data:message.type==='assistContext'?context:true}));
  expect((await send({scope:'ui',type:'nativeKeyboard',tabId:7,enabled:true})).ok).toBe(true);
  const proposal=(await send({scope:'ui',type:'assist',tabId:7,includeImage:false})).data;
  let writeId='';
  tabsSend.mockImplementation(async(_id:number,message:Record<string,unknown>)=>{
    if(message.type!=='assistFill')return {ok:true,data:true};
    expect(message.value).toEqual(answers);writeId=String(message.nativeWriteId);
    for(const fieldIndex of values.keys()) {
      expect((await send({scope:'content',type:'nativeType',writeId,fieldIndex,value:'999'},content())).ok).toBe(true);
      expect((await send({scope:'content',type:'nativeType',writeId,fieldIndex},content())).ok).toBe(false);
    }
    return {ok:true,data:{written:true}};
  });
  expect((await nativeFill(proposal.id)).ok).toBe(true);
  expect(nativeCommand.mock.calls.map(call=>call[2].text).filter(Boolean)).toEqual([...values.join('')]);
  expect((await send({scope:'content',type:'nativeType',writeId,fieldIndex:count},content())).ok).toBe(false);
});

it('conserva cm² en un campo y teclea únicamente el decimal de la propuesta',async()=>{
  const answers=[{field_key:'answer',value:'169,56',unit:'cm²'}];
  prepareAssist({...assistResult,proposal:{...assistResult.proposal,answers}});
  tabsSend.mockImplementation(async(_id:number,message:Record<string,unknown>)=>({ok:true,data:message.type==='assistContext'?assistContext:true}));
  await send({scope:'ui',type:'nativeKeyboard',tabId:7,enabled:true});
  const proposal=(await send({scope:'ui',type:'assist',tabId:7,includeImage:false})).data;
  tabsSend.mockImplementation(async(_id:number,message:Record<string,unknown>)=>{
    if(message.type!=='assistFill')return {ok:true,data:true};
    expect(message.value).toEqual(answers);
    const typed=await send({scope:'content',type:'nativeType',writeId:message.nativeWriteId,fieldIndex:0},content());
    return typed.ok?{ok:true,data:{written:true}}:typed;
  });
  expect((await nativeFill(proposal.id)).ok).toBe(true);
  expect(nativeCommand.mock.calls.map(call=>call[2].text).filter(Boolean)).toEqual(['1','6','9',',','5','6']);
});

it.each([undefined,'0.5.0'])('detecta un adaptador antiguo antes de consultar IA: %s',async writerVersion=>{
  prepareAssist();tabsSend.mockResolvedValue({ok:true,data:assistContext,writerVersion});
  const result=await send({scope:'ui',type:'assist',tabId:7,includeImage:false});
  expect(result.ok).toBe(false);expect(result.error).toContain('Recarga ALEKS');
  expect(fetchMock).not.toHaveBeenCalled();expect(nativeCommand).not.toHaveBeenCalled();
  expect((await send({scope:'ui',type:'cancelAssist',tabId:7})).ok).toBe(true);
});

it('un adaptador que quedó antiguo tras consultar no recibe la orden de escritura',async()=>{
  prepareAssist();const proposal=(await send({scope:'ui',type:'assist',tabId:7,includeImage:false})).data;
  tabsSend.mockImplementation(async(_id:number,message:Record<string,unknown>)=>({ok:true,writerVersion:message.type==='writerVersion'?'0.5.0':WRITER_VERSION,data:true}));
  const result=await nativeFill(proposal.id);
  expect(result.ok).toBe(false);expect(result.error).toContain('Recarga ALEKS');
  expect(tabsSend.mock.calls.some(([,message])=>message.type==='assistFill')).toBe(false);
  expect(nativeCommand).not.toHaveBeenCalled();
});
