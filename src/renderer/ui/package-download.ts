// AKTeX — asks before MiKTeX downloads packages, and shows how far it is.
import { icon } from './icons';

export interface MissingPackages {
  packages: string[];
  /** What gives an error without them. */
  uses: string[];
  megabytes: number;
}

/** The compiler for which the user said “Not now”. Settings still offers the download. */
const LATER_KEY = 'aktex.packages.later';

export const wasPutOff = (directory: string): boolean => localStorage.getItem(LATER_KEY) === directory;

function openWindow(title: string, body: string, packages: string[], buttons: { later: string; download: string }): {
  overlay: HTMLElement;
  close: () => void;
  download: () => Promise<boolean>;
  onClose: (action: () => void) => void;
} {
  const overlay = document.createElement('div');
  overlay.className = 'overlay';
  overlay.id = 'package-download';
  overlay.innerHTML = `
    <div class="dialog" style="width:min(520px,92vw)" role="dialog" aria-modal="true" tabindex="-1" aria-labelledby="package-title">
      <div class="dialog-head">
        <h2 id="package-title">${title}</h2>
        <button class="dialog-close" type="button" aria-label="Close">${icon('close')}</button>
      </div>
      <div class="dialog-body">
        ${body}
        <progress hidden max="${packages.length}" value="0" aria-label="Download"></progress>
        <p class="hint" role="status" data-state></p>
      </div>
      <div class="dialog-foot">
        <span class="foot-spacer"></span>
        <button class="btn secondary" type="button" data-later>${buttons.later}</button>
        <button class="btn primary" type="button" data-download>${buttons.download}</button>
      </div>
    </div>`;
  document.getElementById('overlay-root')?.appendChild(overlay);
  const find = <T extends HTMLElement>(selector: string): T => overlay.querySelector<T>(selector) as T;
  const later = find<HTMLButtonElement>('[data-later]');
  const start = find<HTMLButtonElement>('[data-download]');
  const closer = find<HTMLButtonElement>('.dialog-close');
  const bar = find<HTMLProgressElement>('progress');
  const state = find('[data-state]');
  let isRunning = false;
  let finished = 0; // also in a try before this one
  const focusBefore = document.activeElement;
  let closed = (): void => undefined;

  const close = (): void => {
    if (isRunning) return; // the Stop button ends it
    overlay.remove();
    document.removeEventListener('keydown', onKeyDown, true);
    if (focusBefore instanceof HTMLElement) focusBefore.focus();
    closed();
  };
  const onKeyDown = (event: KeyboardEvent): void => {
    if (event.key === 'Escape') { event.preventDefault(); close(); }
    // A compile behind this window would use packages that are half there.
    if (event.ctrlKey && event.key === 'Enter') { event.preventDefault(); event.stopPropagation(); }
  };
  document.addEventListener('keydown', onKeyDown, true);

  /** Whether all of them came. */
  const download = async (): Promise<boolean> => {
    isRunning = true;
    [start.hidden, closer.hidden, bar.hidden] = [true, true, false];
    bar.removeAttribute('value'); // until the first one comes
    state.classList.remove('error');
    state.textContent = 'Asking the server of MiKTeX…';
    later.textContent = 'Stop';
    later.focus();
    const before = finished;
    const stopListening = window.aktext.onDownloadProgress((name, done) => {
      finished = before + done;
      bar.value = finished;
      state.textContent = `Downloading ${name}, ${finished + 1} of ${packages.length}…`;
    });
    const error = await window.aktext.downloadPackages(packages).catch((reason: unknown) => String(reason));
    stopListening();
    isRunning = false;
    [start.hidden, closer.hidden, bar.hidden] = [error === null, false, true];
    state.classList.toggle('error', error !== null);
    state.textContent = error ?? 'Done. AKTeX has all it needs now.';
    later.textContent = error === null ? 'Close' : buttons.later;
    if (error !== null) start.textContent = 'Try again';
    (error === null ? later : start).focus();
    return error === null;
  };
  later.addEventListener('click', () => {
    if (isRunning) window.aktext.stopDownload();
    else close();
  });
  closer.addEventListener('click', close);
  start.focus();
  return { overlay, close, download, onClose: (action) => { closed = action; } };
}

/** For the packages that AKTeX's own tools and templates need. `isUnasked`: it opens by itself, perhaps while the user types. */
export function askForPackages({ packages, uses, megabytes }: MissingPackages, directory: string, isUnasked = false): void {
  if (document.getElementById('package-download')) return;
  const isOne = packages.length === 1;
  const { overlay, download, onClose } = openWindow('MiKTeX needs a few more packages', `
        <p>Your MiKTeX does not have everything that AKTeX uses. Until it does, these give an error instead of a PDF:</p>
        <ul class="package-uses">${uses.map((use) => `<li>${use}</li>`).join('')}</ul>
        <p>Do you want to download ${isOne ? 'the missing package' : `the ${packages.length} missing packages`} now? ${isOne ? 'It needs' : 'They need'} about ${Math.max(1, Math.ceil(megabytes))} MB, and it takes about a minute. You can also do it later, in Settings.</p>
        <details class="hint"><summary>Which packages?</summary>${packages.join(', ')}</details>
        <p class="hint" data-update-hint>Did you not update MiKTeX for a long time? Do that first: <button class="link" type="button" data-update>Update MiKTeX…</button></p>`,
  packages, { later: 'Not now', download: 'Download' });
  // A key that was meant for the text must not start the download.
  if (isUnasked) overlay.querySelector<HTMLElement>('.dialog')?.focus();
  let isDone = false;
  onClose(() => { if (!isDone) localStorage.setItem(LATER_KEY, directory); });
  overlay.querySelector('[data-update]')?.addEventListener('click', () => window.aktext.updateMiktex());
  overlay.querySelector('[data-download]')?.addEventListener('click', () => {
    void download().then((worked) => {
      isDone = worked;
      if (!worked) return;
      localStorage.removeItem(LATER_KEY);
      overlay.querySelectorAll('.dialog-body > :not([data-state])').forEach((part) => part.remove());
    });
  });
}

/** For packages that a document needs: the user already said yes. */
export async function downloadForDocument(packages: string[]): Promise<boolean> {
  if (document.getElementById('package-download')) return false;
  const { overlay, close, download, onClose } = openWindow('Downloading packages', '', packages, { later: 'Close', download: 'Try again' });
  if (await download()) {
    close();
    return true;
  }
  return new Promise((resolve) => {
    onClose(() => resolve(false));
    overlay.querySelector('[data-download]')?.addEventListener('click', () => {
      void download().then((worked) => {
        if (!worked) return;
        resolve(true);
        close();
      });
    });
  });
}
