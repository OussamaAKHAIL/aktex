// AKTeX — style: the colors of the whole app and the buttons of its window, chosen in
// Settings. The colors themselves are in index.html, under [data-theme="…"].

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
function choices(group: string, title: string, names: Record<string, string>, current: string | undefined, preview: (name: string) => string): string {
  const cards = Object.entries(names).map(([name, label]) => `
      <label class="style-card">
        <input type="radio" name="${group}" value="${name}" ${name === current ? 'checked' : ''} />
        ${preview(name)}
        ${label}
      </label>`);
  return `
    <h4 id="${group}-title">${title}</h4>
    <div class="style-list" role="radiogroup" aria-labelledby="${group}-title">${cards.join('')}
    </div>`;
}

/** The “Style” part of Settings. A choice shows at once. */
export function createStyleChooser(): HTMLElement {
  const section = document.createElement('section');
  const page = document.documentElement.dataset;
  section.className = 'styles';
  section.setAttribute('aria-labelledby', 'style-title');
  section.innerHTML = `
    <h3 class="settings-label" id="style-title">Style</h3>
    ${choices('theme', 'Theme', THEMES, page.theme, themePreview)}
    ${choices('window', 'Window buttons', WINDOW_BUTTONS, page.window, windowPreview)}`;
  section.addEventListener('change', (event) => {
    const { name, value } = event.target as HTMLInputElement;
    page[name] = value;
    void window.aktext.setLook(name === 'theme' ? { style: value } : { windowButtons: value });
  });
  return section;
}
