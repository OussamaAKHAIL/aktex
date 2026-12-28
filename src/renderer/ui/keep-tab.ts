// AKTeX — keeps the Tab key inside the window in front, for every window with the class `overlay`.

const STOPS = 'a[href], button, input, select, textarea, [tabindex]';

export function keepTabInWindows(): void {
  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Tab' || event.ctrlKey || event.altKey) return;
    const front = Array.from(document.querySelectorAll<HTMLElement>('.overlay')).pop();
    const focused = document.activeElement;
    if (!front || !focused) return;
    const isInside = front.contains(focused);
    if (!isInside && focused !== document.body) return; // in a panel or box that the window opened

    const stops = Array.from(front.querySelectorAll<HTMLElement>(STOPS))
      .filter((element) => element.tabIndex >= 0 && !element.matches(':disabled') && element.checkVisibility());
    const [first, last] = [stops[0], stops[stops.length - 1]];
    const isBefore = !stops.includes(focused as HTMLElement) && (!isInside || focused.contains(first));
    const next = event.shiftKey ? (focused === first || isBefore ? last : null) : (focused === last || !isInside ? first : null);
    if (!next) return;
    event.preventDefault();
    next.focus();
  }, true); // before a window that keeps its keys to itself
}
