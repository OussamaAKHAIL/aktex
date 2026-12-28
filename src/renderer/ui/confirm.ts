// AKTeX — a small window that asks before something that cannot be taken back.

export interface Question {
  title: string;
  /** What it is about, such as a name. */
  subject: string;
  notes: string[];
  /** The button that does it. */
  confirm: string;
}

/** Cancel has the focus, so Enter by accident changes nothing. */
export function askConfirm({ title, subject, notes, confirm }: Question): Promise<boolean> {
  return new Promise((resolve) => {
    const focusBefore = document.activeElement;
    const overlay = document.createElement('div');
    overlay.className = 'overlay';
    overlay.id = 'confirm-prompt';
    overlay.innerHTML = `
      <div class="dialog" style="width:min(420px,92vw)" role="alertdialog" aria-modal="true" aria-labelledby="confirm-title" aria-describedby="confirm-text">
        <div class="dialog-head"><h2 id="confirm-title"></h2></div>
        <div class="dialog-body" id="confirm-text"><p class="confirm-subject"></p></div>
        <div class="dialog-foot">
          <span class="foot-spacer"></span>
          <button class="btn secondary" type="button" data-cancel>Cancel</button>
          <button class="btn danger" type="button" data-confirm></button>
        </div>
      </div>`;
    const find = (selector: string): HTMLElement => overlay.querySelector<HTMLElement>(selector) as HTMLElement;
    find('h2').textContent = title;
    find('.confirm-subject').textContent = subject;
    find('[data-confirm]').textContent = confirm;
    for (const note of notes) {
      const line = document.createElement('p');
      line.className = 'hint';
      line.textContent = note;
      find('.dialog-body').append(line);
    }
    const finish = (isSure: boolean): void => {
      overlay.remove();
      if (focusBefore instanceof HTMLElement) focusBefore.focus();
      resolve(isSure);
    };
    find('[data-cancel]').addEventListener('click', () => finish(false));
    find('[data-confirm]').addEventListener('click', () => finish(true));
    overlay.addEventListener('mousedown', (event) => { if (event.target === overlay) finish(false); });
    overlay.addEventListener('keydown', (event) => {
      event.stopPropagation();
      if (event.key !== 'Escape') return;
      event.preventDefault();
      finish(false);
    });
    document.body.append(overlay);
    find('[data-cancel]').focus();
  });
}
