// AKTeX — which packages a piece of LaTeX needs, and where to load them.
// Pure text functions: no DOM, no editor.

/** Math fonts, and a class that loads one, with these symbols built in. amssymb after them is an error. */
const SYMBOL_FONTS = ['newtxmath', 'newpxmath', 'mathdesign', 'stix', 'stix2', 'unicode-math', 'acmart'];

/** What the tools insert → packages that provide it. The first one is added when none is loaded. */
const PROVIDERS: Array<[RegExp, string[]]> = [
  [/\\begin\{tabularx\}/, ['tabularx', 'xltabular', 'ltablex']],
  [/\\begin\{axis\}/, ['pgfplots', 'pgfplotstable']],
  [/\\begin\{lstlisting\}/, ['listings', 'listingsutf8']],
  [/\\(?:textcolor|colorbox|color)(?![a-zA-Z])/, ['xcolor', 'pgfplots', 'tikz']],
  [/\\(?:href|url|nolinkurl)(?![a-zA-Z])/, ['hyperref', 'beamer', 'acmart', 'bookmark']],
  [/\\includegraphics(?![a-zA-Z])/, ['graphicx', 'pgfplots', 'tikz']],
  [/\\begin\{figure\}\[H\]/, ['float', 'floatrow']],
  [/\\(?:mathbb|mathfrak)(?![a-zA-Z])/, ['amssymb', 'amsfonts', ...SYMBOL_FONTS]],
  [/\\(?:therefore|because|varnothing|nexists|nmid|square|blacksquare|leqslant|geqslant|lesssim|gtrsim|subsetneq)(?![a-zA-Z])/, ['amssymb', ...SYMBOL_FONTS]],
  [/\\begin\{(?:align|gather|multline|split|cases|[pbvBV]?matrix)/, ['amsmath', 'mathtools']],
  [/\\(?:text|dfrac|tfrac|cfrac|binom|operatorname|boldsymbol|pmb|iint|iiint|implies|impliedby|overset|underset|substack|xrightarrow|xleftarrow|intertext|tag|eqref)(?![a-zA-Z])/, ['amsmath', 'mathtools']],
];

/** Packages that need more than one plain line. Links have a color of their own instead of a box. */
const LOADS: Record<string, string[]> = {
  pgfplots: ['\\usepackage{pgfplots}', '\\pgfplotsset{compat=newest}'],
  // As an option, it clashes with a class that loads hyperref itself.
  hyperref: ['\\usepackage{hyperref}', '\\hypersetup{hidelinks}'],
};

/** The text with comments and sample code blanked out. Offsets stay the same. A % in an address is not a comment. */
export function withoutSamples(text: string): string {
  const blank = (match: string): string => match.replace(/[^\r\n]/g, ' ');
  return text
    .replace(/\\(?:verb\*?|lstinline(?:\[[^\]\n]*\])?)([^a-zA-Z\s*])[^\n]*?\1/g, blank)
    .replace(/(?<!\\)((?:\\\\)*)(?<!\\(?:url|nolinkurl|href)\s*\{[^{}\n]*)(%.*)$/gm, (_match, before: string, comment: string) => before + blank(comment))
    .replace(/\\begin\{(lstlisting|[vV]erbatim|minted|filecontents|comment)(\*?)\}[^]*?\\end\{\1\2\}/g, blank);
}

/** Offset of `\begin{document}`, or null when there is none outside comments and samples. */
export function documentStart(text: string): number | null {
  const offset = withoutSamples(text).search(/\\begin\s*\{document\}/);
  return offset < 0 ? null : offset;
}

/** The name in `\documentclass{…}`, or null. */
export function documentClass(text: string): string | null {
  return /\\documentclass\s*(?:\[[^\]]*\])?\s*\{\s*([^}\s]*)/.exec(withoutSamples(text))?.[1] ?? null;
}

/** The part before `\begin{document}`, with the project's own files that it loads. */
export async function readPreamble(
  source: string,
  folder: string,
  read: (filePath: string) => Promise<string>,
  seen = new Set<string>(),
): Promise<string> {
  let preamble = withoutSamples(source.slice(0, documentStart(source) ?? source.length));
  const loads = /\\(input|include|usepackage|RequirePackage|documentclass|LoadClass)\s*(?:\[[^\]]*\])?\s*\{([^}]*)\}/g;
  for (const [, command, names] of [...preamble.matchAll(loads)]) {
    const extension = /^in/.test(command) ? '.tex' : /ackage$/.test(command) ? '.sty' : '.cls';
    for (const name of names.split(',').map((item) => item.trim())) {
      const file = `${folder}/${extension === '.tex' && /\.\w+$/.test(name) ? name : name + extension}`;
      if (seen.has(file)) continue;
      seen.add(file);
      preamble += `\n${await readPreamble(await read(file), folder, read, seen)}`;
    }
  }
  return preamble;
}

/** The packages to add so that `latex` compiles after `preamble`. */
export function missingPackages(latex: string, preamble: string): string[] {
  const loads = preamble.matchAll(/\\(?:usepackage|RequirePackage|documentclass|LoadClass)\s*(?:\[[^\]]*\])?\s*\{([^}]*)\}/g);
  const loaded = new Set([...loads].flatMap(([, names]) => names.split(',').map((name) => name.trim())));
  // The text of a code box is not LaTeX to run, only its options are.
  const run = latex.replace(/(\\begin\{lstlisting\}\[[^]*?\n\])[^]*/, '$1');
  const missing: string[] = [];
  for (const [use, packages] of PROVIDERS) {
    if (!use.test(run) || packages.some((name) => loaded.has(name))) continue;
    missing.push(packages[0]);
    loaded.add(packages[0]);
  }
  return missing;
}

/**
 * Where and how to load packages in a document, or null when it has no
 * `\begin{document}`. Right before it, a package never clashes with options that
 * another file gave it earlier.
 */
export function packageLines(source: string, names: string[], preamble: string): { offset: number; text: string } | null {
  let offset = documentStart(source);
  if (offset === null) return null;
  // xcolor, which pgfplots loads too, resets colors such as green. After \usepackage{color}
  // it has to come before the user's own \definecolor lines.
  // shortcut: a \usepackage{color} in another file is not handled, until someone needs it.
  const color = /\\usepackage\s*(?:\[[^\]]*\])?\s*\{(?:[^}]*,)?\s*color\s*(?:,[^}]*)?\}.*\n/.exec(withoutSamples(source.slice(0, offset)));
  if (color && !/[{,]\s*xcolor\s*[,}]/.test(preamble) && names.some((name) => ['xcolor', 'pgfplots'].includes(name))) {
    offset = color.index + color[0].length;
  }
  // cleveref only works when it comes after hyperref.
  const cleveref = /^.*\\usepackage\s*(?:\[[^\]]*\])?\s*\{(?:[^}]*,)?\s*cleveref\s*(?:,[^}]*)?\}/m.exec(withoutSamples(source.slice(0, offset)));
  if (cleveref && names.includes('hyperref')) offset = cleveref.index;
  const newline = source.includes('\r\n') ? '\r\n' : '\n';
  const lines = names.flatMap((name) =>
    LOADS[name] ?? [`\\usepackage{${name}}`]);
  const startsLine = offset === 0 || source[offset - 1] === '\n';
  return { offset, text: `${startsLine ? '' : newline}${lines.join(newline)}${newline}` };
}
