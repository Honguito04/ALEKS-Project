import { z } from 'zod';
import { assistContextSchema,assistProviderCalls,assistResultSchema,type AssistView } from './shared';
import { automationProposalMessages,proposalFillMessages } from './assist-readiness';
import { selectedChoiceKeys } from './choice-answer';

export const automationLimitsSchema=z.object({
  maxExercises:z.number().int().min(1).max(100),
  maxMinutes:z.number().int().min(1).max(120),
  maxAICalls:z.number().int().min(1).max(100)
}).strict();
export type AutomationLimits=z.infer<typeof automationLimitsSchema>;
export type AutomationPhase='LEYENDO'|'RESOLVIENDO'|'LISTO'|'ENVIANDO'|'CORRECTA'|'AVANZANDO'|'DETENIDO'|'COMPLETADO';
export interface AutomationView {
  id:string;phase:AutomationPhase;active:boolean;busy:boolean;canContinue:boolean;accepted:number;aiCalls:number;
  started:number;limits:AutomationLimits;message:string;answer?:string;
}
export interface AutomationDependencies {
  canSubmitParabola?:boolean;
  canSubmitChoices?:boolean;
  canLimitProviderCalls?:boolean;
  now():number;
  solve(maxProviderCalls:number):Promise<AssistView>;
  submit(proposal:AssistView):Promise<unknown>;
  next():Promise<unknown>;
  cancel():Promise<unknown>;
  save(view:AutomationView):Promise<unknown>;
}

/** Cada llamada realiza solamente una fase. El panel solicita la siguiente;
 * no hay un bucle perpetuo en el worker ni recuperación automática de envíos.
 * El adaptador DOM debe vincular la aceptación a su entrega y comprobar el
 * cambio de ejercicio al avanzar. Esta clase nunca considera correcto un
 * resultado por haber sido propuesto o verificado matemáticamente por la IA.
 */
export class AleksAutomation {
  private state:AutomationView;
  private proposal?:AssistView;
  private submitted=new Set<string>();
  private saving:Promise<unknown>=Promise.resolve();
  private locked=false;

  constructor(limits:AutomationLimits,private deps:AutomationDependencies,seed?:AssistView) {
    const parsed=automationLimitsSchema.parse(limits);
    this.state={id:crypto.randomUUID(),phase:'LEYENDO',active:true,busy:false,canContinue:false,accepted:0,aiCalls:0,
      started:deps.now(),limits:parsed,message:'Preparado para resolver el ejercicio actual.'};
    // La propuesta ya obtenida no consume una consulta nueva de esta sesión.
    if(seed)this.acceptProposal(seed);
  }

  get view():AutomationView {return {...this.state,limits:{...this.state.limits}};}

  private get minimumProviderCalls() {return this.deps.canLimitProviderCalls?1:2;}

  private acceptProposal(raw:AssistView) {
    const proposal:AssistView={id:raw.id,context:assistContextSchema.parse(raw.context),result:assistResultSchema.parse(raw.result)};
    if(proposal.context.fingerprint!==proposal.result.fingerprint)throw Error('La propuesta no corresponde al ejercicio leído.');
    if(this.submitted.has(proposal.context.fingerprint))throw Error('Este ejercicio ya se envió en el recorrido. No se repetirá la entrega.');
    if(proposal.result.proposal.status!=='proposed') {
      const detail=proposal.result.proposal;
      throw Error(`${detail.status==='needs_context'?'Falta información':'El modelo no obtuvo una solución utilizable'}: ${detail.explanation} ${detail.missing_information.join(' ')}`.trim());
    }
    if(proposal.context.choice && !this.deps.canSubmitChoices)throw Error('Este recorrido no admite opciones de selección.');
    const blockers=this.deps.canSubmitParabola?automationProposalMessages(proposal):proposalFillMessages(proposal);
    if(blockers.length)throw Error(blockers.join(' '));
    const choiceKeys=selectedChoiceKeys(proposal);
    if(proposal.context.choice && !choiceKeys)throw Error('La propuesta no identifica una selección compatible.');
    this.proposal=proposal;
    this.state.phase='LISTO';this.state.answer=choiceKeys ? `Opciones ${choiceKeys.map(key=>key.slice('option_'.length)).join(', ')}`
      : proposal.context.fields.map((field,index)=>{
      const answer=proposal.result.proposal.answers.find(answer=>answer.field_key===field.key)!;
      const value=answer.value+(answer.unit?' '+answer.unit:'');
      if(proposal.context.fields.length===1)return value;
      const label=/^P\([A-Z]\)/u.exec(field.label)?.[0] || `Recuadro ${index+1}`;
      return `${label}: ${value}`;
    }).join('; ');
    this.state.message=choiceKeys ? 'Propuesta preparada. Se comprobarán las opciones marcadas antes de verificar.'
      : proposal.context.fill_blockers.includes('graph_editor')?
      'Propuesta preparada. Se marcarán los cinco puntos y se comprobará la curva antes de verificar.':
      'Propuesta preparada. El siguiente paso escribirá cada respuesta y pulsará Verificar o Entregar.';
  }

  private guard() {
    if(!this.state.active)throw Error('Recorrido detenido.');
    if(this.deps.now()>=this.state.started+this.state.limits.maxMinutes*60_000)throw Error('Se alcanzó el límite de tiempo. Revisa el estado del ejercicio antes de iniciar otra sesión.');
  }

  private persist() {
    const snapshot=this.view;
    // Serializa las escrituras: una operación anterior no puede guardar un
    // estado activo después del estado detenido durante una cancelación.
    const pending=this.saving.then(()=>this.deps.save(snapshot));
    this.saving=pending.catch(()=>{});
    return pending;
  }

  private async phase(phase:AutomationPhase,message:string) {
    this.guard();this.state.phase=phase;this.state.message=message;
    await this.persist();this.guard();
  }

  async stop(message='Recorrido detenido. No se iniciarán más entregas.'):Promise<AutomationView> {
    this.state.active=false;this.state.canContinue=false;this.state.phase='DETENIDO';this.state.message=message;
    this.proposal=undefined;
    await Promise.allSettled([Promise.resolve().then(()=>this.deps.cancel()),this.persist()]);
    return this.view;
  }

  private async complete(message:string,canContinue=false) {
    this.state.active=false;this.state.canContinue=canContinue;this.state.phase='COMPLETADO';this.state.message=message;
    this.proposal=undefined;
    await this.persist();
  }

  /** Amplía un recorrido vivo que conservó una entrega aceptada sin avanzar.
   * Los máximos de ejercicios y llamadas siguen siendo totales del recorrido;
   * el tiempo se renueva por esta acción explícita. No recupera estados de
   * storage ni una entrega cancelada: next() revalida la evidencia del DOM.
   */
  async continue(limits:AutomationLimits):Promise<AutomationView> {
    if(this.locked || this.state.busy || this.state.active || this.state.phase!=='COMPLETADO' || !this.state.canContinue) {
      throw Error('No hay una respuesta confirmada disponible para continuar este recorrido.');
    }
    const parsed=automationLimitsSchema.parse(limits);
    if(parsed.maxExercises<=this.state.accepted)throw Error(`Aumenta el máximo de ejercicios por encima de ${this.state.accepted} para continuar.`);
    const requiredCalls=this.state.aiCalls+this.minimumProviderCalls;
    if(parsed.maxAICalls<requiredCalls)throw Error(`Aumenta el máximo de llamadas IA a ${requiredCalls} o más para consultar el siguiente ejercicio.`);
    // La validación anterior no altera la finalización ni consume su avance.
    this.locked=true;this.state.busy=true;
    this.state.limits=parsed;this.state.started=this.deps.now();
    this.state.active=true;this.state.canContinue=false;this.state.phase='CORRECTA';
    this.state.message='Continuación preparada desde la respuesta confirmada. Se comprobará Siguiente antes de avanzar.';
    try {
      await this.persist();this.guard();
    } catch(error) {
      if(this.state.active)await this.stop(error instanceof Error?error.message:'No se pudo preparar la continuación.');
    } finally {
      this.state.busy=false;
      try {await this.persist();} catch {
        if(this.state.active)await this.stop('No se pudo guardar la continuación. Se detuvo sin avanzar.');
      }
      this.locked=false;
    }
    return this.view;
  }

  async step():Promise<AutomationView> {
    if(this.locked || !this.state.active)return this.view;
    this.locked=true;this.state.busy=true;
    const remaining=this.state.started+this.state.limits.maxMinutes*60_000-this.deps.now();
    const timer=setTimeout(()=>{void this.stop('Se alcanzó el límite de tiempo. La operación fue cancelada; revisa el ejercicio.');},Math.max(0,remaining));
    try {
      this.guard();
      if(this.state.phase==='LEYENDO') {
        const availableCalls=this.state.limits.maxAICalls-this.state.aiCalls;
        if(availableCalls<this.minimumProviderCalls) {
          await this.complete('Límite de consultas alcanzado. Aumenta el máximo de llamadas IA para consultar otro ejercicio.');
        } else {
          // Conserva la reserva si se pierde la respuesta del servidor.
          const reservedCalls=Math.min(2,availableCalls);
          this.state.aiCalls+=reservedCalls;
          await this.phase('RESOLVIENDO','Consultando el ejercicio con el proveedor de IA…');
          let proposal:AssistView;
          try {proposal=await this.deps.solve(reservedCalls);}
          catch(error) {
            const calls=error && typeof error==='object' && 'providerCalls' in error?error.providerCalls:undefined;
            if(typeof calls==='number' && Number.isInteger(calls) && calls>=0 && calls<=2)this.state.aiCalls+=calls-reservedCalls;
            throw error;
          }
          this.guard();
          const result=assistResultSchema.parse(proposal.result);
          const usedCalls=assistProviderCalls(result);
          this.state.aiCalls+=usedCalls-reservedCalls;
          if(usedCalls>reservedCalls)throw Error('El servidor superó el límite autorizado de consultas IA. El recorrido se detuvo antes de entregar.');
          this.acceptProposal(proposal);await this.persist();this.guard();
        }
      } else if(this.state.phase==='LISTO') {
        if(!this.proposal)throw Error('No queda una propuesta vigente para entregar.');
        const proposal=this.proposal;
        await this.phase('ENVIANDO',proposal.context.choice ? 'Marcando y comprobando las opciones antes de verificar en ALEKS…'
          : proposal.context.fill_blockers.includes('graph_editor')?
          'Dibujando y comprobando la parábola antes de verificar en ALEKS…':
          'Escribiendo y comprobando las respuestas antes de verificar en ALEKS…');
        this.submitted.add(proposal.context.fingerprint);this.proposal=undefined;
        const result=await this.deps.submit(proposal);this.guard();
        if(!result || typeof result!=='object' || !('status' in result) || result.status!=='accepted') {
          throw Error('ALEKS no confirmó que la entrega fuera correcta. No se avanzará ni se repetirá la respuesta.');
        }
        this.state.accepted++;
        if(this.state.accepted>=this.state.limits.maxExercises)await this.complete(`Límite de ejercicios alcanzado (${this.state.accepted}/${this.state.limits.maxExercises}). ALEKS confirmó «Correcta». Aumenta el máximo y pulsa Continuar desde la respuesta correcta para seguir.`,true);
        else await this.phase('CORRECTA','ALEKS confirmó «Correcta» para esta entrega. Preparado para avanzar.');
      } else if(this.state.phase==='CORRECTA') {
        if(this.state.aiCalls+this.minimumProviderCalls>this.state.limits.maxAICalls) {
          await this.complete('Límite de consultas alcanzado. Se conserva la respuesta correcta: aumenta el máximo de llamadas IA y pulsa Continuar desde la respuesta correcta.',true);
        } else {
          this.state.canContinue=false;
          await this.phase('AVANZANDO','Abriendo el siguiente ejercicio…');
          await this.deps.next();this.guard();
          delete this.state.answer;
          await this.phase('LEYENDO','Nuevo ejercicio reconocido. Preparado para resolver.');
        }
      } else throw Error('La operación anterior no terminó. No se repetirá automáticamente.');
    } catch(error) {
      if(this.state.active)await this.stop(error instanceof Error?error.message:'No se pudo completar el recorrido. Revisa la pestaña.');
    } finally {
      clearTimeout(timer);this.state.busy=false;
      try {await this.persist();} catch {
        if(this.state.active)await this.stop('No se pudo guardar el estado del recorrido. Se detuvo para evitar repetir una entrega.');
      }
      this.locked=false;
    }
    return this.view;
  }
}
