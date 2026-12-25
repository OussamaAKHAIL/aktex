// AKTeX — local compiler discovery and non-blocking compilation.
import { spawn } from 'child_process';
import * as fs from 'fs';
import * as path from 'path';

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

function hasExecutable(directory: string, name: string): boolean {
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
  if (/miktex/i.test(directory)) return 'MiKTeX';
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
  onLog: (line: string, type: LogType) => void;
  onDone: (pdfPath: string | null, success: boolean) => void;
  onCompilerSwitched?: (newDir: string) => void;
}

function classify(line: string): LogType {
  if (/^!|^Error|^Emergency stop|^! LaTeX Error/i.test(line)) return 'error';
  if (/warning/i.test(line)) return 'warning';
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
      ...(compilerBinDir ? { PATH: `${compilerBinDir}${delimiter}${process.env.PATH ?? ''}` } : {}),
    };
    child = spawn(command, args, { cwd, env, windowsHide: true });
    activeProcess = child;
    const relay = (chunk: Buffer, forcedType?: LogType): void => {
      chunk.toString().split(/\r?\n/).filter(Boolean).forEach((line) => {
        onLog(line, forcedType ?? classify(line));
        if (/So far, you have not checked for MiKTeX updates/i.test(line)) {
          onLog('Fix: Open "MiKTeX Console" from your Start menu -> go to Updates -> click "Check for updates".', 'error');
          onLog('Alternatively, run "mpm --find-updates" in PowerShell.', 'info');
        }
      });
    };
    child.stdout?.on('data', (chunk: Buffer) => relay(chunk));
    child.stderr?.on('data', (chunk: Buffer) => relay(chunk, 'error'));
    child.on('error', (error: Error) => {
      onLog(`Could not start compiler: ${error.message}`, 'error');
      finish(1);
    });
    child.on('close', (code: number | null) => finish(code ?? 1));
  });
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

export async function compile(options: CompileOptions): Promise<void> {
  stopped = false;
  const projectDir = path.dirname(options.mainFile);
  const baseName = path.basename(options.mainFile, path.extname(options.mainFile));
  const executable = process.platform === 'win32' ? 'pdflatex.exe' : 'pdflatex';
  const activeCompilerDir = options.compilerBinDir;
  const pdflatex = path.join(activeCompilerDir, executable);
  const pdfPath = path.join(projectDir, `${baseName}.pdf`);

  const buildArgs = (dir: string): string[] => {
    const isMiktex = /miktex/i.test(dir);
    const extraArgs = isMiktex ? ['--miktex-disable-installer', '--c-style-errors'] : [];
    return ['-synctex=1', '-interaction=nonstopmode', ...extraArgs, `-output-directory=${projectDir}`, options.mainFile];
  };

  // A PDF left by an earlier compile says nothing about this one.
  const previousPdf = writtenAt(pdfPath);
  const hasNewPdf = (): boolean => ![null, previousPdf].includes(writtenAt(pdfPath));

  const latexArgs = buildArgs(activeCompilerDir);
  options.onLog(`Running pdflatex -synctex=1 -interaction=nonstopmode ${path.basename(options.mainFile)} …`, 'info');
  const exitCode = await runProcess(pdflatex, latexArgs, projectDir, options.onLog, activeCompilerDir);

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
    options.onLog('✗ Compilation failed. See errors above.', 'error');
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
  const containsBibliography = (await fs.promises.readdir(projectDir)).some((file) => file.toLowerCase().endsWith('.bib'));
  if (containsBibliography && !stopped) {
    const bcfFile = path.join(projectDir, `${baseName}.bcf`);
    const usesBiber = fs.existsSync(bcfFile);
    const biber = path.join(activeCompilerDir, process.platform === 'win32' ? 'biber.exe' : 'biber');
    const bibtex = path.join(activeCompilerDir, process.platform === 'win32' ? 'bibtex.exe' : 'bibtex');
    const bibliographyTool = usesBiber && fs.existsSync(biber) ? biber : (fs.existsSync(bibtex) ? bibtex : biber);
    if (fs.existsSync(bibliographyTool)) {
      options.onLog(`Running ${path.basename(bibliographyTool, path.extname(bibliographyTool))} ${baseName} …`, 'info');
      await runProcess(bibliographyTool, [baseName], projectDir, options.onLog, activeCompilerDir);
      for (let pass = 0; pass < 2 && !stopped; pass += 1) {
        await runProcess(pdflatex, latexArgs, projectDir, options.onLog, activeCompilerDir);
      }
    }
  }

  if (stopped) {
    options.onDone(null, false);
  } else if (hasNewPdf()) {
    options.onLog(`✓ Done — ${pdfPath}`, 'info');
    options.onDone(pdfPath, true);
  } else {
    options.onLog('✗ Compilation failed. See errors above.', 'error');
    options.onDone(null, false);
  }
}