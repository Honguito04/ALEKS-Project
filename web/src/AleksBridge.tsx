import { WRITER_VERSION,UPDATE_WRITER_MESSAGE } from '../../extension/src/writer-version';
import { useEffect, useRef, useState, type MutableRefObject } from 'react';
import { z } from 'zod';
import type { AssistContext, AssistView, ResponseControls } from '../../extension/src/shared';
import type { AutomationView } from '../../extension/src/aleks-automation';
import { MAX_ASSIST_FIELDS, assistContextSchema, assistResultSchema } from '../../extension/src/shared';
import { automationLimitsSchema } from '../../extension/src/aleks-automation';
import { fillBlockerMessages, automationProposalMessages } from '../../extension/src/assist-readiness';
import { drawableParabola, emptyParabolaContext } from '../../extension/src/parabola-answer';
import { choiceAvailable, proposedChoiceKeys, selectedChoiceKeys } from '../../extension/src/choice-answer';
import { provedQuadratic } from '../../extension/src/quadratic-answer';
import { visualAutomationBlocker } from '../../extension/src/aleks-visual';
import { applicablePalettePlan } from '../../extension/src/palette-plan';
import { visualToolCatalog } from '../../extension/src/aleks-tool-catalog';
import './bridge.css';

const EXTENSION_ID = 'fjjgjakbpjhhegekcjogilmfheaicjge';
const PORT_NAME = 'aleks-web-bridge-v1';
const controlLabels: Record<keyof ResponseControls, string> = {
  text_fields: 'campos de entrada', selection: 'casillas o radios', menus: 'menús desplegables',
  tables: 'tablas o cuadrículas', graphics: 'superficies gráficas', sliders: 'controles de ajuste',
  draggable: 'elementos arrastrables', frames: 'marcos'
};
type Visual = NonNullable<AssistView['result']['visual']>;
const visualFamilies: Record<Visual['family'], string> = {
  numeric: 'Recuadros numéricos', quadratic: 'Expresión cuadrática', choice: 'Opciones de respuesta',
  graph: 'Cuadrícula para graficar', unsupported: 'Otro formato de respuesta', unknown: 'Sin confirmar'
};
type Tab = { id: number; title: string; active?: boolean };
type Snapshot = { connected: boolean; writerVersion?: string; tab?: Tab; context?: AssistContext; proposal?: AssistView;
  automation?: AutomationView; providerCalls?: number; providerCallsUncertain?: boolean; interrupted?: string };
type Api = <T>(path: string, method?: string, body?: unknown) => Promise<T>;
type Pending = { resolve(value: unknown): void; reject(reason: Error): void; timer: ReturnType<typeof setTimeout> };
type IssuedCapability = { id: string; csrf: string };
const tabSchema = z.object({ id: z.number().int().nonnegative(), title: z.string().max(500), active: z.boolean().optional() }).strict();
const proposalSchema = z.object({ id: z.uuid(), context: assistContextSchema, result: assistResultSchema }).strict();
const conciseFieldLabel = (label: string) =>
  /^(?:P\([A-Z]\)|Recuadro\s+\d+)(?=\s|:|$)/u.exec(label)?.[0] ?? label.replace(/[.：:]\s*$/u, '');
const automationSchema = z.object({ id: z.uuid(), phase: z.enum(['LEYENDO', 'RESOLVIENDO', 'LISTO', 'ENVIANDO', 'CORRECTA', 'AVANZANDO', 'DETENIDO', 'COMPLETADO']),
  active: z.boolean(), busy: z.boolean(), canContinue: z.boolean(), accepted: z.number().int().min(0).max(100), aiCalls: z.number().int().min(0).max(100),
  started: z.number(), limits: automationLimitsSchema, message: z.string().max(4000), answer: z.string().max(500).optional() }).strict();
const snapshotSchema = z.object({ connected: z.boolean(), writerVersion:z.string().max(40).optional(), tab: tabSchema.optional(), context: assistContextSchema.optional(),
  proposal: proposalSchema.optional(), automation: automationSchema.optional(), providerCalls: z.number().int().nonnegative().optional(), providerCallsUncertain: z.boolean().optional(), interrupted: z.string().max(1000).optional() }).strict();

export default function AleksBridge({ userId, csrfToken, request, disconnectRef, suspended }: {
  userId: string; csrfToken: string; request: Api; disconnectRef: MutableRefObject<(() => void) | null>; suspended: boolean;
}) {
  const port = useRef<chrome.runtime.Port | null>(null);
  const pending = useRef(new Map<string, Pending>());
  const lifecycle = useRef(0);
  const action = useRef(0);
  const issued = useRef<IssuedCapability | null>(null);
  const api = useRef(request); api.current = request;
  const csrf = useRef(csrfToken); csrf.current = csrfToken;
  const [connected, setConnected] = useState(false);
  const [tabs, setTabs] = useState<Tab[]>([]);
  const [selected, setSelected] = useState('');
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [expires, setExpires] = useState<number | null>(null);
  const [busy, setBusy] = useState('');
  const [notice, setNotice] = useState('Conecta la extensión para trabajar sobre una pestaña ALEKS concreta.');
  const [error, setError] = useState('');
  const [startDiagnosis, setStartDiagnosis] = useState('');
  const [nativeKeyboard, setNativeKeyboard] = useState(false);
  const [includeImage, setIncludeImage] = useState(false);
  const [authorized, setAuthorized] = useState(false);
  const [limits, setLimits] = useState({ maxExercises: '1', maxMinutes: '5', maxAICalls: '2', customizedAICalls: false });

  function updateLimit(key: 'maxExercises' | 'maxMinutes' | 'maxAICalls', value: string) {
    setLimits(previous => {
      const next = { ...previous, [key]: value };
      if (key === 'maxAICalls') next.customizedAICalls = true;
      if (key === 'maxExercises' && !next.customizedAICalls) {
        const exercises = Number(value);
        if (Number.isInteger(exercises) && exercises >= 1 && exercises <= 100) {
          next.maxAICalls = String(Math.min(100, exercises * 2));
        }
      }
      return next;
    });
    setAuthorized(false);
  }

  function revoke(capability: IssuedCapability | null) {
    if (!capability) return;
    void fetch('/web-api/bridge-token', { method: 'DELETE', credentials: 'same-origin',
      headers: { 'X-CSRF-Token': capability.csrf, 'Content-Type': 'application/json' },
      body: JSON.stringify({ capability_id: capability.id }), signal: AbortSignal.timeout(10000) }).catch(() => {});
  }

  function disconnect(message = 'Vínculo desconectado. Vuelve a conectar, seleccionar y leer la pestaña; no se reanudará ningún recorrido.') {
    lifecycle.current++; action.current++;
    const current = port.current; port.current = null;
    if (current) {
      try { current.disconnect(); } catch { /* The browser may already have closed it. */ }
    }
    for (const item of pending.current.values()) { clearTimeout(item.timer); item.reject(new Error('El vínculo se desconectó.')); }
    pending.current.clear(); revoke(issued.current); issued.current = null;
    setConnected(false); setTabs([]); setSelected(''); setSnapshot(null); setExpires(null);
    setBusy(''); setAuthorized(false); setNativeKeyboard(false); setIncludeImage(false); setError(''); setStartDiagnosis(''); setNotice(message);
  }

  useEffect(() => {
    disconnectRef.current = () => disconnect('Vínculo detenido por cambio de sesión. No se reanudará automáticamente.');
    return () => { disconnectRef.current = null; disconnect(); };
  }, [userId, csrfToken]);

  function command<T>(name: string, values: Record<string, unknown> = {}): Promise<T> {
    const current = port.current;
    if (!current) return Promise.reject(new Error('Conecta de nuevo la extensión.'));
    const requestId = crypto.randomUUID();
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        pending.current.delete(requestId);
        disconnect('La extensión dejó de responder. El estado anterior ya no es válido; vuelve a vincular la pestaña.');
        reject(new Error('Se agotó la espera de la extensión.'));
      }, name === 'preview' || (name === 'read' && values.includeImage === true) ? 270000 : name === 'applyTools' ? 120000 : 20000);
      pending.current.set(requestId, { resolve: value => resolve(value as T), reject, timer });
      try { current.postMessage({ requestId, command: name, ...values }); }
      catch { clearTimeout(timer); pending.current.delete(requestId); reject(new Error('No se pudo enviar la orden a la extensión.')); }
    });
  }

  function receive(value: unknown, epoch: number) {
    if (epoch !== lifecycle.current || !value || typeof value !== 'object') return;
    const message = value as { requestId?: string; ok?: boolean; value?: unknown; error?: unknown; event?: string };
    if (message.event === 'progress' && message.value && typeof message.value === 'object') {
      const state = snapshotSchema.safeParse(message.value);
      if (!state.success) { disconnect('La extensión devolvió un estado incompatible. Actualízala antes de volver a vincular.'); return; }
      if (state.data.writerVersion!==WRITER_VERSION) { disconnect(`La versión de la extensión cambió. ${UPDATE_WRITER_MESSAGE}`); return; }
      if (!state.data.connected) { disconnect(); return; }
      setSnapshot(state.data); return;
    }
    if (typeof message.requestId !== 'string') return;
    const item = pending.current.get(message.requestId);
    if (!item) return;
    clearTimeout(item.timer); pending.current.delete(message.requestId);
    if (message.ok === true) item.resolve(message.value);
    else item.reject(new Error(message.error==='Comando del puente no admitido.' ? `La extensión conectada no reconoce esta versión de la web. ${UPDATE_WRITER_MESSAGE}` : typeof message.error === 'string' ? message.error : 'La extensión rechazó la orden. Vuelve a leer la pestaña.'));
  }

  async function connect() {
    const epoch = lifecycle.current; const operation = ++action.current;
    setBusy('connect'); setError(''); setNotice('Comprobando sesión y extensión…');
    try {
      if (typeof chrome === 'undefined' || !chrome.runtime?.connect) {
        throw new Error('Para automatizar ejercicios, abre Aleks Project en Chrome de escritorio con la extensión instalada.');
      }
      const issuingCsrf = csrf.current;
      const capability = await api.current<{ token: string; capability_id: string; expires_at: number; user: { id: string } }>('/bridge-token', 'POST');
      const issuedCapability = { id: capability.capability_id, csrf: issuingCsrf };
      if (epoch !== lifecycle.current) {
        revoke(issuedCapability);
        return;
      }
      issued.current = issuedCapability;
      if (capability.user.id !== userId) throw new Error('La cuenta activa cambió. Recarga la página antes de conectar.');
      const current = chrome.runtime.connect(EXTENSION_ID, { name: PORT_NAME }); port.current = current;
      current.onMessage.addListener(message => receive(message, epoch));
      current.onDisconnect.addListener(() => {
        void chrome.runtime.lastError;
        if (port.current === current) disconnect('La extensión se desconectó o no autorizó este sitio. El recorrido queda detenido. Vuelve a conectar y leer la pestaña; no hay reanudación automática.');
      });
      const status = snapshotSchema.parse(await command<Snapshot>('connect', { token: capability.token, writerVersion:WRITER_VERSION }));
      if(status.writerVersion!==WRITER_VERSION)throw new Error(`La extensión conectada es anterior o incompatible con la web ${WRITER_VERSION}. ${UPDATE_WRITER_MESSAGE}`);
      if (!status.connected) throw new Error('La extensión no confirmó la vinculación.');
      if (epoch !== lifecycle.current) return;
      setSnapshot(status); setConnected(true); setExpires(capability.expires_at);
      const available = z.array(tabSchema).max(1000).parse(await command<Tab[]>('list'));
      if (epoch !== lifecycle.current) return;
      setTabs(available); setSelected('');
      setNotice(available.length ? 'Extensión conectada. Elige y vincula una pestaña ALEKS.' : 'Extensión conectada. Abre tu ejercicio en ALEKS y pulsa Actualizar pestañas.');
    } catch (reason) {
      if (epoch === lifecycle.current) {
        const detail = reason instanceof Error ? reason.message : 'No se pudo conectar la extensión.';
        disconnect(); setError(detail);
      }
    } finally { if (operation === action.current) setBusy(''); }
  }

  async function perform(name: string, values: Record<string, unknown> = {}) {
    const epoch = lifecycle.current; const operation = ++action.current;
    setBusy(name); setError(''); setStartDiagnosis(''); setNotice('');
    if (['read', 'preview', 'draw', 'applyTools', 'start'].includes(name)) setAuthorized(false);
    if (['read', 'preview', 'applyTools'].includes(name)) setSnapshot(previous => previous ? { ...previous, proposal: undefined } : previous);
    try {
      if (name === 'list') {
        const available = z.array(tabSchema).max(1000).parse(await command<Tab[]>(name));
        if (epoch === lifecycle.current && operation === action.current) {
          setTabs(available); setNotice(available.length ? 'Pestañas actualizadas.' : 'No hay pestañas ALEKS disponibles. Abre el ejercicio en Chrome.');
        }
      } else {
        const raw = await command<unknown>(name, values);
        const value = name === 'read' ? z.object({ context: assistContextSchema, proposal: proposalSchema.optional() }).strict().parse(raw)
          : name === 'preview' ? z.object({ proposal: proposalSchema }).strict().parse(raw)
          : name === 'start' ? z.object({ automation: automationSchema }).strict().parse(raw) : snapshotSchema.parse(raw);
        if (epoch !== lifecycle.current || operation !== action.current) return;
        setSnapshot(previous => {
          if (['bind', 'draw', 'applyTools', 'status', 'stop'].includes(name)) return value as Snapshot;
          const update = value as Partial<Snapshot>;
          return { ...previous, ...update,
            ...(name === 'read' ? { proposal: update.proposal } : {}),
            context: update.context ?? update.proposal?.context ?? previous?.context, connected: true };
        });
        if (name === 'bind' || name === 'read' || name === 'stop' || name === 'draw') setAuthorized(false);
        if (name === 'bind') { setNativeKeyboard(false); setIncludeImage(false); }
        setNotice(name === 'bind' ? 'Pestaña vinculada. Lee la actividad antes de consultar.'
          : name === 'read' && values.includeImage === true ? 'Actividad leída. Revisa el análisis visual y la propuesta antes de autorizar un recorrido.'
          : name === 'read' ? 'Actividad leída por la extensión. Comprueba enunciado, campos y formato.'
          : name === 'preview' ? 'Vista previa lista. No se ha escrito ni enviado ninguna respuesta.'
          : name === 'draw' ? 'ALEKS mostró los cinco puntos y la curva. Pulsa Verificar en ALEKS para entregar.'
          : name === 'applyTools' ? 'Respuesta escrita en el recuadro. Revísala en la pestaña ALEKS y pulsa Verificar allí para entregarla.'
          : name === 'start' ? 'Recorrido autorizado. Chrome activará ALEKS; mantén esa pestaña enfocada.'
          : name === 'stop' ? 'Se solicitó detener el recorrido y cancelar las consultas pendientes.' : 'Estado actualizado.');
      }
    } catch (reason) {
      if (epoch === lifecycle.current && operation === action.current) {
        if (name === 'read' || name === 'applyTools') setSnapshot(previous => previous ? { ...previous, context: undefined, proposal: undefined } : previous);
        setError(reason instanceof Error ? reason.message : 'La extensión rechazó la orden.');
      }
    } finally { if (operation === action.current) setBusy(''); }
  }

  const context = snapshot?.context;
  const currentProposal = snapshot?.proposal;
  const proposal = currentProposal?.context.fingerprint === context?.fingerprint && Boolean(currentProposal?.result.visual) === includeImage
    ? currentProposal : undefined;
  const visual = proposal?.result.visual;
  const palettePlan = applicablePalettePlan(proposal);
  const visualBlocker = visualAutomationBlocker(proposal);
  const automation = snapshot?.automation;
  const choice = context?.choice;
  const graphing = context?.fill_blockers.includes('graph_editor');
  const readyGraph = context && emptyParabolaContext(context);
  const canDraw = Boolean(readyGraph && !visualBlocker && context.fingerprint === proposal?.context.fingerprint && drawableParabola(proposal));
  const eligible = Boolean(context && context.fields.length <= MAX_ASSIST_FIELDS && !context.diagram_required &&
    (context.can_fill_integer || context.can_fill_fraction) && !context.fill_blockers.length);
  const power = context?.power_control;
  const readyQuadratic = Boolean(context?.can_fill_quadratic);
  const quadraticValue = provedQuadratic(proposal);
  const canWriteQuadratic = readyQuadratic && context?.fingerprint === proposal?.context.fingerprint && Boolean(quadraticValue);
  const readyChoice = Boolean(context && choiceAvailable(context));
  const canSelect = Boolean(readyChoice && context?.fingerprint === proposal?.context.fingerprint && selectedChoiceKeys(proposal));
  const choicePreviewKeys = proposedChoiceKeys(proposal);
  let blockers = proposal ? automationProposalMessages(proposal) : context?.fill_blockers.map(reason => fillBlockerMessages[reason]) ?? [];
  if (graphing && context) {
    blockers = context.fill_blockers.filter(reason => reason !== 'graph_editor').map(reason => fillBlockerMessages[reason]);
    if (!blockers.length) {
      if (context.diagram_required) blockers.push(fillBlockerMessages.diagram_required);
      else if (!readyGraph) blockers.push('Si ya hay puntos o una curva, vacía la cuadrícula y vuelve a leer la actividad. El recorrido requiere una cuadrícula compatible.');
      else if (!proposal || context.fingerprint !== proposal.context.fingerprint) blockers.push('Consulta la vista previa del ejercicio actual para autorizar el recorrido de la parábola.');
      else if (visualBlocker) blockers.push(visualBlocker);
      else if (!canDraw) blockers.push('La vista previa debe confirmar los cinco puntos a partir de la ecuación para habilitar el recorrido.');
    }
  } else if (readyChoice && !canSelect && !blockers.length) {
    blockers = ['Consulta la vista previa para revisar las opciones antes de autorizar.'];
  } else if (readyQuadratic && !canWriteQuadratic && !blockers.length) {
    blockers = [fillBlockerMessages.quadratic_answer];
  } else if (snapshot?.tab && !context) {
    blockers = ['Lee la actividad ALEKS para habilitar el recorrido.'];
  }
  if (includeImage && !visual && !blockers.length) blockers.push('Lee la actividad con capturas automáticas antes de autorizar.');
  const canRun = (choice ? canSelect : graphing ? canDraw : power ? canWriteQuadratic : eligible) && blockers.length === 0;
  const useNativeControls = Boolean(graphing || choice || palettePlan) || nativeKeyboard;
  const format = choice ? `${choice.options.length} opciones · ${choice.mode === 'single' ? 'selección única' : 'selección múltiple'}`
    : graphing ? (readyGraph ? 'Cuadrícula vacía compatible con el trazado' : 'Cuadrícula ocupada o incompatible con el trazado')
    : power ? 'Expresión cuadrática'
    : eligible ? (context!.fields.length > 1 ? `${context!.fields.length} recuadros vacíos compatibles` : 'Recuadro vacío compatible') : 'Escritura automática bloqueada';
  const answerRows = proposal?.context.fields.flatMap(field => {
    const answer = proposal.result.proposal.answers.find(answer => answer.field_key === field.key);
    return answer ? [{ field, answer, label: conciseFieldLabel(field.label) }] : [];
  }) ?? [];
  const numericLimits = { maxExercises: Number(limits.maxExercises), maxMinutes: Number(limits.maxMinutes), maxAICalls: Number(limits.maxAICalls) };
  const validLimits = Number.isInteger(numericLimits.maxExercises) && numericLimits.maxExercises >= 1 && numericLimits.maxExercises <= 100 &&
    Number.isInteger(numericLimits.maxMinutes) && numericLimits.maxMinutes >= 1 && numericLimits.maxMinutes <= 120 &&
    Number.isInteger(numericLimits.maxAICalls) && numericLimits.maxAICalls >= 1 && numericLimits.maxAICalls <= 100;
  const running = Boolean(automation?.active);
  const unsupported = Boolean(context && !eligible && !readyChoice && !readyGraph && !readyQuadratic);
  const powerStatus = power && (power.visible === 1 && power.enabled === 1 ? 'Detectado' :
    power.visible > 1 ? 'Varios botones visibles' : power.visible === 1 ? 'Sin habilitar' : 'No detectado');
  const controls = context?.response_controls;
  const controlSummary = controls ? (Object.keys(controlLabels) as (keyof ResponseControls)[])
    .filter(kind => controls[kind]).map(kind => `${controlLabels[kind]} (${controls[kind]})`).join(' · ') : '';
  const canPreview = includeImage || (context && !context.fill_blockers.includes('choice_unrecognized') &&
    !(choice && context.diagram_required));
  function startRun() {
    if (suspended || !snapshot?.tab || busy || running || !authorized || !validLimits) return;
    if (!context || !canRun || !useNativeControls) {
      const detail = !context ? error || 'Lee la actividad ALEKS y vuelve a intentar.'
        : !canRun ? [...blockers, context.choice_diagnostic?.reason].filter(Boolean).join(' ') || 'El formato de respuesta aún no es compatible con el recorrido.'
        : 'Activa «Usar teclado de Chrome» para escribir en los recuadros.';
      setStartDiagnosis(detail);
      return;
    }
    void perform('start', { fingerprint: context.fingerprint, limits: numericLimits, nativeKeyboard: true,
      ...(includeImage ? { includeImage: true } : {}), ...(proposal ? { proposalId: proposal.id } : {}) });
  }
  async function copyDiagnostic() {
    if (!context) return;
    const report = { version: WRITER_VERSION, blockers: context.fill_blockers, diagram: context.diagram_required,
      fields: context.fields.length, graph: Boolean(graphing), selectionMode: choice?.mode,
      options: choice?.options.length, choice: context.choice_diagnostic, responseControls: controls, powerControl: power,
      visual: visual && { status: visual.status, family: visual.family, field_count: visual.field_count, option_count: visual.option_count, tools: visual.tools } };
    try {
      await navigator.clipboard.writeText(JSON.stringify(report, null, 2));
      setNotice('Diagnóstico copiado. Puedes compartirlo sin el HTML de la página.');
    } catch {
      setError('El navegador no permitió copiar el diagnóstico.');
    }
  }

  return <section className="card bridge-card" aria-labelledby="bridge-title">
    <fieldset disabled={suspended}>
    <div className="section-heading"><div><span className="step-label">EXTENSIÓN / ALEKS</span><h2 id="bridge-title">Trabaja en tu pestaña ALEKS</h2></div><span className={`bridge-badge ${connected ? 'is-connected' : ''}`}>{connected ? 'Conectada' : 'Sin vínculo'}</span></div>
    <p className="muted">La web controla únicamente la pestaña que vincules. La extensión lee el ejercicio y ejecuta las acciones autorizadas. Las consultas usan tu cuenta y sus cuotas en la nube.</p>
    <p className="field-help">Web {WRITER_VERSION}{snapshot?.writerVersion ? ` · Extensión ${snapshot.writerVersion}` : ''}</p>
    {error && <p className="message error" role="alert">{error}</p>}
    <p className={notice ? 'message status bridge-status' : 'bridge-status'} role="status" aria-live="polite">{notice}</p>
    {!connected ? <div className="bridge-connect"><button className="secondary" disabled={Boolean(busy)} onClick={() => void connect()}>{busy ? 'Conectando extensión…' : 'Conectar extensión ALEKS'}</button><p className="field-help">En Chrome de escritorio, abre el panel de Aleks Project y concede los permisos de conexión. Después pulsa Conectar extensión ALEKS.</p></div> : <>
      <div className="bridge-toolbar"><button className="inline-button" disabled={Boolean(busy) || running} onClick={() => void perform('list')}>Actualizar pestañas</button><button className="text-button" onClick={() => disconnect()}>Desvincular extensión</button></div>
      <div className="bridge-tab-picker"><div><label htmlFor="bridge-tab">Pestaña ALEKS que autorizas</label><select id="bridge-tab" value={selected} disabled={Boolean(busy) || running} onChange={event => { setSelected(event.target.value); setAuthorized(false); }}><option value="">Selecciona una pestaña</option>{tabs.map(tab => <option key={tab.id} value={tab.id}>{tab.title || 'ALEKS'} · pestaña {tab.id}{tab.active ? ' (activa)' : ''}</option>)}</select></div><button className="secondary" disabled={!selected || Boolean(busy) || running} onClick={() => void perform('bind', { tabId: Number(selected) })}>Vincular pestaña</button></div>
      {snapshot?.tab && <>
        <p className="bridge-bound">Vinculada: <strong>{snapshot.tab.title || 'ALEKS'}</strong> · pestaña {snapshot.tab.id}</p>
        <label className="check-label"><input type="checkbox" aria-describedby="bridge-visual-help" checked={includeImage} disabled={Boolean(busy) || running}
          onChange={event => { setIncludeImage(event.target.checked); setAuthorized(false); setStartDiagnosis(''); setSnapshot(previous => previous ? { ...previous, proposal: undefined } : previous); }} />Usar capturas automáticas de ALEKS</label>
        <p id="bridge-visual-help" className="field-help">Chrome activa ALEKS al leer o iniciar. Mantén la pestaña vinculada en primer plano durante el recorrido. La web puede enviar la imagen a Gemini para interpretarla. La escritura y la selección requieren autorización y controles comprobables.</p>
        <div className="bridge-actions">
          <button className="secondary" disabled={Boolean(busy) || running} onClick={() => void perform('read', includeImage ? { includeImage: true } : undefined)}>
            {busy === 'read' && includeImage ? 'Analizando captura…' : 'Leer actividad ALEKS'}
          </button>
          <button className="secondary" disabled={!canPreview || Boolean(busy) || running} onClick={() => void perform('preview', { includeImage })}>
            {busy === 'preview' ? 'Preparando vista previa…' : 'Consultar vista previa'}
          </button>
          <button className="inline-button" disabled={Boolean(busy)} onClick={() => void perform('status')}>Actualizar estado</button>
        </div>
      </>}
      {context && <div className="bridge-context"><h3>Actividad observada</h3><p className="bridge-statement">{context.statement}</p><dl className="bridge-diagnostics"><div><dt>Respuestas solicitadas</dt><dd>{context.fields.map(field => field.label).join(' · ')}</dd></div><div><dt>Unidad predefinida</dt><dd>{context.fixed_unit || 'Sin unidad reconocida'}</dd></div><div><dt>Formato</dt><dd>{format}</dd></div>{powerStatus && <div><dt>Botón de potencia</dt><dd>{powerStatus}</dd></div>}{controlSummary && <div><dt>Posibles controles de respuesta</dt><dd>{controlSummary}</dd></div>}<div><dt>Huella de actividad</dt><dd><code>{context.fingerprint}</code></dd></div></dl></div>}
      {choice && <details className="bridge-context"><summary>Opciones leídas en ALEKS</summary><ol>{choice.options.map(option => <li key={option.key}>{option.label}</li>)}</ol></details>}
      {visual && <div className="bridge-context">
        <h3>Análisis de la captura</h3>
        {visual.status === 'uncertain' && <p className="bridge-statement">La captura no permite confirmar el formato de respuesta.</p>}
        <dl className="bridge-diagnostics">
          {visual.status === 'recognized' && <>
            <div><dt>Formato en la imagen</dt><dd>{visualFamilies[visual.family]}</dd></div>
            {visual.field_count > 0 && <div><dt>Recuadros visibles</dt><dd>{visual.field_count}</dd></div>}
            {visual.option_count > 0 && <div><dt>Opciones visibles</dt><dd>{visual.option_count}</dd></div>}
          </>}
          {visual.tools.length > 0 && <div><dt>Herramientas identificadas en la captura</dt><dd>
            <details>
              <summary>{visual.tools.map((tool, index) => {
                const { label, symbol } = visualToolCatalog[tool];
                return <span key={tool}>{index > 0 && ' · '}{symbol !== label && <span aria-hidden="true">{symbol} </span>}{label}</span>;
              })}</summary>
              <ul>{visual.tools.map(tool => <li key={tool}><strong>{visualToolCatalog[tool].label}.</strong> {visualToolCatalog[tool].hint}</li>)}</ul>
            </details>
          </dd></div>}
        </dl>
      </div>}
      {proposal && <div className="bridge-proposal"><p className={`verification-tag ${proposal.result.verified ? 'verified' : 'unverified'}`}>{proposal.result.verified ? 'Resultado comprobado' : 'Propuesta de IA sin verificar'}</p>
        {proposal.context.choice ? choicePreviewKeys && <ul aria-label="Opciones propuestas">{proposal.context.choice.options.filter(option => choicePreviewKeys.includes(option.key)).map(option => <li key={option.key}>{option.label}</li>)}</ul>
          : answerRows.map(({ field, answer, label }) => <p key={field.key}>{answerRows.length > 1 && <span>{label}: </span>}<strong>{quadraticValue ? <>x<sup>2</sup>{quadraticValue.slice(3)}</> : answer.value}</strong> {answer.unit}</p>)}
        <p>{proposal.result.proposal.explanation}</p>{proposal.result.proposal.missing_information.map((information, index) => <p className="field-help" key={index}>{information}</p>)}</div>}
      {canDraw && proposal && <div className="bridge-actions">
        <button className="primary" disabled={Boolean(busy) || running} onClick={() => void perform('draw', { proposalId: proposal.id })}>Dibujar parábola en ALEKS</button>
        <p className="field-help">Chrome activará la pestaña ALEKS. Mantenla visible hasta que aparezca la curva y pulsa Verificar allí para entregar.</p>
      </div>}
      {visual?.guidance?.length ? <section className="bridge-context" aria-labelledby="bridge-guidance">
        <h3 id="bridge-guidance">Pasos sugeridos por Gemini</h3>
        <ol>{visual.guidance.map((instruction, index) => <li key={index}>{instruction}</li>)}</ol>
      </section> : null}
      {palettePlan && proposal && <section className="bridge-context" aria-labelledby="bridge-tool-plan">
        <h3 id="bridge-tool-plan">Pasos que aplicará la extensión</h3>
        <ol>{palettePlan.map((step, index) => <li key={index}>{'digits' in step
          ? <>Escribir <strong>{step.digits}</strong></>
          : <>Pulsar <strong>{proposal.context.palette?.find(button => button.key === step.tool)?.label}</strong> para introducir <strong>{step.insert}</strong></>}
        </li>)}</ol>
        <p id="bridge-apply-help" className="field-help">Chrome activará la pestaña vinculada y usará el depurador para pulsar la barra de herramientas y escribir. Mantén ALEKS en primer plano mientras la extensión comprueba cada paso. Revisa y entrega la respuesta en ALEKS.</p>
        <button className="primary" disabled={Boolean(busy) || running || selected !== String(snapshot?.tab?.id)} aria-describedby="bridge-apply-help"
          onClick={() => void perform('applyTools', { proposalId: proposal.id })}>Aplicar pasos en ALEKS</button>
      </section>}
      <div className="bridge-authorization"><h3>Autoriza un recorrido limitado</h3>
        <p className="field-help">{palettePlan ? 'El recorrido usa los controles nativos de Chrome para aplicar los pasos, comprueba la respuesta, verifica y avanza cuando ALEKS confirma «Correcta».' : choice ? 'El recorrido marca las opciones propuestas y comprueba la selección completa antes de verificar.' : graphing ? 'El recorrido usa la vista previa comprobada para marcar los cinco puntos, dibujar la curva y verificar tras comprobar ambos.' : power ? 'El recorrido comprueba la función completa y su exponente en el recuadro de ALEKS antes de verificar.' : 'El recorrido admite recuadros numéricos, grupos de opciones reconocidos, parábolas, cuadráticas y pasos con herramientas compatibles.'}</p>
        <fieldset disabled={Boolean(busy) || running} className="bridge-limits">{([
          ['maxExercises', 'Máximo de ejercicios', 100], ['maxMinutes', 'Máximo de minutos', 120], ['maxAICalls', 'Máximo de llamadas IA', 100],
        ] as const).map(([key, label, max]) => <div key={key}>
          <label htmlFor={`bridge-${key}`}>{label}</label>
          <input id={`bridge-${key}`} type="number" min="1" max={max} step="1" value={limits[key]}
            aria-describedby={key === 'maxAICalls' ? 'bridge-ai-limit-help' : undefined}
            onChange={event => updateLimit(key, event.target.value)} />
        </div>)}</fieldset>
        <p id="bridge-ai-limit-help" className="field-help">Se sugieren dos llamadas de IA por ejercicio, hasta 100. Puedes ajustar ese máximo. El recorrido puede detenerse antes si alcanza el límite de llamadas o de tiempo.</p>
        {!graphing && !choice && !palettePlan && <label className="check-label"><input type="checkbox" checked={nativeKeyboard} disabled={Boolean(busy) || running} onChange={event => { setNativeKeyboard(event.target.checked); setAuthorized(false); }} />Usar teclado de Chrome en la pestaña vinculada</label>}
        {!startDiagnosis && blockers.length > 0 && <p id="bridge-fill-blockers" className="result-caution">{blockers.join(' ')} {context?.choice_diagnostic?.reason}</p>}
        {(unsupported || (context && startDiagnosis)) && <button className="inline-button" onClick={() => void copyDiagnostic()}>Copiar diagnóstico de controles</button>}
        <label className="check-label"><input type="checkbox" aria-describedby={startDiagnosis ? 'bridge-start-diagnosis' : blockers.length ? 'bridge-fill-blockers' : undefined} checked={authorized} disabled={!snapshot?.tab || Boolean(busy) || running} onChange={event => { setStartDiagnosis(''); setAuthorized(event.target.checked); }} />
          {palettePlan ? 'Autorizo usar las herramientas de ALEKS con el depurador de Chrome, verificar y avanzar en la pestaña vinculada con estos límites'
            : choice ? 'Autorizo seleccionar opciones, verificar y avanzar en la pestaña vinculada con estos límites'
            : graphing ? 'Autorizo dibujar, verificar y avanzar en la pestaña vinculada con los controles nativos de Chrome y estos límites'
            : 'Autorizo escribir, verificar y avanzar en la pestaña vinculada con estos límites'}
        </label>
        <p className="result-caution">Al iniciar, Chrome activa ALEKS. Mantén ALEKS como pestaña enfocada: volver a esta web puede detener el recorrido por sus controles de foco. La extensión ejecuta el recorrido; esta página no lo reanuda por sí sola.</p>
        <div className="bridge-actions"><button className="primary" disabled={!snapshot?.tab || !authorized || !validLimits || Boolean(busy) || running} onClick={startRun}>Autorizar e iniciar recorrido</button><button className="danger" onClick={() => { setAuthorized(false); void perform('stop'); }}>Detener recorrido ALEKS</button></div>
        {startDiagnosis && <p id="bridge-start-diagnosis" className="message error" role="alert"><strong>No se inició el recorrido.</strong> {startDiagnosis}</p>}
      </div>
      {snapshot && <div className="bridge-progress" aria-live="polite">{automation && <><h3>Estado: {automation.phase}</h3><p>{automation.message}</p></>}<dl><div><dt>«Correcta» confirmadas</dt><dd>{automation?.accepted ?? 0}</dd></div><div><dt>Presupuesto IA utilizado o reservado</dt><dd>{automation?.aiCalls ?? 0}</dd></div><div><dt>Llamadas confirmadas de la conexión</dt><dd>{snapshot.providerCallsUncertain ? 'Al menos ' : ''}{snapshot.providerCalls ?? 0}{snapshot.providerCallsUncertain && ' · consumo final sin confirmar'}</dd></div></dl></div>}
      {snapshot?.interrupted && <p className="message error" role="alert">{snapshot.interrupted} No se reanudará automáticamente.</p>}
      {expires && <p className="field-help">El vínculo caduca a las {new Date(expires * 1000).toLocaleTimeString('es', { hour: '2-digit', minute: '2-digit' })}. Al caducar deberás conectar y leer de nuevo.</p>}
    </>}
    </fieldset>
  </section>;
}
