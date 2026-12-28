// AKTeX — functions of x for the plot generator: from what the user types to pgfplots, to the
// legend, and to numbers for the preview. Pure text functions: no DOM, no editor.

export type Result<T> = T | { error: string };

export interface PlotFunction {
  /** As pgfplots calculates it. */
  formula: string;
  /** As it looks in the legend. */
  legend: string;
  /** Its value, as LaTeX finds it. Not finite where it has none. Throws an `AngleError`. */
  calculate: (x: number) => number;
  /** Why LaTeX cannot calculate it, or gets it wrong. The pencil still opens it, so it can be repaired. */
  problem?: string;
}

/** An even number steps over 0, where 1/x has no value. */
export const SAMPLES = 200;
/** LaTeX stops with an error a bit above this. */
const LARGEST_ANGLE = 6000;
class AngleError extends Error {}

const withAngle = (find: (angle: number) => number) => (angle: number): number => {
  if (Math.abs(angle) > LARGEST_ANGLE) throw new AngleError();
  return find(angle);
};

const CONSTANTS: Record<string, number> = { e: Math.E, pi: Math.PI };
/** What pgfplots knows. The numbers must be the same as in the PDF. */
const FUNCTIONS: Record<string, (...values: number[]) => number> = {
  sin: withAngle(Math.sin), cos: withAngle(Math.cos), tan: withAngle(Math.tan), asin: Math.asin, acos: Math.acos, atan: Math.atan,
  sinh: Math.sinh, cosh: Math.cosh, tanh: Math.tanh, exp: Math.exp, ln: Math.log, log10: Math.log10, log2: Math.log2,
  sqrt: Math.sqrt, abs: Math.abs, min: Math.min, max: Math.max,
  mod: (a, b) => a - b * Math.trunc(Math.trunc(a) / Math.trunc(b)), // LaTeX divides whole numbers
  floor: Math.floor, ceil: Math.ceil, round: (value) => Math.sign(value) * Math.round(Math.abs(value)), sign: Math.sign,
};
const WITH_COMMA = ['min', 'max', 'mod'];
export const FUNCTION_NAMES = Object.keys(FUNCTIONS);

/** What people write for a function that has another name here. */
const OTHER_NAMES: Record<string, string> = {
  log: 'write ln(x) or log10(x).', lg: 'write log10(x).', tg: 'write tan(x).', cot: 'write 1/tan(x).', sec: 'write 1/cos(x).', csc: 'write 1/sin(x).',
  arcsin: 'write asin(x).', arccos: 'write acos(x).', arctan: 'write atan(x).', root: 'write sqrt(x).',
};

const UNREADABLE = 'AKTeX cannot read this. Is a sign missing?';

/** Turns a formula into a calculation. Throws, in words for the user, when LaTeX could not do it. */
function readFormula(formula: string): (x: number) => number {
  const unreadable = new Error(UNREADABLE);
  // LaTeX leaves out spaces too: 1 000 is 1000.
  const tokens = formula.replace(/\s+/g, '').match(/\d+(?:\.\d*)?(?:e[+-]?\d+)?|\.\d+(?:e[+-]?\d+)?|[a-z][a-z\d]*|./g) ?? [];
  let next = 0;
  const take = (wanted: string): boolean => tokens[next] === wanted && Boolean((next += 1));
  type Part = (x: number) => number;

  const value = (): Part => {
    const token = tokens[next] ?? '';
    next += 1;
    if (token === '(') {
      const inside = sum();
      if (!take(')')) throw unreadable;
      return inside;
    }
    if (token === 'x') return (x) => x;
    if (token in CONSTANTS) return () => CONSTANTS[token];
    if (token in FUNCTIONS && take('(')) {
      const values = [sum()];
      while (take(',')) values.push(sum());
      if (!take(')') || (!['min', 'max'].includes(token) && values.length !== FUNCTIONS[token].length)) throw unreadable;
      // With 0.5 LaTeX stops, and with 1.5 it draws something else.
      if (token === 'mod' && !(Math.abs(values[1](NaN)) >= 1 && Number.isInteger(values[1](NaN)))) {
        throw new Error('after the comma, mod needs a whole number, as in mod(x, 2).');
      }
      return (x) => FUNCTIONS[token](...values.map((part) => part(x)));
    }
    const number = Number(token || NaN);
    if (Number.isNaN(number)) throw unreadable;
    return () => number;
  };
  const power = (): Part => {
    let result = value();
    while (take('^')) {
      const base = result;
      take('+');
      const exponent = value();
      result = (x) => base(x) ** exponent(x);
    }
    return result;
  };
  // A sign counts for the whole product after it: -x^2 is -(x^2), and 1/-2x is 1/(-2x).
  const signed = (): Part => {
    if (take('+')) return product();
    if (!take('-')) return power();
    const part = product();
    return (x) => -part(x);
  };
  const product = (): Part => {
    let result = signed();
    for (;;) {
      const left = result;
      const isTimes = take('*');
      if (!isTimes && !take('/')) return result;
      const right = signed();
      result = isTimes ? (x) => left(x) * right(x) : (x) => left(x) / right(x);
    }
  };
  const sum = (): Part => {
    let result = product();
    for (;;) {
      const left = result;
      const isPlus = take('+');
      if (!isPlus && !take('-')) return result;
      const right = product();
      result = isPlus ? (x) => left(x) + right(x) : (x) => left(x) - right(x);
    }
  };

  const result = sum();
  if (next < tokens.length) throw unreadable;
  return result;
}

/** One typed function, or what is wrong with it. */
export function readFunction(typed: string): Result<PlotFunction> {
  const refuse = (why: string): { error: string } => ({ error: `“${typed.trim()}”: ${why}` });
  let text = typed.trim().toLowerCase().replace(/^(?:y|f\(x\))\s*=\s*/, '');
  // 0,5 as in French, unless the comma could also separate two values.
  if (!/min|max|mod/.test(text)) text = text.replace(/(\d),(\d)/g, '$1.$2');
  else if (/\d,\d/.test(text)) return refuse('next to min, max or mod, write 0.5 with a point and put a space after other commas.');

  if (/\^\s*-/.test(text)) return refuse('put a negative power in parentheses, as in e^(-x).');
  if (/\^\s*(?:[\w.]+|\([^()]*\))\s*\^/.test(text)) return refuse('use parentheses to show which power comes first.');
  const strange = text.match(/[^a-z\d\s+\-*/^().,]/u);
  if (strange) return refuse(`AKTeX cannot use “${strange[0]}” here.`);
  // pgfplots needs every multiplication written out: 2x, 3(x+1), (x+1)(x-1), x sin(x).
  const formula = text
    .replace(/(?<![a-z]\d*)(\d)\s*(?=[a-z(])(?!e[+-]?\d)/g, '$1*')
    .replace(/\)\s*(?=[a-z\d(])/g, ')*')
    .replace(/\b(x|pi|e)(?:\s+(?=[a-z\d(])|(?=\())/g, '$1*');
  for (const [name] of formula.replace(/\d+(?:\.\d+)?e[+-]?\d+/g, '0').matchAll(/[a-z][a-z\d]*(?!\w)(?:\s*\()?/g)) {
    const word = name.replace(/\W+$/, '');
    if (word === 'x' || word in CONSTANTS) continue;
    if (!(word in FUNCTIONS)) return refuse(OTHER_NAMES[word] ?? `AKTeX does not know “${word}”.`);
    if (!name.endsWith('(')) return refuse(`write ${word}(x), with parentheses.`);
  }
  const open: string[] = []; // the function before each open parenthesis
  for (let index = 0; index < formula.length; index += 1) {
    if (formula[index] === '(') open.push(/[a-z]\w*(?=\s*$)/.exec(formula.slice(0, index))?.[0] ?? '');
    if (formula[index] === ')' && open.pop() === undefined) return refuse('there is a “)” without a “(”.');
    if (formula[index] === ',' && !WITH_COMMA.includes(open.at(-1) ?? '')) return refuse('put each function on its own line.');
  }
  if (open.length > 0) return refuse('a “)” is missing.');
  if (/\(\s*\)/.test(formula)) return refuse('write something between “(” and “)”.');
  if (/[+\-*/^,(]\s*(?:[*/^,)]|$)|^\s*[*/^,]/.test(formula)) return refuse('something is missing next to a sign.');

  const legend = formula
    .replace(/\^\s*([a-z]+\d*\([^()]*\)|[\w.]+)/g, '^{$1}')
    .replace(/\^\s*\(([^()]*)\)/g, '^{$1}')
    .replace(/[a-z]+\d*(?=\s*\()/g, '\\mathrm{$&}')
    .replace(/(?<![a-z])pi(?![a-z])/g, '\\pi ')
    .replace(/\s*\*\s*(?=\d)/g, ' \\cdot ')
    .replace(/\s*\*\s*/g, '\\,');
  const result = { formula, legend: `$${legend}$` };
  try {
    return { ...result, calculate: readFormula(formula) };
  } catch (error) {
    return { ...result, calculate: () => NaN, problem: refuse(error instanceof RangeError ? UNREADABLE : (error as Error).message).error }; // too many parentheses
  }
}

/** The points of a curve, or why it cannot be drawn. `typed` is what to call it. */
export function samplePoints(typed: string, { calculate }: PlotFunction, from: number, to: number): Result<Array<[x: number, y: number]>> {
  // LaTeX rounds its steps, and ends right before the last x.
  const step = ((to - from) / (SAMPLES - 1)) * 0.99999;
  try {
    const all = Array.from({ length: SAMPLES }, (_item, index) => from + index * step).map((x): [number, number] => [x, calculate(x)]);
    const points = all.filter(([, y]) => Number.isFinite(y));
    // 1/x has no value at 0. Next to numbers this large, a value is missing because it is larger still.
    if (all.some(([, y]) => Math.abs(y) === Infinity) && points.some(([, y]) => Math.abs(y) > 1e100)) {
      return { error: `“${typed}” gets too large to draw. Choose smaller numbers for x.` };
    }
    return points.length > 0 ? points : { error: `“${typed}” has no value for x from ${from} to ${to}.` };
  } catch (error) {
    if (!(error instanceof AngleError)) throw error;
    return { error: `“${typed}”: the angle gets too large for LaTeX. Choose smaller numbers for x.` };
  }
}
