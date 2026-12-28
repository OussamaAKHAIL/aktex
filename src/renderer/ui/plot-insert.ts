// AKTeX — plot generator: functions or data, written for pgfplots and drawn while the user types.
import { cellName, isText, numberReader, readCells, readNumber, startsWithNames } from '../editor/cells';
import { changedLine, groups, inBraces, readFloat, textLatex, typedText } from '../editor/insertions';
import { FUNCTION_NAMES, SAMPLES, readFunction, samplePoints } from '../editor/plot-math';
import { Table, createDataGrid } from './data-grid';
import { createFunctionKeys } from './function-keys';
import { sanitizeLabel } from './image-insert';
import { InsertTarget, captionFields, openInsertDialog } from './insert-dialog';
import { closePanel } from './panel';
import { isPlotBoxOpen, openPlotBox } from './plot-box';
import { Chart, DASHES, Look, PLOT_COLORS, PlotKind, Series, drawPlot } from './plot-preview';

/** What was made of the input, or what is wrong and in which cell. */
type Read<T> = T | { error: string; cell?: [row: number, column: number] };

/** With twice as much, LaTeX runs out of memory. Names take it far longer than numbers. */
const MOST_VALUES = 5000;
const MOST_NAMES = 1000;

interface Data {
  /** Names in the first row, or null when it has none. */
  names: string[] | null;
  /** `position` is x as a number, or NaN for a name. */
  rows: Array<{ x: string; position: number; values: Array<number | null> }>;
  /** The most values in a row. */
  series: number;
  /** Numbers that could be meant in another way. */
  doubtful?: string;
  doubtfulX?: string;
}

function readData({ cells, hasNames }: Table): Read<Data> {
  const names = hasNames && cells[0]?.some(Boolean) ? cells[0] : null;
  const first = hasNames ? 1 : 0;
  const { read, doubtful } = numberReader(cells.slice(first).flatMap(([, ...values]) => values));
  const { read: readX, doubtful: doubtfulX } = numberReader(cells.slice(first).map(([x]) => x));
  const rows: Data['rows'] = [];
  for (let row = first; row < cells.length; row += 1) {
    const [x, ...values] = cells[row];
    const wrong = values.findIndex(isText);
    if (wrong >= 0) {
      const help = row === 0 && !/\d/.test(values[wrong]) ? ' If row 1 has the names, tick the box under the table.'
        : /\d/.test(values[wrong]) ? ' Type only the number.' : '';
      return { error: `“${values[wrong]}” in ${cellName(row, wrong + 1)} is not a number.${help}`, cell: [row, wrong + 1] };
    }
    if (!x && values.some(Boolean)) return { error: `${cellName(row, 0)} is empty. Type a number for x, or a name.`, cell: [row, 0] };
    if (x) rows.push({ x, position: readX(x) ?? NaN, values: values.map(read) });
  }
  const series = rows.reduce((most, row) => Math.max(most, row.values.length), 0);
  return { names, rows, series, doubtful, doubtfulX };
}

/** Whether rows of data were typed where functions belong. `x 2` is a function; `1 2` or `Mon 2` is not. */
function misplacedData(text: string): boolean {
  const cells = readCells(text);
  const hasNames = startsWithNames(cells);
  const data = readData({ cells, hasNames });
  return !('error' in data) && data.rows.length > 1 && data.rows.every(({ values }) => values.some((value) => value !== null))
    && (hasNames || data.rows.every(({ x }) => !isText(x) || 'error' in readFunction(x)));
}

/** What is typed in the dialog. */
interface Plot {
  kind: PlotKind;
  /** The functions, one on each line. */
  text: string;
  /** The data of the other kinds. */
  table: Table;
  /** What stands for x in `table` and is a name, also when it looks like a number. */
  xNames: string[];
  from: string;
  to: string;
  title: string;
  xLabel: string;
  yLabel: string;
  /** How the title and the names of the axes look. */
  labels: Chart['labels'];
  /** How each curve looks, by its place. */
  looks: Look[];
}

/** The plot that was typed. One that is `inDocument` already is never refused for what LaTeX makes of it. */
function readChart({ kind, text, table, xNames, from, to, title, xLabel, yLabel, labels, looks }: Plot, inDocument: boolean): Read<Chart> {
  const chart: Chart = {
    kind, series: [], domain: null, names: null, ticksAtData: false, startsAtZero: false, hasLegend: false,
    title: textLatex(title), xLabel: textLatex(xLabel), yLabel: textLatex(yLabel), labels,
  };
  if (kind === 'function') {
    const [start, end] = [readNumber(from.trim()), readNumber(to.trim())];
    if (start === null || end === null || !(start < end)) return { error: 'Choose two numbers for x, the smaller one first.' };
    chart.domain = [start, end];
    if (!inDocument && misplacedData(text)) return { error: 'This looks like data. Choose Line, Bars or Points above.' };
    // LaTeX has six digits or so, and never gets from one to the other.
    if (!inDocument && end - start < Math.max(Math.abs(start), Math.abs(end)) * 5e-5) return { error: 'Choose two numbers for x that are further apart.' };
    for (const [place, line] of text.split('\n').entries()) {
      if (!line.trim()) continue;
      const result = readFunction(line);
      if ('error' in result) return result;
      if (/a(?:sin|cos)\(\s*x\s*\)/.test(result.formula) && (start < -1 || end > 1)) return { error: 'asin(x) and acos(x) need x from -1 to 1.' };
      if (result.problem && !inDocument) return { error: result.problem };
      const points = samplePoints(line.trim(), result, start, end);
      if ('error' in points && !inDocument) return points;
      // LaTeX would read a [ at the start as options.
      const name = textLatex(looks[place]?.name ?? '').replace(/^(?=\[)/, '{}');
      chart.hasLegend ||= chart.series.length > 0 || name !== '';
      chart.series.push({ place, look: looks[place], formula: result.formula, legend: name || result.legend, points: 'error' in points ? [] : points });
    }
    if (chart.series.length === 0) return { error: 'Type at least one function, such as x^2.' };
    return chart;
  }

  const data = readData(table);
  if ('error' in data) return data;
  const { names } = data;
  const areOldNames = data.rows.every(({ x }) => xNames.includes(x));
  const withValues = data.rows.filter(({ values }) => values.some((value) => value !== null));
  // A note or a number without values says nothing about x.
  const isNamed = kind === 'bars' || areOldNames || !withValues.every(({ position }) => Number.isFinite(position));
  const rows = isNamed ? data.rows : withValues;
  const xs = rows.map(({ position }) => position);
  if (isNamed) chart.names = rows.map((row) => textLatex(row.x));
  // A few whole numbers, such as years, get no ticks in between.
  chart.ticksAtData = !isNamed && rows.length <= 10 && xs.every(Number.isInteger);
  chart.startsAtZero = kind === 'bars' && rows.every((row) => row.values.every((value) => (value ?? 0) >= 0));
  chart.series = Array.from({ length: data.series }, (_item, column): Series => ({
    place: column,
    look: looks[column],
    legend: textLatex(names?.[column + 1] ?? ''),
    points: rows.flatMap((row, index): Array<[number, number]> => {
      const y = row.values[column] ?? null;
      return y === null ? [] : [[isNamed ? index : xs[index], y]];
    }),
  }));
  if (!inDocument) {
    chart.series = chart.series.filter(({ points }) => points.length > 0);
    const numbers = chart.series.flatMap(({ points }) => points.flat());
    if (numbers.length === 0) return { error: 'Type numbers in column B. Column A is for x, or for names.' };
    const isTooNamed = isNamed && rows.length > MOST_NAMES;
    const [count, most, what] = isTooNamed ? [rows.length, MOST_NAMES, 'names'] : [numbers.length / 2, MOST_VALUES, 'values'];
    if (count > most) return { error: `These are ${count.toLocaleString('en')} ${what}, and LaTeX can plot about ${most.toLocaleString('en')}. Remove some rows.` };
    if (numbers.some((number) => Math.abs(number) > 1e300)) return { error: 'One of the numbers is too large to draw.' };
  }
  chart.xLabel ||= textLatex(names?.[0] ?? '');
  // One series gives its name to the y axis, unless that has its own.
  chart.hasLegend = (chart.series.length > 1 || chart.yLabel !== '') && chart.series.some(({ legend }) => legend);
  if (chart.series.length === 1) chart.yLabel ||= chart.series[0].legend;
  const doubtful = data.doubtful ?? (isNamed ? undefined : data.doubtfulX);
  return {
    ...chart,
    note: doubtful && `${doubtful} is read as ${readNumber(doubtful)}. If you mean thousands, type them without the ${doubtful.includes(',') ? 'comma' : 'point'}.`,
  };
}

/** What the user chose for a curve, after `\addplot`. Its marks get a darker color and no dashes, as pgfplots does it. */
function plotOptions(kind: PlotKind, look: Look = {}): string {
  const { color } = look;
  const dash = kind === 'function' || kind === 'line' ? look.dash : undefined;
  const marks = [dash && 'solid', color && `fill=${color}!80!black`].filter(Boolean).join(', ');
  const options = [
    { function: 'no marks', points: 'only marks', line: '', bars: '' }[kind], color, dash,
    kind === 'bars' ? color && `fill=${color}!30!white` : kind !== 'function' && marks && `every mark/.append style={${marks}}`,
  ].filter(Boolean);
  return options.length > 0 ? `+[${options.join(', ')}]` : '';
}

function chartLatex({ kind, series, domain, names, ticksAtData, startsAtZero, hasLegend, title, xLabel, yLabel, labels }: Chart): string[] {
  const options: string[] = [];
  if (domain) options.push(`domain=${domain.join(':')}`, `samples=${SAMPLES}`, 'trig format plots=rad');
  if (kind === 'bars') options.push('ybar', 'enlarge x limits=0.15', ...(startsAtZero ? ['ymin=0'] : []));
  if (names) options.push(`xtick={${names.map((_name, index) => index).join(',')}}`, `xticklabels={${names.map((name) => `{${name}}`).join(',')}}`);
  else if (!domain) options.push('x tick label style={/pgf/number format/1000 sep=}'); // 2026, not 2,026
  if (ticksAtData) options.push('xtick=data');
  // With one name, pgfplots takes its braces away and would cut it at a comma. Another comma after it helps.
  const end = series.length === 1 ? ',' : '';
  if (hasLegend) options.push(`legend entries={${series.map(({ legend }) => `{${legend}}`).join(',')}${end}}`, 'legend pos=outer north east');
  if (xLabel) options.push(`xlabel={${xLabel}}`);
  if (yLabel) options.push(`ylabel={${yLabel}}`);
  if (title) options.push(`title={${title}}`);
  if (title && labels.title.color) options.push(`title style={${labels.title.color}}`);
  if (xLabel && labels.x.color) options.push(`xlabel style={${labels.x.color}}`);
  if (yLabel && labels.y.color) options.push(`ylabel style={${labels.y.color}}`);
  const plots = series.map(({ look, formula, points }) => (formula !== undefined
    ? `\\addplot${plotOptions(kind, look)} {${formula}};`
    : `\\addplot${plotOptions(kind, look)} coordinates {${points.map((point) => `(${point.join(',')})`).join(' ')}};`));
  return [
    '\\begin{tikzpicture}',
    '  \\begin{axis}[',
    '    grid=major,',
    ...options.map((option) => `    ${option},`),
    '  ]',
    ...plots.map((plot) => `    ${plot}`),
    '  \\end{axis}',
    '\\end{tikzpicture}',
  ];
}

/** The lines of data behind the points of each series: x, then a value or null per series. */
function rowsOf(series: Array<Array<{ x: string; y: string }>>, names: string[] | null): Array<[string, ...Array<string | null>]> {
  const rows: Array<[string, ...Array<string | null>]> = names ? names.map((_name, index) => [String(index)]) : [];
  series.forEach((points, column) => {
    let next = 0; // the points of a series stay in order, and one x can come back
    for (const { x, y } of points) {
      let row = rows.findIndex((candidate, index) => index >= next && candidate[0] === x);
      if (row < 0) {
        row = next;
        rows.splice(row, 0, [x]);
      }
      rows[row][column + 1] = y;
      next = row + 1;
    }
  });
  return rows.map(([x, ...values]) => [names?.[Number(x)] ?? x, ...series.map((_points, column) => values[column] ?? null)]);
}

/** The plot that `chartLatex` made this from, or null when it did not. */
function readPlot(latex: string): Plot | null {
  const axis = /\\begin\{axis\}\[\n([^]*?)\n\s*\]\n([^]*?)\n\s*\\end\{axis\}/.exec(latex);
  if (!axis) return null;
  const options = new Map(axis[1].split('\n').map((line): [string, string] => {
    const [, name, value] = /^([^=]*)=?([^]*)$/.exec(line.trim().replace(/,$/, '')) ?? [];
    return [name ?? '', value ?? ''];
  }));
  const text = (name: string): string => typedText(inBraces(options.get(name) ?? '') ?? '');
  const list = (name: string): string[] | null => (options.has(name) ? groups(inBraces(options.get(name) ?? '') ?? '') : null);
  const plots = axis[2].split('\n').map((line) => line.trim()).filter(Boolean);
  const colorOf = (name: string): Look => ({ color: Object.keys(PLOT_COLORS).find((color) => options.get(name) === `{${color}}`) });
  const labels = {
    title: text('title'), xLabel: text('xlabel'), yLabel: text('ylabel'),
    labels: { title: colorOf('title style'), x: colorOf('xlabel style'), y: colorOf('ylabel style') },
  };
  const looks = plots.map((plot): Look => {
    const chosen = /^\\addplot\+\[(.*?)\] (?:coordinates )?\{/.exec(plot)?.[1].split(', ') ?? [];
    return { color: chosen.find((option) => option in PLOT_COLORS), dash: chosen.find((option) => option in DASHES) };
  });
  const table: Table = { cells: [], hasNames: false };

  const [from, to] = (options.get('domain') ?? '').split(':');
  if (to !== undefined) {
    const formulas = plots.map((plot) => /^\\addplot\+\[no marks.*?\] \{(.*)\};$/.exec(plot)?.[1] ?? '');
    list('legend entries')?.forEach((entry, index, { length }) => {
      const result = readFunction(formulas[index] ?? '');
      if (looks[index] && (length === 1 || ('legend' in result && result.legend !== entry))) looks[index].name = typedText(entry.replace(/^\{\}(?=\[)/, ''));
    });
    return { kind: 'function', text: formulas.join('\n'), table, xNames: [], from, to, ...labels, looks };
  }
  const series = plots.map((plot) => [...plot.matchAll(/\(([^(),]+),([^(),]+)\)/g)].map(([, x, y]) => ({ x, y })));
  const names = list('xticklabels')?.map(typedText) ?? null;
  const legend = list('legend entries')?.map(typedText);
  const lines = rowsOf(series, names).map((row) => row.map((cell) => cell ?? ''));
  const isBars = options.has('ybar');
  // The names go back in the first row, where another series can get one too.
  const [corner, ...others] = [labels.xLabel, ...(legend ?? (series.length === 1 ? [labels.yLabel] : []))];
  const hasNames = Boolean(corner) || others.some(Boolean);
  return {
    kind: isBars ? 'bars' : plots[0]?.includes('only marks') ? 'points' : 'line',
    text: '',
    table: { cells: [...(hasNames ? [[corner, ...others]] : []), ...lines], hasNames },
    xNames: isBars ? [] : names ?? [],
    from: '-5',
    to: '5',
    ...labels,
    looks,
    xLabel: '',
    yLabel: series.length === 1 && !legend ? '' : labels.yLabel,
  };
}

/** Draws the plot in `latex`, a tikzpicture, for the visual mode. False when it is not one that AKTeX made. */
export function showPlot(latex: string, paper: HTMLElement): boolean {
  const plot = readPlot(latex);
  const chart = plot && readChart(plot, true);
  if (!chart || 'error' in chart || changedLine(latex, chartLatex(chart).join('\n')) !== null) return false;
  drawPlot(paper, chart);
  paper.querySelectorAll<HTMLElement>('.missing').forEach((label) => { label.hidden = true; }); // “Add a title” is for the dialog
  return true;
}

/** The kinds in the dialog: a small picture, and data that shows what to type. */
const KINDS: Record<PlotKind, { name: string; picture: string; example: string }> = {
  function: { name: 'Curve', picture: '<path d="M10 9c6 34 16 34 23 12S50 6 56 14"/>', example: 'x^2\n2x + 1' },
  line: { name: 'Line', picture: '<path d="M12 28l13-9 13 5 15-15"/><path class="dots" d="M12 28h0M25 19h0M38 24h0M53 9h0"/>', example: 'Year Sales Costs\n2023 10 8\n2024 14 9\n2025 12 11\n2026 18 13' },
  bars: { name: 'Bars', picture: '<path class="filled" d="M14 34V20h9v14zM29 34V9h9v25zM44 34V15h9v19z"/>', example: 'Fruit Sold\nApples 10\nPears 6\nPlums 8' },
  points: { name: 'Points', picture: '<path class="dots" d="M14 28h0M21 22h0M27 27h0M33 17h0M40 20h0M46 11h0M53 13h0"/>', example: 'Hours Score\n1 52\n2 58\n3 57\n4 66\n5 71\n6 70' },
};

/** While someone types, a function is wrong most of the time: say so only when they pause. */
const PAUSE = 500;

export function openPlotGenerator(target: InsertTarget): void {
  let placement = '[H]'; // exactly here: LaTeX moves one with [ht]
  /** What the pencil opened. */
  let opened: Plot | null = null;
  const cards = Object.entries(KINDS).map(([kind, { name, picture }]) => `
          <label class="style-card">
            <input type="radio" name="plot-kind" value="${kind}" ${kind === 'function' ? 'checked' : ''} />
            <span class="plot-picture" aria-hidden="true"><svg viewBox="0 0 64 40"><path class="axes" d="M6 4v30h53"/>${picture}</svg></span>
            ${name}
          </label>`);
  const dialog = openInsertDialog({
    ...target,
    id: 'plot-generator',
    name: 'Plot',
    isWide: true,
    isEmpty: () => !isPlotBoxOpen() && isTextExample() && grid.isExample()
      && ![...Object.values(labels), ...looks.function, ...looks.table].some((look) => look && Object.values(look).some(Boolean))
      && Array.from(find('.dialog-body').querySelectorAll<HTMLInputElement>('input[type="text"]')).every((input) => input.value === input.defaultValue),
    body: `
      <div class="plot-columns">
        <div>
          <div class="style-list plot-kinds" role="radiogroup" aria-label="Kind of plot">${cards.join('')}
          </div>
          <div class="field" data-function>
            <label for="plot-text">Functions of x</label>
            <div class="function-keys" role="group" aria-label="Math"></div>
            <textarea class="formula-input plot-text" id="plot-text" spellcheck="false" aria-describedby="plot-problem"></textarea>
          </div>
          <div class="plot-data" id="plot-data" role="group" aria-label="Data" data-table></div>
          <p class="hint error" id="plot-problem" role="status"></p>
          <p class="hint" data-function>One function per line. Angles are in radians.</p>
          <p class="hint" data-table>Column A is for x or names, and each other column is one series. You can paste from Excel. Ctrl+Z takes a change back, Ctrl+↓ goes to the last row and Alt+↑ to the buttons.</p>
          <details class="hint" data-function>
            <summary>What can I type?</summary>
            2x, x^2, (x + 1)/(x - 1), e^(-x), pi, and ${FUNCTION_NAMES.join(', ')}, each with parentheses, as in sin(x).
          </details>
          <div class="field-row" data-function>
            <div class="field"><label for="plot-from">x from</label><input id="plot-from" type="text" value="-5" /></div>
            <div class="field"><label for="plot-to">x to</label><input id="plot-to" type="text" value="5" /></div>
          </div>
        </div>
        <div class="plot-side">
          <div class="plot-paper" id="plot-preview" role="group" aria-label="Preview of the plot"></div>
          <p class="hint">Click the title, a name or a curve to change its text, color or line.</p>
        </div>
      </div>
      <div class="field-row" style="margin-top:12px">
        <div class="field"><label for="plot-title">Title</label><input id="plot-title" type="text" /></div>
        <div class="field"><label for="plot-x">Name of the x axis</label><input id="plot-x" type="text" /></div>
        <div class="field"><label for="plot-y">Name of the y axis</label><input id="plot-y" type="text" /></div>
      </div>
      ${captionFields('fig:results')}`,
    build: () => {
      const plot = currentPlot();
      const inDocument = opened !== null && plot.kind === opened.kind
        && (plot.kind === 'function' ? plot.text === opened.text && plot.from === opened.from && plot.to === opened.to : !isTableChanged);
      const chart = readChart(plot, inDocument);
      if ('error' in chart) return chart;
      const caption = value('#insert-caption').trim();
      const label = sanitizeLabel(value('#insert-label'));
      return { latex: [
        `\\begin{figure}${placement}`,
        '  \\centering',
        ...chartLatex(chart).map((line) => `  ${line}`),
        ...(caption ? [`  \\caption{${textLatex(caption)}}`] : []),
        ...(label ? [`  \\label{${label}}`] : []),
        '\\end{figure}',
      ].join('\n') };
    },
  });
  if (!dialog) return;
  const { find } = dialog;
  const text = find<HTMLTextAreaElement>('#plot-text');
  const problem = find('#plot-problem');
  const paper = find('#plot-preview');
  const pictures = find('.plot-kinds');
  const value = (selector: string): string => find<HTMLInputElement>(selector).value;
  const currentKind = (): PlotKind => value('[name="plot-kind"]:checked') as PlotKind;
  const currentPlot = (): Plot => ({
    kind: currentKind(), text: text.value, table: grid.read(), xNames: opened?.xNames ?? [],
    from: value('#plot-from'), to: value('#plot-to'), title: value('#plot-title'), xLabel: value('#plot-x'), yLabel: value('#plot-y'),
    labels, looks: looksNow(),
  });

  const labels: Chart['labels'] = { title: {}, x: {}, y: {} };
  const looks: Record<'function' | 'table', Look[]> = { function: [], table: [] };
  const looksNow = (): Look[] => looks[currentKind() === 'function' ? 'function' : 'table'];
  /** The curves as they are typed. */
  const curves = (): string[] => {
    if (currentKind() === 'function') return text.value.split('\n');
    const { cells } = grid.read();
    return cells[0].slice(1).map((_cell, column) => cells.map((row) => row[column + 1]).join('\n'));
  };
  let curvesBefore: string[] = [];
  /** The looks of curves that are gone, by what was typed, in case Ctrl+Z brings them back. */
  const gone = new Map<string, Look>();
  /** A look stays with its curve when curves are added, removed, moved or changed. */
  const followCurves = (): void => {
    const before = curvesBefore;
    const now = curves();
    const looksBefore = looksNow().slice();
    const isCleared = !now.some((curve) => curve.trim());
    // Where each curve was: in the same place, else in another one, else it is a curve that was changed.
    const from = now.map((curve, index) => (!isCleared && before[index] === curve ? index : -1));
    const taken = new Set(from);
    const returned: Array<Look | undefined> = [];
    const findRest = (isIt: (old: string, curve: string) => boolean): void => now.forEach((curve, index) => {
      if (isCleared || from[index] >= 0 || returned[index]) return;
      from[index] = before.findIndex((old, place) => !taken.has(place) && isIt(old, curve));
      taken.add(from[index]);
    });
    findRest((old, curve) => old === curve);
    const canReturn = now.length > before.length || !before.some((curve) => curve.trim());
    if (canReturn) now.forEach((curve, index) => { if (from[index] < 0) returned[index] = gone.get(curve); });
    findRest(() => true);
    looksBefore.forEach((look, index) => { if (look && !taken.has(index) && before[index]?.trim()) gone.set(before[index], look); });
    looksNow().splice(0, Infinity, ...now.map((_curve, index) => returned[index] ?? looksBefore[from[index]] ?? {}));
    curvesBefore = now;
  };

  const say = (message: string, isNote = false): void => {
    problem.textContent = message;
    problem.classList.toggle('error', !isNote);
  };
  const grid = createDataGrid(find('#plot-data'), say);
  let isTableChanged = false;
  const isTextExample = (): boolean => !text.value.trim() || text.value === KINDS.function.example;
  createFunctionKeys(find('.function-keys'), text, isTextExample);

  let waiting = 0;
  let drawing = 0;
  let drawTime = 0;
  let drawn: Chart | null = null;
  /** Draws what is typed. While it is wrong, the last good drawing stays. */
  const showPreview = (): void => {
    const start = performance.now();
    window.clearTimeout(drawing);
    const chart = readChart(currentPlot(), false);
    const error = 'error' in chart ? chart.error : '';
    window.clearTimeout(waiting);
    paper.classList.toggle('outdated', Boolean(error));
    paper.inert = Boolean(error); // it shows curves that may be gone
    if (!('error' in chart)) drawPlot(paper, drawn = chart);
    // An axis without a name of its own gets the one in the table.
    const { cells: [first], hasNames } = grid.read();
    const isTable = currentKind() !== 'function' && hasNames;
    find<HTMLInputElement>('#plot-x').placeholder = isTable ? first[0] : '';
    find<HTMLInputElement>('#plot-y').placeholder = isTable && drawn?.series.length === 1 ? first[drawn.series[0].place + 1] : '';
    const report = (): void => {
      say(error || ('note' in chart && chart.note) || '', !error);
      grid.mark('error' in chart ? chart.cell : undefined);
    };
    if (error && !problem.textContent) waiting = window.setTimeout(report, PAUSE);
    else report();
    drawTime = performance.now() - start;
  };
  let shown: PlotKind = 'function';
  const showKind = (): void => {
    const kind = currentKind();
    closePanel(); // the box of the kind before
    say('');
    find('[role="alert"]').textContent = '';
    if (kind !== 'function' && grid.isExample()) {
      const moved = shown === 'function' && misplacedData(text.value) ? readCells(text.value) : null;
      grid.write({ cells: readCells(KINDS[kind].example), hasNames: true }, true);
      if (moved) {
        text.value = KINDS.function.example;
        grid.load(moved);
      }
    }
    shown = kind;
    find('.plot-columns').querySelectorAll<HTMLElement>('[data-function]').forEach((part) => { part.hidden = kind !== 'function'; });
    find('.plot-columns').querySelectorAll<HTMLElement>('[data-table]').forEach((part) => { part.hidden = kind === 'function'; });
    curvesBefore = curves();
    if (!problem.textContent) showPreview(); // or the table says why it did not take the data
  };

  /** Opens the box for a part of the preview: `title`, `x`, `y`, or the place of a curve. */
  const changePart = (part: string): void => {
    const shared = {
      onLook: showPreview,
      onLeave: (): void => {
        showPreview(); // now, because a later drawing would take the focus away
        paper.querySelector<HTMLElement>(`button[data-part="${part}"], g[data-part="${part}"]`)?.focus();
      },
    };
    if (part === 'title' || part === 'x' || part === 'y') {
      const input = find<HTMLInputElement>(`#plot-${part}`);
      // What the table gives is changed there, so it can also be emptied.
      const column = input.value || !input.placeholder ? null : part === 'x' ? 0 : (drawn?.series[0].place ?? 0) + 1;
      openPlotBox(paper, {
        ...shared, title: { title: 'Title', x: 'Name of the x axis', y: 'Name of the y axis' }[part], label: 'Text', look: labels[part], hasLine: false, placeholder: '',
        text: input.value || input.placeholder,
        onText: (typed) => {
          if (column !== null) return grid.rename(column, typed);
          input.value = typed;
          input.dispatchEvent(new Event('input', { bubbles: true }));
        },
      });
      return;
    }
    const place = Number(part);
    const isFunction = currentKind() === 'function';
    const { cells: [first], hasNames } = grid.read();
    const look = looksNow()[place] ??= {};
    openPlotBox(paper, {
      ...shared, title: KINDS[currentKind()].name, look,
      label: isFunction || drawn?.hasLegend ? 'Name' : 'Name, next to the y axis', hasLine: isFunction || currentKind() === 'line',
      placeholder: isFunction ? curves()[place] : '',
      text: isFunction ? look.name ?? '' : hasNames ? first[place + 1] : '',
      onText: (typed) => {
        if (!isFunction) return grid.rename(place + 1, typed);
        look.name = typed.trim() || undefined;
        showPreview();
      },
    });
  };
  paper.addEventListener('click', (event) => {
    const part = (event.target as Element).closest<HTMLElement>('[data-part]')?.dataset.part;
    if (part) changePart(part);
  });
  // Buttons do this by themselves; a curve is a part of a drawing.
  paper.addEventListener('keydown', (event) => {
    const curve = (event.target as Element).closest<SVGElement>('g[data-part]');
    if (!curve || event.ctrlKey || (event.key !== 'Enter' && event.key !== ' ')) return;
    event.preventDefault();
    changePart(curve.dataset.part ?? '');
  });
  pictures.addEventListener('change', showKind);
  text.value = KINDS.function.example;
  grid.write({ cells: [], hasNames: true }, true);
  dialog.showOriginal((original) => {
    const plot = readPlot(original);
    if (!plot) return false;
    const float = readFloat(original);
    opened = plot;
    placement = float.placement;
    find<HTMLInputElement>(`[name="plot-kind"][value="${plot.kind}"]`).checked = true;
    if (plot.kind === 'function') text.value = plot.text;
    else grid.write(plot.table);
    Object.assign(labels, plot.labels);
    looksNow().push(...plot.looks);
    const fields = { '#plot-from': plot.from, '#plot-to': plot.to, '#plot-title': plot.title, '#plot-x': plot.xLabel, '#plot-y': plot.yLabel, '#insert-caption': float.caption, '#insert-label': float.label };
    for (const [selector, typedText] of Object.entries(fields)) find<HTMLInputElement>(selector).value = typedText;
    return true;
  });
  showKind();
  find('.dialog-body').addEventListener('input', (event) => {
    if (pictures.contains(event.target as Node)) return; // it has its own event
    find('[role="alert"]').textContent = '';
    isTableChanged ||= find('#plot-data').contains(event.target as Node);
    if ((event.target as HTMLElement).id.startsWith('insert-')) return; // the caption and label are not in the drawing
    followCurves();
    window.clearTimeout(drawing);
    paper.inert = true;
    drawing = window.setTimeout(showPreview, drawTime > 40 ? PAUSE : 0); // with a lot of data, only after a pause
  });
  // Typing replaces the example. A click puts the cursor somewhere first.
  text.addEventListener('focus', () => window.setTimeout(() => { if (isTextExample()) text.select(); }));
  if (shown === 'function') text.focus();
  else find('.data-grid input').focus();
}
