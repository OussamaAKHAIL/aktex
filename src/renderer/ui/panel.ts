// AKTeX — a panel under a tool button that stays open between clicks.
import { icon } from './icons';

let open: { id: string; close: () => void } | null = null;

export function closePanel(): void {
  open?.close();
}

/** Opens the panel, or closes it when it is open. `fill` adds its content. */
export function togglePanel(
  anchor: HTMLElement,
  { id, title, iconName, fill }: { id: string; title: string; iconName: string; fill: (body: HTMLElement) => void },
): void {
  const wasOpen = open?.id === id;
  open?.close();
  if (wasOpen) return;

  const panel = document.createElement('div');
  panel.className = 'formula-popover tool-panel';
  panel.id = id;
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-label', title);
  panel.innerHTML = `
    <div class="formula-popover-head">
      ${icon(iconName, 14)}
      <span>${title}</span>
      <button class="dialog-close" type="button" aria-label="Close">${icon('close', 14)}</button>
    </div>`;
  const body = document.createElement('div');
  body.className = 'tool-panel-body';
  fill(body);
  panel.append(body);
  document.body.appendChild(panel);

  const button = anchor.getBoundingClientRect();
  const top = button.bottom + 8;
  panel.style.left = `${Math.max(10, Math.min(window.innerWidth - panel.offsetWidth - 10, button.left))}px`;
  panel.style.top = `${top}px`;
  panel.style.maxHeight = `${window.innerHeight - top - 12}px`;

  const close = (): void => {
    panel.remove();
    anchor.classList.remove('active');
    document.removeEventListener('mousedown', onMouseDown, true);
    document.removeEventListener('keydown', onKeyDown, true);
    open = null;
  };
  const onMouseDown = (event: MouseEvent): void => {
    const target = event.target as Node;
    if (!panel.contains(target) && !anchor.contains(target)) close();
  };
  const onKeyDown = (event: KeyboardEvent): void => {
    if (event.key === 'Escape') close();
  };
  open = { id, close };
  anchor.classList.add('active');
  document.addEventListener('mousedown', onMouseDown, true);
  document.addEventListener('keydown', onKeyDown, true);
  panel.querySelector('.dialog-close')?.addEventListener('click', close);
  body.querySelector('button')?.focus();
}

/** Adds a heading and a wrapping row, and returns the row. */
export function addGroup(body: HTMLElement, title: string): HTMLElement {
  const heading = document.createElement('h3');
  heading.textContent = title;
  const row = document.createElement('div');
  row.className = 'palette-grid';
  body.append(heading, row);
  return row;
}
