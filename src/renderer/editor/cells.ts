// AKTeX — cells from text: pasted from Excel, or read from a CSV file. Pure text functions: no DOM, no editor.

const COMMA_THOUSANDS = /^[+-]?\d{1,3}(?:(?:,\d{3})+\.\d+|(?:,\d{3}){2,})$/; // 1,234.5 or 1,234,567
const POINT_THOUSANDS = /^[+-]?\d{1,3}(?:(?:\.\d{3})+,\d+|(?:\.\d{3}){2,})$/; // 1.234,5 or 1.234.567
const ONE_COMMA = /^[+-]?[1-9]\d{0,2},\d{3}$/; // 1,234 can be either
const ONE_POINT = /^[+-]?[1-9]\d{0,2}\.\d{3}$/;

/** A number as people and Excel write it: 0.5, 0,5, 1 234,5 or 1,234.5. Null for an empty cell, NaN for text. */
export function readNumber(cell: string): number | null {
  if (cell === '') return null;
  const plain = cell.replace(/^\u2212/, '-').replace(/(\d)\s(?=\d{3}(?!\d))/g, '$1');
  if (COMMA_THOUSANDS.test(plain)) return Number(plain.replace(/,/g, ''));
  if (POINT_THOUSANDS.test(plain)) return Number(plain.replace(/\./g, '').replace(',', '.'));
  return Number(plain.replace(',', '.'));
}

/**
 * How to read the numbers of one table. 1,234 alone is 1.234, but next to 1,234.5 it is a thousand.
 * `doubtful` is a cell that could be meant either way.
 */
export function numberReader(cells: string[]): { read: (cell: string) => number | null; doubtful?: string } {
  const [hasCommas, hasPoints] = [COMMA_THOUSANDS, POINT_THOUSANDS].map((style) => cells.some((cell) => style.test(cell)));
  if (hasCommas !== hasPoints) {
    const [thousand, sign] = hasCommas ? [ONE_COMMA, ','] : [ONE_POINT, '.'];
    return { read: (cell) => readNumber(thousand.test(cell) ? cell.replace(sign, '') : cell) };
  }
  const withComma = cells.filter((cell) => /^[+-]?\d+,\d+$/.test(cell));
  if (withComma.length > 0) return { read: readNumber, doubtful: withComma.every((cell) => ONE_COMMA.test(cell)) ? withComma[0] : undefined };
  // 1.200 after 950, as in German. Without such a whole number, they are more likely to be decimals.
  const withPoint = cells.filter((cell) => cell.includes('.') && !isText(cell));
  const isLikely = withPoint.every((cell) => ONE_POINT.test(cell)) && cells.some((cell) => /^[+-]?\d{3}$/.test(cell));
  return { read: readNumber, doubtful: isLikely ? withPoint[0] : undefined };
}

export const isText = (cell: string): boolean => Number.isNaN(readNumber(cell));

/** What a spreadsheet calls a cell: B3. */
export function cellName(row: number, column: number): string {
  let letters = '';
  for (let rest = column + 1; rest > 0; rest = Math.floor((rest - 1) / 26)) letters = String.fromCharCode(65 + ((rest - 1) % 26)) + letters;
  return letters + (row + 1);
}

/** Where cells come from. Excel puts tabs between them, and a file never uses a decimal comma with spaces. */
export type Source = 'sheet' | 'file' | 'text';

/** The character between the cells. A space means any number of them. */
function findSeparator(text: string, source: Source): string {
  if (source === 'sheet') return '\t';
  const lines = text.replace(/"(?:[^"]|"")*"/g, '').split('\n').filter((line) => line.trim()).slice(0, 30);
  const count = (separator: string): number => lines.filter((line) => line.includes(separator)).length;
  const [best] = ['\t', ';', ','].sort((a, b) => count(b) - count(a)); // the first one wins a tie
  if (count(best) === 0) {
    // Only numbers after the first word: else the spaces belong to names, as in New York.
    const areNumbers = lines.slice(1).every((line) => !line.trim().split(/\s+/).slice(1).some(isText));
    return areNumbers ? ' ' : '\t';
  }
  // 1,5 2,5: these commas are part of the numbers.
  const isDecimal = source === 'text' && best === ',' && lines.every((line) => {
    const cells = line.trim().split(/\s+/);
    return cells.length > 1 && !/,\s|\s,/.test(line) && cells.slice(1).every((cell) => !isText(cell) || !cell.includes(','));
  });
  return isDecimal ? ' ' : best;
}

/** The rows of cells in a text. Empty rows and columns at the end are left out. */
export function readCells(content: string, source: Source = 'text'): string[][] {
  const [, told, text] = /^\uFEFF?(?:sep=(.)\n)?([^]*)$/.exec(content.replace(/\r\n?/g, '\n')) ?? [];
  const separator = told ?? findSeparator(text, source);
  const isEnd = (index: number): boolean => index >= text.length || text[index] === '\n'
    || (separator === ' ' ? /\s/.test(text[index]) : text[index] === separator);
  const quote = /"((?:[^"]|"")*)"[^\S\n\t]*/y;
  const rows: string[][] = [[]];
  for (let index = 0; index <= text.length;) {
    // A quoted cell can hold separators and line breaks. Without a closing quote it is just text.
    quote.lastIndex = index;
    const match = text[index] === '"' ? quote.exec(text) : null;
    let end = match ? quote.lastIndex : index;
    let cell = match && (isEnd(end) || separator === ' ') ? match[1].replace(/""/g, '"').replace(/\s*\n\s*/g, ' ') : null;
    if (cell === null) {
      end = index;
      while (!isEnd(end)) end += 1;
      cell = text.slice(index, end);
    }
    // In a file with commas between the cells, "1,234" can only be a thousand.
    if (separator === ',' && ONE_COMMA.test(cell)) cell = cell.replace(',', '');
    const row = rows[rows.length - 1];
    if (separator !== ' ' || cell.trim()) row.push(cell.trim());
    if (separator === ' ' && match && !isEnd(end)) end -= 1; // the spaces after the quote were read already
    if (text[end] === '\n') rows.push([]);
    index = end + 1;
  }
  while (rows.length > 0 && !rows[rows.length - 1].some(Boolean)) rows.pop();
  const width = rows.reduce((most, row) => Math.max(most, row.reduce((last, cell, column) => (cell ? column + 1 : last), 0)), 0);
  return rows.map((row) => Array.from({ length: width }, (_item, column) => row[column] ?? ''));
}

/** Whether the first row holds names: words above numbers, years as in “City 2024 2025”, or an empty corner. */
export function startsWithNames(cells: string[][]): boolean {
  const [first, ...others] = cells.filter((row) => row.some(Boolean));
  if (!first || !cells[0].some(Boolean)) return false;
  const [corner, ...rest] = first;
  const names = rest.filter(Boolean);
  const hasNumbersBelow = others.some(([x]) => x) && others.every(([x]) => !isText(x));
  if (names.length === 0) return isText(corner) && hasNumbersBelow;
  if (names.every(isText)) return true;
  if (others.length === 0) return false;
  const step = Number(names[1]) - Number(names[0]);
  const areYears = names.every((name, index) => /^(?:19|20)\d\d$/.test(name) && (index === 0 || Number(name) - Number(names[index - 1]) === step));
  return corner === '' ? names.length === rest.length : isText(corner) && (hasNumbersBelow || (areYears && step !== 0 && Math.abs(step) <= 10));
}

/** Without the title that some files have above the names. */
export function withoutTitle(cells: string[][]): string[][] {
  const start = cells.findIndex((row) => row.filter(Boolean).length > 1);
  return start > 0 && startsWithNames(cells.slice(start)) ? cells.slice(start) : cells;
}

/** The text of a file, or why it has none. Excel saves CSV in the old Windows letters, and “Unicode text” in UTF-16. */
export function decodeText(bytes: Uint8Array): { text: string } | { error: string } {
  if (bytes[0] === 0x50 && bytes[1] === 0x4b) return { error: 'This is an Excel file. In Excel, save it as CSV, or copy the cells and paste them here.' };
  const start = `${bytes[0]} ${bytes[1]}`;
  if (start === '255 254' || start === '254 255') return { text: new TextDecoder(start === '255 254' ? 'utf-16le' : 'utf-16be').decode(bytes) };
  if (bytes.includes(0)) return { error: 'This is not a text file. Choose a CSV file.' };
  try {
    return { text: new TextDecoder('utf-8', { fatal: true }).decode(bytes) };
  } catch {
    return { text: new TextDecoder('windows-1252').decode(bytes) };
  }
}
