// AKTeX — draws the pictures, tables and plots of the visual mode, with their captions.
import { ACCENTS } from './signs';
import { ROOM } from './tables';
import type { VisualTools } from './visual';
import { Item, VisualPart, findVisualParts } from './visual-parts';

function add(parent: HTMLElement, tag: string, name = ''): HTMLElement {
  const element = parent.appendChild(document.createElement(tag));
  if (name) element.className = name;
  return element;
}

/** What LaTeX writes in its own way, in this order. */
const CHARACTERS: Array<[RegExp, string]> = [
  [new RegExp(String.raw`\\(?:\\\*?${ROOM}|newline(?![a-zA-Z]))\s*`, 'g'), '\n'], [/---/g, '—'], [/--/g, '–'], [/``/g, '“'], [/''/g, '”'], [/(?<!\\)`/g, '‘'], [/(?<!\\)'/g, '’'],
  [/(?<!\\)~|\\ /g, '\u00a0'], [/\\,/g, '\u2009'], [/\\l?dots(?![a-zA-Z])(?:\{\})?/g, '…'],
  [/\\(?:(?:centering|raggedright|raggedleft|arraybackslash|noindent|small|footnotesize)(?![a-zA-Z])|label\s*\{[^{}]*\})\s*/g, ''],
];

/** The words of LaTeX as they are printed. A command that is not known stays as it is written. */
function plainWords(latex: string): string {
  const text = CHARACTERS.reduce(
    (shown, [written, sign]) => shown.replace(written, sign),
    // \'e and \c{c} are é and ç.
    latex.replace(/\s+/g, ' ').replace(/\\(?:(['`^"~])\s*\{?|([rvc])\s*\{)([a-zA-Z])\}?/g, (written, sign: string | undefined, name: string | undefined, letter: string) => {
      const [mark] = Object.entries(ACCENTS).find(([, command]) => command === (sign ?? name)) ?? [];
      return mark ? (letter + mark).normalize('NFC') : written;
    }),
  );
  return (/\\[a-zA-Z]/.test(text) ? text : text.replace(/(?<!\\)[{}]/g, '')).replace(/\\([&%#_{}$])/g, '$1');
}

/** Text with its styles and formulas. */
function addText(parent: HTMLElement, latex: string, tools: VisualTools): void {
  const words = (from: number, to: number): void => plainWords(latex.slice(from, to)).split('\n').forEach((line, index) => {
    if (index > 0) add(parent, 'br');
    parent.append(line);
  });
  let done = 0;
  const parts: VisualPart[] = findVisualParts(latex).sort((left, right) => left.from - right.from);
  for (const part of parts) {
    if (part.from < done || part.kind === 'block') continue; // inside the one before
    words(done, part.from);
    if (part.kind === 'text') addText(add(parent, 'span', `cm-visual-${part.look}`), latex.slice(part.textFrom, part.textTo), tools);
    else {
      const html = tools.drawMath(part.latex, part.display);
      const formula = add(parent, 'span');
      if (html === null) formula.textContent = latex.slice(part.from, part.to);
      else formula.innerHTML = html; // made by KaTeX, which escapes what it does not know
    }
    done = part.to;
  }
  words(done, latex.length);
}

function drawTable(parent: HTMLElement, { grid, rowHeight }: Extract<Item, { kind: 'table' }>, tools: VisualTools): void {
  const table = add(parent, 'table') as HTMLTableElement;
  table.style.width = grid.width;
  table.style.setProperty('--row-height', String(rowHeight));
  if (grid.shares) {
    table.style.tableLayout = 'fixed';
    const columns = add(table, 'colgroup');
    for (const share of grid.shares) add(columns, 'col').style.width = `${share}%`;
  }
  for (const cells of grid.rows) {
    const row = table.insertRow();
    for (const { latex, side, columns, rows, lines } of cells) {
      const cell = row.insertCell();
      cell.colSpan = columns;
      cell.rowSpan = rows;
      cell.style.textAlign = side;
      cell.className = Object.entries(lines).filter(([, isThere]) => isThere).map(([place]) => `line-${place}`).join(' ');
      addText(cell, latex, tools);
    }
  }
}

/** `refuse` shows the LaTeX instead, and `measure` has to be called when something got its size later. */
export function drawItems(parent: HTMLElement, items: Item[], tools: VisualTools, measure: () => void, refuse: () => void): void {
  let line = add(parent, 'span', 'cm-visual-row');
  for (const item of items) {
    if (item.kind === 'break' || item.kind === 'caption') {
      if (item.kind === 'caption') addText(add(parent, 'span', 'cm-visual-caption'), item.latex, tools);
      line = add(parent, 'span', 'cm-visual-row');
    } else if (item.kind === 'box') {
      const box = add(line, 'span', 'cm-visual-box');
      box.style.width = item.width;
      drawItems(box, item.items, tools, measure, refuse);
    } else if (item.kind === 'table') drawTable(line, item, tools);
    else if (item.kind === 'plot') {
      const paper = add(line, 'span', 'plot-paper');
      paper.inert = true; // a click puts the cursor here, and opens nothing
      if (!tools.drawPlot(item.latex, paper)) { window.setTimeout(refuse); return; }
      new ResizeObserver((_entries, observer) => { observer.disconnect(); measure(); }).observe(paper);
      void document.fonts.ready.then(measure);
    } else {
      const image = add(line, 'img') as HTMLImageElement;
      image.alt = item.path;
      image.style.width = item.width;
      image.style.height = item.height;
      void tools.loadPicture(item.path, item.page).then(({ address, density }) => {
        image.onload = () => {
          URL.revokeObjectURL(address);
          if (!item.width && !item.height) image.style.width = `${(image.naturalWidth / density) * item.scale}px`;
          measure();
        };
        image.onerror = () => { URL.revokeObjectURL(address); refuse(); };
        image.src = address;
      }, refuse);
    }
  }
}
