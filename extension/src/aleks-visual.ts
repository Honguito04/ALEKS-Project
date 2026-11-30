import type { AssistView } from './shared';

/** Compara lo observado en la captura con los controles comprobados
 * localmente. La captura no elige destinos de clic ni habilita editores. */
export function visualAutomationBlocker(view:AssistView | undefined):string | undefined {
  const visual=view?.result.visual;
  if(!view || !visual)return;
  if(visual.status!=='recognized' || visual.family==='unknown') {
    return 'La captura no permitió confirmar los controles de respuesta. Muestra el ejercicio completo en ALEKS y vuelve a leerlo.';
  }
  const context=view.context;
  const expected=context.choice?'choice'
    : context.fill_blockers.includes('graph_editor')?'graph'
    : context.power_control?'quadratic'
    : context.can_fill_integer || context.can_fill_fraction?'numeric':undefined;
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
  if(expected==='quadratic' && !visual.tools.includes('exponent')) {
    return 'La captura no confirmó el botón de exponente. Haz visible la barra del editor y vuelve a leer.';
  }
  if(expected==='graph' && (!visual.tools.includes('pencil') || !visual.tools.includes('curve'))) {
    return 'La captura no confirmó los botones de lápiz y curva. Haz visible la barra del gráfico y vuelve a leer.';
  }
}
