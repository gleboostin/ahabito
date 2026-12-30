/** Safe, deliberately limited answer checking. No JavaScript evaluation or sampling. */
const MAX_LENGTH = 240;
const superscripts = { '⁰':'0', '¹':'1', '²':'2', '³':'3', '⁴':'4', '⁵':'5', '⁶':'6', '⁷':'7', '⁸':'8', '⁹':'9', '⁻':'-' };
export function normalizeMathAnswer(value) {
  return String(value ?? '').trim()
    .replace(/[⁰¹²³⁴⁵⁶⁷⁸⁹⁻]+/g, text => `^(${[...text].map(char => superscripts[char]).join('')})`)
    .normalize('NFKC').toLowerCase().replace(/[−–—]/g, '-').replace(/[×·⋅∙]/g, '*').replace(/[÷:]/g, '/')
    .replace(/(?<=\d),(?=\d)/g, '.').replace(/√\s*(\d+(?:\.\d+)?)/g, 'sqrt($1)').replace(/√\s*\(/g, 'sqrt(')
    .replace(/\s+/g, '');
}
const finite = value => Number.isFinite(value) && Math.abs(value) <= 1e100;
const near = (a, b) => finite(a) && finite(b) && Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(a), Math.abs(b));
const zero = () => new Map();
const constant = value => value === 0 ? zero() : new Map([['', value]]);
const keyFor = powers => [...powers].filter(([, power]) => power).sort(([a],[b]) => a.localeCompare(b)).map(([name,power]) => `${name}:${power}`).join(',');
const powersFor = key => new Map(key ? key.split(',').map(part => { const [name,power] = part.split(':'); return [name, Number(power)]; }) : []);
function validate(poly) {
  if (poly.size > 128 || [...poly].some(([key,value]) => !finite(value) || [...powersFor(key).values()].reduce((a,b)=>a+b,0) > 12)) throw Error('Expression too complex');
  for (const [key,value] of poly) if (value === 0) poly.delete(key);
  return poly;
}
function add(a,b,sign=1) {
  const result = new Map(a);
  for (const [key,value] of b) result.set(key, (result.get(key)||0) + sign*value);
  return validate(result);
}
function multiply(a,b) {
  const result = zero();
  for (const [ak,av] of a) for (const [bk,bv] of b) {
    const powers = powersFor(ak);
    for (const [name,power] of powersFor(bk)) powers.set(name, (powers.get(name)||0)+power);
    const key=keyFor(powers); result.set(key,(result.get(key)||0)+av*bv);
  }
  return validate(result);
}
function scalar(poly) {
  if ([...poly.keys()].some(key => key !== '')) throw Error('Not a constant');
  return poly.get('') || 0;
}
function power(base, exponent) {
  const n=scalar(exponent);
  if (base.size <= 1 && (!base.size || base.has(''))) {
    const value=scalar(base)**n; if (!finite(value)) throw Error('Undefined power'); return constant(value);
  }
  if (!Number.isInteger(n)||n<0||n>12) throw Error('Unsupported algebra power');
  let value=constant(1); for (let i=0;i<n;i++) value=multiply(value,base); return value;
}
/** Only real arithmetic and polynomial identities are recognized. Rational identities with variable denominators are intentionally not inferred. */
function parseExpression(source) {
  if (!source || source.length>MAX_LENGTH) throw Error('Empty or too long');
  const tokens=source.match(/sqrt|pi|\d+(?:\.\d+)?|\.\d+|[a-zπ]|[()+*/^\-]/g);
  if (!tokens || tokens.join('')!==source || tokens.length>120) throw Error('Unsupported notation');
  let pos=0, depth=0;
  const peek=()=>tokens[pos];
  function primary() {
    if (++depth>24) throw Error('Too deep');
    const token=tokens[pos++]; let value;
    if (token==='(') { value=expression(); if(tokens[pos++]!==')') throw Error('Missing bracket'); }
    else if (token==='sqrt') { if(tokens[pos++]!=='(') throw Error('Missing bracket'); const n=scalar(expression()); if(tokens[pos++]!==')'||n<0)throw Error('Invalid root'); value=constant(Math.sqrt(n)); }
    else if (/^(?:\d|\.)/.test(token||'')) value=constant(Number(token));
    else if(token==='pi'||token==='π') value=constant(Math.PI);
    else if(/^[a-z]$/.test(token||'')) value=new Map([[`${token}:1`,1]]);
    else throw Error('Expected a value');
    depth--; return value;
  }
  function exponent() { let left=primary(); if(peek()==='^') {pos++;left=power(left,unary());} return left; }
  function unary() { if(peek()==='+'){pos++;return unary();} if(peek()==='-'){pos++;return multiply(constant(-1),unary());} return exponent(); }
  function product() {
    let left=unary();
    while(pos<tokens.length) {
      const token=peek();
      if(token==='*'||token==='/') {
        pos++;const right=unary();
        if(token==='*')left=multiply(left,right);
        else {const divisor=scalar(right);if(divisor===0)throw Error('Division by zero');left=multiply(left,constant(1/divisor));}
      } else if(token==='('||token==='sqrt'||token==='pi'||token==='π'||/^[a-z]$/.test(token||'')) left=multiply(left,unary());
      else break;
    }
    return left;
  }
  function expression() {let left=product();while(peek()==='+'||peek()==='-'){const sign=tokens[pos++]==='+'?1:-1;left=add(left,product(),sign);}return left;}
  const result=expression(); if(pos!==tokens.length)throw Error('Trailing content'); return result;
}
const polynomialEqual=(a,b)=>{const keys=new Set([...a.keys(),...b.keys()]);return [...keys].every(key=>near(a.get(key)||0,b.get(key)||0));};
function stripUnit(text,unit) {
  if (!unit) return text;
  const aliases = { 'процентах': ['процентах', '%'], 'часах': ['часах', 'ч'], 'градусах': ['градусах', '°'], 'см': ['см'], 'см²': ['см²'], 'см³': ['см³'] };
  const suffixes=(aliases[unit] || [unit]).map(normalizeMathAnswer).sort((a,b)=>b.length-a.length);
  const suffix=suffixes.find(candidate=>candidate && text.endsWith(candidate));
  return suffix ? text.slice(0,-suffix.length) : text;
}
function normalizeCandidate(value, question) {
  let text=normalizeMathAnswer(value);
  text=stripUnit(text,question.answerSpec?.unit);
  // A final answer such as x=3 is accepted; arbitrary equations are not solved.
  if (/^[a-z]=/.test(text)) text=text.slice(2);
  return text;
}
export function evaluateAnswer(question, input) {
  if (!question) return {valid:false,correct:false,reason:'missing-question'};
  if (question.inputMode==='written'||question.answerSpec?.kind==='self-check') return {valid:false,correct:false,reason:'requires-self-check'};
  if (question.inputMode!=='text') {
    const valid=Number.isInteger(input)&&input>=0&&input<(question.options?.length||0);
    return {valid,correct:valid&&input===question.answer,normalized:input};
  }
  if (typeof input!=='string'||!input.trim()||input.length>MAX_LENGTH) return {valid:false,correct:false,reason:'empty-or-too-long'};
  const normalized=normalizeCandidate(input,question);
  const expected=[...(question.acceptedAnswers||[]),question.expectedAnswer,question.answerSpec?.value]
    .filter(value=>value!==undefined&&value!==null).map(value=>normalizeCandidate(value,question));
  if(!expected.length) return {valid:false,correct:false,normalized,reason:'unsupported-answer'};
  if(expected.includes(normalized)) return {valid:true,correct:true,normalized};
  try {
    const actual=parseExpression(normalized);
    for(const candidate of expected) {
      try { if(polynomialEqual(actual,parseExpression(candidate)))return {valid:true,correct:true,normalized}; }catch{}
    }
  } catch { /* Definitions and constrained sets are checked against explicit accepted forms. */ }
  return {valid:true,correct:false,normalized};
}
export const checkAnswer=(question,input)=>evaluateAnswer(question,input).correct;
