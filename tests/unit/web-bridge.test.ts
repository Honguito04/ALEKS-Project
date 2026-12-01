import { WRITER_VERSION } from '../../extension/src/writer-version';
import { beforeEach,afterEach,expect,it,vi } from 'vitest';
import { WebBridge,BRIDGE_PORT,type BridgeDependencies } from '../../extension/src/web-bridge';
import { captureAleksImage } from '../../extension/src/aleks-visual-capture';
import { visualObservationSchema } from '../../extension/src/shared';
import type { z } from 'zod';

vi.mock('../../extension/src/aleks-visual-capture',()=>({captureAleksImage:vi.fn()}));

const ORIGIN='https://demo.example.test';
const fingerprint='a'.repeat(64);
const context={fingerprint,statement:'Hay 4 participantes y dos premios por puestos.',fields:[{key:'answer',label:'Respuesta'}],diagram_required:false,can_fill_integer:true,can_fill_fraction:true,fill_blockers:[]};
const limits={maxExercises:1,maxMinutes:1,maxAICalls:4};
const image='data:image/jpeg;base64,/9j//9k=';
type VisualObservation=z.infer<typeof visualObservationSchema>;
const numericObservation:VisualObservation={status:'recognized',family:'numeric',field_count:1,option_count:0,tools:[]};
const capture=vi.mocked(captureAleksImage);
const event=()=>{const listeners:((...args:any[])=>void)[]=[];return {addListener:(fn:any)=>listeners.push(fn),emit:(...args:any[])=>listeners.forEach(fn=>fn(...args))};};
let bridge:WebBridge,deps:BridgeDependencies,events:any,storage:Record<string,any>,fetcher:ReturnType<typeof vi.fn>;
let active:number,focused:boolean,answerContext:any,posted:number;
const tab=(id:number)=>({id,url:'https://latam-awu.aleks.com/fixture',windowId:1,active:id===active,title:'ALEKS'} as chrome.tabs.Tab & {id:number;url:string});
function port(overrides:Record<string,unknown>={}) {
  const messages=event(),disconnected=event(),replies:any[]=[];
  const p={name:BRIDGE_PORT,sender:{url:ORIGIN+'/app/',origin:ORIGIN,frameId:0,documentId:crypto.randomUUID(),tab:{id:99,url:ORIGIN+'/app/'},...overrides},
    onMessage:messages,onDisconnect:disconnected,postMessage:(v:any)=>replies.push(v),disconnect:vi.fn(()=>disconnected.emit())};
  events.connections.emit(p);
  return {p,replies,send:(command:string,data:Record<string,unknown>={},id=crypto.randomUUID())=>{messages.emit({requestId:id,command,...data});return id;},
    async request(command:string,data:Record<string,unknown>={},id=crypto.randomUUID()) {messages.emit({requestId:id,command,...data});await vi.waitFor(()=>expect(replies.some(r=>r.requestId===id)).toBe(true));return replies.find(r=>r.requestId===id);}};
}
async function connect(id=7) {const p=port();expect((await p.request('connect',{writerVersion:WRITER_VERSION,token:'x'.repeat(43)})).ok).toBe(true);expect((await p.request('bind',{tabId:id})).ok).toBe(true);return p;}
beforeEach(()=>{
  events={connections:event(),updated:event(),removed:event(),permissions:event(),alarms:event()};storage={};active=7;focused=true;answerContext=context;posted=0;
  capture.mockReset().mockImplementation(async(_id,guard)=>{
    await guard();await guard();return image;
  });
  vi.stubGlobal('chrome',{
    runtime:{onConnectExternal:events.connections,getPlatformInfo:async()=>({})},
    tabs:{onUpdated:events.updated,onRemoved:events.removed,query:async(q:any)=>q.active?[tab(active)]:[tab(7),tab(8)]},
    windows:{get:async()=>({focused})},permissions:{onRemoved:events.permissions,contains:async()=>true},
    alarms:{onAlarm:events.alarms,create:vi.fn(),clear:async()=>true},
    storage:{session:{get:async()=>structuredClone(storage),set:async(v:any)=>{Object.assign(storage,structuredClone(v));}}}
  });
  deps={tab:async id=>tab(id),attach:vi.fn(async()=>({})),send:vi.fn(async(_id,type)=>type==='assistContext'?structuredClone(context):{}),
    deliver:vi.fn(async()=>({status:'accepted'})),cancel:vi.fn(async()=>{}),setNative:vi.fn(),legacyBusy:()=>false,focus:vi.fn(async id=>{active=id;})};
  fetcher=vi.fn(async(url:string,init?:RequestInit)=>{
    if(url.endsWith('/session'))return Response.json({user:{id:'a'},expires_at:Date.now()/1000+3600});
    if(init?.method==='POST'){posted++;answerContext=JSON.parse(String(init.body)).context;return Response.json({id:crypto.randomUUID()});}
    if(init?.method==='DELETE')return new Response(null,{status:204});
    return Response.json({status:'completed',provider_calls:1,result:{fingerprint:answerContext.fingerprint,model:'test',provider:'gemini',provider_calls:1,verified:false,verification:'none',proposal:{status:'proposed',answers:[{field_key:'answer',value:'12',unit:''}],explanation:'Simulada',missing_information:[]}}});
  });
  vi.stubGlobal('fetch',fetcher);bridge=new WebBridge(ORIGIN,deps);
});
afterEach(async()=>{await bridge.stopAll('Fin de prueba');vi.unstubAllGlobals();});

it.each([{url:'https://evil.test/app/'},{frameId:1},{documentId:undefined},{origin:'null'},{url:ORIGIN+'/other'},{tab:{id:99,url:'https://evil.test/app/'}}])('rechaza remitente externo no autorizado %j',overrides=>{
  const p=port(overrides);expect(p.p.disconnect).toHaveBeenCalled();expect(fetcher).not.toHaveBeenCalled();
});
it('no expone órdenes arbitrarias ni permite operar sin vincular cuenta',async()=>{
  const p=port();expect((await p.request('list')).ok).toBe(false);
  expect((await p.request('execute',{javascript:'alert(1)'})).ok).toBe(false);
  expect((await p.request('bind',{tabId:7,selector:'input'})).ok).toBe(false);
  expect(deps.send).not.toHaveBeenCalled();
});
const graphContext={...context,statement:'Trazar la parábola y = (x + 5)^(2) + 1.',
  fields:[{key:'answer',label:'Puntos y trazo de la función'}],can_fill_integer:false,
  can_fill_fraction:false,can_draw_parabola:true,fill_blockers:['graph_editor']};
function useCheckedParabola() {
  vi.mocked(deps.send).mockResolvedValue(graphContext);
  const original=fetcher.getMockImplementation()!;
  fetcher.mockImplementation(async(url:string,init?:RequestInit)=>{
    if(url.includes('/jobs/') && init?.method==='GET')return Response.json({status:'completed',result:{
      fingerprint:answerContext.fingerprint,model:'',provider:'deterministic',provider_calls:0,verified:true,verification:'parabola_points',
      proposal:{status:'proposed',answers:[{field_key:'answer',value:'(-5, 1), (-7, 5), (-6, 2), (-4, 2), (-3, 5)',unit:''}],
        explanation:'Parábola comprobada.',missing_information:[]}}});
    return original(url,init);
  });
}
it('dibuja una vez los puntos de la vista previa comprobada y rechaza coordenadas enviadas desde la web',async()=>{
  useCheckedParabola();
  vi.mocked(deps.deliver).mockResolvedValue({drawn:true});
  const p=await connect();
  const preview=await p.request('preview');
  expect(preview.ok,preview.error).toBe(true);
  expect(answerContext).not.toHaveProperty('can_draw_parabola');
  const proposalId=preview.value.proposal.id;
  expect((await p.request('draw',{proposalId,points:[[0,0]]})).ok).toBe(false);
  expect(deps.deliver).not.toHaveBeenCalled();

  const result=await p.request('draw',{proposalId});
  expect(result).toMatchObject({ok:true,value:{context:{can_draw_parabola:false}}});
  expect((await p.request('draw',{proposalId})).ok).toBe(false);
  expect(deps.deliver).toHaveBeenCalledExactlyOnceWith(7,'drawParabola',
    {fingerprint,points:[[-5,1],[-7,5],[-6,2],[-4,2],[-3,5]]},expect.any(Function));
});
it('autoriza el recorrido de la parábola con vista previa y conserva la entrega registrada si cambia el zoom',async()=>{
  useCheckedParabola();
  const p=await connect();
  const start={fingerprint,limits,nativeKeyboard:true};
  expect(await p.request('start',start)).toMatchObject({ok:false,error:expect.stringContaining('vista previa comprobada')});
  expect(deps.deliver).not.toHaveBeenCalled();
  const preview=await p.request('preview');
  expect(preview.ok,preview.error).toBe(true);
  expect(await p.request('start',{...start,proposalId:preview.value.proposal.id})).toMatchObject({ok:true});
  await vi.waitFor(()=>expect(p.replies.some(reply=>reply.value?.automation?.phase==='COMPLETADO' &&
    reply.value.automation.accepted===1)).toBe(true));
  expect(deps.deliver).toHaveBeenCalledExactlyOnceWith(7,'automationSubmitParabola',
    {fingerprint,points:[[-5,1],[-7,5],[-6,2],[-4,2],[-3,5]],runId:expect.any(String)},expect.any(Function));
  expect(deps.send).not.toHaveBeenCalledWith(7,'automationNext',expect.anything(),expect.anything());
  expect(posted).toBe(1);

  // Misma actividad recalibrada. La propuesta nueva no permite repetir la entrega.
  const zoomed='b'.repeat(64);
  vi.mocked(deps.send).mockResolvedValue({...graphContext,fingerprint:zoomed});
  await p.request('read');
  const newPreview=await p.request('preview');
  expect(newPreview.ok,newPreview.error).toBe(true);
  expect(await p.request('start',{...start,fingerprint:zoomed,proposalId:newPreview.value.proposal.id}))
    .toMatchObject({ok:false,error:expect.stringContaining('no se repetirá')});
  expect(deps.deliver).toHaveBeenCalledTimes(1);
});

function useQuadratic({value='x^2+7x+10',power=true}={}) {
  const observation={...context,
    statement:'Escribir una función cuadrática f cuyos ceros sean −5 y −2.',
    fields:[{key:'answer',label:'Función cuadrática'}],can_fill_integer:false,can_fill_fraction:false,
    can_fill_quadratic:power,power_control:{count:Number(power),visible:Number(power),enabled:Number(power)},
    fill_blockers:power?[]:['power_control']};
  vi.mocked(deps.send).mockResolvedValue(observation);
  const original=fetcher.getMockImplementation()!;
  fetcher.mockImplementation(async(url:string,init?:RequestInit)=>{
    if(url.includes('/jobs/') && init?.method==='GET')return Response.json({status:'completed',result:{
      fingerprint:answerContext.fingerprint,model:'',provider:'deterministic',provider_calls:0,verified:true,verification:'quadratic_zeros',
      proposal:{status:'proposed',answers:[{field_key:'answer',value,unit:''}],explanation:'Cuadrática comprobada.',missing_information:[]}}});
    return original(url,init);
  });
  return observation;
}

it('entrega una vez la función comprobada mediante el comando cuadrático',async()=>{
  const observation=useQuadratic();
  const p=await connect();
  const start={fingerprint,limits,nativeKeyboard:true};
  expect(await p.request('start',start)).toMatchObject({ok:false});
  expect(deps.deliver).not.toHaveBeenCalled();
  const preview=await p.request('preview');
  expect(preview.ok,preview.error).toBe(true);
  expect(answerContext).not.toHaveProperty('power_control');
  expect(answerContext).not.toHaveProperty('can_fill_quadratic');
  expect(await p.request('start',{...start,proposalId:preview.value.proposal.id})).toMatchObject({ok:true});
  await vi.waitFor(()=>expect(p.replies.some(reply=>reply.value?.automation?.phase==='COMPLETADO' &&
    reply.value.automation.accepted===1)).toBe(true));
  expect(deps.deliver).toHaveBeenCalledExactlyOnceWith(7,'automationSubmitQuadratic',
    {fingerprint,value:'x^2+7x+10',runId:expect.any(String)},expect.any(Function));

  const changed='b'.repeat(64);
  vi.mocked(deps.send).mockResolvedValue({...observation,fingerprint:changed,power_control:{count:2,visible:1,enabled:1}});
  await p.request('read');
  const repeat=await p.request('preview');
  expect(repeat.ok,repeat.error).toBe(true);
  expect(await p.request('start',{...start,fingerprint:changed,proposalId:repeat.value.proposal.id}))
    .toMatchObject({ok:false,error:expect.stringContaining('no se repetirá')});
  expect(deps.deliver).toHaveBeenCalledTimes(1);
});

it.each([{power:false},{value:'x^2+7x+11'}])('impide la entrega cuadrática ante %j',async observation=>{
  useQuadratic(observation);
  const p=await connect();
  const preview=await p.request('preview');
  expect(preview.ok,preview.error).toBe(true);
  const start=await p.request('start',{fingerprint,limits,nativeKeyboard:true,proposalId:preview.value.proposal.id});
  expect(start).toMatchObject({ok:false});
  expect(deps.deliver).not.toHaveBeenCalled();
});

it('duplica el mismo comando sin duplicar consulta ni entrega y rechaza reutilizar ID',async()=>{
  const p=await connect();const id=crypto.randomUUID();
  const first=await p.request('start',{fingerprint,limits,nativeKeyboard:true},id);
  expect(first,first.error).toMatchObject({ok:true});
  await vi.waitFor(()=>expect(deps.deliver).toHaveBeenCalledTimes(1));
  p.send('start',{fingerprint,limits,nativeKeyboard:true},id);
  await vi.waitFor(()=>expect(p.replies.filter(r=>r.requestId===id)).toHaveLength(2));
  expect(posted).toBe(1);expect(deps.deliver).toHaveBeenCalledTimes(1);
  p.send('start',{fingerprint,limits:{...limits,maxExercises:2},nativeKeyboard:true},id);
  await vi.waitFor(()=>expect(p.replies.at(-1).ok).toBe(false));
});

const choiceContext={...context,statement:'Marcar cada proposición verdadera.',can_fill_integer:false,can_fill_fraction:false,
  can_select_options:true,choice:{mode:'multiple',options:[
    {key:'option_1',label:'Un rectángulo tiene cuatro ángulos rectos.'},
    {key:'option_2',label:'Un triángulo tiene cuatro lados.'},
    {key:'option_3',label:'Un cuadrado tiene cuatro lados.'},
  ]}};
function useChoice(value='option_1,option_3') {
  vi.mocked(deps.send).mockResolvedValue(choiceContext);
  const original=fetcher.getMockImplementation()!;
  fetcher.mockImplementation(async(url:string,init?:RequestInit)=>{
    if(url.includes('/jobs/') && init?.method==='GET') {
      const result=await (await original(url,init)).json();
      result.result.proposal.answers[0].value=value;
      return Response.json(result);
    }
    return original(url,init);
  });
}

it('exige una vista previa y conserva la entrega de opciones si cambia su orden',async()=>{
  useChoice();
  const p=await connect();
  const start={fingerprint,limits,nativeKeyboard:true};
  expect(await p.request('start',start)).toMatchObject({ok:false,error:expect.stringContaining('vista previa vigente')});
  expect(deps.deliver).not.toHaveBeenCalled();
  const preview=await p.request('preview');
  expect(preview.ok,preview.error).toBe(true);
  expect(answerContext.choice).toEqual(choiceContext.choice);
  expect(answerContext).not.toHaveProperty('can_select_options');
  expect(await p.request('start',{...start,proposalId:preview.value.proposal.id})).toMatchObject({ok:true});
  await vi.waitFor(()=>expect(p.replies.some(reply=>reply.value?.automation?.accepted===1)).toBe(true));
  expect(deps.deliver).toHaveBeenCalledExactlyOnceWith(7,'automationSubmitChoice',
    {fingerprint,keys:['option_1','option_3'],runId:expect.any(String)},expect.any(Function));

  const reordered='b'.repeat(64);
  vi.mocked(deps.send).mockResolvedValue({...choiceContext,fingerprint:reordered,
    choice:{...choiceContext.choice,options:[...choiceContext.choice.options].reverse()
      .map((option,index)=>({...option,key:`option_${index+1}`}))}});
  await p.request('read');
  const second=await p.request('preview');
  expect(second.ok,second.error).toBe(true);
  expect(await p.request('start',{...start,fingerprint:reordered,proposalId:second.value.proposal.id}))
    .toMatchObject({ok:false,error:expect.stringContaining('no se repetirá')});
  expect(deps.deliver).toHaveBeenCalledTimes(1);
});

it.each([
  {...context,can_fill_integer:false,can_fill_fraction:false,fill_blockers:['choice_unrecognized']},
  {...choiceContext,diagram_required:true},
])('no consulta al proveedor si las opciones no se leen como texto suficiente',async observed=>{
  vi.mocked(deps.send).mockResolvedValue(observed);
  const p=await connect();
  expect(await p.request('preview')).toMatchObject({ok:false});
  expect(posted).toBe(0);
});

it.each(['option_9','option_1,option_1','option_3,option_1','12'])('no envía una propuesta de opciones inválida (%s)',async value=>{
  useChoice(value);
  const p=await connect();
  const preview=await p.request('preview');
  expect(preview.ok,preview.error).toBe(true);
  const result=await p.request('start',{fingerprint,limits,nativeKeyboard:true,proposalId:preview.value.proposal.id});
  expect(result.ok).toBe(false);
  expect(deps.deliver).not.toHaveBeenCalled();
});

it('una vinculación no roba la pestaña de otra conexión',async()=>{
  await connect();const other=port();await other.request('connect',{writerVersion:WRITER_VERSION,token:'y'.repeat(43)});
  expect((await other.request('bind',{tabId:7})).ok).toBe(false);
  expect((await other.request('bind',{tabId:8})).ok).toBe(true);
});
it('rechaza huella cambiada antes de consultar y conserva controles de foco',async()=>{
  const p=await connect();expect((await p.request('start',{fingerprint:'b'.repeat(64),limits,nativeKeyboard:true})).ok).toBe(false);
  focused=false;await p.request('start',{fingerprint,limits,nativeKeyboard:true});
  await vi.waitFor(()=>expect(p.replies.some(r=>r.event==='progress' && r.value.automation?.phase==='DETENIDO')).toBe(true));
  expect(posted).toBe(0);expect(deps.deliver).not.toHaveBeenCalled();
});
it('fallo de reset limpia autorización y deja el recorrido detenido',async()=>{
  (deps.send as any).mockImplementation(async(_id:number,type:string)=>{if(type==='automationReset')throw Error('reset falló');return context;});
  const p=await connect();expect((await p.request('start',{fingerprint,limits,nativeKeyboard:true})).ok).toBe(false);
  const status=await p.request('status');expect(status.value.automation.active).toBe(false);
  expect(deps.setNative).toHaveBeenLastCalledWith(7,false);expect(posted).toBe(0);
});
it('una entrega incierta queda registrada y no se repite al reconectar',async()=>{
  (deps.deliver as any).mockRejectedValue(Error('sin confirmación'));
  const p=await connect();await p.request('start',{fingerprint,limits,nativeKeyboard:true});
  await vi.waitFor(()=>expect(p.replies.some(r=>r.value?.automation?.phase==='DETENIDO')).toBe(true));
  expect(storage['webBridgeJournal:7'].submitted).toContain(fingerprint);
  p.p.disconnect();await vi.waitFor(()=>expect(bridge.ownsTab(7)).toBe(false));
  const other=await connect();const result=await other.request('start',{fingerprint,limits,nativeKeyboard:true});
  expect(result.ok).toBe(false);expect(result.error).toMatch(/no se repetirá/);expect(deps.deliver).toHaveBeenCalledTimes(1);
});
it('recupera todos los diarios de pestañas y no reanuda sus entregas',async()=>{
  await bridge.stopAll('reset');storage={'webBridgeJournal:7':{active:true,tabId:7,submitted:[fingerprint]},'webBridgeJournal:8':{active:true,tabId:8,submitted:['b'.repeat(64)]}};
  events.connections=event();(chrome.runtime.onConnectExternal as any)=events.connections;
  bridge=new WebBridge(ORIGIN,deps);const p=await connect();
  expect(deps.cancel).toHaveBeenCalledWith(7);expect(deps.cancel).toHaveBeenCalledWith(8);
  expect(storage['webBridgeJournal:8'].active).toBe(false);
  expect((await p.request('start',{fingerprint,limits,nativeKeyboard:true})).ok).toBe(false);
  expect(deps.deliver).not.toHaveBeenCalled();
});
it('desconectar durante IA descarta resultado tardío y registra consumo incierto',async()=>{
  let release!:(value:Response)=>void;
  fetcher.mockImplementation(async(url:string,init?:RequestInit)=>{
    if(url.endsWith('/session'))return Response.json({user:{id:'a'}});
    if(init?.method==='POST'){posted++;return Response.json({id:crypto.randomUUID()});}
    if(init?.method==='DELETE')return new Response(null,{status:204});
    return new Promise<Response>(resolve=>{release=resolve;});
  });
  const p=await connect();await p.request('start',{fingerprint,limits,nativeKeyboard:true});
  await vi.waitFor(()=>expect(release).toBeTypeOf('function'));
  p.p.disconnect();release(Response.json({status:'completed',result:{}}));
  await vi.waitFor(()=>expect(bridge.ownsTab(7)).toBe(false));
  expect(deps.deliver).not.toHaveBeenCalled();expect(deps.cancel).toHaveBeenCalledWith(7);
});
it('navegar en cualquiera de las pestañas vinculadas detiene el control',async()=>{
  const p=await connect();events.updated.emit(99,{status:'loading'});
  await vi.waitFor(()=>expect(p.p.disconnect).toHaveBeenCalled());expect(bridge.ownsTab(7)).toBe(false);
});

it('cambio de ejercicio entre autorización y consulta no consume IA ni escribe',async()=>{
  let reads=0;
  (deps.send as any).mockImplementation(async(_id:number,type:string)=>type==='assistContext'
    ? {...context,fingerprint:++reads===1?fingerprint:'b'.repeat(64)} : {});
  const p=await connect();expect((await p.request('start',{fingerprint,limits,nativeKeyboard:true})).ok).toBe(true);
  await vi.waitFor(()=>expect(p.replies.some(r=>r.value?.automation?.phase==='DETENIDO')).toBe(true));
  expect(posted).toBe(0);expect(deps.deliver).not.toHaveBeenCalled();
});

function useVisual(visual=numericObservation,visualCalls?:1,value?:string) {
  const original=fetcher.getMockImplementation()!;
  fetcher.mockImplementation(async(url:string,init?:RequestInit)=>{
    const response=await original(url,init);
    if(url.includes('/jobs/') && init?.method==='GET') {
      const body=await response.json();
      const result={...body.result,visual,...(visualCalls?{visual_calls:visualCalls}:{})};
      if(value)result.proposal.answers[0].value=value;
      return Response.json({...body,result});
    }
    return response;
  });
}

it.each(['match','changed-inventory','wrong-value'])('aplica una sola vez un símbolo descubierto por Gemini (%s)',async mode=>{
  const palette=[{key:'tool_1',label:'Infinito'}];
  vi.mocked(deps.send).mockResolvedValue({...context,palette});
  vi.mocked(deps.deliver).mockResolvedValue({written:true,display:'∞'});
  const plan=[{tool:'tool_1',insert:'∞'}];
  useVisual({...numericObservation,plan,guidance:['Usa el botón Infinito.']},undefined,mode==='wrong-value'?'π':'∞');
  const p=await connect();
  const read=await p.request('read',{includeImage:true});
  expect(read.ok,read.error).toBe(true);
  const post=fetcher.mock.calls.find(([, init])=>init?.method==='POST');
  expect(JSON.parse(post?.[1]?.body as string)).toMatchObject({image,recognize_controls:true,palette});
  if(mode==='changed-inventory')vi.mocked(deps.send).mockResolvedValue({...context,palette:[{key:'tool_1',label:'Pi'}]});
  const proposalId=read.value.proposal.id;
  expect((await p.request('applyTools',{proposalId})).ok).toBe(mode==='match');
  expect((await p.request('applyTools',{proposalId})).ok).toBe(false);
  if(mode==='match')expect(deps.deliver).toHaveBeenCalledExactlyOnceWith(7,'applyToolPlan',
    {fingerprint,plan,palette},expect.any(Function));
  else expect(deps.deliver).not.toHaveBeenCalled();
});

it.each(['correcta','sin confirmación','barra cambiada'])('verifica el plan de herramientas y condiciona el avance (%s)',async mode=>{
  const palette=[{key:'tool_1',label:'Infinito'}],plan=[{tool:'tool_1',insert:'∞'}];
  const nextFingerprint='b'.repeat(64);
  let advanced=false,inventory=palette;
  vi.mocked(deps.send).mockImplementation(async(_id,type)=>{
    if(type==='automationNext')advanced=true;
    if(type==='assistContext')return advanced?{...context,fingerprint:nextFingerprint}:{...context,palette:inventory};
    return {};
  });
  vi.mocked(deps.deliver).mockImplementation(async()=>({status:mode==='sin confirmación'?'unknown':'accepted'}));
  const original=fetcher.getMockImplementation()!;
  fetcher.mockImplementation(async(url:string,init?:RequestInit)=>{
    const response=await original(url,init);
    if(!url.includes('/jobs/') || init?.method!=='GET')return response;
    const body=await response.json();
    body.result.visual=advanced?numericObservation:{...numericObservation,family:'unsupported',field_count:0,plan};
    if(!advanced)body.result.proposal.answers[0].value='∞';
    return Response.json(body);
  });
  const p=await connect();
  const read=await p.request('read',{includeImage:true});
  expect(read.ok,read.error).toBe(true);
  if(mode==='barra cambiada')inventory=[{key:'tool_1',label:'Pi'}];
  const started=await p.request('start',{fingerprint,limits:{...limits,maxExercises:2},
    nativeKeyboard:true,includeImage:true,proposalId:read.value.proposal.id});
  if(mode==='barra cambiada') {
    expect(started).toMatchObject({ok:false,error:expect.stringContaining('barra de herramientas')});
    expect(deps.deliver).not.toHaveBeenCalled();
    return;
  }
  expect(started.ok,started.error).toBe(true);
  const runId=started.value.automation.id;
  await vi.waitFor(()=>expect(p.replies.some(reply=>reply.value?.automation?.phase===
    (mode==='correcta'?'COMPLETADO':'DETENIDO'))).toBe(true));
  expect(deps.deliver).toHaveBeenNthCalledWith(1,7,'automationSubmitPalette',
    {fingerprint,plan,palette,runId},expect.any(Function));
  if(mode==='correcta') {
    expect(deps.deliver).toHaveBeenNthCalledWith(2,7,'automationSubmit',
      {fingerprint:nextFingerprint,value:'12',runId},expect.any(Function));
    expect(capture).toHaveBeenCalledTimes(2);
  } else {
    expect(deps.deliver).toHaveBeenCalledTimes(1);
    expect(advanced).toBe(false);
    expect(capture).toHaveBeenCalledTimes(1);
  }
});

it('solo captura con consentimiento y reutiliza la vista previa visual al iniciar',async()=>{
  useVisual();
  const p=await connect();
  const start={fingerprint,limits,nativeKeyboard:true,includeImage:true};
  expect(await p.request('read')).toMatchObject({ok:true,value:{context:{fingerprint}}});
  expect(await p.request('start',start)).toMatchObject({ok:false});
  expect(capture).not.toHaveBeenCalled();
  expect(posted).toBe(0);

  const read=await p.request('read',{includeImage:true});
  expect(read).toMatchObject({ok:true,value:{context:{fingerprint},proposal:{result:{visual:numericObservation}}}});
  expect(capture).toHaveBeenCalledExactlyOnceWith(7,expect.any(Function));
  const upload=fetcher.mock.calls.find(([url,init])=>url.endsWith('/jobs') && init?.method==='POST');
  expect(JSON.parse(String(upload?.[1]?.body))).toEqual({image,recognize_controls:true,
    context:{fingerprint,statement:context.statement,fields:context.fields,diagram_required:false,can_fill_integer:true}});
  expect((await p.request('start',{...start,proposalId:read.value.proposal.id})).ok).toBe(true);
  await vi.waitFor(()=>expect(p.replies.some(reply=>reply.value?.automation?.accepted===1)).toBe(true));
  expect(deps.deliver).toHaveBeenCalledExactlyOnceWith(7,'automationSubmit',
    {fingerprint,value:'12',runId:expect.any(String)},expect.any(Function));
  expect(posted).toBe(1);
  expect(capture).toHaveBeenCalledTimes(1);
});

it('captura cada ejercicio y llega al máximo autorizado usando la última llamada disponible',async()=>{
  useVisual();
  const fingerprints=[fingerprint,'b'.repeat(64),'c'.repeat(64)];
  let exercise=0;
  vi.mocked(deps.send).mockImplementation(async(_id,type)=>{
    if(type==='automationNext')exercise++;
    return type==='assistContext'?{...context,fingerprint:fingerprints[exercise]}:{};
  });
  const p=await connect();
  const read=await p.request('read',{includeImage:true});
  expect(read.ok,read.error).toBe(true);
  expect((await p.request('start',{fingerprint,limits:{...limits,maxExercises:3,maxAICalls:2},
    nativeKeyboard:true,includeImage:true,proposalId:read.value.proposal.id})).ok).toBe(true);
  await vi.waitFor(()=>expect(p.replies.some(reply=>reply.value?.automation?.phase==='COMPLETADO' &&
    reply.value.automation.accepted===3 && reply.value.automation.aiCalls===2)).toBe(true));
  expect(vi.mocked(deps.send).mock.calls.filter(([,type])=>type==='automationNext')).toHaveLength(2);
  expect(capture.mock.calls.map(([id])=>id)).toEqual([7,7,7]);
  expect(deps.focus).toHaveBeenCalledTimes(2);
  const uploads=fetcher.mock.calls.filter(([url,init])=>url.endsWith('/jobs') && init?.method==='POST')
    .map(([,init])=>JSON.parse(String(init?.body)));
  expect(uploads).toMatchObject(fingerprints.map(fingerprint=>({context:{fingerprint},image,recognize_controls:true})));
  expect(uploads.map(upload=>upload.max_provider_calls)).toEqual([undefined,2,1]);
  expect(vi.mocked(deps.deliver).mock.calls.map(([, ,payload])=>payload.fingerprint)).toEqual(fingerprints);
});

it.each<VisualObservation>([
  {...numericObservation,field_count:2},
  {...numericObservation,family:'choice',field_count:0,option_count:3},
  {...numericObservation,status:'uncertain',family:'unknown',field_count:0},
])('mantiene la vista previa y bloquea la entrega por observación visual incompatible %j',async visual=>{
  useVisual(visual);
  const p=await connect();
  const preview=await p.request('preview',{includeImage:true});
  expect(preview).toMatchObject({ok:true,value:{proposal:{result:{visual}}}});
  expect(await p.request('start',{fingerprint,limits,nativeKeyboard:true,includeImage:true,proposalId:preview.value.proposal.id}))
    .toMatchObject({ok:false});
  expect(deps.deliver).not.toHaveBeenCalled();
  expect(posted).toBe(1);
});

it('automatiza las opciones de la pestaña cuando coincide su cantidad con la captura',async()=>{
  useChoice();
  const visual={...numericObservation,family:'choice' as const,field_count:0,option_count:3};
  useVisual(visual);
  const p=await connect();
  const read=await p.request('read',{includeImage:true});
  expect(read).toMatchObject({ok:true,value:{proposal:{result:{visual}}}});
  expect(await p.request('start',{fingerprint,limits,nativeKeyboard:true,includeImage:true,proposalId:read.value.proposal.id}))
    .toMatchObject({ok:true});
  await vi.waitFor(()=>expect(deps.deliver).toHaveBeenCalledExactlyOnceWith(7,'automationSubmitChoice',
    {fingerprint,keys:['option_1','option_3'],runId:expect.any(String)},expect.any(Function)));
});

it.each<{tools:VisualObservation['tools']}>([{tools:['exponent']},{tools:[]}])(
  'conserva la solución exacta de la cuadrática con los iconos reportados %j',async ({tools})=>{
  useQuadratic();
  const visual:VisualObservation={...numericObservation,family:'quadratic',tools};
  useVisual(visual,1);
  const p=await connect();
  const read=await p.request('read',{includeImage:true});
  expect(read).toMatchObject({ok:true,value:{proposal:{result:{
    provider:'deterministic',provider_calls:0,visual_calls:1,verified:true,visual,
  }}}});
  expect(await p.request('status')).toMatchObject({ok:true,value:{providerCalls:1}});
  expect(await p.request('start',{fingerprint,limits,nativeKeyboard:true,includeImage:true,proposalId:read.value.proposal.id}))
    .toMatchObject({ok:true});
  await vi.waitFor(()=>expect(deps.deliver).toHaveBeenCalledExactlyOnceWith(7,'automationSubmitQuadratic',
    {fingerprint,value:'x^2+7x+10',runId:expect.any(String)},expect.any(Function)));
});

it.each(['draw','start'] as const)('reconoce la curva desde la cuadrícula de ALEKS al ejecutar %s',async command=>{
  useCheckedParabola();
  if(command==='draw')vi.mocked(deps.deliver).mockResolvedValue({drawn:true});
  useVisual({...numericObservation,family:'graph',field_count:0,tools:['pencil']},1);
  const p=await connect();
  const read=await p.request('read',{includeImage:true});
  expect(read.ok,read.error).toBe(true);
  const proposalId=read.value.proposal.id;
  const data=command==='draw'?{proposalId}:{fingerprint,limits,nativeKeyboard:true,includeImage:true,proposalId};
  expect(await p.request(command,data)).toMatchObject({ok:true});
  await vi.waitFor(()=>expect(deps.deliver).toHaveBeenCalledExactlyOnceWith(7,
    command==='draw'?'drawParabola':'automationSubmitParabola',
    expect.objectContaining({fingerprint,points:[[-5,1],[-7,5],[-6,2],[-4,2],[-3,5]]}),expect.any(Function)));
});

it('conserva el bloqueo por icono omitido si ALEKS tampoco confirma el exponente',async()=>{
  useQuadratic({power:false});
  useVisual({...numericObservation,family:'quadratic',tools:[]},1);
  const p=await connect();
  const read=await p.request('read',{includeImage:true});
  expect(read.ok,read.error).toBe(true);
  expect(await p.request('start',{fingerprint,limits,nativeKeyboard:true,includeImage:true,proposalId:read.value.proposal.id}))
    .toMatchObject({ok:false,error:expect.stringContaining('exponente')});
  expect(deps.deliver).not.toHaveBeenCalled();
});

it.each(['tab','window','exercise'])('captura descarta imagen cuando cambia %s antes de enviarla',async change=>{
  const p=await connect();
  capture.mockImplementationOnce(async(_id,guard)=>{
    await guard();
    if(change==='tab')active=8;
    if(change==='window')focused=false;
    if(change==='exercise')vi.mocked(deps.send).mockResolvedValue({...context,fingerprint:'b'.repeat(64)});
    return image;
  });
  expect((await p.request('read',{includeImage:true})).ok).toBe(false);
  expect(capture).toHaveBeenCalledTimes(1);
  expect(posted).toBe(0);expect(deps.deliver).not.toHaveBeenCalled();
});

it('detiene una captura pendiente sin enviar la imagen tardía',async()=>{
  const p=await connect();
  let finishCapture!:()=>void;
  capture.mockImplementationOnce(async(_id,guard)=>{
    await guard();
    await new Promise<void>(resolve=>{finishCapture=resolve;});
    return image;
  });
  const pending=p.request('read',{includeImage:true});
  await vi.waitFor(()=>expect(finishCapture).toBeTypeOf('function'));
  expect((await p.request('stop')).ok).toBe(true);
  finishCapture();
  expect((await pending).ok).toBe(false);
  expect(posted).toBe(0);expect(deps.deliver).not.toHaveBeenCalled();
});

it('detener aborta consulta pendiente y no permite entrega tras su respuesta tardía',async()=>{
  let signal:AbortSignal|undefined;
  const original=fetcher.getMockImplementation()!;
  fetcher.mockImplementation(async(url:string,init?:RequestInit)=>{
    if(url.includes('/jobs/') && !init?.method?.includes('DELETE'))return new Promise<Response>((_resolve,reject)=>{
      signal=init?.signal as AbortSignal;
      signal.addEventListener('abort',()=>reject(signal!.reason),{once:true});
    });
    return original(url,init);
  });
  const p=await connect();await p.request('start',{fingerprint,limits,nativeKeyboard:true});
  await vi.waitFor(()=>expect(signal).toBeDefined());
  const stopped=await p.request('stop');
  expect(signal!.aborted).toBe(true);
  expect(stopped.value).toMatchObject({providerCallsUncertain:true,automation:{phase:'DETENIDO',accepted:0}});
  expect(deps.deliver).not.toHaveBeenCalled();
  expect(fetcher.mock.calls.some(([url,init])=>url.endsWith('/jobs') && init?.method==='DELETE')).toBe(true);
});

it('Detener sigue disponible al agotar la caché de comandos',async()=>{
  const p=await connect();
  for(let n=0;n<126;n++)p.send('status');
  await vi.waitFor(()=>expect(p.replies.filter(r=>r.requestId)).toHaveLength(128));
  expect((await p.request('read')).ok).toBe(false);
  expect((await p.request('stop')).ok).toBe(true);
  expect(deps.cancel).toHaveBeenCalledWith(7);
});

it('si no se puede persistir el diario no entrega y retira el permiso de teclado',async()=>{
  (chrome.storage.session.set as any)=async()=>{throw Error('almacenamiento no disponible');};
  const p=await connect();expect((await p.request('start',{fingerprint,limits,nativeKeyboard:true})).ok).toBe(false);
  expect(deps.setNative).toHaveBeenLastCalledWith(7,false);
  expect(deps.deliver).not.toHaveBeenCalled();expect(posted).toBe(0);
});

it('el puente entrega dos respuestas por clave sin concatenarlas',async()=>{
  const pair={...context,fields:[{key:'field_1',label:'Recuadro 1'},{key:'field_2',label:'Recuadro 2'}]};
  const answers=[{field_key:'field_2',value:'6',unit:'cm²'},{field_key:'field_1',value:'12',unit:'cm'}];
  (deps.send as ReturnType<typeof vi.fn>).mockImplementation(async(_id,type)=>type==='assistContext'?pair:{});
  const original=fetcher.getMockImplementation()!;
  fetcher.mockImplementation(async(url:string,init?:RequestInit)=>{
    if(!url.endsWith('/session') && init?.method!=='POST' && init?.method!=='DELETE')return Response.json({status:'completed',provider_calls:1,result:{fingerprint,model:'test',provider:'gemini',provider_calls:1,verified:false,verification:'none',proposal:{status:'proposed',answers,explanation:'Dos respuestas',missing_information:[]}}});
    return original(url,init);
  });
  const p=await connect();expect((await p.request('start',{fingerprint,limits,nativeKeyboard:true})).ok).toBe(true);
  await vi.waitFor(()=>expect(deps.deliver).toHaveBeenCalledTimes(1));
  expect(deps.deliver).toHaveBeenCalledWith(7,'automationSubmit',expect.objectContaining({value:answers}),expect.any(Function));
});

it.each([undefined,'0.5.0'])('rechaza la web antigua antes de consultar sesión o IA: %s',async writerVersion=>{
  const p=port();const result=await p.request('connect',{token:'x'.repeat(43),...(writerVersion?{writerVersion}:{})});
  expect(result).toMatchObject({ok:false});expect(result.error).toContain('versiones distintas');
  expect(fetcher).not.toHaveBeenCalled();expect(deps.deliver).not.toHaveBeenCalled();
});
