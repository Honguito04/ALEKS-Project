import { visible } from './aleks-dom';
import type { ResponseControls } from './shared';

const selectors: Record<keyof ResponseControls, string> = {
  text_fields: 'input:is([type="text"],[type="number"],[type="search"],:not([type])),textarea,[contenteditable="true"],[role="textbox"]',
  selection: 'input:is([type="radio"],[type="checkbox"]),[role="radio"],[role="checkbox"]',
  menus: 'select,[role="combobox"],[role="listbox"]',
  tables: 'table,[role="table"],[role="grid"]',
  graphics: '.figed_root,canvas,svg',
  sliders: 'input[type="range"],[role="slider"],[role="spinbutton"]',
  draggable: '[draggable="true"],[aria-grabbed]',
  frames: 'iframe,frame'
};

const excluded = 'header,nav,footer,aside,dialog,[role="navigation"],[role="dialog"],[inert],#result_feedback_alert';

/** Informa candidatos cerca del enunciado. No conserva atributos, texto ni destinos de clic. */
export function inspectResponseControls(document: Document): ResponseControls {
  const prompts = [...document.querySelectorAll<HTMLElement>('#algoPrompt')].filter(visible);
  if (prompts.length !== 1) return {};
  const [prompt] = prompts;
  const scope = prompt.closest('main,[role="main"]') ?? document.body;
  const counts: ResponseControls = {};
  for (const kind of Object.keys(selectors) as (keyof ResponseControls)[]) {
    let count = 0;
    for (const node of scope.querySelectorAll<HTMLElement>(selectors[kind])) {
      if (prompt.contains(node) || !(prompt.compareDocumentPosition(node) & Node.DOCUMENT_POSITION_FOLLOWING) ||
          node.closest(excluded) || !visible(node)) continue;
      count++;
      if (count === 50) break;
    }
    if (count) counts[kind] = count;
  }
  return counts;
}
