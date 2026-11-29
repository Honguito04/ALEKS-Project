import type { SingleEditorObservation } from './shared';
import { painted,disabled } from './aleks-dom';
import { parseSupportedAnswer } from './answer-format';
import { answerUnit } from './answer-units';

import { answerRoots,TEXT_EDITOR_INPUT } from './aleks-answer-roots';

const unsupported=(reason:string):SingleEditorObservation['readback']=>({status:'unsupported',reason});

/** Diagnóstico de un único editor visual, sin exigir controles de unidades.
 * Reconocer la raíz no valida su relación con el enunciado ni permite escribir.
 * El buffer del input, canvas y los IDs dinámicos no se leen.
 */
export function inspectSingleEditor(document:Document):SingleEditorObservation {
  const roots=answerRoots(document);
  const fail=(status:SingleEditorObservation['status'],reason:string):SingleEditorObservation=>({
    status,reason,rootCount:roots.length,autoSubmitSupported:false,readback:unsupported(reason)});
  if(roots.length!==1)return fail(roots.length?'ambiguous':'missing',roots.length?'Hay varios editores visuales; no se elige un recuadro sin sus etiquetas.':'No hay un editor visual único asociado al input conocido.');
  return inspectEditorRoot(roots[0]);
}

export function inspectEditorRoot(root:HTMLElement):SingleEditorObservation {
  const fail=(status:SingleEditorObservation["status"],reason:string):SingleEditorObservation=>({status,reason,rootCount:1,autoSubmitSupported:false,readback:unsupported(reason)});
  const inputs=root.querySelectorAll<HTMLInputElement>(TEXT_EDITOR_INPUT);
  const trees=root.querySelectorAll<HTMLElement>(':scope > .ansed_tree');
  if(inputs.length!==1 || root.querySelectorAll('input,textarea,select').length!==1 || root.querySelector('.ansed_root') || trees.length!==1 || !painted(trees[0]))return fail('unsupported','El recuadro no conserva un único input y árbol visual reconocidos.');
  const readback=readNumber(root,trees[0]);
  return {status:'observed',reason:'Un recuadro visual reconocido. Falta validar su correspondencia con el enunciado y la interacción del editor.',
    rootCount:1,disabled:disabled(inputs[0]) || inputs[0].readOnly,autoSubmitSupported:false,readback};
}

function readNumber(root:HTMLElement,tree:HTMLElement):SingleEditorObservation['readback'] {
  const allNodes=[...tree.children] as HTMLElement[];
  if(allNodes.length>32 || [...tree.childNodes].some(node=>node.nodeType!==1 && node.textContent?.trim()))return unsupported('El árbol visual contiene texto o tokens adicionales.');
  if(allNodes.some(node=>node.tagName!=='SPAN' || !node.classList.contains('AnsedObject') || !painted(node) ||
    [...node.childNodes].some(child=>child.nodeType!==3)))return unsupported('El árbol visual contiene un elemento no reconocido.');
  const cm=allNodes.filter(node=>node.textContent?.trim()==='cm' && node.ownerDocument.defaultView!.getComputedStyle(node).fontFamily!=='Verdana');
  if(cm.length) {
    if(cm.length!==1)return unsupported('Hay varias unidades seleccionadas.');
    if(cm[0].ownerDocument.defaultView!.getComputedStyle(cm[0]).fontStyle!=='normal')return unsupported('La unidad está en cursiva.');
    const unit=cm[0],index=allNodes.indexOf(unit),tail=allNodes.slice(index+1),numeric=allNodes.slice(0,index);
    if(tail.length>1 || (tail.length===1 && !['2','3'].includes(tail[0].textContent?.trim() || '')))return unsupported('La unidad seleccionada no es cm, cm² o cm³.');
    const u=unit.getBoundingClientRect(),bounds=root.getBoundingClientRect();
    const inside=(r:DOMRect)=>r.width>0 && r.height>0 && r.left>=bounds.left-1 && r.right<=bounds.right+1 && r.top>=bounds.top-1 && r.bottom<=bounds.bottom+1;
    if(!inside(u) || numeric.some(node=>node.getBoundingClientRect().right>u.left+1))return unsupported('La unidad no sigue al número dentro del recuadro.');
    const result=readNumericNodes(numeric,root);
    if(result.status!=='readable')return unsupported('Falta el número antes de la unidad seleccionada.');
    const rects=numeric.map(node=>node.getBoundingClientRect()),top=Math.min(...rects.map(r=>r.top)),bottom=Math.max(...rects.map(r=>r.bottom));
    if(Math.abs((top+bottom)/2-(u.top+u.bottom)/2)>Math.max(u.height,bottom-top)*.35)return unsupported('La unidad no está alineada con el número.');
    if(tail.length) {
      const power=tail[0].getBoundingClientRect();
      if(!inside(power) || power.left<u.right-2 || power.left-u.right>u.height || power.top>=u.top-u.height*.2 || power.bottom>=u.bottom-u.height*.15 || power.height>u.height)return unsupported('No se reconoce el exponente de cm.');
    }
    const selected_unit=tail.length?`cm^${tail[0].textContent!.trim()}` as 'cm^2'|'cm^3':'cm';
    return {...result,selected_unit,display:`${result.value} ${selected_unit}`};
  }
  const units=allNodes.filter(node=>{
    const style=node.ownerDocument.defaultView!.getComputedStyle(node);
    // El sufijo aportado usa Verdana 14 normal; una variable matemática en cursiva no es una unidad fija.
    return answerUnit(node.textContent || '') && style.fontFamily==='Verdana' && style.fontSize==='14px' && style.fontStyle==='normal';
  });
  if(units.length>1)return unsupported('Hay varias etiquetas de unidad en el recuadro.');
  const unit=units[0],bounds=root.getBoundingClientRect();
  const inside=(rect:DOMRect)=>rect.width>0 && rect.height>0 && rect.left>=bounds.left-1 && rect.right<=bounds.right+1 && rect.top>=bounds.top-1 && rect.bottom<=bounds.bottom+1;
  if(unit && !inside(unit.getBoundingClientRect()))return unsupported('La unidad no está completamente dentro del recuadro.');
  const nodes=allNodes.filter(node=>node!==unit);
  const result=readNumericNodes(nodes,root);
  if(!unit)return result;
  const unitRect=unit.getBoundingClientRect(),rects=nodes.map(node=>node.getBoundingClientRect());
  if(unitRect.left<=bounds.left+1 || rects.some(rect=>rect.right>unitRect.left+1))return unsupported('La unidad no es un sufijo separado a la derecha del número.');
  if(rects.length) {
    const top=Math.min(...rects.map(rect=>rect.top)),bottom=Math.max(...rects.map(rect=>rect.bottom));
    if(Math.abs((top+bottom)/2-(unitRect.top+unitRect.bottom)/2)>Math.max(unitRect.height,bottom-top)*.35)return unsupported('El número y la unidad no están alineados.');
  }
  return {...result,fixed_unit:answerUnit(unit.textContent!)!,unitLabel:unit.textContent!.trim(),
    reason:result.status==='empty'?`Recuadro vacío; unidad predefinida: ${unit.textContent!.trim()}.`:result.reason};
}

function readNumericNodes(nodes:HTMLElement[],root:HTMLElement):SingleEditorObservation['readback'] {
  if(!nodes.length)return {status:'empty',reason:'Recuadro vacío.'};
  if(nodes.some(node=>!/^[0-9.,−-]{1,26}$/u.test(node.textContent?.trim() || '')))return unsupported('La respuesta no tiene el formato numérico admitido para esta lectura.');
  const bounds=root.getBoundingClientRect(),rects=nodes.map(node=>node.getBoundingClientRect());
  if(rects.some(rect=>rect.width<=0 || rect.height<=0 || rect.left<bounds.left-1 || rect.right>bounds.right+1 || rect.top<bounds.top-1 || rect.bottom>bounds.bottom+1))return unsupported('Los dígitos no están completamente dentro del recuadro visible.');
  const rows:{nodes:HTMLElement[];rects:DOMRect[]}[]=[];
  for(const index of nodes.map((_,i)=>i).sort((a,b)=>rects[a].top-rects[b].top || rects[a].left-rects[b].left)) {
    const rect=rects[index];let row=rows.find(candidate=>Math.abs(candidate.rects[0].top-rect.top)<=Math.max(1,rect.height*.1));
    if(!row){row={nodes:[],rects:[]};rows.push(row);}
    row.nodes.push(nodes[index]);row.rects.push(rect);
  }
  // Un signo delante de la fracción puede ocupar su propia fila visual.
  const middle=rows[1];
  const sign=rows.length===3 && middle.nodes.length===1 && /^[-−]$/u.test(middle.nodes[0].textContent?.trim() || '')
    ? rows.splice(1,1)[0].rects[0] : undefined;
  if(rows.length>2)return unsupported('La respuesta ocupa más líneas de las admitidas.');
  const values:string[]=[];
  for(const row of rows) {
    const first=row.rects[0],tolerance=Math.max(1,first.height*.1);
    if(row.rects.some((rect,i)=>Math.abs(rect.bottom-first.bottom)>tolerance ||
      (i>0 && (rect.left<row.rects[i-1].right-1 || rect.left-row.rects[i-1].right>first.height*.25))))return unsupported('Los dígitos no forman un número continuo.');
    const value=row.nodes.map(node=>node.textContent!.trim()).join('');
    const answer=parseSupportedAnswer(value);
    if(!answer || answer.kind==='fraction')return unsupported('El número excede el formato admitido.');
    values.push(answer.value);
  }
  if(rows.length===1) {
    // Preserve DOM order for the integer reader; reordered glyphs are ambiguous.
    if(rows[0].nodes.some((node,i)=>node!==nodes[i]))return unsupported('El orden de los dígitos no coincide con su representación.');
    return {status:'readable',value:values[0],display:values[0],reason:'Número leído del árbol visual. No confirma que sea la respuesta correcta ni una entrega aceptada.'};
  }
  const [n,d]=rows,top=n.rects[0],bottom=d.rects[0];
  const nCenter=(top.left+n.rects.at(-1)!.right)/2,dCenter=(bottom.left+d.rects.at(-1)!.right)/2;
  const gap=bottom.top-top.bottom;
  if(gap<2 || gap>Math.max(top.height,bottom.height)*1.5 || Math.abs(nCenter-dCenter)>Math.min(top.height,bottom.height)*.3 ||
    Math.abs(top.height-bottom.height)>Math.max(top.height,bottom.height)*.2)return unsupported('No se reconoce un numerador alineado encima de su denominador.');
  if(sign) {
    const edge=Math.min(top.left,bottom.left),midline=(top.bottom+bottom.top)/2;
    if(sign.right>edge+1 || edge-sign.right>Math.max(top.height,bottom.height)*.5 ||
      Math.abs((sign.top+sign.bottom)/2-midline)>Math.min(top.height,bottom.height)*.35) {
      return unsupported('El signo menos no está alineado delante de la fracción.');
    }
  }
  const value=(sign?'-':'')+values.join('/');
  if(parseSupportedAnswer(value)?.kind!=='fraction')return unsupported('La fracción debe tener denominador positivo y estar reducida.');
  return {status:'readable',value,display:value,reason:'Fracción leída de dos filas de glifos del editor. No confirma su aceptación por ALEKS.'};
}
