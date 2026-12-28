// AKTeX — the list of list types.
import type { ListKind } from '../editor/lists';
import { closePanel, togglePanel } from './panel';

const TYPES: Array<[name: string, mark: string, kind: ListKind]> = [
  ['Bullets', '•  •  •', 'bullets'],
  ['Dashes', '–  –  –', 'dashes'],
  ['Checkboxes', '☐  ☐  ☐', 'tasks'],
  ['Numbers', '1.  2.  3.', 'numbers'],
  ['Letters', 'a.  b.  c.', 'letters'],
  ['Capital letters', 'A.  B.  C.', 'capitals'],
  ['Roman numbers', 'i.  ii.  iii.', 'romans'],
  ['Words and their meaning', 'Word  …', 'terms'],
];

export function toggleListPanel(
  anchor: HTMLElement,
  { onAddItem, onChoose }: { /** Null outside a list. */ onAddItem: (() => void) | null; onChoose: (kind: ListKind) => void },
): void {
  togglePanel(anchor, { id: 'list-panel', title: 'Insert a list', iconName: 'outline', fill: (body) => {
    const add = (name: string, mark: string, onClick: () => void): void => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'panel-choice';
      button.textContent = name;
      const sample = document.createElement('span');
      sample.textContent = mark;
      sample.setAttribute('aria-hidden', 'true');
      button.append(sample);
      button.addEventListener('click', () => {
        closePanel();
        onClick();
      });
      body.append(button);
    };
    if (onAddItem) add('Add an item to this list', '+', onAddItem);
    for (const [name, mark, kind] of TYPES) add(name, mark, () => onChoose(kind));
    const hint = document.createElement('p');
    hint.className = 'hint';
    hint.textContent = 'Select lines first to turn each one into an item.';
    body.append(hint);
  } });
}
