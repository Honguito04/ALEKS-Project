import type { AssistView } from './shared';

const root = '(?:[+-] ?)?(?:0|[1-9][0-9]{0,5})';
const zerosPrompt = new RegExp(`^escribir una funci[oó]n cuadr[aá]tica f cuyos ceros sean (${root}) y (${root}) ?\\.$`, 'iu');

export function quadraticForZeros(statement: string): string | undefined {
  const match=zerosPrompt.exec(statement.normalize('NFC').replace(/−/gu,'-').replace(/\s+/gu,' ').trim());
  if(!match)return;
  const a=Number(match[1].replace(' ','')),b=Number(match[2].replace(' ',''));
  const linear=-(a+b),constant=a*b;
  const term=(coefficient:number,variable='')=>coefficient
    ? (coefficient<0?'-':'+')+(variable && Math.abs(coefficient)===1?'':Math.abs(coefficient))+variable
    : '';
  return 'x^2'+term(linear,'x')+term(constant);
}

export function parseQuadraticAnswer(value: string): string | undefined {
  const match=/^x\^2(?:[+-]([1-9][0-9]{0,6})?x)?(?:[+-]([1-9][0-9]{0,11}))?$/u.exec(value);
  if(match && Number(match[1] || 0)<=1_999_998 && match[1]!=='1' && Number(match[2] || 0)<=999_998_000_001 && match[0]===value)return value;
}

export function provedQuadratic(view: AssistView | undefined): string | undefined {
  if(!view || view.context.diagram_required || view.context.choice || view.context.fields.length!==1 || view.context.fields[0].key!=='answer')return;
  const {result}=view;
  const {answers,status}=result.proposal;
  if(result.fingerprint!==view.context.fingerprint || result.provider!=='deterministic' || !result.verified ||
    result.verification!=='quadratic_zeros' || status!=='proposed' || answers.length!==1 || answers[0].field_key!=='answer' || answers[0].unit!=='')return;
  const expected=quadraticForZeros(view.context.statement);
  if(expected && parseQuadraticAnswer(answers[0].value)===expected)return expected;
}
