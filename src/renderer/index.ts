// AKTeX — renderer orchestration. Electron is deliberately accessed only through preload.
import { EditorView } from '@codemirror/view';
import {
  FileMode,
  getCursorLine,
  getCursorOffset,
  getEditorContent,
  getEditorSelection,
  getLineText,
  getOffsetAtCoords,
  getSelectionRange,
  initEditor,
  insertBlockAtCursor,
  insertQuietly,
  insertTextAtCursor,
  openFind,
  redo,
  replaceEditorContent,
  replaceText,
  revealEditorLine,
  setEditorContent,
  setEditorMode,
  undo,
  wrapSelection,
} from './editor/editor';
import { Formula, MathRange, findFirstMath, findMathAt, formulaFromSelection, isInMath, parseDelimited } from './editor/math';
import { TexFile, findDocument, isDocument } from './editor/documents';
import { changeHeading, hasChapters, headingAt } from './editor/headings';
import { InsertionKind, findInsertion, typedText } from './editor/insertions';
import { findLink } from './editor/links';
import { addItem, makeList } from './editor/lists';
import { TextEdit, braceDepth, whyNotText } from './editor/places';
import { documentClass, documentStart, missingPackages, packageLines, readPreamble } from './editor/packages';
import {
  clearSyncMarker,
  closePdf,
  fitPage,
  fitWidth,
  getPdfData,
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
import { initLayout, persistOutlineCollapsed, restoreOutlineCollapsed } from './ui/layout';
import { addLog, clearLog, hasLogLink, initLogPanel, LogType, openLog, problemCount, setLogTab } from './ui/logpanel';
import { OutlineEntry, buildProjectOutline, renderOutline, wireOutlineSelection } from './ui/outline';
import { hideFormulaHover, openFormulaEditor, openFormulaViewer, showFormulaHover } from './ui/formula';
import { openImageInserter } from './ui/image-insert';
import { hideImage, showImage } from './ui/image-preview';
import { hidePdfTab, movePdfTab, showPdfTab, zoomPdfTab } from './pdf/pdf-tab';
import { InsertTarget } from './ui/insert-dialog';
import { openTableGenerator } from './ui/table-insert';
import { openPlotGenerator } from './ui/plot-insert';
import { openCodeGenerator } from './ui/code-insert';
import { toggleBuildFiles } from './ui/build-files';
import { BOLD, ITALIC, TextStyle, UNDERLINE, restyle, toggleColorPanel, toggleFontPanel, toggleHighlightPanel } from './ui/text-style';
import { toggleTitlePanel } from './ui/titles';
import { toggleListPanel } from './ui/lists';
import { openLinkInserter } from './ui/link-insert';
import { TREE_COLORS, moveTreeColors, setTreeColor, treeColor } from './ui/tree-colors';
import { toggleSymbolPicker } from './ui/symbols';
import {
  FileNode,
  cleanPath,
  filesInTree,
  findInTree,
  getTargetFolder,
  iconForFile,
  initFileTree,
  isImage,
  isPdf,
  isSamePath,
  isViewOnly,
  isWithin,
  renderFileTree,
  resetFileTree,
  revealInTree,
  setDocuments,
} from './ui/filetree';
import { NamePromptOptions, askName } from './ui/name-prompt';
import { KnownProject, renderProjects } from './ui/home';
import { openSettings } from './ui/settings';


interface ProjectPayload { path: string; files: FileNode[]; mainFile: string | null; }
interface AboutDetails { version: string; windows: string; compiler: string; }
interface Look { style: string | null; windowButtons: string | null; }
interface CompilerStatus { available: boolean; label: string; directory: string | null; chosen: string | null; warning: string | null; }
type CreateResult = { path: string } | { error: string };
type OpenedFile = { text: string; isUtf8: boolean } | { error: string };
interface ImagePickResult { path: string; name: string; }
interface ImageImportResult { absolutePath: string; relativePath: string; }

interface AKTeXApi {
  compile(mainFile: string): void;
  stopCompile(): void;
  onCompileLog(callback: (line: string, type: LogType, run?: number) => void): void;
  onCompileDone(callback: (pdfPath: string | null, success: boolean) => void): void;
  onCompilerStatus(callback: (status: CompilerStatus) => void): void;
  getCompilerStatus(): Promise<CompilerStatus>;
  chooseCompiler(): Promise<string | null>;
  detectCompiler(): Promise<void>;
  syncToPdf(pdfPath: string, file: string, startLine: number, startCh: number, endLine: number, endCh: number): void;
  syncToEditor(pdfPath: string, page: number, x: number, y: number): void;
  onSyncToEditor(callback: (file: string, line: number) => void): void;
  onProblem(callback: (message: string) => void): void;
  onSyncTexFailed(callback: (message: string) => void): void;
  onPdfPosition(callback: (position: PdfSyncPosition) => void): void;
  openProject(directory?: string): Promise<ProjectPayload | null>;
  createProject(name: string): Promise<CreateResult | null>;
  listProjects(): Promise<KnownProject[]>;
  removeProject(directory: string): Promise<KnownProject[]>;
  refreshProject(): Promise<ProjectPayload | null>;
  getInitialProject(): Promise<ProjectPayload | null>;
  openFile(filePath: string): Promise<OpenedFile>;
  readFile(filePath: string): Promise<string>;
  readBinaryFile(filePath: string): Promise<Uint8Array>;
  saveFile(filePath: string, content: string, known: string): Promise<string | null>;
  createFile(directory: string, name: string): Promise<CreateResult>;
  createFolder(directory: string, name: string): Promise<CreateResult>;
  renameFile(filePath: string, name: string): Promise<CreateResult>;
  deleteFile(filePath: string): Promise<boolean>;
  savePdf(name: string, bytes: Uint8Array): Promise<string | null>;
  pickImage(): Promise<ImagePickResult | null>;
  importImage(sourcePath: string, projectPath: string | null, documentFolder: string | null): Promise<ImageImportResult | null>;
  exportZip(): Promise<boolean>;
  importZip(): Promise<ProjectPayload | null>;
  getLook(): Look & { isMaximized: boolean };
  setLook(change: Partial<Look>): Promise<void>;
  openCompilerSite(name: 'miktex' | 'texlive'): void;
  aboutDetails(): Promise<AboutDetails>;
  readLicense(name: 'aktex' | 'packages'): Promise<string>;
  reportProblem(): Promise<void>;
  closeWindow(): void;
  minimizeWindow(): void;
  maximizeWindow(): void;
  onMaximized(callback: (isMaximized: boolean) => void): void;
}
declare global { interface Window { aktext: AKTeXApi; } }

const editorElement = required<HTMLElement>('editor');
const treeContent = required<HTMLElement>('tree-content');
const outlineContent = required<HTMLElement>('outline-content');
const contextMenu = required<HTMLElement>('context-menu');
const moreMenu = required<HTMLElement>('more-menu');
const home = required<HTMLElement>('home');

let editor: EditorView;
let project: ProjectPayload | null = null;
let activeFile: string | null = null;
let activePdf: string | null = null;
/** The document that the file in front belongs to: what Compile, the outline and added packages use. */
let activeDocument: string | null = null;
let compiledProject: string | null = null;
let stopRequested = false;
/** Why AKTeX uses another compiler than expected, or null. */
let compilerWarning: string | null = null;
let hasCompiler = true; // until the search ends
let compilerLabel = '';
let suppressSave = false;
let saveTimer: number | null = null;
let outlineTimer: number | null = null;
let outlineEntries: OutlineEntry[] = [];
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
/** What was said about each file that could not be saved. Old news once it is not in `unsaved`. */
const failedSaves = new Map<string, string>();
/** Open files that are not UTF-8: saving them would damage their accents. */
const readOnly = new Set<string>();
let saving: Promise<void> = Promise.resolve();

function required<T extends HTMLElement>(id: string): T {
  const element = document.getElementById(id);
  if (!element) throw new Error(`AKTeX could not find #${id}.`);
  return element as T;
}

function fileName(filePath: string): string {
  return filePath.split(/[\\/]/).pop() ?? filePath;
}

function messageFor(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

// ── Logging ──────────────────────────────────────────────────────────────────

/** An empty log, with what is still wrong outside the compile. */
function restartLog(): void {
  clearLog();
  failedSaves.forEach((message, filePath) => { if (unsaved.has(filePath)) addLog(message, 'error'); });
}

function logMissingCompiler(): void {
  if (!hasLogLink()) {
    addLog('No LaTeX compiler was found, so AKTeX cannot make a PDF.', 'error', { link: {
      text: 'Click here to get one.',
      onClick: () => openSettings({ getCompiler: true }),
    } });
  }
  openLog();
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

function isTex(filePath: string): boolean {
  return /\.tex$/i.test(filePath);
}

/** A file's text as the user sees it: from its tab while that is ahead of the disk. */
function currentText(filePath: string): Promise<string> {
  const known = knownPath(filePath);
  // A tab in the background without edits may be older than its file.
  const open = known === activeFile || unsaved.has(known) ? fileContents.get(known) : undefined;
  return open === undefined ? window.aktext.readFile(known) : Promise.resolve(open);
}

function setReadOnly(filePath: string, isReadOnly: boolean): void {
  if (!isReadOnly) {
    readOnly.delete(filePath);
    return;
  }
  readOnly.add(filePath);
  toast(`${fileName(filePath)} is not saved as UTF-8, so you can read it here but not edit it. To edit it, save it as UTF-8 in Notepad.`, 'info', 9000);
}

/** False, with a message, when the file cannot be shown as text. */
async function loadText(filePath: string): Promise<boolean> {
  const name = fileName(filePath);
  try {
    const opened = await window.aktext.openFile(filePath);
    if ('error' in opened) {
      toast(`AKTeX cannot show ${name}: ${opened.error}.`, 'error', 5000);
      return false;
    }
    fileContents.set(filePath, opened.text);
    onDisk.set(filePath, opened.text);
    setReadOnly(filePath, !opened.isUtf8);
    return true;
  } catch (error) {
    toast(`Could not open ${name}: ${messageFor(error)}`, 'error', 6000);
    return false;
  }
}

/** Opens any file in a tab. The preview is only for the PDF of a compiled document. */
async function openFile(requested: string): Promise<void> {
  const filePath = knownPath(requested);
  if (!openFiles.includes(filePath)) {
    if (!isViewOnly(filePath) && !await loadText(filePath)) return;
    if (!openFiles.includes(filePath)) openFiles.push(filePath); // a second click may have been quicker
  }
  await activateFile(filePath);
}

function modeOf(filePath: string | null): FileMode {
  return {
    isLatex: filePath === null || /\.(tex|bib|sty|cls|txt|bbl|def|tikz|ltx|dtx)$/i.test(filePath),
    isReadOnly: filePath !== null && readOnly.has(filePath),
  };
}

/** Puts text in the editor pane. Without a file it is only a message. */
function showText(content: string, filePath: string | null = null): void {
  hideImage();
  hidePdfTab();
  suppressSave = true;
  setEditorContent(content, modeOf(filePath));
  suppressSave = false;
}

/** The tools change text, so a picture or a read-only file turns them off. */
function updateTools(): void {
  const canEdit = activeFile === null || (fileContents.has(activeFile) && !readOnly.has(activeFile));
  document.querySelectorAll<HTMLElement>('#code-toolbar .code-tool:not(.sync)').forEach((tool) => { tool.inert = !canEdit; });
  updateSyncButtons();
}

async function activateFile(filePath: string): Promise<void> {
  if (filePath === activeFile) {
    revealInTree(filePath);
    refreshTree();
    return;
  }
  await saveActiveFile();
  if (!isViewOnly(filePath) && !fileContents.has(filePath) && !await loadText(filePath)) {
    await closeFile(filePath);
    return;
  }
  if (!openFiles.includes(filePath)) return; // closed meanwhile
  activeFile = filePath;
  revealInTree(filePath);
  showText(fileContents.get(filePath) ?? '', filePath);
  if (isImage(filePath)) void showImage(filePath);
  else if (isPdf(filePath)) void showPdfTab(filePath);
  else editor.focus();
  setActivePath(`${fileName(filePath)} — AKTeX`);
  updateTools();
  renderTabs();
  refreshTree();
  void refreshDocument();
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
  readOnly.delete(filePath);

  // With nothing in front, the next tab failed to open: go on to the one after it.
  if (activeFile !== null && filePath !== activeFile) {
    renderTabs();
    return;
  }

  const next = openFiles[Math.min(index, openFiles.length - 1)] ?? null;
  activeFile = null;
  if (next) {
    await activateFile(next);
  } else {
    showText('% Welcome to AKTeX\n% Open a project folder to start writing.\n');
    setActivePath('Untitled — AKTeX');
    updateTools();
    renderTabs();
    refreshTree();
    void refreshDocument();
  }
}

function queueSave(): void {
  if (!activeFile || suppressSave || !fileContents.has(activeFile) || readOnly.has(activeFile)) return;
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
      failedSaves.delete(filePath);
      if (otherVersion === null) onDisk.set(filePath, content);
      else showDiskVersion(filePath, otherVersion);
    } catch (error) {
      unsaved.add(filePath);
      const message = `Could not save ${fileName(filePath)}: ${messageFor(error)}`;
      toast(message, 'error', 8000);
      if (!failedSaves.has(filePath)) addLog(message, 'error'); // stays in the bar at the bottom
      failedSaves.set(filePath, message);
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
  toast(`Loaded ${fileName(filePath)} again: another program changed it.${inFront && !readOnly.has(filePath) ? ' Ctrl+Z brings your version back.' : ''}`, 'info', 6000);
}

/**
 * Reload the file in front if Git or another program changed it. One with edits
 * is left for `file:save` to ask about; other tabs are checked when they open.
 */
function reloadIfChanged(): void {
  // Between saves, so a file AKTeX is still writing is never read halfway.
  saving = saving.then(async () => {
    const filePath = activeFile;
    if (!filePath || !fileContents.has(filePath)) return;
    const opened = await window.aktext.openFile(filePath).catch(() => null); // deleted: the tab keeps its text
    if (!opened || 'error' in opened || filePath !== activeFile || unsaved.has(filePath)) return;
    if (opened.isUtf8 === readOnly.has(filePath)) {
      // Saved in another encoding. Loaded afresh, because undo would bring back text with damaged accents.
      setReadOnly(filePath, !opened.isUtf8);
      if (opened.isUtf8) toast(`${fileName(filePath)} is saved as UTF-8 now, so you can edit it.`);
      fileContents.set(filePath, opened.text);
      onDisk.set(filePath, opened.text);
      showText(opened.text, filePath);
      updateTools();
      refreshOutlineDebounced();
      return;
    }
    if (opened.text !== onDisk.get(filePath)) showDiskVersion(filePath, opened.text);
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
  const rootFile = activeDocument;
  if (!rootFile) {
    outlineEntries = [];
    const count = document.getElementById('outline-count');
    if (count) count.textContent = '';
    renderOutline(outlineContent, [], selectOutlineEntry);
    return;
  }
  try {
    outlineEntries = await buildProjectOutline(rootFile, currentText); // stays live while editing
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
  setOutlineCollapsed(restoreOutlineCollapsed(), false);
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
  activeDocument = null;
  pendingPdfTarget = null;
  openFiles.length = 0;
  fileContents.clear();
  onDisk.clear();
  unsaved.clear();
  readOnly.clear();
  resetFileTree();
  refreshTree();
  restartLog();
  addLog(`Opened project: ${payload.path}`);
  if (!hasCompiler) logMissingCompiler();
  // First, because the main file may not open: nothing of the previous project may stay.
  showText(payload.mainFile ? '% Choose a file in the project tree.\n' : '% Create a main.tex file to begin.\n');
  setActivePath(`${fileName(payload.path)} — AKTeX`);
  updateTools();
  renderTabs();
  if (payload.mainFile) await openFile(payload.mainFile);
  if (!activeFile) void refreshDocument();
  updatePdfInfo(getPdfState());
  // The tree leaves out the PDF of the last compile, so the preview shows it.
  const { mainFile } = payload;
  const canCompile = mainFile !== null && isDocument({ path: mainFile, text: fileContents.get(mainFile) ?? '' });
  const compiled = canCompile ? findInTree(mainFile.replace(/\.tex$/i, '.pdf')) : null;
  if (compiled && project === payload) void showPdf(compiled);
}

/** Open the given project, or let the user choose a folder. */
async function openProject(directory?: string): Promise<void> {
  if (!await saveAllFiles()) return;
  try {
    const payload = await window.aktext.openProject(directory);
    if (payload) await acceptProject(payload);
  } catch (error) {
    toast(`Could not open ${directory ?? 'the project'}. It may have been moved or deleted.`, 'error', 6000);
    toast(`Could not open the project: ${messageFor(error)}`, 'error', 8000);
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
    await refreshDocument();
  } catch (error) {
    toast(`Could not refresh the project tree: ${messageFor(error)}`, 'error', 6000);
  }
}

// ── Compile / PDF ────────────────────────────────────────────────────────────

/** A path as the user knows it, from the project folder down. */
function relativeName(filePath: string): string {
  return project && isWithin(filePath, project.path) ? filePath.slice(project.path.length + 1).replace(/\\/g, '/') : fileName(filePath);
}

/** Every .tex file of the project, with its text as the user sees it. */
function readSources(): Promise<TexFile[]> {
  return Promise.all(filesInTree((node) => isTex(node.name)).map(async ({ path }) =>
    ({ path, text: await currentText(path).catch(() => '') }))); // unreadable: opening it says why
}

/** The document that compiles this file or folder, or null when there is none. */
function documentFor(target: string, sources: TexFile[], isDirectory = false): string | null {
  return findDocument({ path: target, isDirectory }, sources, activeDocument, project?.mainFile ?? null)
    ?? (isTex(target) ? target : null);
}

/** Looks again which document the file in front belongs to. */
async function refreshDocument(): Promise<void> {
  const [filePath, folder] = [activeFile, project?.path];
  const sources = await readSources();
  const found = filePath ? documentFor(filePath, sources) : project?.mainFile ?? null;
  if (filePath !== activeFile || folder !== project?.path) return; // another look is on its way
  setDocuments(sources.filter(isDocument).map(({ path }) => path));
  activeDocument = found;
  required<HTMLElement>('btn-compile').title = `Compile${found ? ` ${relativeName(found)}` : ''} (Ctrl+Enter)`;
  await refreshOutlineNow();
}

/** Compiles the document of the file in front, or of a file or folder chosen in the tree. */
async function compileDocument(chosen?: FileNode): Promise<void> {
  const compileButton = required<HTMLButtonElement>('btn-compile');
  if (compileButton.disabled) { // Ctrl+Enter while a compile is running
    if (chosen) toast('Wait until this compile ends, or stop it first.');
    return;
  }
  compileButton.disabled = true;
  await saveActiveFile();
  await refreshProject(); // files may have been written since the last look
  const mainFile = chosen ? documentFor(chosen.path, await readSources(), chosen.isDirectory) : activeDocument;
  if (!mainFile) {
    compileButton.disabled = false;
    toast(project ? 'This project has no LaTeX document yet. Create a .tex file to compile.' : 'Open a project before compiling.', 'error', 6000);
    return;
  }
  // Show what is compiled, so the next Compile is for the same document.
  if (chosen && mainFile !== activeDocument) await openFile(mainFile);
  restartLog();
  setLogTab('output');
  if (chosen?.isDirectory && !isWithin(mainFile, chosen.path)) toast(`${chosen.name} has no document of its own, so AKTeX compiles the one it belongs to.`, 'info', 6000);
  addLog(`Compiling ${relativeName(mainFile)}…`);
  if (compilerWarning) addLog(compilerWarning, 'warning'); // may explain an error below
  required<HTMLButtonElement>('btn-stop').disabled = false;
  required<HTMLElement>('compiler-label').textContent = 'Compiling…';
  compiledProject = project?.path ?? null;
  stopRequested = false;
  window.aktext.compile(mainFile);
}

async function showPdf(pdfPath: string): Promise<void> {
  try {
    const state = await loadPdf(pdfPath);
    if (!state) return;
    activePdf = pdfPath; // not before: a damaged file leaves the previous PDF in the preview
    updatePdfInfo(state);
    updateSyncButtons();
  } catch (error) {
    toast(`Could not load PDF preview: ${messageFor(error)}`, 'error', 8000);
  }
}

/** For the PDF of a document that was compiled before. */
async function openCompiledPdf(filePath: string): Promise<void> {
  pendingPdfTarget = null; // it was a place in the previous PDF
  await showPdf(filePath);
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
  required<HTMLButtonElement>('btn-save-pdf').disabled = !activePdf;
}

/** Saves the PDF in the preview where the user wants it, even while a compile is writing a new one. */
async function downloadPdf(): Promise<void> {
  try {
    const bytes = await getPdfData();
    if (!bytes || !activePdf) return;
    const saved = await window.aktext.savePdf(fileName(activePdf), bytes);
    if (saved) toast(`Saved ${saved}`, 'info', 5000);
  } catch (error) {
    toast(`Could not save the PDF: ${messageFor(error)}`, 'error', 6000);
  }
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

function showContextMenu(x: number, y: number, node: FileNode, { createOnly = false, withColors = false } = {}): void {
  contextFile = node;
  showMoreMenu(false);
  // The project folder itself cannot be renamed or deleted from here.
  contextMenu.classList.toggle('create-only', createOnly || node.path === project?.path);
  const compile = contextMenu.querySelector<HTMLButtonElement>('[data-action="compile"]');
  if (compile) {
    compile.hidden = createOnly || !(node.isDirectory || isTex(node.name));
    compile.textContent = node.isDirectory ? 'Compile Folder' : 'Compile';
  }
  showContextColors(withColors ? node.path : null);
  contextMenu.style.display = 'block';
  contextMenu.style.left = `${Math.min(x, window.innerWidth - contextMenu.offsetWidth - 8)}px`;
  contextMenu.style.top = `${Math.max(8, Math.min(y, window.innerHeight - contextMenu.offsetHeight - 8))}px`;
}

/** The ⋯ menu at the top. */
function showMoreMenu(isShown: boolean): void {
  const button = required<HTMLElement>('btn-more');
  moreMenu.hidden = !isShown;
  button.setAttribute('aria-expanded', String(isShown));
  if (!isShown) return;
  const { left, bottom } = button.getBoundingClientRect();
  moreMenu.style.left = `${Math.min(left, window.innerWidth - moreMenu.offsetWidth - 8)}px`;
  moreMenu.style.top = `${bottom + 4}px`;
  moreMenu.querySelector('button')?.focus();
}

/** The colors for a file or folder in the tree, or none for null. */
function showContextColors(filePath: string | null): void {
  const row = required<HTMLElement>('context-colors');
  row.hidden = filePath === null;
  if (filePath === null) return;
  row.replaceChildren(...[...Object.keys(TREE_COLORS), null].map((name) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.title = name ?? 'No color';
    button.setAttribute('aria-label', button.title);
    if (name) button.style.setProperty('--swatch', TREE_COLORS[name]);
    else button.textContent = '×';
    button.classList.toggle('current', name !== null && treeColor(filePath) === TREE_COLORS[name]);
    button.addEventListener('click', () => {
      setTreeColor(filePath, name);
      refreshTree();
    });
    return button;
  }));
}

function hideContextMenu(): void {
  contextMenu.style.display = 'none';
  contextFile = null;
}

async function executeContextAction(action: string): Promise<void> {
  const node = contextFile;
  hideContextMenu();
  if (!node || !project) return;
  if (action === 'compile') await compileDocument(node);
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
    moveTreeColors(node.path, null);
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
  const [edits, locked] = [[...unsaved], [...readOnly]];
  openFiles.splice(0, openFiles.length, ...openFiles.map(moved));
  for (const texts of [fileContents, onDisk]) {
    const entries = [...texts];
    texts.clear();
    entries.forEach(([filePath, content]) => texts.set(moved(filePath), content));
  }
  unsaved.clear();
  edits.forEach((filePath) => unsaved.add(moved(filePath)));
  readOnly.clear();
  locked.forEach((filePath) => readOnly.add(moved(filePath)));
  if (activeFile) activeFile = moved(activeFile);
  if (activeDocument) activeDocument = moved(activeDocument);
  if (activePdf) activePdf = moved(activePdf);
  movePdfTab(moved);
  moveTreeColors(from, to);
}

async function renameEntry(node: FileNode): Promise<void> {
  const wasPdf = activeFile !== null && isPdf(activeFile);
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
  // Another ending can turn a picture into text or a PDF, or back.
  const showsOther = (open: string): boolean => open === activeFile && isViewOnly(open) && isPdf(open) !== wasPdf;
  for (const filePath of openFiles.filter((open) => (isViewOnly(open) === fileContents.has(open) || showsOther(open)) && !unsaved.has(open))) {
    fileContents.delete(filePath);
    onDisk.delete(filePath);
    if (filePath !== activeFile) continue;
    if (isViewOnly(filePath) || await loadText(filePath)) {
      activeFile = null;
      await activateFile(filePath);
    } else {
      await closeFile(filePath);
    }
  }
  if (activeFile) {
    setActivePath(`${fileName(activeFile)} — AKTeX`);
    setEditorMode(modeOf(activeFile)); // notes.md can have become notes.tex
  }
  renderTabs();
  revealInTree(activeFile && isWithin(activeFile, renamed) ? activeFile : renamed);
  await refreshProject();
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
 * the user never has to. They go into the file with the \begin{document} of the
 * document that the file in front belongs to.
 */
function ensurePackages(latex: string): void {
  if (missingPackages(latex, '').length === 0) return;
  // In turn with the saves, because this may write the main file.
  saving = saving.then(async () => {
    // Never fails the chain: the saves after it would stop too.
    await refreshDocument().catch((error) => toast(`Could not look for the document again: ${messageFor(error)}`, 'error', 6000));
    const text = getEditorContent();
    const main = activeDocument;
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
  let names: string[] = [];
  try {
    const source = await currentText(filePath);
    const readOwn = async (file: string): Promise<string> => (findInTree(file) ? currentText(file) : ''); // skips LaTeX's own packages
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
    const added = `Added ${names.map((name) => `\\usepackage{${name}}`).join(' and ')} to ${fileName(filePath)}.`;
    addLog(added);
    toast(added);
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
    const cutsCommand = /(?<!\\)(?:\\\\)*\\$/.test(selected) // a lone backslash would hide the closing brace
      || (/\\[a-zA-Z]+$/.test(selected) && /^(?:[a-zA-Z*]|\s*[[{])/.test(text.slice(to, to + 20)))
      || (/\\[a-zA-Z]+$/.test(before) && /^[a-zA-Z]/.test(selected));
    if (!isWhole || cutsCommand || inMath !== isInMath(text, to)) return null;
    const count = (command: string): number => selected.split(`\\${command}{`).length;
    if (/(?<!\\)&|\\\\|\\(?:item|verb|lstinline)(?![a-zA-Z])/.test(selected) || count('begin') !== count('end')) {
      problem = 'Select less: text without &, \\\\, \\item, \\verb or half of a \\begin…\\end.';
      return null;
    }
    const result = restyle(style, text, from, to, (offset) => isInMath(text, offset));
    if (typeof result !== 'string') return result;
    problem = result;
    return null;
  });
  if (done) ensurePackages(style.command ?? '');
  else toast(problem, 'error');
}

/** The class of the document that the file in front belongs to, or null when it is not known. */
async function activeClass(): Promise<string | null> {
  const main = activeDocument ?? activeFile;
  return documentClass(main ? await currentText(main).catch(() => '') : getEditorContent());
}

/** `added` is LaTeX in the edit that may need a package. */
function applyEdit(edit: TextEdit | string, added = ''): void {
  if (typeof edit === 'string') toast(edit);
  else {
    replaceText(edit.from, edit.to, edit.text, edit.cursor);
    ensurePackages(added);
  }
  editor.focus();
}

async function chooseList(anchor: HTMLElement): Promise<void> {
  const isBeamer = await activeClass() === 'beamer';
  const item = addItem(getEditorContent(), getCursorOffset());
  toggleListPanel(anchor, {
    onAddItem: item && (() => applyEdit(addItem(getEditorContent(), getCursorOffset()) ?? 'Put the cursor in a list first.')),
    onChoose: (kind) => {
      const { from, to } = getSelectionRange();
      applyEdit(makeList(getEditorContent(), from, to, kind, isBeamer), kind === 'tasks' ? '\\square' : '');
    },
  });
}

/** Makes the selected words a link, or adds one at the cursor. In a link, changes that one. */
function insertLink(): void {
  const text = getEditorContent();
  const { from, to } = getSelectionRange();
  const link = findLink(text, from);
  if (link && (from === to || from < link.to)) {
    editInsertion(from);
    return;
  }
  const selected = text.slice(from, to);
  const words = selected.trim();
  const problem = whyNotText(text, from) ?? whyNotText(text, to)
    ?? (/\n[ \t]*\n|(?<!\\)[&%]|\\(?:\\|(?:begin|end|item|label|caption|href|url|(?:sub){0,2}section|chapter)(?![a-zA-Z]))/.test(words) || braceDepth(words) !== 0
      ? 'Select only the words to click on.' : null);
  if (problem) {
    toast(problem);
    return;
  }
  const [before, after] = words ? [selected.slice(0, selected.indexOf(words)), selected.slice(selected.indexOf(words) + words.length)] : ['', selected];
  openLinkInserter({
    onInsert: (latex) => {
      insertTextAtCursor(before + latex + after);
      ensurePackages(latex);
    },
  }, typedText(words.replace(/\s+/g, ' ')));
}

async function chooseTitle(anchor: HTMLElement): Promise<void> {
  // A main file that cannot be read only hides “Chapter”.
  const withChapters = hasChapters(await activeClass());
  const { from, to } = getSelectionRange();
  toggleTitlePanel(anchor, {
    current: headingAt(getEditorContent(), from, to),
    withChapters,
    onChoose: (command, isNumbered) => {
      const range = getSelectionRange();
      const edit = changeHeading(getEditorContent(), range.from, range.to, command, isNumbered);
      if (typeof edit === 'string') toast(edit);
      else {
        const short = headingAt(getEditorContent(), range.from, range.to)?.short;
        replaceText(edit.from, edit.to, edit.text, edit.cursor);
        if (short && !edit.text.includes(short)) toast(`The short title ${short} was removed: LaTeX only has it for numbered titles.`, 'info', 6000);
      }
      editor.focus();
    },
  });
}

function openInsertImage(target: InsertTarget): void {
  openImageInserter({
    ...target,
    projectPath: project?.path ?? null,
    documentFolder: activeDocument?.replace(/[\\/][^\\/]*$/, '') ?? null,
    onInsert: (latex) => {
      target.onInsert(latex);
      void refreshProject(); // the image was copied into figures/
    },
  });
}

const INSERT_TOOLS: Record<InsertionKind, (target: InsertTarget) => void> = {
  table: openTableGenerator,
  plot: openPlotGenerator,
  code: openCodeGenerator,
  image: openInsertImage,
};

/** Opens what is at the cursor again in the tool that made it. */
function editInsertion(offset = getCursorOffset()): void {
  const text = getEditorContent();
  const link = findLink(text, offset); // also inside a table or a caption
  const block = link ? null : findInsertion(text, offset);
  // Also right after a formula, where the cursor is once it is inserted.
  const range = link ?? block ?? findMathAt(text, offset) ?? findMathAt(text, text.slice(0, offset).replace(/\n$/, '').length - 1);
  if (!range) {
    toast('Put the cursor in a table, plot, code box, image, link or formula first.');
    return;
  }
  const original = text.slice(range.from, range.to);
  const target: InsertTarget = {
    original,
    onInsert: (latex) => {
      // The file can have been loaded again while the dialog was open.
      const now = getEditorContent();
      const from = now.startsWith(original, range.from) ? range.from : now.indexOf(original);
      if (from >= 0) replaceText(from, from + original.length, latex);
      else {
        insertBlockAtCursor(latex);
        toast('The file changed meanwhile, so this was added at the cursor instead.', 'info', 6000);
      }
      ensurePackages(latex);
    },
  };
  if (link) openLinkInserter(target);
  else if (block) INSERT_TOOLS[block.kind](target);
  else openFormulaEditor(target);
}

// ── UI wiring ────────────────────────────────────────────────────────────────

function wireUi(): void {
  required<HTMLButtonElement>('btn-open-project').addEventListener('click', () => { void openProject(); });
  required<HTMLButtonElement>('btn-import-zip').addEventListener('click', () => { void importProject(); });
  required<HTMLButtonElement>('btn-export-zip').addEventListener('click', () => {
    void window.aktext.exportZip().then((exported) => {
      if (exported) toast('Project exported as a ZIP archive.');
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
  const buildFilesButton = required<HTMLButtonElement>('btn-build-files');
  buildFilesButton.addEventListener('click', () => {
    const root = projectRoot();
    if (!root) {
      toast('Open a project first.');
      return;
    }
    toggleBuildFiles(buildFilesButton, root, {
      onOpenFile: (filePath) => { void (isPdf(filePath) ? openCompiledPdf(filePath) : openFile(filePath)); },
      onContextMenu: (event, node) => showContextMenu(event.clientX, event.clientY, node),
    });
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
    showContextMenu(button.left, button.bottom + 4, { name: fileName(folder), path: folder, isDirectory: true }, { createOnly: true });
  });
  required<HTMLButtonElement>('btn-find').addEventListener('click', () => openFind());
  required<HTMLButtonElement>('btn-settings').addEventListener('click', () => openSettings());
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
  required<HTMLButtonElement>('btn-save-pdf').addEventListener('click', () => { void downloadPdf(); });

  required<HTMLButtonElement>('btn-editor-undo').addEventListener('click', () => { undo(); editor.focus(); });
  required<HTMLButtonElement>('btn-editor-redo').addEventListener('click', () => { redo(); editor.focus(); });
  required<HTMLButtonElement>('btn-formula-editor').addEventListener('click', () => {
    openFormulaEditor({ onInsert: insertFormula });
  });
  required<HTMLButtonElement>('btn-formula-viewer').addEventListener('click', (event) => {
    openFormulaViewer(formulaAtSelection(), event.currentTarget as HTMLElement);
  });
  required<HTMLButtonElement>('btn-image').addEventListener('click', () => openInsertImage({ onInsert: insertGenerated }));
  required<HTMLButtonElement>('btn-table').addEventListener('click', () => openTableGenerator({ onInsert: insertGenerated }));
  required<HTMLButtonElement>('btn-plot').addEventListener('click', () => openPlotGenerator({ onInsert: insertGenerated }));
  required<HTMLButtonElement>('btn-code').addEventListener('click', () => openCodeGenerator({ onInsert: insertGenerated }));
  required<HTMLButtonElement>('btn-edit').addEventListener('click', () => editInsertion());
  for (const [id, style] of [['btn-bold', BOLD], ['btn-italic', ITALIC], ['btn-underline', UNDERLINE]] as const) {
    required<HTMLButtonElement>(id).addEventListener('click', () => applyStyle(style));
  }
  for (const [id, toggle] of [['btn-font', toggleFontPanel], ['btn-color', toggleColorPanel], ['btn-highlight', toggleHighlightPanel]] as const) {
    const button = required<HTMLButtonElement>(id);
    button.addEventListener('click', () => toggle(button, applyStyle));
  }
  const title = required<HTMLButtonElement>('btn-title');
  title.addEventListener('click', () => { void chooseTitle(title); });
  const list = required<HTMLButtonElement>('btn-list');
  list.addEventListener('click', () => { void chooseList(list); });
  required<HTMLButtonElement>('btn-link').addEventListener('click', insertLink);
  required<HTMLButtonElement>('btn-symbols').addEventListener('click', (event) => {
    toggleSymbolPicker(event.currentTarget as HTMLElement, insertSymbol);
  });

  // Both sets of window buttons are in the page; the style shows one of them.
  const onWindowButton = (name: string, action: () => void): void =>
    document.querySelectorAll(`[data-window-button="${name}"]`).forEach((button) => {
      button.addEventListener('click', action);
      button.addEventListener('mousedown', (event) => event.preventDefault()); // the text keeps the focus
    });
  onWindowButton('close', () => window.aktext.closeWindow());
  onWindowButton('min', () => window.aktext.minimizeWindow());
  onWindowButton('max', () => window.aktext.maximizeWindow());
  window.aktext.onMaximized((isMaximized) => {
    document.documentElement.toggleAttribute('data-maximized', isMaximized);
    document.querySelectorAll<HTMLElement>('[data-window-button="max"]').forEach((button) => {
      button.title = isMaximized ? 'Restore' : 'Maximize';
      button.setAttribute('aria-label', `${button.title} window`);
    });
  });

  contextMenu.addEventListener('click', (event) => {
    const target = event.target;
    if (target instanceof HTMLButtonElement) void executeContextAction(target.dataset.action ?? '');
  });

  document.addEventListener('click', hideContextMenu);

  const more = required<HTMLButtonElement>('btn-more');
  // Any other click closes it, also one on its own items.
  document.addEventListener('click', (event) => showMoreMenu(more.contains(event.target as Node) && moreMenu.hidden));
  document.addEventListener('keydown', (event) => { if (event.key === 'Escape' && !moreMenu.hidden) { showMoreMenu(false); more.focus(); } });
  window.addEventListener('focus', () => {
    reloadIfChanged();
    // Another program may have made it again.
    if (activeFile && isImage(activeFile)) void showImage(activeFile);
    if (activeFile && isPdf(activeFile)) void showPdfTab(activeFile);
  });
  document.addEventListener('keydown', (event) => {
    if (!home.hidden) return; // these all act on the workspace behind the homepage
    if (event.ctrlKey && event.key === 'Enter') { event.preventDefault(); void compileDocument(); }
    if (event.ctrlKey && event.key.toLowerCase() === 's') { event.preventDefault(); void saveActiveFile(); }
    if (event.ctrlKey && event.key.toLowerCase() === 'f') { event.preventDefault(); openFind(); }
    // With a PDF in front, these keys are for that one instead of the preview.
    const inTab = activeFile !== null && isPdf(activeFile);
    if (event.ctrlKey && (event.key === '=' || event.key === '+')) { event.preventDefault(); if (inTab) zoomPdfTab(1); else updatePdfInfo(zoomIn()); }
    if (event.ctrlKey && event.key === '-') { event.preventDefault(); if (inTab) zoomPdfTab(-1); else updatePdfInfo(zoomOut()); }
    if (event.ctrlKey && event.key === '0') { event.preventDefault(); if (inTab) zoomPdfTab(0); else updatePdfInfo(resetZoom()); }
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
    onContextMenu: (event, node) => showContextMenu(event.clientX, event.clientY, node, { withColors: true }),
    colorOf: treeColor,
  });
  initOutline();
  wireUi();

  setPageChangeHandler((page, pages) => updatePdfInfo({ page, pages, scale: getPdfState().scale }));
  setZoomChangeHandler((state) => updatePdfInfo(state));
  setSyncTexHandlers({
    onClick: handlePdfClick,
    onDoubleClick: handlePdfDoubleClick,
  });

  window.aktext.onCompileLog((line, type, run) => {
    // Not when another project was opened meanwhile.
    if ((project?.path ?? null) === compiledProject) addLog(line, type, { run });
  });
  window.aktext.onCompileDone((pdfPath, success) => {
    required<HTMLButtonElement>('btn-compile').disabled = false;
    required<HTMLButtonElement>('btn-stop').disabled = true;
    required<HTMLElement>('compiler-label').textContent = compilerLabel;
    if ((project?.path ?? null) !== compiledProject) return; // another project was opened meanwhile
    void refreshProject(); // the tree does not know the new PDF yet
    if (success && pdfPath) {
      addLog(`✓ Compilation successful — Output: ${fileName(pdfPath)}`, 'info');
      if (problemCount('error')) setLogTab('problems'); // LaTeX made a PDF in spite of them
      void showPdf(pdfPath);
    } else if (!stopRequested) {
      // Only an error itself when nothing above says what went wrong.
      if (hasCompiler) addLog('✗ Compilation failed. See errors above.', problemCount('error') ? 'info' : 'error');
      else logMissingCompiler();
      openLog();
      setLogTab('problems');
    }
  });

  const setCompilerStatus = ({ available, label, warning }: CompilerStatus): void => {
    // The status arrives more than once; the warning is news only the first time.
    if (warning && warning !== compilerWarning) toast(`${warning} Open Settings (the gear button) to change this or try again.`, 'error', 15000);
    compilerWarning = warning;
    if (hasCompiler && !available) logMissingCompiler();
    if (!hasCompiler && available) {
      if (hasLogLink()) restartLog(); // “Click here to get one” is old news
      addLog('✓ LaTeX compiler found.');
    }
    hasCompiler = available;
    compilerLabel = label;
    if (required<HTMLButtonElement>('btn-stop').disabled) required<HTMLElement>('compiler-label').textContent = label;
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

  window.aktext.onProblem((message) => toast(message, 'error', 8000));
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
    toast(`Could not open the startup project: ${messageFor(error)}`, 'error', 8000);
  }
}

void initialise();
