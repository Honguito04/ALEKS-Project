import { parseSupportedAnswer } from './answer-format';
import type { PlotPoint } from './parabola-answer';
import { parseQuadraticAnswer } from './quadratic-answer';

export interface NativeKeyboardDependencies {
  /** Comprueba permiso, sesión, origen y pestaña activa elegida. */
  check:()=>Promise<void>;
  /** Comprueba el editor, foco y enunciado conservados antes de cada carácter. */
  guard:()=>Promise<void>;
  signal:AbortSignal;
}

const writing=new Set<number>();

type InputSession = {
  target: chrome.debugger.Debuggee;
  current: () => void;
  checked: () => Promise<void>;
};
type NativeSessionDependencies = Omit<NativeKeyboardDependencies,'guard'> & {isCurrent?:()=>boolean};

async function withNativeInput<T>(tabId:number,deps:NativeSessionDependencies,device:'teclado'|'ratón',
  operation:(session:InputSession)=>Promise<T>):Promise<T> {
  if(!Number.isInteger(tabId) || tabId<0)throw Error('Pestaña no admitida para la entrada de Chrome.');
  if(writing.has(tabId))throw Error('Ya hay una escritura de teclado en esta pestaña.');
  const target={tabId};let attached=false,detached=false,listenerAdded=false;
  const current=()=>{
    if(deps.signal.aborted || deps.isCurrent?.()===false)throw Error('Operación de entrada cancelada. Revisa ALEKS antes de continuar.');
    if(detached)throw Error(`Chrome desconectó el ${device} de esta pestaña. No se repetirá la operación.`);
  };
  const checked=async()=>{current();await deps.check();current();};
  const onDetach=(source:chrome.debugger.Debuggee)=>{if(source.tabId===tabId)detached=true;};
  writing.add(tabId);
  try {
    await checked();
    chrome.debugger.onDetach.addListener(onDetach);listenerAdded=true;
    try {await chrome.debugger.attach(target,'1.3');attached=true;}
    catch {throw Error(`Chrome no pudo conectar el ${device}. Comprueba el permiso de depuración y cierra DevTools de esta pestaña antes de volver a intentarlo.`);}
    current();
    return await operation({target,current,checked});
  } finally {
    // Nunca desconectar una sesión ajena cuando attach fue rechazado.
    if(listenerAdded)chrome.debugger.onDetach.removeListener(onDetach);
    if(attached && !detached)await chrome.debugger.detach(target).catch(()=>{});
    writing.delete(tabId);
  }
}

const namedKeys = {
  '/': { code:'Slash', windowsVirtualKeyCode:191 },
  ',': { code:'Comma', windowsVirtualKeyCode:188 },
  '.': { code:'Period', windowsVirtualKeyCode:190 },
  '-': { code:'Minus', windowsVirtualKeyCode:189 },
  'x': { code:'KeyX', windowsVirtualKeyCode:88 },
  '^': { code:'Digit6', windowsVirtualKeyCode:54, modifiers:8 },
  '+': { code:'Equal', windowsVirtualKeyCode:187, modifiers:8 },
  ArrowRight: { code:'ArrowRight', windowsVirtualKeyCode:39 },
};

/** Escribe únicamente la gramática autorizada sin enviar Enter. */
export async function typeNativeAnswer(tabId:number,value:string,deps:NativeKeyboardDependencies,format?:'quadratic'):Promise<void> {
  const answer=format==='quadratic'?parseQuadraticAnswer(value):parseSupportedAnswer(value)?.value;
  if(!answer)throw Error('Respuesta no admitida para el teclado de Chrome.');
  // ALEKS usa ^ para entrar en el exponente y flecha derecha para volver a la base.
  const keys=format==='quadratic'?[...answer.slice(0,3),'ArrowRight',...answer.slice(3)]:[...answer];
  await withNativeInput(tabId,deps,'teclado',async({target,current,checked})=>{
    for(const character of keys) {
      await checked();await deps.guard();current();
      const key={key:character,...(namedKeys[character as keyof typeof namedKeys] ??
        {code:`Digit${character}`,windowsVirtualKeyCode:character.charCodeAt(0)})};
      const text=character==='ArrowRight'?{}:{text:character,unmodifiedText:character};
      await checked();
      try {await chrome.debugger.sendCommand(target,'Input.dispatchKeyEvent',{type:'keyDown',...key,...text});}
      catch {throw Error('Chrome no pudo escribir el siguiente carácter. Revisa el recuadro; no se reintentará.');}
      current();await checked();
      try {await chrome.debugger.sendCommand(target,'Input.dispatchKeyEvent',{type:'keyUp',...key});}
      catch {throw Error('Chrome interrumpió el teclado. Revisa la respuesta parcial; no se reintentará.');}
      current();
    }
  });
}

export type NativePlotClick = (locate:()=>Promise<PlotPoint|null>)=>Promise<void>;
export type PaletteTarget = (afterPress:boolean)=>Promise<PlotPoint|null>;

async function dispatchNativeClick({target,current,checked}:InputSession,locate:PaletteTarget,
  kind:'plot'|'palette',skipSelectedPencil=false) {
  const surface=kind==='palette'?'la barra de herramientas':'la cuadrícula';
  await checked();
  const point=await locate(false);
  current();
  if(point===null && skipSelectedPencil)return;
  if(!Array.isArray(point) || point.length!==2 || !point.every(value=>Number.isFinite(value) && value>=0 && value<=32_768)) {
    throw Error(`La posición del clic en ${surface} está fuera de la vista.`);
  }
  const [x,y]=point;
  const mouse={x,y,button:'left',clickCount:1};
  async function confirmPosition(afterPress:boolean) {
    current();
    const latest=await locate(afterPress);
    current();
    if(!latest || latest[0]!==x || latest[1]!==y)throw Error(`Cambió la posición del clic. Revisa ${surface}.`);
  }
  try {await chrome.debugger.sendCommand(target,'Input.dispatchMouseEvent',{x,y,type:'mouseMoved',buttons:0});}
  catch {throw Error(`Chrome no pudo ubicar el puntero sobre ${surface}.`);}
  // El puntero puede activar otra capa antes de pulsar.
  await confirmPosition(false);
  try {await chrome.debugger.sendCommand(target,'Input.dispatchMouseEvent',{...mouse,type:'mousePressed',buttons:1});}
  catch {throw Error(`Chrome no pudo pulsar en ${surface}. Revisa ALEKS antes de continuar.`);}
  await checked();
  if(kind==='palette')await confirmPosition(true);
  try {await chrome.debugger.sendCommand(target,'Input.dispatchMouseEvent',{...mouse,type:'mouseReleased',buttons:0});}
  catch {throw Error('Chrome interrumpió el clic. Revisa ALEKS antes de continuar.');}
  current();
}

/** La posición se obtiene del documento ALEKS autorizado en cada fase. */
export function clickNativePalette(tabId:number,locate:PaletteTarget,deps:NativeSessionDependencies) {
  return withNativeInput(tabId,deps,'ratón',session=>dispatchNativeClick(session,locate,'palette'));
}

/** Mantiene una sola sesión para el lápiz, los cinco puntos y la curva. */
export function withNativePlot<T>(tabId:number,deps:NativeSessionDependencies,
  draw:(click:NativePlotClick,check:()=>Promise<void>)=>Promise<T>) {
  return withNativeInput(tabId,deps,'ratón',session=>{
    let count=0;
    return draw(locate=>{
      if(++count>7)throw Error('Se alcanzó el límite de clics del dibujo.');
      return dispatchNativeClick(session,locate,'plot',count===1);
    },session.checked);
  });
}
