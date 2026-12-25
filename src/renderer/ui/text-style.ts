// AKTeX — styles and colors for the selected text.
import { addGroup, togglePanel } from './panel';

export interface TextStyle {
  /** Around text, such as \textbf. Null when only the switch exists. */
  command: string | null;
  /** Around part of a formula. Null when formulas do not have the style. */
  math: string | null;
  /** Inside {…}, for text with several paragraphs. Null when LaTeX has none. */
  whole: string | null;
}

const STYLES: Array<TextStyle & { name: string; css: string }> = [
  { name: 'Bold', css: 'font-weight:700', command: '\\textbf', math: '\\mathbf', whole: '\\bfseries ' },
  { name: 'Italic', css: 'font-style:italic', command: '\\textit', math: '\\mathit', whole: '\\itshape ' },
  { name: 'Underline', css: 'text-decoration:underline', command: '\\underline', math: '\\underline', whole: null },
  { name: 'Typewriter', css: 'font-family:var(--font-mono)', command: '\\texttt', math: '\\mathtt', whole: '\\ttfamily ' },
  { name: 'Small caps', css: 'font-variant:small-caps', command: '\\textsc', math: null, whole: '\\scshape ' },
];
const SIZES = ['footnotesize', 'small', 'large', 'Large', 'LARGE', 'huge'];

/** The colors xcolor always knows, as it draws them. */
const COLORS: Record<string, string> = {
  red: '#ff0000', orange: '#ff8000', yellow: '#ffff00', lime: '#bfff00', green: '#00ff00', teal: '#008080',
  cyan: '#00ffff', blue: '#0000ff', violet: '#800080', purple: '#bf0040', magenta: '#ff00ff', pink: '#ffbfbf',
  brown: '#bf8040', olive: '#808000', black: '#000000', darkgray: '#404040', gray: '#808080', lightgray: '#bfbfbf', white: '#ffffff',
};

/** `color` is `{red}` or `[HTML]{C8742A}`. */
const textColor = (color: string): TextStyle => ({ command: `\\textcolor${color}`, math: `\\textcolor${color}`, whole: `\\color${color}` });
const highlight = (color: string): TextStyle => ({ command: `\\colorbox${color}`, math: `\\colorbox${color}`, whole: null });

/** What to put around the text, or why LaTeX cannot do that. */
export function around({ command, math, whole }: TextStyle, text: string, inMath: boolean): { before: string; after: string } | string {
  // A comment at the end would hide the closing brace.
  const end = /(?<!\\)%[^\n]*$/.test(text) ? '\n}' : '}';
  if (inMath) {
    if (math === null) return 'LaTeX does not have that style in formulas.';
    // The box holds text, so the formula starts again inside it.
    return math.startsWith('\\colorbox') ? { before: `${math}{$`, after: `$${end}` } : { before: `${math}{`, after: end };
  }
  if (command && !/\n[ \t\r]*\n/.test(text)) return { before: `${command}{`, after: end };
  return whole === null ? 'LaTeX can only do that within one paragraph.' : { before: `{${whole}`, after: end };
}

export function toggleStylePanel(anchor: HTMLElement, onApply: (style: TextStyle) => void): void {
  togglePanel(anchor, { id: 'style-panel', title: 'Styles and colors', iconName: 'text-style', fill: (body) => {
    const add = (row: HTMLElement, name: string, style: TextStyle): HTMLButtonElement => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'snippet-btn';
      button.textContent = name;
      button.addEventListener('click', () => onApply(style));
      row.append(button);
      return button;
    };
    const styles = addGroup(body, 'Style');
    for (const { name, css, ...style } of STYLES) add(styles, name, style).style.cssText = css;
    const sizes = addGroup(body, 'Size');
    for (const size of SIZES) add(sizes, size, { command: null, math: null, whole: `\\${size} ` });

    for (const [title, make] of [['Text color', textColor], ['Highlight, for a few words', highlight]] as const) {
      const row = addGroup(body, title);
      for (const [name, css] of Object.entries(COLORS)) {
        const button = add(row, '', make(`{${name}}`));
        button.className = 'color-btn';
        button.style.background = css;
        button.title = name;
        button.setAttribute('aria-label', `${title}: ${name}`);
      }
      const custom = document.createElement('input');
      custom.type = 'color';
      custom.className = 'color-btn';
      custom.value = '#c8742a';
      custom.title = 'Another color…';
      custom.setAttribute('aria-label', `${title}: another color`);
      custom.addEventListener('change', () => onApply(make(`[HTML]{${custom.value.slice(1).toUpperCase()}}`)));
      row.append(custom);
    }
  } });
}
