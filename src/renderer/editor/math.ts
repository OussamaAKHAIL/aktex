// AKTeX — find formulas in LaTeX source and prepare them for KaTeX.
// Pure text functions: no DOM, no editor, no rendering.

export interface Formula {
  /** Ready for KaTeX: no delimiters, no labels, supported environments only. */
  latex: string;
  display: boolean;
}

export interface MathRange extends Formula {
  /** Offsets of the whole formula, delimiters included. */
  from: number;
  to: number;
  /** Source between the delimiters, exactly as written. */
  body: string;
}

interface Opener {
  open: string;
  close: string;
  display: boolean;
  /** KaTeX environment to wrap the body in, or null to render the body alone. */
  environment: string | null;
}

// LaTeX math environment → KaTeX equivalent. Starred names avoid fake equation
// numbers in the preview; KaTeX has no flalign, multline or eqnarray.
const MATH_ENVIRONMENTS = new Map<string, string | null>([
  ['math', null],
  ['displaymath', null],
  ['equation', null],
  ['align', 'align*'],
  ['flalign', 'align*'],
  ['eqnarray', 'align*'],
  ['alignat', 'alignat*'],
  ['gather', 'gather*'],
  ['multline', 'gather*'],
]);

const ENVIRONMENT_BEGIN = /\\begin\{([a-zA-Z]+)(\*?)\}/y;
const LITERAL_BEGIN = /\\begin\{((?:verbatim|Verbatim|lstlisting|minted|comment)\*?)\}/y;
const LITERAL_INLINE = /\\(?:verb\*?|lstinline(?:\[[^\]\n]*\])?)([^a-zA-Z*\s])/y;
const BLANK_LINE = /\n[ \t\r]*\n/y;

function matchAt(pattern: RegExp, text: string, index: number): RegExpExecArray | null {
  pattern.lastIndex = index;
  return pattern.exec(text);
}

function lineEnd(text: string, index: number): number {
  const end = text.indexOf('\n', index);
  return end < 0 ? text.length : end;
}

/** End of a verbatim block or `\verb` starting here, where `$` is plain text. */
function literalEnd(text: string, index: number): number | null {
  const block = matchAt(LITERAL_BEGIN, text, index);
  if (block) {
    const close = `\\end{${block[1]}}`;
    const end = text.indexOf(close, index);
    return end < 0 ? text.length : end + close.length;
  }
  const inline = matchAt(LITERAL_INLINE, text, index);
  if (inline) {
    const end = text.indexOf(inline[1] === '{' ? '}' : inline[1], index + inline[0].length);
    return end < 0 || end > lineEnd(text, index) ? null : end + 1;
  }
  return null;
}

function openerAt(text: string, index: number): Opener | null {
  if (text.startsWith('$$', index)) return { open: '$$', close: '$$', display: true, environment: null };
  if (text[index] === '$') return { open: '$', close: '$', display: false, environment: null };
  if (text.startsWith('\\[', index)) return { open: '\\[', close: '\\]', display: true, environment: null };
  if (text.startsWith('\\(', index)) return { open: '\\(', close: '\\)', display: false, environment: null };

  const begin = matchAt(ENVIRONMENT_BEGIN, text, index);
  const environment = begin ? MATH_ENVIRONMENTS.get(begin[1]) : undefined;
  if (!begin || environment === undefined) return null;
  return {
    open: begin[0],
    close: `\\end{${begin[1]}${begin[2]}}`,
    display: begin[1] !== 'math',
    environment,
  };
}

/**
 * Offset of the closing delimiter, or null when the formula never closes. Math
 * cannot cross a blank line or leave its `{…}` group, so one stray `$` never
 * turns the rest of the document into a formula.
 */
export function findClose(text: string, start: number, close: string): number | null {
  let depth = 0;
  let index = start;
  while (index < text.length) {
    if (depth === 0 && text.startsWith(close, index)) return index;
    const char = text[index];
    if (char === '\\') { index += 2; continue; }
    if (char === '%') { index = lineEnd(text, index); continue; }
    if (char === '\n' && matchAt(BLANK_LINE, text, index)) return null;
    if (char === '{') depth += 1;
    if (char === '}') depth -= 1;
    if (depth < 0) return null;
    index += 1;
  }
  return null;
}

function withoutLabels(latex: string): string {
  return latex.replace(/\\label\s*\{[^}]*\}/g, '').trim();
}

function* mathRanges(text: string): Generator<MathRange> {
  let index = 0;
  while (index < text.length) {
    const char = text[index];
    if (char === '%') { index = lineEnd(text, index); continue; }
    if (char !== '\\' && char !== '$') { index += 1; continue; }

    const literal = literalEnd(text, index);
    if (literal !== null) { index = literal; continue; }

    const opener = openerAt(text, index);
    // Not math: step over the escaped character (`\$`, `\\`, `\%`) or command.
    if (!opener) { index += 2; continue; }

    const bodyStart = index + opener.open.length;
    const bodyEnd = findClose(text, bodyStart, opener.close);
    if (bodyEnd === null) { index = bodyStart; continue; }

    const to = bodyEnd + opener.close.length;
    const body = text.slice(bodyStart, bodyEnd);
    const content = withoutLabels(body);
    if (content) {
      const { environment, display } = opener;
      const latex = environment ? `\\begin{${environment}}${content}\\end{${environment}}` : content;
      yield { from: index, to, body, latex, display };
    }
    index = to;
  }
}

export function findAllMath(text: string): MathRange[] {
  return [...mathRanges(text)];
}

/** The formula that contains the character at `offset`, delimiters included. */
export function findMathAt(text: string, offset: number): MathRange | null {
  for (const range of mathRanges(text)) {
    if (range.from > offset) return null;
    if (offset < range.to) return range;
  }
  return null;
}

/** Start of the innermost `\text{…}` or similar still open at the end, or null. */
function openTextGroup(before: string): number | null {
  const open: Array<number | null> = [];
  for (let index = 0; index < before.length; index += 1) {
    if (before[index] === '\\') index += 1;
    else if (before[index] === '}') open.pop();
    else if (before[index] === '{') {
      const isText = /\\(?:text(?:rm|bf|it|sf|tt|sc|sl|up|md|normal)?|mbox|intertext)\s*$/.test(before.slice(0, index));
      open.push(isText ? index + 1 : null);
    }
  }
  return open.filter((start) => start !== null).pop() ?? null;
}

/** Whether text added at `offset` lands inside a formula, even one not closed yet. */
export function isInMath(text: string, offset: number): boolean {
  // Math cannot cross a blank line.
  const before = text.slice(0, offset).split(/\n[ \t\r]*\n/).pop() ?? '';
  const group = openTextGroup(before);
  // Such a group is normal text, also within a formula: only its own content counts.
  if (group !== null) return isInMath(text.slice(offset - before.length + group), before.length - group);

  const formula = findMathAt(text, offset);
  if (formula) return offset > formula.from;
  // A formula is still open if closing it here works.
  const environments = before.match(/\\begin\{[a-zA-Z]+\*?\}/g) ?? [];
  return ['$', '$$', '\\)', '\\]', ...environments.map((begin) => begin.replace('begin', 'end'))].some((close) =>
    ['', '}', '}}', '}}}'].some((braces) => findMathAt(`${before}x${braces}${close}`, before.length) !== null));
}

export function findFirstMath(text: string): MathRange | null {
  const first = mathRanges(text).next();
  return first.done ? null : first.value;
}

/** The formula when `source` is exactly one delimited formula, otherwise null. */
export function parseDelimited(source: string): MathRange | null {
  const text = source.trim();
  const math = findFirstMath(text);
  return math && math.from === 0 && math.to === text.length ? math : null;
}

/**
 * The formula in text the user selected on purpose: the first delimited one, or
 * the selection itself when it is bare LaTeX such as `\frac{a}{b}`.
 */
export function formulaFromSelection(selection: string): Formula | null {
  const math = findFirstMath(selection);
  if (math) return math;
  const latex = withoutLabels(selection);
  // Rows copied from inside an align block still need an alignment around them.
  if (/(?:^|[^\\])&/.test(latex) && !latex.includes('\\begin{')) {
    return { latex: `\\begin{aligned}${latex}\\end{aligned}`, display: true };
  }
  return /\\[a-zA-Z]+|[\^_{}]/.test(latex) ? { latex, display: false } : null;
}
