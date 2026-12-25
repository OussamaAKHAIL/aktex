// AKTeX — table generator: a grid to fill in, written as a LaTeX tabular.
import { sanitizeLabel } from './image-insert';
import { captionFields, openInsertDialog } from './insert-dialog';

const MAX_ROWS = 100;
const MAX_COLUMNS = 20;

interface Table {
  cells: string[][];
  /** `left`, `center` or `right` for each column. */
  align: string[];
  lines: string;
  boldHeader: boolean;
  /** Null for a bare tabular, without a caption or label. */
  float: { caption: string; label: string } | null;
}

/**
 * Text as the user typed it. Formulas and LaTeX commands are kept; other
 * characters that LaTeX would misread are escaped.
 */
export function textLatex(text: string): string {
  const dollars = text.match(/(?<!\\)\$/g)?.length ?? 0;
  const parts = text
    .trim()
    .replace(/\\+$/, '') // would swallow what follows the cell
    .replace(/(?<!\\)\$/g, dollars % 2 ? '\\$$' : '$$') // a lone $ is money, not math
    .split(/((?<!\\)\$.*?(?<!\\)\$|\\\(.*?\\\))/); // odd parts are formulas
  const hasCommand = parts.some((part, index) => index % 2 === 0 && /\\[a-zA-Z]/.test(part));
  return parts.map((part, index) => {
    // Inside \begin…\end, as in a matrix, & separates columns.
    const safe = part.replace(part.includes('\\begin{') ? /(?<!\\)[%#]/g : /(?<!\\)[&%#]/g, '\\$&');
    if (index % 2) return safe;
    // The default font prints other characters for < > |. A | can also be part of a command.
    if (hasCommand) return safe.replace(/[<>]/g, '$$$&$$');
    return safe
      .replace(/(?<!\\)[_{}]/g, '\\$&')
      .replace(/(?<!\\)\^/g, '\\^{}')
      .replace(/[<>|]/g, '$$$&$$')
      .replace(/(^|\s)~/g, '$1$$\\sim$$'); // “~5” means about 5; “Fig.~1” is a fixed space
  }).join('');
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
    '\\begin{table}[ht]',
    '  \\centering',
    ...(float.caption.trim() ? [`  \\caption{${textLatex(float.caption)}}`] : []),
    ...(label ? [`  \\label{${label}}`] : []),
    ...(float.caption.trim() ? ['  \\medskip'] : []), // standard classes leave no gap below a caption
    ...tabular.map((line) => `  ${line}`),
    '\\end{table}',
  ].join('\n');
}

export function openTableGenerator(onInsert: (latex: string) => void): void {
  // Keeps what was typed when the table shrinks, in case it grows back.
  const typed: string[][] = [];
  const sides: string[] = [];
  const find = openInsertDialog({
    id: 'table-generator',
    title: 'Insert Table',
    isEmpty: () => !typed.flat().some(Boolean),
    onInsert,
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
        float: float.checked ? { caption: caption.value, label: label.value } : null,
      }) };
    },
  });
  if (!find) return;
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
  float.addEventListener('change', () => {
    caption.disabled = !float.checked;
    label.disabled = !float.checked;
  });
  drawGrid();
  grid.querySelector('input')?.focus();
}
