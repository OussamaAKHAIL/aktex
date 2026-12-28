// AKTeX — local compiler discovery and non-blocking compilation.
import { spawn } from 'child_process';
import * as fs from 'fs';
import * as path from 'path';
import { isMiktex } from './miktex';

export type LogType = 'info' | 'error' | 'warning';

const MIKTEX_PATHS = [
  'C:\\Program Files\\MiKTeX\\miktex\\bin\\x64',
  'C:\\Program Files\\MiKTeX 2.9\\miktex\\bin\\x64',
];
const TEXLIVE_BASE = 'C:\\texlive';
/** A first start on a busy computer can take seconds, and giving up means another compiler. */
const ANSWER_TIMEOUT = 10_000;
let activeProcess: ReturnType<typeof spawn> | null = null;
let stopped = false;

function executableNames(name: string): string[] {
  return process.platform === 'win32' ? [`${name}.exe`, name] : [name];
}

export function hasExecutable(directory: string, name: string): boolean {
  return executableNames(name).some((executable) => fs.existsSync(path.join(directory, executable)));
}

/** What each compiler that answered says about its version. */
const versions = new Map<string, string>();

export function compilerVersion(directory: string): string | null {
  return versions.get(directory) ?? null;
}

/** Whether `directory` holds a pdflatex that starts. */
export function canExecute(directory: string): Promise<boolean> {
  const executable = process.platform === 'win32' ? 'pdflatex.exe' : 'pdflatex';
  const pdflatex = path.join(directory, executable);
  if (!fs.existsSync(pdflatex)) return Promise.resolve(false);

  return new Promise((resolve) => {
    try {
      const delimiter = process.platform === 'win32' ? ';' : ':';
      const child = spawn(pdflatex, ['--version'], {
        windowsHide: true,
        env: {
          ...process.env,
          PATH: `${directory}${delimiter}${process.env.PATH ?? ''}`,
        },
      });
      let output = '';
      child.stdout.on('data', (chunk: Buffer) => { output += chunk.toString(); });
      let settled = false;
      const timer = setTimeout(() => {
        if (!settled) {
          settled = true;
          child.kill();
          resolve(false);
        }
      }, ANSWER_TIMEOUT);

      child.on('error', () => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          resolve(false);
        }
      });
      child.on('close', (code) => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          // Only the version: warnings around it, or a custom build's name in it, can be private.
          const version = /^(?:MiKTeX-)?pdfTeX \d[\d.-]*(?: \((?:MiKTeX|TeX Live) \d[\d.]*)?/im.exec(output)?.[0];
          if (code === 0 && version) versions.set(directory, version.includes('(') ? `${version})` : version);
          resolve(code === 0);
        }
      });
    } catch {
      resolve(false);
    }
  });
}

async function findCompilerCandidates(): Promise<string[]> {
  const delimiter = process.platform === 'win32' ? ';' : ':';
  const directories = (process.env.PATH ?? '').split(delimiter).filter(Boolean);
  const candidates: string[] = [];

  const add = (dir: string): void => {
    if (dir && !candidates.includes(dir) && hasExecutable(dir, 'pdflatex')) {
      candidates.push(dir);
    }
  };

  // Prioritize TeX Live first: it is a full, self-contained offline distribution
  try {
    const years = await fs.promises.readdir(TEXLIVE_BASE);
    for (const year of years.sort().reverse()) {
      for (const arch of ['windows', 'win64', 'win32']) {
        add(path.join(TEXLIVE_BASE, year, 'bin', arch));
      }
    }
  } catch {
    // TeX Live is not installed in its standard location.
  }

  for (const directory of directories) {
    add(directory);
  }

  if (process.env.LOCALAPPDATA) {
    add(path.join(process.env.LOCALAPPDATA, 'Programs', 'MiKTeX', 'miktex', 'bin', 'x64'));
  }

  for (const directory of MIKTEX_PATHS) {
    add(directory);
  }

  return candidates;
}

/** How to call a compiler when talking to the user. */
export function compilerName(directory: string): string {
  if (isMiktex(directory)) return 'MiKTeX';
  const year = /texlive[\\/](\d{4})/i.exec(directory);
  return year ? `TeX Live ${year[1]}` : directory;
}

/**
 * Locate a functional pdflatex without blocking Electron's main process.
 * `passedOver` holds the better ones that did not answer.
 */
export async function detectCompiler(): Promise<{ directory: string | null; passedOver: string[] }> {
  const candidates = await findCompilerCandidates();

  // Prefer a candidate that can successfully run `pdflatex --version`
  for (const [index, candidate] of candidates.entries()) {
    if (await canExecute(candidate)) return { directory: candidate, passedOver: candidates.slice(0, index) };
  }

  // Fallback to the first detected candidate
  return { directory: candidates[0] ?? null, passedOver: [] };
}

export interface CompileOptions {
  mainFile: string;
  compilerBinDir: string;
  /** MiKTeX may download the packages that are missing: the user clicked for it. */
  canDownload?: boolean;
  /** `run` is the number of the pdflatex run, from 1. Lines of other programs have none. */
  onLog: (line: string, type: LogType, run?: number) => void;
  onDone: (pdfPath: string | null, success: boolean) => void;
  onCompilerSwitched?: (newDir: string) => void;
}

/** What a line of the compiler means. The user sees how many there are, so nothing harmless may count. */
function classify(line: string): LogType {
  if (/==> Fatal error occurred/.test(line)) return 'info'; // the error is above it
  // Both compilers are asked for “file:line: message”. Without a place, an error starts with a !.
  // Not the text of the document in a message, such as `[]\OT1/cmr main.c:10: error` or `l.7 see a.c:1: x`.
  if (/^!|^Error|^Emergency stop|^(?![[{(]|\\(?!\\)|l\.\d)\S.*?\.\w+:\d+: /i.test(line)) return 'error';
  // BibTeX: also when a document next to a .bib file has no bibliography, which is fine.
  if (/^I found no /.test(line)) return 'info';
  // These only sum up the lines before them.
  if (/^\(There w(?:as|ere) \d+ |^INFO - |There were (?:undefined|multiply-defined) /.test(line)) return 'info';
  if (/^I couldn't open |.---(?:line \d+ of|while reading) file /.test(line)) return 'error';
  if (/^WARN - |\bwarning(?: \([^)]*\))?(?::|--)/i.test(line)) return 'warning'; // not a file with that name
  return 'info';
}

function runProcess(
  command: string,
  args: string[],
  cwd: string,
  onLog: CompileOptions['onLog'],
  compilerBinDir?: string,
): Promise<number> {
  return new Promise((resolve) => {
    let settled = false;
    let child: ReturnType<typeof spawn>;
    const finish = (code: number): void => {
      if (!settled) {
        settled = true;
        if (activeProcess === child) activeProcess = null;
        resolve(code);
      }
    };
    const delimiter = process.platform === 'win32' ? ';' : ':';
    const env = {
      ...process.env,
      // TeX Live cuts lines in two at 79 letters, also in a file name, and shows less than that around an error.
      max_print_line: '1000', error_line: '254', half_error_line: '238',
      ...(compilerBinDir ? { PATH: `${compilerBinDir}${delimiter}${process.env.PATH ?? ''}` } : {}),
    };
    child = spawn(command, args, { cwd, env, windowsHide: true });
    activeProcess = child;
    const relay = (lines: string[], isStderr: boolean): void => {
      lines.filter(Boolean).forEach((line) => {
        // Fonts made on first use write here too, in many lines, when all is well.
        const isMessage = isStderr && /^(?:pdflatex|bibtex|biber)(?:\.exe)?: /i.test(line);
        const type = classify(line);
        onLog(line, isMessage && type === 'info' ? 'warning' : type);
        if (/So far, you have not checked for MiKTeX updates/i.test(line)) {
          onLog('Fix: Open "MiKTeX Console" from your Start menu -> go to Updates -> click "Check for updates".', 'warning');
          onLog('Alternatively, run "mpm --find-updates" in PowerShell.', 'info');
        }
      });
    };
    // The output comes in pieces that can end in the middle of a line.
    const unfinished = [child.stdout, child.stderr].map((stream, index) => {
      let rest = '';
      stream?.setEncoding('utf8').on('data', (piece: string) => {
        const lines = (rest + piece).split(/\r?\n/);
        rest = lines.pop() ?? '';
        relay(lines, index === 1);
      });
      return (): void => relay([rest], index === 1);
    });
    child.on('error', (error: Error) => {
      onLog(`Could not start compiler: ${error.message}`, 'error');
      finish(1);
    });
    child.on('close', (code: number | null) => {
      unfinished.forEach((flush) => flush());
      finish(code ?? 1);
    });
  });
}

export function isCompiling(): boolean {
  return activeProcess !== null;
}

/** Stop the running compile, including the passes that have not started yet. */
export function stopCompilation(): void {
  stopped = true;
  activeProcess?.kill();
}

/** When a file was last written, or null when there is none. */
function writtenAt(file: string): number | null {
  return fs.statSync(file, { throwIfNoEntry: false })?.mtimeMs ?? null;
}

/** Whether the document asks BibTeX for a bibliography, itself or in a file it includes. */
function asksBibtex(auxFile: string, seen = new Set<string>()): boolean {
  if (seen.has(auxFile) || !fs.existsSync(auxFile)) return false;
  seen.add(auxFile);
  const aux = fs.readFileSync(auxFile, 'utf8');
  return aux.includes('\\bibdata{')
    || [...aux.matchAll(/\\@input\{([^}]*)\}/g)].some(([, name]) => asksBibtex(path.join(path.dirname(auxFile), name), seen));
}

export async function compile(options: CompileOptions): Promise<void> {
  stopped = false;
  const projectDir = path.dirname(options.mainFile);
  const baseName = path.basename(options.mainFile, path.extname(options.mainFile));
  const executable = process.platform === 'win32' ? 'pdflatex.exe' : 'pdflatex';
  const activeCompilerDir = options.compilerBinDir;
  const pdflatex = path.join(activeCompilerDir, executable);
  const pdfPath = path.join(projectDir, `${baseName}.pdf`);

  const buildArgs = (dir: string): string[] => {
    const extraArgs = isMiktex(dir) ? [`--miktex-${options.canDownload ? 'enable' : 'disable'}-installer`, '--c-style-errors', '--max-print-line=1000', '--error-line=254', '--half-error-line=238'] : ['-file-line-error'];
    return ['-synctex=1', '-interaction=nonstopmode', ...extraArgs, `-output-directory=${projectDir}`, options.mainFile];
  };

  // A PDF left by an earlier compile says nothing about this one.
  const previousPdf = writtenAt(pdfPath);
  const hasNewPdf = (): boolean => ![null, previousPdf].includes(writtenAt(pdfPath));

  const latexArgs = buildArgs(activeCompilerDir);
  options.onLog(`Running pdflatex -synctex=1 -interaction=nonstopmode ${path.basename(options.mainFile)} …`, 'info');
  let run = 0;
  let needsAnother = false;
  const runLatex = (): Promise<number> => {
    run += 1;
    const current = run;
    let isStopping = false;
    needsAnother = false;
    return runProcess(pdflatex, latexArgs, projectDir, (line, type) => {
      // References and the table of contents come from the run before.
      if (/Rerun to get|Please rerun LaTeX|^No file .+\.(?:toc|lof|lot)\.$/i.test(line)) needsAnother = true;
      // LaTeX says twice that it stops: why, and that it does.
      options.onLog(line, isStopping && /(?:^! |:\d+: )Emergency stop\.$/.test(line) ? 'info' : type, current);
      if (type === 'error') isStopping = /File ended while |^! LaTeX Error: File |I can't write on file/.test(line);
      // The next run reads the list of contents again, perhaps without the mistake.
      if (type === 'error' && /\.(?:toc|lof|lot):\d+: /.test(line)) needsAnother = true;
    }, activeCompilerDir);
  };
  const bcfFile = path.join(projectDir, `${baseName}.bcf`);
  const previousBcf = writtenAt(bcfFile);
  const exitCode = await runLatex();

  if (stopped) {
    options.onDone(null, false);
    return;
  }

  // KEY FIX: A non-zero exit code from pdflatex does NOT always mean failure.
  // LaTeX returns non-zero for warnings (missing images, overfull boxes, etc.)
  // but still produces a valid PDF. We check for a new PDF file on disk as the
  // true success criterion — not the exit code alone.
  const pdfProduced = hasNewPdf();

  if (!pdfProduced && exitCode !== 0) {
    // Genuine failure: no PDF and non-zero exit code.
    options.onDone(null, false);
    return;
  }

  if (!pdfProduced && exitCode === 0) {
    // Unexpected: exited cleanly but no PDF produced.
    options.onLog('✗ pdflatex exited cleanly but no PDF was found. Check your document.', 'error');
    options.onDone(null, false);
    return;
  }

  // PDF exists — compilation succeeded (warnings are acceptable).
  // What the document asks for, wherever its .bib file is. biblatex writes a .bcf file for Biber.
  const usesBiber = ![null, previousBcf].includes(writtenAt(bcfFile));
  if ((usesBiber || asksBibtex(path.join(projectDir, `${baseName}.aux`))) && !stopped) {
    const biber = path.join(activeCompilerDir, process.platform === 'win32' ? 'biber.exe' : 'biber');
    const bibtex = path.join(activeCompilerDir, process.platform === 'win32' ? 'bibtex.exe' : 'bibtex');
    const bibliographyTool = usesBiber && fs.existsSync(biber) ? biber : (fs.existsSync(bibtex) ? bibtex : biber);
    if (fs.existsSync(bibliographyTool)) {
      options.onLog(`Running ${path.basename(bibliographyTool, path.extname(bibliographyTool))} ${baseName} …`, 'info');
      // Without this, MiKTeX looks on the internet for a .bib file that is missing.
      const isQuiet = isMiktex(activeCompilerDir) && bibliographyTool === bibtex ? ['--miktex-disable-installer'] : [];
      await runProcess(bibliographyTool, [...isQuiet, baseName], projectDir, options.onLog, activeCompilerDir);
      for (let pass = 0; pass < 2 && !stopped; pass += 1) {
        await runLatex();
      }
    }
  }
  while (needsAnother && run < 4 && !stopped) await runLatex();

  if (stopped) {
    options.onDone(null, false);
  } else if (hasNewPdf()) {
    options.onLog(`✓ Done — ${pdfPath}`, 'info');
    options.onDone(pdfPath, true);
  } else {
    options.onDone(null, false);
  }
}