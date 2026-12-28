// AKTeX — the window for a list, new or not: its type, and its items one under the other.
import { typedText, textLatex } from '../editor/insertions';
import { namedSigns } from '../editor/signs';
import { FoundList, ListItem, writeList } from '../editor/list-edit';
import { ListKind, TICKED } from '../editor/lists';
import { braceDepth } from '../editor/places';
import { icon } from './icons';
import { InsertTarget, openInsertDialog } from './insert-dialog';

const TYPES: Array<[name: string, kind: ListKind]> = [
  ['Bullets', 'bullets'], ['Dashes', 'dashes'], ['Checkboxes', 'tasks'], ['Numbers', 'numbers'], ['Letters', 'letters'],
  ['Capital letters', 'capitals'], ['Roman numbers', 'romans'], ['Words and their meaning', 'terms'],
];

/** Some LaTeX in a field. What the user does not touch goes back exactly as it was. */
interface Field {
  latex: string;
  shown: string;
  /** Too special to show as plain text, so what is typed there is LaTeX too. */
  isLatex: boolean;
  /** Spaces at the start of its lines after the first one. */
  margin: string;
}

interface Row {
  element: HTMLElement;
  term: HTMLInputElement;
  text: HTMLTextAreaElement;
  /** Whether its box is ticked, in a list of checkboxes. */
  tick: HTMLInputElement;
  overlay: string;
  mark: string | null;
  fields: { term: Field; text: Field };
  isNew: boolean;
}

function fieldOf(latex: string, indent: string): Field {
  const [first, ...rest] = latex.split('\n');
  const margins = rest.filter((line) => line.trim()).map((line) => /^[ \t]*/.exec(line)?.[0] ?? '');
  const margin = margins.reduce((least, next) => (next.length < least.length ? next : least), margins[0] ?? `${indent}    `);
  const plain = [first, ...rest.map((line) => (line.startsWith(margin) ? line.slice(margin.length) : line.trim()))].join('\n');
  const shown = typedText(plain);
  return { latex, shown, isLatex: ![plain, namedSigns(plain)].includes(textLatex(shown)), margin };
}

function latexOf(field: Field, value: string): string {
  if (value === field.shown) return field.latex;
  const latex = field.isLatex ? value.trim() : textLatex(value);
  return latex.split('\n').map((line, index) => (index === 0 || !line.trim() ? line : field.margin + line)).join('\n');
}

const letter = (index: number): string => String.fromCharCode(97 + index % 26);
const ROMANS = ['i', 'ii', 'iii', 'iv', 'v', 'vi', 'vii', 'viii', 'ix', 'x', 'xi', 'xii', 'xiii', 'xiv', 'xv', 'xvi', 'xvii', 'xviii', 'xix', 'xx'];

/** What stands before an item in the PDF, more or less. */
function markOf(kind: ListKind | null, index: number, isNumbered: boolean): string {
  switch (kind) {
    case 'dashes': return '–';
    case 'tasks': return ''; // it has a real one
    case 'letters': return `${letter(index)}.`;
    case 'capitals': return `${letter(index).toUpperCase()}.`;
    case 'romans': return `${ROMANS[index] ?? index + 1}.`;
    case 'numbers': return `${index + 1}.`;
    case 'terms': return '';
    default: return kind === null && isNumbered ? `${index + 1}.` : '•';
  }
}

/** `list` is the one to change. Without `target.original` it is new, and `isInside` says that it goes in an item. */
export function openListEditor(target: InsertTarget, list: FoundList, { isBeamer, isInside = false }: { isBeamer: boolean; isInside?: boolean }): void {
  const isNewList = target.original === undefined;
  let rows: Row[] = [];
  let kind = list.kind;

  const build = (): { latex: string } | { error: string } => {
    const filled = rows.filter((row) => !(row.isNew || isNewList) || row.text.value.trim() || row.term.value.trim());
    const used = filled.length === 0 && isNewList ? rows.slice(0, 1) : filled; // an empty one, to write in the text
    if (used.length === 0) return { error: 'A list needs at least one item.' };
    const items: ListItem[] = [];
    for (const [index, row] of used.entries()) {
      const text = latexOf(row.fields.text, row.text.value);
      const term = latexOf(row.fields.term, row.term.value);
      if (braceDepth(text) !== 0 || braceDepth(term) !== 0) return { error: `Item ${index + 1} has a { or } without its other half.` };
      const isSame = row.term.value === row.fields.term.shown;
      const label = isSame && !row.isNew ? row.fields.term.latex : term.includes(']') ? `{${term}}` : term;
      const hadNone = isSame && row.mark === null && !row.isNew && list.kind === 'terms'; // an \item without [ ]
      const ticked = TICKED.includes(row.mark ?? '') ? row.mark : TICKED[0];
      const mark = kind === 'tasks' ? (row.tick.checked ? ticked : null) : kind === 'terms' && !hadNone ? label : row.mark;
      items.push({ overlay: row.overlay, mark, text });
    }
    return writeList(list, kind, items, isBeamer);
  };
  const latex = (): string => {
    const result = build();
    return 'latex' in result ? result.latex : '';
  };
  let before = '';

  const dialog = openInsertDialog({
    ...target,
    id: 'list-editor',
    name: 'List',
    isEmpty: () => latex() === before, // nothing would be lost
    build,
    body: `
      <div class="field list-kind">
        <label for="list-kind">Type</label>
        <select id="list-kind"></select>
      </div>
      <p class="hint" id="list-note" hidden></p>
      <div id="list-items" role="list"></div>
      <button class="btn secondary" type="button" id="list-add">${icon('plus', 13)}Add an item</button>
      <p class="hint">Enter adds an item. Shift+Enter starts a new line in the same item.</p>`,
  });
  if (!dialog) return;
  const box = dialog.find('#list-items');
  const select = dialog.find<HTMLSelectElement>('#list-kind');
  const note = dialog.find('#list-note');

  const draw = (): void => {
    box.classList.toggle('terms', kind === 'terms');
    box.replaceChildren(...rows.map((row, index) => {
      const mark = row.element.querySelector('.list-mark');
      if (mark) mark.textContent = markOf(kind, index, list.name === 'enumerate');
      row.text.setAttribute('aria-label', kind === 'terms' ? `Meaning ${index + 1}` : `Item ${index + 1}`);
      row.term.setAttribute('aria-label', `Word ${index + 1}`);
      row.term.hidden = kind !== 'terms';
      row.tick.hidden = kind !== 'tasks';
      row.tick.setAttribute('aria-label', `Item ${index + 1} is done`);
      const [up, down] = Array.from(row.element.querySelectorAll('button'));
      up.disabled = index === 0;
      down.disabled = index === rows.length - 1;
      return row.element;
    }));
  };
  const focus = (row: Row | undefined): void => (row ? (kind === 'terms' ? row.term : row.text).focus() : undefined);

  const addRow = (item: ListItem | null, at = rows.length): Row => {
    const label = item?.mark ?? '';
    const bare = label.startsWith('{') && label.endsWith('}') && braceDepth(label.slice(1, -1)) === 0 ? label.slice(1, -1) : label;
    const isTerm = list.kind === 'terms' && item !== null;
    const row: Row = {
      element: document.createElement('div'),
      term: document.createElement('input'),
      text: document.createElement('textarea'),
      tick: document.createElement('input'),
      overlay: item?.overlay ?? '',
      mark: item ? item.mark : list.kind === null && rows.every((other) => other.mark === rows[0]?.mark) ? rows[0]?.mark ?? null : null,
      fields: { term: { ...fieldOf(isTerm ? bare : '', list.indent), latex: isTerm ? label : '' }, text: fieldOf(item?.text ?? '', list.indent) },
      isNew: item === null,
    };
    row.element.className = 'list-item';
    row.element.setAttribute('role', 'listitem');
    const mark = document.createElement('span');
    mark.className = 'list-mark';
    mark.setAttribute('aria-hidden', 'true');
    row.tick.type = 'checkbox';
    row.tick.checked = TICKED.includes(row.mark ?? '');
    row.tick.title = 'Done';
    row.term.type = 'text';
    row.term.placeholder = 'Word';
    row.text.rows = 1;
    row.text.spellcheck = false;
    row.term.value = row.fields.term.shown;
    row.text.value = row.fields.text.shown;
    const button = (iconName: string, title: string, onClick: () => void): HTMLButtonElement => {
      const element = document.createElement('button');
      element.type = 'button';
      element.className = 'icon-btn';
      element.innerHTML = icon(iconName, 14);
      element.title = title;
      element.setAttribute('aria-label', title);
      element.addEventListener('click', onClick);
      return element;
    };
    const move = (step: number): void => {
      const index = rows.indexOf(row);
      rows.splice(index, 1);
      rows.splice(index + step, 0, row);
      draw();
      focus(row);
    };
    const remove = (): void => {
      const index = rows.indexOf(row);
      rows.splice(index, 1);
      if (rows.length === 0) addRow(null);
      draw();
      focus(rows[Math.max(0, index - 1)]);
    };
    const front = document.createElement('div'); // the mark, or the box to tick
    front.className = 'list-front';
    front.append(mark, row.tick);
    row.element.append(front, row.term, row.text, button('chevron-up', 'Move up', () => move(-1)), button('chevron-down', 'Move down', () => move(1)), button('close', 'Remove this item', remove));
    row.term.addEventListener('keydown', (event) => {
      if (event.key !== 'Enter' || event.ctrlKey) return;
      event.preventDefault();
      row.text.focus();
    });
    row.text.addEventListener('keydown', (event) => {
      if (event.ctrlKey || event.isComposing) return; // Ctrl+Enter updates the list
      if (event.key === 'Enter' && !event.shiftKey) {
        event.preventDefault();
        const next = addRow(null, rows.indexOf(row) + 1);
        draw();
        focus(next);
      } else if (event.key === 'Backspace' && !row.text.value && !row.term.value && rows.length > 1) {
        event.preventDefault();
        remove();
      }
    });
    rows.splice(at, 0, row);
    return row;
  };

  /** A word and its meaning become one text, and back. */
  const convert = (from: ListKind | null, to: ListKind | null): void => {
    for (const row of rows) {
      if (from === 'terms' && to !== 'terms') {
        row.text.value = [row.term.value, row.text.value].filter((part) => part.trim()).join(': ');
        row.term.value = '';
      } else if (from !== 'terms' && to === 'terms') {
        const [, word, meaning] = /^([^:\n]{1,80}):\s+([^]+)$/.exec(row.text.value) ?? [];
        row.term.value = word ?? row.text.value;
        row.text.value = meaning ?? '';
      }
    }
  };

  for (const [name, value] of TYPES) select.add(new Option(name, value));
  if (kind === null) {
    select.add(new Option('As it is', ''), 0);
    note.hidden = false;
    note.textContent = 'This list has settings of its own. They stay with “As it is”; another type replaces them.';
  }
  if (isInside) {
    note.hidden = false;
    note.textContent = 'This list goes inside the item at your cursor. To change the list around it, close this and use the pencil.';
  }
  select.value = kind ?? '';
  select.addEventListener('change', () => {
    const next = TYPES.find(([, value]) => value === select.value)?.[1] ?? null;
    convert(kind, next);
    kind = next;
    draw();
  });
  dialog.find('#list-add').addEventListener('click', () => {
    const row = addRow(null);
    draw();
    focus(row);
    row.element.scrollIntoView({ block: 'nearest' });
  });

  list.items.forEach((item) => addRow(item));
  draw();
  before = latex();
  focus(rows[0]);
}
