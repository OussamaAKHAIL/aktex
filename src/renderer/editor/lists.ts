// AKTeX — turns lines into a list.
// Pure text functions: no DOM, no editor.
import { isInMath } from './math';
import { withoutSamples } from './packages';
import { BEFORE_TEXT, TextEdit, braceDepth, isBeforeText, isInSample, lineEnd, lineStart, openEnvironments } from './places';

export type ListKind = 'bullets' | 'dashes' | 'tasks' | 'numbers' | 'letters' | 'capitals' | 'romans' | 'terms';

/** What goes after \item. Terms are written per line. */
export const MARKS: Partial<Record<ListKind, string>> = { dashes: '[--]', tasks: '[$\\square$]' };
/** A box with a tick. The others are what people write by hand, and stay as they are. */
export const TICKED = ['$\\rlap{\\checkmark}\\square$', '$\\boxtimes$', '$\\checkmark$', '$\\blacksquare$'];
/** The LaTeX command that counts, and how Beamer writes it. */
export const COUNTERS: Partial<Record<ListKind, [command: string, beamer: string]>> = {
  letters: ['alph', '[a.]'], capitals: ['Alph', '[A.]'], romans: ['roman', '[i.]'],
};
export const LEVELS = ['i', 'ii', 'iii', 'iv'];
export const LISTS = ['itemize', 'enumerate', 'description'];

/** Environments whose content is not text in lines. */
const WITHOUT_LISTS = /^(?:tabular.*|tabu|longtable|array|tabbing|tikzpicture|tikzcd|picture|.*axis|filecontents\*?)$/;
/** LaTeX that is not the text of one item. */
const NOT_ITEM = /(?<!\\)&|\\(?:begin|end|item|caption|usepackage|documentclass|part|chapter|(?:sub){0,2}section|(?:sub)?paragraph)(?![a-zA-Z])/;
/** Marks that pasted lists have. */
const TYPED_MARK = /^(?:[-–•*◦▪]|\(?(\d{1,3}|[a-zA-Z])[.)])\s+/;

/** Without the marks of a pasted list. “J. Smith” or “12. March” stays: only 1, 2, 3 or a, b, c counts. */
function withoutMarks(items: string[]): string[] {
  const marks = items.map((item) => TYPED_MARK.exec(item));
  const isList = items.length > 1 && marks.every((mark, index) =>
    mark && (!mark[1] || [String(index + 1), String.fromCharCode(97 + index)].includes(mark[1].toLowerCase())));
  return isList ? items.map((item, index) => item.slice(marks[index]?.[0].length)) : items;
}

/**
 * Makes the selected lines, or the line at the cursor, a list: one item per line. An
 * empty line gets a list with one empty item. On an \item, a new list goes below it.
 */
export function makeList(source: string, from: number, to: number, kind: ListKind, isBeamer: boolean): TextEdit | string {
  if (isBeforeText(source, from)) return BEFORE_TEXT;
  const text = withoutSamples(source);
  let start = lineStart(source, from);
  // A triple click also selects the end of the line.
  let end = lineEnd(source, to > from && source[to - 1] === '\n' ? to - 1 : to);
  let indent = /^[ \t]*/.exec(source.slice(start, end))?.[0] ?? '';
  let opening = '';
  let items = source.slice(start, end).split('\n').map((line) => line.trim()).filter(Boolean);

  if (isInSample(source, from) || isInMath(source, start) || isInMath(source, end)) return 'Put the cursor in normal text, outside formulas, comments and sample code.';
  const itemEnd = from === to && /^\\item(?![a-zA-Z])/.test(items[0] ?? '') ? endOfItem(source, from) : null;
  if (itemEnd !== null) {
    start = itemEnd;
    end = itemEnd;
    indent += '  ';
    opening = '\n';
    items = [];
  }
  const before = text.slice(0, start);
  const environments = openEnvironments(before);
  const blocking = environments.find((name) => WITHOUT_LISTS.test(name));
  if (blocking) return `A list cannot be inside “${blocking}”. Put the cursor outside it.`;
  const lines = text.slice(start, end).split('\n');
  // A comment would hide the ] after a term.
  const isComment = source.slice(start, end).split('\n').some((line, index) =>
    line.trim() !== '' && (kind === 'terms' ? lines[index].trim() !== line.trim() : lines[index].trim() === ''));
  const paragraph = before.split(/\n[ \t\r]*\n/).pop() ?? '';
  if (isComment || items.some((item) => NOT_ITEM.test(item) || braceDepth(item) !== 0) || braceDepth(paragraph) > 0) {
    return 'Only lines of normal text can become a list. Select less, or put the cursor on an empty line.';
  }

  const isNumbered = kind === 'numbers' || COUNTERS[kind] !== undefined;
  const depth = environments.filter((name) => name === 'enumerate').length;
  if (isNumbered && depth >= LEVELS.length) return 'LaTeX allows four numbered lists inside each other, not more.';
  const name = isNumbered ? 'enumerate' : kind === 'terms' ? 'description' : 'itemize';
  const [command, beamer] = COUNTERS[kind] ?? [];
  const counter = `enum${LEVELS[depth]}`;

  const written = withoutMarks(items).map((item) => itemLine(item, kind));
  const head = [
    `${opening}${indent}\\begin{${name}}${isBeamer && beamer ? beamer : ''}`,
    // Changing \theenumi, not the label, makes \ref show the same letter.
    ...(command && !isBeamer ? [`${indent}  \\renewcommand{\\the${counter}}{\\${command}{${counter}}}`] : []),
    ...(written.length ? written : [`\\item${MARKS[kind] ?? (kind === 'terms' ? '[]' : '')} `]).map((line) => `${indent}  ${line}`),
  ].join('\n');
  return {
    from: start,
    to: end,
    text: `${head}\n${indent}\\end{${name}}`,
    cursor: start + head.length - (kind === 'terms' && written.length === 0 ? 2 : 0), // inside the [ ]
  };
}

function itemLine(item: string, kind: ListKind): string {
  if (kind === 'terms') {
    const [, term, meaning] = /^([^:]{1,80}):\s+(.+)$/.exec(item) ?? [];
    const isSplit = term !== undefined && braceDepth(term) === 0 && !isInMath(item, term.length);
    const label = isSplit ? term : item;
    return `\\item[${label.includes(']') ? `{${label}}` : label}]${isSplit ? ` ${meaning}` : ''}`;
  }
  const mark = MARKS[kind];
  // \item would take a [ at the start of the text as its mark.
  return `\\item${mark ?? ''} ${!mark && item.startsWith('[') ? '{}' : ''}${item}`;
}

/** Where the item at `offset` ends, in the innermost list around its line. Null outside a list. */
function endOfItem(source: string, offset: number): number | null {
  if (isInSample(source, offset)) return null;
  const line = lineEnd(source, offset);
  const open: string[] = [];
  let depth: number | null = null; // in the list, below the environments that are open at the line
  for (const match of withoutSamples(source).matchAll(/\\(begin|end)\s*\{([^}]*)\}|\\item(?![a-zA-Z])/g)) {
    const [, kind, name] = match;
    if (depth === null && match.index >= line) {
      const index = open.map((environment) => LISTS.includes(environment)).lastIndexOf(true);
      if (index < 0) return null;
      depth = open.length - 1 - index; // such as a formula inside the item
    }
    if (depth !== null) {
      if (depth === 0 && kind !== 'begin') return source.slice(0, match.index).trimEnd().length;
      depth += kind === 'begin' ? 1 : kind === 'end' ? -1 : 0;
    } else if (kind === 'begin') open.push(name);
    else if (kind === 'end' && open.includes(name)) open.length = open.lastIndexOf(name);
  }
  return null;
}
