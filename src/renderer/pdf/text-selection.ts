// AKTeX — drag-to-select for the PDF text layer.
//
// Every line of a pdf.js text layer is its own absolutely positioned box, so
// Chromium's drag selection jumps to the end of the page when the mouse leaves
// the text, and goes wrong when a drag starts beside or at the end of a line.
// A plain drag therefore selects up to the character closest to the mouse.
// Double-click, Shift+click and copying stay native.

/** Mouse movement in pixels that turns a click into a text selection. */
export const DRAG_THRESHOLD = 5;

/** Fastest scrolling, in pixels per frame, when a drag passes the pane's edge. */
const MAX_EDGE_SCROLL = 24;

interface Caret {
  node: Text;
  offset: number;
}

function distance(value: number, start: number, end: number): number {
  return Math.max(start - value, value - end, 0);
}

/** The match closest to the point: same height first, then nearest sideways. */
function closest(root: ParentNode, selector: string, x: number, y: number): Element | null {
  let best: Element | null = null;
  let bestX = Infinity;
  let bestY = Infinity;
  root.querySelectorAll(selector).forEach((element) => {
    const box = element.getBoundingClientRect();
    if (box.width === 0 || box.height === 0) return;
    const dx = distance(x, box.left, box.right);
    const dy = distance(y, box.top, box.bottom);
    if (dy > bestY || (dy === bestY && dx >= bestX)) return;
    best = element;
    bestX = dx;
    bestY = dy;
  });
  return best;
}

function caretAt(container: HTMLElement, x: number, y: number): Caret | null {
  const layer = closest(container, '.textLayer', x, y);
  const span = layer && closest(layer, 'span', x, y);
  const node = span?.firstChild;
  if (!(node instanceof Text)) return null;

  // Binary search for the first character whose middle is past the mouse.
  const rightToLeft = span?.getAttribute('dir') === 'rtl';
  const range = document.createRange();
  let low = 0;
  let high = node.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    range.setStart(node, middle);
    range.setEnd(node, middle + 1);
    const box = range.getBoundingClientRect();
    if ((x > (box.left + box.right) / 2) !== rightToLeft) low = middle + 1;
    else high = middle;
  }
  return { node, offset: low };
}

export function initTextSelection(container: HTMLElement): void {
  let anchor: Caret | null = null;
  let selecting = false;
  let start = { x: 0, y: 0 };
  let mouse = start;

  const extend = (): void => {
    const focus = anchor && caretAt(container, mouse.x, mouse.y);
    if (!anchor || !focus) return;
    document.getSelection()?.setBaseAndExtent(anchor.node, anchor.offset, focus.node, focus.offset);
  };
  const scrollAtEdge = (): void => {
    if (!selecting) return;
    const box = container.getBoundingClientRect();
    const past = Math.min(mouse.y - box.top, 0) + Math.max(mouse.y - box.bottom, 0);
    container.scrollTop += Math.max(-MAX_EDGE_SCROLL, Math.min(MAX_EDGE_SCROLL, past));
    requestAnimationFrame(scrollAtEdge);
  };
  const stop = (): void => {
    anchor = null;
    selecting = false;
  };

  container.addEventListener('mousedown', (event) => {
    stop();
    const onPage = event.target instanceof Element && event.target.closest('.textLayer');
    if (!onPage || event.button !== 0 || event.detail !== 1 || event.shiftKey) return;
    start = mouse = { x: event.clientX, y: event.clientY };
    anchor = caretAt(container, start.x, start.y);
    if (!anchor) return;
    // Stop Chromium's own selection and text dragging, then do the rest of what a
    // press does: drop the old selection and take the focus from the editor, so
    // Ctrl+C copies from the PDF.
    event.preventDefault();
    document.getSelection()?.removeAllRanges();
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
  });
  document.addEventListener('mousemove', (event) => {
    if (!anchor) return;
    if ((event.buttons & 1) === 0) { stop(); return; }
    mouse = { x: event.clientX, y: event.clientY };
    if (!selecting) {
      if (Math.hypot(mouse.x - start.x, mouse.y - start.y) <= DRAG_THRESHOLD) return;
      selecting = true;
      requestAnimationFrame(scrollAtEdge);
    }
    extend();
  });
  document.addEventListener('mouseup', stop);
  // Scrolling during a drag moves other text under a mouse that stays still.
  container.addEventListener('scroll', () => { if (selecting) extend(); }, { passive: true });
}
