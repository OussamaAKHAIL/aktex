// AKTeX — version control in the sidebar: what changed since the last version, saving a new
// one, and the history. Git itself runs in main/git.ts.
import type { ChangedFile, Version, VersionStatus } from '../../main/git';
import { confirmAuthor } from './author';
import { Side, hideComparison, showComparison } from '../editor/compare';
import { askConfirm } from './confirm';
import { filesInTree, iconForFile, isBuildFile, isPdf, isViewOnly, pathKey } from './filetree';
import { icon } from './icons';
import { escapeHtml, toast } from './toast';

export interface VersionHandlers {
  /** Writes what was typed in every tab. False, with a message, when that fails. */
  saveAll: (consequence: string) => Promise<boolean>;
  /** Runs something while AKTeX writes no file. */
  inTurn: <T>(action: () => Promise<T>) => Promise<T>;
  /** Puts an older version of a file in the project, and shows it. */
  onRestore: (file: string, version: string) => Promise<void>;
  onOpenFile: (file: string) => void;
  /** Opens Settings where a Git can be chosen. */
  onChooseGit: () => void;
  /** Looks at the files of the project again, and then at their versions. */
  refresh: () => Promise<void>;
}

/** How many versions main/git.ts gives at once. */
const PAGE = 50;

let handlers: VersionHandlers;
let project: string | null = null;
let isOpen = false;
let status: VersionStatus | null = null;
let timer: number | null = null;
/** Counts the looks, so a slow one never replaces what is newer. */
let latestLook = 0;
/** The newest look, which can still be under way. */
let looking: Promise<void> = Promise.resolve();
let latestComparison = 0;
let isSaving = false;
/** Files that the user leaves out of the next version. */
const unticked = new Set<string>();
let drawnChanges = '';

let history: Version[] = [];
/** The last version when the history was read, to see that there is a newer one. Not read yet: undefined. */
let historyOf: string | null | undefined;
let hasOlder = false;
let openVersion: { id: string; files: ChangedFile[] } | null = null;
/** The row of the file that is compared now. */
let comparedRow: string | null = null;

function part<T extends HTMLElement>(id: string): T {
  const element = document.getElementById(id);
  if (!element) throw new Error(`AKTeX could not find #${id}.`);
  return element as T;
}

function dateOf(version: Version): string {
  return new Date(version.time).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });
}

function titleOf(version: Version): string {
  return version.message.split('\n')[0] || 'No message';
}

/** Files made by LaTeX, by their path in the project. The tree leaves them out too. */
function buildFiles(): string[] {
  const root = project;
  return root === null ? [] : filesInTree(isBuildFile).map(({ path }) => path.slice(root.length).replace(/\\/g, '/').replace(/^\//, ''));
}

/** What can go into the next version, and how many files made by LaTeX Git does not know. */
function changesToShow(): { changes: ChangedFile[]; leftOut: number } {
  if (status?.state !== 'ready') return { changes: [], leftOut: 0 };
  const made = new Set(buildFiles().map(pathKey));
  const changes = status.changes.filter((change) => change.kind !== 'new' || !made.has(pathKey(change.path)));
  return { changes, leftOut: status.changes.length - changes.length };
}

// ── Looking ──────────────────────────────────────────────────────────────────

/** Another project was opened. */
export function showVersionsOf(directory: string): void {
  project = directory;
  status = null;
  latestComparison += 1; // one that is still being read is of the other project
  unticked.clear();
  [history, historyOf, hasOlder, openVersion] = [[], undefined, false, null];
  part<HTMLTextAreaElement>('version-message').value = '';
  part('version-history').replaceChildren(); // of the other project
  drawVersions();
  void checkVersions();
}

/** Looks again soon. Files are often written several times in a row. */
export function queueVersionCheck(): void {
  if (timer !== null) window.clearTimeout(timer);
  timer = window.setTimeout(() => { void checkVersions(); }, 900);
}

export function checkVersions(): Promise<void> {
  looking = look();
  return looking;
}

async function look(): Promise<void> {
  if (project === null) return;
  if (timer !== null) window.clearTimeout(timer);
  timer = null;
  latestLook += 1;
  const request = latestLook;
  const answer = await window.aktext.versionStatus();
  if (request !== latestLook) return looking; // who waits for this must see what the newer one finds
  status = 'error' in answer ? { state: 'error', message: answer.error } : answer;
  if (status.state === 'ready') {
    const paths = status.changes.map((change) => change.path);
    [...unticked].filter((file) => !paths.includes(file)).forEach((file) => unticked.delete(file));
  }
  drawVersions();
  await loadHistory();
}

/** Reads the history when it is on the screen and there is a newer version, or the next page of it. */
async function loadHistory(wantsOlder = false): Promise<void> {
  if (!isOpen || status?.state !== 'ready' || (!wantsOlder && status.latest === historyOf)) return;
  const [root, latest] = [project, status.latest];
  const page = latest === null ? [] : await window.aktext.listVersions(wantsOlder ? history.length : 0);
  if (project !== root || status?.state !== 'ready' || status.latest !== latest) return; // another look is on its way
  if ('error' in page) {
    toast(`Could not read the history: ${page.error}`, 'error', 8000);
    return;
  }
  history = wantsOlder ? [...history, ...page] : page;
  historyOf = latest;
  hasOlder = page.length === PAGE;
  drawHistory();
}

// ── Drawing ──────────────────────────────────────────────────────────────────

/** Also when only the tree changed: it says which files LaTeX made. */
export function drawVersions(): void {
  const isReady = status?.state === 'ready';
  const { changes, leftOut } = changesToShow();
  const button = part('btn-versions');
  part('versions-label').textContent = status?.state === 'ready' ? status.branch ?? 'No branch' : 'Versions';
  part('versions-badge').textContent = changes.length > 99 ? '99+' : changes.length > 0 ? String(changes.length) : '';
  button.title = isReady ? `Version control: ${changes.length === 1 ? '1 file' : `${changes.length || 'no'} files`} changed since the last version` : 'Version control';
  button.classList.toggle('active', isOpen);
  button.setAttribute('aria-pressed', String(isOpen));
  part('filetree').classList.toggle('versions', isOpen);
  if (!isOpen) return;

  part('version-note').hidden = status?.state !== 'ready' || status.branch !== null;
  part('version-ready').hidden = !isReady;
  part('version-start').hidden = isReady;
  if (isReady) drawChanges(changes, leftOut);
  else drawStart();
}

/** What is missing before versions can be saved, with a button for it. */
function drawStart(): void {
  const box = part('version-start');
  const show = (text: string, ...buttons: Array<[label: string, onClick: () => void]>): void => {
    box.innerHTML = '<p class="hint"></p>';
    if (box.firstElementChild) box.firstElementChild.textContent = text;
    buttons.forEach(([label, onClick], index) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = `btn ${index === 0 ? 'primary' : 'tertiary'}`;
      button.textContent = label;
      button.addEventListener('click', onClick);
      box.append(button);
    });
  };
  if (!status) show('Looking at the project…');
  else if (status.state === 'no-git') {
    show('Version control needs Git, a free program that AKTeX does not find on this PC. Install it, then come back here.', ['Get Git', () => window.aktext.openGitSite()], ['It is installed already…', handlers.onChooseGit]);
  } else if (status.state === 'not-started') {
    show('Save versions of this project, see what you changed since, and go back when you want. Everything stays on this PC.', ['Start version control', () => { void start(); }]);
  } else if (status.state === 'blocked') {
    show(`This project has Git settings of its own that can start programs on your PC: ${status.programs.join(', ')}. Continue only if you trust where the project comes from.`, ['I trust this project', () => { void trust(); }]);
  } else if (status.state === 'error') {
    show(status.message, ['Try again', () => { void checkVersions(); }]);
  }
}

/** Colors the row of the file that is compared. */
function markCompared(key: string | null): void {
  comparedRow = key;
  document.querySelectorAll<HTMLElement>('#version-section .version-file').forEach((row) => row.classList.toggle('selected', row.dataset.key === key));
}

/** One file, as a button that compares it. `version` is the one it is listed under. */
function fileButton({ path, kind }: ChangedFile, onClick: () => void, version = ''): HTMLButtonElement {
  const button = document.createElement('button');
  button.type = 'button';
  button.dataset.key = `${version}:${path}`;
  button.className = `version-file${button.dataset.key === comparedRow ? ' selected' : ''}`;
  button.title = path;
  const [name, folder] = [path.split('/').pop() ?? path, path.split('/').slice(0, -1).join('/')];
  button.innerHTML = `${icon(iconForFile(path), 13)}<span class="version-name">${escapeHtml(name)}${folder ? ` <small>${escapeHtml(folder)}</small>` : ''}</span><span class="version-kind ${kind}">${kind}</span>`;
  button.addEventListener('click', onClick);
  return button;
}

function drawChanges(changes: ChangedFile[], leftOut: number): void {
  const ticked = changes.filter((change) => change.kind !== 'conflict' && !unticked.has(change.path));
  const all = part<HTMLInputElement>('version-all');
  all.disabled = changes.length === 0;
  all.checked = changes.length > 0 && ticked.length === changes.length;
  all.indeterminate = ticked.length > 0 && ticked.length < changes.length;
  part<HTMLButtonElement>('btn-save-version').disabled = isSaving || ticked.length === 0;
  part('btn-save-version').textContent = isSaving ? 'One moment…' : 'Save version';
  part('version-count').textContent = ticked.length === changes.length ? '' : `${ticked.length} of ${changes.length}`;

  // Drawing the same again would take the focus from the row that the user is on.
  const now = JSON.stringify([project, changes, leftOut, [...unticked]]);
  if (now === drawnChanges) return;
  drawnChanges = now;
  const rows = changes.map((change) => {
    const row = document.createElement('div');
    row.className = 'version-row';
    const tick = document.createElement('input');
    tick.type = 'checkbox';
    tick.checked = ticked.includes(change);
    tick.disabled = change.kind === 'conflict';
    tick.setAttribute('aria-label', `Save ${change.path} in the next version`);
    tick.addEventListener('change', () => {
      if (tick.checked) unticked.delete(change.path);
      else unticked.add(change.path);
      const shown = changesToShow();
      drawnChanges = JSON.stringify([project, shown.changes, shown.leftOut, [...unticked]]); // the row shows it already
      drawChanges(shown.changes, shown.leftOut);
    });
    row.append(tick, fileButton(change, () => { void compareChange(change); }));
    return row;
  });
  const hint = document.createElement('p');
  hint.className = 'hint';
  hint.textContent = [
    changes.length === 0 ? 'Nothing changed since the last version.' : '',
    leftOut > 0 ? `${leftOut === 1 ? '1 file' : `${leftOut} files`} made by LaTeX ${leftOut === 1 ? 'is' : 'are'} left out.` : '',
  ].filter(Boolean).join(' ');
  part('version-changes').replaceChildren(...rows, ...(hint.textContent ? [hint] : []));
}

function drawHistory(): void {
  const rows = history.map((version) => {
    const isShown = openVersion?.id === version.id;
    const box = document.createElement('div');
    const row = document.createElement('button');
    row.type = 'button';
    row.className = `version-entry${isShown ? ' selected' : ''}`;
    row.title = `${version.message}\n\nRight-click to delete it.`;
    row.dataset.version = version.id;
    row.setAttribute('aria-expanded', String(isShown));
    row.innerHTML = `${icon(isShown ? 'chevron-down' : 'chevron-right', 10)}<span><strong>${escapeHtml(titleOf(version))}</strong><small>${escapeHtml(`${dateOf(version)} · ${version.author}`)}</small></span>`;
    row.addEventListener('click', () => { void toggleVersion(version); });
    row.addEventListener('contextmenu', (event) => {
      event.preventDefault();
      showVersionMenu(event.clientX, event.clientY, version);
    });
    box.append(row);
    if (isShown) {
      const more = version.message.split('\n').slice(1).join('\n').trim();
      if (more) {
        const text = document.createElement('p');
        text.className = 'hint version-text';
        text.textContent = more;
        box.append(text);
      }
      if (openVersion?.files.length === 0) {
        const text = document.createElement('p');
        text.className = 'hint version-text';
        text.textContent = 'No file changed in this version.';
        box.append(text);
      }
      box.append(...(openVersion?.files ?? []).map((file) => fileButton(file, () => { void compareVersion(version, file); }, version.id)));
    }
    return box;
  });
  const list = part('version-history');
  list.replaceChildren(...rows);
  if (history.length === 0) list.innerHTML = '<p class="hint">No versions yet. Write what you changed, then click “Save version”.</p>';
  if (!hasOlder) return;
  const older = document.createElement('button');
  older.type = 'button';
  older.className = 'btn tertiary';
  older.textContent = 'Show older versions';
  older.addEventListener('click', () => {
    older.disabled = true; // twice would add the same ones twice
    void loadHistory(true);
  });
  list.append(older);
}

async function toggleVersion(version: Version): Promise<void> {
  if (openVersion?.id === version.id) openVersion = null;
  else {
    const files = await window.aktext.versionFiles(version.id);
    if ('error' in files) {
      toast(`Could not read this version: ${files.error}`, 'error', 8000);
      return;
    }
    openVersion = { id: version.id, files };
  }
  drawHistory();
  part('version-history').querySelector<HTMLElement>(`[data-version="${version.id}"]`)?.focus(); // it was drawn again
}

// ── Comparing ────────────────────────────────────────────────────────────────

interface Place {
  label: string;
  /** Null is the file as it is now. */
  version: string | null;
}

async function compare(file: string, old: Place, now: Place, buttons: Array<{ label: string; onClick: () => void }>, version = ''): Promise<void> {
  latestComparison += 1;
  const request = latestComparison;
  if (now.version === null && !await handlers.saveAll('so there is nothing to compare it with')) return;
  const read = async ({ label, version }: Place): Promise<Side> =>
    ({ label, content: isViewOnly(file) ? { error: 'it is a picture or a PDF' } : await window.aktext.readVersion(file, version) });
  const [before, after] = await Promise.all([read(old), read(now)]);
  if (request === latestComparison) showComparison({ file, old: before, now: after, buttons, onToggle: (isShown) => markCompared(isShown ? `${version}:${file}` : null) });
}

/** What changed in a file since the last version. */
function compareChange({ path, kind }: ChangedFile): Promise<void> {
  const open = { label: 'Open the file', onClick: () => handlers.onOpenFile(path) };
  const restore = { label: kind === 'deleted' ? 'Put the file back' : 'Put the last version back', onClick: () => { void handlers.onRestore(path, 'HEAD'); } };
  return compare(path, { label: 'Last version', version: 'HEAD' }, { label: 'Now', version: null },
    [...(kind === 'deleted' ? [] : [open]), ...(kind === 'new' ? [] : [restore])]);
}

/** What a version changed in a file, or what changed in the file since that version. */
function compareVersion(version: Version, file: ChangedFile, withNow = false): Promise<void> {
  const before = `${version.id}^`;
  // A version that deleted the file does not have it, but the one before does.
  const kept = file.kind === 'deleted' ? before : version.id;
  const buttons = [
    { label: withNow ? 'What this version changed' : 'Compare with now', onClick: () => { void compareVersion(version, file, !withNow); } },
    { label: file.kind === 'deleted' ? 'Put the file back' : 'Put this version back', onClick: () => { void handlers.onRestore(file.path, kept); } },
  ];
  return withNow
    ? compare(file.path, { label: dateOf(version), version: kept }, { label: 'Now', version: null }, buttons, version.id)
    : compare(file.path, { label: 'Before', version: before }, { label: dateOf(version), version: version.id }, buttons, version.id);
}

// ── Doing ────────────────────────────────────────────────────────────────────

async function start(): Promise<void> {
  if (!await confirmAuthor('Start version control')) return;
  const problem = await window.aktext.startVersions(buildFiles().filter(isPdf));
  if (problem) toast(`Could not start version control: ${problem.error}`, 'error', 8000);
  await handlers.refresh(); // there is a .gitignore now
}

async function trust(): Promise<void> {
  const problem = await window.aktext.trustVersions();
  if (problem) toast(problem.error, 'error', 8000);
  await checkVersions();
}

async function save(): Promise<void> {
  const box = part<HTMLTextAreaElement>('version-message');
  const message = box.value.trim();
  if (isSaving) return;
  if (!message) {
    box.value = '';
    box.required = true;
    box.reportValidity();
    return;
  }
  const root = project;
  isSaving = true;
  drawVersions();
  try {
    if (!await handlers.saveAll('so no version was saved')) return;
    await checkVersions(); // with what was typed a moment ago
    if (project !== root) return; // the message is not for this one
    const files = changesToShow().changes.filter((change) => change.kind !== 'conflict' && !unticked.has(change.path)).map((change) => change.path);
    if (status?.state !== 'ready') return; // the panel says why
    if (files.length === 0) {
      toast('There is nothing to save: no changed file is ticked.');
      return;
    }
    if (!await confirmAuthor('Save version')) return;
    const problem = await handlers.inTurn(() => window.aktext.saveVersion(files, message));
    if (problem) {
      toast(`No version was saved. ${problem.error}`, 'error', 10000);
      return;
    }
    box.value = '';
    box.required = false;
    hideComparison(); // the last version is another one now
    toast(`Saved a version with ${files.length === 1 ? '1 file' : `${files.length} files`}.`);
  } finally {
    isSaving = false;
    await checkVersions();
  }
}

/** The menu of a right click on a version. */
function showVersionMenu(x: number, y: number, version: Version): void {
  const menu = part('version-menu');
  menu.hidden = false;
  menu.style.left = `${Math.min(x, window.innerWidth - menu.offsetWidth - 8)}px`;
  menu.style.top = `${Math.max(8, Math.min(y, window.innerHeight - menu.offsetHeight - 8))}px`;
  const remove = part<HTMLButtonElement>('btn-delete-version');
  remove.onclick = () => { void removeVersion(version); };
  remove.focus();
}

/** Asks first. The files of the project and the other versions stay as they are. */
async function removeVersion(version: Version): Promise<void> {
  if (isSaving) return;
  const title = titleOf(version);
  const root = project;
  const reason = await window.aktext.checkDeletion(version.id);
  if (project !== root) return;
  if (reason) {
    toast(`AKTeX cannot delete “${title}”. ${reason.error}`, 'error', 10000);
    return;
  }
  const isNewest = status?.state === 'ready' && status.latest === version.id;
  const isSure = await askConfirm({
    title: 'Delete this version?',
    subject: `“${title}”, ${dateOf(version)}`,
    notes: [
      `Your files stay as they are now, and so do all other versions.${isNewest ? ' What this version saved is listed under Changes again.' : ''}`,
      'You cannot go back to this version after that.',
    ],
    confirm: 'Delete',
  });
  if (!isSure || project !== root) return;
  isSaving = true;
  drawVersions();
  try {
    const problem = await handlers.inTurn(() => window.aktext.deleteVersion(version.id));
    if (problem) {
      toast(`“${title}” was not deleted. ${problem.error}`, 'error', 10000);
      return;
    }
    openVersion = null;
    hideComparison(); // it can show the version that is gone
    toast(`Deleted “${title}”.`);
  } finally {
    isSaving = false;
    await checkVersions();
  }
}

function setOpen(open: boolean): void {
  if (open && project === null) {
    toast('Open a project first.');
    return;
  }
  isOpen = open;
  drawnChanges = '';
  if (!open) {
    latestComparison += 1;
    hideComparison();
  }
  drawVersions();
  if (open) void checkVersions();
}

export function initVersions(versionHandlers: VersionHandlers): void {
  handlers = versionHandlers;
  part('btn-versions').addEventListener('click', () => setOpen(!isOpen));
  part('btn-versions-close').addEventListener('click', () => setOpen(false));
  part('btn-save-version').addEventListener('click', () => { void save(); });
  // Any click closes the menu, also the one on its own button.
  const closeMenu = (): void => { part('version-menu').hidden = true; };
  document.addEventListener('click', closeMenu);
  document.addEventListener('contextmenu', (event) => { if (!(event.target as Element).closest('.version-entry')) closeMenu(); });
  window.addEventListener('blur', closeMenu);
  part('version-menu').addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' && event.key !== 'Tab') return;
    event.preventDefault();
    event.stopPropagation();
    closeMenu();
  });
  part('version-message').addEventListener('keydown', (event) => {
    if (!event.ctrlKey || event.key !== 'Enter') return;
    event.preventDefault();
    event.stopPropagation(); // elsewhere it compiles
    void save();
  });
  part<HTMLInputElement>('version-all').addEventListener('change', (event) => {
    const { changes, leftOut } = changesToShow();
    unticked.clear();
    if (!(event.target as HTMLInputElement).checked) changes.forEach((change) => unticked.add(change.path));
    drawChanges(changes, leftOut);
  });
}
