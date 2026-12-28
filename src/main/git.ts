// AKTeX — version control: runs the Git that is installed on this PC. Nothing here uses the internet.
// A folder can come from someone else, and the settings of its own `.git` can start programs. So no
// other command may run before versionStatus() says `ready`.
import { spawn } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { OpenedFile, openText, withLineEndsOf } from './text';

export interface ChangedFile {
  /** From the project folder down, with `/`. */
  path: string;
  kind: 'new' | 'changed' | 'deleted' | 'conflict';
}

export type VersionStatus =
  | { state: 'no-git' | 'not-started' }
  /** `programs` are the settings and hooks of the project that can start one. */
  | { state: 'blocked'; programs: string[] }
  | { state: 'error'; message: string }
  /** `latest` is the last version, or null before the first one. No `branch` when Git is on none. */
  | { state: 'ready'; branch: string | null; latest: string | null; changes: ChangedFile[] };

export interface Version {
  id: string;
  author: string;
  /** In milliseconds. */
  time: number;
  message: string;
}

/** What LaTeX makes again at every compile. The same endings as in ui/filetree.ts. */
const BUILD_FILES = ['aux', 'bbl', 'bcf', 'blg', 'dvi', 'fdb_latexmk', 'fls', 'glg', 'glo', 'gls', 'idx', 'ilg', 'ind', 'lof', 'log', 'lol', 'lot',
  'nav', 'out', 'run.xml', 'snm', 'synctex', 'synctex.gz', 'synctex(busy)', 'synctex.gz(busy)', 'toc', 'vrb', 'xdv'].map((ending) => `*.${ending}`);

/** The settings that can start a program in the commands below. A new command may need more. */
const STARTS_PROGRAM = /^(?:core\.hookspath|filter\..*|gpg\..*(?:program|command))$/i;

/** Before every command: no program that watches files, no repository without a `.git`, no surprises in the output.
 *  Without `longpaths`, Git leaves out a file with more than 260 letters in its path. Without `useConfigOnly`, it can
 *  make up an email address from the names of the user and the PC. */
const ALWAYS = ['core.fsmonitor=false', 'core.longpaths=true', 'user.useConfigOnly=true', 'safe.bareRepository=explicit', 'color.ui=false', 'log.showSignature=false', 'log.follow=false']
  .flatMap((setting) => ['-c', setting]);

const LONGEST_WAIT = 120_000;
const PAGE = 50;

/** Git's own words, for the problems that need better ones. `$1` is what the pattern found. */
const EXPLANATIONS: Array<[RegExp, string]> = [
  [/([\w.-]+\.lock)'?: File exists/, 'Another program is using Git in this project. Wait until it is done, then try again. If there is none, delete the file $1 in the hidden folder .git of the project.'],
  [/tell me who you are|user\.useConfigOnly/i, 'Git does not know your name and email address. Add them in Settings, under Version control.'],
  [/partial commit during/, 'Another program started to merge versions and did not finish. Finish that there first.'],
  [/invalid path/, 'Windows does not allow the name of this file.'],
  [/unknown (?:option|switch)/, 'The Git on this PC is too old for this. Install the current one from git-scm.com.'],
  [/dubious ownership/, 'This folder belongs to another user of this PC, so Git does not open it.'],
];

export interface GitInfo {
  /** Null when there is none on this PC. */
  file: string | null;
  version: string | null;
  /** The one chosen in Settings, even when it could not be used. */
  chosen: string | null;
  /** Why AKTeX uses another Git than expected, or null. */
  warning: string | null;
}

/** Empty when Git does not know it. */
export interface Author {
  name: string;
  email: string;
}

export interface VersionAuthor {
  /** Of all projects on this PC. */
  forAll: Author;
  /** Of the open project, when its own settings name one. In that project, this one counts. */
  inProject: Author | null;
}

let chosen: string | null = null;
let found: { file: string; version: string } | null = null;

interface Answer {
  /** Null when it did not run, or took too long. */
  code: number | null;
  output: Buffer;
  problem: string;
}

function run(git: string, folder: string, args: string[], input: string | Buffer = ''): Promise<Answer> {
  // A Git that started AKTeX may have left the place of another project in these, or another author than AKTeX shows.
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !/^GIT_(?:DIR|WORK_TREE|INDEX_FILE|PREFIX|(?:AUTHOR|COMMITTER)_\w+)$/i.test(name)));
  return new Promise((resolve) => {
    const output: Buffer[] = [];
    const problem: Buffer[] = [];
    const child = spawn(git, [...ALWAYS, ...args], {
      cwd: folder,
      // Names are never patterns, looking changes nothing, and the messages are the ones in EXPLANATIONS.
      env: { ...env, GIT_LITERAL_PATHSPECS: '1', GIT_OPTIONAL_LOCKS: '0', GIT_NO_LAZY_FETCH: '1', GIT_TERMINAL_PROMPT: '0', LC_ALL: 'C' },
      windowsHide: true,
      timeout: LONGEST_WAIT,
    });
    child.stdout.on('data', (piece: Buffer) => output.push(piece));
    child.stderr.on('data', (piece: Buffer) => problem.push(piece));
    child.on('error', (error) => {
      found = null; // it may have been removed
      resolve({ code: null, output: Buffer.alloc(0), problem: `error: ${error.message}` });
    });
    child.on('close', (code) => resolve({ code, output: Buffer.concat(output), problem: Buffer.concat(problem).toString('utf8') || (code === null ? 'error: it took too long' : '') }));
    child.stdin.on('error', () => undefined); // it ended before it read everything, and says why itself
    child.stdin.end(input);
  });
}

/** From now on, use this Git while it runs. Null finds one. */
export function useGit(file: string | null): void {
  chosen = file;
  found = null;
}

/** The version of the Git in this file, or null when it is none. A file with another name is never started. */
export async function gitVersion(file: string): Promise<string | null> {
  if (!/^git(?:\.exe)?$/i.test(path.basename(file))) return null;
  const { code, output } = await run(file, path.dirname(file), ['--version']);
  return code === 0 ? /^git version (\d+(?:\.\d+)*)/.exec(output.toString('utf8'))?.[1] ?? null : null;
}

/** The full path of git.exe. By its name alone, Windows would first look for one in the project. */
async function findGit(): Promise<string | null> {
  if (found) return found.file;
  const wanted = chosen;
  const { PATH = '', ProgramFiles, ProgramW6432, LOCALAPPDATA } = process.env;
  const usual = [ProgramFiles, ProgramW6432, LOCALAPPDATA && path.join(LOCALAPPDATA, 'Programs')]
    .flatMap((folder) => (folder ? [path.join(folder, 'Git', 'cmd')] : []));
  const folders = PATH.split(path.delimiter).map((folder) => folder.replace(/"/g, '')).filter((folder) => path.isAbsolute(folder));
  const files = [...folders, ...usual].map((folder) => path.join(folder, process.platform === 'win32' ? 'git.exe' : 'git'));
  for (const file of new Set(wanted ? [wanted, ...files] : files)) {
    const isThere = await fs.promises.access(file).then(() => true, () => false);
    const version = isThere ? await gitVersion(file) : null;
    if (!version) continue;
    if (wanted === chosen) found = { file, version }; // else another one was chosen meanwhile
    return file;
  }
  return null;
}

export async function gitInfo(): Promise<GitInfo> {
  const file = await findGit();
  const warning = chosen && file !== chosen ? `The Git that you chose (${chosen}) could not run${file ? ', so AKTeX is using another one' : ''}.` : null;
  return { file, version: file && (found?.version ?? null), chosen, warning };
}

function explain(problem: string): string {
  for (const [pattern, words] of EXPLANATIONS) {
    const match = pattern.exec(problem);
    if (match) return words.replace('$1', match[1] ?? '');
  }
  const lines = problem.split('\n').map((line) => line.trim()).filter(Boolean);
  const reasons = lines.filter((line) => /^(?:fatal|error): /.test(line)).map((line) => line.replace(/^\w+: /, ''));
  return `Git says: ${(reasons.length > 0 ? reasons : lines.slice(-3)).join(' ') || 'nothing'}`;
}

/** Runs one command in the project. An error holds words for the user. */
async function command(folder: string, args: string[], input?: string | Buffer): Promise<Buffer> {
  const git = await findGit();
  if (!git) throw new Error('AKTeX does not find Git any more.');
  const { code, output, problem } = await run(git, folder, args, input);
  if (code !== 0) throw new Error(explain(problem));
  return output;
}

async function records(folder: string, args: string[]): Promise<string[]> {
  return (await command(folder, args)).toString('utf8').split('\0').filter(Boolean);
}

/** What in the project's own `.git` can start a program when AKTeX uses Git. */
async function findPrograms(folder: string, gitFolder: string): Promise<string[]> {
  const settings = await records(folder, ['config', '--list', '--show-scope', '--name-only', '-z']); // a scope, a name, a scope …
  const own = settings.filter((name, index) => ['local', 'worktree'].includes(settings[index - 1]) && index % 2 === 1 && STARTS_PROGRAM.test(name));
  const hooks = await fs.promises.readdir(path.join(gitFolder, 'hooks')).catch(() => []); // there does not have to be one
  return [...new Set(own), ...hooks.filter((name) => !name.endsWith('.sample')).map((name) => `hooks/${name}`)];
}

interface Found {
  branch: string | null;
  latest: string | null;
  /** With whether Git has to be told about the file before it goes into a version. */
  changes: Array<ChangedFile & { isUnknown: boolean }>;
}

async function readChanges(folder: string): Promise<Found> {
  const inside = (await command(folder, ['rev-parse', '--show-prefix'])).toString('utf8').replace(/\n$/, ''); // the project can be a part of what Git keeps
  const result: Found = { branch: null, latest: null, changes: [] };
  const args = ['status', '--porcelain=v2', '--branch', '-z', '--untracked-files=all', '--no-renames', '--ignore-submodules=all', '--', '.'];
  for (const record of await records(folder, args)) {
    const [, name, value] = /^# branch\.(oid|head) (.*)$/.exec(record) ?? [];
    if (name === 'oid') result.latest = value === '(initial)' ? null : value;
    if (name === 'head') result.branch = value === '(detached)' ? null : value;
    // Two letters: what is different in Git's list of files, then what is different on the disk.
    const [, listed, onDisk, known, conflict, unknown] = /^(?:1 (.)(.) (?:\S+ ){6}(.*)|u .. (?:\S+ ){8}(.*)|\? (.*))$/s.exec(record) ?? [];
    const file = (known ?? conflict ?? unknown)?.slice(inside.length);
    if (!file || file.endsWith('/') || (listed === 'A' && onDisk === 'D')) continue; // another project inside, or gone before it was kept
    const before = result.changes.find((change) => change.path === file);
    if (before) { // taken off the list, but still there
      Object.assign(before, { kind: 'changed', isUnknown: true });
      continue;
    }
    const isDeleted = onDisk === 'D' || (listed === 'D' && onDisk === '.');
    const isNew = unknown !== undefined || listed === 'A' || onDisk === 'A';
    const kind = conflict !== undefined ? 'conflict' : isDeleted ? 'deleted' : isNew ? 'new' : 'changed';
    result.changes.push({ path: file, kind, isUnknown: onDisk !== '.' });
  }
  result.changes.sort((left, right) => left.path.localeCompare(right.path));
  return result;
}

export async function versionStatus(folder: string, isTrusted: boolean): Promise<VersionStatus> {
  try {
    if (!await fs.promises.access(folder).then(() => true, () => false)) return { state: 'error', message: 'AKTeX does not find the folder of this project. It may have been moved or deleted.' };
    const git = await findGit();
    if (!git) return { state: 'no-git' };
    const { code, output, problem } = await run(git, folder, ['rev-parse', '--git-common-dir']);
    if (code !== 0) return /not a git repository/.test(problem) ? { state: 'not-started' } : { state: 'error', message: explain(problem) };
    const programs = isTrusted ? [] : await findPrograms(folder, path.resolve(folder, output.toString('utf8').trim()));
    if (programs.length > 0) return { state: 'blocked', programs };
    const { branch, latest, changes } = await readChanges(folder);
    return { state: 'ready', branch, latest, changes: changes.map(({ path: file, kind }) => ({ path: file, kind })) };
  } catch (error) {
    return { state: 'error', message: error instanceof Error ? error.message : String(error) };
  }
}

/** Starts version control in the project. `pdfs` are the compiled documents, which Git leaves out like all that LaTeX makes. */
export async function startVersions(folder: string, pdfs: string[]): Promise<void> {
  const chosen = await command(folder, ['config', '--get', 'init.defaultBranch']).catch(() => ''); // not set
  await command(folder, [...(chosen.length > 0 ? [] : ['-c', 'init.defaultBranch=main']), 'init']);
  const ignored = [...BUILD_FILES, ...pdfs.map((file) => `/${file.replace(/[\\*?[\]]/g, '\\$&')}`)];
  const list = path.join(folder, '.gitignore');
  const old = await fs.promises.readFile(list, 'utf8').catch((error: NodeJS.ErrnoException) => {
    if (error.code === 'ENOENT') return '';
    throw error;
  });
  const has = old.split(/\r?\n/).map((line) => line.trim());
  const missing = ignored.filter((line) => !has.includes(line));
  if (missing.length === 0) return;
  const added = `${old && !old.endsWith('\n') ? '\n' : ''}# Files that LaTeX makes again at every compile\n${missing.join('\n')}\n`;
  await fs.promises.writeFile(list, old + withLineEndsOf(old, added), 'utf8');
}

/** Who Git writes in the versions. Without a project, only what counts for all of them. */
export async function getAuthor(project: string | null): Promise<VersionAuthor> {
  // Where a setting is from, then its name and value, again and again. The last one of a name counts.
  const parts = await records(project ?? os.homedir(), ['config', '--show-scope', '-z', '--get-regexp', '^user\\.(name|email)$']).catch((): string[] => []); // none
  const [forAll, here] = [{ name: '', email: '' }, { name: '', email: '' }];
  let isOwn = false;
  for (let index = 0; index + 1 < parts.length; index += 2) {
    const [key, ...value] = parts[index + 1].split('\n');
    const field = key === 'user.name' ? 'name' : 'email';
    here[field] = value.join(' ');
    if (['local', 'worktree'].includes(parts[index])) isOwn = true;
    else forAll[field] = here[field];
  }
  return { forAll, inProject: project !== null && isOwn ? here : null };
}

/** With a project, only for that one. Else for all of them. */
export async function setAuthor({ name, email }: Author, project: string | null): Promise<void> {
  const place = project === null ? '--global' : '--local';
  await command(project ?? os.homedir(), ['config', place, 'user.name', name]);
  await command(project ?? os.homedir(), ['config', place, 'user.email', email]);
}

/** Keeps the chosen files as a new version. What another program prepared for a version stays as it is. */
export async function saveVersion(folder: string, files: string[], message: string): Promise<void> {
  // Adding a file with a conflict would tell Git that it is solved.
  const chosen = (await readChanges(folder)).changes.filter((change) => files.includes(change.path) && change.kind !== 'conflict');
  if (chosen.length === 0) throw new Error('These files have no changes any more.');
  const names = ['--pathspec-from-file=-', '--pathspec-file-nul']; // there can be more than fit in a command
  const unknown = chosen.filter((change) => change.isUnknown).map((change) => change.path);
  if (unknown.length > 0) await command(folder, ['add', '--all', ...names], unknown.join('\0'));
  await command(folder, ['commit', '--quiet', '--only', '-m', message, ...names], chosen.map((change) => change.path).join('\0'));
}

interface Deletion {
  latest: string;
  /** The version before the one that goes, or null for the first. */
  before: string | null;
  /** Those after it, the oldest first. */
  later: string[];
}

/** An error says why this version has to stay. */
async function planDeletion(folder: string, id: string): Promise<Deletion> {
  const isThere = (args: string[]): Promise<boolean> => command(folder, args).then((output) => output.length > 0, () => false);
  if (!await isThere(['symbolic-ref', '--quiet', 'HEAD'])) throw new Error('Git is on no branch here. First go back to a branch, in the program that left it.');
  if (await isThere(['rev-parse', '--quiet', '--verify', 'MERGE_HEAD'])) throw new Error('Another program started to merge versions and did not finish. Finish that there first.');
  // Each version with the one before it: the latest first, down to this one.
  const rows = (await command(folder, ['rev-list', '--topo-order', '--parents', 'HEAD', '--not', `${checked(id)}^@`])).toString('utf8').trim().split('\n').map((row) => row.split(' '));
  if (!rows.some(([version]) => version === id)) throw new Error('It is not in the history any more.');
  if (!rows.every(([, ...parents], index) => parents.length < 2 && (index === rows.length - 1 || parents[0] === rows[index + 1][0]))) {
    throw new Error('It, or a later version, joins two others.');
  }
  if (await isThere(['for-each-ref', '--count=1', `--contains=${id}`, 'refs/remotes'])) throw new Error('It is online already, for example on GitHub. Deleting it here would not delete it there.');
  if (await isThere(['for-each-ref', '--count=1', `--contains=${id}`, 'refs/tags'])) throw new Error('Another program put a tag on it, or on a later version.');
  const all = await records(folder, ['show', '--format=', '--name-only', '--no-renames', '-z', id]);
  if (all.length > (await versionFiles(folder, id)).length) throw new Error('It also has files outside this project.');
  return { latest: rows[0][0], before: rows[rows.length - 1][1] ?? null, later: rows.slice(0, -1).map(([version]) => version).reverse() };
}

/** Whether this version can be deleted. An error says why not. */
export async function checkDeletion(folder: string, id: string): Promise<void> {
  await planDeletion(folder, id);
}

/**
 * Deletes one version, wherever it is in the history. No file changes. Git names a version by all that is in it,
 * the one before it too, so the later ones are made again: with the same files, message, author and dates.
 */
export async function deleteVersion(folder: string, id: string): Promise<void> {
  const { latest, before, later } = await planDeletion(folder, id);
  let last = before;
  for (const version of later) {
    const old = await command(folder, ['cat-file', 'commit', version]);
    const end = old.indexOf('\n\n') + 1;
    // A signature is only right for the version as it was.
    const head = old.subarray(0, end).toString('latin1')
      .replace(/^(?:parent .*|gpgsig.*(?:\n .*)*)\n/gm, '')
      .replace(/^tree .*\n/, (tree) => (last ? `${tree}parent ${last}\n` : tree));
    last = (await command(folder, ['hash-object', '-t', 'commit', '-w', '--stdin'], Buffer.concat([Buffer.from(head, 'latin1'), old.subarray(end)]))).toString('utf8').trim();
  }
  // All at once, at the end, and only while nothing was saved meanwhile. Until here, nothing changed.
  await command(folder, last ? ['update-ref', '-m', 'delete a version', 'HEAD', last, latest] : ['update-ref', '-d', 'HEAD', latest]);
}

/** The latest versions first, one page at a time. */
export async function listVersions(folder: string, skip: number): Promise<Version[]> {
  // With a folder, Git leaves out versions that changed nothing in it. That is right only for a part of what Git keeps.
  const isPart = (await command(folder, ['rev-parse', '--show-prefix'])).toString('utf8').trim() !== '';
  const rows = await records(folder, ['log', '-z', '--encoding=UTF-8', '--format=%H%x1f%an%x1f%at%x1f%B', `--skip=${skip}`, `--max-count=${PAGE}`, ...(isPart ? ['--', '.'] : [])]);
  return rows.map((row) => {
    const [id, author, seconds, message] = row.split('\x1f');
    return { id, author, time: Number(seconds) * 1000, message: message.trim() };
  });
}

/** The files that a version changed. For one that joins two others, compared with the first. */
export async function versionFiles(folder: string, id: string): Promise<ChangedFile[]> {
  const parts = await records(folder, ['show', '-m', '--first-parent', '--format=', '--name-status', '--no-renames', '-z', '--relative', checked(id), '--', '.']);
  const files: ChangedFile[] = [];
  for (let index = 0; index + 1 < parts.length; index += 2) {
    files.push({ path: parts[index + 1], kind: parts[index] === 'A' ? 'new' : parts[index] === 'D' ? 'deleted' : 'changed' });
  }
  return files;
}

/** A version as the renderer names it: its id, or HEAD for the last one. With `^` for the one before it. */
function checked(version: string): string {
  if (!/^(?:HEAD|[0-9a-f]{40,64})\^?$/.test(version)) throw new Error('AKTeX does not know this version.');
  return version;
}

function placeOf(folder: string, file: string): string {
  const place = path.resolve(folder, file);
  if (!place.startsWith(path.join(folder, path.sep))) throw new Error('This file is not in the project.');
  return place;
}

/** A file as it was in a version, or as it is now without one. Null when it was not there. */
export async function readVersion(folder: string, file: string, version: string | null): Promise<OpenedFile | null> {
  const place = placeOf(folder, file);
  if (version === null) {
    return fs.promises.readFile(place).then(openText, (error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT') return null;
      throw error;
    });
  }
  const git = await findGit();
  if (!git) throw new Error('AKTeX does not find Git any more.');
  const { code, output, problem } = await run(git, folder, ['cat-file', 'blob', `${checked(version)}:./${file}`]);
  if (code === 0) return openText(output);
  if (/does not exist in|exists on disk, but not in|invalid object name/i.test(problem)) return null;
  throw new Error(explain(problem));
}

/** Whether the file on the disk has something that no version has. */
export async function hasUnsavedChanges(folder: string, file: string): Promise<boolean> {
  if (!await fs.promises.access(placeOf(folder, file)).then(() => true, () => false)) return false;
  if ((await command(folder, ['status', '--porcelain', '--ignored', '--untracked-files=all', '--', file])).length === 0) return false;
  // It is not the last version, but it can be an older one that was put back. Git names a text by what is in it:
  // as it would save it, or as it is, for a file that was saved with the line ends of Windows.
  const names = await Promise.all([[], ['--no-filters']].map(async (how) => (await command(folder, ['hash-object', ...how, '--', file])).toString('utf8').trim()));
  const versions = await records(folder, ['log', '-m', '--raw', '--no-abbrev', '--no-renames', '--format=', '-z', '--', file]);
  return !versions.some((version) => names.some((name) => version.includes(name)));
}

/** Puts the file of an older version in the project. Returns its full path. */
export async function restoreFile(folder: string, file: string, version: string): Promise<string> {
  const place = placeOf(folder, file);
  await command(folder, ['restore', `--source=${checked(version)}`, '--worktree', '--', file]);
  return place;
}
