// AKTeX — a small table like Excel: type, paste, open a CSV file, add and remove rows and columns.
import { cellName, decodeText, readCells, readNumber, startsWithNames, withoutTitle } from '../editor/cells';
import { icon } from './icons';
import { escapeHtml } from './toast';

export interface Table {
  cells: string[][];
  /** Whether the first row holds names instead of data. */
  hasNames: boolean;
}

export interface DataGrid {
  read: () => Table;
  /** Shows other cells. As an example, the first paste replaces all of them. */
  write: (table: Table, isExample?: boolean) => void;
  /** Puts cells in place of the example, as a paste does. */
  load: (cells: string[][]) => void;
  isExample: () => boolean;
  /** Writes the name of a column in the first row, which it adds when there is none. */
  rename: (column: number, name: string) => void;
  /** Shows which cell is wrong, or that none is. */
  mark: (cell?: [row: number, column: number]) => void;
}

/** A step to undo. */
interface Step extends Table {
  example: boolean;
  isChosen: boolean;
}

/** More than this could never become a plot, and would make the window slow. */
const MOST_ROWS = 5001;
const MOST_COLUMNS = 30;
const MOST_CELLS = 20000;
/** What an empty table starts with. */
const ROWS = 5;
const COLUMNS = 2;
const UNDO_STEPS = 100;

/** Puts the table in `host`, which gets an `input` event for each change. `say` shows why something cannot be done. */
export function createDataGrid(host: HTMLElement, say: (problem: string) => void): DataGrid {
  host.innerHTML = `
    <div class="data-tools">
      <button class="btn secondary" type="button" data-do="row">${icon('plus', 12)}Row</button>
      <button class="btn secondary" type="button" data-do="column">${icon('plus', 12)}Column</button>
      <button class="btn secondary" type="button" data-do="no-row">${icon('minus', 12)}Row</button>
      <button class="btn secondary" type="button" data-do="no-column">${icon('minus', 12)}Column</button>
      <button class="btn secondary" type="button" data-do="clear" title="Empty the table">Clear</button>
      <button class="btn secondary" type="button" data-do="open" title="Fill the table from a CSV file">${icon('folder-open', 13)}Open CSV</button>
      <input type="file" accept=".csv,.tsv,.txt" hidden />
    </div>
    <div class="data-scroll"><table class="data-grid"><thead></thead><tbody></tbody></table></div>
    <div class="check-row"><label><input type="checkbox" data-names /> First row has the names</label></div>`;
  const find = <T extends Element>(selector: string): T => host.querySelector(selector) as T;
  const head = find<HTMLTableSectionElement>('thead');
  const body = find<HTMLTableSectionElement>('tbody');
  const names = find<HTMLInputElement>('[data-names]');
  const file = find<HTMLInputElement>('[type="file"]');

  let cells: string[][] = [];
  let example = false;
  /** Whether the user ticked or unticked the names. Until then AKTeX does. */
  let isChosen = false;
  /** The cell that the buttons work on. */
  let current: [row: number, column: number] = [0, 0];
  /** The column that `rename` is changing: all its letters are one step to undo. */
  let renamed = -1;
  const past: Step[] = [];
  const undone: Step[] = [];

  const button = (name: string): HTMLElement => find<HTMLElement>(`[data-do="${name}"]`);
  /** Shows which row and column the buttons work on, and says it in their names. */
  const showPlace = (): void => {
    const [row, column] = current;
    const letter = cellName(0, column).slice(0, -1);
    host.querySelectorAll('.here').forEach((mark) => mark.classList.remove('here'));
    head.rows[0].cells[column + 1].classList.add('here');
    body.rows[row].cells[0].classList.add('here');
    const titles = { row: `Add a row under row ${row + 1}`, column: `Add a column after ${letter}`, 'no-row': `Remove row ${row + 1}`, 'no-column': `Remove column ${letter}` };
    for (const [name, title] of Object.entries(titles)) {
      button(name).title = title;
      button(name).setAttribute('aria-label', title);
    }
  };

  // A row is copied before it changes, so a step to undo only has to remember which rows there were.
  const now = (): Step => ({ cells: cells.slice(), hasNames: names.checked, example, isChosen });
  const cellAt = (row: number, column: number): HTMLInputElement | null => body.rows[row]?.cells[column + 1]?.querySelector('input') ?? null;
  const placeOf = (input: Element): [number, number] => {
    const cell = input.closest('td') as HTMLTableCellElement;
    return [(cell.parentElement as HTMLTableRowElement).sectionRowIndex, cell.cellIndex - 1];
  };
  const go = (row: number, column: number): void => {
    const input = cellAt(Math.max(0, Math.min(cells.length - 1, row)), Math.max(0, Math.min(cells[0].length - 1, column)));
    input?.focus();
    input?.select();
  };

  const rowHtml = (row: number): string => {
    const inputs = cells[row].map((cell, column) => `<td><input type="text" spellcheck="false" aria-label="${cellName(row, column)}" value="${escapeHtml(cell)}" /></td>`);
    return `<tr><th scope="row">${row + 1}</th>${inputs.join('')}</tr>`;
  };
  const draw = (): void => {
    const letters = cells[0].map((_cell, column) => `<th scope="col">${cellName(0, column).slice(0, -1)}</th>`);
    head.innerHTML = `<tr><th></th>${letters.join('')}</tr>`;
    body.innerHTML = cells.map((_row, row) => rowHtml(row)).join('');
    find<HTMLElement>('.data-grid').style.setProperty('--columns', String(cells[0].length));
    current = [Math.min(current[0], cells.length - 1), Math.min(current[1], cells[0].length - 1)];
    showPlace();
  };
  /** Rows of the same length, with an empty one at the end to go on in. */
  const setCells = (next: string[][]): void => {
    const width = Math.max(COLUMNS, next[0]?.length ?? 0);
    const height = next.length + (next.at(-1)?.some(Boolean) ? 1 : 0);
    cells = Array.from({ length: Math.max(ROWS, height) }, (_item, row) => Array.from({ length: width }, (_cell, column) => next[row]?.[column] ?? ''));
  };
  /** Ticks or unticks the names, after a change that can matter for it. */
  const lookForNames = (): void => { if (!isChosen) names.checked = startsWithNames(cells); };

  const tell = (): void => { host.dispatchEvent(new Event('input', { bubbles: true })); };
  /** Before each change, so Ctrl+Z can take it back. */
  const remember = (): void => {
    past.push(now());
    if (past.length > UNDO_STEPS) past.shift();
    undone.length = 0;
    example = false;
    renamed = -1;
  };
  const undo = (from: Step[], to: Step[]): void => {
    const step = from.pop();
    if (!step) return;
    to.push(now());
    ({ cells, example, isChosen } = step);
    renamed = -1;
    names.checked = step.hasNames;
    draw();
    go(...current);
    tell();
  };

  /** Puts other cells in: from the current cell on, or in place of everything. */
  const put = (pasted: string[][], isAll: boolean): void => {
    const added = isAll ? withoutTitle(pasted) : pasted;
    const [top, left] = isAll && added[0]?.length !== 1 ? [0, 0] : current; // one column goes where the user wants it
    const height = top + added.length;
    const width = left + (added[0]?.length ?? 0);
    if (added.length === 0) return say('There is nothing in it to put in the table.');
    if (height > MOST_ROWS || height * width > MOST_CELLS) {
      return say(`That is ${added.length.toLocaleString('en')} rows. LaTeX can plot about 5,000 values, so keep fewer rows first.`);
    }
    if (width > MOST_COLUMNS) return say(`That is ${width} columns. AKTeX can plot ${MOST_COLUMNS} at most.`);
    remember();
    const old = isAll ? [] : cells;
    setCells(Array.from({ length: Math.max(old.length, height) }, (_item, row) => Array.from(
      { length: Math.max(old[0]?.length ?? 0, width) },
      (_cell, column) => (row >= top && row < height && column >= left && column < width ? added[row - top][column - left] : old[row]?.[column] ?? ''),
    )));
    if (isAll) isChosen = false;
    if (top === 0) lookForNames();
    current = [top, left];
    draw();
    tell();
  };
  const isEmpty = (): boolean => !cells.some((row) => row.some(Boolean));

  /** Each gives false when it changed nothing. */
  const actions: Record<string, () => boolean> = {
    row: () => {
      if (cells.length >= MOST_ROWS || cells.length * cells[0].length >= MOST_CELLS) {
        say('The table is full. LaTeX cannot plot more.');
        return false;
      }
      remember();
      cells.splice(current[0] + 1, 0, cells[0].map(() => ''));
      current = [current[0] + 1, current[1]];
      return true;
    },
    column: () => {
      if (cells[0].length >= MOST_COLUMNS || cells.length * cells[0].length >= MOST_CELLS) {
        say('The table is full. LaTeX cannot plot more.');
        return false;
      }
      remember();
      cells = cells.map((row) => [...row.slice(0, current[1] + 1), '', ...row.slice(current[1] + 1)]);
      current = [current[0], current[1] + 1];
      return true;
    },
    'no-row': () => {
      remember();
      cells.splice(current[0], 1);
      if (cells.length === 0) setCells([]);
      if (current[0] === 0) lookForNames();
      return true;
    },
    'no-column': () => {
      if (cells[0].length <= COLUMNS) {
        say('A plot needs two columns: one for x and one for the values.');
        return false;
      }
      remember();
      cells = cells.map((row) => row.filter((_cell, column) => column !== current[1]));
      return true;
    },
    clear: () => {
      remember();
      setCells([]);
      current = [0, 0];
      names.checked = false;
      isChosen = false;
      return true;
    },
  };
  find('.data-tools').addEventListener('click', (event) => {
    const action = (event.target as Element).closest<HTMLElement>('[data-do]')?.dataset.do;
    if (!action) return;
    if (action === 'open') return file.click();
    if (!actions[action]()) return;
    draw();
    go(...current);
    tell();
  });

  file.addEventListener('change', () => {
    const [chosen] = Array.from(file.files ?? []);
    if (!chosen) return;
    void chosen.arrayBuffer().then((bytes) => {
      const result = decodeText(new Uint8Array(bytes));
      if ('error' in result) say(result.error);
      else {
        current = [0, 0];
        put(readCells(result.text, 'file'), true);
      }
      go(...current);
    }, () => say(`${chosen.name} could not be read. Is it open in Excel?`));
    file.value = ''; // so the same file can be opened again
  });

  names.addEventListener('change', () => {
    names.checked = !names.checked; // as it was, to remember it
    remember();
    names.checked = !names.checked;
    isChosen = true;
    // Numbers are no names: they get an empty row above them, to type the names in.
    if (names.checked && cells[0].slice(1).some((cell) => cell && !Number.isNaN(readNumber(cell)))) cells.unshift(cells[0].map(() => ''));
    else if (!names.checked && !cells[0].some(Boolean) && cells.length > 1) cells.shift();
    draw();
    tell();
  });

  // As in Excel, the first click takes the whole cell and the second one puts the cursor in it.
  body.addEventListener('mousedown', (event) => {
    const input = (event.target as Element).closest('input');
    if (!input || input === document.activeElement) return;
    event.preventDefault();
    input.focus();
  });
  body.addEventListener('focusin', (event) => {
    current = placeOf(event.target as Element);
    showPlace();
    (event.target as HTMLInputElement).select();
    (event.target as HTMLInputElement).dataset.old = 'true'; // the next key starts a new step to undo
  });
  body.addEventListener('input', (event) => {
    const input = event.target as HTMLInputElement;
    const [row, column] = placeOf(input);
    if (input.dataset.old) remember();
    delete input.dataset.old;
    cells[row] = cells[row].slice();
    cells[row][column] = input.value.trim();
    if (row < 2 && !isChosen && startsWithNames(cells)) names.checked = true; // never off while someone types
    // A new empty row to go on in.
    if (row < cells.length - 1 || !input.value || cells.length >= MOST_ROWS) return;
    cells.push(cells[0].map(() => ''));
    body.insertAdjacentHTML('beforeend', rowHtml(row + 1));
  });
  body.addEventListener('paste', (event) => {
    const text = event.clipboardData?.getData('text/plain') ?? '';
    // Excel gives a table too, and then one column is one column, whatever is in it.
    const added = readCells(text, event.clipboardData?.getData('text/html').includes('<table') ? 'sheet' : 'text');
    if (!/[\t\n]/.test(text.replace(/\r?\n$/, '')) || added.length === 0) return; // into the cell itself
    event.preventDefault();
    put(added, example || isEmpty());
    go(...current);
  });
  host.addEventListener('keydown', (event) => {
    const key = event.key.toLowerCase();
    if (!event.ctrlKey || event.altKey || !['z', 'y'].includes(key)) return;
    event.preventDefault();
    if (key === 'y' || event.shiftKey) undo(undone, past);
    else undo(past, undone);
  });
  body.addEventListener('keydown', (event) => {
    const input = event.target as HTMLInputElement;
    const [row, column] = placeOf(input);
    const { key, shiftKey } = event;
    const isWhole = input.selectionStart === 0 && input.selectionEnd === input.value.length;
    const isAt = (place: number): boolean => input.selectionStart === place && input.selectionEnd === place;
    let next: [number, number] | null = null;
    if (event.altKey) {
      if (key !== 'ArrowUp') return;
      event.preventDefault();
      return button('row').focus(); // the buttons keep this cell; going back with Shift+Tab passes other ones
    }
    if (event.ctrlKey) {
      if (key === 'ArrowUp') next = [0, column];
      if (key === 'ArrowDown') next = [cells.length - 1, column];
    } else if (key === 'Enter') next = [row + (shiftKey ? -1 : 1), column];
    else if (shiftKey) next = null;
    else if (key === 'ArrowUp') next = [row - 1, column];
    else if (key === 'ArrowDown') next = [row + 1, column];
    else if (key === 'ArrowLeft' && (isWhole || isAt(0))) next = [row, column - 1];
    else if (key === 'ArrowRight' && (isWhole || isAt(input.value.length))) next = [row, column + 1];
    if (!next) return;
    event.preventDefault();
    go(...next);
  });

  return {
    read: () => now(),
    write: (table, isExample = false) => {
      setCells(table.cells);
      names.checked = table.hasNames;
      isChosen = false;
      past.length = 0;
      undone.length = 0;
      renamed = -1;
      example = isExample;
      current = [0, 0];
      draw();
    },
    load: (added) => {
      current = [0, 0];
      put(added, true);
    },
    isExample: () => example,
    rename: (column, name) => {
      if (renamed !== column) remember();
      renamed = column;
      if (!names.checked) {
        cells.unshift(cells[0].map(() => ''));
        names.checked = true;
        isChosen = true;
        draw();
      }
      cells[0] = cells[0].slice();
      cells[0][column] = name.trim();
      (cellAt(0, column) as HTMLInputElement).value = name.trim();
      tell();
    },
    mark: (cell) => {
      body.querySelector('[aria-invalid]')?.removeAttribute('aria-invalid');
      if (cell) cellAt(...cell)?.setAttribute('aria-invalid', 'true');
    },
  };
}
