// AKTeX — small dialog that asks for a name. Electron does not implement
// `window.prompt`.
import { escapeHtml } from './toast';

export interface NamePromptOptions {
  title: string;
  hint: string;
  confirm: string;
  value: string;
  /** What is typed, when it is not a name. */
  label?: string;
  /** Something else to choose, under the name. */
  choices?: HTMLElement;
  /** Why the previous name was refused. */
  error?: string;
}

/** The typed name, or null when the user cancels or leaves it empty. */
export function askName(options: NamePromptOptions): Promise<string | null> {
  return new Promise((resolve) => {
    const overlay = document.createElement('div');
    overlay.className = 'overlay';
    overlay.id = 'name-prompt';
    overlay.style.zIndex = '720';
    overlay.innerHTML = `
      <div class="dialog" style="width:min(${options.choices ? 520 : 360}px,92vw)" role="dialog" aria-modal="true" tabindex="-1" aria-labelledby="name-prompt-title">
        <div class="dialog-head">
          <h2 id="name-prompt-title">${escapeHtml(options.title)}</h2>
        </div>
        <div class="dialog-body">
          <div class="field">
            <label for="name-prompt-input">${escapeHtml(options.label ?? 'Name')}</label>
            <input id="name-prompt-input" type="text" spellcheck="false" />
          </div>
          <p class="hint" style="margin-top:8px">${escapeHtml(options.hint)}</p>
          ${options.error ? `<p class="hint error" role="alert" style="margin-top:8px">${escapeHtml(options.error)}</p>` : ''}
        </div>
        <div class="dialog-foot">
          <span class="foot-spacer"></span>
          <button class="btn secondary" type="button" data-prompt-cancel>Cancel</button>
          <button class="btn primary" type="button" data-prompt-save>${escapeHtml(options.confirm)}</button>
        </div>
      </div>`;
    if (options.choices) overlay.querySelector('.field')?.after(options.choices);
    document.body.appendChild(overlay);

    const input = overlay.querySelector<HTMLInputElement>('#name-prompt-input');
    if (!input) {
      overlay.remove();
      resolve(null);
      return;
    }
    input.value = options.value;

    const finish = (value: string | null): void => {
      overlay.remove();
      resolve(value);
    };
    const accept = (): void => {
      const name = input.value.trim();
      // A choice was made: closing without a word would lose it.
      if (!name && options.choices) {
        input.value = '';
        input.required = true;
        input.reportValidity();
        return;
      }
      finish(name || null);
    };

    overlay.querySelector('[data-prompt-cancel]')?.addEventListener('click', () => finish(null));
    overlay.querySelector('[data-prompt-save]')?.addEventListener('click', accept);
    overlay.addEventListener('mousedown', (event) => {
      if (event.target === overlay) finish(null);
    });
    overlay.addEventListener('keydown', (event) => {
      event.stopPropagation();
      if (event.key === 'Enter' && !(event.target instanceof HTMLButtonElement)) {
        event.preventDefault();
        accept();
      }
      if (event.key === 'Escape') {
        event.preventDefault();
        finish(null);
      }
    });
    input.focus();
    // Leave the extension of a file out, so typing replaces only the name.
    const dot = options.label ? 0 : input.value.lastIndexOf('.');
    input.setSelectionRange(0, dot > 0 ? dot : input.value.length);
  });
}
