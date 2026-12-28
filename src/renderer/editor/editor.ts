// AKTeX — CodeMirror 6 editor setup.

import { Compartment, EditorState, Extension, Transaction } from '@codemirror/state';
import {
  EditorView,
  keymap,
  lineNumbers,
  highlightActiveLine,
  drawSelection,
  dropCursor,
} from '@codemirror/view';
import {
  defaultKeymap,
  history,
  historyKeymap,
  redo as cmRedo,
  undo as cmUndo,
} from '@codemirror/commands';
import { autocompletion, completionKeymap } from '@codemirror/autocomplete';
import { language } from '@codemirror/language';
import { openSearchPanel, search, searchKeymap } from '@codemirror/search';
import { editHighlight } from './edit-highlight';
import { latexCompletions, latexExtension } from './latex-lang';

export interface EditorSelection {
  fromLine: number;
  fromCh: number;
  toLine: number;
  toCh: number;
  text: string;
  empty: boolean;
}

export interface Wrapping {
  before: string;
  after: string;
  cutBefore?: number;
  cutAfter?: number;
}

export interface EditorCallbacks {
  onChange?: (content: string) => void;
  onSelectionChange?: (selection: EditorSelection) => void;
  onCursorMove?: (line: number) => void;
  /** The pencil on what the cursor is in. */
  onEdit?: () => void;
}

let view: EditorView | null = null;
const undoHistory = new Compartment();
const fileMode = new Compartment();

export interface FileMode {
  isLatex: boolean;
  isReadOnly: boolean;
  /** The visual mode, or nothing. */
  visual: Extension;
}

function modeFor({ isLatex, isReadOnly, visual }: FileMode): Extension {
  return [isLatex ? latexExtension : [], EditorState.readOnly.of(isReadOnly), visual];
}

/** The look of the text, also in a comparison. */
export const editorTheme = EditorView.theme({
  '&': { backgroundColor: 'var(--bg-panel)', height: '100%', color: 'var(--text-primary)' },
  '.cm-gutters': {
    backgroundColor: 'var(--bg-panel)',
    color: 'var(--line-number)',
    border: 'none',
    paddingRight: '4px',
  },
  '.cm-activeLine': { backgroundColor: 'color-mix(in srgb, var(--accent) 8%, transparent)' },
  '.cm-activeLineGutter': { backgroundColor: 'color-mix(in srgb, var(--accent) 8%, transparent)' },
  '.cm-scroller': {
    fontFamily: "'JetBrains Mono', 'Cascadia Code', Consolas, monospace",
    overflow: 'auto',
  },
  '.cm-content': { caretColor: 'var(--accent-bright)', padding: '6px 0' },
  '.cm-line': { padding: '0 10px 0 6px' },
  '.cm-lineWrapping': { whiteSpace: 'pre-wrap', wordBreak: 'break-word', overflowWrap: 'anywhere' },
  '.cm-cursor': { borderLeftColor: 'var(--accent-bright)' },
  '.cm-selectionBackground': { backgroundColor: 'color-mix(in srgb, var(--accent) 25%, transparent) !important' },
  '&.cm-focused .cm-selectionBackground': { backgroundColor: 'color-mix(in srgb, var(--accent) 30%, transparent) !important' },
  '.cm-panels': { backgroundColor: 'var(--bg-panel)', color: 'var(--text-primary)', borderColor: 'var(--border)' },
  '.cm-panels.cm-panels-top': { borderBottom: '1px solid var(--border)' },
  '.cm-searchMatch': { backgroundColor: 'color-mix(in srgb, var(--accent) 30%, transparent)', outline: '1px solid color-mix(in srgb, var(--accent) 50%, transparent)' },
  '.cm-searchMatch.cm-searchMatch-selected': { backgroundColor: 'color-mix(in srgb, var(--accent-bright) 45%, transparent)' },
  '.cm-tooltip': {
    overflow: 'hidden',
    border: '1px solid var(--border-strong)',
    borderRadius: 'var(--radius)',
    backgroundColor: 'var(--bg-surface)',
    color: 'var(--text-primary)',
    boxShadow: '0 12px 32px color-mix(in srgb, var(--shade) 73.3%, transparent)',
  },
  '.cm-tooltip.cm-tooltip-autocomplete > ul': { padding: '4px', fontFamily: 'var(--font-mono)', fontSize: '12px' },
  '.cm-tooltip.cm-tooltip-autocomplete > ul > li': { padding: '3px 8px', borderRadius: '4px', lineHeight: '1.5' },
  '.cm-tooltip-autocomplete ul li[aria-selected]': { backgroundColor: 'color-mix(in srgb, var(--accent) 32%, transparent)', color: 'var(--text-primary)' },
  '.cm-completionMatchedText': { textDecoration: 'none', color: 'var(--accent-bright)' },
}, { dark: true });

export function initEditor(
  container: HTMLElement,
  initialContent: string = '',
  callbacks: EditorCallbacks = {},
): EditorView {
  const state = EditorState.create({
    doc: initialContent,
    extensions: [
      lineNumbers(),
      undoHistory.of(history()),
      highlightActiveLine(),
      EditorView.lineWrapping,
      drawSelection(),
      dropCursor(),
      search({ top: true }),
      // Without Ctrl+Enter, which adds an empty line there: in AKTeX it compiles.
      keymap.of([...defaultKeymap.filter(({ key }) => key !== 'Mod-Enter'), ...historyKeymap, ...completionKeymap, ...searchKeymap]),
      fileMode.of(modeFor({ isLatex: true, isReadOnly: false, visual: [] })),
      callbacks.onEdit ? editHighlight(callbacks.onEdit) : [],
      // Always loaded, because its timer can still run when another kind of file comes in front.
      autocompletion({ override: [(context) => (context.state.facet(language) ? latexCompletions(context) : null)], icons: false }),
      EditorState.tabSize.of(2),
      EditorView.updateListener.of((update) => {
        if (update.docChanged) callbacks.onChange?.(update.state.doc.toString());
        if (update.selectionSet || update.docChanged) {
          callbacks.onSelectionChange?.(readSelection(update.state));
          if (update.selectionSet) {
            callbacks.onCursorMove?.(update.state.doc.lineAt(update.state.selection.main.head).number);
          }
        }
      }),
      editorTheme,
    ],
  });

  view = new EditorView({ state, parent: container });
  // Debug hook used by the screenshot/smoke tooling; it is not part of the
  // application's public IPC surface.
  (window as Window & { __aktexEditorView?: EditorView }).__aktexEditorView = view;
  return view;
}

function readSelection(state: EditorState): EditorSelection {
  const selection = state.selection.main;
  const from = state.doc.lineAt(selection.from);
  const to = state.doc.lineAt(selection.to);
  return {
    fromLine: from.number,
    fromCh: selection.from - from.from,
    toLine: to.number,
    toCh: selection.to - to.from,
    text: state.sliceDoc(selection.from, selection.to),
    empty: selection.empty,
  };
}

export function getEditorContent(): string {
  return view?.state.doc.toString() ?? '';
}

export function setEditorContent(content: string, mode: FileMode): void {
  if (!view) return;
  // Undo must not bring another file's text into this one, so start it afresh.
  view.dispatch({
    changes: { from: 0, to: view.state.doc.length, insert: content },
    effects: [undoHistory.reconfigure([]), fileMode.reconfigure(modeFor(mode))],
  });
  view.dispatch({ effects: undoHistory.reconfigure(history()) });
}

/** For the visual mode, or a file that another program saved in another encoding. The text and undo history stay. */
export function setEditorMode(mode: FileMode): void {
  view?.dispatch({ effects: fileMode.reconfigure(modeFor(mode)) });
}

/** Another version of the same file. Undo brings the previous one back. */
export function replaceEditorContent(content: string): void {
  if (!view) return;
  const line = getCursorLine();
  view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: content } });
  scrollEditorToLine(line);
}

export function getEditorSelection(): EditorSelection {
  if (!view) return { fromLine: 1, fromCh: 0, toLine: 1, toCh: 0, text: '', empty: true };
  return readSelection(view.state);
}

export function getSelectedText(): string {
  return getEditorSelection().text;
}

export function getLineText(lineNumber: number): string {
  if (!view) return '';
  const total = view.state.doc.lines;
  const line = Math.max(1, Math.min(total, lineNumber));
  return view.state.doc.line(line).text;
}

export function getLineCount(): number {
  return view?.state.doc.lines ?? 0;
}

export function revealEditorRange(fromLine: number, fromCh: number, toLine: number, toCh: number): void {
  if (!view) return;
  const total = view.state.doc.lines;
  const startLine = view.state.doc.line(Math.max(1, Math.min(total, fromLine)));
  const endLine = view.state.doc.line(Math.max(1, Math.min(total, toLine)));
  const start = Math.max(0, Math.min(startLine.length, fromCh));
  const end = Math.max(0, Math.min(endLine.length, toCh));
  view.dispatch({
    selection: {
      anchor: startLine.from + start,
      head: endLine.from + end,
    },
    scrollIntoView: true,
  });
  view.focus();
}

export function revealEditorLine(line: number): void {
  if (!view) return;
  const total = view.state.doc.lines;
  const target = view.state.doc.line(Math.max(1, Math.min(total, line)));
  revealEditorRange(target.number, 0, target.number, target.length);
}

export function scrollEditorToLine(line: number): void {
  if (!view) return;
  const total = view.state.doc.lines;
  const pos = view.state.doc.line(Math.max(1, Math.min(total, line))).from;
  view.dispatch({ selection: { anchor: pos }, scrollIntoView: true });
}

export function getCursorLine(): number {
  if (!view) return 1;
  const pos = view.state.selection.main.head;
  return view.state.doc.lineAt(pos).number;
}

export function getCursorPosition(): { line: number; ch: number } {
  if (!view) return { line: 1, ch: 0 };
  const pos = view.state.selection.main.head;
  const line = view.state.doc.lineAt(pos);
  return { line: line.number, ch: pos - line.from };
}

export function getCursorOffset(): number {
  return view?.state.selection.main.head ?? 0;
}

export function getSelectionRange(): { from: number; to: number } {
  const { from, to } = view?.state.selection.main ?? { from: 0, to: 0 };
  return { from, to };
}

/** Offset of the character under the mouse, or null over empty space. */
export function getOffsetAtCoords(x: number, y: number): number | null {
  if (!view) return null;
  const nearest = view.posAtCoords({ x, y });
  if (nearest === null) return null;
  // posAtCoords snaps to the closest gap between two characters, even from the
  // blank area after a line, so check the characters on both sides of that gap.
  for (const offset of [nearest, nearest - 1]) {
    const box = offset >= 0 ? view.coordsForChar(offset) : null;
    if (!box) continue;
    const slack = Math.max(0, view.defaultLineHeight - (box.bottom - box.top)) / 2 + 1;
    if (x >= box.left && x <= box.right && y >= box.top - slack && y <= box.bottom + slack) return offset;
  }
  return null;
}

export function insertTextAtCursor(text: string): void {
  if (!view) return;
  const selection = view.state.selection.main;
  view.dispatch({
    changes: { from: selection.from, to: selection.to, insert: text },
    selection: { anchor: selection.from + text.length },
  });
  view.focus();
}

/** Replaces a part of the text and leaves the cursor at its end, or at `cursor`. */
export function replaceText(from: number, to: number, text: string, cursor = from + text.length): void {
  if (!view) return;
  view.dispatch({
    changes: { from, to, insert: text },
    selection: { anchor: cursor },
    scrollIntoView: true,
    userEvent: 'input.replace', // its own undo step
  });
  view.focus();
}

/** Changes the user did not type: the cursor stays, and undo skips them. */
export function changeQuietly(changes: Array<{ from: number; to?: number; insert: string }>): void {
  view?.dispatch({ changes, annotations: Transaction.addToHistory.of(false) });
}

export function insertBlockAtCursor(text: string): void {
  if (!view) return;
  const selection = view.state.selection.main;
  const line = view.state.doc.lineAt(selection.from);
  const atLineStart = selection.from === line.from;
  const before = atLineStart && line.number === 1 ? '' : '\n';
  const after = '\n';
  insertTextAtCursor(`${before}${text}${after}`);
}

/**
 * Puts LaTeX around the selection, or the cursor, and keeps the text selected so
 * another style can follow. Returns false when `wrap` refuses. Spaces and line ends
 * at the edges stay outside: a triple click selects the one that ends a paragraph.
 * `cutBefore` and `cutAfter` count the characters around it that are replaced.
 */
export function wrapSelection(wrap: (from: number, to: number) => Wrapping | null): boolean {
  if (!view) return false;
  const selection = view.state.selection.main;
  const text = view.state.sliceDoc(selection.from, selection.to);
  let from = selection.to - text.trimStart().length;
  const to = from + text.trim().length;
  // A double click on \alpha leaves its backslash out.
  if (/^[a-zA-Z]/.test(text) && /(?<!\\)(?:\\\\)*\\$/.test(view.state.sliceDoc(Math.max(0, from - 9), from))) from -= 1;
  const around = wrap(from, to);
  if (around) {
    const { before, after, cutBefore = 0, cutAfter = 0 } = around;
    const shift = before.length - cutBefore;
    view.dispatch({
      changes: [{ from: from - cutBefore, to: from, insert: before }, { from: to, to: to + cutAfter, insert: after }],
      selection: { anchor: from + shift, head: to + shift },
      userEvent: 'input.style', // each style is its own undo step, however quick the clicks
    });
  }
  view.focus();
  return around !== null;
}

export function replaceSelection(text: string): void {
  insertTextAtCursor(text);
}

export function deleteSelection(): void {
  if (!view) return;
  const selection = view.state.selection.main;
  if (selection.empty) return;
  view.dispatch({ changes: { from: selection.from, to: selection.to, insert: '' } });
  view.focus();
}

export function undo(): void {
  if (view) cmUndo(view);
}

export function redo(): void {
  if (view) cmRedo(view);
}

export function focusEditor(): void {
  view?.focus();
}

export function openFind(): void {
  if (!view) return;
  openSearchPanel(view);
}

/** Backwards-compatible name used by older callers. */
export function triggerFind(): void {
  openFind();
}
