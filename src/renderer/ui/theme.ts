// AKTeX — style: the colors of the whole app and the buttons of its window, chosen in
// Settings. The colors themselves are in index.html, under [data-theme="…"].
import { createPart, createRow } from './settings-rows';

const THEMES = { aktex: 'AKTeX', midnight: 'Midnight', daylight: 'Daylight' };
const WINDOW_BUTTONS = { circles: 'Like Mac', windows: 'Like Windows' };

/** Puts back the look that the user chose, or leaves the one of the page. */
export function restoreStyle(): void {
  const { style, windowButtons, isMaximized } = window.aktext.getLook();
  const page = document.documentElement.dataset;
  if (style && style in THEMES) page.theme = style;
  if (windowButtons && windowButtons in WINDOW_BUTTONS) page.window = windowButtons;
  document.documentElement.toggleAttribute('data-maximized', isMaximized);
}

/** The lines in a preview: a color and a width in percent. */
function previewLines(lines: Array<[color: string, width: number]>): string {
  return lines.map(([color, width]) => `<i style="--line: var(--${color}); width: ${width}%"></i>`).join('');
}

function themePreview(name: string): string {
  return `
        <span class="style-preview" data-theme="${name}" aria-hidden="true">
          <span class="preview-bar"></span>
          <span class="preview-files">${previewLines([['text-dim', 60], ['accent-bright', 80], ['text-dim', 50]])}</span>
          <span class="preview-code">${previewLines([['code-title', 70], ['text-muted', 95], ['text-muted', 80], ['code-block', 45], ['code-command', 85], ['code-link', 55], ['code-block', 45]])}</span>
          <span class="preview-page"></span>
        </span>`;
}

function windowPreview(name: string): string {
  const buttons = name === 'windows'
    ? Array.from(document.querySelectorAll('.window-buttons svg:not(.when-maximized)'), (button) => button.outerHTML).join('')
    : '<b class="close"></b><b class="min"></b><b class="max"></b>';
  return `<span class="window-preview ${name}" aria-hidden="true">${buttons}</span>`;
}

/** A row of cards to choose one from. */
function choices(group: string, title: string, names: Record<string, string>, current: string | undefined, preview: (name: string) => string): HTMLElement {
  const list = document.createElement('div');
  list.className = 'style-list';
  list.setAttribute('role', 'radiogroup');
  list.setAttribute('aria-label', title);
  list.innerHTML = Object.entries(names).map(([name, label]) => `
      <label class="style-card">
        <input type="radio" name="${group}" value="${name}" ${name === current ? 'checked' : ''} />
        ${preview(name)}
        ${label}
      </label>`).join('');
  return createRow({ title, content: list });
}

/** The “Appearance” part of Settings. */
export function createLookPart(): HTMLElement {
  const section = createPart('Appearance', 'A choice shows at once.');
  const page = document.documentElement.dataset;
  section.append(
    choices('theme', 'Theme', THEMES, page.theme, themePreview),
    choices('window', 'Window buttons', WINDOW_BUTTONS, page.window, windowPreview),
  );
  section.addEventListener('change', (event) => {
    const { name, value } = event.target as HTMLInputElement;
    page[name] = value;
    void window.aktext.setLook(name === 'theme' ? { style: value } : { windowButtons: value });
  });
  return section;
}
