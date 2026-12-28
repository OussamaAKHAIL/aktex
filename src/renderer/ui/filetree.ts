// AKTeX — project tree: folders that open and close, and the folder that new
// files and folders go into.
import { icon } from './icons';
import { escapeHtml } from './toast';

export interface FileNode {
  name: string;
  path: string;
  isDirectory: boolean;
  children?: FileNode[];
}

export interface FileTreeHandlers {
  onOpenFile: (filePath: string) => void;
  onContextMenu: (event: MouseEvent, node: FileNode) => void;
  /** The color the user gave it, or null. */
  colorOf: (filePath: string) => string | null;
}

/** Folders the user (or an opened file) has expanded, by normalised path. */
const openFolders = new Set<string>();
/** The highlighted folder. `null` means the project folder itself. */
let targetFolder: string | null = null;
let revealPath: string | null = null;

let container: HTMLElement;
let handlers: FileTreeHandlers;
let root: FileNode | null = null;
let activePath: string | null = null;

/** Resolves the `.` and `..` that `\input{./…}` leaves in a path. */
export function cleanPath(filePath: string, separator = filePath.includes('\\') ? '\\' : '/'): string {
  const parts: string[] = [];
  for (const part of filePath.split(/[\\/]/)) {
    if (part === '..') parts.pop();
    else if (part !== '.') parts.push(part);
  }
  return parts.join(separator);
}

/** SyncTeX and the outline may spell a path differently from the tree. */
export function pathKey(filePath: string): string {
  return cleanPath(filePath, '/').toLowerCase();
}

export function isSamePath(left: string, right: string): boolean {
  return pathKey(left) === pathKey(right);
}

/** Whether `filePath` is `entry` itself or lies inside that folder. */
export function isWithin(filePath: string, entry: string): boolean {
  return isSamePath(filePath, entry) || pathKey(filePath).startsWith(`${pathKey(entry)}/`);
}

/** The file's path as the tree spells it, or null when it is not in the project. */
export function findInTree(filePath: string, node: FileNode | null = root): string | null {
  if (!node) return null;
  if (!node.isDirectory) return isSamePath(node.path, filePath) ? node.path : null;
  for (const child of node.children ?? []) {
    const found = findInTree(filePath, child);
    if (found) return found;
  }
  return null;
}

/** Every file in the tree that fits, the ones nearest the project folder first. */
export function filesInTree(fits: (node: FileNode, siblings: string[]) => boolean, node: FileNode | null = root): FileNode[] {
  const children = node?.children ?? [];
  const siblings = children.map((child) => child.name);
  return [
    ...children.filter((child) => !child.isDirectory && fits(child, siblings)),
    ...children.flatMap((child) => filesInTree(fits, child)),
  ];
}

/** Only LaTeX makes files with these endings. */
const ALWAYS = /\.(aux|bbl|bcf|blg|fdb_latexmk|fls|lof|lol|lot|nav|run\.xml|snm|synctex(\.gz)?(\(busy\))?|toc|vrb)$/i;
/** Other programs use these endings too, so only next to the .tex file with the same name. */
const BESIDE_SOURCE = /\.(dvi|glg|glo|gls|idx|ilg|ind|log|out|pdf|xdv)$/i;
/** Logs of LaTeX itself, when a compile stops early or a font is missing. */
const OWN_LOGS = /^(texput|missfont)\.log$/i;

/** The .tex files that can be compiled by themselves. Null while they are not known yet. */
let documents: Set<string> | null = null;

export function setDocuments(filePaths: string[]): void {
  const keys = new Set(filePaths.map(pathKey));
  const isSame = documents !== null && documents.size === keys.size && filePaths.every((filePath) => documents?.has(pathKey(filePath)));
  documents = keys;
  if (!isSame) render();
}

/** Whether LaTeX made this file, judged by its name and the files around it. */
export function isBuildFile({ name, path }: FileNode, siblings: string[]): boolean {
  if (ALWAYS.test(name) || OWN_LOGS.test(name)) return true;
  const source = name.replace(BESIDE_SOURCE, '.tex').toLowerCase();
  if (!BESIDE_SOURCE.test(name) || !siblings.some((sibling) => sibling.toLowerCase() === source)) return false;
  // Next to a part such as a drawing, which is never compiled alone, a PDF is the user's own.
  return !isPdf(name) || documents === null || documents.has(pathKey(path.replace(BESIDE_SOURCE, '.tex')));
}

export function isImage(filePath: string): boolean {
  return /\.(png|jpe?g|gif|webp|bmp|svg)$/i.test(filePath);
}

export function isPdf(filePath: string): boolean {
  return /\.pdf$/i.test(filePath);
}

/** Whether a tab only shows the file, so it has no text to edit or save. */
export function isViewOnly(filePath: string): boolean {
  return isImage(filePath) || isPdf(filePath);
}

export function iconForFile(filePath: string): string {
  const lower = filePath.toLowerCase();
  if (lower.endsWith('.tex')) return 'file-tex';
  if (lower.endsWith('.bib')) return 'file-bib';
  if (isPdf(lower)) return 'file-pdf';
  return isImage(lower) ? 'file-image' : 'file';
}

export function initFileTree(element: HTMLElement, treeHandlers: FileTreeHandlers): void {
  container = element;
  handlers = treeHandlers;
}

/** Forget the open folders and the highlighted folder, for a newly opened project. */
export function resetFileTree(): void {
  openFolders.clear();
  documents = null;
  targetFolder = null;
  revealPath = null;
}

/** Keeps folders open when they, or one around them, are renamed. */
export function moveOpenFolders(from: string, to: string): void {
  for (const key of [...openFolders].filter((folder) => isWithin(folder, from))) {
    openFolders.delete(key);
    openFolders.add(pathKey(to) + key.slice(pathKey(from).length));
  }
  if (targetFolder !== null && isWithin(targetFolder, from)) targetFolder = to + targetFolder.slice(from.length);
}

/** On the next render, open the folders around `filePath` and scroll to it. */
export function revealInTree(filePath: string): void {
  revealPath = pathKey(filePath);
  for (let end = revealPath.lastIndexOf('/'); end > 0; end = revealPath.lastIndexOf('/', end - 1)) {
    openFolders.add(revealPath.slice(0, end));
  }
}

/** Where the "+" menu creates things: the highlighted folder. */
export function getTargetFolder(): string | null {
  return targetFolder ?? root?.path ?? null;
}

export function renderFileTree(project: FileNode | null, activeFile: string | null): void {
  root = project;
  activePath = activeFile === null ? null : pathKey(activeFile);
  render();
}

function render(): void {
  if (!root) {
    container.innerHTML = '<p class="tree-empty">Open a project to begin.</p>';
    return;
  }
  const rows = document.createDocumentFragment();
  const visible = new Set<string>();
  addRow(rows, root, 0, visible);
  // The highlighted folder was renamed or deleted: fall back to the project.
  if (targetFolder !== null && !visible.has(targetFolder)) {
    targetFolder = null;
    rows.firstElementChild?.classList.add('target');
  }
  container.replaceChildren(rows);
  if (revealPath !== null) {
    container.querySelector('[data-reveal]')?.scrollIntoView({ block: 'nearest' });
    revealPath = null;
  }
}

function addRow(rows: DocumentFragment, node: FileNode, depth: number, visible: Set<string>): void {
  const isRoot = node === root;
  // The project folder stays open, so choosing it never hides the whole tree.
  const isOpen = isRoot || openFolders.has(pathKey(node.path));
  visible.add(node.path);

  const row = document.createElement('div');
  row.className = 'tree-item';
  row.title = node.path;
  row.style.setProperty('--indent', `${12 + depth * 14}px`);
  if (pathKey(node.path) === revealPath) row.dataset.reveal = '';

  const color = handlers.colorOf(node.path);
  row.classList.toggle('colored', color !== null);
  if (color) row.style.setProperty('--tree-color', color);

  const label = `<span class="tree-label">${escapeHtml(node.name)}</span>`;
  if (node.isDirectory) {
    row.classList.add('directory');
    row.classList.toggle('target', isRoot ? targetFolder === null : targetFolder === node.path);
    const chevron = isRoot ? '' : icon(isOpen ? 'chevron-down' : 'chevron-right', 10, 'tree-chevron');
    row.innerHTML = `${chevron}${icon(isOpen ? 'folder-open' : 'folder', 13)}${label}`;
    row.addEventListener('click', () => {
      targetFolder = isRoot ? null : node.path;
      if (isOpen) openFolders.delete(pathKey(node.path));
      else openFolders.add(pathKey(node.path));
      render();
    });
  } else {
    row.classList.add('file');
    row.classList.toggle('active', pathKey(node.path) === activePath);
    row.innerHTML = `${icon(iconForFile(node.path), 13)}${label}`;
    row.addEventListener('click', () => handlers.onOpenFile(node.path));
  }
  row.addEventListener('contextmenu', (event) => {
    event.preventDefault();
    handlers.onContextMenu(event, node);
  });
  rows.appendChild(row);

  if (!isOpen || !node.children) return;
  const siblings = node.children.map((child) => child.name);
  for (const child of node.children) {
    if (child.isDirectory || !isBuildFile(child, siblings)) addRow(rows, child, depth + 1, visible);
  }
}
