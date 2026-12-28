// AKTeX — Electron main process and local project IPC.
import { isUtf8 } from 'buffer';
import { app, BrowserWindow, dialog, ipcMain, screen, shell } from 'electron';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import archiver = require('archiver');
import { canExecute, compile, compilerName, compilerVersion, detectCompiler, hasExecutable, isCompiling, LogType, stopCompilation } from './compiler';
import { getSettings, KnownProject, loadSettings, Look, rememberProject, updateSettings } from './settings';
import { downloadPackages, findMissingPackages, findPackages, isMiktex, openMiktexUpdates, stopDownload } from './miktex';
import { editFromPdf, viewInPdf, viewRangeInPdf } from './synctex';
import { Author, ChangedFile, getAuthor, checkDeletion, deleteVersion, gitInfo, GitInfo, gitVersion, hasUnsavedChanges, listVersions, readVersion, restoreFile, saveVersion, setAuthor, startVersions, useGit, Version, VersionAuthor, versionFiles, VersionStatus, versionStatus } from './git';
import { TEMPLATES } from './templates';
import { OpenedFile, openText, sizeProblem, toLf, withLineEndsOf } from './text';
import { exportZip, importZip } from './zip';

interface FileNode {
  name: string;
  path: string;
  isDirectory: boolean;
  children?: FileNode[];
}

interface ProjectPayload {
  path: string;
  files: FileNode[];
  mainFile: string | null;
}

type CreateResult = { path: string } | { error: string };
type Problem = { error: string };

/** Goes into public bug reports, so it never holds a path, a file name or a user name. */
interface AboutDetails {
  version: string;
  windows: string;
  compiler: string;
}

const ISSUES_URL = 'https://github.com/OussamaAKHAIL/aktex/issues/new';
const GIT_URL = 'https://git-scm.com/download/win';

interface CompilerStatus {
  available: boolean;
  label: string;
  /** How to call it, such as “TeX Live 2026”. Null when it is of another kind, or there is none. */
  name: string | null;
  directory: string | null;
  /** The folder chosen in Settings, even when it could not be used. */
  chosen: string | null;
  warning: string | null;
  isMiktex: boolean;
}

/** Never listed in the project tree. */
const HIDDEN_ENTRIES = ['node_modules', '.git', 'dist', 'release'];

let mainWindow: BrowserWindow | null = null;
let currentProject: string | null = null;
let compilerDirectory: string | null = null;
/** Settles when the search is over, so nothing reports "not found" too early. */
let compilerReady: Promise<void> = Promise.resolve();
let compileStopped = false;
let isSearching = false;
/** The window's own color in each style, seen at its edges while it grows: `--bg-base` in index.html. */
const STYLE_BACKGROUNDS: Record<string, string> = { aktex: '#141414', midnight: '#08090c', daylight: '#e3e7ec' };
/** Where to get a LaTeX compiler. */
const COMPILER_SITES = { miktex: 'https://miktex.org', texlive: 'https://tug.org/texlive/windows.html' };
/** Why AKTeX uses another compiler than expected, or null. */
let compilerWarning: string | null = null;

function argumentValue(prefix: string): string | null {
  const entry = process.argv.find((argument) => argument.startsWith(`${prefix}=`));
  if (!entry) return null;
  const value = entry.slice(prefix.length + 1).trim();
  return value.length > 0 ? value : null;
}

function getWindow(): BrowserWindow | null {
  return mainWindow && !mainWindow.isDestroyed() ? mainWindow : null;
}

async function readTree(directory: string): Promise<FileNode[]> {
  const entries = await fs.promises.readdir(directory, { withFileTypes: true });
  const visible = entries
    .filter((entry) => !HIDDEN_ENTRIES.includes(entry.name))
    .sort((left, right) => Number(right.isDirectory()) - Number(left.isDirectory()) || left.name.localeCompare(right.name));
  return Promise.all(visible.map(async (entry): Promise<FileNode> => {
    const entryPath = path.join(directory, entry.name);
    return entry.isDirectory()
      ? { name: entry.name, path: entryPath, isDirectory: true, children: await readTree(entryPath) }
      : { name: entry.name, path: entryPath, isDirectory: false };
  }));
}

async function projectPayload(projectPath: string): Promise<ProjectPayload> {
  const files = await readTree(projectPath);
  const preferred = path.join(projectPath, 'main.tex');
  return { path: projectPath, files, mainFile: fs.existsSync(preferred) ? preferred : await findMainTex(files) };
}

/** Every .tex file, the ones nearest the project folder first. */
function texFiles(nodes: FileNode[]): string[] {
  const here = nodes.filter((node) => !node.isDirectory && node.name.toLowerCase().endsWith('.tex'));
  return [...here.map((node) => node.path), ...nodes.flatMap((node) => texFiles(node.children ?? []))];
}

/**
 * The document to compile when there is no main.tex: the first file with a
 * \begin{document}, else with a \documentclass (which can also sit in an
 * included preamble). Without these checks, adding a chapter could replace it.
 */
async function findMainTex(nodes: FileNode[]): Promise<string | null> {
  const candidates = texFiles(nodes);
  let withClass: string | null = null;
  for (const file of candidates) {
    // An unreadable file cannot be the main document; opening it reports why.
    const source = await fs.promises.readFile(file, 'utf8').catch(() => '');
    if (/^[^%\n]*\\begin\s*\{document\}/m.test(source)) return file;
    if (/^[^%\n]*\\documentclass/m.test(source)) withClass ??= file;
  }
  return withClass ?? candidates[0] ?? null;
}

/** Why Windows or the project tree cannot take this name, or null when it is fine. */
function nameProblem(name: string): string | null {
  if (/[<>:"/\\|?*\u0000-\u001f]/.test(name)) return 'A name cannot contain < > : " / \\ | ? or *.';
  if (!name.trim() || /[. ]$/.test(name)) return 'A name cannot be empty, or end with a dot or a space.';
  if (/^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(name)) return `Windows reserves the name “${name}”.`;
  if (HIDDEN_ENTRIES.includes(name)) return `AKTeX does not show “${name}” in the project, so choose another name.`;
  return null;
}

async function createEntry(
  directory: string,
  name: string,
  create: (target: string) => Promise<void>,
): Promise<CreateResult> {
  const problem = nameProblem(name);
  if (problem) return { error: problem };
  const target = path.join(directory, name);
  try {
    await create(target);
    return { path: target };
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'EEXIST') return { error: `“${name}” already exists in this folder.` };
    return { error: error instanceof Error ? error.message : String(error) };
  }
}

function createWindow(): void {
  const iconPath = fs.existsSync(path.join(app.getAppPath(), 'assets/icon.png'))
    ? path.join(app.getAppPath(), 'assets/icon.png')
    : path.join(__dirname, '../../assets/icon.png');
  // It opens maximized. This is its size once the user lets it float.
  const { workArea } = screen.getPrimaryDisplay();
  const width = Math.min(1440, Math.round(workArea.width * 0.85));
  const height = Math.min(920, Math.round(workArea.height * 0.85));
  mainWindow = new BrowserWindow({
    ...workArea, // drawn while it is hidden, at the size it is shown at
    minWidth: Math.min(960, width),
    minHeight: Math.min(650, height),
    show: false,
    backgroundColor: windowColor(),
    titleBarStyle: 'hidden',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, '../preload/preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
    icon: iconPath,
    title: 'AKTeX',
  });
  const showWindow = (): void => {
    if (!mainWindow || mainWindow.isDestroyed() || mainWindow.isVisible()) return;
    mainWindow.setBounds({
      x: workArea.x + Math.round((workArea.width - width) / 2),
      y: workArea.y + Math.round((workArea.height - height) / 2),
      width,
      height,
    });
    if (!argumentValue('--screenshot')) mainWindow.maximize();
    mainWindow.show();
  };

  // Not at `ready-to-show`: the scripts still run then, and until they are done the page
  // cannot follow the window to its new size. A page that fails must not leave the user
  // with an invisible application, so the window also comes up without it.
  mainWindow.webContents.once('did-finish-load', () => setTimeout(showWindow, 60));
  setTimeout(showWindow, 2500);

  mainWindow.webContents.on('did-fail-load', (_event, code, description, url) => {
    console.error(`[AKTeX] Renderer failed to load (${code}): ${description} — ${url}`);
    showWindow();
  });
  mainWindow.webContents.on('render-process-gone', (_event, details) => {
    console.error(`[AKTeX] Renderer process exited: ${details.reason} (${details.exitCode})`);
  });
  mainWindow.webContents.on('preload-error', (_event, preloadPath, error) => {
    console.error(`[AKTeX] Preload failed (${preloadPath}):`, error);
  });

  const window = mainWindow;
  const reportMaximized = (): void => window.webContents.send('window:maximized', window.isMaximized());
  window.on('maximize', reportMaximized);
  window.on('unmaximize', reportMaximized);
  window.webContents.on('did-finish-load', reportMaximized);

  void mainWindow.loadFile(path.join(__dirname, '../renderer/index.html'));

  const screenshotPath = argumentValue('--screenshot');
  if (screenshotPath) {
    mainWindow.webContents.on('console-message', (_event, level, message) => {
      if (level >= 2) console.log(`[renderer:${level}] ${message}`);
    });
    mainWindow.webContents.once('did-finish-load', () => {
      const openTool = argumentValue('--open-tool');
      const shouldCompile = process.argv.includes('--compile');
      const shouldSync = process.argv.includes('--sync');
      const shouldZoom = process.argv.includes('--zoom');
      const requestedDelay = Number(argumentValue('--shot-delay') ?? '3600');
      const shotDelay = Number.isFinite(requestedDelay) ? Math.max(250, requestedDelay) : 3600;
      setTimeout(async () => {
        try {
          if (shouldCompile) {
            await mainWindow?.webContents.executeJavaScript(
              "document.getElementById('btn-compile')?.click()",
            );
            await new Promise((resolve) => setTimeout(resolve, 5500));
          }
          if (shouldZoom) {
            await mainWindow?.webContents.executeJavaScript(
              "document.getElementById('btn-zoom-in')?.click(); document.getElementById('btn-zoom-in')?.click();",
            );
            await new Promise((resolve) => setTimeout(resolve, 1000));
          }
          if (shouldSync) {
            await mainWindow?.webContents.executeJavaScript(`
              (() => {
                const view = window.__aktexEditorView;
                if (view) {
                  const line = view.state.doc.line(5);
                  view.dispatch({
                    selection: {
                      anchor: line.from + Math.min(20, line.length),
                      head: line.from + Math.min(23, line.length),
                    },
                    scrollIntoView: true,
                  });
                }
                document.getElementById('btn-code-to-pdf')?.click();
              })()
            `);
            await new Promise((resolve) => setTimeout(resolve, 1800));
          }
          if (process.argv.includes('--sync-multi')) {
            await mainWindow?.webContents.executeJavaScript(`
              (() => {
                const view = window.__aktexEditorView;
                if (view) {
                  const start = view.state.doc.line(5).from + 10;
                  const end = view.state.doc.line(7).from + 10;
                  view.dispatch({ selection: { anchor: start, head: end }, scrollIntoView: true });
                }
                document.getElementById('btn-code-to-pdf')?.click();
              })()
            `);
            await new Promise((resolve) => setTimeout(resolve, 2400));
          }
          for (const argument of process.argv) {
            if (!argument.startsWith('--open-tex=')) continue;
            const name = argument.slice('--open-tex='.length);
            await mainWindow?.webContents.executeJavaScript(`
              (() => {
                const item = [...document.querySelectorAll('.tree-item')]
                  .find((el) => el.getAttribute('title')?.endsWith(${JSON.stringify(name)}));
                item?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
              })()
            `);
            await new Promise((resolve) => setTimeout(resolve, 400));
          }
          if (openTool === 'formula') {
            await mainWindow?.webContents.executeJavaScript(
              "document.getElementById('btn-formula-editor')?.click()",
            );
            await new Promise((resolve) => setTimeout(resolve, 500));
            if (process.argv.includes('--formula-demo')) {
              await mainWindow?.webContents.executeJavaScript(`
                (() => {
                  const input = document.querySelector('.formula-input');
                  if (input) {
                    input.value = '\\\\frac{a}{b} = \\\\sqrt{x^2 + 1}';
                    input.dispatchEvent(new Event('input', { bubbles: true }));
                  }
                })()
              `);
              await new Promise((resolve) => setTimeout(resolve, 800));
            }
            await new Promise((resolve) => setTimeout(resolve, 400));
          }
          if (process.argv.includes('--dump-state')) {
            const state = await mainWindow?.webContents.executeJavaScript(`
              (() => ({
                tabs: [...document.querySelectorAll('#tab-bar .tab')].map((el) => el.textContent.trim()),
                outline: [...document.querySelectorAll('#outline-content .outline-item')].map((el) => el.textContent.trim()),
                logo: document.querySelector('#wordmark img')?.getAttribute('src') ?? null,
                activePath: document.getElementById('active-path')?.textContent ?? null,
                highlights: document.querySelectorAll('.pdf-synctex-highlight').length,
                pages: document.querySelectorAll('.pdf-page-wrapper').length,
              }))()
            `);
            console.log('[STATE]', JSON.stringify(state));
          }
          const image = await mainWindow?.webContents.capturePage();
          if (image) await fs.promises.writeFile(path.resolve(screenshotPath), image.toPNG());
          console.log(`[AKTeX] Screenshot written to ${screenshotPath}`);
        } catch (error) {
          console.error('[AKTeX] Screenshot failed:', error);
        } finally {
          app.exit(0);
        }
      }, shotDelay);
    });
  }
}

function compilerStatus(): CompilerStatus {
  const name = compilerDirectory && compilerName(compilerDirectory);
  return {
    available: Boolean(compilerDirectory),
    name: name === compilerDirectory ? null : name,
    label: compilerDirectory ? `Ready · ${path.basename(compilerDirectory)} · pdflatex` : 'LaTeX compiler not found',
    directory: compilerDirectory,
    chosen: getSettings().compilerDir,
    warning: compilerWarning,
    isMiktex: compilerDirectory !== null && isMiktex(compilerDirectory),
  };
}

function windowColor(): string {
  return STYLE_BACKGROUNDS[getSettings().style ?? 'aktex'] ?? STYLE_BACKGROUNDS.aktex;
}

function reportCompilerStatus(): void {
  getWindow()?.webContents.send('compiler:status', compilerStatus());
}

/** Use the compiler chosen in Settings while it still runs, else find one. */
async function findCompiler(): Promise<void> {
  isSearching = true;
  const { compilerDir } = getSettings();
  const chosenRuns = compilerDir !== null && await canExecute(compilerDir);
  const found = chosenRuns ? { directory: compilerDir, passedOver: [] } : await detectCompiler();
  compilerDirectory = found.directory;
  isSearching = false;

  const used = found.directory && compilerName(found.directory);
  const problem = compilerDir && found.directory !== compilerDir
    ? `The compiler you chose (${compilerDir}) could not run`
    : found.passedOver.map(compilerName).filter((name) => name !== used).map((name) => `${name} did not answer`)[0];
  compilerWarning = problem ? `${problem}${used ? `, so AKTeX is using ${used}` : ''}.` : null;
  reportCompilerStatus();
}

function aboutDetails(): AboutDetails {
  let compiler = 'not found';
  if (isSearching) compiler = 'still being searched';
  else if (compilerDirectory) compiler = compilerVersion(compilerDirectory) ?? 'found, but it did not answer';
  return { version: app.getVersion(), windows: `${os.version()} (${os.release()})`, compiler };
}

/** Let the user pick pdflatex.exe. Returns why it was refused, or null. */
async function chooseCompiler(): Promise<string | null> {
  const result = await dialog.showOpenDialog({
    title: 'Choose pdflatex.exe',
    defaultPath: compilerDirectory ?? undefined,
    properties: ['openFile'],
    filters: [{ name: 'pdflatex', extensions: ['exe'] }],
  });
  if (result.canceled || !result.filePaths[0]) return null;
  const directory = path.dirname(result.filePaths[0]);
  if (!await canExecute(directory)) return `AKTeX could not run pdflatex.exe from ${directory}.`;
  await saved(updateSettings(() => ({ compilerDir: directory })));
  compilerReady = findCompiler();
  await compilerReady;
  return null;
}

async function changeGit(file: string | null): Promise<void> {
  await saved(updateSettings(() => ({ gitPath: file })));
  useGit(file);
}

/** Let the user pick git.exe. Returns why it was refused, or null. */
async function chooseGit(): Promise<string | null> {
  const { file } = await gitInfo();
  const result = await dialog.showOpenDialog({
    title: 'Choose git.exe',
    defaultPath: file ?? undefined,
    properties: ['openFile'],
    filters: [{ name: 'git', extensions: ['exe'] }],
  });
  if (result.canceled || !result.filePaths[0]) return null;
  if (!await gitVersion(result.filePaths[0])) {
    return file ? 'That file is not Git, so AKTeX keeps using this one.' : 'That file is not Git. Choose git.exe, in the folder cmd or bin of Git.';
  }
  await changeGit(result.filePaths[0]);
  return null;
}

/** A settings file that cannot be written must not stop what the user is doing. */
async function saved(write: Promise<void>): Promise<void> {
  try {
    await write;
  } catch (error) {
    getWindow()?.webContents.send('app:problem', `Could not save your settings: ${error instanceof Error ? error.message : String(error)}`);
  }
}

async function prefersOutsideVersion(filePath: string): Promise<boolean> {
  const options: Electron.MessageBoxOptions = {
    type: 'warning',
    title: 'File changed outside AKTeX',
    message: `“${path.basename(filePath)}” was changed by another program while you were editing it.`,
    detail: 'Load that version to lose only what you typed since AKTeX last saved, or keep yours to replace the other program’s changes.',
    buttons: ['Load the other version', 'Keep my version'],
    defaultId: 0, // also for Enter and Escape: it loses the least
    cancelId: 0,
    noLink: true,
  };
  const window = getWindow();
  const answer = await (window ? dialog.showMessageBox(window, options) : dialog.showMessageBox(options));
  return answer.response === 0;
}

async function openProject(directory: string): Promise<ProjectPayload> {
  const payload = await projectPayload(directory);
  currentProject = directory;
  await saved(rememberProject(directory));
  return payload;
}

/** Runs something of version control in the open project. */
async function inProject<T>(action: (folder: string) => Promise<T>): Promise<T | Problem> {
  if (!currentProject) return { error: 'Open a project first.' };
  try {
    return await action(currentProject);
  } catch (error) {
    return { error: error instanceof Error ? error.message : String(error) };
  }
}

function isTrusted(folder: string): boolean {
  return getSettings().trusted.some((known) => known.toLowerCase() === folder.toLowerCase());
}

async function trust(folder: string): Promise<void> {
  if (!isTrusted(folder)) await saved(updateSettings(({ trusted }) => ({ trusted: [...trusted, folder] })));
}

/** Asks first when the file has changes that would be lost. Null when the user keeps them. */
async function restoreInProject(folder: string, file: string, version: string): Promise<CreateResult | null> {
  if (await hasUnsavedChanges(folder, file)) {
    const options: Electron.MessageBoxOptions = {
      type: 'warning',
      title: 'Put back an older version',
      message: `Replace “${path.basename(file)}”?`,
      detail: 'It has changes that are not in any version yet. They will be lost.',
      buttons: ['Replace', 'Cancel'],
      defaultId: 1,
      cancelId: 1,
      noLink: true,
    };
    const window = getWindow();
    const answer = await (window ? dialog.showMessageBox(window, options) : dialog.showMessageBox(options));
    if (answer.response !== 0) return null;
  }
  return { path: await restoreFile(folder, file, version) };
}

function sendCompileLog(line: string, type: LogType, run?: number): void {
  getWindow()?.webContents.send('compile:log', { line, type, run });
}

function registerIpc(): void {
  ipcMain.handle('compiler:status-get', async (): Promise<CompilerStatus> => {
    await compilerReady;
    return compilerStatus();
  });
  ipcMain.handle('compiler:choose', chooseCompiler);
  ipcMain.handle('compiler:detect', async (): Promise<void> => {
    await saved(updateSettings(() => ({ compilerDir: null })));
    compilerReady = findCompiler();
    await compilerReady;
  });
  ipcMain.on('compile:start', async (_event, data: { mainFile: string; canDownload?: boolean }) => {
    compileStopped = false;
    await compilerReady;
    // One may have been installed or removed since the last search.
    if (!compilerDirectory || !hasExecutable(compilerDirectory, 'pdflatex')) {
      compilerReady = findCompiler();
      await compilerReady;
    }
    if (!compilerDirectory || compileStopped) {
      getWindow()?.webContents.send('compile:done', { pdfPath: null, success: false });
      return;
    }
    void compile({
      mainFile: data.mainFile,
      compilerBinDir: compilerDirectory,
      canDownload: data.canDownload,
      onLog: sendCompileLog,
      onCompilerSwitched: (newDir) => {
        compilerDirectory = newDir;
        reportCompilerStatus();
      },
      onDone: (pdfPath, success) => getWindow()?.webContents.send('compile:done', { pdfPath, success }),
    });
  });
  ipcMain.on('compile:stop', () => {
    compileStopped = true;
    stopCompilation();
    sendCompileLog('Compilation stopped.', 'info');
  });

  ipcMain.handle('packages:missing', async () => {
    await compilerReady;
    return compilerDirectory && findMissingPackages(compilerDirectory);
  });
  ipcMain.handle('packages:find', (_event, files: string[]) => compilerDirectory && findPackages(compilerDirectory, files));
  ipcMain.handle('packages:download', async (_event, names: string[]): Promise<string | null> => {
    if (!compilerDirectory) return 'AKTeX does not find MiKTeX any more. Look in Settings.';
    if (isCompiling()) return 'A compile is still running. Wait until it ends, then try again.';
    return downloadPackages(compilerDirectory, names, (name, done) => getWindow()?.webContents.send('packages:progress', { name, done }));
  });
  ipcMain.on('packages:stop', stopDownload);
  ipcMain.on('packages:update', () => {
    if (compilerDirectory) openMiktexUpdates(compilerDirectory, (message) => getWindow()?.webContents.send('app:problem', message));
  });

  ipcMain.handle('project:open', async (_event, directory?: string): Promise<ProjectPayload | null> => {
    if (directory) return openProject(directory);
    const result = await dialog.showOpenDialog({ title: 'Open LaTeX project', properties: ['openDirectory'] });
    if (result.canceled || !result.filePaths[0]) return null;
    return openProject(result.filePaths[0]);
  });
  ipcMain.handle('project:create', async (_event, { name, template }: { name: string; template: string }): Promise<CreateResult | null> => {
    const problem = nameProblem(name) ?? (template in TEMPLATES ? null : `There is no template “${template}”.`);
    if (problem) return { error: problem };
    const result = await dialog.showOpenDialog({ title: `Choose where to create “${name}”`, properties: ['openDirectory'] });
    if (result.canceled || !result.filePaths[0]) return null;
    return createEntry(result.filePaths[0], name, async (target) => {
      await fs.promises.mkdir(target);
      await fs.promises.writeFile(path.join(target, 'main.tex'), TEMPLATES[template], 'utf8');
    });
  });
  ipcMain.handle('projects:list', (): KnownProject[] => getSettings().projects);
  ipcMain.handle('projects:remove', async (_event, directory: string): Promise<KnownProject[]> => {
    await saved(updateSettings(({ projects }) => ({ projects: projects.filter((known) => known.path !== directory) })));
    return getSettings().projects;
  });
  ipcMain.handle('project:refresh', async (): Promise<ProjectPayload | null> => currentProject ? projectPayload(currentProject) : null);
  ipcMain.handle('project:current', async (): Promise<ProjectPayload | null> => currentProject ? openProject(currentProject) : null);

  ipcMain.handle('file:read', async (_event, filePath: string): Promise<string> => toLf(await fs.promises.readFile(filePath, 'utf8')));
  ipcMain.handle('file:open', async (_event, filePath: string): Promise<OpenedFile> => {
    const problem = sizeProblem((await fs.promises.stat(filePath)).size); // before it is read
    return problem ? { error: problem } : openText(await fs.promises.readFile(filePath));
  });
  ipcMain.handle('file:read-binary', async (_event, filePath: string): Promise<Uint8Array> => {
    const buffer = await fs.promises.readFile(filePath);
    return new Uint8Array(buffer);
  });
  // `known` is the text AKTeX last saw on disk. When another program changed it
  // and the user prefers that version, nothing is written and it is returned.
  ipcMain.handle('file:save', async (_event, data: { path: string; content: string; known: string }): Promise<string | null> => {
    const bytes = await fs.promises.readFile(data.path).catch((error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT') return Buffer.from(data.known); // deleted: write it again
      throw error; // unreadable is not the same as unchanged
    });
    if (!isUtf8(bytes)) throw new Error('it is not saved as UTF-8, so writing it would damage its accents');
    const old = bytes.toString('utf8');
    const current = toLf(old);
    if (current !== data.known && current !== data.content && await prefersOutsideVersion(data.path)) return current;
    await fs.promises.writeFile(data.path, withLineEndsOf(old, data.content), 'utf8');
    return null;
  });
  ipcMain.handle('file:create', (_event, data: { directory: string; name: string }): Promise<CreateResult> => {
    // “chapter1.2” still needs .tex; a final dot is left for nameProblem to refuse.
    const name = /\.([a-z][a-z0-9]*)?$/i.test(data.name) ? data.name : `${data.name}.tex`;
    return createEntry(data.directory, name, (target) => fs.promises.writeFile(target, '', { flag: 'wx' }));
  });
  ipcMain.handle('folder:create', (_event, data: { directory: string; name: string }): Promise<CreateResult> =>
    createEntry(data.directory, data.name, (target) => fs.promises.mkdir(target)));
  ipcMain.handle('file:rename', (_event, data: { path: string; name: string }): Promise<CreateResult> =>
    createEntry(path.dirname(data.path), data.name, async (target) => {
      // rename() replaces an existing file without asking. Changing only capitals is fine.
      if (target.toLowerCase() !== data.path.toLowerCase() && fs.existsSync(target)) {
        throw Object.assign(new Error('Already exists'), { code: 'EEXIST' });
      }
      await fs.promises.rename(data.path, target);
    }));
  ipcMain.handle('file:delete', async (_event, filePath: string): Promise<boolean> => {
    const result = await dialog.showMessageBox({ type: 'warning', buttons: ['Delete', 'Cancel'], defaultId: 1, cancelId: 1, title: 'Delete file', message: `Delete ${path.basename(filePath)}?`, detail: 'This cannot be undone.' });
    if (result.response !== 0) return false;
    await fs.promises.rm(filePath, { recursive: true, force: true });
    return true;
  });

  ipcMain.handle('pdf:save', async (_event, data: { name: string; bytes: Uint8Array }): Promise<string | null> => {
    const options = { title: 'Download PDF', defaultPath: path.join(app.getPath('downloads'), data.name), filters: [{ name: 'PDF', extensions: ['pdf'] }] };
    const window = getWindow();
    const result = await (window ? dialog.showSaveDialog(window, options) : dialog.showSaveDialog(options));
    if (result.canceled || !result.filePath) return null;
    await fs.promises.writeFile(result.filePath, data.bytes);
    return result.filePath;
  });

  ipcMain.handle('image:pick', async (): Promise<{ path: string; name: string } | null> => {
    const result = await dialog.showOpenDialog({
      title: 'Insert image',
      properties: ['openFile'],
      filters: [
        { name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'gif', 'bmp', 'webp', 'svg'] },
        { name: 'All files', extensions: ['*'] },
      ],
    });
    if (result.canceled || !result.filePaths[0]) return null;
    return { path: result.filePaths[0], name: path.basename(result.filePaths[0]) };
  });

  ipcMain.handle('image:import', async (
    _event,
    data: { sourcePath: string; projectPath: string | null; documentFolder: string | null },
  ): Promise<{ absolutePath: string; relativePath: string } | null> => {
    if (!data.projectPath) return null;
    const source = path.resolve(data.sourcePath);
    if (!fs.existsSync(source)) throw new Error('The selected image no longer exists.');
    // LaTeX looks for pictures from the folder of the document, which can be inside the project.
    const documentFolder = data.documentFolder ?? data.projectPath;

    const relativeToProject = path.relative(data.projectPath, source);
    if (relativeToProject && !relativeToProject.startsWith('..') && !path.isAbsolute(relativeToProject)) {
      return {
        absolutePath: source,
        relativePath: path.relative(documentFolder, source).replace(/\\/g, '/'),
      };
    }

    const figures = path.join(documentFolder, 'figures');
    await fs.promises.mkdir(figures, { recursive: true });
    const base = path.basename(source).replace(/[^a-zA-Z0-9._-]+/g, '-');
    const extension = path.extname(base);
    const stem = path.basename(base, extension) || 'image';
    let target = path.join(figures, `${stem}${extension}`);
    let counter = 2;
    while (fs.existsSync(target)) {
      target = path.join(figures, `${stem}-${counter}${extension}`);
      counter += 1;
    }
    await fs.promises.copyFile(source, target);
    return {
      absolutePath: target,
      relativePath: path.relative(documentFolder, target).replace(/\\/g, '/'),
    };
  });

  ipcMain.handle('project:export-zip', async (): Promise<boolean> => {
    const projectDirectory = currentProject;
    if (!projectDirectory) return false;
    const save = await dialog.showSaveDialog({ title: 'Export project', defaultPath: `${path.basename(projectDirectory)}.zip`, filters: [{ name: 'ZIP archive', extensions: ['zip'] }] });
    if (save.canceled || !save.filePath) return false;
    await exportZip(projectDirectory, save.filePath);
    return true;
  });
  ipcMain.handle('project:import-zip', async (): Promise<ProjectPayload | null> => {
    const zip = await dialog.showOpenDialog({ title: 'Import LaTeX project', filters: [{ name: 'ZIP archive', extensions: ['zip'] }], properties: ['openFile'] });
    if (zip.canceled || !zip.filePaths[0]) return null;
    const destination = await dialog.showOpenDialog({ title: 'Choose a destination folder', properties: ['openDirectory', 'createDirectory'] });
    if (destination.canceled || !destination.filePaths[0]) return null;
    const target = path.join(destination.filePaths[0], path.basename(zip.filePaths[0], '.zip'));
    await fs.promises.mkdir(target, { recursive: true });
    if (await importZip(zip.filePaths[0], target)) {
      getWindow()?.webContents.send('app:problem', 'This ZIP also has a history of Git. AKTeX left it out, because its settings could start programs.');
    }
    return openProject(target);
  });

  ipcMain.on('synctex:toPdf', (_event, data: {
    pdfPath: string;
    file: string;
    startLine: number;
    startCh: number;
    endLine: number;
    endCh: number;
  }) => {
    if (!compilerDirectory) return;
    void viewRangeInPdf(
      compilerDirectory,
      data.file,
      data.startLine,
      data.startCh,
      data.endLine,
      data.endCh,
      data.pdfPath,
    ).then((result) => {
      if (result) {
        getWindow()?.webContents.send('synctex:pdfPosition', result);
      } else {
        getWindow()?.webContents.send('synctex:failed', {
          message: 'SyncTeX could not find that source position. Compile with SyncTeX enabled and try again.',
        });
      }
    });
  });
  ipcMain.on('synctex:toEditor', (_event, data: { pdfPath: string; page: number; x: number; y: number }) => {
    if (!compilerDirectory) return;
    void editFromPdf(compilerDirectory, data.pdfPath, data.page, data.x, data.y).then((result) => {
      if (result) getWindow()?.webContents.send('synctex:toEditor', result);
      else getWindow()?.webContents.send('synctex:failed', {
        message: 'SyncTeX could not resolve that PDF position. Compile with SyncTeX enabled and try again.',
      });
    });
  });
  ipcMain.handle('git:info', gitInfo);
  ipcMain.handle('git:choose', chooseGit);
  ipcMain.handle('git:detect', () => changeGit(null));
  let toldAbout: string | null = null;
  ipcMain.handle('versions:status', async (): Promise<VersionStatus | Problem> => {
    const { warning } = await gitInfo();
    if (warning && warning !== toldAbout) getWindow()?.webContents.send('app:problem', `${warning} Open Settings (the gear button) to change this.`);
    toldAbout = warning;
    return inProject((folder) => versionStatus(folder, isTrusted(folder)));
  });
  ipcMain.handle('versions:start', (_event, pdfs: string[]): Promise<Problem | null> => inProject(async (folder) => {
    await startVersions(folder, pdfs);
    await trust(folder); // any hooks in it come from the user's own Git
    return null;
  }));
  ipcMain.handle('versions:trust', (): Promise<Problem | null> => inProject(async (folder) => {
    await trust(folder);
    return null;
  }));
  ipcMain.handle('versions:author', (): Promise<VersionAuthor> => getAuthor(currentProject));
  // Returns why it could not, or null. Settings can change it without a project.
  ipcMain.handle('versions:author-set', (_event, { author, isForProject }: { author: Author; isForProject: boolean }): Promise<string | null> =>
    setAuthor(author, isForProject ? currentProject : null).then(() => null, (error: Error) => error.message));
  ipcMain.handle('versions:save', (_event, { files, message }: { files: string[]; message: string }): Promise<Problem | null> => inProject(async (folder) => {
    await saveVersion(folder, files, message);
    return null;
  }));
  ipcMain.handle('versions:check-delete', (_event, id: string): Promise<Problem | null> => inProject(async (folder) => {
    await checkDeletion(folder, id);
    return null;
  }));
  ipcMain.handle('versions:delete', (_event, id: string): Promise<Problem | null> => inProject(async (folder) => {
    await deleteVersion(folder, id);
    return null;
  }));
  ipcMain.handle('versions:list', (_event, skip: number): Promise<Version[] | Problem> => inProject((folder) => listVersions(folder, skip)));
  ipcMain.handle('versions:files', (_event, id: string): Promise<ChangedFile[] | Problem> => inProject((folder) => versionFiles(folder, id)));
  ipcMain.handle('versions:read', (_event, { file, version }: { file: string; version: string | null }): Promise<OpenedFile | null> =>
    inProject((folder) => readVersion(folder, file, version)));
  ipcMain.handle('versions:restore', (_event, { file, version }: { file: string; version: string }): Promise<CreateResult | null> =>
    inProject((folder) => restoreInProject(folder, file, version)));
  ipcMain.on('versions:site', () => { void shell.openExternal(GIT_URL); });

  ipcMain.handle('about:details', aboutDetails);
  ipcMain.handle('about:license', (_event, name: 'aktex' | 'packages'): Promise<string> =>
    fs.promises.readFile(path.join(__dirname, '../renderer', name === 'aktex' ? 'LICENSE.txt' : 'licenses.txt'), 'utf8'));
  ipcMain.handle('about:report', (): Promise<void> => shell.openExternal(ISSUES_URL));
  // Asked before the page is drawn, so the answer cannot come later.
  ipcMain.on('look:get', (event) => {
    const { style, windowButtons } = getSettings();
    const window = BrowserWindow.fromWebContents(event.sender);
    const isMaximized = window !== null && (window.isMaximized() || (!window.isVisible() && !argumentValue('--screenshot'))); // hidden: about to be
    event.returnValue = { style, windowButtons, isMaximized };
  });
  ipcMain.handle('look:set', async (_event, change: Partial<Look>): Promise<void> => {
    await saved(updateSettings((current) => ({ style: change.style ?? current.style, windowButtons: change.windowButtons ?? current.windowButtons })));
    getWindow()?.setBackgroundColor(windowColor());
  });
  ipcMain.on('compiler:site', (_event, name: keyof typeof COMPILER_SITES) => { void shell.openExternal(COMPILER_SITES[name]); });
  ipcMain.on('window:close', () => mainWindow?.close());
  ipcMain.on('window:minimize', () => mainWindow?.minimize());
  ipcMain.on('window:maximize', () => {
    if (mainWindow?.isMaximized()) {
      mainWindow.unmaximize();
    } else {
      mainWindow?.maximize();
    }
  });
}

/** Version control with the Git of this PC, but not with its settings. */
async function testVersions(testDir: string): Promise<void> {
  process.env.GIT_CONFIG_GLOBAL = path.join(testDir, 'gitconfig');
  const project = path.join(testDir, 'versions é');
  const write = (name: string, text: string): Promise<void> => fs.promises.writeFile(path.join(project, name), text, 'utf8');
  const expect = (what: string, got: unknown, wanted: unknown): void => {
    if (JSON.stringify(got) !== JSON.stringify(wanted)) throw new Error(`Version control: ${what} is ${JSON.stringify(got)} instead of ${JSON.stringify(wanted)}`);
  };
  const changes = async (): Promise<string[]> => {
    const status = await versionStatus(project, false);
    return status.state === 'ready' ? status.changes.map((change) => `${change.kind} ${change.path}`) : [JSON.stringify(status)];
  };
  await fs.promises.mkdir(path.join(project, 'parts'), { recursive: true });
  await write('main.tex', 'One\r\ntwo words\r\nthree\r\n');
  await write('parts/[a] é.tex', 'A part\n');
  await write('main.pdf', 'x');
  await write('main.aux', 'x');
  const before = await versionStatus(project, false);
  if (before.state === 'no-git') {
    console.log('[SMOKE TEST] There is no Git on this PC, so version control was NOT tested.');
    return;
  }
  expect('the state of a new project', before.state, 'not-started');
  await startVersions(project, ['main.pdf']);
  expect('the list of files', await changes(), ['new .gitignore', 'new main.tex', 'new parts/[a] é.tex']);
  const nobody = { name: '', email: '' };
  const tester = { name: 'Ané Test', email: 'test@example.com' };
  expect('the author at first', await getAuthor(project), { forAll: nobody, inProject: null });
  expect('a version without an author', await saveVersion(project, ['main.tex'], 'No').then(() => 'saved', (error: Error) => error.message.startsWith('Git does not know your name')), true);
  await setAuthor(tester, null);
  expect('the author for all projects', [await getAuthor(project), await getAuthor(null)], [{ forAll: tester, inProject: null }, { forAll: tester, inProject: null }]);
  const own = { name: 'Only Here', email: 'here@example.com' };
  await setAuthor(own, project);
  expect('the author of one project', [await getAuthor(project), await getAuthor(null)], [{ forAll: tester, inProject: own }, { forAll: tester, inProject: null }]);
  const configFile = path.join(project, '.git', 'config');
  await fs.promises.writeFile(configFile, (await fs.promises.readFile(configFile, 'utf8')).replace(/\[user\][^[]*/, ''));

  // A Git chosen by hand comes first while it runs. Another program is never started, whatever it is.
  const automatic = await gitInfo();
  const another = path.join(path.dirname(automatic.file ?? ''), '..', 'bin', 'git.exe');
  expect('another program', await gitVersion(process.execPath), null);
  if (fs.existsSync(another)) {
    useGit(another);
    expect('a Git chosen by hand', [(await gitInfo()).file, (await gitInfo()).warning], [another, null]);
  }
  useGit(path.join(testDir, 'gone', 'git.exe'));
  const instead = await gitInfo();
  expect('the Git instead of one that is gone', [instead.file, instead.warning?.endsWith('so AKTeX is using another one.')], [automatic.file, true]);
  useGit(null);
  expect('the Git after that', await gitInfo(), automatic);

  // Only the chosen files go in, and the line ends of Windows are no change.
  await saveVersion(project, ['.gitignore', 'main.tex'], 'First “version”\n\n# with more text');
  expect('what is left', await changes(), ['new parts/[a] é.tex']);
  await saveVersion(project, ['parts/[a] é.tex'], 'A part');
  const read = await readVersion(project, 'main.tex', 'HEAD');
  expect('the saved text', read, { text: 'One\ntwo words\nthree\n', isUtf8: true });
  const old = await fs.promises.readFile(path.join(project, 'main.tex'), 'utf8');
  await write('main.tex', withLineEndsOf(old, toLf(old)));
  expect('a file saved with the same text', await changes(), []);

  await write('main.tex', withLineEndsOf(old, 'One\nthree words\nthree\n'));
  await fs.promises.rm(path.join(project, 'parts/[a] é.tex'));
  expect('the changes', await changes(), ['changed main.tex', 'deleted parts/[a] é.tex']);
  await saveVersion(project, ['main.tex', 'parts/[a] é.tex'], 'Third');
  const versions = await listVersions(project, 0);
  expect('the history', versions.map(({ message, author }) => `${author}: ${message}`), ['Ané Test: Third', 'Ané Test: A part', 'Ané Test: First “version”\n\n# with more text']);
  expect('the files of a version', await versionFiles(project, versions[0].id), [{ path: 'main.tex', kind: 'changed' }, { path: 'parts/[a] é.tex', kind: 'deleted' }]);
  expect('a file before the first version', await readVersion(project, 'main.tex', `${versions[2].id}^`), null);
  await restoreFile(project, 'parts/[a] é.tex', `${versions[0].id}^`);
  expect('a file that was put back', await changes(), ['new parts/[a] é.tex']);
  expect('a file that has a version, but not the last one', await hasUnsavedChanges(project, 'parts/[a] é.tex'), false);
  expect('a file as in the last version', await hasUnsavedChanges(project, 'main.tex'), false);
  await restoreFile(project, 'main.tex', versions[2].id);
  expect('a file as in an older version', [await changes(), await hasUnsavedChanges(project, 'main.tex')], [['changed main.tex', 'new parts/[a] é.tex'], false]);
  await write('main.tex', 'Only here\n');
  await write('notes.tex', 'Never saved\n');
  expect('files with text of their own', [await hasUnsavedChanges(project, 'main.tex'), await hasUnsavedChanges(project, 'notes.tex')], [true, true]);
  expect('a name outside the project', await readVersion(project, '../gitconfig', null).catch(() => 'refused'), 'refused');

  // Deleting a version changes no file, and the later ones keep all that is in them.
  const titles = async (): Promise<string[]> => (await listVersions(project, 0)).map(({ message }) => message.split('\n')[0]);
  const start = await titles();
  for (const [text, message] of [['One\n', 'Del one'], ['Two\n', 'Del two ✓\n\nMore é'], ['One\n', 'Del three'], ['Four\n', 'Del four']]) {
    await write('delete.tex', text);
    await saveVersion(project, ['delete.tex'], message);
  }
  const all = await listVersions(project, 0);
  const refusal = (error: Error): string => error.message;
  await deleteVersion(project, all[2].id);
  const rest = await listVersions(project, 0);
  expect('the history without the second one', await titles(), ['Del four', 'Del three', 'Del one', ...start]);
  expect('what the others keep', rest.slice(0, 3).map(({ message, author, time }) => [message, author, time]), [all[0], all[1], all[3]].map(({ message, author, time }) => [message, author, time]));
  expect('their text', await Promise.all(rest.slice(0, 3).map(({ id }) => readVersion(project, 'delete.tex', id))), ['Four\n', 'One\n', 'One\n'].map((text) => ({ text, isUtf8: true })));
  expect('the files after that', [(await changes()).filter((change) => change.endsWith('delete.tex')), await fs.promises.readFile(path.join(project, 'delete.tex'), 'utf8')], [[], 'Four\n']);
  expect('deleting it again', await deleteVersion(project, all[2].id).catch(refusal), 'It is not in the history any more.');
  await fs.promises.mkdir(path.join(project, '.git', 'refs', 'remotes', 'origin'), { recursive: true });
  await write('.git/refs/remotes/origin/main', `${rest[1].id}\n`);
  expect('deleting a version that is online', (await checkDeletion(project, rest[2].id).catch(refusal))?.startsWith('It is online already'), true);
  await deleteVersion(project, rest[0].id); // this one is not
  await fs.promises.rm(path.join(project, '.git', 'refs', 'remotes'), { recursive: true });
  expect('the newest one', [(await titles())[0], (await changes()).filter((change) => change.endsWith('delete.tex'))], ['Del three', ['changed delete.tex']]);
  for (const { id } of (await listVersions(project, 0)).slice(0, 2)) await deleteVersion(project, id);
  expect('the history at the end', await titles(), start);
  await fs.promises.rm(path.join(project, 'delete.tex'));

  // Git leaves out a path of more than 260 letters, with only a warning, unless it is told not to.
  const far = `${'far/'.repeat(70)}away.tex`;
  await fs.promises.mkdir(path.dirname(path.join(project, far)), { recursive: true });
  await write(far, 'Far\n');
  await saveVersion(project, [far], 'Far away');
  expect('a file with a long path', await readVersion(project, far, 'HEAD'), { text: 'Far\n', isUtf8: true });
  await fs.promises.writeFile(path.join(project, '.git', 'index.lock'), '');
  expect('a lock that a crash left', await saveVersion(project, ['main.tex'], 'No').then(() => 'saved', (error: Error) => error.message.includes('delete the file index.lock')), true);
  await fs.promises.rm(path.join(project, '.git', 'index.lock'));

  // Nothing of a project that came from elsewhere may run.
  const proof = path.join(testDir, 'it-ran');
  const program = `echo x > "${proof.replace(/\\/g, '/')}"`;
  await fs.promises.appendFile(path.join(project, '.git', 'config'), `[core]\n\tfsmonitor = ${JSON.stringify(program)}\n[filter "bad"]\n\tclean = ${JSON.stringify(program)}\n`);
  await write('.gitattributes', '*.tex filter=bad\n');
  await write('main.tex', 'Changed\n');
  await fs.promises.mkdir(path.join(project, '.git', 'hooks'), { recursive: true });
  await write('.git/hooks/pre-commit', `#!/bin/sh\n${program}\n`);
  expect('a project with programs', await versionStatus(project, false), { state: 'blocked', programs: ['filter.bad.clean', 'hooks/pre-commit'] });
  expect('a program that ran', fs.existsSync(proof), false);
  expect('a project that the user trusts', (await versionStatus(project, true)).state, 'ready');
  console.log('[SMOKE TEST] Version control saves, compares and puts back versions, and starts no program of the project.');
}

async function runSmokeTest(): Promise<void> {
  const testDir = path.join(app.getPath('temp'), `aktex-smoke-${Date.now()}`);
  await fs.promises.mkdir(testDir, { recursive: true });
  const texFile = path.join(testDir, 'main.tex');
  const bibFile = path.join(testDir, 'references.bib');

  await fs.promises.writeFile(texFile, [
    '\\documentclass{article}',
    '\\begin{document}',
    '\\title{AKTeX Verification}',
    '\\author{AKTeX Test Suite}',
    '\\maketitle',
    '\\section{Introduction}',
    'Testing AKTeX compilation and SyncTeX integration.',
    'See citation \\cite{lamport94}.',
    '',
    '\\input{chapé-Ω/two}',
    '\\bibliographystyle{plain}',
    '\\bibliography{references}',
    '\\end{document}',
  ].join('\n'), 'utf8');

  const accentFile = path.join(testDir, 'chapé-Ω', 'two.tex');
  await fs.promises.mkdir(path.dirname(accentFile));
  await fs.promises.writeFile(accentFile, 'A file in a folder with an accent.\n', 'utf8');

  await fs.promises.writeFile(bibFile, [
    '@book{lamport94,',
    '  author = {Leslie Lamport},',
    '  title = {LaTeX: A Document Preparation System},',
    '  year = {1994},',
    '  publisher = {Addison-Wesley}',
    '}',
  ].join('\n'), 'utf8');

  console.log('[SMOKE TEST] Test project created at:', testDir);

  const { directory: compiler } = await detectCompiler();
  if (!compiler) {
    throw new Error('LaTeX compiler was not detected.');
  }
  console.log('[SMOKE TEST] Compiler detected:', compiler);

  const logs: string[] = [];
  let compileResult: { pdfPath: string | null; success: boolean } = { pdfPath: null, success: false };
  await new Promise<void>((resolve) => {
    void compile({
      mainFile: texFile,
      compilerBinDir: compiler,
      onLog: (line, type) => {
        logs.push(`[${type}] ${line}`);
      },
      onDone: (pdfPath, success) => {
        compileResult = { pdfPath, success };
        resolve();
      },
    });
  });

  if (!compileResult.success || !compileResult.pdfPath || !fs.existsSync(compileResult.pdfPath)) {
    console.error('[SMOKE TEST] Compilation failed. Logs:\n' + logs.slice(-20).join('\n'));
    throw new Error('Compilation did not produce a PDF.');
  }

  for (const [name, text] of Object.entries(TEMPLATES)) {
    const folder = path.join(testDir, name);
    await fs.promises.mkdir(folder);
    await fs.promises.writeFile(path.join(folder, 'main.tex'), text, 'utf8');
    const problems: string[] = [];
    let isMade = false;
    await compile({ mainFile: path.join(folder, 'main.tex'), compilerBinDir: compiler, onLog: (line, type) => { if (type === 'error') problems.push(line); }, onDone: (_pdf, success) => { isMade = success; } });
    if (!isMade || problems.length > 0) throw new Error(`The template “${name}” does not compile: ${problems.join('\n')}`);
  }
  // The Problems list needs the file and the line of an error, and only one error for one mistake.
  const brokenFile = path.join(testDir, 'broken.tex');
  await fs.promises.writeFile(brokenFile, '\\documentclass{article}\n\\begin{document}\nA \\badcommand\n\\end{document}\n', 'utf8');
  const errors: string[] = [];
  await compile({ mainFile: brokenFile, compilerBinDir: compiler, onLog: (line, type) => { if (type === 'error') errors.push(line); }, onDone: () => {} });
  if (errors.length !== 1 || !errors[0].endsWith('broken.tex:3: Undefined control sequence.')) throw new Error('An error does not say where it is: ' + errors.join('\n'));
  console.log('[SMOKE TEST] Compilation successful. PDF generated at:', compileResult.pdfPath);

  const viewResult = await viewInPdf(compiler, texFile, 7, 1, compileResult.pdfPath);
  if (!viewResult || viewResult.page < 1) {
    throw new Error('SyncTeX viewInPdf failed.');
  }
  console.log('[SMOKE TEST] SyncTeX viewInPdf succeeded:', JSON.stringify(viewResult));

  const editResult = await editFromPdf(compiler, compileResult.pdfPath, viewResult.page, viewResult.x, viewResult.y);
  if (!editResult || !editResult.file || editResult.line < 1) {
    throw new Error('SyncTeX editFromPdf failed.');
  }
  console.log('[SMOKE TEST] SyncTeX editFromPdf succeeded:', JSON.stringify(editResult));
  const place = await viewInPdf(compiler, accentFile, 1, 1, compileResult.pdfPath);
  const back = place && await editFromPdf(compiler, compileResult.pdfPath, place.page, place.x + 5, place.y - 2);
  if (back?.file !== accentFile) throw new Error('SyncTeX does not find a file in a folder with an accent: ' + JSON.stringify([place, back]));

  const zipPath = path.join(app.getPath('temp'), `aktex-smoke-export-${Date.now()}.zip`);
  await fs.promises.mkdir(path.join(testDir, 'chapé-Ω', '.git'));
  await fs.promises.writeFile(path.join(testDir, 'chapé-Ω', '.git', 'config'), '[core]');
  await exportZip(testDir, zipPath);
  if (!fs.existsSync(zipPath) || fs.statSync(zipPath).size === 0) {
    throw new Error('ZIP export failed.');
  }
  console.log('[SMOKE TEST] ZIP export succeeded. Size:', fs.statSync(zipPath).size);

  const extractDir = path.join(testDir, 'extracted');
  await fs.promises.mkdir(extractDir, { recursive: true });
  if (await importZip(zipPath, extractDir) || !fs.existsSync(path.join(extractDir, 'main.tex')) || fs.existsSync(path.join(extractDir, 'chapé-Ω', '.git'))) {
    throw new Error('ZIP import/extract failed, or the export has the history of Git.');
  }
  await fs.promises.rm(path.join(testDir, 'chapé-Ω', '.git'), { recursive: true });
  // A ZIP of another program can hold a history of Git, under any spelling, or a file that wants to go elsewhere.
  const foreignZip = path.join(testDir, 'foreign.zip');
  await new Promise<void>((resolve, reject) => {
    const archive = archiver('zip');
    archive.on('error', reject);
    archive.pipe(fs.createWriteStream(foreignZip).on('close', resolve));
    for (const name of ['main.tex', '.gitignore', '.GIT/config', 'sub/.git./config', 'sub/git~1/hooks/x']) archive.append('x', { name });
    void archive.finalize();
  });
  const foreignDir = path.join(testDir, 'foreign');
  const hadGit = await importZip(foreignZip, foreignDir);
  const unpacked = await fs.promises.readdir(foreignDir);
  if (!hadGit || unpacked.sort().join() !== '.gitignore,main.tex') throw new Error('A ZIP with a history of Git was unpacked as ' + unpacked.join());
  console.log('[SMOKE TEST] ZIP import/extract verified, without the history of Git.');

  await testVersions(testDir);

  const settingsFile = path.join(testDir, 'settings.json');
  await loadSettings(settingsFile);
  await updateSettings(() => ({ compilerDir: compiler, style: 'daylight' }));
  for (const project of ['C:\\One', 'C:\\Two', 'c:\\one']) await rememberProject(project);
  await loadSettings(settingsFile);
  const kept = getSettings();
  if (kept.compilerDir !== compiler || kept.style !== 'daylight' || kept.projects.map((project) => project.path).join() !== 'c:\\one,C:\\Two'
    || kept.projects.some((project) => Date.now() - project.opened > 60_000)) {
    throw new Error('Settings were not kept: ' + JSON.stringify(getSettings()));
  }
  await fs.promises.writeFile(settingsFile, '{"projects": [1, "C:\\\\Ok"');
  await loadSettings(settingsFile);
  if (getSettings().projects.length !== 0) throw new Error('A damaged settings file was not ignored.');
  console.log('[SMOKE TEST] Settings are kept, and a damaged file is ignored.');

  const testWin = new BrowserWindow({
    show: false,
    webPreferences: {
      preload: path.join(__dirname, '../preload/preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  const rendererErrors: string[] = [];
  testWin.webContents.on('console-message', (_e, level, message) => {
    if (level >= 3) {
      rendererErrors.push(message);
    }
  });

  await testWin.loadFile(path.join(__dirname, '../renderer/index.html'));
  const windowState = await testWin.webContents.executeJavaScript(`
    ({
      hasAktext: Boolean(window.aktext),
      hasEditor: Boolean(document.querySelector('.cm-editor')),
      hasPdfPane: Boolean(document.getElementById('pdf-scroll')),
      hasCodeToolbar: Boolean(document.getElementById('code-toolbar')),
      hasOutline: Boolean(document.getElementById('outline-content')),
      hasSplash: Boolean(document.getElementById('splash')),
      hasToolbar: Boolean(document.getElementById('toolbar')),
      hasHome: Boolean(document.getElementById('home')),
      hasVersions: Boolean(document.getElementById('btn-versions')),
      title: document.title,
    })
  `);
  const inserted: string = await testWin.webContents.executeJavaScript(`
    (() => {
      document.getElementById('btn-table').click();
      const cell = document.querySelector('.table-grid input');
      cell.value = 'R&D_1 < 50% $x_1$';
      cell.dispatchEvent(new Event('input'));
      document.querySelector('[data-insert]').click();
      document.getElementById('btn-symbols').click();
      document.querySelector('#symbol-picker .snippet-btn').click();
      document.getElementById('btn-plot').click();
      if (!document.querySelector('#plot-preview .plot-axes')) throw new Error('The plot has no preview.');
      document.querySelector('.plot-curve').dispatchEvent(new MouseEvent('click', { bubbles: true }));
      document.querySelector('#plot-box [aria-label="Color: teal"]').click();
      document.getElementById('plot-text').value = '2x sin(x)';
      document.querySelector('[data-insert]').click();
      document.getElementById('btn-plot').click();
      document.querySelector('[name="plot-kind"][value="bars"]').click();
      if (document.querySelector('.data-grid input')?.value !== 'Fruit') throw new Error('The plot has no table of data.');
      document.querySelector('[data-cancel]').click();
      document.getElementById('btn-code').click();
      document.getElementById('code-text').value = 'été = 1';
      document.querySelector('[data-insert]').click();
      document.getElementById('btn-bold').click();
      return window.__aktexEditorView.state.doc.toString();
    })()
  `);
  // Opened again in its own tool and updated, everything inserted must stay as it was.
  const edited: { opened: string[]; text: string } = await testWin.webContents.executeJavaScript(`
    (() => {
      const view = window.__aktexEditorView;
      const opened = [];
      const end = view.state.doc.length;
      const formula = '\\n\\\\begin{align*} a &= b \\\\\\\\ c &= d \\\\end{align*}';
      view.dispatch({ changes: { from: end, insert: formula }, selection: { anchor: end + 5 } });
      document.getElementById('btn-edit').click();
      document.querySelector('[data-formula-action="insert"]').click();
      if (!view.state.doc.toString().endsWith(formula)) opened.push(view.state.doc.toString().slice(end));
      view.dispatch({ changes: { from: end, to: view.state.doc.length } });
      for (const start of ['begin{table}', 'begin{figure}', 'begin{lstlisting}']) {
        view.dispatch({ selection: { anchor: view.state.doc.toString().indexOf(start) } });
        document.getElementById('btn-edit').click();
        opened.push(document.querySelector('#insert-title')?.textContent ?? 'nothing');
        document.querySelector('[data-insert]')?.click();
      }
      return { opened, text: view.state.doc.toString() };
    })()
  `);
  const about: { details: AboutDetails; aktex: string; packages: string } = await testWin.webContents.executeJavaScript(`
    (async () => ({
      details: await window.aktext.aboutDetails(),
      aktex: await window.aktext.readLicense('aktex'),
      packages: await window.aktext.readLicense('packages'),
    }))()
  `);
  if (about.details.version !== app.getVersion() || !about.aktex.startsWith('MIT License')
    || !['electron 3', 'katex 0', 'pdfjs-dist 4', 'LICENSES.chromium.html'].every((part) => about.packages.includes(part))) {
    throw new Error('The About section is incomplete: ' + JSON.stringify({ ...about, packages: about.packages.slice(0, 200) }));
  }
  if (!inserted.includes('\\begin{tabularx}{\\linewidth}{') || !inserted.includes('\\textbf{R\\&D\\_1 $<$ 50\\% $x_1$} &') || !inserted.includes('$\\alpha$')) {
    throw new Error('The table generator or symbol picker inserted the wrong LaTeX: ' + inserted);
  }
  if (!inserted.includes('[no marks, teal] {2*x*sin(x)};') || !inserted.includes("{é}{{\\'{e}}}1") || !inserted.includes('\\textbf{}')) {
    throw new Error('The plot, code or style tool inserted the wrong LaTeX: ' + inserted);
  }

  if (edited.opened.join() !== 'Edit Table,Edit Plot,Edit Code' || edited.text !== inserted) {
    throw new Error('Editing what was inserted opened or changed the wrong thing: ' + JSON.stringify(edited));
  }

  if (!windowState.hasAktext || !windowState.hasEditor || !windowState.hasPdfPane
    || !windowState.hasCodeToolbar || !windowState.hasOutline || !windowState.hasToolbar || !windowState.hasHome || !windowState.hasVersions) {
    throw new Error('Renderer UI failed to mount properly: ' + JSON.stringify(windowState));
  }
  if (rendererErrors.length > 0) {
    throw new Error('Renderer logged console errors: ' + rendererErrors.join('; '));
  }
  console.log('[SMOKE TEST] Renderer UI and IPC bridge verified successfully:', JSON.stringify(windowState));

  try {
    await fs.promises.rm(testDir, { recursive: true, force: true });
    if (fs.existsSync(zipPath)) await fs.promises.unlink(zipPath);
  } catch {
    // Ignore temp cleanup errors
  }
  // Its window stays open until here: closing the last one ends the app, before this line.
  console.log('[SMOKE TEST] ALL TESTS PASSED SUCCESSFULLY!');
}

app.whenReady().then(async () => {
  registerIpc();

  const initialProject = argumentValue('--project');
  if (initialProject) currentProject = path.resolve(initialProject);

  if (process.argv.includes('--smoke-test')) {
    try {
      await runSmokeTest();
      app.exit(0);
    } catch (err) {
      console.error('[SMOKE TEST FAILED]', err);
      app.exit(1);
    }
    return;
  }

  await loadSettings(path.join(app.getPath('userData'), 'settings.json'));
  useGit(getSettings().gitPath);
  compilerReady = findCompiler();
  createWindow();
  await compilerReady;
  if (!compilerDirectory && !argumentValue('--screenshot')) {
    const response = await dialog.showMessageBox({ type: 'info', title: 'LaTeX compiler not found', message: 'AKTeX could not find pdflatex.', detail: 'If LaTeX is installed, choose pdflatex.exe yourself. If not, install MiKTeX or TeX Live. You can do both later in Settings, and still edit projects now.', buttons: ['Choose pdflatex.exe…', 'Get MiKTeX', 'Get TeX Live', 'Continue'], defaultId: 3, cancelId: 3 });
    if (response.response === 0) {
      const problem = await chooseCompiler();
      if (problem) dialog.showErrorBox('LaTeX compiler not found', problem);
    }
    if (response.response === 1) void shell.openExternal(COMPILER_SITES.miktex);
    if (response.response === 2) void shell.openExternal(COMPILER_SITES.texlive);
  }
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});

app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
