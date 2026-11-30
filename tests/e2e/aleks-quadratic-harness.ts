import { assistContext } from '../../extension/src/aleks-assist';
import { readQuadraticEditor } from '../../extension/src/aleks-power-editor';
import { AleksSubmission } from '../../extension/src/aleks-submission';
import { typeNativeAnswer } from '../../extension/src/native-keyboard';

type Mode = 'normal' | 'flat-power' | 'lost-focus' | 'changed-after-fill';

declare global {
  interface Window {
    nativeQuadraticCommand(method:string,params:Record<string,unknown>):Promise<void>;
    runQuadraticSubmission(mode?:Mode):Promise<unknown>;
  }
}

// Un editor sintético dibuja solo los eventos confiables que Chromium emite.
window.runQuadraticSubmission=async(mode='normal')=>{
  const input=document.querySelector<HTMLInputElement>('input.ansed_input')!;
  const root=input.closest<HTMLElement>('.ansed_root')!;
  const tree=root.querySelector<HTMLElement>('.ansed_tree')!;
  const verify=document.querySelector<HTMLButtonElement>('button.checkAnswer')!;
  const other=document.createElement('input');
  document.body.append(other);
  root.style.width=tree.style.width='180px';
  root.style.height=tree.style.height='44px';

  const events:{key:string;trusted:boolean}[]=[];
  const trace={attach:0,detach:0,verify:0,valueOnVerify:''};
  const signal=new AbortController().signal;
  const value='x^2+7x+10';
  let base='',power='',inPower=false;

  Object.defineProperty(window,'chrome',{configurable:true,value:{debugger:{
    attach:async()=>{trace.attach++;},detach:async()=>{trace.detach++;},
    onDetach:{addListener:()=>{},removeListener:()=>{}},
    sendCommand:async(_target:unknown,method:string,params:Record<string,unknown>)=>window.nativeQuadraticCommand(method,params),
  }}});

  function render() {
    const symbols=[...base.slice(0,1),...power,...base.slice(1)];
    tree.replaceChildren(...symbols.map((symbol,i)=>{
      const glyph=document.createElement('span');
      const raised=i>0 && i<=power.length && mode!=='flat-power';
      glyph.className='AnsedObject';
      glyph.textContent=symbol;
      glyph.style.cssText=`position:absolute;left:${5+i*13}px;top:${raised?2:14}px;font:${raised?12:16}px monospace;height:${raised?14:20}px`;
      return glyph;
    }));
  }

  input.addEventListener('keydown',event=>{
    events.push({key:event.key,trusted:event.isTrusted});
    if(!event.isTrusted)return;
    event.preventDefault();
    if(event.key==='^')inPower=true;
    else if(event.key==='ArrowRight')inPower=false;
    else if(inPower)power+=event.key;
    else base+=event.key;
    render();
    if(mode==='lost-focus' && power==='2')other.focus();
  });

  verify.addEventListener('click',()=>{
    trace.verify++;
    trace.valueOnVerify=readQuadraticEditor(root) || '';
    verify.remove();
    document.body.insertAdjacentHTML('beforeend',
      '<div id="result_feedback_alert" aria-live="polite"><div style="display:inline-block;color:rgb(57,108,41)">Correcta</div></div>'+
      '<button type="button" id="smt_bottomnav_button_input_learningCorrect" class="learningCorrect"><div class="textContent">Siguiente</div></button>');
  });

  const context=await assistContext(document);
  const submission=new AleksSubmission(document,800);
  const submit=()=>submission.submitQuadratic(context.fingerprint,value,signal,guard=>
    typeNativeAnswer(7,value,{check:async()=>{},guard,signal},'quadratic'),async()=>{
      if(mode==='changed-after-fill')tree.children[1]?.setAttribute('style','position:absolute;left:18px;top:14px;font:16px monospace;height:20px');
    });
  let result='',error='',repeatError='';
  try {result=(await submit()).status;}
  catch(reason) {error=(reason as Error).message;}
  if(result) {
    try {await submit();}
    catch(reason) {repeatError=(reason as Error).message;}
  }
  return {context,result,error,repeatError,trace,events};
};
