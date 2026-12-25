// AKTeX — small dialog that asks for a name. Electron does not implement
// `window.prompt`.
import { escapeHtml } from './toast';

export interface NamePromptOptions {
  title: string;
  hint: string;
  confirm: string;
  value: string;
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
      <div class="dialog" style="width:min(360px,92vw)" role="dialog" aria-modal="true" aria-labelledby="name-prompt-title">
        <div class="dialog-head">
          <h2 id="name-prompt-title">${escapeHtml(options.title)}</h2>
        </div>
        <div class="dialog-body">
          <div class="field">
            <label for="name-prompt-input">Name</label>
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

    overlay.querySelector('[data-prompt-cancel]')?.addEventListener('click', () => finish(null));
    overlay.querySelector('[data-prompt-save]')?.addEventListener('click', () => finish(input.value.trim() || null));
    overlay.addEventListener('mousedown', (event) => {
      if (event.target === overlay) finish(null);
    });
    input.addEventListener('keydown', (event) => {
      event.stopPropagation();
      if (event.key === 'Enter') {
        event.preventDefault();
        finish(input.value.trim() || null);
      }
      if (event.key === 'Escape') {
        event.preventDefault();
        finish(null);
      }
    });
    input.focus();
    // Leave the extension out, so typing replaces only the name.
    const dot = input.value.lastIndexOf('.');
    input.setSelectionRange(0, dot > 0 ? dot : input.value.length);
  });
}
