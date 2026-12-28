// AKTeX — visual mode: titles, styled text, formulas, pictures, tables and plots look real while you write.
//
// It only changes how the text is drawn, with CodeMirror decorations. Nothing here may ever
// change the text itself: no `changes` in this file. A part shows its LaTeX as soon as the
// cursor or the selection touches it, so nothing is edited or deleted unseen.
import { EditorState, Extension, Prec, StateEffect, StateField } from '@codemirror/state';
import { Decoration, DecorationSet, EditorView, WidgetType, keymap } from '@codemirror/view';
import type { Range } from '@codemirror/state';
import { drawItems } from './visual-blocks';
import { BlockPart, MathPart, VisualPart, findVisualParts } from './visual-parts';

export interface VisualTools {
  /** HTML of a formula, or null when it cannot be shown. */
  drawMath: (latex: string, display: boolean) => string | null;
  /** Draws a plot of AKTeX on `paper`, or returns false when it is another one. */
  drawPlot: (latex: string, paper: HTMLElement) => boolean;
  /** Address of a picture for an <img>, and how many of its dots are one pixel. Fails when there is none to show. */
  loadPicture: (path: string, page: number) => Promise<{ address: string; density: number }>;
}

/** Draws the formulas again, after the commands that they can use changed. */
const redrawMath = StateEffect.define();
/** A block got its size. CodeMirror only measures the lines again when something in them changed. */
const measureBlocks = StateEffect.define();
/** While the mouse is held down nothing opens or closes, or the text would jump away under it. */
const pressMouse = StateEffect.define<boolean>();
/** In milliseconds. Until then the second click of a double click can come, on the same word. */
const DOUBLE_CLICK = 300;

/** What cannot be drawn shows its LaTeX. */
function showSource(element: HTMLElement, source: string): void {
  element.classList.add('cm-visual-source');
  element.textContent = source.trim();
}

class MathWidget extends WidgetType {
  constructor(private readonly part: MathPart, private readonly source: string, private readonly version: number, private readonly tools: VisualTools) { super(); }

  eq(other: MathWidget): boolean {
    return other.source === this.source && other.part.isBlock === this.part.isBlock && other.version === this.version;
  }

  toDOM(): HTMLElement {
    const element = document.createElement(this.part.isBlock ? 'div' : 'span');
    element.className = `cm-visual-drawn cm-visual-math${this.part.display ? ' display' : ''}`;
    const html = this.tools.drawMath(this.part.latex, this.part.display);
    if (html === null) showSource(element, this.source);
    else {
      element.innerHTML = html; // made by KaTeX, which escapes what it does not know
      element.setAttribute('role', 'img');
      element.setAttribute('aria-label', this.source.trim());
    }
    return element;
  }

  ignoreEvent(): boolean { return false; } // a click puts the cursor in it
}

class BlockWidget extends WidgetType {
  constructor(private readonly part: BlockPart, private readonly source: string, private readonly drawnFor: string, private readonly loaded: number, private readonly tools: VisualTools) { super(); }

  private get key(): string { return [this.source, this.part.isBlock, this.drawnFor].join('|'); }

  eq(other: BlockWidget): boolean { return other.key === this.key && other.loaded === this.loaded; }

  /** Keeps the drawing that is there when only another one got its size. */
  updateDOM(element: HTMLElement): boolean { return element.dataset.key === this.key; }

  get estimatedHeight(): number { return this.part.isBlock ? 200 : -1; }

  toDOM(view: EditorView): HTMLElement {
    const element = document.createElement(this.part.isBlock ? 'div' : 'span');
    element.className = 'cm-visual-drawn cm-visual-block';
    element.dataset.key = this.key;
    const measure = (): void => view.dispatch({ effects: measureBlocks.of(null) });
    const refuse = (): void => {
      showSource(element, this.source);
      measure();
    };
    drawItems(element, this.part.items, this.tools, measure, refuse);
    return element;
  }

  ignoreEvent(): boolean { return false; }
}

interface Visual {
  parts: VisualPart[];
  /** The parts that show their LaTeX. */
  open: Set<VisualPart>;
  shown: DecorationSet;
  isPressed: boolean;
  /** Counts the changes of commands, and the blocks that got their size. */
  version: number;
  loaded: number;
}

function touched(parts: VisualPart[], state: EditorState): Set<VisualPart> {
  return new Set(parts.filter((part) => state.selection.ranges.some(({ from, to }) => from <= part.to && to >= part.from)));
}

function draw(parts: VisualPart[], open: Set<VisualPart>, version: number, loaded: number, state: EditorState, folders: string, tools: VisualTools): DecorationSet {
  const ranges: Array<Range<Decoration>> = [];
  for (const part of parts) {
    const { from, to } = part;
    if (part.kind === 'text') {
      ranges.push(Decoration.mark({ class: `cm-visual-${part.look}` }).range(part.textFrom, part.textTo));
      if (!open.has(part)) ranges.push(Decoration.replace({}).range(from, part.textFrom), Decoration.replace({}).range(part.textTo, to));
    } else if (!open.has(part)) {
      const source = state.sliceDoc(from, to);
      const widget = part.kind === 'math' ? new MathWidget(part, source, version, tools) : new BlockWidget(part, source, `${folders}|${version}`, loaded, tools);
      ranges.push(Decoration.replace({ widget, block: part.isBlock }).range(from, to));
    }
  }
  return Decoration.set(ranges, true);
}

/** `folders` is where the document looks for pictures: others load them again. */
export function visualMode(folders: string, tools: VisualTools): Extension {
  const make = (state: EditorState, parts: VisualPart[], isPressed: boolean, version: number, loaded: number, open = touched(parts, state)): Visual =>
    ({ parts, open, isPressed, version, loaded, shown: draw(parts, open, version, loaded, state, folders, tools) });

  const field = StateField.define<Visual>({
    create: (state) => make(state, findVisualParts(state.doc.toString()), false, 0, 0),
    update: (old, transaction) => {
      let { isPressed, version, loaded } = old;
      for (const effect of transaction.effects) {
        if (effect.is(pressMouse)) isPressed = effect.value;
        if (effect.is(redrawMath)) version += 1;
        if (effect.is(measureBlocks)) loaded += 1;
      }
      const { state } = transaction;
      if (transaction.docChanged) return make(state, findVisualParts(state.doc.toString()), isPressed, version, loaded);
      const open = isPressed ? old.open : touched(old.parts, state);
      const isSame = open.size === old.open.size && [...open].every((part) => old.open.has(part));
      if (isSame && version === old.version && loaded === old.loaded) return isPressed === old.isPressed ? old : { ...old, isPressed };
      return make(state, old.parts, isPressed, version, loaded, open);
    },
    provide: (visual) => EditorView.decorations.from(visual, ({ shown }) => shown),
  });

  /**
   * For a key that would jump over a closed part, or delete a piece of it unseen: the cursor
   * stops at the part, which opens it. The next press does what the key always does.
   */
  const stopAtPart = (isForward: boolean, isDeleting: boolean) => (view: EditorView): boolean => {
    const { main } = view.state.selection;
    if (!main.empty) return false;
    const next = (isDeleting ? view.moveByGroup(main, isForward) : view.moveVertically(main, isForward)).head;
    const { parts, open } = view.state.field(field);
    const edges = parts
      // The arrows only jump over what has its own lines.
      .filter((part) => !open.has(part) && (isDeleting || (part.kind !== 'text' && part.isBlock)))
      .map((part) => (isForward ? part.from : part.to))
      .filter((edge) => (isForward ? edge > main.head && edge < next : edge < main.head && edge > next));
    if (edges.length === 0) return false;
    view.dispatch({ selection: { anchor: isForward ? Math.min(...edges) : Math.max(...edges) }, scrollIntoView: true, userEvent: 'select' });
    return true;
  };
  const keys = Prec.high(keymap.of([
    { key: 'ArrowDown', run: stopAtPart(true, false) },
    { key: 'ArrowUp', run: stopAtPart(false, false) },
    { key: 'Ctrl-Delete', run: stopAtPart(true, true) },
    { key: 'Ctrl-Backspace', run: stopAtPart(false, true) },
  ]));

  let forgetPress = (): void => undefined;
  const mouse = EditorView.domEventHandlers({
    mousedown: (_event, view) => {
      forgetPress();
      view.dispatch({ effects: pressMouse.of(true) });
      let timer = 0;
      const release = (): void => {
        forgetPress();
        view.dispatch({ effects: pressMouse.of(false) });
      };
      const onEnd = (event: Event): void => {
        if (event.type === 'blur' && event.target !== window) return; // only the focus moved inside AKTeX
        window.clearTimeout(timer);
        timer = window.setTimeout(release, DOUBLE_CLICK);
      };
      // At once, so that no key ever changes something hidden.
      const onKey = ({ key }: KeyboardEvent): void => { if (!['Shift', 'Control', 'Alt', 'Meta'].includes(key)) release(); };
      // Dragged text can take its place in the page along, so its `dragend` never comes.
      const ends = ['mouseup', 'drop', 'dragend', 'blur'];
      ends.forEach((name) => window.addEventListener(name, onEnd, true));
      window.addEventListener('keydown', onKey, true);
      forgetPress = () => {
        window.clearTimeout(timer);
        ends.forEach((name) => window.removeEventListener(name, onEnd, true));
        window.removeEventListener('keydown', onKey, true);
      };
      return false;
    },
  });
  return [field, keys, mouse, EditorView.editorAttributes.of({ class: 'cm-visual' })];
}

export function redrawFormulas(view: EditorView): void {
  view.dispatch({ effects: redrawMath.of(null) });
}
