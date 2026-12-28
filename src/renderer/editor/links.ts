// AKTeX — the LaTeX of a link: from an address, a text and a color, and back.
// Pure text functions: no DOM, no editor.
import { groups, textLatex, typedText } from './insertions';
import { withoutSamples } from './packages';
import { closingBrace } from './places';

export interface Link {
  /** As typed, so “example.com” stays short in the document. */
  address: string;
  /** The words to click on. Empty shows the address itself. */
  text: string;
  /** `{blue}` or `[HTML]{1155CC}`, or null for the color of the text around it. */
  color: string | null;
}

/** Characters that LaTeX or a browser would misread become %XX. */
function encode(address: string): string {
  return address.trim().replace(/[^\x21-\x7e]|[\\{}^`<>"|$]/gu, (character) => encodeURIComponent(character));
}

const escaped = (address: string): string => address.replace(/[%#]/g, '\\$&');

/** The full address to open, or null when it is not one. */
export function linkAddress(typed: string): string | null {
  const address = encode(typed);
  if (/^(?:https?|ftp):\/\/[^/]+/i.test(address) || /^(?:mailto|tel|doi):[^/]/i.test(address)) return address;
  if (/^[a-z][a-z\d+.-]*:(?!\d)/i.test(address)) return null;
  if (/^[^\s@/]+@[^\s@/]+\.[^\s@/]+$/.test(address)) return `mailto:${address}`;
  return /^(?:[^\s/.:]+\.)+[^\s/.:\d][^\s/.:]*(?::\d+)?(?:[/?#].*)?$/.test(address) ? `https://${address}` : null;
}

export function linkLatex({ address, text, color }: Link, target: string): string {
  const typed = encode(address);
  const words = text.trim();
  if (!words && !color && typed === target) return `\\url{${escaped(target)}}`;
  const shown = words ? textLatex(words) : `\\nolinkurl{${escaped(typed)}}`;
  // The color goes inside: a document that colors its links would win from outside.
  return `\\href{${escaped(target)}}{${color ? `\\textcolor${color}{${shown}}` : shown}}`;
}

/** What `linkLatex` made this from. Building it again shows whether that is right. */
export function readLink(latex: string): Link | null {
  const [url, content] = groups(latex);
  if (url === undefined) return null;
  const plain = (escapedUrl: string): string => escapedUrl.replace(/\\([%#])/g, '$1');
  if (latex.startsWith('\\url')) return { address: plain(url), text: '', color: null };
  if (content === undefined) return null;
  const [, color = null] = /^\\textcolor((?:\[HTML\])?\{\w+\})\{[^]*\}$/.exec(content) ?? [];
  const shown = color ? groups(content)[1] : content;
  const [, short] = /^\\nolinkurl\{([^]*)\}$/.exec(shown) ?? [];
  return short === undefined ? { address: plain(url), text: typedText(shown), color } : { address: plain(short), text: '', color };
}

/** The link that `offset` is in, or right after. */
export function findLink(source: string, offset: number): { from: number; to: number } | null {
  const text = withoutSamples(source);
  for (const match of text.matchAll(/(?<!\\)\\(url|href)\s*\{/g)) {
    if (match.index > offset) return null;
    let close = closingBrace(text, match.index + match[0].length - 1);
    if (close >= 0 && match[1] === 'href') {
      const second = /^\s*\{/.exec(text.slice(close + 1));
      close = second ? closingBrace(text, close + second[0].length) : -1;
    }
    if (close >= 0 && offset <= close + 1) return { from: match.index, to: close + 1 };
  }
  return null;
}
