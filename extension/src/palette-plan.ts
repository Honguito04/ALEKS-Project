import { z } from 'zod';
import type { AssistContext, AssistView } from './shared';

const toolKey = z.string().regex(/^tool_(?:[1-9]|1[0-6])$/u);
export const paletteLabelSchema = z.string().min(1).max(60)
  .regex(/^[\p{L}\p{M}\p{N}\p{Sm}\p{Ps}\p{Pe} ,.·'’′″!%°+-]+$/u)
  .refine(label => label.trim() === label && !label.includes('  ') && !/[<>]/u.test(label));
export const paletteSchema = z.array(z.object({ key: toolKey, label: paletteLabelSchema }).strict()).min(1).max(16)
  .refine(palette => palette.every((button, index) => button.key === `tool_${index + 1}`) &&
    new Set(palette.map(button => button.label.toLowerCase())).size === palette.length);
export type Palette = z.infer<typeof paletteSchema>;
export const mathGlyph = /^[\p{L}\p{Sm}.,()[\]{}|!%°′″]$/u;
export const palettePlanSchema = z.array(z.union([
  z.object({tool: toolKey, insert: z.string().regex(mathGlyph)}).strict(),
  z.object({digits: z.string().regex(/^(?:0|[1-9][0-9]{0,11})$/u)}).strict(),
])).min(1).max(12).refine(steps => steps.some(step => 'tool' in step));
export type PaletteStep = z.infer<typeof palettePlanSchema>[number];

export function hasPaletteEditor(context: AssistContext) {
  return context.can_fill_integer && !context.diagram_required && !context.fill_blockers.length &&
    context.fields.length === 1 && context.fields[0].key === 'answer' &&
    !context.choice && !context.power_control && !context.fixed_unit;
}

export function applicablePalettePlan(view: AssistView | undefined): PaletteStep[] | undefined {
  if (!view || !hasPaletteEditor(view.context) || !view.context.palette?.length ||
    view.context.fingerprint !== view.result.fingerprint) return;
  const { visual, proposal } = view.result;
  if (visual?.status !== 'recognized' || (visual.family !== 'unsupported' && (visual.family !== 'numeric' || visual.field_count !== 1)) ||
    proposal.status !== 'proposed' || proposal.answers.length !== 1) return;
  const plan = palettePlanSchema.safeParse(visual.plan);
  const [answer] = proposal.answers;
  if (!plan.success || answer.field_key !== 'answer' || answer.unit) return;
  const keys = new Set(view.context.palette.map(button => button.key));
  if (!plan.data.every(step => 'digits' in step || keys.has(step.tool))) return;
  if (plan.data.map(step => 'digits' in step ? step.digits : step.insert).join('') === answer.value.trim()) return plan.data;
}
