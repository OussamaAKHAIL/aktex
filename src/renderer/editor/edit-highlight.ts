// AKTeX — colors the table, picture, list … that the cursor is in, with the pencil on it.
// Only decorations and one button over the text: the text itself never changes.
import { language } from '@codemirror/language';
import { Extension, Range, StateEffect } from '@codemirror/state';
import { Decoration, DecorationSet, EditorView, ViewPlugin, ViewUpdate } from '@codemirror/view';
import { icon } from '../ui/icons';
import { Editable, findEditable } from './editable';

/** Looking takes some time in a long file, so it waits until the cursor rests. */
const REST = 120;
/** Of the button. */
const SIZE = 24;

const NAMES: Record<Editable['kind'], string> = {
  table: 'table', plot: 'plot', code: 'code box', image: 'picture', list: 'list', link: 'link', formula: 'formula',
};

interface Place {
  kind: Editable['kind'];
  from: number;
  to: number;
  /** It has its lines for itself, so they are colored over their whole width. */
  isBlock: boolean;
}

const found = StateEffect.define<Place | null>();
const LINE = Decoration.line({ class: 'cm-edit-line' });
const TEXT = Decoration.mark({ class: 'cm-edit-text' });

/** Nothing for a file that is only to read, or that is not LaTeX. */
function look({ state }: EditorView): Place | null {
  if (state.readOnly || !state.facet(language)) return null;
  const { from, to, head } = state.selection.main;
  const editable = findEditable(state.doc.toString(), head);
  if (!editable || (from !== to && (from < editable.from || to > editable.to))) return null;
  const [first, last] = [state.doc.lineAt(editable.from), state.doc.lineAt(editable.to)];
  const isBlock = !state.sliceDoc(first.from, editable.from).trim() && !state.sliceDoc(editable.to, last.to).trim();
  return { kind: editable.kind, from: editable.from, to: editable.to, isBlock };
}

class Highlight {
  decorations: DecorationSet = Decoration.none;
  private place: Place | null = null;
  private timer: number | null = null;
  private readonly button = document.createElement('button');

  constructor(private readonly view: EditorView, onEdit: () => void) {
    this.button.type = 'button';
    this.button.className = 'cm-edit-button';
    this.button.hidden = true;
    this.button.tabIndex = -1; // the pencil above the text is there for the keyboard
    this.button.innerHTML = icon('edit', 13);
    this.button.addEventListener('mousedown', (event) => event.preventDefault()); // the cursor stays
    this.button.addEventListener('click', onEdit);
    view.dom.append(this.button);
    view.scrollDOM.addEventListener('scroll', this.move);
    this.wait();
  }

  update(update: ViewUpdate): void {
    let isNew = false;
    if (update.docChanged && this.place) {
      const [from, to] = [update.changes.mapPos(this.place.from, 1), update.changes.mapPos(this.place.to, -1)];
      this.place = from < to ? { ...this.place, from, to } : null;
      isNew = true;
    }
    for (const effect of update.transactions.flatMap((transaction) => transaction.effects)) {
      if (!effect.is(found)) continue;
      this.place = effect.value;
      isNew = true;
    }
    if (isNew || update.viewportChanged) this.decorations = this.draw();
    if (isNew || update.geometryChanged) this.move();
    if (update.docChanged || update.selectionSet || update.state.readOnly !== update.startState.readOnly || update.state.facet(language) !== update.startState.facet(language)) this.wait();
  }

  destroy(): void {
    if (this.timer !== null) window.clearTimeout(this.timer);
    this.view.scrollDOM.removeEventListener('scroll', this.move);
    this.button.remove();
  }

  private wait(): void {
    if (this.timer !== null) window.clearTimeout(this.timer);
    this.timer = window.setTimeout(() => {
      this.timer = null;
      const place = look(this.view);
      if (JSON.stringify(place) !== JSON.stringify(this.place)) this.view.dispatch({ effects: found.of(place) });
    }, REST);
  }

  /** Only what is on the screen: a code box can have thousands of lines. */
  private draw(): DecorationSet {
    const { place, view } = this;
    if (!place) return Decoration.none;
    if (!place.isBlock) return Decoration.set(TEXT.range(place.from, place.to));
    const lines: Array<Range<Decoration>> = [];
    for (const { from, to } of view.visibleRanges) {
      const end = Math.min(to, place.to);
      for (let at = Math.max(from, place.from); at <= end;) {
        const line = view.state.doc.lineAt(at);
        if (lines[lines.length - 1]?.from !== line.from) lines.push(LINE.range(line.from));
        at = line.to + 1;
      }
    }
    return Decoration.set(lines);
  }

  /** Puts the button at the top right of what is colored, as far as that is on the screen. */
  private readonly move = (): void => {
    this.view.requestMeasure({
      key: this,
      read: () => {
        const { place, view } = this;
        if (!place) return null;
        const area = view.scrollDOM.getBoundingClientRect();
        const own = view.dom.getBoundingClientRect();
        const right = area.left + view.scrollDOM.clientWidth - SIZE - 6;
        const inside = (x: number, y: number): { x: number; y: number } | null => (y >= area.top && y + SIZE <= area.bottom ? { x: x - own.left, y: y - own.top } : null);
        if (place.isBlock) {
          const [first, last] = [view.lineBlockAt(place.from), view.lineBlockAt(place.to)];
          const [top, bottom] = [view.documentTop + first.top, view.documentTop + last.bottom];
          const y = Math.max(top, area.top) + 2;
          return y + SIZE / 2 > bottom ? null : inside(right, y);
        }
        const end = view.coordsAtPos(place.to, -1);
        if (!end) return null;
        const y = end.top - SIZE + 2; // over the end of it, so it hides none of it
        return inside(Math.min(end.right, right), y < area.top ? end.bottom : y);
      },
      write: (at) => {
        this.button.hidden = at === null;
        if (!at || !this.place) return;
        this.button.style.transform = `translate(${Math.round(at.x)}px, ${Math.round(at.y)}px)`;
        this.button.title = `Change this ${NAMES[this.place.kind]}`;
        this.button.setAttribute('aria-label', this.button.title);
      },
    });
  };
}

export function editHighlight(onEdit: () => void): Extension {
  return ViewPlugin.define((view) => new Highlight(view, onEdit), { decorations: (highlight) => highlight.decorations });
}
