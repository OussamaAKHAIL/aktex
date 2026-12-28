// AKTeX — the LaTeX that the insert tools write: from what the user types, and back.
// Pure text functions: no DOM, no editor.
import { namedSigns, typedSigns } from './signs';

export type InsertionKind = 'table' | 'plot' | 'code' | 'image';

export interface Insertion {
  kind: InsertionKind;
  from: number;
  to: number;
}

/**
 * Text as the user typed it. Formulas and LaTeX commands are kept; other
 * characters that LaTeX would misread are escaped, and signs such as α get their name.
 */
export function textLatex(text: string): string {
  const dollars = text.match(/(?<!\\)\$/g)?.length ?? 0;
  const parts = text
    .trim()
    .replace(/\\+$/, '') // would swallow what follows the cell
    .replace(/(?<!\\)\$/g, dollars % 2 ? '\\$$' : '$$') // a lone $ is money, not math
    .split(/((?<!\\)\$.*?(?<!\\)\$|\\\(.*?\\\))/); // odd parts are formulas
  const hasCommand = parts.some((part, index) => index % 2 === 0 && /\\[a-zA-Z]/.test(part));
  return namedSigns(parts.map((part, index) => {
    // Inside \begin…\end, as in a matrix, & separates columns.
    const safe = part.replace(part.includes('\\begin{') ? /(?<!\\)[%#]/g : /(?<!\\)[&%#]/g, '\\$&');
    if (index % 2) return safe;
    // The default font prints other characters for < > |. A | can also be part of a command.
    if (hasCommand) return safe.replace(/[<>]/g, '$$$&$$');
    return safe
      .replace(/(?<!\\)[_{}]/g, '\\$&')
      .replace(/(?<!\\)\^/g, '\\^{}')
      .replace(/[<>|]/g, '$$$&$$')
      .replace(/(^|\s)~/g, '$1$$\\sim$$'); // “~5” means about 5; “Fig.~1” is a fixed space
  }).join(''));
}

/** What the user typed to get this from `textLatex`. LaTeX that nobody types that way stays as it is. */
export function typedText(latex: string): string {
  const source = latex.replace(/\$\\sim\$/g, '~');
  const typed = [typedSigns(source), source].map((text) => text
    .replace(/\$([<>|])\$/g, '$1')
    .replace(/\\\^\{\}/g, '^')
    .replace(/\\([&%#_{}$])/g, '$1'));
  // Older versions left a sign such as α as it was.
  return typed.find((text) => textLatex(text) === namedSigns(latex)) ?? latex;
}

/** The parts of a text such as `{a},{b}` that are inside its outer braces. */
export function groups(text: string): string[] {
  const found: string[] = [];
  let depth = 0;
  let start = 0;
  for (let index = 0; index < text.length; index += 1) {
    if (text[index] === '\\') index += 1;
    else if (text[index] === '{') { if (depth === 0) start = index + 1; depth += 1; }
    else if (text[index] === '}') { depth -= 1; if (depth === 0) found.push(text.slice(start, index)); }
  }
  return found;
}

/** The content when `text` is exactly `before{…}`, else null. */
export function inBraces(text: string, before = ''): string | null {
  if (!text.startsWith(`${before}{`)) return null;
  const [content] = groups(text.slice(before.length));
  return content !== undefined && text === `${before}{${content}}` ? content : null;
}

/** The `[ht]`, caption and label of a figure or table. */
export function readFloat(latex: string): { placement: string; caption: string; label: string } {
  const lines = latex.split('\n').map((line) => line.trim());
  const content = (command: string): string => lines.map((line) => inBraces(line, command)).find((found) => found !== null) ?? '';
  return {
    placement: /^\\begin\{\w+\}(\[[^\]]*\])?/.exec(lines[0])?.[1] ?? '',
    caption: typedText(content('\\caption')),
    label: content('\\label'),
  };
}

/** The first line that is not the same in both, apart from spaces at its ends and signs that got their name. Null when all are. */
export function changedLine(original: string, rebuilt: string): string | null {
  const lines = (text: string): string[] => text.normalize('NFC').split('\n').map((line) => line.trim()).filter(Boolean);
  const [before, after] = [lines(original), lines(rebuilt)];
  const index = before.findIndex((line, position) => line !== after[position] && namedSigns(line) !== after[position]);
  if (index >= 0) return before[index];
  return before.length === after.length ? null : before[before.length - 1] ?? '';
}

function kindOf(name: string, latex: string): InsertionKind | null {
  if (name === 'lstlisting') return 'code';
  if (['table', 'tabular', 'tabularx'].includes(name)) return 'table';
  if (name !== 'figure') return null;
  if (latex.includes('\\begin{axis}')) return 'plot';
  return latex.includes('\\includegraphics') ? 'image' : null;
}

/** What the generator puts around a table without a caption: a line of its own, and its row height in braces. */
export const TABLE_LINE = { before: '\\par\\medskip\\noindent', after: '\\par\\medskip' };

/**
 * How far that goes back from the `\begin` at `begin`, and what then has to follow the table.
 * A brace after a command, such as \resizebox, belongs to that command.
 */
export function aroundTable(text: string, begin: number): { before: number; after: string } {
  const [before, brace = '', line = ''] = /(?:(?<=(?:^|\n)[ \t]*)(?<!\\[a-z]*box(?![a-z]).*\n[ \t]*)(\{)\\renewcommand\{\\arraystretch\}\{[\d.]+\}%\n\s*)?(\\par\\medskip\\noindent(?=\\begin\{tabularx))?\\begin\{tabularx?\}$/
    .exec(text.slice(Math.max(0, begin - 200), text.indexOf('}', begin) + 1)) ?? [''];
  return {
    before: Math.max(0, before.lastIndexOf('\\begin{')),
    after: (line && TABLE_LINE.after) + (brace && '}'),
  };
}

/**
 * The table, plot, code box or image at `offset`, or right before it: that is where
 * the cursor is after inserting one. Its content may still be too special for the tool.
 */
export function findInsertion(text: string, offset: number): Insertion | null {
  const blocks = /\\begin\{(lstlisting|[vV]erbatim|comment|figure|table|tabularx?)\}|\\includegraphics\s*(?:\[[^\]]*\])?\{[^}]*\}/g;
  let previous: Insertion | null = null;
  for (let match = blocks.exec(text); match; match = blocks.exec(text)) {
    let from = match.index;
    const around = aroundTable(text, from);
    if (from - around.before > offset) break;
    const lineStart = text.lastIndexOf('\n', from - 1) + 1;
    if (/(?<!\\)(?:\\\\)*%/.test(text.slice(lineStart, from))) continue; // in a comment
    const name = match[1];
    let to = blocks.lastIndex;
    if (name) {
      const close = `\\end{${name}}`;
      const end = text.indexOf(close, to);
      if (end < 0) continue;
      to = end + close.length;
      if (text.startsWith(around.after, to)) {
        from -= around.before;
        to += around.after.length;
      }
    }
    const kind = name ? kindOf(name, text.slice(from, to)) : 'image';
    // Look inside a figure that no tool makes; never inside a code box.
    if (!kind && name === 'figure') continue;
    blocks.lastIndex = to;
    if (!kind) continue;
    if (offset <= to) return { kind, from, to };
    previous = { kind, from, to };
  }
  return previous && offset === previous.to + 1 && text[previous.to] === '\n' ? previous : null;
}
