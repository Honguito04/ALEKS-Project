import { answerRoots, TEXT_EDITOR_INPUT } from './aleks-answer-roots';
import { assistContext } from './aleks-assist';
import { disabled, painted, visible } from './aleks-dom';
import { inspectAleksEditor } from './aleks-editor';
import { currentAleksPromptGuard } from './aleks-prompt';
import { inspectEditorRoot } from './aleks-single-editor';
import type { PaletteTarget } from './native-keyboard';
import { hasPaletteEditor, mathGlyph, paletteLabelSchema, palettePlanSchema, paletteSchema, type Palette, type PaletteStep } from './palette-plan';
import type { PlotPoint } from './parabola-answer';

function collectPalette(document: Document) {
  const menus = [...document.querySelectorAll<HTMLElement>('.aleks-editor-menu')]
    .filter(menu => visible(menu) && !menu.closest('#algoPrompt,[inert]'));
  if (menus.length !== 1) return;
  const buttons = [...menus[0].querySelectorAll<HTMLButtonElement>('button[aria-label][id]')].filter(button => {
    const id = /^menubar_[\w-]+_ansed_([a-z][a-z0-9_]{0,39})$/iu.exec(button.id);
    const label = button.getAttribute('aria-label')?.normalize('NFC').trim().replace(/\s+/gu, ' ');
    // Son botones de la paleta matemática. Excluir comandos de edición
    // genéricos, aunque la página los coloque junto a los símbolos.
    const editing = /undo|redo|reset|clear|delete|erase|backspace|start.?over|submit|verify|check.?answer|cancel|continue|close|next|help|enter|return|deshacer|rehacer|reiniciar|borrar|eliminar|entregar|verificar|cancelar|continuar|cerrar|siguiente|ayuda|aceptar/iu;
    return id && label && !editing.test(id[1]) && !editing.test(label) && visible(button) && !disabled(button) &&
      !button.closest('[inert]') && button.type !== 'reset' && (!button.form || button.type === 'button') &&
      paletteLabelSchema.safeParse(label).success;
  });
  const inventory = paletteSchema.safeParse(buttons.map((button, index) => ({
    key: `tool_${index + 1}`,
    label: button.getAttribute('aria-label')!.normalize('NFC').trim().replace(/\s+/gu, ' '),
  })));
  if (inventory.success) return { buttons, inventory: inventory.data };
}

export function inspectPalette(document: Document): Palette | undefined {
  return collectPalette(document)?.inventory;
}

function readFlatAnswer(root: HTMLElement) {
  const trees = root.querySelectorAll<HTMLElement>(':scope > .ansed_tree');
  if (trees.length !== 1 || !painted(trees[0])) return;
  const tree = trees[0];
  if (tree.children.length > 144 || [...tree.childNodes].some(node => node.nodeType !== 1 && node.textContent?.trim())) return;
  const bounds = root.getBoundingClientRect();
  const glyphs: {text: string; box: DOMRect}[] = [];
  for (const node of tree.children) {
    if (!(node instanceof HTMLElement) || !node.matches('span.AnsedObject') || !painted(node) ||
      [...node.childNodes].some(child => child.nodeType !== 3) || getComputedStyle(node).position !== 'absolute') return;
    const text = node.textContent?.trim(), box = node.getBoundingClientRect();
    if (!text || (!/^\d{1,12}$/u.test(text) && !mathGlyph.test(text)) ||
      box.width <= 0 || box.height <= 0 || box.left < bounds.left - 1 || box.right > bounds.right + 1 ||
      box.top < bounds.top - 1 || box.bottom > bounds.bottom + 1) return;
    glyphs.push({text, box});
  }
  glyphs.sort((a, b) => a.box.left - b.box.left);
  const base = glyphs[0]?.box;
  if (base && glyphs.some(({box}, index) => {
    const previous = glyphs[index - 1]?.box;
    const tolerance = Math.max(1, base.height * .2);
    return Math.abs(box.top - base.top) > tolerance || Math.abs(box.bottom - base.bottom) > tolerance ||
      (previous && (box.left <= previous.left || box.left < previous.right - 2 || box.left - previous.right > base.height * .6));
  })) return;
  return glyphs.map(glyph => glyph.text).join('');
}

export async function applyPalettePlan(document: Document, fingerprint: string, rawPlan: PaletteStep[],
  signal: AbortSignal, authorize: () => Promise<void>,
  digits: (value: string, guard: () => Promise<void>) => Promise<void>, expectedPalette: Palette,
  click: (locate: PaletteTarget) => Promise<void>) {
  const {display}=await preparePalettePlan(document,fingerprint,rawPlan,signal,authorize,digits,expectedPalette,click);
  return {written: true, display};
}

export async function preparePalettePlan(document: Document, fingerprint: string, rawPlan: PaletteStep[],
  signal: AbortSignal, authorize: () => Promise<void>,
  digits: (value: string, guard: () => Promise<void>) => Promise<void>, expectedPalette: Palette,
  click: (locate: PaletteTarget) => Promise<void>) {
  signal.throwIfAborted();
  const plan = palettePlanSchema.parse(rawPlan);
  const initial = collectPalette(document);
  const samePrompt = currentAleksPromptGuard(document);
  const context = await assistContext(document, true);
  if (!initial || JSON.stringify(initial.inventory) !== JSON.stringify(expectedPalette) ||
    !hasPaletteEditor(context) || context.fingerprint !== fingerprint) throw Error('El ejercicio o la barra de herramientas cambió. Vuelve a leer la actividad.');
  const [root] = answerRoots(document);
  const input = root?.querySelector<HTMLInputElement>(TEXT_EDITOR_INPUT);
  if (!root || !input || inspectEditorRoot(root).readback.status !== 'empty' || readFlatAnswer(root) !== '') {
    throw Error('Hace falta un recuadro vacío con una respuesta comprobable.');
  }
  function check(pressedButton?: HTMLButtonElement) {
    signal.throwIfAborted();
    const palette = collectPalette(document);
    const editor = inspectAleksEditor(document);
    const roots = answerRoots(document);
    const focusMatches = document.activeElement === input || (pressedButton && document.activeElement === pressedButton);
    if (!document.hasFocus() || !focusMatches || !root?.isConnected || roots.length !== 1 || roots[0] !== root ||
      root.querySelector(TEXT_EDITOR_INPUT) !== input || !input || input.readOnly || disabled(input) ||
      !samePrompt() || editor.resultMarker.status !== 'missing' || editor.nextControl.count || editor.nextTopicControl.count ||
      !palette || JSON.stringify(palette.inventory) !== JSON.stringify(expectedPalette) ||
      palette.buttons.some((button, index) => button !== initial?.buttons[index])) {
      throw Error('Cambió el ejercicio, el foco o la barra de herramientas. Se detuvo la escritura.');
    }
  }
  const targets = new Map(initial.inventory.map((tool, index) => [tool.key, initial.buttons[index]]));
  signal.throwIfAborted();
  input.focus();
  check();
  let expected = '';
  for (const [index, step] of plan.entries()) {
    await authorize();
    check();
    if (readFlatAnswer(root) !== expected) throw Error(`Cambió el contenido del recuadro antes del paso ${index + 1}.`);
    let pressedButton: HTMLButtonElement | undefined;
    if ('tool' in step) {
      const button = targets.get(step.tool);
      if (!button) throw Error('La herramienta propuesta no está disponible.');
      const next = expected + step.insert;
      await click(async afterPress => {
        check(afterPress ? button : undefined);
        const current = readFlatAnswer(root);
        if (current !== expected && !(afterPress && current === next)) {
          throw Error(`Cambió el contenido del recuadro durante el paso ${index + 1}.`);
        }
        const box = button.getBoundingClientRect();
        const point: PlotPoint = [box.left + box.width / 2, box.top + box.height / 2];
        const hit = document.elementFromPoint(...point);
        if (!hit || !button.contains(hit) ||
          hit.closest('button,a[href],input,select,textarea,[role="button"],[role="link"],[contenteditable="true"]') !== button) {
          throw Error('La herramienta está fuera de la vista o cubierta.');
        }
        return point;
      });
      pressedButton = button;
      expected += step.insert;
    } else {
      await digits(step.digits, async () => check());
      expected += step.digits;
    }
    const deadline = Date.now() + 1000;
    while (true) {
      check(pressedButton);
      if (readFlatAnswer(root) === expected) break;
      if (Date.now() >= deadline) throw Error(`El paso ${index + 1} no dejó el resultado esperado. Revisa el recuadro en ALEKS.`);
      await new Promise(resolve => setTimeout(resolve, 50));
    }
    // El clic nativo puede trasladar el foco al botón. Solo se devuelve al
    // mismo recuadro tras leer el resultado exacto de esta pulsación.
    if (pressedButton && document.activeElement === pressedButton) {
      input.focus({preventScroll:true});
      check();
      if (readFlatAnswer(root) !== expected) throw Error('La respuesta cambió al devolver el foco al recuadro.');
    }
  }
  await authorize();
  const confirm=()=>{
    check();
    if (readFlatAnswer(root) !== expected) throw Error('La respuesta visible cambió antes de confirmar la escritura.');
  };
  confirm();
  return {display: expected, confirm};
}
