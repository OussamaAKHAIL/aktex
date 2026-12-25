// AKTeX — renderer orchestration. Electron is deliberately accessed only through preload.
import { EditorView } from '@codemirror/view';
import {
  getCursorLine,
  getCursorOffset,
  getEditorContent,
  getEditorSelection,
  getLineText,
  getOffsetAtCoords,
  initEditor,
  insertBlockAtCursor,
  insertQuietly,
  insertTextAtCursor,
  openFind,
  redo,
  replaceEditorContent,
  revealEditorLine,
  setEditorContent,
  undo,
  wrapSelection,
} from './editor/editor';
import { Formula, MathRange, findFirstMath, findMathAt, formulaFromSelection, isInMath, parseDelimited } from './editor/math';
import { documentClass, documentStart, missingPackages, packageLines, readPreamble } from './editor/packages';
import {
  clearSyncMarker,
  closePdf,
  fitPage,
  fitWidth,
  getPdfState,
  loadPdf,
  PdfSyncPosition,
  PdfViewState,
  resetZoom,
  scrollToPosition,
  setPageChangeHandler,
  setSyncTexHandlers,
  setZoomChangeHandler,
  showSyncMarker,
  zoomIn,
  zoomOut,
} from './pdf/viewer';
import { escapeHtml, toast } from './ui/toast';
import { icon, installIconSprite } from './ui/icons';
import { initSplash } from './ui/splash';
import { initLayout, persistOutlineCollapsed, restoreCollapsedState } from './ui/layout';
import { initLogPanel, openLog, setLogTab } from './ui/logpanel';
import { OutlineEntry, buildProjectOutline, renderOutline, wireOutlineSelection } from './ui/outline';
import { hideFormulaHover, openFormulaEditor, openFormulaViewer, showFormulaHover } from './ui/formula';
import { openImageInserter } from './ui/image-insert';
import { openTableGenerator } from './ui/table-insert';
import { openPlotGenerator } from './ui/plot-insert';
import { openCodeGenerator } from './ui/code-insert';
import { TextStyle, around, toggleStylePanel } from './ui/text-style';
import { toggleSymbolPicker } from './ui/symbols';
import {
  FileNode,
  cleanPath,
  findInTree,
  getTargetFolder,
  iconForFile,
  initFileTree,
  isSamePath,
  isWithin,
  renderFileTree,
  resetFileTree,
  revealInTree,
} from './ui/filetree';
import { NamePromptOptions, askName } from './ui/name-prompt';
import { KnownProject, renderProjects } from './ui/home';
import { openSettings } from './ui/settings';

type LogType = 'info' | 'error' | 'warning';

interface ProjectPayload { path: string; files: FileNode[]; mainFile: string | null; }
interface AboutDetails { version: string; windows: string; compiler: string; }
interface CompilerStatus { available: boolean; label: string; directory: string | null; chosen: string | null; warning: string | null; }
type CreateResult = { path: string } | { error: string };
interface ImagePickResult { path: string; name: string; }
interface ImageImportResult { absolutePath: string; relativePath: string; }

interface AKTeXApi {
  compile(mainFile: string): void;
  stopCompile(): void;
  onCompileLog(callback: (line: string, type: LogType) => void): void;
  onCompileDone(callback: (pdfPath: string | null, success: boolean) => void): void;
  onCompilerStatus(callback: (status: CompilerStatus) => void): void;
  getCompilerStatus(): Promise<CompilerStatus>;
  chooseCompiler(): Promise<string | null>;
  detectCompiler(): Promise<void>;
  syncToPdf(pdfPath: string, file: string, startLine: number, startCh: number, endLine: number, endCh: number): void;
  syncToEditor(pdfPath: string, page: number, x: number, y: number): void;
  onSyncToEditor(callback: (file: string, line: number) => void): void;
  onSyncTexFailed(callback: (message: string) => void): void;
  onPdfPosition(callback: (position: PdfSyncPosition) => void): void;
  openProject(directory?: string): Promise<ProjectPayload | null>;
  createProject(name: string): Promise<CreateResult | null>;
  listProjects(): Promise<KnownProject[]>;
  removeProject(directory: string): Promise<KnownProject[]>;
  refreshProject(): Promise<ProjectPayload | null>;
  getInitialProject(): Promise<ProjectPayload | null>;
  openFile(filePath: string): Promise<string>;
  readFile(filePath: string): Promise<string>;
  readBinaryFile(filePath: string): Promise<Uint8Array>;
  saveFile(filePath: string, content: string, known: string): Promise<string | null>;
  createFile(directory: string, name: string): Promise<CreateResult>;
  createFolder(directory: string, name: string): Promise<CreateResult>;
  renameFile(filePath: string, name: string): Promise<CreateResult>;
  deleteFile(filePath: string): Promise<boolean>;
  pickImage(): Promise<ImagePickResult | null>;
  importImage(sourcePath: string, projectPath: string | null): Promise<ImageImportResult | null>;
  exportZip(): Promise<boolean>;
  importZip(): Promise<ProjectPayload | null>;
  openCompilerHelp(): void;
  aboutDetails(): Promise<AboutDetails>;
  readLicense(name: 'aktex' | 'packages'): Promise<string>;
  reportProblem(): Promise<void>;
  closeWindow(): void;
  minimizeWindow(): void;
  maximizeWindow(): void;
}
declare global { interface Window { aktext: AKTeXApi; } }

const editorElement = required<HTMLElement>('editor');
const treeContent = required<HTMLElement>('tree-content');
const outlineContent = required<HTMLElement>('outline-content');
const logScroll = required<HTMLElement>('log-scroll');
const contextMenu = required<HTMLElement>('context-menu');
const home = required<HTMLElement>('home');

let editor: EditorView;
let project: ProjectPayload | null = null;
let activeFile: string | null = null;
let activePdf: string | null = null;
let compiledProject: string | null = null;
let stopRequested = false;
/** Why AKTeX uses another compiler than expected, or null. */
let compilerWarning: string | null = null;
let suppressSave = false;
let saveTimer: number | null = null;
let outlineTimer: number | null = null;
let outlineEntries: OutlineEntry[] = [];
let errors = 0;
let contextFile: FileNode | null = null;
let pendingPdfTarget: { page: number; x: number; y: number } | null = null;
let pendingSyncText: string | null = null;

// ── Open files (multi-tab) ───────────────────────────────────────────────────
const openFiles: string[] = [];
const fileContents = new Map<string, string>();
/** The text of each open file as AKTeX last read or wrote it. */
const onDisk = new Map<string, string>();
/** Files with edits that are not on disk yet. */
const unsaved = new Set<string>();
let saving: Promise<void> = Promise.resolve();

function required<T extends HTMLElement>(id: string): T {
  const element = document.getElementById(id);
  if (!element) throw new Error(`AKTeX could not find #${id}.`);
  return element as T;
}

function fileName(filePath: string): string {
  return filePath.split(/[\\/]/).pop() ?? filePath;
}

function timestamp(): string {
  return new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

function messageFor(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

// ── Logging ──────────────────────────────────────────────────────────────────

function addLog(line: string, type: LogType = 'info'): void {
  if (type === 'error') errors += 1;
  const row = document.createElement('div');
  row.className = 'log-line';
  const time = document.createElement('time');
  time.className = 'timestamp';
  time.textContent = timestamp();
  const message = document.createElement('span');
  message.className = `log-${type}`;
  message.textContent = line;
  row.dataset.type = type;
  row.append(time, message);
  logScroll.appendChild(row);
  logScroll.scrollTop = logScroll.scrollHeight;
  required<HTMLElement>('problem-count').textContent = errors ? `(${errors})` : '';
  if (type === 'error') openLog();
}

function clearLog(): void {
  logScroll.replaceChildren();
  errors = 0;
  required<HTMLElement>('problem-count').textContent = '';
}

// ── Tabs and file tree ───────────────────────────────────────────────────────

function setActivePath(label: string): void {
  required<HTMLElement>('active-path').textContent = label;
  document.title = label.includes('—') ? label : `${label} — AKTeX`;
}

function renderTabs(): void {
  const tabBar = required<HTMLElement>('tab-bar');
  tabBar.replaceChildren();

  if (openFiles.length === 0) {
    const welcome = document.createElement('div');
    welcome.className = 'tab active';
    welcome.innerHTML = `${icon('file-tex', 13)}<span>Welcome</span>`;
    tabBar.appendChild(welcome);
    return;
  }

  for (const filePath of openFiles) {
    const tab = document.createElement('button');
    tab.type = 'button';
    tab.className = `tab${filePath === activeFile ? ' active' : ''}`;
    tab.title = filePath;
    tab.innerHTML = `${icon(iconForFile(filePath), 13)}<span class="tab-name">${escapeHtml(fileName(filePath))}</span><span class="close-tab" title="Close file" role="button">×</span>`;
    tab.addEventListener('click', (event) => {
      const target = event.target as HTMLElement;
      if (target.classList.contains('close-tab')) {
        event.stopPropagation();
        void closeFile(filePath);
        return;
      }
      if (filePath !== activeFile) void activateFile(filePath);
      else editor.focus();
    });
    tabBar.appendChild(tab);
  }
}

/** The project folder as the first row of the tree. */
function projectRoot(): FileNode | null {
  return project && { name: fileName(project.path), path: project.path, isDirectory: true, children: project.files };
}

function refreshTree(): void {
  renderFileTree(projectRoot(), activeFile);
}

/** One spelling per file: two tabs on the same file would overwrite each other. */
function knownPath(filePath: string): string {
  return openFiles.find((open) => isSamePath(open, filePath)) ?? findInTree(filePath) ?? cleanPath(filePath);
}

async function openFile(requested: string): Promise<void> {
  const filePath = knownPath(requested);
  if (!/\.(tex|bib|sty|cls|txt)$/i.test(filePath)) {
    addLog(`Cannot edit ${fileName(filePath)} in the text editor.`, 'warning');
    return;
  }
  if (openFiles.includes(filePath)) {
    await activateFile(filePath);
    return;
  }
  try {
    const content = await window.aktext.readFile(filePath);
    fileContents.set(filePath, content);
    onDisk.set(filePath, content);
  } catch (error) {
    addLog(`Could not open ${fileName(filePath)}: ${messageFor(error)}`, 'error');
    return;
  }

  await saveActiveFile();
  openFiles.push(filePath);
  activeFile = filePath;
  revealInTree(filePath);
  suppressSave = true;
  setEditorContent(fileContents.get(filePath) ?? '');
  suppressSave = false;
  setActivePath(`${fileName(filePath)} — AKTeX`);
  renderTabs();
  refreshTree();
  void refreshOutlineNow();
  editor.focus();
}

async function activateFile(filePath: string): Promise<void> {
  if (filePath === activeFile) {
    revealInTree(filePath);
    refreshTree();
    return;
  }
  await saveActiveFile();
  let content = fileContents.get(filePath);
  if (content === undefined) {
    try {
      content = await window.aktext.readFile(filePath);
      fileContents.set(filePath, content);
      onDisk.set(filePath, content);
    } catch (error) {
      addLog(`Could not open ${fileName(filePath)}: ${messageFor(error)}`, 'error');
      void closeFile(filePath);
      return;
    }
  }
  activeFile = filePath;
  revealInTree(filePath);
  suppressSave = true;
  setEditorContent(content);
  suppressSave = false;
  setActivePath(`${fileName(filePath)} — AKTeX`);
  renderTabs();
  refreshTree();
  void refreshOutlineNow();
  editor.focus();
  reloadIfChanged();
}

async function closeFile(filePath: string): Promise<void> {
  const index = openFiles.indexOf(filePath);
  if (index < 0) return;
  if (filePath === activeFile) await saveActiveFile();
  openFiles.splice(index, 1);
  fileContents.delete(filePath);
  onDisk.delete(filePath);
  unsaved.delete(filePath);

  if (filePath !== activeFile) {
    renderTabs();
    return;
  }

  const next = openFiles[Math.min(index, openFiles.length - 1)] ?? null;
  activeFile = null;
  if (next) {
    await activateFile(next);
  } else {
    suppressSave = true;
    setEditorContent('% Welcome to AKTeX\n% Open a project folder to start writing.\n');
    suppressSave = false;
    setActivePath('Untitled — AKTeX');
    renderTabs();
    refreshTree();
    void refreshOutlineNow();
    updateSyncButtons();
  }
}

function queueSave(): void {
  if (!activeFile || suppressSave) return;
  fileContents.set(activeFile, getEditorContent());
  unsaved.add(activeFile);
  if (saveTimer !== null) window.clearTimeout(saveTimer);
  saveTimer = window.setTimeout(() => { void saveActiveFile(); }, 550);
}

async function saveActiveFile(): Promise<void> {
  if (activeFile) await saveFile(activeFile);
}

/** Write a file if it has unsaved edits, after any write still under way. */
function saveFile(filePath: string): Promise<void> {
  saving = saving.then(async () => {
    const content = fileContents.get(filePath);
    if (content === undefined || !unsaved.delete(filePath)) return;
    try {
      const otherVersion = await window.aktext.saveFile(filePath, content, onDisk.get(filePath) ?? '');
      if (otherVersion === null) onDisk.set(filePath, content);
      else showDiskVersion(filePath, otherVersion);
    } catch (error) {
      unsaved.add(filePath);
      addLog(`Could not save ${fileName(filePath)}: ${messageFor(error)}`, 'error');
    }
  });
  return saving;
}

/** Replace what AKTeX has of an open file with the version on disk. */
function showDiskVersion(filePath: string, content: string): void {
  onDisk.set(filePath, content);
  fileContents.set(filePath, content);
  unsaved.delete(filePath);
  const inFront = filePath === activeFile;
  if (inFront) {
    suppressSave = true;
    replaceEditorContent(content);
    suppressSave = false;
  }
  refreshOutlineDebounced();
  toast(`Loaded ${fileName(filePath)} again: another program changed it.${inFront ? ' Ctrl+Z brings your version back.' : ''}`, 'info', 6000);
}

/**
 * Reload the file in front if Git or another program changed it. One with edits
 * is left for `file:save` to ask about; other tabs are checked when they open.
 */
function reloadIfChanged(): void {
  // Between saves, so a file AKTeX is still writing is never read halfway.
  saving = saving.then(async () => {
    const filePath = activeFile;
    if (!filePath) return;
    const content = await window.aktext.readFile(filePath).catch(() => null); // deleted: the tab keeps its text
    if (content === null || filePath !== activeFile || unsaved.has(filePath) || content === onDisk.get(filePath)) return;
    showDiskVersion(filePath, content);
  });
}

/** False, with a message, when some edits could not be saved. */
async function saveAllFiles(): Promise<boolean> {
  for (const filePath of [...unsaved]) await saveFile(filePath);
  if (unsaved.size === 0) return true;
  const names = [...unsaved].map(fileName).join(', ');
  toast(`Could not save ${names}, so this project stays open. Fix the problem, or close the tab to drop its edits.`, 'error', 8000);
  return false;
}

// ── Outline ──────────────────────────────────────────────────────────────────

function outlineCollapsed(): boolean {
  return document.getElementById('outline-section')?.classList.contains('collapsed') ?? false;
}

function setOutlineCollapsed(collapsed: boolean, persist = true): void {
  const section = document.getElementById('outline-section');
  const splitter = document.getElementById('outline-splitter');
  const button = document.getElementById('btn-outline-collapse');
  if (!section) return;
  section.classList.toggle('collapsed', collapsed);
  splitter?.classList.toggle('hidden', collapsed);
  if (button) {
    button.innerHTML = icon(collapsed ? 'chevron-right' : 'chevron-down', 13);
    button.title = collapsed ? 'Expand outline' : 'Collapse outline';
    button.setAttribute('aria-label', button.title);
    button.setAttribute('aria-expanded', String(!collapsed));
  }
  if (persist) persistOutlineCollapsed(collapsed);
}

async function refreshOutlineNow(): Promise<void> {
  const rootFile = project?.mainFile ?? activeFile;
  if (!rootFile) {
    outlineEntries = [];
    const count = document.getElementById('outline-count');
    if (count) count.textContent = '';
    renderOutline(outlineContent, [], selectOutlineEntry);
    return;
  }
  // Prefer the in-memory buffer for any open (possibly unsaved) file so the
  // outline stays live while editing; fall back to disk for the rest.
  const reader = (filePath: string): Promise<string> => {
    const normalized = filePath.replace(/\\/g, '/').toLowerCase();
    const open = openFiles.find((candidate) => candidate.replace(/\\/g, '/').toLowerCase() === normalized);
    // A tab in the background without edits may be older than its file.
    if (open && (open === activeFile || unsaved.has(open))) return Promise.resolve(fileContents.get(open) ?? '');
    return window.aktext.readFile(filePath);
  };
  try {
    outlineEntries = await buildProjectOutline(rootFile, reader);
  } catch {
    outlineEntries = [];
  }
  const count = document.getElementById('outline-count');
  if (count) count.textContent = outlineEntries.length ? String(outlineEntries.length) : '';
  renderOutline(outlineContent, outlineEntries, selectOutlineEntry);
}

async function selectOutlineEntry(entry: OutlineEntry): Promise<void> {
  if (!entry.file) return;
  await openFile(entry.file);
  revealEditorLine(entry.line);
  editor.focus();
}

function refreshOutlineDebounced(): void {
  if (outlineTimer !== null) window.clearTimeout(outlineTimer);
  outlineTimer = window.setTimeout(() => {
    outlineTimer = null;
    void refreshOutlineNow();
  }, 420);
}

function initOutline(): void {
  const state = restoreCollapsedState();
  setOutlineCollapsed(state.outline, false);
  const collapse = document.getElementById('btn-outline-collapse');
  collapse?.addEventListener('click', () => setOutlineCollapsed(!outlineCollapsed()));
  wireOutlineSelection(outlineContent, (entry) => { void selectOutlineEntry(entry); });
  void refreshOutlineNow();
}

// ── Workspace / project ──────────────────────────────────────────────────────

async function acceptProject(payload: ProjectPayload): Promise<void> {
  await saveAllFiles(); // anything typed while a folder was being chosen
  setHomeVisible(false);
  closePdf();
  project = payload;
  activeFile = null;
  activePdf = null;
  pendingPdfTarget = null;
  openFiles.length = 0;
  fileContents.clear();
  onDisk.clear();
  unsaved.clear();
  resetFileTree();
  refreshTree();
  addLog(`Opened project: ${payload.path}`);
  if (payload.mainFile) {
    await openFile(payload.mainFile);
  } else {
    suppressSave = true;
    setEditorContent('% Create a main.tex file to begin.\n');
    suppressSave = false;
    setActivePath(`${fileName(payload.path)} — AKTeX`);
    renderTabs();
    void refreshOutlineNow();
  }
  updatePdfInfo(getPdfState());
}

/** Open the given project, or let the user choose a folder. */
async function openProject(directory?: string): Promise<void> {
  if (!await saveAllFiles()) return;
  try {
    const payload = await window.aktext.openProject(directory);
    if (payload) await acceptProject(payload);
  } catch (error) {
    toast(`Could not open ${directory ?? 'the project'}. It may have been moved or deleted.`, 'error', 6000);
    addLog(`Could not open the project: ${messageFor(error)}`, 'error');
  }
}

async function createProject(): Promise<void> {
  if (!await saveAllFiles()) return;
  const created = await askUntilAccepted({
    title: 'New project',
    hint: 'Next, choose the folder to put it in.',
    confirm: 'Next',
    value: '',
  }, (name) => window.aktext.createProject(name));
  if (created) await openProject(created);
}

async function importProject(): Promise<void> {
  if (!await saveAllFiles()) return;
  try {
    const payload = await window.aktext.importZip();
    if (!payload) return;
    await acceptProject(payload);
    addLog('Imported project archive successfully.');
  } catch (error) {
    toast(`Could not import the ZIP: ${messageFor(error)}`, 'error', 6000);
  }
}

// ── Homepage ─────────────────────────────────────────────────────────────────

/** The homepage covers the workspace, so an open project stays as it was. */
function setHomeVisible(visible: boolean): void {
  home.hidden = !visible;
  required<HTMLElement>('app').classList.toggle('at-home', visible);
  for (const id of ['workspace', 'log-splitter', 'log-panel']) required<HTMLElement>(id).inert = visible;
}

function showProjects(projects: KnownProject[]): void {
  renderProjects(projects, project?.path ?? null, {
    onOpen: (directory) => {
      if (directory === project?.path) setHomeVisible(false);
      else void openProject(directory);
    },
    onRemove: (directory) => { void window.aktext.removeProject(directory).then(showProjects); },
  });
}

/** The logo goes to the homepage, and back when a project is open. */
async function toggleHome(): Promise<void> {
  if (!home.hidden) {
    if (project) setHomeVisible(false);
    return;
  }
  setHomeVisible(true);
  await saveAllFiles();
  showProjects(await window.aktext.listProjects());
}

async function refreshProject(): Promise<void> {
  try {
    const payload = await window.aktext.refreshProject();
    if (!payload || payload.path !== project?.path) return; // another project was opened meanwhile
    project = payload;
    refreshTree();
  } catch (error) {
    addLog(`Could not refresh the project tree: ${messageFor(error)}`, 'error');
  }
}

// ── Compile / PDF ────────────────────────────────────────────────────────────

async function compileDocument(): Promise<void> {
  const compileButton = required<HTMLButtonElement>('btn-compile');
  if (compileButton.disabled) return; // Ctrl+Enter while a compile is running
  if (!activeFile || !activeFile.toLowerCase().endsWith('.tex')) {
    addLog('Open a .tex document before compiling.', 'error');
    return;
  }
  compileButton.disabled = true;
  await saveActiveFile();
  await refreshProject(); // the main document may have been written since the last look
  const target = project?.mainFile ?? activeFile;
  const mainFile = target.toLowerCase().endsWith('.tex') ? target : activeFile;
  clearLog();
  openLog();
  setLogTab('output');
  addLog(`Compiling ${fileName(mainFile)}…`);
  if (compilerWarning) addLog(compilerWarning, 'warning'); // may explain an error below
  required<HTMLButtonElement>('btn-stop').disabled = false;
  compiledProject = project?.path ?? null;
  stopRequested = false;
  window.aktext.compile(mainFile);
}

async function showPdf(pdfPath: string): Promise<void> {
  try {
    activePdf = pdfPath;
    const state = await loadPdf(pdfPath);
    updatePdfInfo(state);
    updateSyncButtons();
  } catch (error) {
    addLog(`Could not load PDF preview: ${messageFor(error)}`, 'error');
  }
}

function updatePdfInfo(state: PdfViewState): void {
  const pageInfo = document.getElementById('pdf-page-info');
  if (pageInfo) pageInfo.textContent = state.pages ? `${state.page} / ${state.pages}` : '';
  const zoom = document.getElementById('zoom-level');
  if (zoom) zoom.textContent = `${Math.round(state.scale * 100)}%`;
  const hint = document.getElementById('pdf-sync-hint');
  if (hint) {
    if (pendingPdfTarget) {
      hint.textContent = 'Position set — click “To code” or double-click';
      hint.classList.add('armed');
    } else {
      hint.textContent = activePdf ? 'Click PDF once, then “To code”' : '';
      hint.classList.remove('armed');
    }
  }
  updateSyncButtons();
}

function updateSyncButtons(): void {
  const codeToPdf = document.getElementById('btn-code-to-pdf') as HTMLButtonElement | null;
  if (codeToPdf) codeToPdf.disabled = !(activeFile && activeFile.toLowerCase().endsWith('.tex') && activePdf);
  const pdfToCode = document.getElementById('btn-pdf-to-code') as HTMLButtonElement | null;
  if (pdfToCode) pdfToCode.disabled = !(pendingPdfTarget && activePdf);
}

// ── SyncTeX ──────────────────────────────────────────────────────────────────

function syncSelectionToPdf(): void {
  if (!activeFile || !activeFile.toLowerCase().endsWith('.tex')) {
    toast('Open a .tex file before syncing to the PDF.', 'error');
    return;
  }
  if (!activePdf) {
    toast('Compile the document first, then sync to the PDF.', 'error');
    return;
  }

  const selection = getEditorSelection();
  let target = selection;
  if (selection.empty) {
    // A bare cursor highlights its whole source line.
    const line = selection.fromLine;
    target = { ...selection, fromCh: 0, toCh: getLineText(line).length };
  }
  pendingSyncText = target.text || getLineText(target.fromLine);
  window.aktext.syncToPdf(activePdf, activeFile, target.fromLine, target.fromCh, target.toLine, target.toCh);
}

function syncPdfToCode(): void {
  if (!pendingPdfTarget) {
    toast('Click once in the PDF to set the target, then click “To code”.');
    return;
  }
  if (!activePdf) {
    toast('Compile the document first.', 'error');
    return;
  }
  window.aktext.syncToEditor(activePdf, pendingPdfTarget.page, pendingPdfTarget.x, pendingPdfTarget.y);
}

function handlePdfClick(page: number, x: number, y: number): void {
  pendingPdfTarget = { page, x, y };
  showSyncMarker(page, x, y, 0);
  updatePdfInfo(getPdfState());
}

function handlePdfDoubleClick(page: number, x: number, y: number): void {
  pendingPdfTarget = { page, x, y };
  updatePdfInfo(getPdfState());
  syncPdfToCode();
}

// ── Context menu ─────────────────────────────────────────────────────────────

function showContextMenu(x: number, y: number, node: FileNode, createOnly = false): void {
  contextFile = node;
  // The project folder itself cannot be renamed or deleted from here.
  contextMenu.classList.toggle('create-only', createOnly || node.path === project?.path);
  contextMenu.style.left = `${x}px`;
  contextMenu.style.top = `${y}px`;
  contextMenu.style.display = 'block';
}

function hideContextMenu(): void {
  contextMenu.style.display = 'none';
  contextFile = null;
}

async function executeContextAction(action: string): Promise<void> {
  const node = contextFile;
  hideContextMenu();
  if (!node || !project) return;
  if (action === 'new' || action === 'new-folder') {
    const folder = node.isDirectory ? node.path : node.path.replace(/[\\/][^\\/]*$/, '');
    await createEntry(action === 'new' ? 'file' : 'folder', folder);
  }
  if (action === 'rename') await renameEntry(node);
  if (action === 'delete') await deleteEntry(node);
}

async function deleteEntry(node: FileNode): Promise<void> {
  try {
    if (!await window.aktext.deleteFile(node.path)) return;
    for (const filePath of openFiles.filter((open) => isWithin(open, node.path))) {
      unsaved.delete(filePath); // closing its tab must not write it back
      await closeFile(filePath);
    }
  } catch (error) {
    toast(`Could not delete ${node.name}: ${messageFor(error)}`, 'error', 6000);
  }
  await refreshProject();
}

/** Ask for a name until `attempt` accepts it. Null when the user cancels. */
async function askUntilAccepted(
  options: NamePromptOptions,
  attempt: (name: string) => Promise<CreateResult | null>,
): Promise<string | null> {
  for (;;) {
    const name = await askName(options);
    const result = name ? await attempt(name) : null;
    if (!name || !result) return null;
    if ('path' in result) return result.path;
    options = { ...options, value: name, error: result.error };
  }
}

async function createEntry(kind: 'file' | 'folder', directory: string): Promise<void> {
  if (!project) return;
  const isFile = kind === 'file';
  const location = `${fileName(project.path)}${directory.slice(project.path.length)}`.replace(/\\/g, '/');
  const created = await askUntilAccepted({
    title: isFile ? 'New file' : 'New folder',
    hint: `Will be created in ${location}.`,
    confirm: 'Create',
    value: isFile ? 'untitled.tex' : '',
  }, (name) => isFile ? window.aktext.createFile(directory, name) : window.aktext.createFolder(directory, name));
  if (!created) return;
  revealInTree(created);
  await refreshProject();
  if (isFile) await openFile(created);
}

/** Point everything that is open at the new path of a renamed file or folder. */
function moveOpenFiles(from: string, to: string): void {
  const moved = (filePath: string): string => isWithin(filePath, from) ? to + filePath.slice(from.length) : filePath;
  const edits = [...unsaved];
  openFiles.splice(0, openFiles.length, ...openFiles.map(moved));
  for (const texts of [fileContents, onDisk]) {
    const entries = [...texts];
    texts.clear();
    entries.forEach(([filePath, content]) => texts.set(moved(filePath), content));
  }
  unsaved.clear();
  edits.forEach((filePath) => unsaved.add(moved(filePath)));
  if (activeFile) activeFile = moved(activeFile);
  if (activePdf) activePdf = moved(activePdf);
}

async function renameEntry(node: FileNode): Promise<void> {
  const renamed = await askUntilAccepted({
    title: node.isDirectory ? 'Rename folder' : 'Rename file',
    hint: 'Commands such as \\input that use the old name are not changed.',
    confirm: 'Rename',
    value: node.name,
  }, async (name) => {
    // A tab can outlive its file, and may then hold the only copy of its text.
    const target = node.path.slice(0, -node.name.length) + name;
    if (openFiles.some((open) => isWithin(open, target) && !isWithin(open, node.path))) {
      return { error: `“${name}” is already open in a tab.` };
    }
    // Takes its turn among the saves, so none of them writes to the old path meanwhile.
    const rename = saving.then(async () => {
      const result = await window.aktext.renameFile(node.path, name);
      if ('path' in result) moveOpenFiles(node.path, result.path);
      return result;
    });
    saving = rename.then(() => undefined, () => undefined);
    return rename;
  });
  if (!renamed) return;
  await saveActiveFile(); // a save that came due during the rename still had the old path
  if (activeFile) setActivePath(`${fileName(activeFile)} — AKTeX`);
  renderTabs();
  revealInTree(activeFile && isWithin(activeFile, renamed) ? activeFile : renamed);
  await refreshProject();
  void refreshOutlineNow();
}

// ── Tool actions ─────────────────────────────────────────────────────────────

function insertFormula(latex: string): void {
  // Inside a formula, a second pair of math signs would end it.
  const formula = isInMath(getEditorContent(), getCursorOffset()) && !latex.startsWith('\\begin{') ? parseDelimited(latex) : null;
  if (formula) insertTextAtCursor(formula.body.trim());
  else if (latex.startsWith('\\[') || latex.startsWith('\\begin{')) insertBlockAtCursor(latex);
  else insertTextAtCursor(latex);
  editor.focus();
  ensurePackages(latex);
}

/** The selected formula, else the one at the cursor, else the first on its line. */
function formulaAtSelection(): Formula | null {
  const selection = getEditorSelection();
  if (!selection.empty) return formulaFromSelection(selection.text);
  return findMathAt(getEditorContent(), getCursorOffset()) ?? findFirstMath(getLineText(getCursorLine()));
}

/**
 * Loads the packages that inserted LaTeX needs and the document does not have, so
 * the user never has to. They go into the file with the \begin{document}.
 */
function ensurePackages(latex: string): void {
  if (missingPackages(latex, '').length === 0) return;
  // In turn with the saves, because this may write the main file.
  saving = saving.then(async () => {
    const text = getEditorContent();
    const main = project?.mainFile ? knownPath(project.mainFile) : null;
    const ownClass = activeFile && documentStart(text) !== null ? documentClass(text) : null;
    const files = new Set<string>();
    if (activeFile && ownClass !== null && ownClass !== 'subfiles') files.add(activeFile);
    // A standalone picture compiles alone, and also as part of the main document.
    if (main && (files.size === 0 || ownClass === 'standalone')) files.add(main);
    for (const filePath of files) await addPackages(filePath, latex);
  });
}

/** Only for `ensurePackages`: must run between the saves. */
async function addPackages(filePath: string, latex: string): Promise<void> {
  const readOpen = async (file: string): Promise<string> => {
    const known = knownPath(file);
    if (known === activeFile) return getEditorContent();
    return unsaved.has(known) ? fileContents.get(known) ?? '' : window.aktext.readFile(known);
  };
  let names: string[] = [];
  try {
    const source = await readOpen(filePath);
    const readOwn = async (file: string): Promise<string> => (findInTree(file) ? readOpen(file) : ''); // skips LaTeX's own packages
    const preamble = await readPreamble(source, filePath.replace(/[\\/][^\\/]*$/, ''), readOwn);
    names = missingPackages(latex, preamble);
    if (names.length === 0) return;

    const inFront = filePath === activeFile;
    const lines = packageLines(inFront ? getEditorContent() : source, names, preamble);
    if (!lines) throw new Error('it has no \\begin{document}');
    if (inFront) {
      insertQuietly(lines.offset, lines.text);
    } else {
      const updated = source.slice(0, lines.offset) + lines.text + source.slice(lines.offset);
      const known = unsaved.has(filePath) ? onDisk.get(filePath) ?? '' : source;
      if (await window.aktext.saveFile(filePath, updated, known) !== null) throw new Error('another program changed it');
      // If its tab came to the front meanwhile, it reloads like after any outside change.
      if (filePath === activeFile) reloadIfChanged();
      else if (fileContents.has(filePath)) { // open, or being opened right now
        fileContents.set(filePath, updated);
        onDisk.set(filePath, updated);
        unsaved.delete(filePath);
      }
    }
    addLog(`Added ${names.map((name) => `\\usepackage{${name}}`).join(' and ')} to ${fileName(filePath)}.`);
  } catch (error) {
    toast(`Could not add ${names.join(', ') || 'the package'} to ${fileName(filePath)}: ${messageFor(error)}.`, 'error', 6000);
  }
}

/** Inserts what a generator made, on lines of its own. */
function insertGenerated(latex: string): void {
  insertBlockAtCursor(latex);
  ensurePackages(latex);
}

function insertSymbol(latex: string): void {
  const inMath = isInMath(getEditorContent(), getCursorOffset());
  // The space keeps a letter typed next from joining the command.
  insertTextAtCursor(inMath ? latex.replace(/[a-zA-Z]$/, '$& ') : `$${latex}$`);
  ensurePackages(latex);
}

function applyStyle(style: TextStyle): void {
  const text = getEditorContent();
  let problem = 'Select whole words, commands and formulas, and whole {…} groups.';
  const done = wrapSelection((from, to) => {
    const selected = text.slice(from, to);
    const braces = selected.replace(/\\[{}]/g, '').match(/[{}]/g) ?? [];
    let depth = 0;
    const isWhole = braces.every((brace) => (depth += brace === '{' ? 1 : -1) >= 0) && depth === 0;
    const inMath = isInMath(text, from);
    const before = text.slice(Math.max(0, from - 40), from);
    const cutsCommand = (/\\[a-zA-Z]+$/.test(selected) && /^(?:[a-zA-Z*]|\s*[[{])/.test(text.slice(to, to + 20)))
      || (/\\[a-zA-Z]+$/.test(before) && /^[a-zA-Z]/.test(selected));
    if (!isWhole || cutsCommand || inMath !== isInMath(text, to)) return null;
    const count = (command: string): number => selected.split(`\\${command}{`).length;
    if (/(?<!\\)&|\\\\|\\(?:item|verb|lstinline)(?![a-zA-Z])/.test(selected) || count('begin') !== count('end')) {
      problem = 'Select less: text without &, \\\\, \\item, \\verb or half of a \\begin…\\end.';
      return null;
    }
    const result = around(style, selected, inMath);
    if (typeof result === 'string') {
      problem = result;
      return null;
    }
    // x^\textcolor{red}{2} needs braces of its own.
    return inMath && /[\^_]\s*$/.test(before) ? { before: `{${result.before}`, after: `${result.after}}` } : result;
  });
  if (done) ensurePackages(style.command ?? '');
  else toast(problem, 'error');
}

function openInsertImage(): void {
  openImageInserter({
    projectPath: project?.path ?? null,
    onInsert: (latex) => {
      insertGenerated(latex);
      void refreshProject(); // the image was copied into figures/
    },
  });
}

// ── UI wiring ────────────────────────────────────────────────────────────────

function wireUi(): void {
  required<HTMLButtonElement>('btn-open-project').addEventListener('click', () => { void openProject(); });
  required<HTMLButtonElement>('btn-import-zip').addEventListener('click', () => { void importProject(); });
  required<HTMLButtonElement>('btn-export-zip').addEventListener('click', () => {
    void window.aktext.exportZip().then((exported) => {
      if (exported) addLog('Project exported as a ZIP archive.', 'info');
    });
  });
  required<HTMLButtonElement>('btn-save').addEventListener('click', () => { void saveActiveFile(); });
  required<HTMLButtonElement>('btn-compile').addEventListener('click', () => { void compileDocument(); });
  required<HTMLButtonElement>('btn-stop').addEventListener('click', () => {
    stopRequested = true;
    window.aktext.stopCompile();
  });
  required<HTMLButtonElement>('btn-new').addEventListener('click', () => {
    const folder = getTargetFolder();
    if (folder) void createEntry('file', folder);
    else void openProject();
  });
  const addButton = required<HTMLButtonElement>('btn-tree-new');
  addButton.addEventListener('click', (event) => {
    const folder = getTargetFolder();
    if (!folder) {
      toast('Open a project first.');
      return;
    }
    event.stopPropagation(); // the document's click handler closes the menu
    const button = addButton.getBoundingClientRect();
    showContextMenu(button.left, button.bottom + 4, { name: fileName(folder), path: folder, isDirectory: true }, true);
  });
  required<HTMLButtonElement>('btn-find').addEventListener('click', () => openFind());
  required<HTMLButtonElement>('btn-settings').addEventListener('click', openSettings);
  required<HTMLButtonElement>('wordmark').addEventListener('click', () => { void toggleHome(); });
  required<HTMLButtonElement>('btn-home-open').addEventListener('click', () => { void openProject(); });
  required<HTMLButtonElement>('btn-home-new').addEventListener('click', () => { void createProject(); });
  required<HTMLButtonElement>('btn-home-import').addEventListener('click', () => { void importProject(); });

  required<HTMLButtonElement>('btn-zoom-out').addEventListener('click', () => updatePdfInfo(zoomOut()));
  required<HTMLButtonElement>('btn-zoom-in').addEventListener('click', () => updatePdfInfo(zoomIn()));
  required<HTMLElement>('zoom-level').addEventListener('click', () => updatePdfInfo(resetZoom()));
  required<HTMLButtonElement>('btn-fit-width').addEventListener('click', () => updatePdfInfo(fitWidth()));
  required<HTMLButtonElement>('btn-fit-page').addEventListener('click', () => updatePdfInfo(fitPage()));

  required<HTMLButtonElement>('btn-code-to-pdf').addEventListener('click', syncSelectionToPdf);
  required<HTMLButtonElement>('btn-pdf-to-code').addEventListener('click', syncPdfToCode);

  required<HTMLButtonElement>('btn-editor-undo').addEventListener('click', () => { undo(); editor.focus(); });
  required<HTMLButtonElement>('btn-editor-redo').addEventListener('click', () => { redo(); editor.focus(); });
  required<HTMLButtonElement>('btn-formula-editor').addEventListener('click', () => {
    openFormulaEditor({ onInsert: insertFormula });
  });
  required<HTMLButtonElement>('btn-formula-viewer').addEventListener('click', (event) => {
    openFormulaViewer(formulaAtSelection(), event.currentTarget as HTMLElement);
  });
  required<HTMLButtonElement>('btn-image').addEventListener('click', openInsertImage);
  required<HTMLButtonElement>('btn-table').addEventListener('click', () => openTableGenerator(insertGenerated));
  required<HTMLButtonElement>('btn-plot').addEventListener('click', () => openPlotGenerator(insertGenerated));
  required<HTMLButtonElement>('btn-code').addEventListener('click', () => openCodeGenerator(insertGenerated));
  required<HTMLButtonElement>('btn-style').addEventListener('click', (event) => {
    toggleStylePanel(event.currentTarget as HTMLElement, applyStyle);
  });
  required<HTMLButtonElement>('btn-symbols').addEventListener('click', (event) => {
    toggleSymbolPicker(event.currentTarget as HTMLElement, insertSymbol);
  });

  document.querySelector('.traffic.close')?.addEventListener('click', () => window.aktext.closeWindow());
  document.querySelector('.traffic.min')?.addEventListener('click', () => window.aktext.minimizeWindow());
  document.querySelector('.traffic.max')?.addEventListener('click', () => window.aktext.maximizeWindow());

  contextMenu.addEventListener('click', (event) => {
    const target = event.target;
    if (target instanceof HTMLButtonElement) void executeContextAction(target.dataset.action ?? '');
  });

  document.addEventListener('click', hideContextMenu);
  window.addEventListener('focus', reloadIfChanged);
  document.addEventListener('keydown', (event) => {
    if (!home.hidden) return; // these all act on the workspace behind the homepage
    if (event.ctrlKey && event.key === 'Enter') { event.preventDefault(); void compileDocument(); }
    if (event.ctrlKey && event.key.toLowerCase() === 's') { event.preventDefault(); void saveActiveFile(); }
    if (event.ctrlKey && event.key.toLowerCase() === 'f') { event.preventDefault(); openFind(); }
    if (event.ctrlKey && (event.key === '=' || event.key === '+')) { event.preventDefault(); updatePdfInfo(zoomIn()); }
    if (event.ctrlKey && event.key === '-') { event.preventDefault(); updatePdfInfo(zoomOut()); }
    if (event.ctrlKey && event.key === '0') { event.preventDefault(); updatePdfInfo(resetZoom()); }
    if (event.ctrlKey && event.altKey && event.key.toLowerCase() === 'j') { event.preventDefault(); syncSelectionToPdf(); }
    if (event.ctrlKey && event.altKey && event.key.toLowerCase() === 'k') { event.preventDefault(); syncPdfToCode(); }
    if (event.key === 'Escape') hideContextMenu();
  });
}

// ── Initialisation ───────────────────────────────────────────────────────────

async function initialise(): Promise<void> {
  installIconSprite();
  initSplash();
  initLayout();
  initLogPanel();

  editor = initEditor(
    editorElement,
    '% Welcome to AKTeX\n% Open a project folder to start writing.\n',
    {
      onChange: () => {
        queueSave();
        refreshOutlineDebounced();
      },
      onSelectionChange: () => updateSyncButtons(),
    },
  );

  // Hover-to-preview, only while the mouse is over the formula itself.
  let hoverTimer: number | null = null;
  let hovered: MathRange | null = null;
  const clearHover = (): void => {
    if (hoverTimer !== null) window.clearTimeout(hoverTimer);
    hoverTimer = null;
    hovered = null;
    hideFormulaHover();
  };
  editorElement.addEventListener('mousemove', (event) => {
    const offset = getOffsetAtCoords(event.clientX, event.clientY);
    if (hovered && offset !== null && offset >= hovered.from && offset < hovered.to) return;
    clearHover();
    if (offset === null) return;
    hoverTimer = window.setTimeout(() => {
      hoverTimer = null;
      hovered = findMathAt(getEditorContent(), offset);
      if (hovered) showFormulaHover(hovered.latex, hovered.display, event.clientX, event.clientY);
    }, 280);
  });
  editorElement.addEventListener('mouseleave', clearHover);
  editorElement.addEventListener('keydown', clearHover);
  editorElement.addEventListener('wheel', clearHover, { passive: true });

  initFileTree(treeContent, {
    onOpenFile: (filePath) => { void openFile(filePath); },
    onContextMenu: (event, node) => showContextMenu(event.clientX, event.clientY, node),
  });
  initOutline();
  wireUi();

  setPageChangeHandler((page, pages) => updatePdfInfo({ page, pages, scale: getPdfState().scale }));
  setZoomChangeHandler((state) => updatePdfInfo(state));
  setSyncTexHandlers({
    onClick: handlePdfClick,
    onDoubleClick: handlePdfDoubleClick,
  });

  window.aktext.onCompileLog(addLog);
  window.aktext.onCompileDone((pdfPath, success) => {
    required<HTMLButtonElement>('btn-compile').disabled = false;
    required<HTMLButtonElement>('btn-stop').disabled = true;
    if ((project?.path ?? null) !== compiledProject) return; // another project was opened meanwhile
    void refreshProject(); // the tree does not know the new PDF yet
    if (success && pdfPath) {
      addLog(`✓ Compilation successful — Output: ${fileName(pdfPath)}`, 'info');
      void showPdf(pdfPath);
    } else if (!stopRequested) {
      addLog('✗ Compilation failed. See errors above.', 'error');
      openLog();
      setLogTab('problems');
    }
  });

  const setCompilerStatus = ({ available, label, warning }: CompilerStatus): void => {
    // The status arrives more than once; the warning is news only the first time.
    if (warning && warning !== compilerWarning) toast(`${warning} Open Settings (the gear button) to change this or try again.`, 'error', 15000);
    compilerWarning = warning;
    required<HTMLElement>('compiler-label').textContent = label;
    required<HTMLElement>('status-dot').className = `status-dot ${available ? 'ready' : 'error'}`;
  };
  window.aktext.onCompilerStatus(setCompilerStatus);
  void window.aktext.getCompilerStatus().then(setCompilerStatus);

  window.aktext.onSyncToEditor((file, line) => {
    pendingPdfTarget = null;
    clearSyncMarker();
    void openFile(file).then(() => {
      revealEditorLine(line);
      editor.focus();
    });
    updatePdfInfo(getPdfState());
  });

  window.aktext.onSyncTexFailed((message) => toast(message, 'error'));

  window.aktext.onPdfPosition((position: PdfSyncPosition) => {
    const sourceText = pendingSyncText ?? undefined;
    pendingSyncText = null;
    void scrollToPosition(position.page, position.x, position.y, position.boxes, sourceText)
      .then(() => updatePdfInfo(getPdfState()));
  });

  renderTabs();
  updateSyncButtons();

  try {
    const initial = await window.aktext.getInitialProject();
    if (initial) await acceptProject(initial);
    else await toggleHome();
  } catch (error) {
    addLog(`Could not open the startup project: ${messageFor(error)}`, 'error');
  }
}

void initialise();
