// AKTeX — reads a list, so that its window can change it, and writes it back.
// Pure text functions: no DOM, no editor.
import { COUNTERS, LEVELS, LISTS, ListKind, MARKS, TICKED } from './lists';
import { withoutSamples } from './packages';
import { lineStart } from './places';

export interface ListItem {
  /** On which slides it shows, such as `<2->`. */
  overlay: string;
  /** What is between its [ ], or null without them. */
  mark: string | null;
  /** Its LaTeX, which can hold another list. */
  text: string;
}

export interface FoundList {
  from: number;
  to: number;
  /** The spaces before it. */
  indent: string;
  name: string;
  /** What follows \begin{…}, such as `[a.]`. */
  options: string;
  /** Settings before the first item. */
  head: string;
  items: ListItem[];
  /** How many numbered lists it is in. */
  depth: number;
  /** Null when it has settings of its own, so it is none of the kinds that AKTeX makes. */
  kind: ListKind | null;
}

/** How AKTeX writes letters and Roman numbers, for a list at one of the levels. */
const COUNTER = /\\renewcommand\{\\theenum(i{1,3}|iv)\}\{\\(alph|Alph|roman)\{enum\1\}\}/;
const isNumbered = (kind: ListKind | null, name: string): boolean => (kind ? kind === 'numbers' || COUNTERS[kind] !== undefined : name === 'enumerate');

/** Offset after the bracket that closes the one at `open`, or -1. Braces keep a ] from closing it. */
function afterBracket(text: string, open: number): number {
  const close = text[open] === '[' ? ']' : '>';
  let depth = 0;
  for (let index = open + 1; index < text.length; index += 1) {
    if (text[index] === '\\') index += 1;
    else if (text[index] === '{') depth += 1;
    else if (text[index] === '}') depth -= 1;
    else if (text[index] === close && depth === 0) return index + 1;
  }
  return -1;
}

function kindOf(name: string, options: string, head: string, items: ListItem[], depth: number): ListKind | null {
  if (name === 'description') return options ? null : 'terms';
  // A list with only ticks can be of another kind, unless they are the ones of AKTeX.
  const isTask = ({ mark }: ListItem): boolean => `[${mark}]` === MARKS.tasks || TICKED.includes(mark ?? '');
  if (name === 'itemize' && !options && items.every(isTask) && items.some(({ mark }) => `[${mark}]` === MARKS.tasks || mark === TICKED[0])) return 'tasks';
  const marks = [...new Set(items.map(({ mark }) => (mark === null ? '' : `[${mark}]`)))];
  if (marks.length > 1) return null;
  if (name === 'itemize') {
    if (options) return null;
    return marks[0] ? (marks[0] === MARKS.dashes ? 'dashes' : null) : 'bullets';
  }
  if (marks[0]) return null;
  const lettered = ['letters', 'capitals', 'romans'] as const;
  if (options) return lettered.find((kind) => COUNTERS[kind]?.[1] === options) ?? null;
  const [, level, command] = COUNTER.exec(head) ?? [];
  return level && level === LEVELS[depth] ? lettered.find((kind) => COUNTERS[kind]?.[0] === command) ?? null : 'numbers';
}

/** The innermost list around `offset`, or right before it. Null when there is none that AKTeX can read. */
export function findList(source: string, offset: number): FoundList | null {
  const text = withoutSamples(source);
  const open: Array<{ name: string; from: number; body: number }> = [];
  for (const match of text.matchAll(/\\(begin|end)\s*\{([^}]*)\}/g)) {
    const [token, kind, name] = match;
    const end = match.index + token.length;
    if (kind === 'begin') {
      open.push({ name, from: match.index, body: end });
      continue;
    }
    const index = open.map((environment) => environment.name).lastIndexOf(name);
    if (index < 0) continue;
    const [{ from, body }] = open.splice(index);
    if (!LISTS.includes(name) || offset > end) continue;
    const start = lineStart(source, from);
    const indent = source.slice(start, from);
    if (offset < (indent.trim() ? from : start)) continue; // after the cursor, but one around it can follow
    const depth = open.filter((environment) => environment.name === 'enumerate').length;
    return readList(source, text, { name, from, body, bodyEnd: match.index, to: end, indent: indent.trim() ? '' : indent, depth });
  }
  return null;
}

function readList(source: string, text: string, place: { name: string; from: number; body: number; bodyEnd: number; to: number; indent: string; depth: number }): FoundList | null {
  const { name, from, bodyEnd, to, indent, depth } = place;
  let start = place.body;
  while (text[start] === '[' || text[start] === '<') {
    const after = afterBracket(text, start);
    if (after < 0 || after > bodyEnd) return null;
    start = after;
  }
  const starts: number[] = [];
  let inside = 0; // of another environment
  for (const match of text.slice(start, bodyEnd).matchAll(/\\(begin|end)\s*\{[^}]*\}|\\item(?![a-zA-Z@])/g)) {
    if (match[1]) inside += match[1] === 'begin' ? 1 : -1;
    else if (inside === 0) starts.push(start + match.index);
  }
  if (starts.length === 0) return null;
  const items: ListItem[] = [];
  for (const [index, at] of starts.entries()) {
    const end = starts[index + 1] ?? bodyEnd;
    let next = at + '\\item'.length;
    let overlay = '';
    if (text[next] === '<') {
      const after = afterBracket(text, next);
      if (after < 0 || after > end) return null;
      overlay = source.slice(next, after);
      next = after;
    }
    const open = next + (/^\s*/.exec(text.slice(next, end))?.[0].length ?? 0);
    let mark: string | null = null;
    if (text[open] === '[' && open < end) {
      const after = afterBracket(text, open);
      if (after < 0 || after > end) return null;
      mark = source.slice(open + 1, after - 1);
      next = after;
    }
    items.push({ overlay, mark, text: source.slice(next, end).trim().replace(/^\{\}(?=\[)/, '') });
  }
  const options = source.slice(place.body, start);
  const head = source.slice(start, starts[0]).trim();
  const list = { from, to, indent, name, options, head, items, depth, kind: kindOf(name, options, head, items, depth) };
  // Only a list that comes back as it was may be opened: spaces around its items do not count.
  const written = writeList(list, list.kind, items, false);
  const bare = (latex: string): string => latex.replace(/\s+/g, '');
  return 'latex' in written && bare(written.latex) === bare(source.slice(from, to)) ? list : null;
}

/** The LaTeX of the list with these items, as another kind when `kind` is not its own. */
export function writeList(list: FoundList, kind: ListKind | null, items: ListItem[], isBeamer: boolean): { latex: string } | { error: string } {
  let { name, options, head } = list;
  let texts = items.map(({ text }) => text);
  if (kind && kind !== list.kind) {
    const wasNumbered = isNumbered(list.kind, name);
    const willBe = isNumbered(kind, name);
    if (willBe && list.depth >= LEVELS.length) return { error: 'LaTeX allows four numbered lists inside each other, not more.' };
    const [command, beamer] = COUNTERS[kind] ?? [];
    const counter = `enum${LEVELS[list.depth]}`;
    name = willBe ? 'enumerate' : kind === 'terms' ? 'description' : 'itemize';
    options = isBeamer && beamer ? beamer : '';
    head = [command && !isBeamer ? `\\renewcommand{\\the${counter}}{\\${command}{${counter}}}` : '', head.replace(COUNTER, '').trim()].filter(Boolean).join('\n');
    // Lists with letters inside this one count from another level now.
    const step = Number(willBe) - Number(wasNumbered);
    texts = texts.map((text) => text.replace(new RegExp(COUNTER, 'g'), (all: string, level: string) => {
      const next = LEVELS[LEVELS.indexOf(level) + step];
      return next ? all.split(`enum${level}}`).join(`enum${next}}`) : all;
    }));
  }
  const lines = items.map(({ overlay, mark }, index) => {
    const written = mark === null ? '' : `[${mark}]`;
    const isOwn = kind === null || (kind === 'terms' && kind === list.kind) || (kind === 'tasks' && TICKED.includes(mark ?? ''));
    const own = isOwn ? written : kind === 'terms' ? written || '[]' : MARKS[kind] ?? '';
    // \item would take a [ at the start of the text as its mark.
    return `${list.indent}  \\item${overlay}${own} ${!own && texts[index].startsWith('[') ? '{}' : ''}${texts[index]}`;
  });
  const settings = head ? head.split('\n').map((line) => `${list.indent}  ${line.trim()}`) : [];
  return { latex: [`\\begin{${name}}${options}`, ...settings, ...lines, `${list.indent}\\end{${name}}`].join('\n') };
}
