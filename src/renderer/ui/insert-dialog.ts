// AKTeX — the frame shared by the table, plot and code generators.
import { icon } from './icons';

export interface InsertDialog {
  id: string;
  title: string;
  body: string;
  /** Escape closes only an empty dialog, so it never throws work away. */
  isEmpty: () => boolean;
  /** The LaTeX to insert, or why it cannot be made. */
  build: () => { latex: string } | { error: string };
  onInsert: (latex: string) => void;
}

/** Caption and label fields, with the ids `insert-caption` and `insert-label`. */
export function captionFields(exampleLabel: string): string {
  return `
    <div class="field-row">
      <div class="field"><label for="insert-caption">Caption</label><input id="insert-caption" type="text" /></div>
      <div class="field"><label for="insert-label">Label</label><input id="insert-label" type="text" spellcheck="false" placeholder="${exampleLabel}" /></div>
    </div>`;
}

/** Shows the dialog and returns how to find its parts, or null when it is already open. */
export function openInsertDialog(dialog: InsertDialog): (<T extends HTMLElement>(selector: string) => T) | null {
  if (document.getElementById(dialog.id)) return null;
  const overlay = document.createElement('div');
  overlay.className = 'overlay';
  overlay.id = dialog.id;
  overlay.innerHTML = `
    <div class="dialog" role="dialog" aria-modal="true" aria-labelledby="insert-title">
      <div class="dialog-head">
        <h2 id="insert-title">${dialog.title}</h2>
        <button class="dialog-close" type="button" aria-label="Close">${icon('close')}</button>
      </div>
      <div class="dialog-body">${dialog.body}</div>
      <div class="dialog-foot">
        <button class="btn secondary" type="button" data-cancel>Cancel</button>
        <span class="foot-spacer hint error" role="alert"></span>
        <button class="btn primary" type="button" data-insert>Insert</button>
      </div>
    </div>`;
  document.getElementById('overlay-root')?.appendChild(overlay);

  const find = <T extends HTMLElement>(selector: string): T => {
    const element = overlay.querySelector<T>(selector);
    if (!element) throw new Error(`#${dialog.id} has no ${selector}.`);
    return element;
  };
  const close = (): void => {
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
  return find;
}
