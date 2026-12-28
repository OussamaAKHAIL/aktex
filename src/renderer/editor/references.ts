// AKTeX — the file names in LaTeX commands, to change them when a file or folder is renamed.
// Pure text functions: no DOM, no editor.
import { cleanPath, isSamePath, pathKey } from '../ui/filetree';
import { withoutSamples } from './packages';

export interface Rename { from: string; to: string; isDirectory: boolean; }
export interface NameChange { from: number; to: number; insert: string; }

/** A command with file names in its first {…}. */
const inBraces = (names: string): RegExp => new RegExp(`\\\\(?:${names})\\*?\\s*(?:\\[[^\\]]*\\]\\s*)*\\{([^{}]*)\\}`, 'g');
const PICTURES = inBraces('includegraphics');
/** Commands that load files, with the names in their group, and the endings that LaTeX adds to those. */
const COMMANDS: Array<[command: RegExp, endings: string[]]> = [
  [inBraces('input|include|includeonly|subfile|subfileinclude|includestandalone'), ['', '.tex']],
  [inBraces('bibliography|addbibresource'), ['', '.bib']],
  [PICTURES, ['', '.pdf', '.png', '.jpg', '.jpeg', '.eps']],
  [inBraces('includepdf'), ['', '.pdf']],
  [inBraces('lstinputlisting|verbatiminput'), ['']],
  [/\\inputminted\s*(?:\[[^\]]*\]\s*)?\{[^{}]*\}\s*\{([^{}]*)\}/g, ['']],
  [/\\documentclass\s*\[([^\]]*)\]\s*\{subfiles\}/g, ['', '.tex']],
  [inBraces('usepackage|RequirePackage'), ['.sty']],
  [inBraces('documentclass|LoadClass'), ['.cls']],
];
/** A % would hide the closing brace, and a comma split a list. */
export const UNSAFE_NAME = /[%#{},~$&\\]/;
const PICTURE_FOLDERS = /\\graphicspath\s*\{((?:\s*\{[^{}]*\})+)\s*\}/g;
/** The import package: a folder, then a file in it. */
const IMPORTS = /\\(?:sub)?(?:import|includefrom|inputfrom)\*?\s*\{([^{}]*)\}(\s*\{)([^{}]*)\}/g;

/** The folders that `\graphicspath` names, as written. */
export function pictureFolders(text: string): string[] {
  return [...withoutSamples(text).matchAll(PICTURE_FOLDERS)].flatMap(([, list]) => [...list.matchAll(/\{([^{}]*)\}/g)].map(([, name]) => name.trim()));
}

/**
 * What to change in `text` after the rename. `folders` are where LaTeX looks for its files,
 * in that order, and `pictures` the ones for images inside those. `exists` tells whether a
 * path was another file of the project, which LaTeX would have taken first.
 */
export function renameReferences(
  text: string,
  folders: string[],
  pictures: string[],
  rename: Rename,
  exists: (filePath: string) => boolean,
): NameChange[] {
  const source = withoutSamples(text);
  const fromKey = pathKey(rename.from);
  const nameOf = (filePath: string): string => filePath.split(/[\\/]/).pop() ?? '';
  const [oldName, newName] = [nameOf(rename.from), nameOf(rename.to)];
  const changes: NameChange[] = [];

  /** One name as written at `start`. A renamed folder can be any part of it. */
  const visit = (written: string, start: number, bases: string[], endings: string[], isFolder = false): void => {
    const name = written.trim().replace(/[\\/]+$/, '');
    if (!name) return;
    for (const base of bases) {
      for (const ending of endings) {
        const target = cleanPath(`${base.replace(/[\\/]+$/, '')}/${name}${ending}`);
        const isRenamed = isSamePath(target, rename.from) && isFolder === rename.isDirectory;
        const inside = pathKey(target).startsWith(`${fromKey}/`) ? pathKey(target).slice(fromKey.length + 1).split('/').length : 0;
        // LaTeX takes the first file that is there. Folders are not in the list of files.
        const isThere = isRenamed || exists(target) || (isFolder && inside > 0);
        if (!isThere) continue;
        if (!isRenamed && !inside) return;
        const parts = [...name.matchAll(/[^\\/]+/g)];
        const part = parts[parts.length - 1 - inside];
        const added = inside ? '' : ending;
        // Not named when the file that loads it is in the renamed folder too.
        if (!part || (part[0] + added).toLowerCase() !== oldName.toLowerCase()) return;
        const from = start + written.indexOf(name) + (part.index ?? 0);
        const keepsEnding = added !== '' && newName.toLowerCase().endsWith(added);
        changes.push({ from, to: from + part[0].length, insert: keepsEnding ? newName.slice(0, -added.length) : newName });
        return;
      }
    }
  };

  for (const [command, endings] of COMMANDS) {
    const bases = command === PICTURES ? folders.flatMap((folder) => [folder, ...pictures.map((name) => `${folder}/${name}`)]) : folders;
    for (const match of source.matchAll(command)) {
      let start = (match.index ?? 0) + match[0].lastIndexOf(match[1]);
      for (const name of match[1].split(',')) {
        visit(name, start, bases, endings);
        start += name.length + 1;
      }
    }
  }
  for (const match of source.matchAll(PICTURE_FOLDERS)) {
    const start = (match.index ?? 0) + match[0].indexOf(match[1]);
    for (const folder of match[1].matchAll(/\{([^{}]*)\}/g)) visit(folder[1], start + (folder.index ?? 0) + 1, folders, [''], true);
  }
  for (const match of source.matchAll(IMPORTS)) {
    const [whole, folder, between, name] = match;
    const nameStart = (match.index ?? 0) + whole.length - 1 - name.length;
    visit(folder, nameStart - between.length - 1 - folder.length, folders, [''], true);
    visit(name, nameStart, folders.map((base) => `${base}/${folder.trim()}`), ['', '.tex']);
  }
  return changes.sort((left, right) => left.from - right.from);
}

export function applyChanges(text: string, changes: NameChange[]): string {
  return changes.reduceRight((changed, { from, to, insert }) => changed.slice(0, from) + insert + changed.slice(to), text);
}
