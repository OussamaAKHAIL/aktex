// AKTeX — settings dialog: the LaTeX compiler, the style, and About AKTeX.
import { createAbout } from './about';
import { icon } from './icons';
import { askForPackages } from './package-download';
import { createStyleChooser } from './theme';

/** With `getCompiler`, it points at the buttons that lead to a LaTeX compiler. */
export function openSettings({ getCompiler = false } = {}): void {
  if (document.getElementById('settings-overlay')) return;
  const overlay = document.createElement('div');
  overlay.className = 'overlay';
  overlay.id = 'settings-overlay';
  overlay.innerHTML = `
    <div class="dialog" style="width:min(540px,92vw)" role="dialog" aria-modal="true" aria-labelledby="settings-title">
      <div class="dialog-head">
        <h2 id="settings-title">Settings</h2>
        <button class="dialog-close" type="button" aria-label="Close settings">${icon('close')}</button>
      </div>
      <div class="dialog-body">
        <h3 class="settings-label">LaTeX compiler</h3>
        <p class="settings-path" data-directory></p>
        <p class="hint" data-source>Looking for a compiler…</p>
        <p class="hint" data-packages hidden></p>
        <p class="hint error" role="alert" data-error></p>
        <div class="settings-actions">
          <button class="btn primary" type="button" data-choose>Choose pdflatex.exe…</button>
          <button class="btn secondary" type="button" data-detect>Find automatically</button>
          <button class="btn secondary" type="button" data-packages-get hidden>Download packages…</button>
          <button class="btn secondary" type="button" data-update hidden>Update MiKTeX…</button>
          <button class="btn tertiary" type="button" data-get="miktex">Get MiKTeX</button>
          <button class="btn tertiary" type="button" data-get="texlive">Get TeX Live</button>
        </div>
      </div>
    </div>`;
  overlay.querySelector('.dialog-body')?.append(createStyleChooser(), createAbout());
  document.getElementById('overlay-root')?.appendChild(overlay);

  const show = (selector: string, text: string): void => {
    const element = overlay.querySelector(selector);
    if (element) element.textContent = text;
  };
  const button = (selector: string, action: () => void): void => {
    overlay.querySelector(selector)?.addEventListener('click', action);
  };

  let latest: string | null = null;
  /** Offers what MiKTeX does not have yet. */
  const showPackages = async (directory: string | null): Promise<void> => {
    const get = overlay.querySelector<HTMLButtonElement>('[data-packages-get]');
    overlay.querySelector('[data-update]')?.toggleAttribute('hidden', directory === null);
    latest = directory;
    const missing = directory && await window.aktext.findMissingPackages();
    if (directory !== latest) return; // another compiler was chosen meanwhile
    show('[data-packages]', missing ? `It does not have ${missing.packages.length} of the packages that AKTeX uses.` : '');
    overlay.querySelector('[data-packages]')?.toggleAttribute('hidden', !missing);
    if (!get) return;
    get.hidden = !missing;
    get.onclick = () => {
      if (!missing) return;
      close();
      askForPackages(missing, directory);
    };
  };

  const showCompiler = async (): Promise<void> => {
    const { directory, chosen, warning, isMiktex } = await window.aktext.getCompilerStatus();
    show('[data-directory]', directory ?? 'Not found');
    let source = directory ? 'Found automatically.' : 'If LaTeX is installed, choose its pdflatex.exe. If not, get MiKTeX or TeX Live first.';
    if (chosen && chosen === directory) source = 'Chosen by you.';
    overlay.querySelectorAll('[data-get]').forEach((element) => element.classList.toggle('highlighted', getCompiler && !directory));
    void showPackages(isMiktex ? directory : null);
    show('[data-source]', warning ? `${warning} ${directory ? '' : source}`.trim() : source);
  };

  /** Runs one change with the buttons off, then shows the result. */
  const change = async (action: () => Promise<string | null | void>): Promise<void> => {
    const buttons = overlay.querySelectorAll<HTMLButtonElement>('.settings-actions button');
    buttons.forEach((element) => { element.disabled = true; });
    show('[data-error]', '');
    try {
      show('[data-error]', await action() ?? '');
      await showCompiler();
    } catch (error) {
      show('[data-error]', error instanceof Error ? error.message : String(error));
    }
    buttons.forEach((element) => { element.disabled = false; });
  };

  const close = (): void => {
    overlay.remove();
    document.removeEventListener('keydown', onKeyDown, true);
  };
  const onKeyDown = (event: KeyboardEvent): void => {
    if (event.key !== 'Escape') return;
    event.preventDefault();
    close();
  };

  button('[data-choose]', () => { void change(() => window.aktext.chooseCompiler()); });
  button('[data-detect]', () => { void change(() => window.aktext.detectCompiler()); });
  button('[data-update]', () => window.aktext.updateMiktex());
  button('[data-get="miktex"]', () => window.aktext.openCompilerSite('miktex'));
  button('[data-get="texlive"]', () => window.aktext.openCompilerSite('texlive'));
  button('.dialog-close', close);
  overlay.addEventListener('mousedown', (event) => { if (event.target === overlay) close(); });
  document.addEventListener('keydown', onKeyDown, true);
  overlay.querySelector<HTMLButtonElement>('[data-choose]')?.focus();
  void change(async () => null).then(() => {
    // The buttons are off while it looks for the compiler, and lose the focus.
    if (getCompiler) overlay.querySelector<HTMLButtonElement>('.highlighted')?.focus();
  });
}
