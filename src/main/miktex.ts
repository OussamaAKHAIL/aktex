// AKTeX — the packages of MiKTeX: which are missing, what they are for, and downloading them.
// Only downloadPackages() goes to the internet, after a click. Every other call turns MiKTeX's own downloads off.
import { ChildProcess, spawn } from 'child_process';
import * as path from 'path';

const LINKS = ['bigintcalc', 'bitset', 'gettitlestring', 'hycolor', 'infwarerr', 'intcalc', 'kvdefinekeys', 'kvoptions', 'kvsetkeys', 'ltxcmds',
  'pdfescape', 'refcount', 'rerunfilecheck', 'stringenc', 'uniquecounter'];
/** What a small MiKTeX does not have, and what in AKTeX needs it. */
const NEEDED: Array<{ use: string; packages: string[] }> = [
  { use: 'Slides, from the template', packages: ['amscls', 'beamer', 'geometry', 'translator', ...LINKS] },
  { use: 'Links', packages: LINKS },
  { use: 'Pictures and formulas in the same document', packages: ['grfext', 'infwarerr', 'kvdefinekeys', 'kvoptions', 'kvsetkeys', 'ltxcmds'] },
  { use: 'Pictures that must stay in their place', packages: ['float'] },
];

export interface MissingPackages {
  packages: string[];
  /** What gives an error without them. */
  uses: string[];
  megabytes: number;
}

export interface FoundPackage {
  /** The file that LaTeX did not find. */
  file: string;
  name: string;
  /** A few words of MiKTeX about it. */
  title: string;
}

export function isMiktex(directory: string): boolean {
  return /miktex/i.test(directory);
}

interface Answer {
  /** Null when there is no such tool, as in an old MiKTeX. */
  code: number | null;
  output: string;
}
let lastRun: Promise<unknown> = Promise.resolve();

/** Runs MiKTeX's tool for packages. One at a time: it fails when another one is running. */
function run(directory: string, args: string[], onLine?: (line: string) => void, onStart?: (child: ChildProcess) => void): Promise<Answer> {
  const answer = lastRun.then(() => new Promise<Answer>((resolve) => {
    const chunks: string[] = [];
    let rest = '';
    const child = spawn(path.join(directory, 'miktex.exe'), args, { windowsHide: true, timeout: onStart ? undefined : 60_000 }); // a list takes 2 s, a download has a Stop button
    onStart?.(child);
    for (const stream of [child.stdout, child.stderr]) {
      stream.setEncoding('utf8').on('data', (piece: string) => {
        chunks.push(piece);
        if (!onLine) return;
        const lines = (rest + piece).split(/\r?\n/);
        rest = lines.pop() ?? '';
        lines.forEach(onLine);
      });
    }
    child.on('error', () => resolve({ code: null, output: '' }));
    child.on('close', (code) => resolve({ code, output: chunks.join('') }));
  }));
  lastRun = answer;
  return answer;
}

/** One row for each package that MiKTeX knows, from its own list on this PC. Null when it cannot say. */
async function listPackages(directory: string, columns: string): Promise<string[][] | null> {
  const { code, output } = await run(directory, ['--disable-installer', 'packages', 'list', '--template', `{id}|{isInstalled}|${columns}\\n`]);
  return code === 0 ? output.split(/\r?\n/).map((line) => line.split('|')).filter((row) => row.length > 2) : null;
}

/** The packages that AKTeX's tools and templates need and that are not there. Null when all are, or with TeX Live. */
export async function findMissingPackages(directory: string): Promise<MissingPackages | null> {
  const rows = isMiktex(directory) ? await listPackages(directory, '{sizeRunFiles}') : null;
  const sizes = new Map(rows?.filter(([, isInstalled]) => isInstalled === 'false').map(([name, , size]) => [name, Number(size) || 0]));
  const isMissing = (name: string): boolean => sizes.has(name);
  const packages = [...new Set(NEEDED.flatMap((need) => need.packages))].filter(isMissing).sort();
  if (packages.length === 0) return null;
  return {
    packages,
    uses: NEEDED.filter((need) => need.packages.some(isMissing)).map(({ use }) => use),
    megabytes: packages.reduce((sum, name) => sum + (sizes.get(name) ?? 0), 0) / 1e6,
  };
}

/** The packages that have these files. Without the ones that MiKTeX does not know, and null with TeX Live. */
export async function findPackages(directory: string, files: string[]): Promise<FoundPackage[] | null> {
  const rows = isMiktex(directory) ? await listPackages(directory, '{title}|{runFiles}') : null;
  return rows && files.flatMap((file) => {
    const [found] = rows.filter((row) => `${row[row.length - 1]};`.includes(`/${file};`));
    return found ? [{ file, name: found[0], title: found[2] }] : [];
  });
}

let isDownloading = false;
let download: ChildProcess | null = null;
let isStopped = false;

/** Downloads packages and installs them. Returns why it did not work, or null. */
export async function downloadPackages(directory: string, wanted: string[], onProgress: (name: string, done: number) => void): Promise<string | null> {
  const names = wanted.filter((name) => /^\w[\w.+-]*$/.test(name)); // never an option
  if (isDownloading || names.length === 0) return 'There is nothing to download, or a download is still running.';
  isDownloading = true;
  isStopped = false;
  let count = 0;
  const { code, output } = await run(directory, ['packages', 'require', ...names], (line) => {
    const [, name] = /^Installing package (\S+?)\.\.\./.exec(line) ?? [];
    if (!name) return;
    onProgress(name, count);
    count += 1;
  }, (child) => {
    download = child;
    if (isStopped) child.kill(); // while it waited for its turn
  });
  download = null;
  isDownloading = false;
  if (code === 0) return null;
  if (isStopped) return 'Stopped. What was downloaded before stays.';
  if (code === null) return 'This MiKTeX has no tool for packages. Open MiKTeX Console from the Start menu and install them there.';
  const reason = /Sorry, but: (.*)/.exec(output)?.[1].trim() ?? '';
  return /connect|resolve|time|server|network|host|SSL|proxy/i.test(reason)
    ? `MiKTeX could not download them. Check your internet connection, then try again. MiKTeX says: ${reason}`
    : `MiKTeX could not install them.${reason ? ` It says: ${reason}.` : ''} Try again, or install them in MiKTeX Console.`;
}

export function stopDownload(): void {
  isStopped = true;
  download?.kill();
}

/** Opens the window of MiKTeX where it updates itself. */
export function openMiktexUpdates(directory: string, onError: (message: string) => void): void {
  const child = spawn(path.join(directory, 'miktex-console.exe'), ['--start-page', 'updates'], { detached: true, stdio: 'ignore' });
  child.on('error', () => onError('AKTeX could not open MiKTeX Console. Open it from the Start menu, then go to Updates.'));
  child.unref();
}
