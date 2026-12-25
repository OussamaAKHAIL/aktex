// AKTeX — symbol picker.
import { CATEGORIES, safeRender } from './formula';
import { addGroup, togglePanel } from './panel';
import { escapeHtml } from './toast';

/** The formula editor's categories that hold single symbols, most used first. */
const GROUPS = ['greeks', 'symbols', 'relations', 'arrows', 'sets'];

export function toggleSymbolPicker(anchor: HTMLElement, onInsert: (latex: string) => void): void {
  togglePanel(anchor, { id: 'symbol-picker', title: 'Symbols', iconName: 'omega', fill: (body) => {
    for (const id of GROUPS) {
      const category = CATEGORIES.find((candidate) => candidate.id === id);
      if (!category) continue;
      const row = addGroup(body, category.label);
      for (const { latex } of category.snippets) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'snippet-btn';
        button.title = latex;
        button.innerHTML = `<span aria-hidden="true">${safeRender(latex)}</span><span class="visually-hidden">${escapeHtml(latex)}</span>`;
        button.addEventListener('click', () => onInsert(latex));
        row.appendChild(button);
      }
    }
  } });
}
