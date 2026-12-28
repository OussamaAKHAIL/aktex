// AKTeX — what the pencil opens at a place in the text. The highlight uses it too, so both always agree.
// Pure text functions: no DOM, no editor.
import { InsertionKind, findInsertion } from './insertions';
import { findLink } from './links';
import { FoundList, findList } from './list-edit';
import { findMathAt } from './math';

export type Editable =
  | { kind: InsertionKind | 'link' | 'formula'; from: number; to: number }
  | { kind: 'list'; from: number; to: number; list: FoundList };

/** The smallest one around `offset`, or right before it: that is where the cursor is after inserting one. */
export function findEditable(text: string, offset: number): Editable | null {
  const link = findLink(text, offset); // also inside a table or a caption
  if (link) return { kind: 'link', from: link.from, to: link.to };
  const block = findInsertion(text, offset);
  if (block) return block;
  const formula = findMathAt(text, offset) ?? findMathAt(text, text.slice(0, offset).replace(/\n$/, '').length - 1);
  if (formula) return { kind: 'formula', from: formula.from, to: formula.to };
  // A list comes last: what is in one of its items is nearer to the cursor.
  const list = findList(text, offset);
  return list && { kind: 'list', from: list.from, to: list.to, list };
}
