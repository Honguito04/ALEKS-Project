import { test, expect } from '@playwright/test';
import { build } from 'esbuild';

let bundle: string;
test.beforeAll(async () => {
  bundle = (await build({ stdin: {
    contents: `export { inspectPowerControl, readQuadraticEditor } from './extension/src/aleks-power-editor';`,
    resolveDir: process.cwd(),
  }, bundle: true, write: false, format: 'iife', globalName: 'powerEditor', target: 'es2022' })).outputFiles[0].text;
});

const fixture = `
<div class="ansed_root" style="position:relative;width:110px;height:32px">
  <div class="ansed_tree" aria-hidden="true" style="position:absolute;width:110px;height:32px">
    <span class="AnsedObject" style="position:absolute;left:0px;top:10px;width:10px;height:20px">x</span>
    <span class="AnsedObject" id="power" style="position:absolute;left:10px;top:2px;width:9px;height:18px">2</span>
    <span class="AnsedObject" style="position:absolute;left:19px;top:12px;width:11px;height:16px">+</span>
    <span class="AnsedObject" style="position:absolute;left:30px;top:10px;width:10px;height:20px">7</span>
    <span class="AnsedObject" style="position:absolute;left:40px;top:10px;width:10px;height:20px">x</span>
    <span class="AnsedObject" style="position:absolute;left:50px;top:12px;width:11px;height:16px">+</span>
    <span class="AnsedObject" style="position:absolute;left:61px;top:10px;width:20px;height:20px">10</span>
  </div>
  <input type="text" class="ansed_input" value="x^3" aria-label="Answer Editor" style="opacity:0">
</div>
<div class="aleks-editor-menu"><button aria-label="Exponent">^</button></div>`;

test.beforeEach(async ({ page }) => {
  await page.setContent(fixture);
  await page.addScriptTag({ content: bundle });
});

declare const powerEditor: typeof import('../../extension/src/aleks-power-editor');

test('reconoce la herramienta de exponente visible y distingue si está deshabilitada', async ({ page }) => {
  const counts = await page.evaluate(() => {
    const button = document.querySelector('button')!;
    const enabled = powerEditor.inspectPowerControl(document);
    button.setAttribute('aria-disabled', 'true');
    const disabled = powerEditor.inspectPowerControl(document);
    button.hidden = true;
    const hidden = powerEditor.inspectPowerControl(document);
    button.hidden = false;
    button.removeAttribute('aria-disabled');
    button.after(button.cloneNode(true));
    const duplicate = powerEditor.inspectPowerControl(document);
    return { enabled, disabled, hidden, duplicate };
  });
  expect(counts).toEqual({
    enabled: { count: 1, visible: 1, enabled: 1 },
    disabled: { count: 1, visible: 1, enabled: 0 },
    hidden: { count: 1, visible: 0, enabled: 0 },
    duplicate: { count: 2, visible: 2, enabled: 2 },
  });
});

test('lee el superíndice y toda la expresión desde la geometría visible', async ({ page }) => {
  const expression = await page.evaluate(() => {
    const root = document.querySelector<HTMLElement>('.ansed_root')!;
    const power = document.getElementById('power')!;
    // El orden DOM puede diferir del orden visual en los glifos de ALEKS.
    power.parentElement!.append(power);
    return powerEditor.readQuadraticEditor(root);
  });
  expect(expression).toBe('x^2+7x+10');
});

test('rechaza el exponente a nivel del texto, un glifo solapado y un exponente incorrecto', async ({ page }) => {
  const readings = await page.evaluate(() => {
    const root = document.querySelector<HTMLElement>('.ansed_root')!;
    const power = document.getElementById('power')!;
    power.style.top = '10px';
    const flat = powerEditor.readQuadraticEditor(root);
    power.style.top = '2px';
    power.style.left = '3px';
    const overlapping = powerEditor.readQuadraticEditor(root);
    power.style.left = '10px';
    power.textContent = '3';
    const incorrect = powerEditor.readQuadraticEditor(root);
    return [flat, overlapping, incorrect];
  });
  expect(readings).toEqual([undefined, undefined, undefined]);
});
