// AKTeX — the list of titles, from big to small.
import type { Heading } from '../editor/headings';
import { closePanel, togglePanel } from './panel';

const TITLES: Array<[name: string, command: string | null, pixels: number]> = [
  ['Chapter', 'chapter', 21],
  ['Section', 'section', 18],
  ['Subsection', 'subsection', 15.5],
  ['Subsubsection', 'subsubsection', 13.5],
  ['Small title in the text', 'paragraph', 12],
  ['Normal text', null, 12],
];
/** A section is not printed on a slide. */
const SLIDE_TITLES: typeof TITLES = [
  ['Title of the slide', 'frametitle', 18],
  ['Subtitle of the slide', 'framesubtitle', 13.5],
  ['Normal text', null, 12],
];

export function toggleTitlePanel(
  anchor: HTMLElement,
  { current, withChapters, isSlide, onChoose }: { current: Heading | null; withChapters: boolean; isSlide: boolean; onChoose: (command: string | null, isNumbered: boolean) => void },
): void {
  togglePanel(anchor, { id: 'title-panel', title: 'Make this line a title', iconName: 'heading', fill: (body) => {
    const row = document.createElement('div');
    row.className = 'check-row';
    row.innerHTML = '<label><input type="checkbox" id="title-plain" /> Without a number</label>';
    const withoutNumber = row.querySelector('input') as HTMLInputElement;
    withoutNumber.checked = current !== null && !current.isNumbered;

    for (const [name, command, pixels] of isSlide ? SLIDE_TITLES : TITLES) {
      if (command === 'chapter' && !withChapters && current?.command !== 'chapter') continue;
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'panel-choice';
      button.classList.toggle('current', command === (current?.command ?? null));
      button.style.fontSize = `${pixels}px`;
      button.style.fontWeight = command ? '700' : '400';
      button.textContent = name;
      if (command) {
        const code = document.createElement('code');
        code.textContent = `\\${command}`;
        button.append(code);
      }
      button.addEventListener('click', () => {
        closePanel();
        onChoose(command, isSlide || !withoutNumber.checked);
      });
      body.append(button);
    }
    if (!isSlide) body.append(row);
  } });
}
