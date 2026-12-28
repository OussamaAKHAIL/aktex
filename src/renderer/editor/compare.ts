// AKTeX — shows two versions of a file in the editor pane, with the changed words marked.
// A paragraph of LaTeX is often one long line, so marking only lines would not help.
import { MergeView, unifiedMergeView } from '@codemirror/merge';
import { openSearchPanel, search, searchKeymap } from '@codemirror/search';
import { EditorState, Extension } from '@codemirror/state';
import { EditorView, keymap, lineNumbers } from '@codemirror/view';
import { icon } from '../ui/icons';
import { editorTheme } from './editor';
import { isLatexFile, latexExtension } from './latex-lang';

export interface Side {
  label: string;
  /** Null when the file was not there. */
  content: { text: string } | { error: string } | null;
}

export interface Comparison {
  file: string;
  old: Side;
  now: Side;
  buttons: Array<{ label: string; onClick: () => void }>;
  /** When it comes on the screen, and when it goes. */
  onToggle?: (isShown: boolean) => void;
}

const SIDE_BY_SIDE = 'aktex.compare.side-by-side';
const COLLAPSED = { margin: 3, minSize: 6 };
/** Exact, also in a long paragraph with many changes, as long as that takes no more than this many milliseconds. */
const DIFF = { scanLimit: 20_000, timeout: 400 };

const mark = (color: string, strength: number): string => `color-mix(in srgb, var(${color}) ${strength}%, transparent)`;
const [OLD, NOW] = ['--log-error', '--log-ok'];

/** The package has colors of its own, that do not follow the style of the app. */
const colors = EditorView.theme({
  '&.cm-merge-a .cm-changedLine, .cm-deletedChunk': { backgroundColor: mark(OLD, 9) },
  '&.cm-merge-b .cm-changedLine, .cm-inlineChangedLine': { backgroundColor: mark(NOW, 9) },
  '&.cm-merge-a .cm-changedText, .cm-deletedChunk .cm-deletedText, &.cm-merge-b .cm-deletedText': { background: mark(OLD, 34), borderRadius: '2px' },
  '&.cm-merge-b .cm-changedText': { background: mark(NOW, 34), borderRadius: '2px' },
  '&.cm-merge-b .cm-inlineChangedLine .cm-deletedText': { textDecoration: 'line-through' },
  '&.cm-merge-a .cm-changedLineGutter, .cm-deletedLineGutter': { background: `var(${OLD})` },
  '&.cm-merge-b .cm-changedLineGutter, .cm-inlineChangedLineGutter': { background: `var(${NOW})` },
  '.cm-collapsedLines': { padding: '5px 10px', background: 'var(--bg-surface)', color: 'var(--text-muted)', fontFamily: 'var(--font-ui)', fontSize: '11px' },
}, { dark: true });

/** The editor that the keys are for, and what takes everything off the page. */
let shown: { view: EditorView | null; destroy: () => void } | null = null;
let shownToggle: ((isShown: boolean) => void) | null = null;

function part(id: string): HTMLElement {
  const element = document.getElementById(id);
  if (!element) throw new Error(`AKTeX could not find #${id}.`);
  return element;
}

/** Returns whether there was one. */
export function hideComparison(): boolean {
  if (!shown) return false;
  shown.destroy();
  shown = null;
  part('comparison').replaceChildren();
  part('editor-pane').classList.remove('comparing');
  shownToggle?.(false);
  shownToggle = null;
  return true;
}

/** False when there is no text on the screen to look in. */
export function findInComparison(): boolean {
  if (!shown) return false;
  if (shown.view) openSearchPanel(shown.view);
  return true;
}

/** What to say in place of the texts, or null when there is something to see. */
function whyNoTexts({ old, now }: Comparison): string | null {
  for (const { content } of [old, now]) if (content && 'error' in content) return `AKTeX cannot compare this file: ${content.error.replace(/\.$/, '')}.`;
  if (!old.content && !now.content) return 'There is no file in either of these.';
  if (textOf(old) === textOf(now)) return old.content && now.content ? 'The text is the same. Only the line ends, or the way the file is saved, changed.' : 'The file is empty.';
  return null;
}

function textOf({ content }: Side): string {
  return content && 'text' in content ? content.text : '';
}

function drawTexts({ file, old, now }: Comparison, parent: HTMLElement): { view: EditorView; destroy: () => void } {
  const extensions: Extension = [
    lineNumbers(), EditorView.lineWrapping, EditorState.readOnly.of(true), search({ top: true }), keymap.of(searchKeymap),
    isLatexFile(file) ? latexExtension : [], editorTheme, colors,
  ];
  if (!old.content || !now.content) { // only one of them: nothing to mark
    const view = new EditorView({ parent, doc: textOf(old.content ? old : now), extensions });
    return { view, destroy: () => view.destroy() };
  }
  if (localStorage.getItem(SIDE_BY_SIDE) === 'on') {
    const both = new MergeView({ parent, a: { doc: textOf(old), extensions }, b: { doc: textOf(now), extensions }, collapseUnchanged: COLLAPSED, diffConfig: DIFF });
    return { view: both.b, destroy: () => both.destroy() };
  }
  const view = new EditorView({
    parent,
    doc: textOf(now),
    extensions: [extensions, unifiedMergeView({ original: textOf(old), mergeControls: false, allowInlineDiffs: true, collapseUnchanged: COLLAPSED, diffConfig: DIFF })],
  });
  return { view, destroy: () => view.destroy() };
}

/** Covers the editor until another file is opened, or it is closed. */
export function showComparison(comparison: Comparison): void {
  hideComparison();
  const { file, old, now, buttons } = comparison;
  const problem = whyNoTexts(comparison);

  const head = document.createElement('div');
  head.className = 'comparison-head';
  const add = (tag: 'strong' | 'span' | 'button', className: string, text: string): HTMLElement => {
    const element = document.createElement(tag);
    element.className = className;
    element.textContent = text;
    if (element instanceof HTMLButtonElement) element.type = 'button';
    head.append(element);
    return element;
  };
  add('strong', '', file.split('/').pop() ?? file).title = file;
  add('span', 'comparison-side old', old.content ? old.label : `${old.label}: no file`);
  add('span', 'comparison-side now', now.content ? now.label : `${now.label}: no file`);
  add('span', 'foot-spacer', '');
  if (old.content && now.content && !problem) {
    const isOn = localStorage.getItem(SIDE_BY_SIDE) === 'on';
    const toggle = add('button', `btn tertiary${isOn ? ' active' : ''}`, 'Side by side');
    toggle.setAttribute('aria-pressed', String(isOn));
    toggle.addEventListener('click', () => {
      localStorage.setItem(SIDE_BY_SIDE, isOn ? 'off' : 'on');
      showComparison(comparison);
    });
  }
  for (const { label, onClick } of buttons) add('button', 'btn secondary', label).addEventListener('click', onClick);
  const close = add('button', 'icon-btn', '');
  close.innerHTML = icon('close', 15);
  close.title = 'Close the comparison (Esc)';
  close.setAttribute('aria-label', 'Close the comparison');
  close.addEventListener('click', hideComparison);

  const body = document.createElement('div');
  body.className = 'comparison-body';
  part('comparison').replaceChildren(head, body);
  part('editor-pane').classList.add('comparing');
  shownToggle = comparison.onToggle ?? null;
  shownToggle?.(true);
  if (problem) {
    body.innerHTML = '<p class="hint"></p>';
    if (body.firstElementChild) body.firstElementChild.textContent = problem;
    shown = { view: null, destroy: () => undefined };
    close.focus();
    return;
  }
  shown = drawTexts(comparison, body);
  shown.view?.focus();
}
