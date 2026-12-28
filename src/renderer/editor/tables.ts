// AKTeX — reads any simple LaTeX table, so the visual mode can draw it.
// Pure text functions: no DOM, no editor.
import { withoutComments } from './packages';
import { closingBrace } from './places';

export type Side = 'left' | 'center' | 'right';

export interface Cell {
  latex: string;
  side: Side;
  /** How many columns and rows it takes. */
  columns: number;
  rows: number;
  /** The lines around it. Only the first row has one above. */
  lines: { left: boolean; right: boolean; above: boolean; below: boolean };
}

export interface Grid {
  rows: Cell[][];
  /** For CSS. Empty is as wide as the text. */
  width: string;
  /** The part of the table that each column takes, in percent. Null when the text decides. */
  shares: number[] | null;
}

interface Column {
  side: Side;
  left: boolean;
  right: boolean;
  /** Its part of the page, or of the free room when `isFree`. Null when its text decides. */
  share: number | null;
  isFree: boolean;
}

/** `0.8\textwidth` or `5cm` as CSS, or an empty string. */
export function cssLength(latex: string): string {
  const [, number, unit] = /^\s*([\d.]*)\s*(\\(?:text|line|column)width|\\hsize|cm|mm|in|pt|em|ex)\s*$/.exec(latex) ?? [];
  if (!unit) return '';
  return unit.startsWith('\\') ? `${Math.min(100, Number(number || 1) * 100)}%` : `${number}${unit}`;
}

/** `{…}` arguments right after `from`, with [options] between them, and where they end. */
function argumentsAt(text: string, from: number, count: number): { values: string[]; end: number } | null {
  const values: string[] = [];
  let end = from;
  while (values.length < count) {
    const [skipped] = /^\s*(?:\[[^\]]*\]\s*)*/.exec(text.slice(end)) ?? [''];
    const open = end + skipped.length;
    const close = text[open] === '{' ? closingBrace(text, open) : -1;
    if (close < 0) return null;
    values.push(text.slice(open + 1, close));
    end = close + 1;
  }
  return { values, end };
}

/** What `@{…}` and `>{…}` can have in them without printing anything. */
const SILENT = /^(?:\s|\\(?:centering|raggedright|raggedleft|arraybackslash|noindent|hfill?|q?quad|bfseries|itshape|small|footnotesize)(?![a-zA-Z])|\\[,;: ]|\\(?:hspace\*?|extracolsep)\s*\{[^{}]*\}|\\columncolor\s*(?:\[[^\]]*\])?\s*\{[^{}]*\}|\\hsize=[\d.]*\\hsize|\\linewidth=\\hsize)*$/;

/** The columns of `{|l|c|r|}`, or null when something in it is not known or prints text. */
function readColumns(spec: string): Column[] | null {
  if (spec.length > 2000) return null;
  const columns: Column[] = [];
  let line = false;
  let before = '';
  for (let index = 0; index < spec.length; index += 1) {
    const char = spec[index];
    if (/\s/.test(char)) continue;
    const next = spec.slice(index + 1).search(/\S/) + index + 1;
    const close = spec[next] === '{' ? closingBrace(spec, next) : -1;
    if (char === '|') {
      if (columns.length > 0) columns[columns.length - 1].right = true;
      else line = true;
    } else if (/[>@!<]/.test(char)) {
      const content = close < 0 ? null : spec.slice(next + 1, close);
      if (content === null || !SILENT.test(content)) return null;
      if (char === '>') before += content;
      index = close;
    } else if (char === '*') {
      const repeated = argumentsAt(spec, index + 1, 2);
      const count = Number(repeated?.values[0]);
      if (!repeated || !(count >= 0 && count <= 50)) return null;
      return readColumns(spec.slice(0, index) + repeated.values[1].repeat(count) + spec.slice(repeated.end));
    } else if (char === '[' && columns.length > 0 && spec.includes(']', index)) index = spec.indexOf(']', index); // S[table-format=1.2]
    else if (/[a-zA-Z]/.test(char)) {
      const isSized = /[pmb]/.test(char);
      if (isSized && close < 0) return null;
      const page = isSized ? /^([\d.]+)%$/.exec(cssLength(spec.slice(next + 1, close))) : null;
      const isFree = char === 'X';
      columns.push({
        side: /\\centering/.test(before) || /c/i.test(char) ? 'center' : /\\raggedleft/.test(before) || /[rs]/i.test(char) ? 'right' : 'left',
        left: line, right: false, isFree,
        share: page ? Number(page[1]) : isFree ? Number(/\\hsize=([\d.]+)\\hsize/.exec(before)?.[1] ?? 1) : null,
      });
      [line, before] = [false, ''];
      if (isSized) index = close;
    } else return null;
  }
  return columns.length > 0 && columns.length <= 200 ? columns : null;
}

/** The room after a `\\`, such as [2pt], for a regex. Other words in […] are text, such as [kg]. */
export const ROOM = String.raw`(?:[ \t]*\[\s*-?(?:[\d.]+\s*[a-z]{2}|[\d.]*\s*\\[a-zA-Z]+)\s*\])?`;
const CUTS = new RegExp(String.raw`\\(begin|end)\s*\{[^}]*\}|\\\\\*?${ROOM}|\\tabularnewline(?![a-zA-Z])|\\[^]|[{}&]`, 'g');

/** Rows and cells, cut at each `\\` and & that is not inside something else. */
function splitRows(body: string): string[][] {
  const rows: string[][] = [[]];
  let [depth, start] = [0, 0];
  for (const { 0: found, index } of body.matchAll(CUTS)) {
    if (found === '{' || found.startsWith('\\begin')) depth += 1;
    else if (found === '}' || found.startsWith('\\end')) depth -= 1;
    else if (depth === 0 && (found === '&' || found.startsWith('\\\\') || found.startsWith('\\tabularnewline'))) {
      rows[rows.length - 1].push(body.slice(start, index));
      if (found !== '&') rows.push([]);
      start = index + found.length;
    }
  }
  rows[rows.length - 1].push(body.slice(start));
  return rows;
}

/** A line between rows, or a color or room that is not drawn. Not what stands after it: `\hline [kg] & …` has a cell with [kg]. */
const RULE = new RegExp(String.raw`^\s*(?:\\(hline(?![a-zA-Z])|(?:top|mid|bottom)rule(?![a-zA-Z])${ROOM})|\\(?:cline|cmidrule)${ROOM}\s*(?:\([^)]*\))?\s*\{(\d+)-(\d+)\}|\\addlinespace(?![a-zA-Z])${ROOM}|\\rowcolor\s*(?:\[[^\]]*\])?\s*\{[^{}]*\})`);

/** The table in `\begin{tabular}…\end{tabular}`, or null when it cannot be drawn. */
export function readGrid(source: string): Grid | null {
  if (/\\(?:verb|lstinline)(?![a-zA-Z])|\\begin\s*\{(?:lstlisting|[vV]erbatim|minted)\*?\}/.test(source)) return null; // an & or % in it is text
  const latex = withoutComments(source);
  const [begin, name] = /^\\begin\s*\{(tabular[x*]?)\}/.exec(latex) ?? [''];
  const start = name && argumentsAt(latex, begin.length, name === 'tabular' ? 1 : 2);
  const end = latex.lastIndexOf('\\end');
  if (!start || end < start.end) return null;
  const columns = readColumns(start.values[start.values.length - 1]);
  if (!columns) return null;

  const rows: Cell[][] = [];
  /** The lowest cell of each column so far, and how many rows it still takes. */
  const lowest: Cell[] = [];
  const taken: number[] = columns.map(() => 0);
  let above = false;
  for (const parts of splitRows(latex.slice(start.end, end))) {
    for (let rule = RULE.exec(parts[0]); rule; rule = RULE.exec(parts[0])) {
      const [found, full, first = 1, last = columns.length] = rule;
      parts[0] = parts[0].slice(found.length);
      if (!full && !rule[2]) continue; // no line, only a color or room
      if (rows.length === 0) above = true;
      lowest.slice(Number(first) - 1, Number(last)).forEach((cell) => { cell.lines.below = true; });
    }
    if (parts.length === 1 && !parts[0].trim()) continue; // after the last \\
    const row: Cell[] = [];
    let column = 0;
    for (const part of parts) {
      if (column >= columns.length) return null;
      let text = part.replace(/\\cellcolor\s*(?:\[[^\]]*\])?\s*\{[^{}]*\}/g, '').trim();
      let { side, left, right } = columns[column];
      let [width, height] = [1, 1];
      const wide = text.startsWith('\\multicolumn') ? argumentsAt(text, 12, 3) : null;
      if (wide) {
        const [own] = readColumns(wide.values[1]) ?? [];
        width = Number(wide.values[0]);
        if (!own || !(width >= 1) || column + width > columns.length || text.slice(wide.end).trim()) return null;
        ({ side, left, right } = own);
        text = wide.values[2].trim();
      }
      const high = text.startsWith('\\multirow') ? argumentsAt(text, 9, 3) : null;
      if (high && !text.slice(high.end).trim()) {
        height = Math.max(1, Math.trunc(Number(high.values[0])) || 1);
        text = high.values[2].trim();
      }
      const covered = taken.slice(column, column + width).filter((count) => count > 0).length;
      if (covered > 0 && (text || covered < width)) return null; // over the cell covered
      const isTaken = covered > 0;
      if (isTaken) for (let index = column; index < column + width; index += 1) taken[index] -= 1;
      else {
        const cell = { latex: text, side, columns: width, rows: height, lines: { left, right, above: above && rows.length === 0, below: false } };
        row.push(cell);
        taken.fill(height - 1, column, column + width);
        lowest.splice(column, width, ...Array.from({ length: width }, () => cell));
      }
      column += width;
    }
    for (; column < columns.length; column += 1) taken[column] = Math.max(0, taken[column] - 1); // a short row
    rows.push(row);
  }
  if (rows.length === 0) return null;

  const shares = columns.map(({ share }) => share);
  const isSized = shares.every((share): share is number => share !== null) && columns.every(({ isFree }) => isFree === columns[0].isFree);
  const total = shares.reduce<number>((sum, share) => sum + (share ?? 0), 0);
  return {
    rows,
    width: name === 'tabular' ? (isSized ? `${Math.min(100, total)}%` : '') : cssLength(start.values[0]),
    shares: isSized && total > 0 ? shares.map((share) => ((share ?? 0) / total) * 100) : null,
  };
}
