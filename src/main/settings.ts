// AKTeX — what is kept between launches: the chosen compiler and Git, the look, the projects and which of them may start programs.
import * as fs from 'fs';

export interface KnownProject {
  path: string;
  /** When it was last opened, in milliseconds. */
  opened: number;
}

/** How the app looks, as chosen in Settings. The names are in ui/theme.ts. */
export type Look = Pick<Settings, 'style' | 'windowButtons'>;

export interface Settings {
  /** Folder of the pdflatex the user chose, or null to find one automatically. */
  compilerDir: string | null;
  /** The git.exe that the user chose, or null to find one automatically. */
  gitPath: string | null;
  /** The colors of the app, or null for the first style. */
  style: string | null;
  /** The buttons of the window, or null for the circles. */
  windowButtons: string | null;
  /** Most recently opened first. */
  projects: KnownProject[];
  /** Projects whose own Git settings and hooks may start programs. */
  trusted: string[];
}

const DEFAULTS: Settings = { compilerDir: null, gitPath: null, style: null, windowButtons: null, projects: [], trusted: [] };

let file = '';
let settings = DEFAULTS;
let writing: Promise<void> = Promise.resolve();

export function getSettings(): Settings {
  return settings;
}

async function read(): Promise<void> {
  try {
    const saved = JSON.parse(await fs.promises.readFile(file, 'utf8')) as Partial<Settings> | null;
    settings = {
      compilerDir: typeof saved?.compilerDir === 'string' ? saved.compilerDir : null,
      gitPath: typeof saved?.gitPath === 'string' ? saved.gitPath : null,
      style: typeof saved?.style === 'string' ? saved.style : null,
      windowButtons: typeof saved?.windowButtons === 'string' ? saved.windowButtons : null,
      projects: Array.isArray(saved?.projects) ? saved.projects.filter((project) =>
        typeof project?.path === 'string' && typeof project.opened === 'number') : [],
      trusted: Array.isArray(saved?.trusted) ? saved.trusted.filter((folder) => typeof folder === 'string') : [],
    };
  } catch {
    // First launch, or a damaged or locked file: keep what is in memory.
  }
}

export async function loadSettings(settingsFile: string): Promise<void> {
  file = settingsFile;
  settings = DEFAULTS;
  await read();
}

/** Changes run one at a time, each on the latest file: a second AKTeX window may have written it. */
export function updateSettings(change: (current: Settings) => Partial<Settings>): Promise<void> {
  const write = writing.then(async () => {
    await read();
    settings = { ...settings, ...change(settings) };
    // Rename into place, so a crash while writing cannot lose the project list.
    await fs.promises.writeFile(`${file}.tmp`, JSON.stringify(settings, null, 2), 'utf8');
    await fs.promises.rename(`${file}.tmp`, file);
  });
  writing = write.catch(() => undefined); // the caller reports it
  return write;
}

/** Puts a project first on the homepage, once, however its path is capitalised. */
export function rememberProject(directory: string): Promise<void> {
  return updateSettings(({ projects }) => ({
    projects: [
      { path: directory, opened: Date.now() },
      ...projects.filter((known) => known.path.toLowerCase() !== directory.toLowerCase()),
    ],
  }));
}
