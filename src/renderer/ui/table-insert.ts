// AKTeX — table generator: a grid to fill in, written as a LaTeX tabular.
import { TABLE_LINE, inBraces, readFloat, textLatex, typedText } from '../editor/insertions';
import { sanitizeLabel } from './image-insert';
import { InsertTarget, captionFields, openInsertDialog } from './insert-dialog';
import { installSplitter } from './layout';

const MAX_ROWS = 100;
const MAX_COLUMNS = 20;
/** The narrowest a column can be dragged, in pixels of the grid. */
const MIN_COLUMN = 40;
/** How a column with a width of its own is aligned: its text can take several lines. */
const SIDES: Record<string, string> = { left: '\\raggedright', center: '\\centering', right: '\\raggedleft' };

interface Table {
  cells: string[][];
  /** `left`, `center` or `right` for each column. */
  align: string[];
  lines: string;
  boldHeader: boolean;
  /** The part of the page it fills, such as 1 or 0.75. Null when it is as wide as its text. */
  width: number | null;
  /** How wide each column is next to the others. Not used without a width. */
  shares: number[];
  /** `\arraystretch`: 1 is the row height of LaTeX itself. */
  rowHeight: string;
  /** Null for a bare tabular, without a caption or label. */
  float: { placement: string; caption: string; label: string } | null;
  /** For a bare one with a width: whether it starts a line of its own. Not so inside a block that the user wrote. */
  ownLine: boolean;
}

/** Shares that add up to the number of columns, or tabularx would miss the width. */
function evenShares(shares: number[]): number[] {
  const round = (share: number): number => Math.round(share * 100) / 100;
  const sum = (items: number[]): number => items.reduce((total, share) => total + share, 0);
  const others = shares.slice(0, -1).map((share) => round((share * shares.length) / sum(shares)));
  return [...others, round(shares.length - sum(others))];
}

/** The `\begin` of the table, with its columns. */
function tableStart({ align, width, shares }: Table, bar: string): string[] {
  if (width === null) return [`\\begin{tabular}{${bar}${align.map((side) => side[0] + bar).join('')}}`];
  const columns = evenShares(shares).map((share, column) => {
    const size = share === 1 ? '' : `\\hsize=${share}\\hsize\\linewidth=\\hsize`;
    return `  ${bar && '| '}>{${size}${SIDES[align[column]]}\\arraybackslash}X${bar && column === align.length - 1 ? ' |' : ''}`;
  });
  return [`\\begin{tabularx}{${width === 1 ? '' : width}\\linewidth}{`, ...columns, '}'];
}

function tableLatex(table: Table): string {
  const { cells, lines, boldHeader, width, rowHeight, float, ownLine } = table;
  const bar = lines === 'all' ? '|' : '';
  const rule = lines === 'none' ? '' : ' \\hline';
  const rows = cells.map((row, index) => {
    const values = row.map(textLatex).map((value) => boldHeader && index === 0 && value ? `\\textbf{${value}}` : value);
    // After a `\\`, LaTeX would read a leading [ or * as an option.
    return `  ${values.join(' & ').replace(/^(?=[[*])/, '{}')} \\\\${rule}`;
  });
  const tabular = [
    ...tableStart(table, bar),
    ...(rule ? [' ' + rule] : []),
    ...rows,
    `\\end{tabular${width === null ? '' : 'x'}}`,
  ];
  const stretch = rowHeight === '1' ? '' : `\\renewcommand{\\arraystretch}{${rowHeight}}`;
  if (!float) {
    // In the middle of a paragraph, a table as wide as the page would stick out.
    const { before, after } = width !== null && ownLine ? TABLE_LINE : { before: '', after: '' };
    const bare = before + tabular.join('\n') + after;
    return stretch ? `{${stretch}%\n${bare}}` : bare; // the braces keep other tables as they are
  }
  const label = sanitizeLabel(float.label);
  return [
    `\\begin{table}${float.placement}`,
    '  \\centering',
    ...(stretch ? [`  ${stretch}`] : []),
    ...(float.caption.trim() ? [`  \\caption{${textLatex(float.caption)}}`] : []),
    ...(label ? [`  \\label{${label}}`] : []),
    ...(float.caption.trim() ? ['  \\medskip'] : []), // standard classes leave no gap below a caption
    ...tabular.map((line) => `  ${line}`),
    '\\end{table}',
  ].join('\n');
}

/** Splits a row at each & that separates columns, so not in \& or a matrix. */
function splitCells(row: string): string[] {
  const cells: string[] = [];
  let [depth, start] = [0, 0];
  for (const { 0: found, index } of row.matchAll(/\\begin\{|\\end\{|\\.|&/g)) {
    if (found === '\\begin{') depth += 1;
    if (found === '\\end{') depth -= 1;
    if (found === '&' && depth === 0) {
      cells.push(row.slice(start, index));
      start = index + 1;
    }
  }
  return [...cells, row.slice(start)].map((cell) => cell.trim());
}

/** The table that `tableLatex` made this from, or null when it did not. */
function readTable(latex: string): Table | null {
  const tabular = /\\begin\{tabular(x?)\}(?:\{([\d.]*)\\linewidth\})?\{([^]*?)\}\n([^]*?)\n\s*\\end\{tabular\1\}/.exec(latex);
  if (!tabular) return null;
  const [, isSized, width, columns, body] = tabular;
  const found = [...columns.matchAll(isSized
    ? />\{(?:\\hsize=([\d.]+)\\hsize\\linewidth=\\hsize)?(\\\w+)\\arraybackslash\}X/g
    : /()([lcr])/g)];
  const align = found.map(([, , side]) => Object.keys(SIDES).find((name) => name[0] === side || SIDES[name] === side) ?? 'left');
  const rows = body.split('\n').map((line) => line.trim()).filter((line) => line && line !== '\\hline')
    .map((line) => splitCells(line.replace(/\s*\\\\(?:\s*\\hline)?$/, '').replace(/^\{\}(?=[[*])/, '')));
  if (rows.length === 0 || rows.length > MAX_ROWS || align.length === 0 || align.length > MAX_COLUMNS) return null;
  const boldHeader = rows[0].every((cell) => !cell || inBraces(cell, '\\textbf') !== null);
  if (boldHeader) rows[0] = rows[0].map((cell) => inBraces(cell, '\\textbf') ?? '');
  return {
    cells: rows.map((row) => row.map(typedText)),
    align,
    lines: columns.includes('|') ? 'all' : body.includes('\\hline') ? 'rows' : 'none',
    boldHeader,
    width: isSized ? Number(width || 1) : null,
    shares: found.map(([, share]) => Number(share || 1)),
    rowHeight: /\\renewcommand\{\\arraystretch\}\{([\d.]+)\}/.exec(latex)?.[1] ?? '1',
    float: latex.startsWith('\\begin{table}') ? readFloat(latex) : null,
    ownLine: !isSized || latex.includes(`${TABLE_LINE.before}\\begin`),
  };
}

export function openTableGenerator(target: InsertTarget): void {
  // Keeps what was typed when the table shrinks, in case it grows back.
  const typed: string[][] = [];
  const sides: string[] = [];
  const shares: number[] = [];
  let placement = '[H]'; // exactly here: LaTeX moves one with [ht]
  let ownLine = true;
  const dialog = openInsertDialog({
    ...target,
    id: 'table-generator',
    name: 'Table',
    isEmpty: () => !typed.flat().some(Boolean),
    body: `
        <div class="field-row">
          <div class="field"><label for="table-rows">Rows</label><input id="table-rows" type="number" min="1" max="${MAX_ROWS}" value="3" /></div>
          <div class="field"><label for="table-columns">Columns</label><input id="table-columns" type="number" min="1" max="${MAX_COLUMNS}" value="3" /></div>
          <div class="field">
            <label for="table-lines">Lines</label>
            <select id="table-lines">
              <option value="all">All</option>
              <option value="rows">Between rows</option>
              <option value="none">None</option>
            </select>
          </div>
        </div>
        <div class="field-row">
          <div class="field">
            <label for="table-width">Table width</label>
            <select id="table-width">
              <option value="full">Edge to edge</option>
              <option value="part">Part of the page</option>
              <option value="text">As wide as its text</option>
            </select>
          </div>
          <div class="field"><label for="table-percent">Percent of the page</label><input id="table-percent" type="number" min="10" max="100" value="75" /></div>
          <div class="field">
            <label for="table-height">Row height</label>
            <select id="table-height">
              <option value="1">Compact</option>
              <option value="1.3" selected>Comfortable</option>
              <option value="1.6">Tall</option>
            </select>
          </div>
        </div>
        <div class="table-scroll"><table class="table-grid"></table></div>
        <p class="hint" id="table-hint">Drag the line between two columns to change their widths. Double-click it to make them equal.</p>
        <div class="check-row">
          <label><input type="checkbox" id="table-bold" checked /> First row in bold</label>
          <label><input type="checkbox" id="table-float" checked /> Center, with a caption and label</label>
        </div>
        ${captionFields('tab:results')}`,
    build: () => {
      const columns = Array.from({ length: size(columnsInput) }, (_item, column) => column);
      return { latex: tableLatex({
        cells: Array.from({ length: size(rowsInput) }, (_item, row) => columns.map((column) => typed[row]?.[column] ?? '')),
        align: columns.map((column) => sides[column] ?? 'left'),
        lines: lines.value,
        boldHeader: bold.checked,
        width: tableWidth(),
        shares: columns.map((column) => shares[column] ?? 1),
        rowHeight: rowHeight.value,
        float: float.checked ? { placement, caption: caption.value, label: label.value } : null,
        ownLine,
      }) };
    },
  });
  if (!dialog) return;
  const { find } = dialog;
  const rowsInput = find<HTMLInputElement>('#table-rows');
  const columnsInput = find<HTMLInputElement>('#table-columns');
  const lines = find<HTMLSelectElement>('#table-lines');
  const width = find<HTMLSelectElement>('#table-width');
  const percent = find<HTMLInputElement>('#table-percent');
  const rowHeight = find<HTMLSelectElement>('#table-height');
  const bold = find<HTMLInputElement>('#table-bold');
  const float = find<HTMLInputElement>('#table-float');
  const caption = find<HTMLInputElement>('#insert-caption');
  const label = find<HTMLInputElement>('#insert-label');
  const grid = find<HTMLTableElement>('.table-grid');

  const size = (input: HTMLInputElement): number =>
    Math.max(Number(input.min), Math.min(Number(input.max), Math.trunc(Number(input.value)) || 1));
  const tableWidth = (): number | null => ({ full: 1, part: size(percent) / 100 })[width.value] ?? null;

  /** Shows the table as wide as it will be, with its columns. */
  const showWidths = (): void => {
    const part = tableWidth();
    const columns = Array.from(grid.querySelectorAll('col'));
    const total = columns.reduce((sum, _column, index) => sum + shares[index], 0);
    columns.forEach((column, index) => { column.style.width = part ? `${(shares[index] / total) * 100}%` : ''; });
    grid.querySelectorAll('.column-border').forEach((border, index) => { border.setAttribute('aria-valuenow', String(Math.round((shares[index] / total) * 100))); });
    grid.classList.toggle('sized', part !== null);
    grid.style.width = `${(part ?? 1) * 100}%`;
    grid.style.minWidth = `${columns.length * MIN_COLUMN * 2}px`;
    grid.style.setProperty('--grid-height', `${grid.offsetHeight - 2}px`);
    find<HTMLElement>('#table-hint').hidden = !part || columns.length < 2;
    percent.closest<HTMLElement>('.field')?.toggleAttribute('hidden', width.value !== 'part');
  };

  /** The line after a column, to drag. What one column gains, the next one loses. */
  const columnBorder = (column: number): HTMLElement => {
    const border = document.createElement('i');
    border.className = 'column-border';
    border.tabIndex = 0;
    border.setAttribute('role', 'separator');
    border.setAttribute('aria-orientation', 'vertical');
    border.setAttribute('aria-label', `Width of column ${column + 1}`);
    const both = (): number => shares[column] + shares[column + 1];
    const pixels = (): number => grid.offsetWidth / shares.slice(0, size(columnsInput)).reduce((sum, share) => sum + share, 0);
    const setShare = (wanted: number): void => {
      // Two columns can get narrower than this together when others are added.
      const least = Math.min(MIN_COLUMN / pixels(), both() / 2);
      const share = Math.max(least, Math.min(both() - least, wanted));
      [shares[column], shares[column + 1]] = [share, both() - share];
      showWidths();
    };
    installSplitter({
      element: border,
      axis: 'x',
      get: () => shares[column] * pixels(),
      set: (value) => setShare(value / pixels()),
      min: MIN_COLUMN,
      max: () => both() * pixels() - MIN_COLUMN,
      reset: () => setShare(both() / 2),
    });
    return border;
  };

  const drawGrid = (): void => {
    grid.replaceChildren();
    const columns = size(columnsInput);
    const widths = grid.appendChild(document.createElement('colgroup'));
    const top = grid.insertRow();
    for (let column = 0; column < columns; column += 1) {
      shares[column] ??= 1;
      widths.append(document.createElement('col'));
      const side = document.createElement('select');
      side.setAttribute('aria-label', `Alignment of column ${column + 1}`);
      side.append(new Option('Left', 'left'), new Option('Center', 'center'), new Option('Right', 'right'));
      side.value = sides[column] ?? 'left';
      side.addEventListener('change', () => {
        sides[column] = side.value;
        grid.querySelectorAll<HTMLInputElement>(`[data-column="${column}"]`).forEach((cell) => { cell.style.textAlign = side.value; });
      });
      top.insertCell().append(side, ...(column < columns - 1 ? [columnBorder(column)] : []));
    }
    for (let row = 0; row < size(rowsInput); row += 1) {
      const line = grid.insertRow();
      for (let column = 0; column < columns; column += 1) {
        const cell = document.createElement('input');
        cell.type = 'text';
        cell.value = typed[row]?.[column] ?? '';
        cell.dataset.column = String(column);
        cell.style.textAlign = sides[column] ?? 'left';
        cell.setAttribute('aria-label', `Row ${row + 1}, column ${column + 1}`);
        cell.addEventListener('input', () => { (typed[row] ??= [])[column] = cell.value; });
        line.insertCell().append(cell);
      }
    }
    showWidths();
  };

  for (const input of [rowsInput, columnsInput]) {
    input.addEventListener('input', drawGrid);
  }
  for (const input of [rowsInput, columnsInput, percent]) {
    input.addEventListener('change', () => { input.value = String(size(input)); });
  }
  percent.addEventListener('input', showWidths);
  width.addEventListener('change', showWidths);
  const showFloat = (): void => {
    caption.disabled = !float.checked;
    label.disabled = !float.checked;
  };
  float.addEventListener('change', showFloat);
  dialog.showOriginal((original) => {
    const table = readTable(original);
    if (!table) return false;
    typed.push(...table.cells);
    sides.push(...table.align);
    shares.push(...table.shares);
    width.value = table.width === null ? 'text' : table.width === 1 ? 'full' : 'part';
    if (table.width && table.width < 1) percent.value = String(Math.round(table.width * 100));
    rowHeight.value = table.rowHeight;
    ownLine = table.ownLine;
    rowsInput.value = String(table.cells.length);
    columnsInput.value = String(table.align.length);
    lines.value = table.lines;
    bold.checked = table.boldHeader;
    float.checked = table.float !== null;
    if (table.float) ({ placement, caption: caption.value, label: label.value } = table.float);
    showFloat();
    return true;
  });
  drawGrid();
  grid.querySelector('input')?.focus();
}
