// AKTeX — which LaTeX document a file belongs to, so Compile never builds another one.
// Pure text functions: no DOM, no editor.
import { pathKey } from '../ui/filetree';
import { documentClass, documentStart, withoutSamples } from './packages';

export interface TexFile { path: string; text: string; }

/**
 * Commands that load the files in their first {…}, and the endings those can have:
 * \bibliography{paper} is paper.bib, and has nothing to do with paper.tex.
 */
const LOADS: Array<[RegExp, string[]]> = [
  [/\\(?:input|include|subfile(?:include)?|includestandalone)\s*(?:\[[^\]]*\]\s*)*\{([^{}]*)\}/g, ['', '.tex']],
  [/\\(?:bibliography|addbibresource)\s*(?:\[[^\]]*\]\s*)*\{([^{}]*)\}/g, ['', '.bib']],
  [/\\(?:usepackage|RequirePackage)\s*(?:\[[^\]]*\]\s*)*\{([^{}]*)\}/g, ['.sty']],
  [/\\(?:documentclass|LoadClass)\s*(?:\[[^\]]*\]\s*)*\{([^{}]*)\}/g, ['.cls']],
];
/** The import package: a folder, then a file in it. */
const IMPORTS = /\\(?:sub)?(?:import|includefrom|inputfrom)\*?\s*\{([^{}]*)\}\s*\{([^{}]*)\}/g;

const folderOf = (filePath: string): string => filePath.replace(/[\\/][^\\/]*$/, '');

/** Every name that a file loaded by this source can have. */
function namesIn(text: string): string[] {
  const source = withoutSamples(text);
  const withEndings = (name: string, endings: string[]): string[] => (name.trim() ? endings.map((ending) => name.trim() + ending) : []);
  return [
    ...LOADS.flatMap(([command, endings]) => [...source.matchAll(command)]
      .flatMap(([, names]) => names.split(',').flatMap((name) => withEndings(name, endings)))),
    ...[...source.matchAll(IMPORTS)].flatMap(([, folder, name]) => withEndings(`${folder}/${name}`.replace(/[\\/]+/g, '/'), ['', '.tex'])),
  ];
}

/** Keys of everything a document loads, also through the files it loads. */
function loadedBy(document: TexFile, files: Map<string, { path: string; names: string[] }>): Set<string> {
  const loaded = new Set<string>();
  const visit = (filePath: string): void => {
    // LaTeX looks from the document's folder; subfiles and import also from the file's own.
    const folders = new Set([folderOf(document.path), folderOf(filePath)]);
    for (const name of files.get(pathKey(filePath))?.names ?? []) {
      for (const folder of folders) {
        const key = pathKey(`${folder}/${name}`);
        if (loaded.has(key)) continue;
        loaded.add(key);
        const next = files.get(key);
        if (next) visit(next.path);
      }
    }
  };
  visit(document.path);
  return loaded;
}

/** Files loaded this way look for others in their own folder first. */
const LOADS_FROM_OWN = /\\subfile(?:include)?\s*(?:\[[^\]]*\]\s*)*\{([^{}]*)\}/g;

/**
 * Where LaTeX looks for the files that each source names, by path key: the folders of the
 * documents that load it, then its own. For a subfile or an imported file, its own first.
 */
export function searchFolders(sources: TexFile[]): Map<string, string[]> {
  const files = new Map(sources.map(({ path, text }) => [pathKey(path), { path, names: namesIn(text) }]));
  const documents = sources.filter(isDocument).map((document) => ({ folder: folderOf(document.path), loads: loadedBy(document, files) }));
  const users = (path: string): string[] => documents.filter(({ loads }) => loads.has(pathKey(path))).map(({ folder }) => folder);
  const ownFirst = new Set(sources.flatMap(({ path, text }) => {
    const source = withoutSamples(text);
    const names = [
      ...[...source.matchAll(LOADS_FROM_OWN)].map(([, name]) => name.trim()),
      ...[...source.matchAll(IMPORTS)].map(([, folder, name]) => `${folder.trim()}/${name.trim()}`.replace(/[\\/]+/g, '/')),
    ];
    return [folderOf(path), ...users(path)].flatMap((folder) => names.flatMap((name) => [pathKey(`${folder}/${name}`), pathKey(`${folder}/${name}.tex`)]));
  }));
  return new Map(sources.map(({ path }) => {
    const own = folderOf(path);
    return [pathKey(path), [...new Set(ownFirst.has(pathKey(path)) ? [own, ...users(path)] : [...users(path), own])]];
  }));
}

/** The document and every file it loads, itself first. */
export function filesOf(mainFile: string, sources: TexFile[]): TexFile[] {
  const main = sources.find(({ path }) => pathKey(path) === pathKey(mainFile));
  if (!main) return [];
  const loads = loadedBy(main, new Map(sources.map(({ path, text }) => [pathKey(path), { path, names: namesIn(text) }])));
  return [main, ...sources.filter((source) => source !== main && loads.has(pathKey(source.path)))];
}

/** Whether a file can be compiled by itself, so it has a PDF of its own. */
export function isDocument({ text }: TexFile): boolean {
  return documentStart(text) !== null || documentClass(text) !== null;
}

/**
 * The document to compile for `target`: the one that loads it, else the target
 * itself, else the one in the nearest folder around it. For a folder, the document
 * inside it comes first. Null when no file is a document.
 *
 * `sources` has every .tex file, the ones nearest the project folder first.
 * `current` is the document in use, which wins when several fit. `main` is the
 * project's main file.
 */
export function findDocument(
  target: { path: string; isDirectory: boolean },
  sources: TexFile[],
  current: string | null,
  main: string | null,
): string | null {
  const files = new Map(sources.map(({ path, text }) => [pathKey(path), { path, names: namesIn(text) }]));
  const documents = sources
    .filter(isDocument)
    .map((document) => ({ key: pathKey(document.path), path: document.path, loads: loadedBy(document, files) }));
  // A subfile, or a preamble with the \documentclass, is only a part of the document that loads it.
  const whole = documents.filter(({ key }) => !documents.some((other) => other.key !== key && other.loads.has(key)));
  const choose = (fitting: typeof whole, inUse: string | null): string | null => {
    const preferred = [inUse, `${folderOf(fitting[0]?.path ?? '')}/main.tex`, main].map((filePath) => filePath && pathKey(filePath));
    for (const key of preferred) {
      const match = fitting.find((document) => document.key === key);
      if (match) return match.path;
    }
    return fitting[0]?.path ?? null;
  };

  const targetKey = pathKey(target.path);
  const isInTarget = (key: string): boolean => (target.isDirectory ? key.startsWith(`${targetKey}/`) : key === targetKey);
  if (target.isDirectory) {
    const inside = whole.filter(({ key }) => isInTarget(key));
    const direct = inside.filter(({ path }) => pathKey(folderOf(path)) === targetKey);
    if (direct.length > 0) return choose(direct, null);
    if (inside.length > 0) return choose(inside, current);
  }
  const users = whole.filter(({ loads }) => [...loads].some(isInTarget));
  if (users.length > 0) return choose(users, current);
  const own = documents.find(({ key }) => key === targetKey);
  if (own) return own.path;
  // A new chapter that nothing loads yet. Other files, such as a picture, stay with the document in use.
  if (target.isDirectory || /\.tex$/i.test(target.path)) {
    for (let folder = folderOf(target.path); folder.length > 2; folder = folderOf(folder)) {
      const here = whole.filter(({ path }) => pathKey(folderOf(path)) === pathKey(folder));
      if (here.length > 0) return choose(here, current);
    }
  }
  return choose(whole, current);
}
