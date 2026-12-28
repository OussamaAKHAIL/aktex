// AKTeX — signs typed as such, such as α and ≤, which pdfLaTeX only knows by name.
// Pure text functions: no DOM, no editor.
import { findClose } from './math';
import { closingBrace } from './places';

/** Sign → its name in a formula. LaTeX knows others, such as × and →, as they are. */
const NAMES = new Map([...`
  α\\alpha β\\beta γ\\gamma δ\\delta ε\\varepsilon ϵ\\epsilon ζ\\zeta η\\eta θ\\theta ϑ\\vartheta ι\\iota κ\\kappa λ\\lambda μ\\mu ν\\nu ξ\\xi
  π\\pi ϖ\\varpi ρ\\rho ϱ\\varrho σ\\sigma ς\\varsigma τ\\tau υ\\upsilon φ\\varphi ϕ\\phi χ\\chi ψ\\psi ω\\omega
  Γ\\Gamma Δ\\Delta Θ\\Theta Λ\\Lambda Ξ\\Xi Π\\Pi Σ\\Sigma Υ\\Upsilon Φ\\Phi Ψ\\Psi Ω\\Omega
  Α\\mathrm{A} Β\\mathrm{B} Ε\\mathrm{E} Ζ\\mathrm{Z} Η\\mathrm{H} Ι\\mathrm{I} Κ\\mathrm{K} Μ\\mathrm{M} Ν\\mathrm{N} Ο\\mathrm{O} Ρ\\mathrm{P} Τ\\mathrm{T} Χ\\mathrm{X} ο\\mathrm{o}
  −- ′' ∓\\mp ⋅\\cdot ∗\\ast ⋆\\star ∘\\circ ∙\\bullet ⊕\\oplus ⊗\\otimes √\\surd ∑\\sum ∏\\prod ∐\\coprod ∫\\int ∮\\oint ∂\\partial ∇\\nabla ∞\\infty ∠\\angle ℓ\\ell ℏ\\hbar
  ≤\\leq ≥\\geq ≠\\neq ≈\\approx ≡\\equiv ∼\\sim ≃\\simeq ≅\\cong ∝\\propto ≪\\ll ≫\\gg ≺\\prec ≻\\succ ≍\\asymp ≐\\doteq ∣\\mid ∥\\parallel ⊥\\perp ⊨\\models ⊢\\vdash
  ∈\\in ∉\\notin ∋\\ni ⊂\\subset ⊃\\supset ⊆\\subseteq ⊇\\supseteq ∪\\cup ∩\\cap ∖\\setminus ∅\\emptyset ∀\\forall ∃\\exists ∧\\land ∨\\lor ∴\\therefore ∵\\because ✓\\checkmark
  ↔\\leftrightarrow ⇒\\Rightarrow ⇐\\Leftarrow ⇔\\Leftrightarrow ⟹\\Longrightarrow ⟸\\Longleftarrow ⟺\\iff ⟶\\longrightarrow ⟵\\longleftarrow ↦\\mapsto ↕\\updownarrow
  ↪\\hookrightarrow ↩\\hookleftarrow ↗\\nearrow ↘\\searrow ↙\\swarrow ↖\\nwarrow ⇀\\rightharpoonup ⇌\\rightleftharpoons
  ⌊\\lfloor ⌋\\rfloor ⌈\\lceil ⌉\\rceil ℝ\\mathbb{R} ℕ\\mathbb{N} ℤ\\mathbb{Z} ℚ\\mathbb{Q} ℂ\\mathbb{C}
`.matchAll(/(\S)(\S+)/g)].map(([, sign, name]): [string, string] => [sign, name]));
const SIGNS = new Map([...NAMES].map(([sign, name]) => [name, sign]));

/** Combining mark → LaTeX accent command. */
export const ACCENTS: Record<string, string> = {
  '\u0300': '`', '\u0301': "'", '\u0302': '^', '\u0303': '~', '\u0308': '"', '\u030a': 'r', '\u030c': 'v', '\u0327': 'c',
};

const HIGH = '⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻ⁿⁱ';
const LOW = '₀₁₂₃₄₅₆₇₈₉₊₋ₙ';
// LaTeX knows ¹²³, so they only change next to another one: 10⁻³.
const RAISED = '[¹²³]*[⁰⁴⁵⁶⁷⁸⁹⁺⁻ⁿⁱ][¹²³⁰⁴⁵⁶⁷⁸⁹⁺⁻ⁿⁱ]*';
const run = (signs: string[]): RegExp => new RegExp(`(?:${RAISED}|[${LOW}${signs.join('')}])+`, 'y');
const ANY = run([...NAMES.keys()]);
const NOT_GREEK = run([...NAMES.keys()].filter((sign) => !/\p{Script=Greek}/u.test(sign)));
const SIGNS_ONLY = new RegExp(`^[${HIGH}${LOW}${[...NAMES.keys()].join('')}]+$`);
const plain = (small: string): string => small.normalize('NFKC').replace(/−/g, '-');
const small = (text: string, signs: string): string => [...text].map((char) => [...signs].find((sign) => plain(sign) === char) ?? char).join('');

/** What these hold is a name or an address, and no text. */
const FIXED = /^(?:label|[a-z]*ref|[a-z]*cite[a-z]*|url|path|nolinkurl|href|hyper(?:link|target)|includegraphics|input|include|subfile|gls[a-z]*|begin|end|bibliography)$/i;
/** What these hold in a formula is text. */
const WORDS = /^(?:text(?!style)[a-z]*|mbox|hbox|intertext|shortintertext|tag)$/;

let isGreek = false;
/** Tells which document the text is for. In one that loads Greek, its letters are words. */
export function setPreamble(preamble: string): void {
  isGreek = /\\(?:usepackage|documentclass|RequirePackage)\s*(?:\[[^\]]*\b(?:greek|polutonikogreek)\b|(?:\[[^\]]*\])?\s*\{[^}]*\b(?:alphabeta|textalpha)\b)/.test(preamble);
}

/** The names of signs that stand next to each other, for a formula. */
function names(signs: string): string {
  return signs
    .replace(new RegExp(RAISED, 'g'), (raised) => `^{${plain(raised)}}`)
    .replace(new RegExp(`[${LOW}]+`, 'g'), (lowered) => `_{${plain(lowered)}}`)
    .replace(/[^\x20-\x7e]/g, (sign) => NAMES.get(sign) ?? sign);
}

/** The same LaTeX, in which each sign has its name. In words, a sign needs a formula of its own. */
function named(text: string, inFormula: boolean): string {
  const signs = inFormula || !isGreek ? ANY : NOT_GREEK;
  let result = '';
  let index = 0;
  while (index < text.length) {
    signs.lastIndex = index;
    const found = signs.exec(text)?.[0];
    if (found) {
      index += found.length;
      const latex = names(found);
      // The name must not run into a letter after it.
      result += inFormula ? latex + (/\\[a-zA-Z]+$/.test(latex) && /[a-zA-Z]/.test(text[index] ?? '') ? ' ' : '') : `$${latex}$`;
      continue;
    }
    const [open] = /^(?:\$\$?|\\\()/.exec(text.slice(index, index + 2)) ?? [];
    const close = open && !inFormula ? findClose(text, index + open.length, open === '\\(' ? '\\)' : open) : null;
    if (open && close !== null) {
      const end = close + open.length;
      result += open + named(text.slice(index + open.length, close), true) + text.slice(close, end);
      index = end;
      continue;
    }
    if (text[index] !== '\\') { result += text[index]; index += 1; continue; }
    const command = /^\\(?:([a-zA-Z]+)\*?|[^]?)/.exec(text.slice(index, index + 40)) ?? [''];
    result += command[0];
    index += command[0].length;
    const name = command[1] ?? '';
    const isWords = inFormula && WORDS.test(name);
    let end = index;
    if (/^(?:verb|lstinline)$/.test(name)) end = text.indexOf(text[index], index + 1) + 1;
    else if (FIXED.test(name) || isWords || name === 'ensuremath') {
      const [before] = /^\s*(?:\[[^\]]*\]\s*)?(?=\{)/.exec(text.slice(index)) ?? [null];
      if (before !== null) end = closingBrace(text, index + before.length) + 1;
    }
    const held = text.slice(index, end);
    result += isWords ? named(held, false) : name === 'ensuremath' ? named(held, true) : held;
    index = Math.max(index, end);
  }
  return result;
}

/** The inside of a formula, with the names of its signs. */
export function formulaSigns(latex: string): string {
  return named(latex, true);
}

/** Words with formulas in them, with the names of their signs. */
export function namedSigns(latex: string): string {
  return named(latex, false);
}

/** What was typed to get this from `namedSigns`: “α” for “$\alpha$”. A longer formula stays as it is. */
export function typedSigns(latex: string): string {
  const typed = latex.replace(/(?<!\\)\$((?:[^$\\]|\\[a-zA-Z]+(?![a-zA-Z]))+)\$/g, (formula, inside: string) => {
    const signs = inside
      .replace(/\^\{([^{}]+)\}/g, (_match, raised: string) => small(raised, HIGH))
      .replace(/_\{([^{}]+)\}/g, (_match, lowered: string) => small(lowered, LOW))
      .replace(/\\[a-zA-Z]+(?:\{[a-zA-Z]\})?|[-']/g, (name) => SIGNS.get(name) ?? name);
    return SIGNS_ONLY.test(signs) ? signs : formula;
  });
  return namedSigns(typed) === latex ? typed : latex;
}
