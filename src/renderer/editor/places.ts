// AKTeX — what is around a place in the LaTeX, to know what may be put there.
// Pure text functions: no DOM, no editor.
import { isInMath } from './math';
import { documentStart, withoutSamples } from './packages';

/** A change to the text, and where the cursor goes in the changed text. */
export interface TextEdit {
  from: number;
  to: number;
  text: string;
  cursor: number;
}

export function lineStart(text: string, offset: number): number {
  return offset === 0 ? 0 : text.lastIndexOf('\n', offset - 1) + 1; // -1 would search from 0
}

export function lineEnd(text: string, offset: number): number {
  const end = text.indexOf('\n', offset);
  return end < 0 ? text.length : end;
}

/** Offset of the brace that closes the one at `open`, or -1. */
export function closingBrace(text: string, open: number): number {
  let depth = 0;
  for (let index = open; index < text.length; index += 1) {
    if (text[index] === '\\') index += 1;
    else if (text[index] === '{') depth += 1;
    else if (text[index] === '}' && (depth -= 1) === 0) return index;
  }
  return -1;
}

/** How many more braces open than close. */
export function braceDepth(text: string): number {
  const braces: string[] = text.replace(/\\[^]/g, '').match(/[{}]/g) ?? [];
  return braces.reduce((sum, brace) => sum + (brace === '{' ? 1 : -1), 0);
}

/** The environments still open at the end of `text`, the innermost last. Comments must be blanked out. */
export function openEnvironments(text: string): string[] {
  const open: string[] = [];
  for (const [, kind, name] of text.slice(documentStart(text) ?? 0).matchAll(/\\(begin|end)\s*\{([^}]*)\}/g)) {
    if (kind === 'begin') open.push(name);
    else if (open.includes(name)) open.length = open.lastIndexOf(name);
  }
  return open;
}

/** Whether text typed at `offset` would be in a comment or in sample code. */
export function isInSample(source: string, offset: number): boolean {
  const marked = `${source.slice(0, offset)}x${source.slice(offset)}`;
  return withoutSamples(marked)[offset] !== 'x';
}

export function isBeforeText(source: string, offset: number): boolean {
  const start = documentStart(source);
  return start !== null && offset <= lineEnd(source, start);
}

export const BEFORE_TEXT = 'Put the cursor in the text, after \\begin{document}.';

/** Why normal text cannot be put at `offset`, or null when it can. */
export function whyNotText(source: string, offset: number): string | null {
  if (isBeforeText(source, offset)) return BEFORE_TEXT;
  if (isInMath(source, offset)) return 'Put the cursor outside the formula.';
  return isInSample(source, offset) ? 'Put the cursor outside the comment or sample code.' : null;
}
