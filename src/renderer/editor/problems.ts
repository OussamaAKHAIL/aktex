// AKTeX — what a LaTeX error means in plain words, how to fix it, and where it is.
// Pure text functions: no DOM, no editor. An error that is not in EXPLANATIONS is left as LaTeX wrote it.
import { pathKey } from '../ui/filetree';
import { TexFile } from './documents';
import { missingPackages, withoutSamples } from './packages';

export interface Problem {
  /** Which of the lines given to `readProblems`. */
  index: number;
  /** What LaTeX wrote, without the place. */
  original: string;
  what?: string;
  fix?: string;
  /** As LaTeX names it: a whole path, or one from the folder of the document. */
  file?: string;
  line?: number;
  /** What to look for in the text, when LaTeX names no place or a later one. */
  clue?: RegExp;
  /** The line of `clue`, when LaTeX names that but not its file. */
  clueLine?: number;
  /** A file of LaTeX itself that is not there, such as geometry.sty. */
  missing?: string;
}

/** The file that an error asks for, when it can come with a package. */
function missingFile(message: string): string | undefined {
  const [, file] = /^(?:LaTeX Error: |Package \S+ Error: )File `([^/\\']+\.(?:sty|cls|def|clo|cfg|ldf|fd))' not found/.exec(message) ?? [];
  const [, language] = /^Package babel Error: Unknown option [`']([\w-]+)'/.exec(message) ?? [];
  const [, font] = /^Font \S+?=(\S+)(?: (?:at|scaled) .*?)? not loadable: Metric \(TFM\)/.exec(message) ?? [];
  const [, library] = /^Package tikz Error: I did not find the tikz library '([^']+)'/.exec(message) ?? [];
  return file ?? (language && `${language}.ldf`) ?? (font && `${font}.tfm`) ?? (library && `tikzlibrary${library}.code.tex`);
}

interface Context {
  /** The command that LaTeX stopped at, if any. It can be one inside another. */
  command: string;
  /** The last command in `source`: the one in the document. */
  typed: string;
  /** The line of the document, up to where LaTeX stopped. */
  source: string;
  /** What LaTeX was still reading when a } was missing. */
  unfinished: string;
  /** Everything that the document loads, one after the other. */
  text: string;
}

type Explanation = Pick<Problem, 'what' | 'fix' | 'line' | 'clue' | 'clueLine'> | null;

const escape = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Finds the start of the text that LaTeX was reading. It shows line ends as spaces and empty lines as \par. */
function unfinishedClue({ unfinished }: Context): RegExp | undefined {
  const start = unfinished.split(/\s*\\/)[0];
  const words = start.slice(0, 60).trim();
  if (words.length < 2) return undefined;
  // The command or empty line after it, unless LaTeX cut it off there.
  const next = start.length < Math.min(60, unfinished.trimEnd().length) && !/^\s*\\ETC\./.test(unfinished.slice(start.length)) ? '\\s*(?:\\\\|\\n)' : '';
  return new RegExp(words.split(/\s+/).map(escape).join('\\s+') + next);
}

/** Environments from a package. `missingPackages` goes by how a name starts, so a misspelled one fits too. */
const KNOWN = /^(?:table|figure|tabularx|axis|lstlisting|(?:align|gather|multline)\*?|split|cases|[pbvBV]?matrix)$/;
const fromPackage = (latex: string, { text }: Context): string | null => {
  const [name] = missingPackages(latex, text);
  if (name?.startsWith('letter ')) return `Letters have no ${name.slice(7)}s. Insert one with its button in AKTeX, which adds what is missing.`;
  return name ? `It comes from a package. Add \\usepackage{${name}} before \\begin{document}.` : null;
};
const SIZE = 'Write a number. A size also needs a unit, such as 2cm, 10pt or 0.5\\textwidth.';
/** Commands inside LaTeX that read on to an \end or a ]. */
const READS_TO_END: Record<string, string> = { '\\@xverbatim': 'verbatim', '\\TX@get@body': 'tabularx', '\\beamer@collect@@body': 'frame' };
const READS_OPTIONS = ['\\Gin@ii', '\\@fileswith@ptions'];
const RESULT: Explanation = { what: 'This may only be a result of the error above.', fix: 'Fix that one first, then compile again.' };
const SECOND_CLASS: Explanation = { what: 'There is a second \\documentclass here.', fix: 'A document has only one. Remove this line, and the settings that belong to it.' };
/** What LaTeX says when it repairs something to go on. */
const REPAIR = /^(?:LaTeX Error: Missing \\begin\{document\}|Missing .+ inserted|Missing number|Extra }|Extra \\endgroup|Too many }'s|Display math should end|Illegal unit|You can't use `\\)/;
/** An address in the text: its signs give one error after another. */
const ADDRESS = /https?:\/\/\S*$/;
const DOLLARS = 'Put math between two $ signs, as in $x^2$, and check that each $ has a partner. For a plain _ in text, write \\_.';

/** A part that LaTeX was still reading when an empty line or the end of the file came. */
function unfinishedPart(command: string, context: Context, isEnd: boolean): Explanation {
  const name = READS_TO_END[command];
  if (name) return { what: `\\begin{${name}} is never closed.`, fix: `Add \\end{${name}} where it should stop.`, clue: new RegExp(`\\\\begin\\{${name}\\}`) };
  if (READS_OPTIONS.includes(command) && !context.unfinished.startsWith('{')) return { what: 'A ] is missing.', fix: 'Add it after the options. A % before it hides it: LaTeX takes the rest of the line as a comment.', clue: unfinishedClue(context) };
  if (context.unfinished.startsWith('{')) {
    // A } that the reader can see, but LaTeX cannot.
    const hidden = [...context.text.matchAll(/\{([^{}\n%]*)(?<!\\)%[^\n]*\}/g)].find(([, start]) => start.trim() && context.unfinished.startsWith(`{${start.trim()}`));
    if (hidden) return { what: 'A % hides the rest of its line, also the }.', fix: 'To print a %, write \\%.', clue: new RegExp(`\\{${escape(hidden[1])}\\s`) }; // `findPlace` sees no comments
    return isEnd
      ? { what: 'A { is never closed, so LaTeX read on to the end of the file.', fix: 'Add the } that is missing.', clue: unfinishedClue(context) }
      : { what: 'There is an empty line where LaTeX does not allow one, or a } is missing.', fix: 'Remove the empty line, or add the }.', clue: unfinishedClue(context) };
  }
  return isEnd || command.includes('@') ? null : { what: `${command} does not allow an empty line inside.`, fix: 'Remove the empty line.' };
}

/** `\begin` written as `begin` or `/begin`, which LaTeX prints as text. */
function withoutBackslash(name: string, { text }: Context): Explanation {
  const clue = new RegExp(`(?<!\\\\)\\bbegin\\{${escape(name)}\\}`);
  return clue.test(text) ? { what: `The \\ before begin{${name}} is missing.`, fix: `Write \\begin{${name}}.`, clue } : null;
}

/** Each error by how it starts. Null when it can also mean something else. */
const EXPLANATIONS: Array<[RegExp, (match: RegExpExecArray, context: Context) => Explanation]> = [
  [/^Undefined control sequence\./, (_match, context) => {
    const { command, source } = context;
    if (/\{[^{}]*\\[^{}]*\.\w+\}/.test(source) && /\\(?:includegraphics|input|include)\b/.test(source)) return { what: 'The name of a file cannot have a \\ in it.', fix: 'Write / instead, as in figures/plot.png.' };
    if (!command || command.includes('@')) return null; // one inside a package, which nobody typed
    const clue = new RegExp(`${escape(command)}(?![a-zA-Z])`); // it can be in a command that the user made
    if (command === '\\chapter') return { what: 'This kind of document has no chapters.', fix: 'Start it with \\documentclass{report} or {book}, or write \\section instead.', clue };
    return { what: `LaTeX does not know the command ${command}.`, clue,
      fix: fromPackage(command, context) ?? 'Check the spelling. If the command comes from a package, load that with \\usepackage before \\begin{document}.' };
  }],
  [/^Missing \$ inserted\./, (_match, { source }) => (source.trim()
    ? { what: 'A $ is missing here or just above.', fix: DOLLARS }
    : {
      what: 'The formula that starts here is not finished before the next empty line.', fix: 'Remove the empty line if it is inside the formula. Else add the sign that closes the formula. To print a $, write \\$.',
      clue: /(?<!\\)\$|\\[[(]|\\begin\{(?:equation|displaymath|math|eqnarray)\*?\}/,
    })],
  [/^Display math should end with \$\$\./, () => ({ what: 'A formula on its own line is not closed here or just above.', fix: 'Each \\[ needs a \\] after it, and each $$ another $$.' })],
  [/^Missing (?:[{}]|\\cr) inserted\./, (_match, { source }) => (/\\end\{[^}]*\}\s*$/.test(source)
    ? { what: `Something before ${source.trim()} is not closed.`, fix: 'Look above it for a \\begin{…} without its \\end{…}, or a { without its }.' } : { what: 'A { or } is missing here or just above.', fix: 'Each { needs a } after it.' })],
  [/^Too many }'s\./, () => ({ what: 'There is a } too many.', fix: 'Remove it, or add the { that belongs before it. To print one, write \\}.' })],
  [/^Extra }, or forgotten \\right\./, () => ({ what: '\\left and \\right do not match here.', fix: 'Each \\left( needs a \\right) in the same line of the formula, before the next \\\\ or &.' })],
  [/^Extra }, or forgotten \\endgroup\./, () => ({ what: 'Something that starts between this { and } is not closed before the }.', fix: 'Add the missing \\end{…} before the }.' })],
  [/^Extra }, or forgotten \$/, () => ({ what: 'There is a } too many, or something before it is not closed.', fix: 'Remove the }, or close the math before it with a $.' })],
  [/^File ended while scanning use of (\\\S+?) *\.$/, ([, command], context) => unfinishedPart(command, context, true)],
  [/^Paragraph ended before (\\[a-zA-Z@]+)\*? *was complete\./, ([, command], context) => (
    // Without @ it is the user's command, and then the line where LaTeX stops is empty.
    command.includes('@') || !context.source.trim() ? unfinishedPart(command, context, false) : null)],
  [/^(?:LaTeX Error: |Package \S+ Error: )File `(.+?)' not found/, ([message, name], { source, text }) => {
    const [, base, kind] = /^(.*)\.(sty|cls)$/.exec(name) ?? [];
    if (base) {
      const clue = new RegExp(`\\\\(?:usepackage|RequirePackage|documentclass|LoadClass)\\b[^\\n]*[{,]\\s*${escape(base)}\\s*[,}]`);
      return {
        what: `The ${kind === 'sty' ? 'package' : 'kind of document'} ${base} is not on this PC.`, clue,
        fix: `${clue.test(text) ? 'Check the spelling. If it is right, install' : 'Another package needs it. Install'} it with MiKTeX Console or the TeX Live Manager, then compile again.`,
      };
    }
    if (source.includes('\\includegraphics') || message.includes('.def Error')) return { what: `The picture ${name} was not found.`, fix: 'Check its name and folder, or insert it again with the picture button.' };
    if (/\\(?:input|include|subfile)/.test(source)) return { what: `The file ${name} was not found.`, fix: 'Check its name. LaTeX looks from the folder of the main document.' };
    return null;
  }],
  [/^LaTeX Error: Unknown graphics extension: (\.\w+)/, ([, ending]) => ({ what: `LaTeX cannot show ${ending} pictures.`, fix: 'Save the picture as PNG, JPG or PDF, and insert that.' })],
  [/^LaTeX Error: \\begin\{([^}]*)\} on input line (\d+) ended by \\end\{([^}]*)\}/, ([, begun, line, ended]) => (ended === 'document'
    ? { what: `\\begin{${begun}} is never closed.`, fix: `Add \\end{${begun}} where it should stop.`, clue: new RegExp(`\\\\begin\\s*\\{${escape(begun)}\\}`), clueLine: Number(line) }
    : { what: `\\begin{${begun}} in line ${line} is closed by \\end{${ended}}.`, fix: `Both names must be the same: write \\end{${begun}}, or add the one that is missing.` })],
  [/^LaTeX Error: \\begin\{document\} ended by \\end\{([^}]*)\}/, ([, name], context) => withoutBackslash(name, context) ?? (count(context.text, `\\begin{${name}}`) >= count(context.text, `\\end{${name}}`) ? null : {
    what: `\\end{${name}} has no \\begin{${name}} before it.`, fix: `Add \\begin{${name}} where it should start, or remove this line.` })],
  [/^LaTeX Error: Environment (\S+) undefined\./, ([, name], context) => ({
    what: `LaTeX does not know \\begin{${name}}.`, fix: (KNOWN.test(name) ? fromPackage(`\\begin{${name}}`, context) : null) ?? 'Check the spelling. If it comes from a package, load that with \\usepackage before \\begin{document}.',
  })],
  [/^LaTeX Error: Missing \\begin\{document\}\./, (_match, { text }) => (!/\\begin\s*\{document\}/.test(text)
    ? { what: 'The document has no \\begin{document}.', fix: 'Add it above the text, after the \\usepackage lines.' } : { what: 'There is text before \\begin{document}.', fix: 'Only settings belong there, such as \\usepackage. Move the text below \\begin{document}.' })],
  [/^LaTeX Error: The font size command \\normalsize is not defined/, () => ({ what: 'LaTeX does not know what kind of document this is.', fix: 'The document has to start with a line such as \\documentclass{article}.' })],
  [/^Misplaced alignment tab character &\./, () => ({ what: 'The sign & separates the cells of a table, and this is not in one.', fix: 'To print it, write \\&. To line up formulas with it, use \\begin{align} instead of equation.' })],
  [/^Extra alignment tab has been changed to \\cr\./, () => ({ what: 'This row has more cells than the table has columns.', fix: 'Remove a &, add a column after \\begin{tabular}, or end the row before it with \\\\.' })],
  [/^Misplaced \\noalign\./, (_match, { typed }) => (typed ? { what: `${typed} is not in the right place.`, fix: `It works only between two rows of a table: at its start, or right after \\\\.` } : null)],
  [/^LaTeX Error: Illegal character in array arg\./, () => ({ what: 'The columns of this table are not written in a way that LaTeX knows.', fix: 'Write one letter for each column after \\begin{tabular}: l, c or r, as in {lcr}.' })],
  [/^LaTeX Error: There's no line here to end\./, () => ({ what: 'There is a \\\\ or \\newline with no text before it.', fix: 'Remove it. For more space, write \\bigskip.', clue: /\\\\(?![a-zA-Z])|\\newline(?![a-zA-Z])/ })],
  [/^Double (super|sub)script\./, ([, kind], { source }) => {
    if (source.trimEnd().endsWith("'")) return { what: 'A power comes before a prime.', fix: "Write the prime first, as in x'^2." };
    const sign = kind === 'super' ? '^' : '_';
    return { what: `There are two ${sign} in a row.`, fix: `Use braces to show what belongs together, as in x${sign}{2${sign}3}.` };
  }],
  [/^LaTeX Error: Unicode character (.+) \((U\+[0-9A-F]+)\)/, ([, character, code]) => ({
    what: `LaTeX cannot print the character ${character.trim() ? `${character} (${code})` : code}.`, fix: 'Remove it, or use its command. The Ω button has Greek letters and math signs, such as $\\alpha$.',
  })],
  // AKTeX reads the text too: without the sign for a letter it cannot read, the file is fine and something else is wrong.
  [/^LaTeX Error: Invalid UTF-8 byte/, (_match, { source, text }) => (!`${source}${text}`.includes('\uFFFD') ? null : { what: 'This file is not saved as UTF-8, so LaTeX cannot read its accents.', fix: 'Open it in Notepad, choose Save as, and pick the encoding UTF-8.' })],
  [/^Missing number, treated as zero\./, (_match, { source }) => (/^\s*\[[^\]]*\]$/.test(source)
    ? { what: 'After \\\\, LaTeX reads a [ as the start of a size.', fix: 'Write {} before the [.' } : { what: 'LaTeX expected a number here.', fix: SIZE })],
  [/^Illegal unit of measure /, () => ({ what: 'This size has no unit, or one that LaTeX does not know.', fix: SIZE })],
  [/^LaTeX Error: Something's wrong--perhaps a missing \\item\./, () => ({ what: 'LaTeX thinks that a list has no \\item before its text.', fix: 'Start each point of the list with \\item. A list cannot be empty.' })],
  [/^LaTeX Error: Lonely \\item/, (_match, context) => withoutBackslash('itemize', context) ?? withoutBackslash('enumerate', context) ?? ({ what: 'This \\item is not in a list.', fix: 'Put \\begin{itemize} before the first \\item and \\end{itemize} after the last one.' })],
  [/^LaTeX Error: Option clash for package (\S+)\./, ([, name], { text }) => {
    const clue = new RegExp(`\\\\usepackage\\b[^\\n]*[{,]\\s*${escape(name)}\\s*[,}]`);
    const isTwice = (text.match(new RegExp(clue, 'g'))?.length ?? 0) > 1;
    return { clue, ...(isTwice
      ? { what: `The package ${name} is loaded twice, with different options.`, fix: 'Keep one \\usepackage line for it, with all the options.' }
      : { what: `Another package loads ${name} before this line, with other options.`, fix: 'Move this \\usepackage line up, above the other packages.' }) };
  }],
  [/^LaTeX Error: Can be used only in preamble\./, (_match, { typed }) => (typed === '\\documentclass' ? SECOND_CLASS : typed ? { what: `${typed} is too late here.`, fix: 'Move this line up, before \\begin{document}.' } : null)],
  [/^LaTeX Error: Two \\documentclass or/, () => SECOND_CLASS],
  [/^LaTeX Error: No \\title given\./, () => ({ what: 'The document has no \\title for \\maketitle to print.', fix: 'Add a line such as \\title{My title} before \\begin{document}.' })],
  [/^LaTeX Error: Command (\\\S+) already defined\./, ([, command]) => ({ what: `The command ${command} exists already.`, fix: 'Choose another name, or write \\renewcommand to replace it.' })],
  [/^(?:Missing \\right\. inserted|Extra \\right)\./, () => ({ what: '\\left and \\right do not match in this formula.', fix: 'Each \\left( needs a \\right) in the same line of the formula. For no bracket on one side, write \\right. with a point.' })],
  [/^Missing delimiter \(\. inserted\)\./, () => ({ what: 'After \\left or \\right, a bracket is missing.', fix: 'Write one right after it: \\left( , \\left[ or \\left\\{.' })],
  [/^You can't use `macro parameter character #'/, () => ({ what: 'The sign # has a special meaning in LaTeX.', fix: 'To print it, write \\#.' })],
  [/^(?:Package x?color|LaTeX) Error: Undefined color `([^']*)'/, ([, name]) => ({ what: `LaTeX does not know the color ${name}.`, fix: 'Check the spelling, or define it with \\definecolor before \\begin{document}.' })],
  [/^Package keyval Error: (.+) undefined\./, ([, name]) => ({ what: `LaTeX does not know the option ${name}.`, fix: 'Check the spelling inside the [ ].' })],
  [/^LaTeX Error: \\verb ended by end of line\./, () => ({ what: 'A \\verb is not closed in its line.', fix: 'It ends with the sign that it starts with, in the same line, as in \\verb|code|.' })],
  [/^LaTeX Error: \\verb illegal in argument\./, () => ({ what: '\\verb does not work inside another command.', fix: 'Write \\texttt{…} there instead.' })],
  [/^LaTeX Error: Bad math environment delimiter\./, () => ({ what: 'A formula starts inside another one, or ends without a start.', fix: 'Each \\[ needs one \\], and each \\( one \\).' })],
  [/^LaTeX Error: \\caption outside float\./, () => ({ what: '\\caption works only in a figure or a table.', fix: 'Put it between \\begin{figure} and \\end{figure}, or \\begin{table} and \\end{table}.' })],
  [/^I couldn't open style file (.+)\.bst$/, ([, name]) => ({ what: `BibTeX does not know the style ${name}.`, fix: 'Check the spelling. A common one is \\bibliographystyle{plain}.', clue: new RegExp(`\\\\bibliographystyle\\s*\\{\\s*${escape(name)}`) })],
  [/^(?:I couldn't open database file (.+)|ERROR - Cannot find '(.+)'!)$/, ([, name, other]) => {
    const file = name ?? other;
    return { what: `The bibliography file ${file} was not found.`, fix: 'Check its name. LaTeX looks from the folder of the main document.', clue: new RegExp(`\\\\(?:bibliography|addbibresource)\\b[^\\n]*${escape(file.replace(/\.bib$/, ''))}`) };
  }],
  [/^I can't write on file `([^']+)'/, ([, name]) => ({ what: `LaTeX cannot write ${name}.`, fix: 'It may be open in another program, such as Adobe Reader. Close it there, then compile again.', line: undefined })],
];

/**
 * The errors of one run of LaTeX, with what came after them. `isError` is what the compiler
 * part made of each line, and `text` is everything that the document loads.
 */
export function readProblems(lines: Array<{ line: string; isError: boolean }>, text: string): Problem[] {
  const starts = lines.flatMap(({ isError }, index) => (isError ? [index] : []));
  let before = ''; // the place of the previous error
  let isInFormula = false; // one that LaTeX started itself, for a missing $
  let unknown = ''; // the environment that LaTeX does not know, until its \end
  return starts.map((index, position): Problem => {
    const { line: first } = lines[index];
    const after = lines.slice(index + 1, Math.min(starts[position + 1] ?? lines.length, index + 25)).map(({ line }) => line);
    const placed = /^(\S.*?\.\w+):(\d+): (.*)$/.exec(first);
    const inBib = /---line (\d+) of file (.+)$/.exec(first);
    let message = placed?.[3] ?? first.replace(/^! /, '');
    // LaTeX goes on in the next line, far from the left.
    for (const more of after) {
      if (!/^ {4,}\S/.test(more)) break;
      message += ` ${more.trim()}`;
    }
    const source = /^l\.\d+ ?(.*)$/.exec(after.find((line) => /^l\.\d+/.test(line)) ?? '')?.[1] ?? '';
    const lastCommand = (text = ''): string => /\\(?:[a-zA-Z@]+\*?|[^a-zA-Z\s])\s*$/.exec(text)?.[0].trim() ?? '';
    const context: Context = {
      command: lastCommand(after[0]),
      typed: lastCommand(source),
      source,
      unfinished: /^Runaway /.test(lines[index - 2]?.line ?? '') ? lines[index - 1].line : '',
      text,
    };
    // When it stops right after, only that line has the place.
    const stop = placed ? null : after.map((line) => /^(\S.*?\.\w+):(\d+): Emergency stop\./.exec(line)).find(Boolean);
    const [, file, line] = placed ?? stop ?? [null, inBib?.[2], inBib?.[1]];
    const problem: Problem = { index, original: message + (source.trim() ? `  l.${line ?? ''} ${source.trim()}` : ''), file: file ?? undefined, line: line ? Number(line) : undefined, missing: missingFile(message) };
    // LaTeX repairs a mistake to go on, and then often stumbles over its own repair.
    const isSameLine = file !== null && before === `${file}:${line}`;
    before = `${file}:${line}`;
    const isEnd = /^(?:\\end\b.*)?$/.test(source.trim()); // of a paragraph or an environment
    const closesFormula = message.startsWith('Missing $') && isInFormula && isEnd;
    if (message.startsWith('Missing $')) isInFormula = !isEnd;
    const [, added] = /^LaTeX Error: Environment (\S+) undefined/.exec(message) ?? [];
    if (added) unknown = added;
    const [, ended] = /^LaTeX Error: \\begin\{document\} ended by \\end\{([^}]*)\}/.exec(message) ?? [];
    const isInUnknown = unknown !== '' && (ended === unknown || REPAIR.test(message) || message.startsWith('Misplaced alignment tab'));
    if (ended === unknown) unknown = '';
    if ((isSameLine && REPAIR.test(message)) || closesFormula || isInUnknown) return { ...problem, ...RESULT };
    if (ADDRESS.test(source) && /^(?:Missing \$|Misplaced alignment tab|You can't use `macro parameter)/.test(message)) {
      return { ...problem, what: 'This address has a sign that means something else in LaTeX.', fix: 'Insert the address with the link button, or write it in \\url{…}.' };
    }
    // The end of the file, and LaTeX still waits for the end of the document.
    if (/^Emergency stop\.$/.test(message) && after[0]?.startsWith('<*>')) {
      return /\\end\s*\{document\}/.test(withoutSamples(text))
        ? { ...problem, what: 'Something is never closed, so LaTeX did not see \\end{document}.', fix: 'Look for a \\begin{…} without its \\end{…}, such as a code box.' }
        : { ...problem, what: 'The document has no \\end{document}.', fix: 'Add \\end{document} as its last line.', line: Infinity };
    }
    for (const [start, explain] of EXPLANATIONS) {
      const match = start.exec(message);
      const explanation = match && explain(match, context);
      if (!match) continue;
      // LaTeX reads the bibliography from a file that BibTeX or Biber wrote.
      if (explanation?.fix && file?.endsWith('.bbl')) explanation.fix += ' It is in the bibliography, so change it in the .bib file.';
      return { ...problem, ...explanation };
    }
    return problem;
  });
}

const count = (text: string, part: string): number => withoutSamples(text).split(part).length - 1;
const lineAt = (text: string, offset: number): number => text.slice(0, offset).split('\n').length;

/** Where the problem is, or null when that is not in one of `sources`: what the document loads, itself first. */
export function findPlace({ file, line, clue, clueLine }: Problem, sources: TexFile[], mainFile: string): { path: string; line: number } | null {
  const folder = mainFile.replace(/[\\/][^\\/]*$/, '');
  const named = file && pathKey(/^(?:[a-z]:|[\\/])/i.test(file) ? file : `${folder}/${file}`);
  const inOrder = [named, pathKey(mainFile)].flatMap((key) => sources.filter(({ path }) => pathKey(path) === key));
  const isNamed = (source: TexFile): boolean => pathKey(source.path) === named;
  if (clue && clueLine) {
    const fitting = sources.filter(({ text }) => clue.test(text.split('\n')[clueLine - 1] ?? ''));
    const [found] = fitting.length === 1 ? fitting : fitting.filter(isNamed);
    return found ? { path: found.path, line: clueLine } : null;
  }
  if (clue) {
    for (const source of new Set([...inOrder, ...sources])) {
      const places = [...withoutSamples(source.text).matchAll(new RegExp(clue, 'g'))].map(({ index }) => lineAt(source.text, index ?? 0));
      // LaTeX notices a mistake where it is or after it, never before.
      const place = places.filter((found) => !isNamed(source) || !line || found <= line).pop();
      if (place) return { path: source.path, line: place };
    }
  }
  const [source] = file ? inOrder.filter(isNamed) : inOrder;
  return source && line ? { path: source.path, line: Math.min(line, source.text.trimEnd().split('\n').length) } : null;
}
