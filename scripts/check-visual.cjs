// Checks what the visual mode hides, on thousands of random texts. Two hidden places that
// overlap would make CodeMirror fail, and text hidden outside a part could be deleted unseen.
const load = require('./load-ts.cjs');
const { findVisualParts } = load('src/renderer/editor/visual-parts.ts');
const { readGrid } = load('src/renderer/editor/tables.ts');
const { withoutComments } = load('src/renderer/editor/packages.ts');

const fail = (reason, source) => {
  console.error(`[VISUAL MODE] ${reason}: ${JSON.stringify(source)}`);
  process.exit(1);
};

const sample = '\\textbf{#1}\n\\begin{document}\n\\section{A}\n% \\textbf{no}\n\\textbf{b $x$} \\textbf{} \\verb|$y$|\n\\begin{figure}[h]\n\\includegraphics{p}\n\\end{figure}\n\\newcommand{\\k}{\\textbf{k}}\n\\end{document}';
const kinds = findVisualParts(sample).map((part) => part.look ?? part.kind).join();
if (kinds !== 'math,block,section,textbf') fail(`Found ${kinds} in`, sample);

// A figure is drawn whole, or only what is known in it.
const items = (source) => findVisualParts(source).filter(({ kind }) => kind === 'block').map((part) => part.items.map((item) => (item.items ? `${item.kind}(${item.items.map(({ kind }) => kind)})` : item.kind)).join());
const picture = '\\includegraphics[width=2cm]{a.pdf}';
const table = '\\begin{tabular}{l|r}\n a & b \\\\\n\\end{tabular}';
for (const [source, expected] of [
  [`\\begin{figure}[h]\n\\centering % \\includegraphics{no}\n${picture}\\hfill ${picture}\n\\caption{c}\\label{l}\n\\end{figure}`, ['box(picture,picture,caption)']],
  [`\\begin{figure}\\begin{subfigure}[b]{0.4\\textwidth}${picture}\\end{subfigure}\\end{figure}`, ['box(box)']],
  [`\\begin{table}\\caption{c}${table}\\end{table} ${table}`, ['box(caption,table)', 'table']],
  [`{\\renewcommand{\\arraystretch}{1.3}%\n\\par\\medskip\\noindent${table.replace('{tabular}{', '{tabularx}{\\linewidth}{').replace('\\end{tabular}', '\\end{tabularx}')}\\par\\medskip}`, ['table']],
  [`\\begin{center}Words ${picture}\\end{center}`, ['picture']], // the words are no picture
  [`\\begin{center}\\begin{verbatim}x\\end{verbatim}${picture}\\end{center}`, ['picture']],
  ['\\begin{center}\\end{center}\\begin{tikzpicture}\\draw (0,0);\\end{tikzpicture}\\begin{tabular}{l} a', []],
]) if (items(source).join(';') !== expected.join(';')) fail(`Found ${items(source).join(';')} in`, source);

// Rows, lines, and cells over several columns and rows.
const grid = readGrid('\\begin{tabular}{|*{3}{c|}}\\hline \\multirow{2}{*}{A} & a \\& b & \\\\ \\cline{2-3} & \\multicolumn{2}{r}{B} \\\\ % no & more\n\\end{tabular}');
const shown = grid?.rows.map((row) => row.map(({ latex, side, columns, rows, lines }) => `${latex}:${side}${columns}${rows}${lines.above ? '^' : ''}${lines.below ? '_' : ''}`).join(' | ')).join(' / ');
if (shown !== 'A:center12^ | a \\& b:center11^_ | :center11^_ / B:right21') fail(`Read ${shown} from`, 'a table');

const PIECES = ['\\section{', '\\section[$x$]{A}', '}', '{', '$', '$$', '\\[', '\\]', '\\textbf{', '\\emph{a}', '\n', '\n\n', ' ', 'word', '%', '\\', '\\\\', '\\begin{figure}[h]', '\\end{figure}',
  '\\centering', '\\caption{c $x$}', '\\includegraphics[width=5cm]{a.png}', '\\begin{align}', 'a &= b', '\\end{align}', '\\begin{verbatim}', '\\end{verbatim}', '\\begin{frame}{T}',
  '\\begin{document}', '\\label{x}', '\\verb|$|', '\\begin{tabular}{l|c}', 'a & b', '\\end{tabular}', '\\hline', '\\begin{center}', '\\end{center}', '\\begin{subfigure}{3cm}', '\\end{subfigure}', '\\multirow{2}{*}{x}', '\\begin{tikzpicture}', '\\end{tikzpicture}', 'é😀', '\\begin{equation}x\\end{equation}'];
// What tables have in and around their cells.
const CELLS = ['&', '&', '\\\\', '\\\\[2pt]', '\n', '\\hline', '\\toprule', '\\midrule[1pt]', '\\addlinespace', '\\cline{1-2}', '\\multicolumn{2}{c}{', '\\multirow{2}{*}{', '[', ']', '{', '}', '}', '%', '\\rowcolor{red}', '\\cellcolor{red}', '\\href{a%20b}{', '\\textbf{', '\\quad', '\\verb|&|'];
const COLUMNS = ['l', 'll', '|c|r|', 'l@{ word }r', '@{}lr@{}', '>{\\centering}p{2cm}l', '*{3}{c}', 'r<{word}l', 'S[table-format=1.2]l'];
const random = (count) => Math.floor(Math.random() * count);
const some = (pieces, count) => Array.from({ length: count }, () => (random(3) ? pieces[random(pieces.length)] : ' word ')).join('');
const SOURCES = [
  () => some(PIECES, 2 + random(24)),
  () => `\\begin{table}\\caption{${some(['%', '\n', '$x$', '\\verb|a|'], 3)}}\\begin{tabular}{${COLUMNS[random(COLUMNS.length)]}}${some(CELLS, 3 + random(20))}\\end{tabular}${some(PIECES, random(3))}\\end{table}`,
];
for (let round = 0; round < 40000; round += 1) {
  let words = 0;
  const source = SOURCES[round % 2]().replace(/word/g, () => `word${words += 1}.`);
  // Every word of a drawn block is in the drawing, or a reader would miss it.
  for (const { kind, from, to, items: shown } of findVisualParts(source)) {
    if (kind !== 'block') continue;
    const drawn = JSON.stringify(shown);
    const lost = (withoutComments(source.slice(from, to)).match(/word\d+\./g) ?? []).find((word) => !drawn.includes(word));
    if (lost) fail(`The drawing does not show ${lost}`, source);
  }
  const hidden = findVisualParts(source)
    .flatMap(({ kind, from, to, textFrom, textTo }) => (kind === 'text' ? [[from, textFrom], [textTo, to]] : [[from, to]]))
    .sort((left, right) => left[0] - right[0]);
  hidden.forEach(([from, to], index) => {
    if (from >= to || from < (hidden[index - 1]?.[1] ?? 0) || to > source.length) fail('Hidden places overlap in', source);
  });
}
console.log('[VISUAL MODE] What it hides is right in 40,000 random texts.');
