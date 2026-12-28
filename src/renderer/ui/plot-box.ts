// AKTeX — the small box that changes one part of a plot: its text, its color and its line style.
import { addGroup, closePanel, togglePanel } from './panel';
import { DASHES, Look, PLOT_COLORS } from './plot-preview';

export interface PlotPart {
  title: string;
  /** What to call the text. */
  label: string;
  text: string;
  placeholder: string;
  onText: (text: string) => void;
  /** Changed in place. */
  look: Look;
  hasLine: boolean;
  onLook: () => void;
  /** When the box closes with a key: the keyboard goes back to the part. */
  onLeave: () => void;
}

const ID = 'plot-box';
export const isPlotBoxOpen = (): boolean => document.getElementById(ID) !== null;

/** Opens the box next to `paper`, so the plot stays in sight. */
export function openPlotBox(paper: HTMLElement, part: PlotPart): void {
  const { look } = part;
  const addChoices = (body: HTMLElement, group: string, kind: 'color' | 'dash', values: Record<string, string>): void => {
    const row = addGroup(body, group);
    for (const value of [undefined, ...Object.keys(values)]) {
      const name = value ?? 'automatic';
      const button = document.createElement('button');
      button.type = 'button';
      button.className = value && kind === 'color' ? 'color-btn' : 'snippet-btn';
      if (value && kind === 'color') button.style.background = values[value];
      else button.textContent = name[0].toUpperCase() + name.slice(1);
      button.title = name;
      button.setAttribute('aria-label', `${group}: ${name}`);
      button.setAttribute('aria-pressed', String(look[kind] === value));
      button.addEventListener('click', () => {
        row.querySelector('[aria-pressed="true"]')?.setAttribute('aria-pressed', 'false');
        button.setAttribute('aria-pressed', 'true');
        look[kind] = value;
        part.onLook();
      });
      row.append(button);
    }
  };

  closePanel();
  togglePanel(paper, { id: ID, title: part.title, iconName: 'edit', fill: (body) => {
    body.innerHTML = '<div class="field"><label for="plot-box-text"></label><input id="plot-box-text" type="text" /></div>';
    addChoices(body, 'Color', 'color', PLOT_COLORS);
    if (part.hasLine) addChoices(body, 'Line', 'dash', DASHES);
    const text = body.querySelector('input') as HTMLInputElement;
    (body.querySelector('label') as HTMLElement).textContent = part.label;
    text.value = part.text;
    text.placeholder = part.placeholder;
    text.addEventListener('input', () => part.onText(text.value));
  } });
  const panel = document.getElementById(ID) as HTMLElement;
  panel.querySelector('.dialog-close')?.addEventListener('click', part.onLeave);
  panel.addEventListener('keydown', (event) => {
    const stops = panel.querySelectorAll('button, input');
    const isPastEnd = event.key === 'Tab' && event.target === stops[event.shiftKey ? 0 : stops.length - 1];
    if (event.key !== 'Escape' && !isPastEnd && !(event.key === 'Enter' && event.target === panel.querySelector('input'))) return;
    event.preventDefault(); // or this Enter would press the part again
    closePanel(); // Escape closed it already
    part.onLeave();
  });
  const { left, top } = paper.getBoundingClientRect();
  panel.style.left = `${Math.max(10, left - panel.offsetWidth - 8)}px`;
  panel.style.top = `${Math.max(10, top)}px`;
  panel.style.maxHeight = `${window.innerHeight - Math.max(10, top) - 12}px`;
  panel.querySelector('input')?.select();
}
