import type { AssistView } from './shared';
import { drawableParabola } from './parabola-answer';
import { provedQuadratic } from './quadratic-answer';

/** Compara lo observado en la captura con los controles comprobados
 * localmente. La captura no elige destinos de clic ni habilita editores. */
export function visualAutomationBlocker(view:AssistView | undefined):string | undefined {
  const visual=view?.result.visual;
  if(!view || !visual)return;
  if(visual.status!=='recognized' || visual.family==='unknown') {
    return visual.tools.length
      ? 'Gemini identificó herramientas en la captura. Muestra el ejercicio completo en ALEKS para confirmar el formato de respuesta y vuelve a leerlo.'
      : 'La captura no permitió confirmar los controles de respuesta. Muestra el ejercicio completo en ALEKS y vuelve a leerlo.';
  }
  const context=view.context;
  const expected=context.choice?'choice'
    : context.fill_blockers.includes('graph_editor')?'graph'
    : context.power_control?'quadratic'
    : context.can_fill_integer || context.can_fill_fraction?'numeric':undefined;
  if(visual.tools.length && (!expected || visual.family==='unsupported')) {
    return 'Gemini identificó herramientas en la captura. El recorrido requiere un editor de respuesta que la extensión pueda comprobar en ALEKS. Revisa la propuesta y los pasos disponibles.';
  }
  if(!expected) {
    return 'La captura aportó una lectura visual, pero falta un editor compatible para automatizar este ejercicio.';
  }
  if(visual.family!==expected) {
    return 'El tipo de respuesta de la captura no coincide con los controles comprobados en ALEKS.';
  }
  if(expected==='choice' && visual.option_count!==context.choice!.options.length) {
    return 'La captura y ALEKS muestran cantidades distintas de opciones. Comprueba que se vean todas y vuelve a leer.';
  }
  if((expected==='numeric' || expected==='quadratic') && visual.field_count!==context.fields.length) {
    return 'La captura y ALEKS muestran cantidades distintas de recuadros. Comprueba que se vean todos y vuelve a leer.';
  }
  if(expected==='graph' && (visual.field_count!==0 || visual.option_count!==0)) {
    return 'La captura muestra recuadros u opciones junto a la cuadrícula. Comprueba que se vea el ejercicio completo y vuelve a leer.';
  }
  // La captura comprueba el formato. Para estos dos adaptadores, una solución
  // exacta y los controles del editor permiten resolver una omisión del icono.
  const power=context.power_control;
  if(expected==='quadratic' && !visual.tools.includes('exponent') &&
    !(visual.option_count===0 && context.can_fill_quadratic && power?.visible===1 && power.enabled===1 && provedQuadratic(view))) {
    return 'La captura no confirmó el botón de exponente. Haz visible la barra del editor y vuelve a leer.';
  }
  if(expected==='graph' && (!visual.tools.includes('pencil') || !visual.tools.includes('curve')) && !drawableParabola(view)) {
    return 'La captura no confirmó los botones de lápiz y curva. Haz visible la barra del gráfico y vuelve a leer.';
  }
}
