// AKTeX — what a slide (a beamer frame) needs around a place in it.
// Pure text functions: no DOM, no editor.
import { withoutSamples } from './packages';
import { closingBrace } from './places';

export interface Slide {
  /** Offset right after `\begin{frame}` and its <…>, where the options go. */
  options: number;
  /** The title that is printed, or an empty string. */
  title: string;
  /** Can hold a code box. */
  isFragile: boolean;
}

/** The slide around `offset`, or null outside of one. */
export function slideAt(source: string, offset: number): Slide | null {
  const text = withoutSamples(source);
  const begin = text.lastIndexOf('\\begin{frame}', offset - 1);
  const end = begin < 0 ? -1 : text.indexOf('\\end{frame}', begin);
  if (end < offset) return null;

  // \begin{frame}<overlay>[<default overlay>][options]{title}
  const [head, before, options = ''] = /^(\\begin\{frame\}(?:<[^>]*>)?(?:\[<[^\]]*\])?)(\[[^\]]*\])?\s*/.exec(text.slice(begin, end)) as RegExpExecArray;
  const own = [...text.slice(begin, end).matchAll(/\\frametitle\s*(?:<[^>]*>)?\s*(?:\[[^\]]*\])?\s*\{/g)].pop();
  const open = own ? begin + own.index + own[0].length - 1 : begin + head.length;
  return {
    options: begin + before.length,
    title: text[open] === '{' ? source.slice(open + 1, Math.max(open + 1, closingBrace(text, open))).trim() : '',
    isFragile: /[[,]\s*(?:fragile|containsverbatim)\s*[\],=]/.test(options),
  };
}

/** The change that lets the slide around `offset` hold a code box, or null when it needs none. */
export function makeFragile(source: string, offset: number): { from: number; insert: string } | null {
  const slide = slideAt(source, offset);
  if (!slide || slide.isFragile) return null;
  return source[slide.options] === '['
    ? { from: slide.options + 1, insert: 'fragile, ' }
    : { from: slide.options, insert: '[fragile]' };
}
