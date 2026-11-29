import { test, expect, type Page } from '@playwright/test';
import { build } from 'esbuild';
import type { inspectAleksChoice, aleksChoiceDiagnostics, markAleksChoice } from '../../extension/src/aleks-choice';
import type { readAleksPrompt } from '../../extension/src/aleks-prompt';

declare global {
  interface Window {
    choiceTest: { inspectAleksChoice: typeof inspectAleksChoice; aleksChoiceDiagnostics: typeof aleksChoiceDiagnostics;
      markAleksChoice: typeof markAleksChoice; readAleksPrompt: typeof readAleksPrompt };
  }
}

let bundle: string;
test.beforeAll(async () => {
  const result = await build({
    stdin: {
      contents: `
        import { inspectAleksChoice, aleksChoiceDiagnostics, markAleksChoice } from './extension/src/aleks-choice';
        import { readAleksPrompt } from './extension/src/aleks-prompt';
        window.choiceTest = { inspectAleksChoice, aleksChoiceDiagnostics, markAleksChoice, readAleksPrompt };
      `,
      resolveDir: process.cwd(),
    },
    bundle: true, write: false, format: 'iife', target: 'es2022',
  });
  bundle = result.outputFiles[0].text;
});

const nativeChoices = `<table><tbody>
  <tr><td><input type="checkbox"></td><td>En la geometría esférica, no hay rectas paralelas a la recta dada que atraviesen un punto que no se encuentre en una recta determinada.</td></tr>
  <tr><td><input type="checkbox"></td><td>En la geometría euclidiana, la suma de las medidas de los ángulos de un triángulo es igual a
    <span mathml="&lt;math&gt;&lt;mn&gt;180&lt;/mn&gt;&lt;/math&gt;">180</span>°.</td></tr>
  <tr><td><input type="checkbox"></td><td>En la geometría esférica, un triángulo puede tener dos ángulos rectos.</td></tr>
  <tr><td><input type="checkbox"></td><td>Tanto en la geometría euclidiana como en la esférica, cada par de rectas debe intersecarse.</td></tr>
  <tr><td><input type="checkbox"></td><td>En la geometría esférica, si los tres ángulos de un triángulo tienen la misma medida, entonces todos deben medir
    <span mathml="&lt;math&gt;&lt;mn&gt;60&lt;/mn&gt;&lt;/math&gt;">60</span>°.</td></tr>
  <tr><td><input type="checkbox"></td><td>Ninguna de las proposiciones es verdadera.</td></tr>
</tbody></table>`;
const customChoices = `<div role="group" aria-labelledby="algoPrompt">
  <div><span role="checkbox" tabindex="0" aria-checked="false" aria-labelledby="private-id-1">□</span><span id="private-id-1">Primera proposición</span></div>
  <div><span role="checkbox" tabindex="0" aria-checked="false" aria-labelledby="private-id-2">□</span><span id="private-id-2">Segunda proposición</span></div>
</div>`;

async function exercise(page: Page, options: string) {
  await page.route('**/choice-fixture', route => route.fulfill({
    contentType: 'text/html',
    body: `<!doctype html><html lang="es"><meta charset="utf-8"><style>label {display:block} [role=checkbox] {display:inline-block;min-width:15px}</style>
      <main><section><p id="algoPrompt">Marcar cada proposición que sea verdadera.</p>${options}<button>Verificar</button></section></main>
      <nav><label><input type="checkbox"> Ajuste ajeno</label></nav></html>`,
  }));
  await page.goto('/choice-fixture');
  await page.addScriptTag({ content: bundle });
}

test('lee etiquetas nativas y MathML, marca solo las opciones propuestas y conserva la selección hasta verificar', async ({ page }) => {
  await exercise(page, nativeChoices);
  const result = await page.evaluate(async () => {
    const { inspectAleksChoice, markAleksChoice, readAleksPrompt } = window.choiceTest;
    const observed = inspectAleksChoice(document)!;
    const prompt = await readAleksPrompt(document);
    let authorizations = 0;
    let submissions = 0;
    document.querySelector('button')!.addEventListener('click', () => submissions++);
    const confirm = await markAleksChoice(document, prompt.fingerprint!, observed.choice,
      ['option_1', 'option_2', 'option_3'], new AbortController().signal, async () => { authorizations++; });
    confirm();
    const checked = [...document.querySelectorAll<HTMLInputElement>('input')].map(input => input.checked);
    document.querySelectorAll<HTMLInputElement>('input')[3].checked = true;
    let changed = '';
    try { confirm(); } catch (error) { changed = (error as Error).message; }
    return { observed: observed.choice, checked, authorizations, submissions, changed };
  });
  expect(result.observed.mode).toBe('multiple');
  expect(result.observed.options[1]).toEqual({
    key: 'option_2', label: 'En la geometría euclidiana, la suma de las medidas de los ángulos de un triángulo es igual a 180°.',
  });
  expect(result).toMatchObject({ checked: [true, true, true, false, false, false, false], authorizations: 3, submissions: 0,
    changed: expect.stringContaining('opciones esperadas') });
});

test('asocia filas de tabla sin atributo for y marca la radio del mismo grupo', async ({ page }) => {
  await exercise(page, `<table><tbody>
    <tr><td><input type="radio" name="answer"></td><td>Opción uno</td></tr>
    <tr><td><input type="radio" name="answer"></td><td>Opción dos</td></tr>
  </tbody></table>`);
  const result = await page.evaluate(async () => {
    const { inspectAleksChoice, markAleksChoice, readAleksPrompt } = window.choiceTest;
    const observed = inspectAleksChoice(document)!;
    const prompt = await readAleksPrompt(document);
    const signal = new AbortController().signal;
    let invalid = '';
    try { await markAleksChoice(document, prompt.fingerprint!, observed.choice, ['option_1', 'option_2'], signal); }
    catch (error) { invalid = (error as Error).message; }
    await markAleksChoice(document, prompt.fingerprint!, observed.choice, ['option_2'], signal);
    return { observed: observed.choice, invalid,
      selected: [...document.querySelectorAll<HTMLInputElement>('input[type=radio]')].map(node => node.checked) };
  });
  expect(result).toMatchObject({ observed: { mode: 'single', options: [{ label: 'Opción uno' }, { label: 'Opción dos' }] },
    invalid: expect.stringContaining('selección propuesta'), selected: [false, true] });
});

test('una casilla transparente se activa por su etiqueta visible vinculada', async ({ page }) => {
  await exercise(page, `<fieldset>
    <input id="choice-first" type="checkbox" style="opacity:0;position:absolute"><label for="choice-first">Primera opción</label>
    <input id="choice-second" type="checkbox" style="opacity:0;position:absolute"><label for="choice-second">Segunda opción</label>
  </fieldset>`);
  await page.evaluate(async () => {
    const { inspectAleksChoice, markAleksChoice, readAleksPrompt } = window.choiceTest;
    const observed = inspectAleksChoice(document)!;
    const prompt = await readAleksPrompt(document);
    await markAleksChoice(document, prompt.fingerprint!, observed.choice, ['option_2'], new AbortController().signal);
  });
  await expect(page.locator('#choice-first')).not.toBeChecked();
  await expect(page.locator('#choice-second')).toBeChecked();
});

for (const scenario of [
  { name: 'una etiqueta vinculada a una casilla que ignora el puntero', label: true, overlay: false },
  { name: 'un borde expuesto de una casilla con el centro cubierto', label: false, overlay: false },
  { name: 'una capa ajena que cubre la casilla y su etiqueta', label: true, overlay: true },
]) {
  test(`comprueba la superficie de clic con ${scenario.name}`, async ({ page }) => {
    await exercise(page, `
      <style>
        .choice-square { position:relative; width:40px; height:40px }
        .choice-square input { margin:0; width:100%; height:100%; display:block }
        .choice-cover { position:absolute; inset:15px; z-index:1; background:#777 }
        .whole-cover { position:fixed; inset:0; z-index:2; background:transparent }
      </style>
      <table><tbody>
        <tr><td><div class="choice-square"><input id="hit-first" type="checkbox" ${scenario.label ? 'style="pointer-events:none"' : ''}>
          <span class="choice-cover" aria-hidden="true"></span></div></td>
          <td>${scenario.label ? '<label for="hit-first">Primera opción</label>' : 'Primera opción'}</td></tr>
        <tr><td><input id="hit-second" type="checkbox"></td><td>Segunda opción</td></tr>
      </tbody></table>
      ${scenario.overlay ? '<div class="whole-cover" aria-hidden="true"></div>' : ''}`);
    const result = await page.evaluate(async () => {
      const { inspectAleksChoice, markAleksChoice, readAleksPrompt } = window.choiceTest;
      const observed = inspectAleksChoice(document)!;
      const prompt = await readAleksPrompt(document);
      const inputs = [...document.querySelectorAll<HTMLInputElement>('input[type=checkbox]')];
      const first = inputs[0].getBoundingClientRect();
      const centerHit = document.elementFromPoint(first.x + first.width / 2, first.y + first.height / 2);
      let firstClicks = 0;
      let otherClicks = 0;
      inputs[0].addEventListener('click', () => firstClicks++);
      for (const candidate of [inputs[1], ...document.querySelectorAll('.choice-cover,.whole-cover,button')]) {
        candidate.addEventListener('click', () => otherClicks++);
      }
      let failure = '';
      try {
        const confirm = await markAleksChoice(document, prompt.fingerprint!, observed.choice,
          ['option_1'], new AbortController().signal);
        confirm();
      } catch (error) { failure = (error as Error).message; }
      return { centerCovered: centerHit !== inputs[0], checked: inputs.map(input => input.checked), firstClicks, otherClicks, failure };
    });
    expect(result).toEqual({
      centerCovered: true, checked: [!scenario.overlay, false, false], firstClicks: scenario.overlay ? 0 : 1, otherClicks: 0,
      failure: scenario.overlay ? expect.stringMatching(/fuera de vista|cubierta/u) : '',
    });
  });
}

test('espera la confirmación ARIA y no emite otro clic si ALEKS marca una opción distinta', async ({ page }) => {
  await exercise(page, customChoices);
  const result = await page.evaluate(async () => {
    const { inspectAleksChoice, markAleksChoice, readAleksPrompt } = window.choiceTest;
    const observed = inspectAleksChoice(document)!;
    const prompt = await readAleksPrompt(document);
    const controls = [...document.querySelectorAll('[role=checkbox]')];
    let clicks = 0;
    controls[0].addEventListener('click', () => {
      clicks++;
      setTimeout(() => controls[1].setAttribute('aria-checked', 'true'), 30);
    });
    controls[1].addEventListener('click', () => clicks++);
    let failure = '';
    try { await markAleksChoice(document, prompt.fingerprint!, observed.choice,
      ['option_1', 'option_2'], new AbortController().signal); }
    catch (error) { failure = (error as Error).message; }
    return { clicks, failure, diagnostic: window.choiceTest.aleksChoiceDiagnostics(document) };
  });
  expect(result).toMatchObject({ clicks: 1, failure: expect.stringContaining('modificó otra opción'), diagnostic: {
    status: 'observed', nativeCount: 0, ariaCount: 2, reason: 'Ya hay opciones seleccionadas.',
  } });
  expect(JSON.stringify(result.diagnostic)).not.toMatch(/private-id|proposición/);
});

test('revalida el grupo después de la autorización asíncrona y antes de pulsar', async ({ page }) => {
  await exercise(page, nativeChoices);
  const result = await page.evaluate(async () => {
    const { inspectAleksChoice, markAleksChoice, readAleksPrompt } = window.choiceTest;
    const observed = inspectAleksChoice(document)!;
    const prompt = await readAleksPrompt(document);
    let failure = '';
    try { await markAleksChoice(document, prompt.fingerprint!, observed.choice,
      ['option_1'], new AbortController().signal, async () => {
        const original = document.querySelector('input')!;
        original.replaceWith(original.cloneNode());
      }); }
    catch (error) { failure = (error as Error).message; }
    return { failure, selected: Boolean(document.querySelector('input:checked')) };
  });
  expect(result).toEqual({ failure: expect.stringContaining('Cambiaron el ejercicio o sus opciones'), selected: false });
});

test('rechaza grupos ambiguos, estados mixtos y opciones preseleccionadas', async ({ page }) => {
  await exercise(page, customChoices);
  const result = await page.evaluate(async () => {
    const { inspectAleksChoice, aleksChoiceDiagnostics, markAleksChoice, readAleksPrompt } = window.choiceTest;
    const group = document.querySelector('[role=group]')!;
    const another = group.cloneNode(true) as HTMLElement;
    group.after(another);
    const ambiguous = aleksChoiceDiagnostics(document);
    another.remove();
    const control = group.querySelector('[role=checkbox]')!;
    control.setAttribute('aria-checked', 'mixed');
    const mixed = aleksChoiceDiagnostics(document);
    control.setAttribute('aria-checked', 'true');
    const observed = inspectAleksChoice(document)!;
    const prompt = await readAleksPrompt(document);
    let occupied = '';
    try { await markAleksChoice(document, prompt.fingerprint!, observed.choice,
      ['option_2'], new AbortController().signal); }
    catch (error) { occupied = (error as Error).message; }
    return { ambiguous, mixed, occupied, selected: [...group.querySelectorAll('[aria-checked=true]')].length };
  });
  expect(result).toMatchObject({ ambiguous: { status: 'unsupported', candidateCount: 4 },
    mixed: { status: 'unsupported', candidateCount: 2 }, occupied: expect.stringContaining('ya hay una selección'), selected: 1 });
});

const dropdown = `<select aria-labelledby="algoPrompt" required>
  <option value="" disabled selected>Elige una opción</option>
  <option value="internal-a">Primera opción</option>
  <option value="internal-b">Segunda opción</option>
</select>`;

test('lee un menú nativo vacío y confirma la opción elegida sin exponer sus valores internos', async ({ page }) => {
  await exercise(page, dropdown);
  const result = await page.evaluate(async () => {
    const { inspectAleksChoice, markAleksChoice, readAleksPrompt } = window.choiceTest;
    const observed = inspectAleksChoice(document)!;
    const menu = document.querySelector('select')!;
    const events: string[] = [];
    menu.addEventListener('input', () => events.push('input'));
    menu.addEventListener('change', () => events.push('change'));
    const prompt = await readAleksPrompt(document);
    const confirm = await markAleksChoice(document, prompt.fingerprint!, observed.choice, ['option_2'],
      new AbortController().signal, async () => { events.push('autorizado'); });
    confirm();
    const value = menu.value;
    menu.value = 'internal-a';
    let changed = '';
    try { confirm(); } catch (error) { changed = (error as Error).message; }
    return { empty: observed.empty, choice: observed.choice, events, value, changed };
  });
  expect(result).toEqual({ empty: true, choice: { mode: 'single', options: [
    { key: 'option_1', label: 'Primera opción' }, { key: 'option_2', label: 'Segunda opción' },
  ] }, events: ['autorizado', 'input', 'change'], value: 'internal-b', changed: expect.stringContaining('opciones esperadas') });
});

test('rechaza menús múltiples, opciones ocultas y selecciones ya ocupadas', async ({ page }) => {
  await exercise(page, dropdown);
  const result = await page.evaluate(async () => {
    const { inspectAleksChoice, aleksChoiceDiagnostics, markAleksChoice, readAleksPrompt } = window.choiceTest;
    const menu = document.querySelector('select')!;
    menu.multiple = true;
    const multiple = aleksChoiceDiagnostics(document).status;
    menu.multiple = false;
    const secondMenu = menu.cloneNode(true) as HTMLSelectElement;
    menu.after(secondMenu);
    const ambiguous = aleksChoiceDiagnostics(document).status;
    secondMenu.remove();
    menu.options[1].hidden = true;
    const hidden = aleksChoiceDiagnostics(document).status;
    menu.options[1].hidden = false;
    menu.selectedIndex = 1;
    const observed = inspectAleksChoice(document)!;
    const prompt = await readAleksPrompt(document);
    let failure = '';
    try { await markAleksChoice(document, prompt.fingerprint!, observed.choice, ['option_2'], new AbortController().signal); }
    catch (error) { failure = (error as Error).message; }
    return { multiple, ambiguous, hidden, selected: menu.selectedIndex, failure };
  });
  expect(result).toEqual({ multiple: 'unsupported', ambiguous: 'unsupported', hidden: 'unsupported', selected: 1,
    failure: expect.stringContaining('ya hay una selección') });
});

test('revalida los valores internos del menú tras el permiso y antes de seleccionar', async ({ page }) => {
  await exercise(page, dropdown);
  const result = await page.evaluate(async () => {
    const { inspectAleksChoice, markAleksChoice, readAleksPrompt } = window.choiceTest;
    const menu = document.querySelector('select')!;
    const observed = inspectAleksChoice(document)!;
    const prompt = await readAleksPrompt(document);
    let failure = '';
    try {
      await markAleksChoice(document, prompt.fingerprint!, observed.choice, ['option_2'], new AbortController().signal,
        async () => { menu.options[2].value = 'changed'; });
    } catch (error) { failure = (error as Error).message; }
    return { selected: menu.selectedIndex, failure };
  });
  expect(result).toEqual({ selected: 0, failure: expect.stringContaining('Cambiaron el ejercicio o sus opciones') });
});
