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
function key(filePath: string): string {
  return cleanPath(filePath, '/').toLowerCase();
}

export function isSamePath(left: string, right: string): boolean {
  return key(left) === key(right);
}

/** Whether `filePath` is `entry` itself or lies inside that folder. */
export function isWithin(filePath: string, entry: string): boolean {
  return isSamePath(filePath, entry) || key(filePath).startsWith(`${key(entry)}/`);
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

export function iconForFile(filePath: string): string {
  const lower = filePath.toLowerCase();
  if (lower.endsWith('.tex')) return 'file-tex';
  if (lower.endsWith('.bib')) return 'file-bib';
  if (lower.endsWith('.pdf')) return 'file-pdf';
  if (/\.(png|jpe?g|gif|webp|bmp|svg)$/.test(lower)) return 'file-image';
  return 'file';
}

export function initFileTree(element: HTMLElement, treeHandlers: FileTreeHandlers): void {
  container = element;
  handlers = treeHandlers;
}

/** Forget the open folders and the highlighted folder, for a newly opened project. */
export function resetFileTree(): void {
  openFolders.clear();
  targetFolder = null;
  revealPath = null;
}

/** On the next render, open the folders around `filePath` and scroll to it. */
export function revealInTree(filePath: string): void {
  revealPath = key(filePath);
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
  activePath = activeFile === null ? null : key(activeFile);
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
  const isOpen = isRoot || openFolders.has(key(node.path));
  visible.add(node.path);

  const row = document.createElement('div');
  row.className = 'tree-item';
  row.title = node.path;
  row.style.setProperty('--indent', `${12 + depth * 14}px`);
  if (key(node.path) === revealPath) row.dataset.reveal = '';

  const label = `<span class="tree-label">${escapeHtml(node.name)}</span>`;
  if (node.isDirectory) {
    row.classList.add('directory');
    row.classList.toggle('target', isRoot ? targetFolder === null : targetFolder === node.path);
    const chevron = isRoot ? '' : icon(isOpen ? 'chevron-down' : 'chevron-right', 10, 'tree-chevron');
    row.innerHTML = `${chevron}${icon(isOpen ? 'folder-open' : 'folder', 13)}${label}`;
    row.addEventListener('click', () => {
      targetFolder = isRoot ? null : node.path;
      if (isOpen) openFolders.delete(key(node.path));
      else openFolders.add(key(node.path));
      render();
    });
  } else {
    row.classList.add('file');
    row.classList.toggle('active', key(node.path) === activePath);
    row.innerHTML = `${icon(iconForFile(node.path), 13)}${label}`;
    row.addEventListener('click', () => handlers.onOpenFile(node.path));
  }
  row.addEventListener('contextmenu', (event) => {
    event.preventDefault();
    handlers.onContextMenu(event, node);
  });
  rows.appendChild(row);

  if (isOpen) node.children?.forEach((child) => addRow(rows, child, depth + 1, visible));
}
