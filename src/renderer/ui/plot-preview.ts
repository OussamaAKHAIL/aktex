// AKTeX — draws a plot as pgfplots will, without LaTeX: same size, limits, ticks, colors and marks.
import { typedText } from '../editor/insertions';
import { renderText } from './formula';
import { COLORS } from './text-style';
import { escapeHtml } from './toast';

export type PlotKind = 'function' | 'line' | 'bars' | 'points';

/** What the user chose. Without a color or line style, pgfplots' own. */
export interface Look {
  /** A name in PLOT_COLORS. */
  color?: string;
  /** A name in DASHES. */
  dash?: string;
  /** Instead of the function, in the legend. */
  name?: string;
}

/** LaTeX mixes cyan, magenta, yellow and olive for print, and a PDF shows them differently. White is no color on paper. */
export const PLOT_COLORS = Object.fromEntries(Object.entries(COLORS).filter(([name]) => !['cyan', 'magenta', 'yellow', 'olive', 'white'].includes(name)));

/** The line styles, by their LaTeX name, and as SVG draws them. */
export const DASHES: Record<string, string> = { solid: '', dashed: '4 4', dotted: '1 3' };

export interface Series {
  /** Which line of the functions, or which column after x. */
  place: number;
  look?: Look;
  /** LaTeX of its name, or empty. */
  legend: string;
  /** For pgfplots, when it is a function. `points` then holds the samples. */
  formula?: string;
  points: Array<[x: number, y: number]>;
}

/** A plot, before it becomes LaTeX or a preview. Both are made from this, so they show the same. */
export interface Chart {
  kind: PlotKind;
  series: Series[];
  domain: [from: number, to: number] | null;
  /** LaTeX of the names under the x axis, for x = 0, 1, 2 … Null when x is a number. */
  names: string[] | null;
  /** Ticks only at the x values of the first series. */
  ticksAtData: boolean;
  startsAtZero: boolean;
  hasLegend: boolean;
  /** LaTeX, or empty. */
  title: string;
  xLabel: string;
  yLabel: string;
  labels: Record<'title' | 'x' | 'y', Look>;
  /** Something to tell the user that is not an error. */
  note?: string;
}

interface Axis {
  low: number;
  high: number;
  ticks: number[];
  /** The power of ten that LaTeX writes once, next to the axis. */
  exponent: number;
}

/** The inside of the axes, in points: pgfplots' default. */
const WIDTH = 195;
const HEIGHT = 162;
const BAR = 10;
const BAR_GAP = 2;
const TICK = 4.3;

// pgfplots' own colors, in its order. They are on white paper in every style of AKTeX.
const BROWN = '#734d26';
const LINES: Array<{ color: string; fill: string; mark: string; dashed?: boolean }> = [
  { color: '#0000ff', fill: '#0000cc', mark: 'circle' }, { color: '#ff0000', fill: '#cc0000', mark: 'square' },
  { color: BROWN, fill: '#996633', mark: 'crossed' }, { color: '#000000', fill: 'none', mark: 'star' },
  { color: '#0000ff', fill: '#0000cc', mark: 'diamond' }, { color: '#ff0000', fill: '#cc0000', mark: 'circle', dashed: true },
  { color: BROWN, fill: '#996633', mark: 'square', dashed: true }, { color: '#000000', fill: '#808080', mark: 'crossed', dashed: true },
  { color: '#0000ff', fill: 'none', mark: 'star', dashed: true }, { color: '#ff0000', fill: '#cc0000', mark: 'diamond', dashed: true },
];
const BARS: Array<{ color: string; fill: string }> = [
  { color: '#0000ff', fill: '#b3b3ff' }, { color: '#ff0000', fill: '#ffb3b3' }, { color: BROWN, fill: '#ecd9c6' },
  { color: '#000000', fill: '#808080' }, { color: '#660066', fill: '#800080' }, { color: '#00ff00', fill: '#00cc00' },
];
const MARKS: Record<string, string> = {
  circle: '<circle r="2"/>',
  square: '<path d="M-2-2h4v4h-4z"/>',
  crossed: '<circle r="2"/><path d="M-1.4-1.4l2.8 2.8M-1.4 1.4l2.8-2.8"/>',
  star: '<path d="M0 0V-2M0 0l1.9-.6M0 0l1.2 1.6M0 0l-1.2 1.6M0 0l-1.9-.6"/>',
  diamond: '<path d="M0-2l1.5 2-1.5 2-1.5-2z"/>',
};

const exponentOf = (value: number): number => (value === 0 ? 0 : Math.floor(Math.log10(Math.abs(value)) + 1e-9));

/** The nearest of 1, 2, 5 and 10, times a power of ten. */
function niceStep(distance: number): number {
  const power = 10 ** exponentOf(distance);
  const size = distance / power + 1e-6; // a tie goes up
  return power * (size < 1.5 ? 1 : size < 3.5 ? 2 : size < 7.5 ? 5 : 10);
}

/** Limits a bit outside the values, and ticks about 35 points apart. */
function axisOf(values: number[], length: number, room: number, startsAtZero = false): Axis {
  let low = startsAtZero ? 0 : values.reduce((least, value) => Math.min(least, value), Infinity);
  let high = values.reduce((most, value) => Math.max(most, value), -Infinity);
  let start = low; // the first tick is at most one step below it
  if (high - low <= Math.abs(high) * 1e-9) {
    const around = Math.abs(high) * 0.2 || 1;
    [low, high] = [low - around, high + around];
  } else {
    const extra = (high - low) * room;
    high += extra;
    if (!startsAtZero) low -= extra;
    start = low;
  }

  let step = 1;
  let first = 0;
  // With fewer than two ticks, pgfplots tries a smaller step.
  for (let count = Math.max(4, Math.floor(length / 35) + 1); count < 20; count += 1) {
    step = niceStep((high - low) / (count - 1));
    first = Math.trunc(start / step + Math.sign(start) * 1e-6);
    if (high >= (first + 1) * step) break;
  }
  if (!(step > 0 && Number.isFinite(step))) return { low, high, ticks: [], exponent: 0 }; // too small or large to count in
  const ticks: number[] = [];
  // A tick that is hardly outside still counts, such as 6 when the axis ends at 5.9998.
  for (let index = Math.max(first - 1, Math.ceil(low / step - 0.001)); index <= high / step + 0.001; index += 1) ticks.push(index * step);
  const exponent = exponentOf(Math.max(Math.abs(low), Math.abs(high)));
  return { low, high, ticks, exponent: exponent > 3 || exponent < -1 ? exponent : 0 };
}

function numberText(value: number, hasCommas: boolean): string {
  const [whole, decimals] = Math.abs(value).toFixed(2).replace(/\.?0+$/, '').split('.');
  const digits = (hasCommas ? whole.replace(/\B(?=(\d{3})+$)/g, ',') : whole) + (decimals ? `.${decimals}` : '');
  return (value < 0 && digits !== '0' ? '−' : '') + digits;
}

const powerText = (exponent: number): string => `·10<sup>${numberText(exponent, false)}</sup>`;

function tickText(value: number, axis: Axis, hasCommas: boolean): string {
  const scaled = value / 10 ** axis.exponent;
  const exponent = exponentOf(scaled);
  if (exponent >= -1 && exponent <= 4) return numberText(scaled, hasCommas);
  return `${numberText(scaled / 10 ** exponent, false)} ${powerText(exponent)}`;
}

/** LaTeX text as HTML. Plain words need no KaTeX, which is slow for many of them. What it cannot show stays as typed. */
const textHtml = (latex: string): string => (/^[\p{L}\d .,:()-]*$/u.test(latex) ? latex : renderText(latex) ?? escapeHtml(typedText(latex)));

interface Style {
  color: string;
  fill: string;
  mark: string;
  dash: string;
}

function styleOf(kind: PlotKind, index: number, look: Look = {}): Style {
  const own = kind === 'bars' ? { ...BARS[index % BARS.length], mark: '' } : LINES[index % LINES.length];
  const dash = look.dash ? DASHES[look.dash] : 'dashed' in own && own.dashed ? '3 2' : '';
  if (!look.color) return { ...own, dash };
  const color = PLOT_COLORS[look.color];
  return { color, fill: `color-mix(in srgb, ${color} ${kind === 'bars' ? '30%, white' : '80%, black'})`, mark: own.mark, dash };
}

const markAt = ({ color, fill, mark }: Style, x: number, y: number): string =>
  `<g transform="translate(${x.toFixed(2)} ${y.toFixed(2)})" stroke="${color}" fill="${fill}">${MARKS[mark]}</g>`;

const lineStyle = ({ color, dash }: Style): string => `fill="none" stroke="${color}"${dash && ` stroke-dasharray="${dash}"`}`;

/** The title or the name of an axis, to click on. Without one, it says what can be added. */
function labelHtml(part: 'title' | 'x' | 'y', latex: string, { color }: Look): string {
  const what = part === 'title' ? 'title' : `name of the ${part} axis`; // a screen reader does not see formulas
  const name = latex ? `Change the ${what}, ${escapeHtml(typedText(latex))}` : `Add a ${what}`;
  const start = `<button type="button" data-part="${part}" aria-label="${name}" class="plot-part plot-${part}-label`;
  if (!latex) return `${start} missing"><span>${part === 'title' ? 'Add a title' : 'Add a name'}</span></button>`;
  return `${start}"${color ? ` style="color:${PLOT_COLORS[color]}"` : ''}><span>${textHtml(latex)}</span></button>`;
}

/** The sample in front of a name in the legend. */
function legendSample(kind: PlotKind, style: Style): string {
  if (kind === 'bars') {
    const { color, fill } = style;
    return `<svg style="width:1em;height:1em" viewBox="0 0 10 10"><path d="M.5 10V2h3v8zM6.5 10V4h3v6z" stroke="${color}" fill="${fill}"/></svg>`;
  }
  if (kind === 'points') return `<svg style="width:.6em;height:1em" viewBox="0 0 6 10">${markAt(style, 3, 5)}</svg>`;
  return `<svg style="width:1.8em;height:1em" viewBox="0 0 18 10"><path d="M0 5h18" ${lineStyle(style)}/>${kind === 'line' ? markAt(style, 9, 5) : ''}</svg>`;
}

function chartHtml(chart: Chart): string {
  const { kind, series, names } = chart;
  const points = series.flatMap((one) => one.points);
  const isBars = kind === 'bars';
  const xAxis = axisOf(points.map(([x]) => x), WIDTH, isBars ? 0.15 : 0.1);
  const yAxis = axisOf(points.map(([, y]) => y), HEIGHT, 0.1, chart.startsAtZero);
  if (names) xAxis.ticks = names.map((_name, index) => index);
  else if (chart.ticksAtData) xAxis.ticks = [...new Set(series[0].points.map(([x]) => x))];
  const toX = (x: number): number => ((x - xAxis.low) / (xAxis.high - xAxis.low)) * WIDTH;
  const toY = (y: number): number => ((yAxis.high - y) / (yAxis.high - yAxis.low)) * HEIGHT;
  const isVisible = (tick: number): boolean => toX(tick) > -0.1 && toX(tick) < WIDTH + 0.1;
  xAxis.ticks = xAxis.ticks.filter((tick) => names ?? isVisible(tick));

  const grid = xAxis.ticks.map((x) => `M${toX(x).toFixed(2)} 0v${HEIGHT}`).join('') + yAxis.ticks.map((y) => `M0 ${toY(y).toFixed(2)}h${WIDTH}`).join('');
  const out = isBars ? -TICK : TICK; // under bars, the ticks point away from them
  const marks = xAxis.ticks.map((x) => `M${toX(x).toFixed(2)} ${HEIGHT}v${-out}M${toX(x).toFixed(2)} 0v${out}`).join('')
    + yAxis.ticks.map((y) => `M0 ${toY(y).toFixed(2)}h${TICK}M${WIDTH} ${toY(y).toFixed(2)}h${-TICK}`).join('');

  const styles = series.map((one, index) => styleOf(kind, index, one.look));
  const drawings = series.map((one, index) => {
    if (isBars) {
      const { color, fill } = styles[index];
      const shift = (index - (series.length - 1) / 2) * (BAR + BAR_GAP) - BAR / 2;
      const bars = one.points.map(([x, y]) => `M${(toX(x) + shift).toFixed(2)} ${toY(0).toFixed(2)}V${toY(y).toFixed(2)}h${BAR}V${toY(0).toFixed(2)}z`);
      return `<path d="${bars.join('')}" stroke="${color}" fill="${fill}"/>`;
    }
    const places = one.points.map(([x, y]) => [toX(x), toY(y)]);
    const dots = places.map(([x, y]) => `${x.toFixed(2)} ${y.toFixed(2)}`);
    const line = kind === 'points' || places.length === 0 ? '' : `<path d="M${dots.join('L')}" ${lineStyle(styles[index])}/>`;
    const marks = kind === 'function' ? '' : places.map(([x, y]) => markAt(styles[index], x, y)).join('');
    // A line is too thin to click on, so a wide one that nobody sees lies over it.
    return `${line}${marks}<path class="plot-hit" d="${kind === 'points' ? dots.map((dot) => `M${dot}h0`).join('') : line && `M${dots.join('L')}`}"/>`;
  }).map((drawing, index) => {
    const { look, formula, legend } = series[index];
    const name = look?.name ?? formula ?? typedText(legend);
    return `<g class="plot-curve" data-part="${series[index].place}" tabindex="0" role="button" aria-label="Change curve ${index + 1}${name && escapeHtml(`, ${name}`)}">${drawing}</g>`;
  });
  const xText = names ? names.map(textHtml) : xAxis.ticks.map((tick) => tickText(tick, xAxis, kind === 'function'));
  return `
    ${labelHtml('title', chart.title, chart.labels.title)}
    ${labelHtml('y', chart.yLabel, chart.labels.y)}
    <span class="plot-y-ticks">${yAxis.ticks.map((tick) => `<span style="top:${toY(tick) / 10}em">${tickText(tick, yAxis, true)}</span>`).join('')}</span>
    <span class="plot-y-power">${yAxis.exponent ? powerText(yAxis.exponent) : ''}</span>
    <svg class="plot-axes" viewBox="0 0 ${WIDTH} ${HEIGHT}">
      <path class="plot-grid" d="${grid}"/><path class="plot-ticks" d="${marks}"/>
      <svg width="${WIDTH}" height="${HEIGHT}">${isBars ? drawings.join('') : ''}</svg>
      <path class="plot-box" d="M0 0h${WIDTH}v${HEIGHT}H0z"/>${isBars ? '' : drawings.join('')}
    </svg>
    <span class="plot-x-ticks${isBars ? ' lower' : ''}">${xAxis.ticks.map((tick, index) => `<span style="left:${toX(tick) / 10}em"><span>${xText[index]}</span></span>`).join('')}</span>
    <span class="plot-x-power">${xAxis.exponent && !names ? powerText(xAxis.exponent) : ''}</span>
    ${labelHtml('x', chart.xLabel, chart.labels.x)}
    ${chart.hasLegend ? `<span class="plot-legend">${series.map((one, index) => `${legendSample(kind, styles[index]).replace('<svg', `<svg data-part="${one.place}"`)}<span data-part="${one.place}">${textHtml(one.legend)}</span>`).join('')}</span>` : ''}`;
}

/** Makes a wide plot smaller, so all of it shows. */
function fit(paper: HTMLElement): void {
  const figure = paper.firstElementChild as HTMLElement | null;
  if (!figure) return;
  figure.style.cssText = '';
  // A long title and long names can stick out on each side.
  const frame = figure.getBoundingClientRect();
  const size = parseFloat(getComputedStyle(figure).fontSize);
  const names = Array.from(figure.querySelectorAll('.plot-x-ticks > span > span, .plot-part:not([hidden]) > span'), (name) => name.getBoundingClientRect());
  const outside = (distance: (name: DOMRect) => number): string => `${names.reduce((most, name) => Math.max(most, distance(name)), 0) / size}em`;
  figure.style.padding = [
    outside(({ top }) => frame.top - top), outside(({ right }) => right - frame.right),
    outside(({ bottom }) => bottom - frame.bottom), outside(({ left }) => frame.left - left),
  ].join(' ');
  const { paddingLeft, paddingRight } = getComputedStyle(paper);
  const room = paper.clientWidth - parseFloat(paddingLeft) - parseFloat(paddingRight);
  if (figure.offsetWidth > room) figure.style.fontSize = `${(size * room) / figure.offsetWidth}px`;
}

/** Shows the plot on `paper`, in place of the one before. */
export function drawPlot(paper: HTMLElement, chart: Chart): void {
  const isFirst = !paper.firstElementChild;
  paper.innerHTML = `<div class="plot-figure">${chartHtml(chart)}</div>`;
  fit(paper);
  if (!isFirst) return;
  new ResizeObserver(() => fit(paper)).observe(paper);
  void document.fonts.ready.then(() => fit(paper)); // LaTeX's font is wider than what stands in for it
}
