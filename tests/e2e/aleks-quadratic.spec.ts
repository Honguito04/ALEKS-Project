import { test,expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { build } from 'esbuild';

let fixture:string,bundle:string;
test.beforeAll(async()=>{
  const numericEditor=await readFile('tests/fixtures/aleks-single-editor.html','utf8');
  fixture=numericEditor.replace(/(<div id="algoPrompt">)[^<]*/u,
    '$1Escribir una función cuadrática <span mathml="<math><mi>f</mi></math>"></span> cuyos '+
    '<a href="#ceros">ceros</a> sean <span mathml="<math><mo>−</mo><mn>5</mn></math>"></span> y '+
    '<span mathml="<math><mo>−</mo><mn>2</mn></math>"></span>.')
    .replace('aria-label="Answer Editor"','aria-label="f(x) ="')
    .replace('<button aria-label="Undo">','<button aria-label="Exponent">Potencia</button><button aria-label="Undo">');
  bundle=(await build({entryPoints:['tests/e2e/aleks-quadratic-harness.ts'],bundle:true,write:false,format:'iife',target:'es2022'})).outputFiles[0].text;
});
test.beforeEach(async({page})=>{
  await page.route('**/aleks-quadratic-fixture',route=>route.fulfill({contentType:'text/html',body:fixture}));
  const cdp=await page.context().newCDPSession(page);
  await page.exposeFunction('nativeQuadraticCommand',async(method:string,params:Record<string,unknown>)=>{
    if(method!=='Input.dispatchKeyEvent')throw Error('Solo se prueba el teclado de Chrome');
    return cdp.send(method,params as Parameters<typeof cdp.send<'Input.dispatchKeyEvent'>>[1]);
  });
  await page.goto('/aleks-quadratic-fixture');
  await page.bringToFront();
  await page.addScriptTag({content:bundle});
});

test('escribe una cuadrática con exponente elevado y la verifica una sola vez',async({page})=>{
  const result=await page.evaluate(()=>window.runQuadraticSubmission());
  expect(result).toMatchObject({
    result:'accepted',error:'',repeatError:expect.stringContaining('ya fue iniciada'),
    context:{can_fill_quadratic:true,can_fill_integer:false,power_control:{count:1,visible:1,enabled:1}},
    trace:{attach:1,detach:1,verify:1,valueOnVerify:'x^2+7x+10'},
    events:['x','^','2','ArrowRight','+','7','x','+','1','0'].map(key=>({key,trusted:true})),
  });
});

test('retiene la entrega si el 2 aparece al nivel de la x',async({page})=>{
  const result=await page.evaluate(()=>window.runQuadraticSubmission('flat-power'));
  expect(result).toMatchObject({result:'',error:expect.stringContaining('No se pudo comprobar'),trace:{attach:1,detach:1,verify:0}});
});

test('detiene las teclas y la entrega al perder foco dentro del exponente',async({page})=>{
  const result=await page.evaluate(()=>window.runQuadraticSubmission('lost-focus'));
  expect(result).toMatchObject({result:'',error:expect.stringContaining('foco'),trace:{attach:1,detach:1,verify:0},
    events:['x','^','2'].map(key=>({key,trusted:true}))});
});

test('revalida el exponente justo antes del clic de verificación',async({page})=>{
  const result=await page.evaluate(()=>window.runQuadraticSubmission('changed-after-fill'));
  expect(result).toMatchObject({result:'',error:expect.stringContaining('exponente cambió'),trace:{attach:1,detach:1,verify:0}});
});
