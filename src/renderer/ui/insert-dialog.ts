// AKTeX — the frame shared by the table, plot and code generators.
import { changedLine } from '../editor/insertions';
import { icon } from './icons';
import { closePanel } from './panel';
import { toast } from './toast';

export interface InsertTarget {
  onInsert: (latex: string) => void;
  /** LaTeX that the same tool made, to change it instead of starting empty. */
  original?: string;
}

export interface InsertDialog extends InsertTarget {
  id: string;
  /** What it makes, such as “Table”. */
  name: string;
  body: string;
  /** Room for two columns. */
  isWide?: boolean;
  /** Escape closes only an empty dialog, so it never throws work away. */
  isEmpty: () => boolean;
  /** The LaTeX to insert, or why it cannot be made. */
  build: () => { latex: string } | { error: string };
}

export interface OpenDialog {
  find: <T extends HTMLElement>(selector: string) => T;
  /**
   * Puts the original in the dialog, if there is one. `fill` returns false when it
   * cannot. The dialog never opens on something it would not give back unchanged.
   */
  showOriginal: (fill: (original: string) => boolean) => void;
}

/** Why a tool does not open what the user, or another program, wrote differently. */
export function refuseOriginal(name: string, line: string): void {
  const where = line.length > 60 ? `${line.slice(0, 60)}…` : line;
  toast(`This ${name.toLowerCase()} was not made by AKTeX, or was changed by hand${where ? ` near “${where}”` : ''}. Edit it in the text, so nothing is lost.`, 'error', 8000);
}

/** Caption and label fields, with the ids `insert-caption` and `insert-label`. */
export function captionFields(exampleLabel: string): string {
  return `
    <div class="field-row">
      <div class="field"><label for="insert-caption">Caption</label><input id="insert-caption" type="text" /></div>
      <div class="field"><label for="insert-label">Label</label><input id="insert-label" type="text" spellcheck="false" placeholder="${exampleLabel}" /></div>
    </div>`;
}

/** Shows the dialog, or returns null when it is already open. */
export function openInsertDialog(dialog: InsertDialog): OpenDialog | null {
  const { original } = dialog;
  if (document.getElementById(dialog.id)) return null;
  const overlay = document.createElement('div');
  overlay.className = 'overlay';
  overlay.id = dialog.id;
  overlay.innerHTML = `
    <div class="dialog${dialog.isWide ? ' wide' : ''}" role="dialog" aria-modal="true" aria-labelledby="insert-title">
      <div class="dialog-head">
        <h2 id="insert-title">${original === undefined ? 'Insert' : 'Edit'} ${dialog.name}</h2>
        <button class="dialog-close" type="button" aria-label="Close">${icon('close')}</button>
      </div>
      <div class="dialog-body">${dialog.body}</div>
      <div class="dialog-foot">
        <button class="btn secondary" type="button" data-cancel>Cancel</button>
        <span class="foot-spacer hint error" role="alert"></span>
        <button class="btn primary" type="button" data-insert>${original === undefined ? 'Insert' : 'Update'}</button>
      </div>
    </div>`;
  document.getElementById('overlay-root')?.appendChild(overlay);

  const find = <T extends HTMLElement>(selector: string): T => {
    const element = overlay.querySelector<T>(selector);
    if (!element) throw new Error(`#${dialog.id} has no ${selector}.`);
    return element;
  };
  const close = (): void => {
    closePanel(); // one that this dialog opened
    overlay.remove();
    document.removeEventListener('keydown', onKeyDown, true);
  };
  const insert = (): void => {
    const result = dialog.build();
    if ('error' in result) {
      find('[role="alert"]').textContent = result.error;
      return;
    }
    close();
    dialog.onInsert(result.latex);
  };
  const onKeyDown = (event: KeyboardEvent): void => {
    if (event.key === 'Escape' && dialog.isEmpty()) { event.preventDefault(); close(); }
    if (event.ctrlKey && event.key === 'Enter') { event.preventDefault(); event.stopPropagation(); insert(); }
  };
  find('.dialog-close').addEventListener('click', close);
  find('[data-cancel]').addEventListener('click', close);
  find('[data-insert]').addEventListener('click', insert);
  document.addEventListener('keydown', onKeyDown, true);

  const showOriginal = (fill: (latex: string) => boolean): void => {
    if (original === undefined) return;
    const rebuilt = fill(original) ? dialog.build() : null;
    const changed = rebuilt && 'latex' in rebuilt ? changedLine(original, rebuilt.latex) : '';
    if (changed === null) return;
    close();
    refuseOriginal(dialog.name, changed);
  };
  return { find, showOriginal };
}
