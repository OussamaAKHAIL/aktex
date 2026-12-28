// AKTeX — the name and the email address that Git writes in each version. The user sees both
// before anything is written with them.
import type { Author } from '../../main/git';

/** What the user has seen and accepted here. Git can get another author from elsewhere, also with a project. */
const CONFIRMED = 'aktex.versions.authors';

const keyOf = ({ name, email }: Author): string => `${name}\n${email}`;

function confirmed(): string[] {
  try {
    const keys: unknown = JSON.parse(localStorage.getItem(CONFIRMED) ?? '[]');
    return Array.isArray(keys) ? keys.filter((key): key is string => typeof key === 'string') : [];
  } catch {
    return []; // damaged: ask again
  }
}

/** Shows the window when Git would write an author that the user did not accept yet. False when the user cancels. */
export async function confirmAuthor(confirm: string): Promise<boolean> {
  const { forAll, inProject } = await window.aktext.getVersionAuthor();
  const author = inProject ?? forAll;
  if (author.name && author.email && confirmed().includes(keyOf(author))) return true;
  return askAuthor(confirm, author, inProject !== null);
}

/** Asks for both in one window. `confirm` is its last button. Returns whether Git has them now. */
export function askAuthor(confirm: string, author: Author, isForProject = false): Promise<boolean> {
  return new Promise((resolve) => {
    const overlay = document.createElement('div');
    overlay.className = 'overlay';
    overlay.id = 'author-prompt';
    overlay.style.zIndex = '720'; // above Settings
    overlay.innerHTML = `
      <form class="dialog" style="width:min(440px,92vw)" role="dialog" aria-modal="true" aria-labelledby="author-title">
        <div class="dialog-head"><h2 id="author-title">Your name in versions</h2></div>
        <div class="dialog-body">
          <p class="hint">Git writes this name and email address in every version that you save. They stay on this PC, and AKTeX sends them nowhere. Anyone you give the history of a project to can read them.</p>
          <div class="field">
            <label for="author-name">Your name</label>
            <input id="author-name" name="name" type="text" spellcheck="false" autocomplete="off" required pattern=".*\\S.*" title="Your name, or a nickname" />
          </div>
          <div class="field">
            <label for="author-email">Email</label>
            <input id="author-email" name="email" type="text" spellcheck="false" autocomplete="off" required pattern="\\s*[^\\s@]+@[^\\s@]+\\s*" title="An address such as name@example.com" />
          </div>
          <p class="hint" data-scope></p>
          <p class="hint error" role="alert" data-problem></p>
        </div>
        <div class="dialog-foot">
          <span class="foot-spacer"></span>
          <button class="btn secondary" type="button" data-cancel>Cancel</button>
          <button class="btn primary" type="submit"></button>
        </div>
      </form>`;
    const find = <T extends HTMLElement>(selector: string): T => overlay.querySelector<T>(selector) as T;
    const [name, email, save] = [find<HTMLInputElement>('#author-name'), find<HTMLInputElement>('#author-email'), find<HTMLButtonElement>('[type="submit"]')];
    [name.value, email.value, save.textContent] = [author.name, author.email, confirm];
    find('[data-scope]').textContent = `${isForProject ? 'Only for this project, which has a name of its own.' : 'For all projects on this PC.'} Versions that you saved before keep what they have.`;

    const finish = (isKept: boolean): void => {
      overlay.remove();
      resolve(isKept);
    };
    const keep = async (): Promise<void> => {
      const chosen = { name: name.value.trim(), email: email.value.trim() };
      save.disabled = true;
      const problem = await window.aktext.setVersionAuthor(chosen, isForProject).catch((error: unknown) => String(error));
      save.disabled = false;
      if (problem) {
        find('[data-problem]').textContent = problem;
        return;
      }
      localStorage.setItem(CONFIRMED, JSON.stringify([...new Set([...confirmed(), keyOf(chosen)])]));
      finish(true);
    };
    // The browser checks the fields first, and says what is missing.
    find('form').addEventListener('submit', (event) => {
      event.preventDefault();
      void keep();
    });
    find('[data-cancel]').addEventListener('click', () => finish(false));
    overlay.addEventListener('keydown', (event) => {
      event.stopPropagation(); // Ctrl+Enter compiles elsewhere
      if (event.key !== 'Escape') return;
      event.preventDefault();
      finish(false);
    });
    document.body.append(overlay);
    if (name.value && !email.value) email.focus();
    else {
      name.focus();
      name.select();
    }
  });
}
