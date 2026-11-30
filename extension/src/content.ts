import { WRITER_VERSION } from './writer-version';
import { Controller } from './controller';
import { SimulatorAdapter, PendingAleksAdapter } from './adapters';
import { simulatorURL, type Limits, type Run, limitsSchema,assistChoiceKeysSchema } from './shared';
import { AleksSubmission } from './aleks-submission';
import { editorDiagnostics } from './editor-diagnostics';
import { assistContext,fillAssistAnswer,type NativeInput } from './aleks-assist';
import { drawAleksParabola,type GraphClick } from './aleks-graph';
import { emptyParabolaContext,parabolaPointsSchema,type PlotPoint } from './parabola-answer';
import { readAleksPrompt } from './aleks-prompt';
import { applyPalettePlan } from './aleks-palette';
import type { PaletteTarget } from './native-keyboard';
import { palettePlanSchema, paletteSchema } from './palette-plan';

declare global { interface Window { __mathAssistantLoaded?:boolean } }
if(!window.__mathAssistantLoaded) {
  window.__mathAssistantLoaded=true;
  const adapter=simulatorURL(location.href) ? new SimulatorAdapter():new PendingAleksAdapter();
  async function rpc(type:string,data:Record<string,unknown>={}) {
    const result=await chrome.runtime.sendMessage({scope:'content',type,...data});
    if(!result?.ok) throw Error(result?.error || 'La extensión no respondió');
    return result.data;
  }
  const controller=new Controller(adapter,{
    save:run=>rpc('save',{run}),permitted:()=>rpc('permitted'),now:()=>Date.now(),
    solve:async(exercise,allowAI,signal)=>{
      signal.throwIfAborted();
      const result=await rpc('solve',{exercise,allowAI});signal.throwIfAborted();return result;
    }
  });
  const submission=new AleksSubmission(document);
  let busy=false;
  let assistAbort:AbortController|undefined;
  let automationId:string|undefined;
  let nativeGuard:{id:string;check:()=>Promise<void>}|undefined;
  let graphTarget:{id:string;step:number;read:()=>Promise<PlotPoint|null>}|undefined;
  let paletteTarget:{id:string;step:number;locate:PaletteTarget}|undefined;
  function nativeWriter(id:unknown):NativeInput|undefined {
    if(id===undefined)return;
    if(typeof id!=='string')throw Error('Escritura de teclado inválida');
    let fieldIndex=0;
    return async check=>{
      nativeGuard={id,check};
      try{await rpc('nativeType',{writeId:id,fieldIndex:fieldIndex++});}finally{nativeGuard=undefined;}
    };
  }
  function nativePlot(id:string):GraphClick {
    return async(step,read)=>{
      graphTarget={id,step,read};
      try {await rpc('nativeGraphClick',{writeId:id,step});}
      finally {graphTarget=undefined;}
    };
  }
  const initialized=(async()=>{
    if(simulatorURL(location.href)) {
      const saved:Run|undefined=await rpc('load');
      if(saved) await controller.recover(saved);
    }
  })();
  chrome.runtime.onMessage.addListener((message,sender,reply)=>{
    if(sender.id!==chrome.runtime.id || message?.scope!=='adapter') return;
    void (async()=>{
      await initialized;
      if(message.type==='writerVersion')return WRITER_VERSION;
      if(message.type==='nativeGuard') {
        if(!nativeGuard || nativeGuard.id!==message.writeId)throw Error('No hay una escritura de teclado vigente.');
        await nativeGuard.check();return true;
      }
      if(message.type==='nativeGraphTarget') {
        if(!graphTarget || graphTarget.id!==message.writeId || graphTarget.step!==message.step)throw Error('No hay un clic de dibujo vigente.');
        return graphTarget.read();
      }
      if(message.type==='paletteTarget') {
        if(!paletteTarget || paletteTarget.id!==message.writeId || paletteTarget.step!==message.step || typeof message.afterPress!=='boolean') {
          throw Error('No hay un clic de herramienta vigente.');
        }
        return paletteTarget.locate(message.afterPress);
      }
      if(message.type==='status') return {detection:await adapter.detect(),run:controller.run,exercise:controller.exercise,solution:controller.solution};
      if(message.type==='editorDiagnostics' && !simulatorURL(location.href))return editorDiagnostics(document);
      if(message.type==='assistContext' && !simulatorURL(location.href))return assistContext(document,message.allowImage===true);
      if(message.type==='pause') {automationId=undefined;nativeGuard=undefined;graphTarget=undefined;paletteTarget=undefined;assistAbort?.abort();submission.reset();await controller.pause();return true;}
      if(message.type==='stop') {automationId=undefined;nativeGuard=undefined;graphTarget=undefined;paletteTarget=undefined;assistAbort?.abort();submission.reset();await controller.stop();return true;}
      if(busy) throw Error('Ya hay una operación en curso');
      busy=true;
      try {
        if((message.type==='applyToolPlan' || message.type==='automationSubmitPalette') && !simulatorURL(location.href)) {
          const automated=message.type==='automationSubmitPalette';
          const writeId=message.nativeWriteId,runId=message.runId;
          if(automated && (!automationId || runId!==automationId))throw Error('Recorrido detenido o reemplazado.');
          if(typeof writeId!=='string' || typeof message.fingerprint!=='string')throw Error('Plan sin autorización de escritura.');
          const plan=palettePlanSchema.parse(message.plan),palette=paletteSchema.parse(message.palette),typeDigits=nativeWriter(writeId)!;
          let step=0;
          assistAbort=new AbortController();
          const authorize=async()=>{await rpc('paletteCheck',{writeId,step:step++});};
          const digits=async(value:string,guard:()=>Promise<void>)=>{
            const action=plan[step-1];
            if(!action || !('digits' in action) || value!==action.digits)throw Error('Los dígitos cambiaron durante la ejecución del plan.');
            await typeDigits(guard);
          };
          const click=async(locate:PaletteTarget)=>{
            const stepIndex=step-1,action=plan[stepIndex];
            if(!action || !('tool' in action))throw Error('No se autorizó un clic de herramienta en este paso.');
            paletteTarget={id:writeId,step:stepIndex,locate};
            try {await rpc('paletteClick',{writeId,step:stepIndex});}
            finally {paletteTarget=undefined;}
          };
          const args=[message.fingerprint,plan,assistAbort.signal,authorize,digits,palette,click] as const;
          if(automated) {
            return await submission.submitPalette(...args,async()=>{
              await rpc('paletteSubmitCheck',{writeId,runId});
            });
          }
          return await applyPalettePlan(document,...args);
        }
        if((message.type==='drawParabola' || message.type==='automationSubmitParabola') && !simulatorURL(location.href)) {
          if(message.type==='automationSubmitParabola' && (!automationId || message.runId!==automationId)) {
            throw Error('Recorrido detenido o reemplazado.');
          }
          if(typeof message.nativeWriteId!=='string' || typeof message.fingerprint!=='string')throw Error('Dibujo no autorizado.');
          const points=parabolaPointsSchema.parse(message.points);
          assistAbort=new AbortController();
          const writeId=message.nativeWriteId,click=nativePlot(writeId);
          if(message.type==='automationSubmitParabola') {
            return await submission.submitParabola(message.fingerprint,points,assistAbort.signal,click,async()=>{
              await rpc('nativeGraphCheck',{writeId});
            });
          }
          const prompt=await readAleksPrompt(document),context=await assistContext(document);
          if(!prompt.fingerprint || context.fingerprint!==message.fingerprint || !emptyParabolaContext(context)) {
            throw Error('El ejercicio o la cuadrícula cambió. Vuelve a leer la actividad antes de dibujar.');
          }
          await drawAleksParabola(document,prompt.fingerprint,points,assistAbort.signal,click);
          return {drawn:true};
        }
        if(message.type==='automationReset' && !simulatorURL(location.href)) {
          if(typeof message.runId!=='string')throw Error('Recorrido inválido');
          submission.reset();automationId=message.runId;return true;
        }
        if(message.type==='automationSubmitChoice' && !simulatorURL(location.href)) {
          if(!automationId || message.runId!==automationId)throw Error('Recorrido detenido o reemplazado.');
          if(typeof message.choiceWriteId!=='string' || typeof message.fingerprint!=='string')throw Error('Selección no autorizada.');
          const keys=assistChoiceKeysSchema.parse(message.keys),writeId=message.choiceWriteId;
          let step=0;
          assistAbort=new AbortController();
          return await submission.submitChoice(message.fingerprint,keys,assistAbort.signal,async()=>{
            await rpc('choiceCheck',{writeId,step:step++});
          });
        }
        if(message.type==='automationSubmit' && !simulatorURL(location.href)) {
          if(!automationId || message.runId!==automationId)throw Error('Recorrido detenido o reemplazado.');
          if(typeof message.fingerprint!=='string' || (typeof message.value!=='string' && !Array.isArray(message.value)))throw Error('Propuesta inválida');
          assistAbort=new AbortController();return await submission.submit(message.fingerprint,message.value,assistAbort.signal,nativeWriter(message.nativeWriteId));
        }
        if(message.type==='automationSubmitQuadratic' && !simulatorURL(location.href)) {
          if(!automationId || message.runId!==automationId)throw Error('Recorrido detenido o reemplazado.');
          if(typeof message.nativeWriteId!=='string' || typeof message.fingerprint!=='string' || typeof message.value!=='string')throw Error('Escritura de exponente no autorizada.');
          const writeId=message.nativeWriteId;
          assistAbort=new AbortController();
          return await submission.submitQuadratic(message.fingerprint,message.value,assistAbort.signal,nativeWriter(writeId)!,
            ()=>rpc('nativeQuadraticCheck',{writeId}));
        }
        if(message.type==='automationNext' && !simulatorURL(location.href)) {
          if(!automationId || message.runId!==automationId)throw Error('Recorrido detenido o reemplazado.');
          assistAbort=new AbortController();await submission.next(assistAbort.signal);return true;
        }
        if(message.type==='assistFill' && !simulatorURL(location.href)) {
          if(typeof message.fingerprint!=='string' || (typeof message.value!=='string' && !Array.isArray(message.value)))throw Error('Propuesta inválida');
          assistAbort=new AbortController();return await fillAssistAnswer(document,message.fingerprint,message.value,assistAbort.signal,nativeWriter(message.nativeWriteId));
        }
        else if(message.type==='start') await controller.start(limitsSchema.parse(message.limits) as Limits,message.authorization);
        else if(message.type==='resume') await controller.resume();
        else throw Error('Comando de adaptador desconocido');
        return true;
      } finally {busy=false;assistAbort=undefined;}
    })().then(data=>reply({ok:true,data,writerVersion:WRITER_VERSION})).catch(error=>reply({ok:false,error:error.message,writerVersion:WRITER_VERSION}));
    return true;
  });
}
