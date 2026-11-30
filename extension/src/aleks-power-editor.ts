import { disabled, painted, visible } from './aleks-dom';
import { inspectEditorRoot } from './aleks-single-editor';

export function inspectPowerControl(document: Document) {
  // ALEKS documents this palette control as Exponent. The keyboard shortcut
  // is available only when the palette displays the corresponding tool.
  const buttons = [...document.querySelectorAll<HTMLButtonElement>('.aleks-editor-menu button[aria-label]')]
    .filter(button => !button.closest('#algoPrompt') && ['Exponent', 'Exponente'].includes(button.getAttribute('aria-label')!));
  const displayed = buttons.filter(visible);
  const menus = [...document.querySelectorAll<HTMLElement>('.aleks-editor-menu')]
    .filter(menu => visible(menu) && !menu.closest('#algoPrompt,[inert]'));
  const enabled = displayed.filter(button => !disabled(button) && !button.closest('[inert]') &&
    menus.length === 1 && button.closest('.aleks-editor-menu') === menus[0]);
  return { count: buttons.length, visible: displayed.length, enabled: enabled.length };
}

/** Lee solo un cuadrado de x seguido de glifos en la línea base. El llamador
 * compara el valor completo con la respuesta esperada, antes de verificar.
 */
export function readQuadraticEditor(root: HTMLElement): string | undefined {
  if (!root.matches('.ansed_root') || !visible(root) || root.closest('#algoPrompt,[inert]')) return;
  const observation = inspectEditorRoot(root);
  if (observation.status !== 'observed' || observation.disabled) return;

  const tree = root.querySelector<HTMLElement>(':scope > .ansed_tree')!;
  const nodes = [...tree.children] as HTMLElement[];
  if (nodes.length < 2 || nodes.length > 32 ||
    [...tree.childNodes].some(node => node.nodeType !== 1 && node.textContent?.trim())) return;

  const bounds = root.getBoundingClientRect();
  const glyphs: { token: string; box: DOMRect }[] = [];
  for (const node of nodes) {
    if (node.tagName !== 'SPAN' || !node.classList.contains('AnsedObject') || !painted(node) ||
      [...node.childNodes].some(child => child.nodeType !== 3) ||
      node.ownerDocument.defaultView?.getComputedStyle(node).position !== 'absolute') return;
    const token = node.textContent?.trim().replace(/−/gu, '-');
    const box = node.getBoundingClientRect();
    if (!token || !/^(?:[x+-]|[0-9]{1,12})$/u.test(token) || box.width <= 0 || box.height <= 0 ||
      box.left < bounds.left - 1 || box.right > bounds.right + 1 || box.top < bounds.top - 1 || box.bottom > bounds.bottom + 1) return;
    glyphs.push({ token, box });
  }

  // ALEKS can render glyphs in a DOM order different from their order
  // on screen. Reject overlapping or distant tokens before composing text.
  glyphs.sort((a, b) => a.box.left - b.box.left);
  const [variable, exponent, ...suffix] = glyphs;
  const line = variable.box, power = exponent.box;
  if (variable.token !== 'x' || exponent.token !== '2' ||
    power.top >= line.top - line.height * .2 || power.bottom >= line.bottom - line.height * .15 || power.height > line.height) return;

  const tolerance = Math.max(1, line.height * .2);
  if (suffix.some(({ box }) => Math.abs(box.top - line.top) > tolerance || Math.abs(box.bottom - line.bottom) > tolerance) ||
    glyphs.slice(1).some(({ box }, index) => {
      const previous = glyphs[index].box;
      return box.left - previous.right < -2 || box.left - previous.right > line.height * .6 || box.left <= previous.left;
    })) return;

  return `x^2${suffix.map(({ token }) => token).join('')}`;
}
