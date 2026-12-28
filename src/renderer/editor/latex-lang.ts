// AKTeX — LaTeX language support: syntax highlighting + autocomplete.

import { CompletionContext, CompletionResult } from '@codemirror/autocomplete';
import { HighlightStyle, syntaxHighlighting } from '@codemirror/language';
import { StreamLanguage } from '@codemirror/language';
import { tags as t } from '@lezer/highlight';
import { Extension } from '@codemirror/state';

// ── StreamLanguage tokenizer ──────────────────────────────────────────────────

/** Commands that a style can give a color of their own. */
const TITLES = /^\\(?:(?:sub)*section|chapter|part|(?:sub)?paragraph|title)\*?$/;
const BLOCKS = /^\\(?:begin|end)$/;
const REFERENCES = /^\\(?:label|[a-zA-Z]*ref|[a-zA-Z]*cite[a-zA-Z]*)\*?$/;

const latexLanguage = StreamLanguage.define({
  name: 'latex',
  token(stream) {
    // Comment
    if (stream.match(/^%.*$/)) return 'comment';

    // Math mode: $...$ or $$...$$
    if (stream.match('$$')) return 'string';
    if (stream.match('$')) return 'string';

    // Command: \word or \( \) \[ \]
    if (stream.match(/^\\[a-zA-Z]+\*?/)) {
      const command = stream.current();
      if (TITLES.test(command)) return 'heading';
      if (BLOCKS.test(command)) return 'controlKeyword';
      return REFERENCES.test(command) ? 'labelName' : 'keyword';
    }
    if (stream.match(/^\\[^a-zA-Z]/)) return 'keyword';

    // Braces — highlight { and } as bracket
    if (stream.match('{') || stream.match('}')) return 'bracket';

    // Optional args [ ]
    if (stream.match('[') || stream.match(']')) return 'meta';

    stream.next();
    return null;
  },
  languageData: {},
});

// ── Highlight style — the colors come from the style chosen in Settings ──────────────────────────────

export const latexHighlightStyle = HighlightStyle.define([
  { tag: t.keyword, color: 'var(--code-command)', fontWeight: '600' },
  { tag: t.heading, color: 'var(--code-title)', fontWeight: '600' },         // \section …
  { tag: t.controlKeyword, color: 'var(--code-block)', fontWeight: '600' }, // \begin, \end
  { tag: t.labelName, color: 'var(--code-link)', fontWeight: '600' },        // \label, \ref, \cite …
  { tag: t.comment, color: 'var(--code-comment)', fontStyle: 'italic' },
  { tag: t.string, color: 'var(--code-math)' },                              // $
  { tag: t.bracket, color: 'var(--code-brace)' },                            // { }
  { tag: t.meta, color: 'var(--code-option)' },                              // [ ]
]);

// Single extension that combines language + highlighting
export const latexExtension: Extension = [
  latexLanguage,
  syntaxHighlighting(latexHighlightStyle),
];

/** Whether a file is colored as LaTeX, judged by its name. */
export function isLatexFile(filePath: string): boolean {
  return /\.(tex|bib|sty|cls|txt|bbl|def|tikz|ltx|dtx)$/i.test(filePath);
}

// ── Autocomplete ──────────────────────────────────────────────────────────────

const LATEX_COMMANDS = [
  // Document structure
  '\\documentclass', '\\usepackage', '\\begin', '\\end',
  '\\section', '\\subsection', '\\subsubsection',
  '\\chapter', '\\part', '\\paragraph', '\\subparagraph',
  '\\label', '\\ref', '\\cite', '\\bibliography', '\\bibliographystyle',
  '\\input', '\\include', '\\tableofcontents',
  // Text formatting
  '\\textbf', '\\textit', '\\underline', '\\emph',
  '\\texttt', '\\textrm', '\\textsf', '\\textsc',
  // Math & symbols
  '\\frac', '\\sqrt', '\\sum', '\\int', '\\prod', '\\lim',
  '\\alpha', '\\beta', '\\gamma', '\\delta', '\\epsilon', '\\zeta', '\\eta',
  '\\theta', '\\iota', '\\kappa', '\\lambda', '\\mu', '\\nu', '\\xi',
  '\\pi', '\\rho', '\\sigma', '\\tau', '\\upsilon', '\\phi', '\\chi', '\\psi', '\\omega',
  '\\Gamma', '\\Delta', '\\Theta', '\\Lambda', '\\Xi', '\\Pi', '\\Sigma', '\\Phi', '\\Psi', '\\Omega',
  '\\infty', '\\partial', '\\nabla', '\\forall', '\\exists',
  '\\mathbb', '\\mathbf', '\\mathcal', '\\mathit', '\\mathrm',
  '\\leq', '\\geq', '\\neq', '\\approx', '\\equiv', '\\times', '\\cdot',
  // Environments
  '\\begin{document}', '\\begin{abstract}', '\\begin{figure}',
  '\\begin{table}', '\\begin{tabular}', '\\begin{itemize}',
  '\\begin{enumerate}', '\\begin{equation}', '\\begin{align}',
  '\\begin{gather}', '\\begin{pmatrix}', '\\begin{bmatrix}',
  '\\begin{matrix}', '\\begin{cases}', '\\begin{proof}',
  '\\begin{lstlisting}', '\\item',
  // Layout
  '\\newline', '\\linebreak', '\\pagebreak', '\\newpage',
  '\\hspace', '\\vspace', '\\hfill', '\\vfill',
  '\\centering', '\\raggedright', '\\raggedleft',
  // Misc
  '\\maketitle', '\\listoffigures', '\\listoftables',
  '\\includegraphics', '\\caption', '\\footnote',
  '\\title', '\\author', '\\date', '\\today',
  '\\addbibresource', '\\printbibliography',
];

export function latexCompletions(context: CompletionContext): CompletionResult | null {
  const word = context.matchBefore(/\\[a-zA-Z]*/);
  if (!word || (word.from === word.to && !context.explicit)) return null;

  return {
    from: word.from,
    options: LATEX_COMMANDS
      .filter(cmd => cmd.startsWith(word.text))
      .map(cmd => ({ label: cmd, type: 'keyword' })),
  };
}