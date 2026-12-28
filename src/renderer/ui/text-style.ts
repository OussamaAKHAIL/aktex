// AKTeX — bold, fonts, sizes and colors for the selected text.
import type { Wrapping } from '../editor/editor';
import { addGroup, togglePanel } from './panel';

export interface TextStyle {
  /** Around text, such as \textbf. Null when only the switch exists. */
  command: string | null;
  /** Around part of a formula. Null when formulas do not have the style. */
  math: string | null;
  /** Inside {…}, for text with several paragraphs. Null when LaTeX has none. */
  whole: string | null;
  /** The LaTeX right before text that has a style of this kind: a new one replaces it. */
  old: RegExp;
  /** Changes the space between lines too, which LaTeX sets at the end of a paragraph. */
  isSize?: true;
  /** Only takes the style of this kind away. */
  isNone?: true;
}

export const BOLD: TextStyle = { command: '\\textbf', math: '\\mathbf', whole: '\\bfseries ', old: /(?:\\(?:text|math)bf\{|\{\\bfseries )$/ };
export const ITALIC: TextStyle = { command: '\\textit', math: '\\mathit', whole: '\\itshape ', old: /(?:\\(?:text|math)it\{|\{\\itshape )$/ };
export const UNDERLINE: TextStyle = { command: '\\underline', math: '\\underline', whole: null, old: /\\underline\{$/ };
const SMALL_CAPS: TextStyle = { command: '\\textsc', math: null, whole: '\\scshape ', old: /(?:\\textsc\{|\{\\scshape )$/ };

/** Fonts that every LaTeX has, by their LaTeX name, and what shows them here. */
const FONTS: Array<[name: string, family: string, css: string]> = [
  ['Times', 'ptm', "'Times New Roman', serif"],
  ['Palatino', 'ppl', "'Palatino Linotype', serif"],
  ['Bookman', 'pbk', "'Bookman Old Style', serif"],
  ['Century Schoolbook', 'pnc', "'Century Schoolbook', Georgia, serif"],
  ['Charter', 'bch', "Charter, Cambria, serif"],
  ['Helvetica', 'phv', 'Helvetica, Arial, sans-serif'],
  ['Avant Garde', 'pag', "'Century Gothic', sans-serif"],
  ['Courier', 'pcr', "'Courier New', monospace"],
  ['Zapf Chancery', 'pzc', "'Monotype Corsiva', cursive"],
];
const OLD_FONT = /(?:\{\\fontfamily\{\w+\}\\selectfont |\\text(?:sf|tt)\{|\{\\(?:sf|tt)family )$/;

const SIZES: Array<[name: string, command: string, pixels: number]> = [
  ['Very small', 'footnotesize', 10], ['Small', 'small', 11], ['Large', 'large', 14],
  ['Larger', 'Large', 16], ['Very large', 'LARGE', 18], ['Huge', 'huge', 21],
];
const OLD_SIZE = /\{\\(?:tiny|scriptsize|footnotesize|small|normalsize|large|Large|LARGE|huge|Huge) $/;

/** The colors xcolor always knows, as it draws them. */
export const COLORS: Record<string, string> = {
  red: '#ff0000', orange: '#ff8000', yellow: '#ffff00', lime: '#bfff00', green: '#00ff00', teal: '#008080',
  cyan: '#00ffff', blue: '#0000ff', violet: '#800080', purple: '#bf0040', magenta: '#ff00ff', pink: '#ffbfbf',
  brown: '#bf8040', olive: '#808000', black: '#000000', darkgray: '#404040', gray: '#808080', lightgray: '#bfbfbf', white: '#ffffff',
};
const OLD_COLOR = /(?:\\textcolor(?:\[\w+\])?\{[^{}]*\}\{|\{\\color(?:\[\w+\])?\{[^{}]*\})$/;
const OLD_HIGHLIGHT = /\\colorbox(?:\[\w+\])?\{[^{}]*\}\{\$?$/;

/** `color` is `{red}` or `[HTML]{C8742A}`. */
const textColor = (color: string): TextStyle => ({ command: `\\textcolor${color}`, math: `\\textcolor${color}`, whole: `\\color${color}`, old: OLD_COLOR });
const highlight = (color: string): TextStyle => ({ command: `\\colorbox${color}`, math: `\\colorbox${color}`, whole: null, old: OLD_HIGHLIGHT });
const none = (old: RegExp): TextStyle => ({ command: null, math: null, whole: null, old, isNone: true });

/** At the end: a command that takes no argument, so braces after it are not its own. */
const SWITCH = /\\(?:selectfont|(?:rm|sf|tt|normal)family|(?:bf|md)series|(?:it|sc|sl|up)shape|tiny|scriptsize|footnotesize|small|normalsize|large|Large|LARGE|huge|Huge|item|noindent)\s+$/;

/** Whether `text` from `from` to `to` is one or more paragraphs from start to end. */
function isParagraph(text: string, from: number, to: number): boolean {
  return /(?:^|\n[ \t\r]*\n|\\(?:begin|end|label)\{[^{}\n]*\}[ \t\r]*\n|\\(?:chapter|part|(?:sub)*section)\*?(?:\[[^\]\n]*\])?\{[^\n]*\}[ \t\r]*\n)\s*$/.test(text.slice(0, from))
    && /^[ \t\r]*(?:$|\n[ \t\r]*(?:$|\n|\\(?:(?:begin|end)\{|(?:chapter|part|(?:sub)*section)[*[{])))/.test(text.slice(to));
}

/** What to put around the text, or why LaTeX cannot do that. */
function around({ command, math, whole }: TextStyle, text: string, inMath: boolean, endsParagraph: boolean): { before: string; after: string } | string {
  // A comment at the end would hide the closing brace.
  const end = `${/(?<!\\)%[^\n]*$/.test(text) ? '\n' : ''}${endsParagraph ? '\\par' : ''}}`;
  if (inMath) {
    if (math === null) return 'LaTeX does not have that style in formulas.';
    // The box holds text, so the formula starts again inside it.
    return math.startsWith('\\colorbox') ? { before: `${math}{$`, after: `$${end}` } : { before: `${math}{`, after: end };
  }
  if (command && !/\n[ \t\r]*\n/.test(text)) return { before: `${command}{`, after: end };
  return whole === null ? 'LaTeX can only do that within one paragraph.' : { before: `{${whole}`, after: end };
}

/**
 * What to put around `text` from `from` to `to`. A style of the same kind that is
 * already there goes: the same one is taken away, another one is replaced.
 * Returns why when LaTeX cannot do it.
 */
export function restyle(style: TextStyle, text: string, from: number, to: number, isInMath: (offset: number) => boolean): Wrapping | string {
  const selected = text.slice(from, to);
  let old = style.old.exec(text.slice(Math.max(0, from - 80), from))?.[0] ?? '';
  let before = text.slice(0, from - old.length);
  // These dollars are the user's own, unless the highlight is itself in a formula.
  const keptMath = old.endsWith('$') && !isInMath(before.length) ? '$' : '';
  const oldEnd = old.endsWith('$') ? '$}' : OLD_SIZE.test(old) && text.startsWith('\\par}', to) ? '\\par}' : '}';
  const isCut = old !== '' && text.startsWith(oldEnd, to) && !/(?<!\\)%[^\n]*$/.test(selected) && !/(?<!\\)(?:\\\\)*\\$/.test(before);
  if (!isCut) {
    if (style.isNone) return 'The selected text has none to remove. Select only the words, without the LaTeX around them.';
    old = '';
    before = text.slice(0, from);
  }

  const inMath = isInMath(from) && !(isCut && keptMath);
  const isWhole = isParagraph(text, before.length, to + (isCut ? oldEnd.length : 0));
  // Without a blank line after it, that \par is what ends the paragraph.
  const keepsPar = isCut && oldEnd === '\\par}' && !isWhole;
  const added = around(style, selected, inMath, style.isSize === true && (isWhole || keepsPar));
  const isSame = [`${style.command}{`, `${style.math}{`, `${style.math}{$`, `{${style.whole}`].includes(old);
  let result = { before: '', after: '' };
  if (!style.isNone && !(isCut && isSame)) {
    if (typeof added === 'string') return added;
    result = added;
  }
  if (keepsPar && result.after === '') result.after = `\\par${/^[a-zA-Z]/.test(text.slice(to + oldEnd.length)) ? ' ' : ''}`;
  const isPlain = result.before === '';
  if (isCut && keptMath) result = { before: `${result.before}$`, after: `$${result.after}` };

  // In \caption{\small …} the braces belong to \caption, so only the switch goes.
  if (isCut && old.startsWith('{') && /(?:\\[a-zA-Z]+\*?|[\]}^_])\s*$/.test(before) && !SWITCH.test(before)) {
    return { ...result, cutBefore: old.length - 1, cutAfter: 0 };
  }
  // Without braces x^\textcolor{red}{ab} would raise too little, and \noindent join the word.
  const needsGroup = (inMath && /[\^_]\s*$/.test(before)) || (isCut && isPlain && (
    /\\(?:[a-zA-Z]+\*?|\\)$/.test(before)
    || (/\\(?:[a-zA-Z]+\*?|\\)\s*$/.test(before) && /^[[*]/.test(selected))
    || (/\\[a-zA-Z]+$/.test(selected) && /^[a-zA-Z*[{]/.test(text.slice(to + oldEnd.length)))));
  if (needsGroup) result = { before: `{${result.before}`, after: `${result.after}}` };
  return isCut ? { ...result, cutBefore: old.length, cutAfter: oldEnd.length } : result;
}

type OnApply = (style: TextStyle) => void;

function addButton(row: HTMLElement, name: string, style: TextStyle, onApply: OnApply): HTMLButtonElement {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'snippet-btn';
  button.textContent = name;
  button.addEventListener('click', () => onApply(style));
  row.append(button);
  return button;
}

export function toggleFontPanel(anchor: HTMLElement, onApply: OnApply): void {
  togglePanel(anchor, { id: 'font-panel', title: 'Font of the selected text', iconName: 'text-style', fill: (body) => {
    const fonts = addGroup(body, 'Font');
    addButton(fonts, 'Same as the document', none(OLD_FONT), onApply);
    for (const [name, family, css] of FONTS) {
      addButton(fonts, name, { command: null, math: null, whole: `\\fontfamily{${family}}\\selectfont `, old: OLD_FONT }, onApply).style.fontFamily = css;
    }
    addButton(fonts, 'Sans serif', { command: '\\textsf', math: '\\mathsf', whole: '\\sffamily ', old: OLD_FONT }, onApply).style.fontFamily = 'sans-serif';
    addButton(fonts, 'Typewriter', { command: '\\texttt', math: '\\mathtt', whole: '\\ttfamily ', old: OLD_FONT }, onApply).style.fontFamily = 'var(--font-mono)';

    const sizes = addGroup(body, 'Size');
    addButton(sizes, 'Normal', none(OLD_SIZE), onApply);
    for (const [name, command, pixels] of SIZES) {
      const button = addButton(sizes, name, { command: null, math: null, whole: `\\${command} `, old: OLD_SIZE, isSize: true }, onApply);
      button.style.fontSize = `${pixels}px`;
      button.title = `\\${command}`;
    }
    addButton(addGroup(body, 'Letters'), 'Small caps', SMALL_CAPS, onApply).style.fontVariant = 'small-caps';
  } });
}

function toggleColors(
  anchor: HTMLElement,
  { id, title, iconName, make, clear, clearName }: { id: string; title: string; iconName: string; make: (color: string) => TextStyle; clear: TextStyle; clearName: string },
  onApply: OnApply,
): void {
  togglePanel(anchor, { id, title, iconName, fill: (body) => {
    const row = addGroup(body, 'For the selected text');
    for (const [name, css] of Object.entries(COLORS)) {
      const button = addButton(row, '', make(`{${name}}`), onApply);
      button.className = 'color-btn';
      button.style.background = css;
      button.title = name;
      button.setAttribute('aria-label', `${title}: ${name}`);
    }
    const others = addGroup(body, 'Another color');
    const custom = document.createElement('input');
    custom.type = 'color';
    custom.className = 'color-btn';
    custom.value = '#c8742a';
    custom.title = 'Choose any color';
    custom.setAttribute('aria-label', `${title}: another color`);
    custom.addEventListener('change', () => onApply(make(`[HTML]{${custom.value.slice(1).toUpperCase()}}`)));
    others.append(custom);
    addButton(others, clearName, clear, onApply).style.fontFamily = 'var(--font-ui)';
  } });
}

export function toggleColorPanel(anchor: HTMLElement, onApply: OnApply): void {
  toggleColors(anchor, { id: 'color-panel', title: 'Text color', iconName: 'text-color', make: textColor, clear: none(OLD_COLOR), clearName: 'No color' }, onApply);
}

export function toggleHighlightPanel(anchor: HTMLElement, onApply: OnApply): void {
  toggleColors(anchor, { id: 'highlight-panel', title: 'Highlight', iconName: 'highlight', make: highlight, clear: none(OLD_HIGHLIGHT), clearName: 'No highlight' }, onApply);
}
