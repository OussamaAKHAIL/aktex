// AKTeX — bidirectional SyncTeX integration.

import { execFile, spawn } from 'child_process';
import * as fs from 'fs';
import * as path from 'path';
import { promisify } from 'util';

export interface SyncTexBox {
  page: number;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface SyncTexViewResult {
  page: number;
  x: number;
  y: number;
  width: number;
  height: number;
  boxes: SyncTexBox[];
}

export interface SyncTexEditResult {
  file: string;
  line: number;
  column: number;
}

/** SyncTeX treats `C:\…` poorly inside its colon-separated arguments. */
function portablePath(filePath: string): string {
  return filePath.replace(/\\/g, '/');
}

function parseViewOutput(output: string): SyncTexBox[] {
  const boxes: SyncTexBox[] = [];
  const blocks = output.split(/(?=^\s*Page:)/m);
  for (const block of blocks) {
    const pageMatch = /^\s*Page:(\d+)/m.exec(block);
    if (!pageMatch) continue;
    const values: Record<string, number> = {};
    const valueRegex = /^\s*([xyWH]):(-?[0-9.]+)/gm;
    let match: RegExpExecArray | null;
    while ((match = valueRegex.exec(block)) !== null) {
      values[match[1]] = Number(match[2]);
    }
    if (!Number.isFinite(values.x) || !Number.isFinite(values.y)) continue;
    const width = Math.abs(values.W ?? 0);
    const height = Math.abs(values.H ?? 0);
    boxes.push({
      page: Number(pageMatch[1]),
      x: Math.max(0, values.x),
      y: Math.max(0, values.y),
      width: Math.max(1, width),
      height: Math.max(1, height),
    });
  }
  return boxes;
}

function queryView(
  compilerBinDir: string,
  texFile: string,
  line: number,
  column: number,
  pdfFile: string,
): Promise<SyncTexBox[]> {
  const executable = process.platform === 'win32' ? 'synctex.exe' : 'synctex';
  const synctex = path.join(compilerBinDir, executable);

  return new Promise((resolve) => {
    let output = '';
    const proc = spawn(synctex, [
      'view',
      '-i', `${Math.max(1, line)}:${Math.max(0, column)}:${portablePath(texFile)}`,
      '-o', path.basename(pdfFile), // its folder can have letters that SyncTeX cannot open
    ], { cwd: path.dirname(pdfFile), windowsHide: true });

    proc.stdout?.on('data', (chunk: Buffer) => { output += chunk.toString(); });
    proc.stderr?.on('data', () => { /* SyncTeX warnings are not fatal */ });
    proc.on('error', () => resolve([]));
    proc.on('close', () => resolve(parseViewOutput(output)));
  });
}

function readLines(source: string): string[] {
  return source.split(/\r?\n/);
}

/**
 * Editor → PDF for a selection.
 *
 * SyncTeX returns the enclosing box of a source line. To highlight the part of
 * the line that is actually selected, we map the selected code-point range onto
 * that box proportionally. This is an approximation (LaTeX commands have no
 * 1:1 visual width) but it makes selections visibly precise rather than always
 * highlighting the entire line.
 */
export async function viewRangeInPdf(
  compilerBinDir: string,
  texFile: string,
  startLine: number,
  startCh: number,
  endLine: number,
  endCh: number,
  pdfFile?: string,
): Promise<SyncTexViewResult | null> {
  const targetPdf = pdfFile && fs.existsSync(pdfFile) ? pdfFile : texFile.replace(/\.tex$/i, '.pdf');
  if (!fs.existsSync(targetPdf)) return null;

  let source = '';
  try {
    source = await fs.promises.readFile(texFile, 'utf8');
  } catch {
    // The compiler can still resolve the line box even if we cannot read the
    // source for proportional columns.
  }
  const lines = source ? readLines(source) : [];

  let fromLine = Math.max(1, Math.min(startLine, endLine));
  let toLine = Math.max(fromLine, Math.max(startLine, endLine));
  if (toLine - fromLine > 60) toLine = fromLine + 60;

  const boxes: SyncTexBox[] = [];
  for (let line = fromLine; line <= toLine; line += 1) {
    const lineBoxes = await queryView(compilerBinDir, texFile, line, 1, targetPdf);
    if (lineBoxes.length === 0) continue;

    const text = lines[line - 1] ?? '';
    const length = Math.max(1, text.length);
    const fromChOnLine = line === startLine ? Math.max(0, Math.min(length, startCh)) : 0;
    const toChOnLine = line === endLine ? Math.max(0, Math.min(length, endCh)) : length;

    // SyncTeX can return several enclosing boxes; the first record is the most
    // accurate one. Using later records produces highlights that spill off the
    // page, so only the first box per source line is used.
    const box = lineBoxes[0];
    const startFraction = fromChOnLine / length;
    const endFraction = toChOnLine / length;
    if (endFraction <= startFraction) {
      boxes.push(box);
    } else {
      boxes.push({
        page: box.page,
        x: box.x + box.width * startFraction,
        y: box.y,
        width: Math.max(2, box.width * (endFraction - startFraction)),
        height: box.height,
      });
    }
  }

  // If the selected lines produced no typeset output (comments, preamble, …)
  // fall back to querying the exact cursor points.
  if (boxes.length === 0) {
    const direct = await queryView(compilerBinDir, texFile, startLine, Math.max(1, startCh + 1), targetPdf);
    boxes.push(...direct.slice(0, 4));
  }

  if (boxes.length === 0) return null;

  const first = boxes[0];
  return {
    page: first.page,
    x: first.x,
    y: first.y,
    width: first.width,
    height: first.height,
    boxes,
  };
}

/** Single-point forward sync (kept for the smoke test and external callers). */
export async function viewInPdf(
  compilerBinDir: string,
  texFile: string,
  line: number,
  col: number,
  pdfFile?: string,
): Promise<SyncTexViewResult | null> {
  const targetPdf = pdfFile && fs.existsSync(pdfFile) ? pdfFile : texFile.replace(/\.tex$/i, '.pdf');
  if (!fs.existsSync(targetPdf)) return null;
  const boxes = await queryView(compilerBinDir, texFile, line, col, targetPdf);
  if (boxes.length === 0) return null;
  const first = boxes[0];
  return { ...first, boxes };
}

interface CodePage {
  read: (bytes: Buffer) => string;
  letters: Set<string>;
}
let codePage: Promise<CodePage> | null = null;

/** The code page of Windows, in which TeX Live writes file names. */
async function findCodePage(): Promise<CodePage> {
  const { stdout } = await promisify(execFile)('reg', ['query', 'HKLM\\SYSTEM\\CurrentControlSet\\Control\\Nls\\CodePage', '/v', 'ACP'], { windowsHide: true })
    .catch(() => ({ stdout: '' }));
  const page = /(\d+)\s*$/.exec(stdout)?.[1] ?? '1252';
  const decoder = new TextDecoder({ 932: 'shift_jis', 936: 'gbk', 950: 'big5', 65001: 'utf-8' }[page] ?? `windows-${page}`);
  // Every pair of bytes: some code pages need two for a letter.
  const pairs = Buffer.from(Array.from({ length: 0x8000 }, (_item, index) => [0x80 + (index >> 8), index & 0xff]).flat());
  return { read: (bytes) => decoder.decode(bytes), letters: new Set(decoder.decode(pairs)) };
}

/** Whether TeX Live can write the file name `real` as `written`. */
function isWrittenAs(real: string, written: string, { letters }: CodePage): boolean {
  return real.length === written.length && real.split('').every((letter, index) =>
    letter.toLowerCase() === written[index].toLowerCase()
    // A letter that the code page does not have becomes “?”, and some a similar letter: Ω an O.
    || (letter > '~' && !letters.has(letter) && (written[index] === '?' || /[^\p{L}]|\p{Script=Latin}|\p{Script=Greek}/u.test(letter))));
}

/** The files that a path written by TeX Live can stand for. */
async function filesWritten(folder: string, [name, ...rest]: string[], page: CodePage): Promise<string[]> {
  if (name === undefined) return [folder];
  const names = (await fs.promises.readdir(folder).catch((): string[] => [])).filter((real) => isWrittenAs(real, name, page));
  if (names.length === 0 && fs.existsSync(path.join(folder, name))) names.push(name);
  return (await Promise.all(names.map((real) => filesWritten(path.join(folder, real), rest, page)))).flat();
}

/** The file in the answer of SyncTeX, or null when that is not certain. */
async function readFileName(written: Buffer, pdfFile: string): Promise<string | null> {
  const name = written.toString('utf8').trim();
  if (!name) return null;
  const folder = path.dirname(pdfFile);
  // The log starts with the name of the program that made the PDF. MiKTeX writes UTF-8.
  const log = await fs.promises.readFile(pdfFile.replace(/\.pdf$/i, '.log'), 'latin1').catch(() => '');
  if (/^.*MiKTeX/.test(log)) return path.resolve(folder, name);
  const page = await (codePage ??= findCodePage());
  const file = path.resolve(folder, name.includes('\ufffd') ? page.read(written).trim() : name);
  const { root } = path.parse(file);
  const files = await filesWritten(root, file.slice(root.length).split(path.sep), page);
  // Two files can have the same written name. Opening the wrong one would be worse than none.
  return files.length === 1 ? files[0] : null;
}

// PDF → Editor: given a click position in PDF, return source file + line
export async function editFromPdf(
  compilerBinDir: string,
  pdfFile: string,
  page: number,
  x: number,
  y: number,
): Promise<SyncTexEditResult | null> {
  const executable = process.platform === 'win32' ? 'synctex.exe' : 'synctex';
  const synctex = path.join(compilerBinDir, executable);

  return new Promise((resolve) => {
    const chunks: Buffer[] = [];
    const proc = spawn(synctex, [
      'edit',
      '-o', `${page}:${Math.round(x)}:${Math.round(y)}:${path.basename(pdfFile)}`,
    ], { cwd: path.dirname(pdfFile), windowsHide: true });

    proc.stdout?.on('data', (chunk: Buffer) => { chunks.push(chunk); });
    proc.stderr?.on('data', () => { /* ignore */ });
    proc.on('error', () => resolve(null));
    proc.on('close', async () => {
      // Parse: "Input:<n>:<filepath>" or "Input:<filepath>", "Line:<n>", "Column:<n>"
      const output = Buffer.concat(chunks).toString('latin1');
      const written = /Input:(?:\d+:)?([^\r\n]+)/i.exec(output)?.[1] ?? '';
      const file = await readFileName(Buffer.from(written, 'latin1'), pdfFile).catch(() => null);
      const line = parseInt(/Line:(\d+)/i.exec(output)?.[1] ?? '0', 10);
      const column = parseInt(/Column:(-?\d+)/i.exec(output)?.[1] ?? '0', 10);
      resolve(file && line > 0 ? { file, line, column: Math.max(0, column) } : null);
    });
  });
}
