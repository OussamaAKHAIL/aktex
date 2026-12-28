// Checks the LaTeX of signs such as α and ≤ in the insert windows, and that the pencil shows them as typed.
const load = require('./load-ts.cjs');
const { changedLine, textLatex, typedText } = load('src/renderer/editor/insertions.ts');
const { formulaSigns, namedSigns, setPreamble } = load('src/renderer/editor/signs.ts');

const fail = (...what) => {
  console.error('[SIGNS]', ...what);
  process.exit(1);
};
const check = (change, pairs) => {
  for (const [typed, latex] of pairs) if (change(typed) !== latex) fail(typed, 'became', change(typed));
};

const words = [
  ['x ≤ 5', 'x $\\leq$ 5'], ['αβ-test', '$\\alpha\\beta$-test'], ['CO₂ in 10⁻³ m', 'CO$_{2}$ in 10$^{-3}$ m'], ['a < β ~ 5', 'a $<$ $\\beta$ $\\sim$ 5'],
  ['5% ≤ 6_7', '5\\% $\\leq$ 6\\_7'], ['3 × 4 m² → é', '3 × 4 m² → é'],
];
check(textLatex, words);
check(typedText, words.map(([typed, latex]) => [latex, typed]));
check(textLatex, [
  ['$x≤y$ & α', '$x\\leq y$ \\& $\\alpha$'], ['5$ ≤ α', '5\\$ $\\leq$ $\\alpha$'], ['$\\text{x ≥ 0}$', '$\\text{x $\\geq$ 0}$'],
  // Names and addresses stay.
  ['\\ref{fig:α}', '\\ref{fig:α}'], ['\\includegraphics[width=2cm]{Δt.png}', '\\includegraphics[width=2cm]{Δt.png}'],
]);
check(formulaSigns, [
  ['αx ≤ \\frac{Δx}{2}', '\\alpha x \\leq \\frac{\\Delta x}{2}'], ['α \\label{eq:α} \\tag{α}', '\\alpha \\label{eq:α} \\tag{$\\alpha$}'],
  ['\\text{si $x ≥ 0$ ou \\textbf{x} ≤ 1}', '\\text{si $x \\geq 0$ ou \\textbf{x} $\\leq$ 1}'],
]);

// What older versions wrote still opens, and other changes are still seen.
check(typedText, [['x\\^{}2 ≤ α', 'x^2 ≤ α']]);
if (changedLine('α & β', '$\\alpha$ & $\\beta$') !== null || changedLine('α & b', '$\\alpha$ & c') === null) fail('An old table is not recognized.');

// In a Greek document, these letters are words.
setPreamble('\\usepackage[greek]{babel}');
check(namedSigns, [['Πίνακας ≤ $α$', 'Πίνακας $\\leq$ $\\alpha$']]);

const start = Date.now();
typedText('$\\displaystyle\\frac{1}{\\sigma\\sqrt{2\\pi}}\\int_{-\\infty}^{+\\infty}\\exp\\left(-\\frac{(x-\\mu)^2}{2\\sigma^2}\\right)\\,dx$');
if (Date.now() - start > 500) fail('A long formula takes', Date.now() - start, 'ms');
console.log('[SIGNS] Signs such as α and ≤ get the right LaTeX.');
