// AKTeX — the Settings window: a menu on the left, and one part at a time next to it.
import { createAbout } from './about';
import { icon } from './icons';
import { createDot } from './settings-rows';
import { createGitPart, createLatexPart } from './settings-programs';
import { createLookPart } from './theme';

export type SettingsPart = 'latex' | 'git' | 'look' | 'about';

const MENU: Array<{ part: SettingsPart; label: string; iconName: string; startsGroup?: boolean }> = [
  { part: 'latex', label: 'LaTeX', iconName: 'formula' },
  { part: 'git', label: 'Version control', iconName: 'branch' },
  { part: 'look', label: 'Appearance', iconName: 'palette', startsGroup: true },
  { part: 'about', label: 'About AKTeX', iconName: 'info', startsGroup: true },
];

/** With a part, it opens there, ready for its first button. */
export function openSettings(wanted?: SettingsPart): void {
  if (document.getElementById('settings-overlay')) return;
  const overlay = document.createElement('div');
  overlay.className = 'overlay';
  overlay.id = 'settings-overlay';
  overlay.innerHTML = `
    <div class="dialog settings" role="dialog" aria-modal="true" aria-labelledby="settings-title">
      <div class="dialog-head">
        <h2 id="settings-title">Settings</h2>
        <button class="dialog-close" type="button" aria-label="Close settings">${icon('close')}</button>
      </div>
      <div class="settings-columns">
        <nav class="settings-menu" aria-label="Settings"></nav>
        <div class="settings-pane"></div>
      </div>
    </div>`;
  const find = (selector: string): HTMLElement => overlay.querySelector<HTMLElement>(selector) as HTMLElement;
  const [menu, pane] = [find('.settings-menu'), find('.settings-pane')];

  const close = (): void => {
    overlay.remove();
    document.removeEventListener('keydown', onKeyDown, true);
    window.removeEventListener('focus', onFocus);
  };
  const onKeyDown = (event: KeyboardEvent): void => {
    // Escape is for the window in front, which can be one that Settings opened.
    if (event.key !== 'Escape' || Array.from(document.querySelectorAll('.overlay')).pop() !== overlay) return;
    event.preventDefault();
    close();
  };

  const entries = new Map<SettingsPart, HTMLButtonElement>();
  for (const { part, label, iconName, startsGroup } of MENU) {
    if (startsGroup) menu.append(document.createElement('hr'));
    const entry = document.createElement('button');
    entry.type = 'button';
    entry.dataset.part = part;
    entry.innerHTML = `${icon(iconName, 16)}<span></span>`;
    if (entry.lastElementChild) entry.lastElementChild.textContent = label;
    entry.addEventListener('click', () => show(part));
    entries.set(part, entry);
    menu.append(entry);
  }
  /** A dot at the end of the entry, so a program that is missing is seen from every part. */
  const mark = (part: SettingsPart) => (isFound: boolean): void => {
    const entry = entries.get(part);
    entry?.querySelector('.settings-dot')?.remove();
    entry?.append(createDot(isFound));
    entry?.setAttribute('aria-label', `${entry.textContent}${isFound ? '' : ', not found'}`);
  };

  const latex = createLatexPart({ onFound: mark('latex'), close });
  const git = createGitPart({ onFound: mark('git'), close });
  const parts: Record<SettingsPart, HTMLElement> = { latex: latex.element, git: git.element, look: createLookPart(), about: createAbout() };
  pane.append(...Object.values(parts));
  const show = (part: SettingsPart): void => {
    for (const { part: other } of MENU) {
      parts[other].hidden = other !== part;
      if (other === part) entries.get(other)?.setAttribute('aria-current', 'true');
      else entries.get(other)?.removeAttribute('aria-current');
    }
    pane.scrollTop = 0;
  };
  // Git may have been installed meanwhile. LaTeX has a button for it, because looking for that takes longer.
  const onFocus = (): void => { void git.refresh(); };

  show(wanted ?? 'latex');
  document.getElementById('overlay-root')?.appendChild(overlay);
  find('.dialog-close').addEventListener('click', close);
  overlay.addEventListener('mousedown', (event) => { if (event.target === overlay) close(); });
  document.addEventListener('keydown', onKeyDown, true);
  window.addEventListener('focus', onFocus);
  entries.get(wanted ?? 'latex')?.focus();
  void Promise.all([latex.refresh(), git.refresh()]).then(() => {
    if (wanted && document.activeElement === entries.get(wanted)) parts[wanted].querySelector<HTMLButtonElement>('.btn')?.focus();
  });
}
