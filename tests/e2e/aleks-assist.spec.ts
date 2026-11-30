import { test,expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { build } from 'esbuild';
declare global {
  interface Window {
    paletteMouse: (action: 'move' | 'down' | 'up', x: number, y: number) => Promise<void>;
    clickPaletteTool: (x:number,y:number)=>Promise<void>;
  }
}
let fixture:string,bundle:string;
test.beforeAll(async()=>{
  fixture=await readFile('tests/fixtures/aleks-single-editor.html','utf8');
  bundle=(await build({entryPoints:['tests/e2e/aleks-probe-harness.ts'],bundle:true,write:false,format:'iife',target:'es2022'})).outputFiles[0].text;
});
test.beforeEach(async({page})=>{
  await page.route('**/assist-fixture',r=>r.fulfill({contentType:'text/html',body:fixture}));
  await page.route('**/__probe.js',r=>r.fulfill({contentType:'application/javascript',body:bundle}));
  await page.goto('/assist-fixture');await page.addScriptTag({url:'/__probe.js'});
});
test('contexto sin HTML, URLs o buffer; cambia al cambiar el enunciado o llenar el editor',async({page})=>{
  const result=await page.evaluate(async()=>{
    document.querySelector<HTMLInputElement>('input')!.value='PRIVATE_BUFFER';
    const before=await window.assistContext(document);
    document.querySelector('#algoPrompt')!.textContent='Nuevo ejercicio';
    const after=await window.assistContext(document);
    return {before,after};
  });
  expect(result.before.can_fill_integer).toBe(true);expect(result.before.fields).toEqual([{key:'answer',label:'Respuesta del ejercicio'}]);
  expect(JSON.stringify(result)).not.toContain('PRIVATE_BUFFER');expect(result.after.fingerprint).not.toBe(result.before.fingerprint);
});
test('diagnostica controles visibles sin copiar atributos ni valores',async({page})=>{
  const context=await page.evaluate(async()=>{
    document.querySelector('.ansed_root')?.remove();
    document.body.insertAdjacentHTML('beforeend', `
      <div id="private-drag" draggable="true">PRIVATE_LABEL</div>
      <div hidden draggable="true">Fuera de vista</div>
      <input type="range" value="37">
      <textarea>PRIVATE_VALUE</textarea>
      <nav><div draggable="true">Fuera de la actividad</div></nav>`);
    return window.assistContext(document);
  });
  expect(context.can_fill_integer).toBe(false);
  expect(context.response_controls).toMatchObject({draggable:1,sliders:1,text_fields:1});
  expect(JSON.stringify(context.response_controls)).not.toMatch(/PRIVATE|private-drag|37/);
});
test('escritura solo se confirma si un editor sintético refleja el entero; nunca pulsa Verificar',async({page})=>{
  const result=await page.evaluate(async()=>{
    // Protocolo sintético de prueba, no implementación ni eventos reales de ALEKS.
    let clicks=0;document.addEventListener('click',()=>clicks++);
    const input=document.querySelector<HTMLInputElement>('input')!;
    input.addEventListener('input',()=>{
      const span=document.createElement('span');span.className='AnsedObject';span.textContent=input.value;
      span.style.cssText='display:block;position:absolute;font:18px serif;left:2px;top:3px;height:24px';
      document.querySelector('.ansed_tree')!.replaceChildren(span);input.value='';
    });
    const context=await window.assistContext(document);
    const written=await window.fillAssistInteger(document,context.fingerprint,'12',new AbortController().signal);
    return {written,clicks,readback:window.aleksProbe(document).singleEditor.readback};
  });
  expect(result).toMatchObject({written:{written:true,display:'12',submitted:false},clicks:0,readback:{value:'12'}});
});
for(const verify of [true,false]) {
  test(`un menú matemático no impide escribir un entero; Verificar presente: ${verify}`,async({page})=>{
    const result=await page.evaluate(async verify=>{
      document.querySelector('.aleks-editor-menu')!.innerHTML='<button aria-label="Fraction">Fracción</button><button aria-label="π">π</button><button aria-label="Centímetros">cm</button>';
      if(!verify)document.querySelector('#smt_bottomnav_button_input_checkAnswer')!.remove();
      return window.assistContext(document);
    },verify);
    expect(result).toMatchObject({can_fill_integer:true,fill_blockers:[]});
  });
}
test('un menú y Verificar que aparecen al enfocar no invalidan la tentativa de escritura',async({page})=>{
  const result=await page.evaluate(async()=>{
    const submit=document.querySelector<HTMLElement>('#smt_bottomnav_button_input_checkAnswer')!;submit.hidden=true;
    document.querySelector('.aleks-editor-menu')!.replaceChildren();
    const input=document.querySelector<HTMLInputElement>('input')!;
    input.addEventListener('focus',()=>{
      submit.hidden=false;
      document.querySelector('.aleks-editor-menu')!.innerHTML='<button aria-label="π">π</button>';
    });
    // Reflejo sintético de eventos, no aceptación comprobada por ALEKS.
    input.addEventListener('input',()=>{
      const glyph=document.createElement('span');glyph.className='AnsedObject';glyph.textContent=input.value;
      glyph.style.cssText='position:absolute;font:18px serif;left:2px;top:3px;height:24px';
      document.querySelector('.ansed_tree')!.replaceChildren(glyph);input.value='';
    });
    const context=await window.assistContext(document);
    return window.fillAssistInteger(document,context.fingerprint,'12',new AbortController().signal);
  });
  expect(result).toEqual({written:true,display:'12',submitted:false});
});
for(const [state,blocker] of [['occupied','editor_not_empty'],['readOnly','editor_disabled'],['unsupported','unsupported_readback'],
  ['multiple','multiple_editors'],['correct','result_present'],['next','result_present']] as const) {
  test(`diagnostica ${state} y conserva el bloqueo de escritura`,async({page})=>{
    const result=await page.evaluate(async state=>{
      if(state==='occupied' || state==='unsupported')document.querySelector('.ansed_tree')!.innerHTML=`<span class="AnsedObject" style="position:absolute;left:2px;top:3px;height:24px">${state==='occupied'?'7':'π'}</span>`;
      if(state==='readOnly')document.querySelector<HTMLInputElement>('input')!.readOnly=true;
      if(state==='multiple')document.body.append(document.querySelector('.ansed_root')!.cloneNode(true),document.querySelector('.ansed_root')!.cloneNode(true));
      if(state==='correct')document.body.insertAdjacentHTML('beforeend','<div style="display:inline-block;color:rgb(57,108,41)">Correcta</div>');
      if(state==='next')document.body.insertAdjacentHTML('beforeend','<button type="button" id="smt_bottomnav_button_input_learningCorrect" class="learningCorrect"><div class="textContent">Siguiente tema</div></button>');
      const context=await window.assistContext(document);
      let events=0;document.addEventListener('input',()=>events++);
      let failed=false;try{await window.fillAssistInteger(document,context.fingerprint,'12',new AbortController().signal);}catch{failed=true;}
      return {context,failed,events};
    },state);
    expect(result.context).toMatchObject({can_fill_integer:false,fill_blockers:[blocker]});
    expect(result.failed).toBe(true);expect(result.events).toBe(0);
  });
}
for(const statement of ['Hallar la longitud indicada en la figura.','Usa el gráfico para determinar la respuesta.','El círculo a continuación tiene su centro en O.']) {
  test(`exige imagen sin inventar los valores: ${statement}`,async({page})=>{
    const context=await page.evaluate(async statement=>{document.querySelector('#algoPrompt')!.textContent=statement;return window.assistContext(document);},statement);
    expect(context).toMatchObject({diagram_required:true,can_fill_integer:false,fill_blockers:['diagram_required']});
  });
}
test('detecta el contenedor de figura externo al prompt sin leer URLs ni afectar a los canvas del editor',async({page})=>{
  const result=await page.evaluate(async()=>{
    const before=await window.assistContext(document);
    const figure=document.createElement('div');figure.className='figed_top_container';figure.setAttribute('data-private','PRIVATE_IMAGE_DATA');document.body.append(figure);
    const withFigure=await window.assistContext(document);figure.hidden=true;
    const hiddenFigure=await window.assistContext(document);
    return {before,withFigure,hiddenFigure};
  });
  expect(result.before.diagram_required).toBe(false);expect(result.withFigure.diagram_required).toBe(true);
  expect(result.withFigure.fingerprint).not.toBe(result.before.fingerprint);
  expect(result.hiddenFigure.fingerprint).toBe(result.before.fingerprint);
  expect(JSON.stringify(result)).not.toContain('PRIVATE_IMAGE_DATA');
});
test('input.value sin representación visual no acredita escritura; restaura el buffer sin entregar',async({page})=>{
  const result=await page.evaluate(async()=>{
    const input=document.querySelector<HTMLInputElement>('input')!;input.value='OLD_BUFFER';let clicks=0;document.addEventListener('click',()=>clicks++);
    const context=await window.assistContext(document);let error='';
    try{await window.fillAssistInteger(document,context.fingerprint,'12',new AbortController().signal);}catch(e){error=(e as Error).message;}
    return {error,value:input.value,clicks};
  });
  expect(result.error).toContain('no reflejó');expect(result.value).toBe('OLD_BUFFER');expect(result.clicks).toBe(0);
});
test('con captura permite un MathML no admitido sin enviar HTML o habilitar escritura',async({page})=>{
  const result=await page.evaluate(async()=>{
    document.querySelector('#algoPrompt')!.innerHTML='<span mathml="&lt;math&gt;&lt;mo&gt;∑&lt;/mo&gt;&lt;/math&gt;"></span><a href="https://private.invalid/session">Referencia</a>';
    let blocked=false;try{await window.assistContext(document);}catch{blocked=true;}
    return {blocked,context:await window.assistContext(document,true)};
  });
  expect(result.blocked).toBe(true);expect(result.context).toMatchObject({diagram_required:true,can_fill_integer:false});
  expect(JSON.stringify(result.context)).not.toContain('private.invalid');expect(JSON.stringify(result.context)).not.toContain('<math');
});

test('la captura ofrece vista previa sin el contenedor habitual si hay un ejercicio visible',async({page})=>{
  const result=await page.evaluate(async()=>{
    document.querySelector('#algoPrompt')!.remove();
    const context=await window.assistContext(document,true);
    document.querySelector('button.checkAnswer')!.remove();
    let blocked=false;
    try {await window.assistContext(document,true);}
    catch {blocked=true;}
    return {context,blocked};
  });
  expect(result.context).toMatchObject({diagram_required:true,can_fill_integer:false,can_fill_fraction:false,
    fill_blockers:expect.arrayContaining(['unreadable_prompt'])});
  expect(result.blocked).toBe(true);
});

for (const mode of ['expected', 'insert-on-press', 'wrong-glyph', 'replaced-button', 'focus-lost', 'covered-on-hover'] as const) {
  test(`comprueba el símbolo de una herramienta recién descubierta en ALEKS (${mode})`, async ({page}) => {
    await page.exposeFunction('paletteMouse', async (action: 'move' | 'down' | 'up', x: number, y: number) => {
      if (action === 'move') await page.mouse.move(x, y);
      else if (action === 'down') await page.mouse.down();
      else await page.mouse.up();
    });
    const result = await page.evaluate(async mode => {
      const menu = document.querySelector('.aleks-editor-menu')!;
      const button = document.createElement('button');
      button.id = 'menubar_undefined_0_ansed_infinity';
      button.setAttribute('aria-label', 'Infinito');
      button.textContent = '∞';
      menu.append(button);
      let submitted = 0;
      document.querySelector('.checkAnswer')!.addEventListener('click', () => {submitted++;});
      const tree = document.querySelector('.ansed_tree')!;
      const append = (text: string, left: number) => {
        const glyph = document.createElement('span');
        glyph.className = 'AnsedObject';
        glyph.style.cssText = `position:absolute;left:${left}px;top:3px;height:20px;width:12px`;
        glyph.textContent = text;
        tree.append(glyph);
      };
      let trustedClicks = 0, focusedOnPress = false, restoredForDigits = false;
      const input = document.querySelector<HTMLInputElement>('input.ansed_input')!;
      const otherButton = menu.querySelector<HTMLButtonElement>('[aria-label="Undo"]')!;
      button.addEventListener('pointerdown', event => {
        if (event.isTrusted && mode === 'insert-on-press') append('∞', 2);
      });
      button.addEventListener('click', event => {
        if (!event.isTrusted) return;
        trustedClicks++;
        if (mode !== 'insert-on-press') append(mode === 'wrong-glyph' ? 'π' : '∞', 2);
        if (mode === 'focus-lost') otherButton.focus();
      });
      if (mode === 'covered-on-hover') button.onpointerenter = () => {
        const cover = document.createElement('div');
        const box = button.getBoundingClientRect();
        Object.assign(cover.style, {position:'fixed',inset:`${box.top}px auto auto ${box.left}px`,width:`${box.width}px`,height:`${box.height}px`,zIndex:'100'});
        document.body.append(cover);
      };
      const context = await window.assistContext(document, true);
      let authorization = 0, typed = 0, error = '', display = '';
      try {
        const result = await window.applyPalettePlan(document, context.fingerprint,
          [{tool:'tool_1',insert:'∞'}, {digits:'2'}], new AbortController().signal, async () => {
            if (++authorization === 1 && mode === 'replaced-button') button.replaceWith(button.cloneNode(true));
          }, async (value, guard) => {
            await guard();
            restoredForDigits = document.activeElement === input;
            typed++;
            append(value, 14);
          }, context.palette!, async locate => {
            const pt = await locate(false);
            if (!pt) throw Error('Falta el objetivo');
            await window.paletteMouse('move', ...pt);
            await locate(false);
            await window.paletteMouse('down', ...pt);
            try {
              focusedOnPress = document.activeElement === button;
              await locate(true);
            } catch (error) {
              await window.paletteMouse('move', 0, 0);
              throw error;
            } finally {
              await window.paletteMouse('up', ...pt);
            }
          });
        display = result.display;
      } catch (reason) {
        error = String(reason);
      }
      return {palette:context.palette, display, error, authorization, typed, submitted, trustedClicks,
        focusedOnPress, restoredForDigits, otherFocused:document.activeElement === otherButton};
    }, mode);
    expect(result.palette).toEqual([{key:'tool_1',label:'Infinito'}]);
    expect(result.submitted).toBe(0);
    if (mode === 'expected' || mode === 'insert-on-press') {
      expect(result).toMatchObject({display:'∞2',authorization:3,typed:1,error:'',trustedClicks:1,focusedOnPress:true,restoredForDigits:true});
    } else {
      expect(result).toMatchObject({display:'',authorization:1,typed:0,error:expect.stringMatching(/se detuvo|resultado esperado|cubierta/iu)});
      expect(result.trustedClicks).toBe(mode === 'wrong-glyph' || mode === 'focus-lost' ? 1 : 0);
      if (mode === 'focus-lost') expect(result.otherFocused).toBe(true);
    }
  });
}
for (const mode of ['accepted','accepted-quadratic','rejected','changed-before-verify','focus-before-verify','cancelled-before-verify'] as const) {
  test(`verifica y avanza la respuesta de la paleta con evidencia vigente (${mode})`,async({page})=>{
    await page.exposeFunction('clickPaletteTool',async(x:number,y:number)=>page.mouse.click(x,y));
    const outcome=await page.evaluate(async mode=>{
      const menu=document.querySelector('.aleks-editor-menu')!;
      const tree=document.querySelector('.ansed_tree')!;
      const prompt=document.querySelector('#algoPrompt')!;
      const verify=document.querySelector<HTMLButtonElement>('button.checkAnswer')!;
      const tool=document.createElement('button');
      tool.id='menubar_undefined_0_ansed_infinity';
      tool.setAttribute('aria-label','Infinito');
      tool.textContent='∞';
      menu.append(tool);
      tool.onclick=event=>{
        if(event.isTrusted)tree.innerHTML='<span class="AnsedObject" style="position:absolute;left:2px;top:3px;height:20px;width:12px">∞</span>';
      };
      let verified=0,advanced=0,response='';
      verify.onclick=()=>{
        verified++;
        response=tree.textContent || '';
        verify.hidden=true;
        const feedback=document.createElement('div');
        feedback.id='result_feedback_alert';
        feedback.setAttribute('aria-live','polite');
        const message=document.createElement('div');
        message.style.cssText='display:inline-block;color:rgb(57,108,41)';
        message.textContent=mode==='rejected'?'Incorrecta':'Correcta';
        feedback.append(message);
        document.body.append(feedback);
        const next=document.createElement('button');
        next.type='button';
        next.id='smt_bottomnav_button_input_learningCorrect';
        next.className='learningCorrect';
        next.innerHTML='<div class="textContent">Siguiente</div>';
        next.onclick=()=>{
          advanced++;
          tree.replaceChildren();
          if(mode==='accepted-quadratic') {
            prompt.textContent='Escribir una función cuadrática f cuyos ceros sean −5 y −2.';
            document.querySelector('input.ansed_input')!.setAttribute('aria-label','f(x) =');
            menu.insertAdjacentHTML('beforeend','<button aria-label="Exponent">Potencia</button>');
          } else prompt.textContent='Calcula el doble de tres.';
          feedback.remove();
          next.remove();
          verify.hidden=false;
        };
        document.body.append(next);
      };

      const context=await window.assistContext(document,true),operation=new AbortController();
      const submission=new window.AleksSubmission(document,800);
      let finalChecks=0;
      const attempt=()=>submission.submitPalette(context.fingerprint,[{tool:'tool_1',insert:'∞'}],operation.signal,
        async()=>{},async()=>{throw Error('Esta propuesta solo usa la paleta.');},context.palette!,
        async locate=>{
          const position=await locate(false);
          if(!position)throw Error('Falta el objetivo de la paleta.');
          await window.clickPaletteTool(...position);
        },async()=>{
          finalChecks++;
          if(mode==='changed-before-verify')tree.firstElementChild!.textContent='π';
          if(mode==='focus-before-verify')menu.querySelector<HTMLButtonElement>('[aria-label="Undo"]')!.focus();
          if(mode==='cancelled-before-verify')operation.abort();
        });
      const capture=async(work:()=>Promise<unknown>)=>{
        try {await work();return '';}
        catch(error) {return (error as Error).message;}
      };
      const submissionError=await capture(attempt);
      const repeatError=await capture(attempt);
      const advanceError=await capture(()=>submission.next(operation.signal));
      const quadraticReady=mode==='accepted-quadratic' && (await window.assistContext(document)).can_fill_quadratic;
      return {verified,advanced,response,finalChecks,submissionError,advanceError,repeatError,quadraticReady};
    },mode);
    expect(outcome.finalChecks).toBe(1);
    expect(outcome.repeatError).toContain('ya fue iniciada');
    if(mode==='accepted' || mode==='accepted-quadratic') {
      expect(outcome).toMatchObject({verified:1,advanced:1,response:'∞',submissionError:'',advanceError:'',quadraticReady:mode==='accepted-quadratic'});
    }
    else if(mode==='rejected')expect(outcome).toMatchObject({verified:1,advanced:0,submissionError:expect.stringContaining('ALEKS rechazó')});
    else {
      expect(outcome).toMatchObject({verified:0,advanced:0});
      expect(outcome.submissionError).toMatch(/cambió|abort/i);
    }
  });
}
for(const state of ['changed-prompt','occupied','disabled','aborted','aborted-on-beforeinput','javascript','changed-on-focus'] as const) {
  test(`no escribe con ${state}`,async({page})=>{
    const result=await page.evaluate(async state=>{
      const context=await window.assistContext(document),input=document.querySelector<HTMLInputElement>('input')!,abort=new AbortController();
      let events=0;input.addEventListener('input',()=>events++);
      if(state==='changed-prompt')document.querySelector('#algoPrompt')!.textContent='Otro ejercicio';
      if(state==='occupied')document.querySelector('.ansed_tree')!.innerHTML='<span class="AnsedObject" style="position:absolute;left:2px;top:3px;height:24px">7</span>';
      if(state==='disabled')input.readOnly=true;
      if(state==='aborted')abort.abort();
      if(state==='aborted-on-beforeinput')input.addEventListener('beforeinput',()=>abort.abort());
      if(state==='changed-on-focus')input.addEventListener('focus',()=>{document.querySelector('#algoPrompt')!.textContent='Otro enunciado';});
      let failed=false;try{await window.fillAssistInteger(document,context.fingerprint,state==='javascript'?'alert(1)':'12',abort.signal);}catch{failed=true;}
      return {failed,events,value:input.value};
    },state);
    expect(result).toEqual({failed:true,events:0,value:''});
  });
}

test('una unidad no solicitada no confirma la escritura del editor único',async({page})=>{
  const result=await page.evaluate(async()=>{
    const input=document.querySelector<HTMLInputElement>('input')!,root=document.querySelector<HTMLElement>('.ansed_root')!;
    root.style.width='100px';let clicks=0,error='';document.querySelector('button.checkAnswer')!.addEventListener('click',()=>clicks++);
    input.addEventListener('input',()=>{
      document.querySelector('.ansed_tree')!.innerHTML=`<span class="AnsedObject" style="position:absolute;left:2px;top:3px;height:24px">${input.value}</span><span class="AnsedObject" style="position:absolute;left:30px;top:3px;height:24px">cm</span>`;
    });
    const context=await window.assistContext(document);
    try{await window.fillAssistInteger(document,context.fingerprint,'12',new AbortController().signal);}catch(e){error=(e as Error).message;}
    return {clicks,error};
  });
  expect(result.clicks).toBe(0);expect(result.error).toContain('unidad no solicitada');
});
