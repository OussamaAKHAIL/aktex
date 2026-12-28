// AKTeX — the templates for a new project, each with a small picture. Their LaTeX is in main/templates.ts.

const page = (lines: string, more = ''): string => `<path class="page" d="M14 3h36v50H14z"/><path class="lines" d="${lines}"/>${more}`;

/** By the name in main/templates.ts. */
const TEMPLATES: Record<string, { name: string; picture: string }> = {
  empty: { name: 'Empty', picture: page('') },
  article: { name: 'Article', picture: page('M26 14h12M19 21h26M19 25h26M19 29h18M19 38h26M19 42h26M19 46h20', '<path class="title" d="M22 9h20"/><path class="title" d="M19 34h10"/>') },
  report: { name: 'Report', picture: page('M19 20h20M43 20h2M22 25h17M43 25h2M22 30h17M43 30h2M19 35h20M43 35h2M22 40h17M43 40h2', '<path class="title" d="M19 11h16"/>') },
  cv: { name: 'CV', picture: page('M24 13h16M19 23h12M39 23h6M19 27h22M19 37h12M39 37h6M19 41h20M19 45h16', '<path class="title" d="M24 9h16"/><path class="accent" d="M19 19h26M19 33h26"/>') },
  slides: { name: 'Slides', picture: '<path class="page" d="M4 10h56v36H4z"/><path class="bar" d="M4 10h56v8H4z"/><path class="lines" d="M15 25h26M15 31h32M15 37h22"/><path class="title" d="M10 25h0M10 31h0M10 37h0"/>' },
  letter: { name: 'Letter', picture: page('M33 9h12M33 13h12M19 19h12M19 23h12M19 34h26M19 38h26M19 42h16', '<path class="title" d="M19 29h9"/><path class="accent" d="M33 48c2-4 3 2 5-1s3 1 6-1"/>') },
};

/** The pictures to choose from, and which one is chosen. */
export function createTemplateChooser(): { element: HTMLElement; chosen: () => string } {
  const element = document.createElement('div');
  element.className = 'style-list';
  element.setAttribute('role', 'radiogroup');
  element.setAttribute('aria-label', 'Template');
  element.innerHTML = Object.entries(TEMPLATES).map(([id, { name, picture }]) => `
    <label class="style-card">
      <input type="radio" name="template" value="${id}" ${id === 'empty' ? 'checked' : ''} />
      <span class="template-picture" aria-hidden="true"><svg viewBox="0 0 64 56">${picture}</svg></span>
      ${name}
    </label>`).join('');
  return { element, chosen: () => element.querySelector<HTMLInputElement>(':checked')?.value ?? 'empty' };
}
