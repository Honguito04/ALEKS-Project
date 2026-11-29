export type SupportedAnswer={kind:'integer'|'decimal';value:string}|{kind:'fraction';value:string;numerator:string;denominator:string};

/** Closed grammar for editor actions; never interprets expressions or code. */
export function parseSupportedAnswer(value:string):SupportedAnswer|undefined {
  const text=value.replace(/^−/u,'-');
  if(/^-?(0|[1-9]\d{0,11})$/u.test(text))return {kind:'integer',value:text};
  if(/^-?(0|[1-9]\d{0,11})[.,]\d{1,12}$/u.test(text))return {kind:'decimal',value:text};
  const match=/^(-?(?:0|[1-9]\d{0,11}))\/([1-9]\d{0,11})$/u.exec(text);
  if(!match)return;
  let a=BigInt(match[1].replace(/^-/u,'')),b=BigInt(match[2]);
  while(b){const remainder=a%b;a=b;b=remainder;}
  if(a!==1n)return;
  return {kind:'fraction',value:text,numerator:match[1],denominator:match[2]};
}

export function sameAnswer(actual:string|undefined,expected:string|undefined) {
  const observed=actual===undefined?undefined:parseSupportedAnswer(actual);
  const proposed=expected===undefined?undefined:parseSupportedAnswer(expected);
  return Boolean(observed && proposed && observed.value.replace(',', '.')===proposed.value.replace(',', '.'));
}
