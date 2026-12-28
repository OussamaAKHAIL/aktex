// AKTeX — the user's own commands, such as \newcommand{\R}{\mathbb{R}}, for formula previews.
// Pure text functions: no DOM, no editor.
import { withoutSamples } from './packages';
import { closingBrace } from './places';

/** What KaTeX gives a command that is a function: the text after the command, piece by piece. */
interface Expander {
  future: () => { text: string };
  popToken: () => { text: string };
}
export type Macros = Record<string, string | ((expander: object) => string)>;

/** For a command whose first argument is optional, in […]. KaTeX only knows the others. */
function withOptional(body: string, usual: string): (expander: object) => string {
  return (expander) => {
    const next = expander as Expander;
    let first = usual;
    if (next.future().text === '[') {
      next.popToken();
      first = '';
      for (let token = next.popToken().text; token !== ']' && token !== 'EOF'; token = next.popToken().text) {
        first += /^\\[a-zA-Z]/.test(token) ? `${token} ` : token;
      }
    }
    return body.replace(/#([1-9])/g, (_match, digit: string) => (digit === '1' ? `{${first}}` : `#${Number(digit) - 1}`));
  };
}

/** Every command that `source` defines. A later one replaces an earlier one, as in LaTeX. */
export function readMacros(source: string): Macros {
  const text = withoutSamples(source);
  const macros: Macros = {};
  const bodies: Record<string, string> = {};
  const starts = /\\(?:(?:re|provide)?newcommand|providecommand|DeclareRobustCommand)\*?\s*\{?\s*(\\(?:[a-zA-Z]+|[^a-zA-Z]))\s*\}?\s*(?:\[(\d)\]\s*)?(?:\[([^\]]*)\]\s*)?(?=\{)|\\def\s*(\\(?:[a-zA-Z]+|[^a-zA-Z]))\s*(?:#\d)*\s*(?=\{)|\\DeclareMathOperator(\*?)\s*\{?\s*(\\[a-zA-Z]+)\s*\}?\s*(?=\{)/g;
  for (const match of text.matchAll(starts)) {
    const open = (match.index ?? 0) + match[0].length;
    const close = closingBrace(text, open);
    if (close < 0) continue;
    const body = text.slice(open + 1, close);
    const [, command, , usual, defined, star, operator] = match;
    bodies[operator ?? command ?? defined] = body;
    if (operator) macros[operator] = `\\operatorname${star}{${body}}`;
    else macros[command ?? defined] = usual === undefined ? body : withOptional(body, usual);
  }
  // After \let\oldvec\vec, a new \vec that uses \oldvec would call itself for ever here.
  for (const [, alias, target] of text.matchAll(/\\let\s*(\\[a-zA-Z]+)\s*=?\s*(\\[a-zA-Z]+)/g)) {
    if (bodies[target]?.includes(alias)) delete macros[target];
    if (!(target in macros)) macros[alias] = target;
  }
  return macros;
}
