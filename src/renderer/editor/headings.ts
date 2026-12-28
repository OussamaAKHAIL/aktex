// AKTeX — turns a line into a title (\section, \subsection …), and back.
// Pure text functions: no DOM, no editor.
import { isInMath } from './math';
import { withoutSamples } from './packages';
import { slideAt } from './slides';
import { BEFORE_TEXT, TextEdit, braceDepth, closingBrace, isBeforeText, isInSample, lineEnd, lineStart, openEnvironments } from './places';

export interface Heading {
  command: string;
  /** False for \section*, which has no number. */
  isNumbered: boolean;
  /** The `[…]` title for the table of contents, or an empty string. */
  short: string;
  title: string;
  /** From the backslash to after the closing brace. */
  from: number;
  to: number;
}

/** On a slide only these are printed. */
const SLIDE_TITLES = ['frametitle', 'framesubtitle'];

/** Classes without \chapter. Any other class may be a thesis or a book. */
const WITHOUT_CHAPTERS = /^(?:.*article.*|.*artcl|amsart|amsproc|acmart|proc|letter|beamer|standalone|minimal|IEEEtran|llncs|svproc|revtex.*|aastex.*)$/i;

/** LaTeX that is not the text of a title. */
const NOT_TITLE = /\\\\|\$\$|\\[[\]]|(?<!\\)&|\\(?:begin|end|item|caption|label|includegraphics|input|include|subfile|usepackage|documentclass|newcommand|renewcommand|def|title|author|date|maketitle|tableofcontents|listof[a-z]+|bibliography|bibliographystyle|printbibliography|addbibresource|appendix|newpage|clearpage|pagebreak|centering|hline|vspace|hspace|par|verb|lstinline|part|chapter|(?:sub){0,2}section|(?:sub)?paragraph|frame(?:sub)?title)(?![a-zA-Z])/;

/** A title in any other environment, such as a table or a plot, would not compile or look wrong. */
const CAN_HOLD_TITLES = /^(?:document|abstract|frame|columns?|multicols\*?|minipage|center|flushleft|flushright|landscape|titlepage|appendix|appendices|subappendices|spacing|singlespace|onehalfspace|doublespace|refsection|refsegment|otherlanguage\*?|small|large)$/;

export function hasChapters(documentClass: string | null): boolean {
  return documentClass !== null && !WITHOUT_CHAPTERS.test(documentClass);
}

/** The title that holds the whole selection, or null. A \\label after it counts as part of it. */
export function headingAt(source: string, from: number, to: number): Heading | null {
  const text = withoutSamples(source);
  const headings = /(?<!\\)\\(part|chapter|(?:sub){0,2}section|(?:sub)?paragraph|frame(?:sub)?title)(\*?)\s*(\[[^\]]*\])?\s*\{/g;
  for (const match of text.matchAll(headings)) {
    const begin = lineStart(text, match.index);
    const start = text.slice(begin, match.index).trim() === '' ? begin : match.index;
    if (start > from) return null;
    const open = match.index + match[0].length - 1;
    const close = closingBrace(text, open);
    if (close < 0) continue;
    const label = /^(?:[ \t]*\\label\{[^}\n]*\})?[ \t\r]*(?=\n|$)/.exec(text.slice(close + 1));
    if (to > close + 1 + (label?.[0].length ?? 0)) continue;
    return {
      command: match[1],
      isNumbered: match[2] === '',
      short: match[3] ?? '',
      title: source.slice(open + 1, close),
      from: match.index,
      to: close + 1,
    };
  }
  return null;
}

/**
 * Makes the line at the cursor, or the selected words, a title. `command` is null for
 * normal text. Returns why when that is not possible.
 */
export function changeHeading(source: string, from: number, to: number, command: string | null, isNumbered: boolean): TextEdit | string {
  const make = (start: number, end: number, before: string, title: string, after: string): TextEdit =>
    ({ from: start, to: end, text: before + title + after, cursor: start + before.length + title.length });

  const old = headingAt(source, from, to);
  const slide = command && SLIDE_TITLES.includes(command) ? slideAt(source, from) : null;
  if (slide?.title && command === 'frametitle' && old?.command !== command) return `This slide already has the title “${slide.title}”. Change it there.`;
  if (slide && command === 'framesubtitle' && (!slide.title || old?.command === 'frametitle')) return 'Give the slide a title first: LaTeX does not print a subtitle alone.';
  if (old) {
    if (command === null) return make(old.from, old.to, '', old.title, '');
    // LaTeX does not allow a short title when there is no number.
    return make(old.from, old.to, `\\${command}${isNumbered ? old.short : '*'}{`, old.title, '}');
  }
  if (command === null) return 'This line is already normal text.';

  if (isBeforeText(source, from)) return BEFORE_TEXT;

  const begin = lineStart(source, from);
  const end = lineEnd(source, from);
  const isLine = from === to;
  const chosen = isLine ? source.slice(begin, end) : source.slice(from, to);
  const title = chosen.trim();
  const titleStart = (isLine ? begin : from) + (chosen.length - chosen.trimStart().length);
  const titleEnd = titleStart + title.length;
  if (title.includes('\n')) return 'A title is one line: select less.';

  const text = withoutSamples(source);
  const paragraph = text.slice(0, titleStart).split(/\n[ \t\r]*\n/).pop() ?? '';
  const isPlain = text.slice(titleStart, titleEnd) === title // no comment, not in sample code
    && !NOT_TITLE.test(title)
    && braceDepth(title) === 0 && braceDepth(paragraph) <= 0
    && !isInMath(source, titleStart) && !isInMath(source, titleEnd)
    && !isInSample(source, titleStart)
    && !(/\\[a-zA-Z]*$/.test(source.slice(begin, titleStart)) && /^[a-zA-Z*[{]/.test(title))
    && !/(?<!\\)(?:\\\\)*\\$/.test(title) // would hide the closing brace
    && !(/\\[a-zA-Z]+$/.test(title) && /^[a-zA-Z*[{]/.test(source.slice(titleEnd)));
  const environment = openEnvironments(text.slice(0, titleStart)).find((name) => !CAN_HOLD_TITLES.test(name));
  if (isPlain && environment) return `A title cannot be inside “${environment}”. Put the cursor outside it.`;
  if (!isPlain) return 'Only a line of normal text can be a title. Put the cursor in one, or on an empty line.';

  // Words from the middle of a line get a line of their own.
  const before = source.slice(begin, titleStart).trim();
  const after = source.slice(titleEnd, lineEnd(source, titleEnd)).trim();
  const editStart = before ? titleStart - (source.slice(begin, titleStart).match(/[ \t]*$/)?.[0].length ?? 0) : titleStart;
  const editEnd = after ? titleEnd + (source.slice(titleEnd).match(/^[ \t]*/)?.[0].length ?? 0) : titleEnd;
  return make(editStart, editEnd, `${before ? '\n' : ''}\\${command}${isNumbered ? '' : '*'}{`, title, `}${after ? '\n' : ''}`);
}
