// AKTeX — finds what the visual mode draws: titles, styled text, formulas, pictures, tables and plots.
// Pure text functions: no DOM, no editor.
import { aroundTable } from './insertions';
import { findAllMath } from './math';
import { withoutComments, withoutSamples } from './packages';
import { closingBrace, lineStart } from './places';
import { Grid, ROOM, cssLength, readGrid } from './tables';

/** Text that stays text: only the command around it is hidden. */
export interface TextPart {
  kind: 'text';
  /** Name of its look, such as `section` or `textbf`. */
  look: string;
  from: number;
  to: number;
  /** Where the text itself starts and ends. */
  textFrom: number;
  textTo: number;
}

export interface MathPart {
  kind: 'math';
  from: number;
  to: number;
  latex: string;
  display: boolean;
  /** Has its lines for itself. */
  isBlock: boolean;
}

/** What a block shows, from top to bottom. Items stand next to each other when there is room. */
export type Item =
  | { kind: 'picture'; path: string; width: string; height: string; scale: number; page: number }
  | { kind: 'table'; grid: Grid; rowHeight: number }
  | { kind: 'plot'; latex: string }
  | { kind: 'caption'; latex: string }
  | { kind: 'break' }
  | { kind: 'box'; width: string; items: Item[] };

/** A picture, table or plot, or the figure with some of them. */
export interface BlockPart {
  kind: 'block';
  from: number;
  to: number;
  items: Item[];
  isBlock: boolean;
}

export type VisualPart = TextPart | MathPart | BlockPart;

const TITLE = String.raw`(part|chapter|(?:sub){0,2}section|(?:sub)?paragraph|frame(?:sub)?title)\*?(?:<[^>\n]*>)?(?:\[[^\]\n]*\])?`;
const STYLE = 'textbf|textit|emph|underline|textsc|textsf|texttt';
const COMMANDS = new RegExp(String.raw`(?<!\\)(?:\\\\)*\\(?:${TITLE}|(${STYLE})|begin\{(frame)\}(?:<[^>\n]*>)?(?:\[[^\]\n]*\])*)[ \t]*\{`, 'g');
const BLOCK = /\\begin\s*\{(?:(?:sideways)?(?:figure|table)\*?|wrap(?:figure|table)|center|tabular[x*]?|tikzpicture)\}|\\includegraphics(?![a-zA-Z])/g;

/** Commands that show nothing by themselves. */
const SILENT = new RegExp([
  String.raw`~|\\[,;: ]`,
  String.raw`\\(?:centering|raggedright|raggedleft|noindent|par|(?:small|med|big)skip|[hv]fill?|q?quad|tiny|scriptsize|footnotesize|small|normalsize|large|leavevmode|phantomsection)(?![a-zA-Z])`,
  String.raw`\\(?:label|[hv]space\*?|captionsetup(?:\[[^\]]*\])?)\s*\{[^{}]*\}`,
  String.raw`\\setlength\s*(?:\{[^{}]*\}|\\[a-zA-Z]+)\s*\{[^{}]*\}`,
].join('|'), 'y');
const ROW_HEIGHT = /\\renewcommand\s*(?:\{\\arraystretch\}|\\arraystretch)\s*\{([\d.]+)\}/y;
const NEW_LINE = new RegExp(String.raw`\\\\\*?${ROOM}`, 'y');
const PICTURE = /\\includegraphics\s*(?:\[([^\]]*)\])?\s*\{([^{}\n]*)\}/y;
const CAPTION = /\\(?:caption(?:of\s*\{[^{}]*\})?|subcaption)\*?\s*(?:\[[^\]]*\])?\s*\{/y;
/** An environment, with the width of its box when it has one. */
const BEGIN = /\\begin\s*\{([a-zA-Z]+\*?)\}/y;
const BOX = /(?:\s*\[[^\]]*\])*(?:\s*\{([^{}]*)\})?/y;
/** A command around a part. Its last argument is the part. */
const AROUND = /\\(?:resizebox\*?\s*\{([^{}]*)\}\s*\{[^{}]*\}|scalebox\s*\{[^{}]*\}|centerline|fbox|sub(?:float|figure)(?:\s*\[([^\]]*)\])?)\s*\{/y;

function matchAt(pattern: RegExp, text: string, index: number): RegExpExecArray | null {
  pattern.lastIndex = index;
  return pattern.exec(text);
}

/** Where the environment `name` ends whose inside starts at `from`: before its \end, and after it. */
function environmentEnd(text: string, name: string, from: number): [number, number] | null {
  let depth = 1;
  for (const match of text.slice(from).matchAll(/\\(begin|end)\s*\{([^}]*)\}/g)) {
    if (match[2] !== name) continue;
    depth += match[1] === 'begin' ? 1 : -1;
    if (depth === 0) return [from + match.index, from + match.index + match[0].length];
  }
  return null;
}

/** Everything between `from` and `to`, or null when something there is not known. `text` is `source` without its comments. */
function readItems(source: string, text: string, from: number, to: number, rowHeight = 1, depth = 0): Item[] | null {
  if (depth > 12) return null; // nobody writes that, and it would take very long
  const items: Item[] = [];
  let index = from;
  while (index < to) {
    const space = /^\s*/.exec(text.slice(index, to))?.[0] ?? '';
    const written = source.slice(index, index + space.length).replace(/%.*/g, '');
    if (written.trim()) return null; // sample code
    if (/\n[ \t]*\n/.test(written)) items.push({ kind: 'break' });
    index += space.length;
    if (index >= to) break;
    const silent = matchAt(SILENT, text, index);
    if (silent) { index += silent[0].length; continue; }
    const height = matchAt(ROW_HEIGHT, text, index);
    if (height) { rowHeight = Number(height[1]); index += height[0].length; continue; }
    const line = matchAt(NEW_LINE, text, index);
    if (line) { items.push({ kind: 'break' }); index += line[0].length; continue; }

    const picture = matchAt(PICTURE, text, index);
    if (picture) {
      const options = Object.fromEntries((picture[1] ?? '').split(',').map((option) => option.split('=').map((part) => part.trim())));
      items.push({ kind: 'picture', path: picture[2].trim(), width: cssLength(options.width ?? ''), height: cssLength(options.height ?? '').replace(/.*%$/, ''), scale: Number(options.scale) || 1, page: Number(options.page) || 1 });
      index += picture[0].length;
      continue;
    }
    const begin = matchAt(BEGIN, text, index);
    if (begin) {
      const [, name] = begin;
      const inside = index + begin[0].length;
      const end = environmentEnd(text, name, inside);
      if (!end || end[1] > to) return null;
      if (/^tabular[x*]?$/.test(name)) {
        const grid = readGrid(source.slice(index, end[1]));
        if (!grid) return null;
        items.push({ kind: 'table', grid, rowHeight });
      } else if (name === 'tikzpicture') {
        // How AKTeX writes a plot. Other drawings show their LaTeX.
        if (!/^\s*\n\s*\\begin\{axis\}\[\n\s*grid=major,\n/.test(source.slice(inside, inside + 300))) return null;
        items.push({ kind: 'plot', latex: source.slice(index, end[1]) });
      } else if (/^(?:(?:sideways)?(?:figure|table)\*?|wrap(?:figure|table)|sub(?:figure|table)|minipage|center)$/.test(name)) {
        const start = name === 'center' ? null : matchAt(name.startsWith('wrap') ? /(?:\s*\[[^\]]*\])?\s*\{[^{}]*\}(?:\s*\[[^\]]*\])?\s*\{([^{}]*)\}/y : /^(?:sub|mini)/.test(name) ? BOX : /(?:\s*\[[^\]]*\])?/y, text, inside);
        const inner = readItems(source, text, inside + (start?.[0].length ?? 0), end[0], rowHeight, depth + 1);
        if (!inner) return null;
        items.push({ kind: 'box', width: /^(?:sub|mini|wrap)/.test(name) ? cssLength(start?.[1] ?? '') : '100%', items: inner });
      } else return null;
      index = end[1];
      continue;
    }

    const held = matchAt(CAPTION, text, index);
    const around = held ? null : matchAt(AROUND, text, index);
    const open = held ? index + held[0].length - 1 : around ? index + around[0].length - 1 : text[index] === '{' ? index : -1;
    const close = open < 0 ? -1 : closingBrace(text, open);
    if (close < 0 || close >= to) return null;
    if (held) items.push({ kind: 'caption', latex: withoutComments(source.slice(open + 1, close)) });
    else {
      const inner = readItems(source, text, open + 1, close, rowHeight, depth + 1);
      if (!inner) return null;
      if (around) items.push({ kind: 'box', width: cssLength(around[1] ?? ''), items: around[2] ? [...inner, { kind: 'caption', latex: withoutComments(source.slice(index, open).replace(/^[^[]*\[|\][^\]]*$/g, '')) }] : inner });
      else items.push(...inner);
    }
    index = close + 1;
  }
  return items;
}

const showsSomething = (items: Item[]): boolean =>
  items.some((item) => (item.kind === 'box' ? showsSomething(item.items) : item.kind !== 'caption' && item.kind !== 'break'));

/** The pictures, tables and plots. A figure that has something else in it shows its LaTeX, but not what can be drawn in it. */
function findBlocks(source: string, text: string): Array<{ from: number; to: number; items: Item[] }> {
  const found: Array<{ from: number; to: number; items: Item[] }> = [];
  BLOCK.lastIndex = 0;
  for (let match = BLOCK.exec(text); match; match = BLOCK.exec(text)) {
    let from = match.index;
    const name = /\{(.*)\}/.exec(match[0])?.[1];
    let to = name ? environmentEnd(text, name, BLOCK.lastIndex)?.[1] : from + (matchAt(PICTURE, text, from)?.[0].length ?? 0);
    if (!to || to === from) continue;
    if (name?.startsWith('tabular')) {
      // The table window puts a row height and a line of its own around a table without a caption.
      const { before, after } = aroundTable(source, from);
      if (source.startsWith(after, to)) [from, to] = [from - before, to + after.length];
    }
    const items = readItems(source, text, from, to);
    if (!items || !showsSomething(items)) continue;
    found.push({ from, to, items });
    BLOCK.lastIndex = to;
  }
  return found;
}

/** Everything to draw, from the \begin{document} on. Parts can be inside others, but never cut one. */
export function findVisualParts(source: string): VisualPart[] {
  const text = withoutSamples(source);
  const start = Math.max(0, text.search(/\\begin\s*\{document\}/));
  /** The LaTeX of a new command, such as \newcommand{\key}[1]{\textbf{#1}}, is not text. */
  const isDefinition = (from: number, to: number): boolean =>
    /\\(?:(?:re)?new(?:command|environment)|providecommand|[egx]?def)(?![a-zA-Z])/.test(text.slice(lineStart(text, from), from)) || /(?<!\\)#[1-9]/.test(text.slice(from, to));

  /** With the empty space around it, when nothing else is on its lines. */
  const onItsLines = (from: number, to: number): { from: number; to: number; isBlock: boolean } => {
    const before = /(?:^|\n)([ \t]*)$/.exec(source.slice(Math.max(0, from - 200), from));
    const after = /^[ \t]*(?=\n|$)/.exec(source.slice(to, to + 200));
    const isBlock = before !== null && after !== null && (before[0].startsWith('\n') || from <= 200);
    return isBlock ? { from: from - before[1].length, to: to + after[0].length, isBlock } : { from, to, isBlock };
  };
  const all: Array<MathPart | BlockPart> = findAllMath(source).map(({ from, to, latex, display }) =>
    ({ kind: 'math', latex, display, ...(display ? onItsLines(from, to) : { from, to, isBlock: false }) }));
  for (const { from, to, items } of findBlocks(source, text)) all.push({ kind: 'block', items, ...onItsLines(from, to) });
  // Of two in the same place, such as a formula in a table, only the outer one is drawn.
  let end = start;
  const drawn = all.sort((left, right) => left.from - right.from || right.to - left.to).filter(({ from, to }) => {
    if (from < end || isDefinition(from, to)) return false;
    end = to;
    return true;
  });

  const texts: TextPart[] = [];
  let next = 0; // both lists are in order
  for (const match of text.matchAll(COMMANDS)) {
    const from = match.index + match[0].search(/\\[a-z]/);
    while (next < drawn.length && drawn[next].to <= from) next += 1;
    const textFrom = match.index + match[0].length;
    if (from < start || (drawn[next]?.from ?? Infinity) < textFrom) continue; // in a drawing, or one in its [short title]
    const textTo = closingBrace(text, textFrom - 1);
    // LaTeX does not allow an empty line in these, so there a } is missing.
    if (textTo <= textFrom || /\n[ \t]*\n/.test(text.slice(textFrom, textTo)) || !source.slice(textFrom, textTo).trim() || isDefinition(from, textTo)) continue;
    let inside = next;
    while (inside < drawn.length && drawn[inside].to <= textTo) inside += 1;
    if ((drawn[inside]?.from ?? Infinity) <= textTo) continue; // its } is part of a drawing
    texts.push({ kind: 'text', look: match[1] ?? match[2] ?? match[3], from, to: textTo + 1, textFrom, textTo });
  }
  return [...drawn, ...texts];
}
