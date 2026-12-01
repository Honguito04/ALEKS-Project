import { WRITER_VERSION } from '../../extension/src/writer-version';
import { visualToolCatalog } from '../../extension/src/aleks-tool-catalog';
/** UI real con cuentas/backend reales y puerto Chrome simulado.
 * No carga la extensión ni opera una cuenta ALEKS autenticada. */
import { test, expect, type Page, type Route } from '@playwright/test';
import { createHash } from 'node:crypto';

const account=`bridge-${crypto.randomUUID()}@example.com`;
const exactAccount=`bridge-exact-${crypto.randomUUID()}@example.com`;
const decimalAccount=`bridge-decimal-${crypto.randomUUID()}@example.com`;
const password='Prueba-bridge-segura-42';
test.beforeAll(async({request})=>{
  // Distinct journeys use separate users; do not exhaust the real per-user
  // login throttle while testing the bridge instead of authentication.
  for(const email of [account,exactAccount,decimalAccount]){
  const session=await request.get('/web-api/session').then(r=>r.json());
  const registered=await request.post('/web-api/register',{data:{email,password},
    headers:{Origin:'http://127.0.0.1:8000','X-CSRF-Token':session.csrf_token}});
  expect(registered.status()).toBe(201);
  }
});

const graphStatement='Traza la gráfica de y = (x + 5)^2 + 1.';
const quadraticStatement='Escribir una función cuadrática f cuyos ceros sean −5 y −2.';
async function prepare(page: Page, options:{version?:string;legacy?:boolean;fields?:number;decimal?:boolean;events?:boolean;blocked?:boolean;graph?:boolean;graphUnverified?:boolean;choice?:string;quadratic?:boolean;visualConflict?:boolean;toolPlan?:boolean}={}) {
  await page.addInitScript(({version,legacy,fields,decimal,events,blocked,graph,graphUnverified,graphStatement,choice,quadratic,quadraticStatement,visualConflict,toolPlan}) => {
    const context = choice ? {
      fingerprint:'a'.repeat(64), statement:'Marcar cada proposición que sea verdadera.',
      fields:[{key:'answer',label:'Opciones a marcar'}],diagram_required:false,can_fill_integer:false,
      choice:{mode:'multiple',options:[
        {key:'option_1',label:'En la geometría esférica no hay rectas paralelas.'},
        {key:'option_2',label:'Un triángulo esférico puede tener dos ángulos rectos.'},
        {key:'option_3',label:'Ninguna proposición es verdadera.'},
      ]},can_select_options:!blocked,fill_blockers:blocked?['choice_not_empty']:[]
    } : graph ? {
      fingerprint:'a'.repeat(64),statement:graphStatement,fields:[{key:'answer',label:'Puntos y trazo de la función'}],
      diagram_required:false,can_fill_integer:false,can_fill_fraction:false,can_draw_parabola:!blocked,fill_blockers:['graph_editor']
    } : quadratic ? {
      fingerprint:'a'.repeat(64),statement:quadraticStatement,fields:[{key:'answer',label:'Función cuadrática'}],
      diagram_required:false,can_fill_integer:false,can_fill_fraction:false,can_fill_quadratic:!blocked,
      fill_blockers:blocked?['power_control']:[],
      power_control:blocked?{count:0,visible:0,enabled:0}:{count:1,visible:1,enabled:1}
    } : {
      fingerprint:'a'.repeat(64), statement:'Hay 4 nadadores y dos premios por puestos distintos.',
      fields:events?[{key:'field_1',label:'P(A): La suma es mayor que 9.'},{key:'field_2',label:'P(B): La suma es divisible entre 2 o 6 (o ambos).'}]:fields>1?Array.from({length:fields},(_,index)=>({key:`field_${index+1}`,label:`Recuadro ${index+1}`})):[{key:'answer',label:'Número de maneras'}], diagram_required:false,can_fill_integer:!blocked,can_fill_fraction:!blocked,fill_blockers:blocked?['editor_missing']:[],
      ...(blocked?{response_controls:{tables:1,draggable:3}}:{}),
      ...(toolPlan?{palette:[{key:'tool_1',label:'Infinito'}]}:{}) };
    const exact=(graph && !graphUnverified)||events||quadratic;
    const answers=choice?[{field_key:'answer',value:choice,unit:''}]
      :graph?[{field_key:'answer',value:'(-5, 1), (-7, 5), (-6, 2), (-4, 2), (-3, 5)',unit:''}]
      :quadratic?[{field_key:'answer',value:'x^2+7x+10',unit:''}]
      :events?[{field_key:'field_2',value:'1/2',unit:''},{field_key:'field_1',value:'1/6',unit:''}]
      :context.fields.map(field=>({field_key:field.key,value:toolPlan?'∞':decimal?'169,56':'12',unit:decimal?'cm²':''}));
    const proposal = {id:'00000000-0000-4000-8000-000000000021',context,
      result:{fingerprint:context.fingerprint,model:exact?'':'mock-gemini',provider:exact?'deterministic':'gemini',provider_calls:exact?0:1,verified:exact,verification:graph && exact?'parabola_points':events?'two_dice_events':quadratic?'quadratic_zeros':'none',
        proposal:{status:'proposed',answers,explanation:'Propuesta simulada para probar la interfaz del puente.',missing_information:[]}}};
    function proposed(includeImage?:boolean) {
      if(!includeImage)return proposal;
      const visual = visualConflict ? { status:'recognized', family:'graph', field_count:0, option_count:0, tools:['pencil','curve'] }
        : choice ? { status:'recognized', family:'choice', field_count:0, option_count:3, tools:[] }
        : graph ? { status:'recognized', family:'graph', field_count:0, option_count:0, tools:['pencil','curve'] }
        : quadratic ? { status:'recognized', family:'quadratic', field_count:1, option_count:0, tools:['exponent'] }
        : toolPlan ? { status:'recognized', family:'unsupported', field_count:0, option_count:0, tools:[] }
        : blocked && !events ? { status:'recognized', family:'unsupported', field_count:0, option_count:0, tools:['matrix'] }
        : blocked ? { status:'uncertain', family:'unknown', field_count:0, option_count:0, tools:[] }
        : { status:'recognized', family:'numeric', field_count:fields, option_count:0, tools:decimal?['cm2']:[] };
      return { ...proposal, result:{ ...proposal.result, visual:{
        ...visual, ...(toolPlan?{guidance:['Usa el botón Infinito.'],plan:[{tool:'tool_1',insert:'∞'}]}:{})
      } } };
    }
    let state:any={connected:true,writerVersion:version,providerCalls:0},listeners:((message:any)=>void)[]=[],disconnects:(()=>void)[]=[];
    let deferred:any;
    const api:any={commands:[],disconnections:0,holdPreview:false,
      emit:(data:any)=>listeners.forEach(fn=>fn(data)),
      progress:(changes:any)=>{state={...state,...changes};api.emit({event:'progress',value:state});},
      release:()=>{if(deferred){api.emit({requestId:deferred.requestId,ok:true,value:{proposal:proposed(deferred.includeImage)}});deferred=undefined;}},
      disconnect:()=>disconnects.forEach(fn=>fn()),
    };
    (window as any).bridgeMock=api;
    Object.defineProperty(window,'chrome',{configurable:true,value:{runtime:{connect:(_id:string,options:any)=>{
      if(options.name!=='aleks-web-bridge-v1')throw Error('Puerto inesperado');
      listeners=[];disconnects=[];
      return {onMessage:{addListener:(fn:any)=>listeners.push(fn)},onDisconnect:{addListener:(fn:any)=>disconnects.push(fn)},
        disconnect:()=>{api.disconnections++;disconnects.forEach(fn=>fn());},
        postMessage:(message:any)=>{
          api.commands.push(message);
          let value:any;
          switch(message.command){
            case 'connect':if(legacy){queueMicrotask(()=>api.emit({requestId:message.requestId,ok:false,error:'Comando del puente no admitido.'}));return;}state={connected:true,writerVersion:version,providerCalls:0};value=state;break;
            case 'list':value=[{id:7,title:'Álgebra',active:true},{id:8,title:'Probabilidad'}];break;
            case 'bind':state={connected:true,writerVersion:version,providerCalls:0,tab:{id:message.tabId,title:message.tabId===7?'Álgebra':'Probabilidad'}};value=state;break;
            case 'read':
              state={...state,context,proposal:message.includeImage?proposed(true):undefined,providerCalls:message.includeImage?proposal.result.provider_calls:state.providerCalls};
              value={context,...(message.includeImage?{proposal:state.proposal}:{})};break;
            case 'preview':if(api.holdPreview){deferred=message;return;}state={...state,proposal:proposed(message.includeImage),providerCalls:proposal.result.provider_calls};api.progress({});value={proposal:state.proposal};break;
            case 'draw':
              api.progress({context:undefined,proposal:undefined});
              queueMicrotask(()=>api.emit({requestId:message.requestId,ok:false,error:'No hay un clic de dibujo autorizado para esta pestaña.'}));
              return;
            case 'applyTools':state={...state,context:undefined,proposal:undefined};value=state;break;
            case 'start':state={...state,automation:{id:'00000000-0000-4000-8000-000000000022',phase:'LISTO',active:true,busy:false,canContinue:false,accepted:0,aiCalls:2,started:Date.now(),limits:message.limits,message:'ALEKS activado para usar el teclado.'}};value={automation:state.automation};break;
            case 'stop':state={...state,automation:{...state.automation,phase:'DETENIDO',active:false,busy:false,message:'Detenido por el usuario.'}};value=state;break;
            case 'status':value=state;break;
            default:throw Error('Comando inesperado');
          }
          queueMicrotask(()=>api.emit({requestId:message.requestId,ok:true,value}));
        }};
    }}}});
  },{version:options.version??WRITER_VERSION,legacy:options.legacy??false,fields:options.fields??1,decimal:options.decimal??false,events:options.events??false,blocked:options.blocked??false,graph:options.graph??false,graphUnverified:options.graphUnverified??false,graphStatement,choice:options.choice??'',quadratic:options.quadratic??false,quadraticStatement,visualConflict:options.visualConflict??false,toolPlan:options.toolPlan??false});
  await page.goto('/app/');
  await page.getByLabel('Correo electrónico').fill(options.graph || options.events || options.choice ? exactAccount : options.decimal || options.quadratic || options.toolPlan ? decimalAccount : account);
  await page.getByLabel('Contraseña',{exact:true}).fill(password);
  await page.getByRole('button',{name:'Entrar',exact:true}).click();
  await expect(page.getByRole('button',{name:'Cerrar sesión'})).toBeVisible();
  await page.getByRole('button',{name:'Conectar extensión ALEKS'}).click();
  if(options.legacy || (options.version!==undefined && options.version!==WRITER_VERSION))return;
  await expect(page.getByLabel('Pestaña ALEKS que autorizas')).toBeVisible();
}

async function bindRead(page:Page,id='7',statement='Hay 4 nadadores y dos premios por puestos distintos.'){
  await page.getByLabel('Pestaña ALEKS que autorizas').selectOption(id);
  await page.getByRole('button',{name:'Vincular pestaña',exact:true}).click();
  await page.getByRole('button',{name:'Leer actividad ALEKS'}).click();
  await expect(page.getByText(statement,{exact:true})).toBeVisible();
}

async function expectStartDiagnosis(page: Page, consent: ReturnType<Page['getByRole']>, reason: RegExp) {
  await consent.check();
  await page.getByRole('button', { name:'Autorizar e iniciar recorrido' }).click();
  await expect(page.getByRole('alert').filter({hasText:'No se inició el recorrido.'})).toContainText(reason);
  const commands = await page.evaluate(() => (window as any).bridgeMock.commands as {command:string}[]);
  expect(commands.filter(command => command.command==='start')).toHaveLength(0);
}

test('opciones: muestra las etiquetas propuestas y autoriza una selección completa', async ({ page }) => {
  await prepare(page, { choice:'option_1,option_2' });
  await bindRead(page, '7', 'Marcar cada proposición que sea verdadera.');
  const consent = page.getByRole('checkbox', { name:/Autorizo seleccionar opciones/ });
  await expect(page.getByText('3 opciones · selección múltiple')).toBeVisible();
  await expectStartDiagnosis(page, consent, /Consulta la vista previa/);
  await page.getByRole('button', { name:'Consultar vista previa' }).click();
  const suggested = page.getByRole('list', { name:'Opciones propuestas' }).getByRole('listitem');
  await expect(suggested).toHaveText([
    'En la geometría esférica no hay rectas paralelas.',
    'Un triángulo esférico puede tener dos ángulos rectos.',
  ]);
  await expect(page.getByText('Propuesta de IA sin verificar')).toBeVisible();
  await consent.check();
  await page.getByRole('button', { name:'Autorizar e iniciar recorrido' }).click();
  const commands = await page.evaluate(() => (window as any).bridgeMock.commands as {command:string}[]);
  expect(commands.filter(command => command.command==='start'))
    .toMatchObject([{ proposalId:'00000000-0000-4000-8000-000000000021', nativeKeyboard:true }]);
});

test('opciones: una propuesta con un identificador desconocido queda bloqueada', async ({ page }) => {
  await prepare(page, { choice:'option_1,option_4' });
  await bindRead(page, '7', 'Marcar cada proposición que sea verdadera.');
  await page.getByRole('button', { name:'Consultar vista previa' }).click();
  await expectStartDiagnosis(page, page.getByRole('checkbox', { name:/Autorizo seleccionar opciones/ }), /selección válida/);
  await expect(page.getByRole('list', { name:'Opciones propuestas' })).toHaveCount(0);
});

for (const blocked of [false, true]) {
  test(`cuadrática: conserva la vista previa ${blocked ? 'sin' : 'con'} botón de potencia`, async ({page}) => {
    await prepare(page, {quadratic:true,blocked});
    await bindRead(page, '7', quadraticStatement);
    const powerStatus = page.locator('.bridge-diagnostics > div').filter({hasText:'Botón de potencia'}).locator('dd');
    await expect(powerStatus).toContainText(blocked ? /^no detectado/i : /^detectado/i);
    const consent = page.getByRole('checkbox', {name:/Autorizo escribir/});
    if (!blocked) await expectStartDiagnosis(page, consent, /vista previa/i);
    await page.getByRole('button', {name:'Consultar vista previa'}).click();
    await expect(page.getByText('Resultado comprobado', {exact:true})).toBeVisible();
    await expect(page.locator('.bridge-proposal strong')).toHaveText(/x2\s*\+\s*7x\s*\+\s*10/);
    await expect(page.locator('.bridge-proposal strong sup')).toHaveText('2');
    if (blocked) {
      await expectStartDiagnosis(page, consent, /potencia|exponente/i);
      await expect(page.getByRole('alert')).not.toContainText('entero, decimal o fracción');
      return;
    }
    await expectStartDiagnosis(page, consent, /teclado de Chrome/i);
    await page.getByLabel('Usar teclado de Chrome en la pestaña vinculada').check();
    await consent.check();
    await page.getByRole('button', {name:'Autorizar e iniciar recorrido'}).click();
    const commands = await page.evaluate(() => (window as any).bridgeMock.commands.filter((command:any) => command.command==='start'));
    expect(commands).toMatchObject([{proposalId:'00000000-0000-4000-8000-000000000021',fingerprint:'a'.repeat(64),nativeKeyboard:true}]);
  });
}

test('leer con capturas prepara una propuesta y reconoce la matriz aunque falte un editor compatible', async ({ page }) => {
  await prepare(page, { blocked:true });
  await page.getByLabel('Pestaña ALEKS que autorizas').selectOption('7');
  await page.getByRole('button', { name:'Vincular pestaña', exact:true }).click();
  const preview = page.getByRole('button', { name:'Consultar vista previa' });
  await expect(preview).toBeDisabled();
  const capture = page.getByRole('checkbox', { name:'Usar capturas automáticas de ALEKS' });
  await expect(capture).not.toBeChecked();
  await expect(capture).toHaveAccessibleDescription(/enviar la imagen a Gemini/i);
  await capture.check();
  const commands = () => page.evaluate(() => (window as any).bridgeMock.commands as {command:string;includeImage?:boolean}[]);
  expect((await commands()).filter(command => command.includeImage)).toHaveLength(0);
  await page.getByRole('button', { name:'Leer actividad ALEKS' }).click();
  await expect(page.getByText('tablas o cuadrículas (1) · elementos arrastrables (3)')).toBeVisible();
  const {label,symbol,hint}=visualToolCatalog.matrix;
  const tools=page.locator('.bridge-diagnostics > div').filter({hasText:'Herramientas identificadas en la captura'}).locator('dd');
  const summary=tools.locator('summary');
  await expect(summary).toContainText(label);
  await expect(summary).toContainText(symbol);
  await expect(tools.getByText(hint,{exact:false})).not.toBeVisible();
  await summary.press('Enter');
  await expect(tools.getByText(hint,{exact:false})).toBeVisible();
  await expect(page.getByText('Propuesta simulada para probar la interfaz del puente.')).toBeVisible();
  await expectStartDiagnosis(page, page.getByRole('checkbox', { name:/Autorizo escribir/ }), /Gemini identificó herramientas.*requiere un editor/);
  expect((await commands()).filter(command => command.command==='read')).toMatchObject([{includeImage:true}]);
  expect((await commands()).filter(command => command.command==='preview')).toHaveLength(0);
});

test('las opciones reconocidas en la captura se pueden autorizar sin otra consulta', async ({ page }) => {
  await prepare(page, { choice:'option_1,option_2' });
  await page.getByLabel('Pestaña ALEKS que autorizas').selectOption('7');
  await page.getByRole('button', { name:'Vincular pestaña', exact:true }).click();
  await page.getByRole('checkbox', { name:'Usar capturas automáticas de ALEKS' }).check();
  await page.getByRole('button', { name:'Leer actividad ALEKS' }).click();
  await expect(page.getByText('Opciones de respuesta', { exact:true })).toBeVisible();
  await expect(page.getByRole('list', { name:'Opciones propuestas' }).getByRole('listitem')).toHaveCount(2);
  const start = page.getByRole('button', { name:'Autorizar e iniciar recorrido' });
  await expect(start).toBeDisabled();
  await page.getByRole('checkbox', { name:/Autorizo seleccionar opciones/ }).check();
  await start.click();
  const commands = await page.evaluate(() => (window as any).bridgeMock.commands as {command:string;includeImage?:boolean}[]);
  expect(commands.filter(command => command.command==='preview')).toHaveLength(0);
  expect(commands.filter(command => command.command==='start')).toMatchObject([{includeImage:true}]);
});

test('muestra el uso de una herramienta descubierta y permite aplicar la propuesta una vez', async ({ page }) => {
  await prepare(page, { toolPlan:true });
  await bindRead(page);
  const apply = page.getByRole('button', { name:'Aplicar pasos en ALEKS' });
  await expect(apply).toHaveCount(0);
  await page.getByRole('checkbox', { name:'Usar capturas automáticas de ALEKS' }).check();
  await page.getByRole('button', { name:'Leer actividad ALEKS' }).click();
  await expect(page.getByText('Usa el botón Infinito.')).toBeVisible();
  await expect(page.getByText('Pulsar Infinito para introducir ∞')).toBeVisible();
  await apply.click();
  await expect(page.getByRole('status').filter({hasText:'Respuesta escrita en el recuadro'})).toBeVisible();
  await expect(apply).toHaveCount(0);
  const commands = await page.evaluate(() => (window as any).bridgeMock.commands.filter((message:any)=>message.command==='applyTools' || message.command==='start'));
  expect(commands).toEqual([{command:'applyTools',requestId:expect.any(String),proposalId:'00000000-0000-4000-8000-000000000021'}]);
});

test('autoriza una propuesta con herramientas para escribir, verificar y avanzar', async ({ page }) => {
  await prepare(page, { toolPlan:true });
  await bindRead(page);
  await page.getByRole('checkbox', { name:'Usar capturas automáticas de ALEKS' }).check();
  await page.getByRole('button', { name:'Leer actividad ALEKS' }).click();
  const start = page.getByRole('button', { name:'Autorizar e iniciar recorrido' });
  await expect(page.getByRole('button', { name:'Aplicar pasos en ALEKS' })).toBeEnabled();
  await expect(start).toBeDisabled();
  await page.getByRole('spinbutton', { name:'Máximo de ejercicios' }).fill('2');
  await page.getByRole('checkbox', { name:/Autorizo usar las herramientas de ALEKS con el depurador de Chrome, verificar y avanzar/ }).check();
  await expect(start).toBeEnabled();
  await start.click();
  const commands = await page.evaluate(() => (window as any).bridgeMock.commands.filter((message:any) => ['applyTools', 'start'].includes(message.command)));
  expect(commands).toMatchObject([{command:'start', proposalId:'00000000-0000-4000-8000-000000000021',
    fingerprint:'a'.repeat(64), includeImage:true, nativeKeyboard:true, limits:{maxExercises:2}}]);
  await expect(page.getByRole('heading', { name:'Estado: LISTO' })).toBeVisible();
});

test('una captura que no coincide con el editor solo deja la propuesta para revisión', async ({ page }) => {
  await prepare(page, { visualConflict:true });
  await bindRead(page);
  await page.getByRole('checkbox', { name:'Usar capturas automáticas de ALEKS' }).check();
  await page.getByRole('button', { name:'Leer actividad ALEKS' }).click();
  await expect(page.getByText('Cuadrícula para graficar', { exact:true })).toBeVisible();
  const tools=page.locator('.bridge-diagnostics > div').filter({hasText:'Herramientas identificadas en la captura'}).locator('dd');
  await expect(tools).toContainText(visualToolCatalog.pencil.label);
  await expect(tools).toContainText(visualToolCatalog.curve.label);
  await page.getByLabel('Usar teclado de Chrome en la pestaña vinculada').check();
  await expectStartDiagnosis(page, page.getByRole('checkbox', { name:/Autorizo escribir/ }), /captura|imagen/i);
});

test('parábola: una vista previa comprobada permite autorizar los controles nativos con una sola casilla',async({page})=>{
  await prepare(page,{graph:true});await bindRead(page,'7',graphStatement);
  const consent=page.getByRole('checkbox',{name:/Autorizo (escribir|dibujar)/});
  const preview=page.getByRole('button',{name:'Consultar vista previa'});
  const start=page.getByRole('button',{name:'Autorizar e iniciar recorrido'});
  await expectStartDiagnosis(page, consent, /Consulta la vista previa/);
  await preview.click();
  await expect(consent).toBeEnabled();
  await expect(consent).toHaveAccessibleName(/controles nativos de Chrome/);
  await expect(start).toBeDisabled();
  await consent.check();
  await expect(start).toBeEnabled();
  const capture=page.getByLabel('Usar capturas automáticas de ALEKS');
  await capture.check();await expect(consent).not.toBeChecked();
  await preview.click();
  await expect(consent).toBeEnabled();
  await expect(consent).not.toBeChecked();
  await expect(start).toBeDisabled();
  await consent.check();
  await expect(start).toBeEnabled();
  await start.click();
  const commands = await page.evaluate(()=>(window as any).bridgeMock.commands as {command:string}[]);
  expect(commands.filter(command=>command.command==='preview'))
    .toMatchObject([{includeImage:false},{includeImage:true}]);
  expect(commands.filter(command=>command.command==='start'))
    .toMatchObject([{proposalId:'00000000-0000-4000-8000-000000000021',fingerprint:'a'.repeat(64),nativeKeyboard:true,includeImage:true}]);
});

for (const scenario of [
  {name:'cuadrícula ocupada',options:{blocked:true},reason:/vacía la cuadrícula/},
  {name:'puntos sin comprobar',options:{graphUnverified:true},reason:/confirmar los cinco puntos/},
]) {
  test(`parábola: conserva el bloqueo con ${scenario.name}`,async({page})=>{
    await prepare(page,{graph:true,...scenario.options});await bindRead(page,'7',graphStatement);
    await page.getByLabel('Usar capturas automáticas de ALEKS').check();
    await page.getByRole('button',{name:'Consultar vista previa'}).click();
    await expect(page.getByRole('status').filter({hasText:'Vista previa lista'})).toBeVisible();
    const consent=page.getByRole('checkbox',{name:/Autorizo dibujar/});
    await expect(consent).toHaveAccessibleDescription(scenario.reason);
    await expectStartDiagnosis(page, consent, scenario.reason);
    await expect(page.getByRole('button',{name:'Dibujar parábola en ALEKS'})).toHaveCount(0);
  });
}

test('un fallo al dibujar retira el aviso de vista previa y pide releer',async({page})=>{
  await prepare(page,{graph:true});await bindRead(page,'7',graphStatement);
  const preview=page.getByRole('button',{name:'Consultar vista previa'});
  await preview.click();
  await expect(page.getByText('Vista previa lista.',{exact:false})).toBeVisible();
  await page.getByRole('button',{name:'Dibujar parábola en ALEKS'}).click();
  await expect(page.getByRole('alert')).toContainText('No hay un clic de dibujo autorizado para esta pestaña.');
  await expect(page.getByText('Vista previa lista.',{exact:false})).toHaveCount(0);
  await expect(preview).toBeDisabled();
  await bindRead(page,'7',graphStatement);
  await expect(preview).toBeEnabled();
});

test('puerto simulado: vinculación concreta, propuesta, límites, estado y detener desde web',async({page})=>{
  const errors:string[]=[];page.on('pageerror',error=>errors.push(error.message));
  await prepare(page);await bindRead(page);
  await page.getByRole('button',{name:'Consultar vista previa'}).click();
  await expect(page.getByText('Propuesta simulada para probar la interfaz del puente.')).toBeVisible();
  const exerciseLimit=page.getByLabel('Máximo de ejercicios',{exact:true});
  const aiLimit=page.getByLabel('Máximo de llamadas IA',{exact:true});
  await expect(aiLimit).toHaveAccessibleDescription(/dos llamadas de IA por ejercicio, hasta 100/);
  await expect(aiLimit).toHaveValue('2');
  await exerciseLimit.fill('4');
  await expect(aiLimit).toHaveValue('8');
  await exerciseLimit.fill('');
  await expect(aiLimit).toHaveValue('8');
  await exerciseLimit.fill('100');
  await expect(aiLimit).toHaveValue('100');
  await aiLimit.fill('3');
  await exerciseLimit.fill('2');
  await expect(aiLimit).toHaveValue('3');
  await page.getByLabel('Usar teclado de Chrome en la pestaña vinculada').check();
  await page.getByLabel('Autorizo escribir, verificar y avanzar en la pestaña vinculada con estos límites').check();
  await page.getByRole('button',{name:'Autorizar e iniciar recorrido'}).click();
  const sent=await page.evaluate(()=>(window as any).bridgeMock.commands.find((c:any)=>c.command==='start'));
  expect(sent).toMatchObject({fingerprint:'a'.repeat(64),nativeKeyboard:true,limits:{maxExercises:2,maxMinutes:5,maxAICalls:3}});
  expect(sent).not.toHaveProperty('tabId');
  await page.evaluate(()=>{const a=(window as any).bridgeMock;const start=a.commands.find((c:any)=>c.command==='start');a.progress({providerCalls:1,providerCallsUncertain:true,automation:{id:'00000000-0000-4000-8000-000000000022',phase:'CORRECTA',active:true,busy:false,canContinue:false,accepted:1,aiCalls:1,started:Date.now(),limits:start.limits,message:'ALEKS confirmó Correcta para la entrega.'}});});
  await expect(page.getByRole('heading',{name:'Estado: CORRECTA'})).toBeVisible();
  await expect(page.getByText('Al menos 1 · consumo final sin confirmar',{exact:true})).toBeVisible();
  await page.getByRole('button',{name:'Detener recorrido ALEKS'}).click();
  await expect(page.getByRole('heading',{name:'Estado: DETENIDO'})).toBeVisible();
  expect(errors).toEqual([]);
});

test('puerto simulado: desconexión y respuesta tardía no restauran otra sesión',async({page})=>{
  await prepare(page);await bindRead(page);
  await page.evaluate(()=>(window as any).bridgeMock.holdPreview=true);
  await page.getByRole('button',{name:'Consultar vista previa'}).click();
  await expect(page.getByRole('button',{name:'Preparando vista previa…'})).toBeVisible();
  await page.evaluate(()=>(window as any).bridgeMock.disconnect());
  await expect(page.getByRole('button',{name:'Conectar extensión ALEKS'})).toBeVisible();
  await page.evaluate(()=>(window as any).bridgeMock.release());
  await expect(page.getByText('Propuesta simulada para probar la interfaz del puente.')).toHaveCount(0);
  await page.getByRole('button',{name:'Cerrar sesión'}).click();
  await expect(page.getByRole('button',{name:'Entrar',exact:true})).toBeVisible();
  await page.evaluate(()=>(window as any).bridgeMock.progress({context:{statement:'NO DEBE APARECER'}}));
  await expect(page.getByText('NO DEBE APARECER')).toHaveCount(0);
  expect((await page.request.get('/web-api/session').then(r=>r.json())).user).toBeNull();
});

test('puerto simulado: cambiar pestaña requiere nueva lectura y autorización; límites inválidos bloquean iniciar',async({page})=>{
  await prepare(page);await bindRead(page);
  await page.getByRole('button',{name:'Consultar vista previa'}).click();
  await expect(page.getByText('Propuesta simulada para probar la interfaz del puente.')).toBeVisible();
  await page.getByLabel('Pestaña ALEKS que autorizas').selectOption('8');
  await page.getByRole('button',{name:'Vincular pestaña',exact:true}).click();
  await expect(page.getByText('Propuesta simulada para probar la interfaz del puente.')).toHaveCount(0);
  await expect(page.getByRole('button',{name:'Autorizar e iniciar recorrido'})).toBeDisabled();
  await expectStartDiagnosis(page, page.getByRole('checkbox',{name:/Autorizo escribir/}), /Lee la actividad ALEKS/);
  await page.getByRole('button',{name:'Leer actividad ALEKS'}).click();
  await page.getByLabel('Usar teclado de Chrome en la pestaña vinculada').check();
  await page.getByLabel('Autorizo escribir, verificar y avanzar en la pestaña vinculada con estos límites').check();
  await page.getByLabel('Máximo de ejercicios',{exact:true}).fill('0');
  await expect(page.getByRole('button',{name:'Autorizar e iniciar recorrido'})).toBeDisabled();
  expect(await page.evaluate(()=>(window as any).bridgeMock.commands.filter((c:any)=>c.command==='bind').map((c:any)=>c.tabId))).toEqual([7,8]);
});

test('revocación tardía de la web conserva el vínculo nuevo en el backend real',async({page})=>{
  await prepare(page);
  const oldToken=await page.evaluate(()=>(window as any).bridgeMock.commands.find((c:any)=>c.command==='connect').token);
  let delayed:Route|undefined;
  await page.route('**/web-api/bridge-token',route=>{
    if(route.request().method()==='DELETE'){delayed=route;return;}
    return route.continue();
  });
  await page.getByRole('button',{name:'Desvincular extensión'}).click();
  await expect.poll(()=>Boolean(delayed)).toBe(true);
  await page.getByRole('button',{name:'Conectar extensión ALEKS'}).click();
  await expect(page.getByLabel('Pestaña ALEKS que autorizas')).toBeVisible();
  const token=await page.evaluate(()=>(window as any).bridgeMock.commands.filter((c:any)=>c.command==='connect').at(-1).token);
  expect(token).not.toBe(oldToken);
  expect(delayed!.request().postDataJSON()).toEqual({capability_id:createHash('sha256').update(oldToken).digest('hex')});
  const response=page.waitForResponse(r=>r.url().endsWith('/bridge-token') && r.request().method()==='DELETE');
  await delayed!.continue();expect((await response).status()).toBe(204);
  const session=await page.request.get('/web-api/bridge/session',{headers:{Origin:'chrome-extension://fjjgjakbpjhhegekcjogilmfheaicjge',Authorization:`Bearer ${token}`}});
  expect(session.status()).toBe(200);
  await expect(page.getByLabel('Pestaña ALEKS que autorizas')).toBeVisible();
});

test('nueva lectura retira la propuesta anterior de la interfaz',async({page})=>{
  await prepare(page);await bindRead(page);
  await page.getByRole('button',{name:'Consultar vista previa'}).click();
  await expect(page.getByText('Propuesta simulada para probar la interfaz del puente.')).toBeVisible();
  await page.getByRole('button',{name:'Leer actividad ALEKS'}).click();
  await expect(page.getByText('Propuesta simulada para probar la interfaz del puente.')).toHaveCount(0);
});

for(const options of [{version:'0.5.0'},{version:''},{legacy:true}]) {
  test(`avisa de extensión antigua y bloquea el recorrido: ${JSON.stringify(options)}`,async({page})=>{
    await prepare(page,options);
    await expect(page.getByRole('alert')).toContainText('update-web.cmd');
    await expect(page.getByText(`Web ${WRITER_VERSION}`,{exact:true})).toBeVisible();
    const commands=await page.evaluate(()=>(window as any).bridgeMock.commands.map((c:any)=>c.command));
    expect(commands).toEqual(['connect']);
    await expect(page.getByRole('button',{name:'Autorizar e iniciar recorrido'})).toHaveCount(0);
  });
}
for(const fields of [1,2,3]) {
  test(`autoriza decimales con cm² para ${fields} campo(s) con versiones vigentes`,async({page})=>{
    await prepare(page,{fields,decimal:true});await bindRead(page);
    await page.getByRole('button',{name:'Consultar vista previa'}).click();
    await expect(page.locator('.bridge-proposal strong')).toHaveText(Array(fields).fill('169,56'));
    await page.getByLabel('Usar teclado de Chrome en la pestaña vinculada').check();
    await page.getByLabel('Autorizo escribir, verificar y avanzar en la pestaña vinculada con estos límites').check();
    await expect(page.getByRole('button',{name:'Autorizar e iniciar recorrido'})).toBeEnabled();
    await page.getByRole('button',{name:'Autorizar e iniciar recorrido'}).click();
    expect(await page.evaluate(()=>(window as any).bridgeMock.commands.filter((c:any)=>c.command==='start').length)).toBe(1);
    await expect(page.getByText(`Web ${WRITER_VERSION} · Extensión ${WRITER_VERSION}`,{exact:true})).toBeVisible();
  });
}

for (const blocked of [false, true]) {
  test(`muestra ambas probabilidades por clave y exige dos editores compatibles (bloqueo: ${blocked})`, async ({ page }) => {
    await prepare(page, { events: true, blocked });
    await bindRead(page);
    const consent = page.getByRole('checkbox', { name: /Autorizo escribir/ });
    if (blocked) {
      await expect(consent).toBeEnabled();
      await expect(page.locator('#bridge-fill-blockers')).toContainText(/recuadro/);
    }
    await page.getByRole('button', { name: 'Consultar vista previa' }).click();
    const answers = page.locator('.bridge-proposal p').filter({ has: page.locator('strong') });
    await expect(answers).toHaveText(['P(A): 1/6', 'P(B): 1/2']);
    await expect(page.getByText('Resultado comprobado', { exact: true })).toBeVisible();
    if (blocked) {
      await expect(page.locator('#bridge-fill-blockers')).not.toContainText('compatible con fracciones');
      await expectStartDiagnosis(page, consent, /recuadro/);
      return;
    }
    await page.getByLabel('Usar teclado de Chrome en la pestaña vinculada').check();
    await consent.check();
    await expect(page.getByRole('button', { name: 'Autorizar e iniciar recorrido' })).toBeEnabled();
  });
}
