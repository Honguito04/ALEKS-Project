import { painted, visible } from './aleks-dom';
import { parsePromptMath, promptMathText } from './aleks-prompt';
import { MAX_ASSIST_FIELDS } from './shared';

function readCell(cell: HTMLElement, editor?: HTMLElement) {
  const chunks:string[]=[];
  let visited=0;
  function visit(node: Node) {
    if (++visited>180) throw Error('Celda demasiado grande.');
    if (node.nodeType===3) { chunks.push((node.textContent || '').slice(0,601)); return; }
    if (node.nodeType!==1 || node===editor) return;
    const element=node as HTMLElement;
    if (element.matches('script,style,template,.visually-hidden,.never_read') || !painted(element)) return;
    const math=element.getAttribute('mathml');
    if (math || element.localName==='math') {
      chunks.push(' ',promptMathText(parsePromptMath(math || new XMLSerializer().serializeToString(element))),' ');
      return;
    }
    if (element.matches('input,textarea,select,button,[role="button"],[role="checkbox"],[role="radio"],[contenteditable],img,svg,canvas,iframe,object,embed')) {
      throw Error('Celda con un control o imagen sin reconocer.');
    }
    if (element.localName==='br') chunks.push(' ');
    element.childNodes.forEach(visit);
  }
  try {
    visit(cell);
    const text=chunks.join('').replace(/https?:\/\/[^\s<>]+/giu,'[enlace]').replace(/\s+/gu,' ').trim();
    return text.length<=600?text:undefined;
  } catch { return; }
}

/** Las tablas conservan la asociación de cada posición con su encabezado y sus datos. */
export function numericAnswerTable(roots: HTMLElement[]) {
  if (roots.length<3 || roots.length>MAX_ASSIST_FIELDS) return;
  const table=roots[0].closest('table');
  if (!table || !visible(table) || table.closest('#algoPrompt,[inert]') || table.querySelector('table')) return;
  const rows=[...table.rows], columns=rows[0]?.cells.length;
  if (rows.length<2 || rows.length>24 || !columns || columns>12 ||
      rows.some(row=>row.cells.length!==columns)) return;
  const cells=new Map<Element,HTMLElement>();
  for (const root of roots) {
    const cell=root.closest('td,th');
    if (!cell || cell.closest('table')!==table || cells.has(cell)) return;
    cells.set(cell,root);
  }
  const inputs=[...table.querySelectorAll('input,textarea,select')];
  if (inputs.length!==roots.length || inputs.some(input=>!roots.includes(input.closest<HTMLElement>('.ansed_root')!))) return;
  const labels:string[]=[];
  const matrix:string[][]=[];
  const caption=table.caption ? readCell(table.caption) : '';
  if (caption===undefined) return;
  let foundData=Boolean(caption);
  for (const [rowIndex,row] of rows.entries()) {
    const line:string[]=[];
    for (const [columnIndex,cell] of [...row.cells].entries()) {
      if (cell.rowSpan!==1 || cell.colSpan!==1 || !painted(cell) ||
          !cell.getBoundingClientRect().width || !cell.getBoundingClientRect().height) return;
      const root=cells.get(cell);
      const text=readCell(cell,root);
      if (text===undefined) return;
      foundData ||= Boolean(text);
      if (!root) line.push(text);
      else {
        // La lectura de filas y columnas debe coincidir con el orden visual detectado.
        if (roots[labels.length]!==root) return;
        labels.push(`Recuadro ${labels.length+1} (fila ${rowIndex+1}, columna ${columnIndex+1})`);
        line.push([text,`[Recuadro ${labels.length}]`].filter(Boolean).join(' '));
      }
    }
    matrix.push(line);
  }
  if (!foundData || labels.length!==roots.length) return;
  const signature=JSON.stringify([caption,matrix]);
  const description=`Tabla de la actividad, en orden de filas y columnas${caption ? ` (${caption})` : ''}. Celdas: ${JSON.stringify(matrix)}`;
  if (description.length>3500) return;
  return {table, labels, signature, description};
}
