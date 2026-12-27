// AKTeX — table generator: a grid to fill in, written as a LaTeX tabular.
import { inBraces, readFloat, textLatex, typedText } from '../editor/insertions';
import { sanitizeLabel } from './image-insert';
import { InsertTarget, captionFields, openInsertDialog } from './insert-dialog';

const MAX_ROWS = 100;
const MAX_COLUMNS = 20;

interface Table {
  cells: string[][];
  /** `left`, `center` or `right` for each column. */
  align: string[];
  lines: string;
  boldHeader: boolean;
  /** Null for a bare tabular, without a caption or label. */
  float: { placement: string; caption: string; label: string } | null;
}

function tableLatex({ cells, align, lines, boldHeader, float }: Table): string {
  const bar = lines === 'all' ? '|' : '';
  const rule = lines === 'none' ? '' : ' \\hline';
  const rows = cells.map((row, index) => {
    const values = row.map(textLatex).map((value) => boldHeader && index === 0 && value ? `\\textbf{${value}}` : value);
    // After a `\\`, LaTeX would read a leading [ or * as an option.
    return `  ${values.join(' & ').replace(/^(?=[[*])/, '{}')} \\\\${rule}`;
  });
  const tabular = [
    `\\begin{tabular}{${bar}${align.map((side) => side[0] + bar).join('')}}`,
    ...(rule ? [' ' + rule] : []),
    ...rows,
    '\\end{tabular}',
  ];
  if (!float) return tabular.join('\n');
  const label = sanitizeLabel(float.label);
  return [
    `\\begin{table}${float.placement}`,
    '  \\centering',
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
  const tabular = /\\begin\{tabular\}\{([|lcr]+)\}\n([^]*?)\n\s*\\end\{tabular\}/.exec(latex);
  if (!tabular) return null;
  const [, columns, body] = tabular;
  const align = [...columns.replace(/\|/g, '')].map((side) => ({ l: 'left', c: 'center' })[side] ?? 'right');
  const rows = body.split('\n').map((line) => line.trim()).filter((line) => line && line !== '\\hline')
    .map((line) => splitCells(line.replace(/\s*\\\\(?:\s*\\hline)?$/, '').replace(/^\{\}(?=[[*])/, '')));
  if (rows.length === 0 || rows.length > MAX_ROWS || align.length > MAX_COLUMNS) return null;
  const boldHeader = rows[0].every((cell) => !cell || inBraces(cell, '\\textbf') !== null);
  if (boldHeader) rows[0] = rows[0].map((cell) => inBraces(cell, '\\textbf') ?? '');
  return {
    cells: rows.map((row) => row.map(typedText)),
    align,
    lines: columns.includes('|') ? 'all' : body.includes('\\hline') ? 'rows' : 'none',
    boldHeader,
    float: latex.startsWith('\\begin{table}') ? readFloat(latex) : null,
  };
}

export function openTableGenerator(target: InsertTarget): void {
  // Keeps what was typed when the table shrinks, in case it grows back.
  const typed: string[][] = [];
  const sides: string[] = [];
  let placement = '[ht]';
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
        <div class="table-scroll"><table class="table-grid"></table></div>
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
        float: float.checked ? { placement, caption: caption.value, label: label.value } : null,
      }) };
    },
  });
  if (!dialog) return;
  const { find } = dialog;
  const rowsInput = find<HTMLInputElement>('#table-rows');
  const columnsInput = find<HTMLInputElement>('#table-columns');
  const lines = find<HTMLSelectElement>('#table-lines');
  const bold = find<HTMLInputElement>('#table-bold');
  const float = find<HTMLInputElement>('#table-float');
  const caption = find<HTMLInputElement>('#insert-caption');
  const label = find<HTMLInputElement>('#insert-label');
  const grid = find<HTMLTableElement>('.table-grid');

  const size = (input: HTMLInputElement): number =>
    Math.max(1, Math.min(Number(input.max), Math.trunc(Number(input.value)) || 1));

  const drawGrid = (): void => {
    grid.replaceChildren();
    const columns = size(columnsInput);
    const top = grid.insertRow();
    for (let column = 0; column < columns; column += 1) {
      const side = document.createElement('select');
      side.setAttribute('aria-label', `Alignment of column ${column + 1}`);
      side.append(new Option('Left', 'left'), new Option('Center', 'center'), new Option('Right', 'right'));
      side.value = sides[column] ?? 'left';
      side.addEventListener('change', () => {
        sides[column] = side.value;
        grid.querySelectorAll<HTMLInputElement>(`[data-column="${column}"]`).forEach((cell) => { cell.style.textAlign = side.value; });
      });
      top.insertCell().append(side);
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
  };

  for (const input of [rowsInput, columnsInput]) {
    input.addEventListener('input', drawGrid);
    input.addEventListener('change', () => { input.value = String(size(input)); });
  }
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
