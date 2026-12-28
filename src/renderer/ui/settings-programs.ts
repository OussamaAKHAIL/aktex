// AKTeX — the two parts of Settings about programs that AKTeX uses: LaTeX and Git.
import type { Author } from '../../main/git';
import { askAuthor } from './author';
import { askForPackages } from './package-download';
import { LivePart, Row, createLivePart } from './settings-rows';
import { checkVersions } from './version-control';

interface Handlers {
  /** Whether the program is there, each time that is looked up. */
  onFound: (isFound: boolean) => void;
  /** Another window comes in place of Settings. */
  close: () => void;
}

/** What MiKTeX does not have yet, or null. Asking takes it some seconds. */
async function packagesRow(directory: string, close: () => void): Promise<Row | null> {
  const missing = await window.aktext.findMissingPackages();
  return missing && {
    title: 'Packages',
    notes: [`${missing.packages.length} of the packages that AKTeX uses ${missing.packages.length === 1 ? 'is' : 'are'} missing.`],
    buttons: [{
      label: 'Download…',
      kind: 'primary',
      onClick: () => {
        close();
        askForPackages(missing, directory);
      },
    }],
  };
}

export function createLatexPart({ onFound, close }: Handlers): LivePart {
  return createLivePart('LaTeX', 'The program that turns your text into a PDF.', async (run, problem) => {
    const { directory, name, chosen, warning, isMiktex } = await window.aktext.getCompilerStatus();
    onFound(directory !== null);
    const choose = (): void => run(() => window.aktext.chooseCompiler());
    const find = (): void => run(async () => {
      await window.aktext.detectCompiler();
      const { available } = await window.aktext.getCompilerStatus();
      return available ? null : 'AKTeX does not find LaTeX on this PC.';
    });
    const warnings = warning ? [warning] : [];
    if (directory === null) {
      return [
        { title: 'Not found', isFound: false, notes: ['AKTeX cannot make a PDF until LaTeX is there. Both of these are free.', ...warnings], buttons: [
          { label: 'Get MiKTeX', kind: 'primary', onClick: () => window.aktext.openCompilerSite('miktex') },
          { label: 'Get TeX Live', onClick: () => window.aktext.openCompilerSite('texlive') },
        ] },
        { title: 'Already installed?', notes: ['Show AKTeX where pdflatex.exe is, or let it look again.'], problem, buttons: [
          { label: 'Choose pdflatex.exe…', onClick: choose },
          { label: 'Look again', kind: 'tertiary', onClick: find },
        ] },
      ];
    }
    const found: Row = {
      title: name ?? 'LaTeX',
      isFound: true,
      path: directory,
      notes: [chosen === directory ? 'Chosen by you' : 'Found automatically', ...warnings],
      problem,
      buttons: [
        { label: 'Choose pdflatex.exe…', onClick: choose },
        { label: chosen === null ? 'Look again' : 'Find automatically', kind: 'tertiary', onClick: find },
      ],
    };
    if (!isMiktex) return [found];
    return [found, packagesRow(directory, close), {
      title: 'Updates',
      notes: ['Opens the window of MiKTeX where it updates itself.'],
      buttons: [{ label: 'Update MiKTeX…', onClick: () => window.aktext.updateMiktex() }],
    }];
  });
}

export function createGitPart({ onFound }: Handlers): LivePart {
  return createLivePart('Version control', 'Saves versions of your projects with Git, a free program.', async (run, problem) => {
    const { file, version, chosen, warning } = await window.aktext.gitInfo();
    onFound(file !== null);
    const change = (action: () => Promise<string | null | void>) => (): void => run(async () => {
      const refused = await action();
      void checkVersions(); // the panel can have waited for Git
      return refused;
    });
    const choose = { label: 'Choose git.exe…', onClick: change(() => window.aktext.chooseGit()) };
    const find = { label: 'Find automatically', kind: 'tertiary' as const, onClick: change(() => window.aktext.detectGit()) };
    const notes = warning ? [warning] : [];
    if (file === null) {
      return [
        { title: 'Git was not found', isFound: false, notes: ['Everything else in AKTeX works without it.', ...notes], buttons: [
          { label: 'Get Git', kind: 'primary', onClick: () => window.aktext.openGitSite() },
        ] },
        { title: 'Already installed?', notes: ['Show AKTeX where git.exe is, also on a USB stick.'], problem, buttons: [choose, ...(chosen ? [find] : [])] },
      ];
    }
    const { forAll, inProject } = await window.aktext.getVersionAuthor();
    const authorRow = (title: string, author: Author, where: string, isForProject: boolean): Row => {
      const who = [author.name, author.email].filter(Boolean).join(', ');
      return {
        title,
        notes: who ? [who, where] : ['Not set yet. AKTeX asks for it when you start version control.'],
        buttons: [{ label: who ? 'Change…' : 'Add…', onClick: () => run(async () => { await askAuthor('Save', author, isForProject); }) }],
      };
    };
    return [
      { title: `Git ${version ?? ''}`.trim(), isFound: true, path: file, notes: [chosen === file ? 'Chosen by you' : 'Found automatically', ...notes], problem, buttons: [choose, ...(chosen ? [find] : [])] },
      authorRow('Your name in versions', forAll, inProject ? 'For all other projects on this PC' : 'For all projects on this PC', false),
      ...(inProject ? [authorRow('Your name in this project', inProject, 'Only for the project that is open, which has a name of its own', true)] : []),
    ];
  });
}
