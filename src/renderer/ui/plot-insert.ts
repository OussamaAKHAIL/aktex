// AKTeX — plot generator: functions or data, written for pgfplots.
import { sanitizeLabel } from './image-insert';
import { captionFields, openInsertDialog } from './insert-dialog';
import { textLatex } from './table-insert';

type Result<T> = T | { error: string };

const CONSTANTS = ['x', 'e', 'pi'];
const FUNCTIONS = ['sin', 'cos', 'tan', 'asin', 'acos', 'atan', 'sinh', 'cosh', 'tanh', 'exp', 'ln', 'log10', 'log2',
  'sqrt', 'abs', 'min', 'max', 'mod', 'floor', 'ceil', 'round', 'sign'];
const WITH_COMMA = ['min', 'max', 'mod'];

/** One typed function: as pgfplots calculates it, and as it looks in the legend. */
function readFunction(typed: string): Result<{ formula: string; legend: string }> {
  const refuse = (why: string): { error: string } => ({ error: `“${typed.trim()}”: ${why}` });
  let text = typed.trim().toLowerCase().replace(/^(?:y|f\(x\))\s*=\s*/, '');
  // 0,5 as in French, unless the comma could also separate two values.
  if (!/min|max|mod/.test(text)) text = text.replace(/(\d),(\d)/g, '$1.$2');
  else if (/\d,\d/.test(text)) return refuse('next to min, max or mod, write 0.5 with a point and put a space after other commas.');

  if (/\^\s*-/.test(text)) return refuse('put a negative power in parentheses, as in e^(-x).');
  if (/\^\s*(?:[\w.]+|\([^()]*\))\s*\^/.test(text)) return refuse('use parentheses to show which power comes first.');
  const strange = text.match(/[^a-z\d\s+\-*/^().,]/u);
  if (strange) return refuse(`AKTeX cannot use “${strange[0]}” here.`);
  // pgfplots needs every multiplication written out: 2x, 3(x+1), (x+1)(x-1), x sin(x).
  const formula = text
    .replace(/(?<![a-z]\d*)(\d)\s*(?=[a-z(])(?!e[+-]?\d)/g, '$1*')
    .replace(/\)\s*(?=[a-z\d(])/g, ')*')
    .replace(/\b(x|pi|e)(?:\s+(?=[a-z\d(])|(?=\())/g, '$1*');
  for (const [name] of formula.replace(/\d+(?:\.\d+)?e[+-]?\d+/g, '0').matchAll(/[a-z][a-z\d]*(?!\w)(?:\s*\()?/g)) {
    const word = name.replace(/\W+$/, '');
    if (CONSTANTS.includes(word)) continue;
    if (!FUNCTIONS.includes(word)) return refuse(`AKTeX does not know “${word}”. It knows ${FUNCTIONS.join(', ')}.`);
    if (!name.endsWith('(')) return refuse(`write ${word}(x), with parentheses.`);
  }
  const open: string[] = []; // the function before each open parenthesis
  for (let index = 0; index < formula.length; index += 1) {
    if (formula[index] === '(') open.push(/[a-z]\w*(?=\s*$)/.exec(formula.slice(0, index))?.[0] ?? '');
    if (formula[index] === ')' && open.pop() === undefined) return refuse('the parentheses do not match.');
    if (formula[index] === ',' && !WITH_COMMA.includes(open.at(-1) ?? '')) return refuse('put each function on its own line.');
  }
  if (open.length > 0) return refuse('the parentheses do not match.');
  if (/[+\-*/^,(]\s*(?:[*/^,)]|$)|^\s*[*/^,]/.test(formula)) return refuse('something is missing next to a sign.');

  const legend = formula
    .replace(/\^\s*([a-z]+\d*\([^()]*\)|[\w.]+)/g, '^{$1}')
    .replace(/\^\s*\(([^()]*)\)/g, '^{$1}')
    .replace(/[a-z]+\d*(?=\s*\()/g, '\\mathrm{$&}')
    .replace(/(?<![a-z])pi(?![a-z])/g, '\\pi ')
    .replace(/\s*\*\s*(?=\d)/g, ' \\cdot ')
    .replace(/\s*\*\s*/g, '\\,');
  return { formula, legend: `$${legend}$` };
}

interface Data {
  /** Names in the first line, or null when it already holds numbers. */
  names: string[] | null;
  rows: Array<{ x: string; values: Array<number | null> }>;
}

/** A number as typed, with a decimal comma or point. Null for an empty cell, NaN for text. */
function readNumber(cell: string): number | null {
  return cell === '' ? null : Number(cell.replace(',', '.'));
}

function readData(text: string): Result<Data> {
  const split = (line: string): string[] => {
    if (/[\t;]/.test(line)) return line.split(/[\t;]/).map((cell) => cell.trim());
    const cells = line.trim().split(/\s*,\s+|\s+,\s*|\s+/);
    return cells.length > 1 ? cells : line.split(',').map((cell) => cell.trim());
  };
  const lines = text.split(/\r?\n/).map((line, index) => ({ cells: split(line), number: index + 1 })).filter(({ cells }) => cells.some(Boolean));
  const isName = (cell: string): boolean => Number.isNaN(readNumber(cell));
  const names = lines.length > 0 && lines[0].cells.length > 1 && lines[0].cells.slice(1).every(isName) ? lines[0].cells : null;
  const rows: Data['rows'] = [];
  for (const { cells: [x, ...cells], number } of names ? lines.slice(1) : lines) {
    const wrong = cells.find(isName);
    if (wrong !== undefined) return { error: `Line ${number}: “${wrong}” is not a number.` };
    if (x === '' || cells.length === 0) return { error: `Line ${number} needs a name or number, then at least one value.` };
    rows.push({ x, values: cells.map(readNumber) });
  }
  if (rows.length === 0) return { error: 'Type at least one line of data.' };
  const columns = Math.max(...rows.map((row) => row.values.length)) + 1;
  if (names && names.length !== columns) {
    return { error: `The first line has ${names.length} names for ${columns} columns. If a name has spaces, put ; between the columns.` };
  }
  return { names, rows };
}

interface Plot {
  kind: string;
  text: string;
  from: string;
  to: string;
  xLabel: string;
  yLabel: string;
}

function plotLatex({ kind, text, from, to, xLabel, yLabel }: Plot): Result<{ lines: string[] }> {
  const options: string[] = [];
  const plots: string[] = [];
  let legend: string[] = [];
  let names: string[] | null = null;

  if (kind === 'function') {
    const [start, end] = [readNumber(from.trim()), readNumber(to.trim())];
    if (start === null || end === null || !(start < end)) return { error: 'Choose two numbers for x, the smaller one first.' };
    for (const line of text.split('\n').filter((typed) => typed.trim())) {
      const result = readFunction(line);
      if ('error' in result) return result;
      if (/a(?:sin|cos)\(\s*x\s*\)/.test(result.formula) && (start < -1 || end > 1)) return { error: 'asin(x) and acos(x) need x from -1 to 1.' };
      plots.push(`\\addplot+[no marks] {${result.formula}};`);
      legend.push(result.legend);
    }
    if (plots.length === 0) return { error: 'Type at least one function, such as x^2.' };
    // An even number of samples steps over 0, where 1/x has no value.
    options.push(`domain=${start}:${end}`, 'samples=200', 'trig format plots=rad');
  } else {
    const data = readData(text);
    if ('error' in data) return data;
    names = data.names;
    const values = data.rows.flatMap((row) => row.values);
    const isNamed = kind === 'bars' || data.rows.some((row) => !Number.isFinite(readNumber(row.x)));
    if (kind === 'bars') options.push('ybar', 'enlarge x limits=0.15', ...(values.every((value) => (value ?? 0) >= 0) ? ['ymin=0'] : []));
    if (isNamed) {
      options.push(`xtick={${data.rows.map((_row, index) => index).join(',')}}`);
      options.push(`xticklabels={${data.rows.map((row) => `{${textLatex(row.x)}}`).join(',')}}`);
    } else {
      options.push('x tick label style={/pgf/number format/1000 sep=}'); // 2026, not 2,026
      // A few whole numbers, such as years, get no ticks in between.
      if (data.rows.length <= 10 && data.rows.every((row) => Number.isInteger(readNumber(row.x)))) options.push('xtick=data');
    }
    for (let series = 0; series < Math.max(...data.rows.map((row) => row.values.length)); series += 1) {
      const points = data.rows.flatMap((row, index) => {
        const y = row.values[series] ?? null;
        return y === null ? [] : [`(${isNamed ? index : readNumber(row.x)},${y})`];
      });
      plots.push(`\\addplot${kind === 'points' ? '+[only marks]' : ''} coordinates {${points.join(' ')}};`);
      legend.push(textLatex(names?.[series + 1] ?? ''));
    }
    if (!names) legend = [];
  }
  if (legend.length > 1) options.push(`legend entries={${legend.map((name) => `{${name}}`).join(',')}}`, 'legend pos=outer north east');
  const x = xLabel.trim() || names?.[0];
  const y = yLabel.trim() || (plots.length === 1 ? names?.[1] : '');
  if (x) options.push(`xlabel={${textLatex(x)}}`);
  if (y) options.push(`ylabel={${textLatex(y)}}`);
  return { lines: [
    '\\begin{tikzpicture}',
    '  \\begin{axis}[',
    '    grid=major,',
    ...options.map((option) => `    ${option},`),
    '  ]',
    ...plots.map((plot) => `    ${plot}`),
    '  \\end{axis}',
    '\\end{tikzpicture}',
  ] };
}

const HINTS: Record<string, { label: string; hint: string; example: string }> = {
  function: { label: 'Functions of x', hint: 'One function per line. Angles are in radians.', example: 'x^2\n2x + 1\nsin(x)' },
  data: { label: 'Data', hint: 'One line per point: x, then one value per series. You can paste from Excel. Names in the first line become the axis label and legend.', example: 'Year Sales Costs\n2024 10 8\n2025 14 9' },
};

export function openPlotGenerator(onInsert: (latex: string) => void): void {
  const find = openInsertDialog({
    id: 'plot-generator',
    title: 'Insert Plot',
    isEmpty: () => !text.value.trim(),
    onInsert,
    body: `
      <div class="field-row">
        <div class="field">
          <label for="plot-kind">Kind</label>
          <select id="plot-kind">
            <option value="function">Functions</option>
            <option value="line">Line</option>
            <option value="points">Points</option>
            <option value="bars">Bars</option>
          </select>
        </div>
        <div class="field" data-domain><label for="plot-from">x from</label><input id="plot-from" type="text" value="-5" /></div>
        <div class="field" data-domain><label for="plot-to">x to</label><input id="plot-to" type="text" value="5" /></div>
      </div>
      <div class="field">
        <label for="plot-text"></label>
        <textarea class="formula-input plot-text" id="plot-text" spellcheck="false"></textarea>
        <p class="hint" id="plot-hint"></p>
      </div>
      <div class="field-row" style="margin-top:12px">
        <div class="field"><label for="plot-x">Name of the x axis</label><input id="plot-x" type="text" /></div>
        <div class="field"><label for="plot-y">Name of the y axis</label><input id="plot-y" type="text" /></div>
      </div>
      ${captionFields('fig:results')}`,
    build: () => {
      const value = (selector: string): string => find?.<HTMLInputElement>(selector).value ?? '';
      const plot = plotLatex({
        kind: kind.value, text: text.value, from: value('#plot-from'), to: value('#plot-to'), xLabel: value('#plot-x'), yLabel: value('#plot-y'),
      });
      if ('error' in plot) return plot;
      const caption = value('#insert-caption').trim();
      const label = sanitizeLabel(value('#insert-label'));
      return { latex: [
        '\\begin{figure}[ht]',
        '  \\centering',
        ...plot.lines.map((line) => `  ${line}`),
        ...(caption ? [`  \\caption{${textLatex(caption)}}`] : []),
        ...(label ? [`  \\label{${label}}`] : []),
        '\\end{figure}',
      ].join('\n') };
    },
  });
  if (!find) return;
  const kind = find<HTMLSelectElement>('#plot-kind');
  const text = find<HTMLTextAreaElement>('#plot-text');
  const showKind = (): void => {
    const isFunction = kind.value === 'function';
    const { label, hint, example } = HINTS[isFunction ? 'function' : 'data'];
    find('label[for="plot-text"]').textContent = label;
    find('#plot-hint').textContent = hint;
    text.placeholder = example;
    for (const id of ['#plot-from', '#plot-to']) find<HTMLInputElement>(id).disabled = !isFunction;
  };
  kind.addEventListener('change', showKind);
  showKind();
  text.focus();
}
