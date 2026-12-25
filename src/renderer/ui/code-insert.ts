// AKTeX — code box generator, written for the listings package.
import { sanitizeLabel } from './image-insert';
import { captionFields, openInsertDialog } from './insert-dialog';
import { textLatex } from './table-insert';

/**
 * Name in the menu → options for listings. It has no JavaScript, so that builds on
 * Java. A value with a ] needs braces, or it would end the list of options.
 */
const LANGUAGES: Record<string, string[]> = {
  'Plain text': [],
  Bash: ['language=bash'],
  C: ['language=C'],
  'C++': ['language=C++'],
  'C#': ['language={[Sharp]C}'],
  Go: ['language=Go'],
  HTML: ['language=HTML'],
  Java: ['language=Java'],
  JavaScript: ['language=Java', 'morekeywords={async,await,const,export,from,function,in,let,of,typeof,undefined,var,yield}', 'morestring={[b]`}'],
  LaTeX: ['language={[LaTeX]TeX}'],
  Matlab: ['language=Matlab'],
  PHP: ['language=PHP'],
  Python: ['language=Python'],
  R: ['language=R'],
  Ruby: ['language=Ruby'],
  SQL: ['language=SQL'],
  Swift: ['language=Swift'],
  Verilog: ['language=Verilog'],
  VHDL: ['language=VHDL'],
  XML: ['language=XML'],
};

/** Combining mark → LaTeX accent command. */
const ACCENTS: Record<string, string> = {
  '\u0300': '`', '\u0301': "'", '\u0302': '^', '\u0303': '~', '\u0308': '"', '\u030a': 'r', '\u030c': 'v', '\u0327': 'c',
};
const OTHER: Record<string, string> = {
  œ: '\\oe', Œ: '\\OE', æ: '\\ae', Æ: '\\AE', ø: '\\o', Ø: '\\O', ß: '\\ss', '€': '\\texteuro', '’': "'", '‘': '`', '“': '``', '”': "''",
  '«': '$\\ll$', '»': '$\\gg$', '–': '--', '—': '---', '…': '\\ldots', '°': '$^\\circ$', '²': '$^2$', '³': '$^3$', µ: '$\\mu$', '×': '$\\times$',
  '·': '$\\cdot$', '→': '$\\to$', '←': '$\\leftarrow$', '≤': '$\\leq$', '≥': '$\\geq$', '≠': '$\\neq$', '\u00a0': '~',
};

/** listings stops at characters such as é, so each one used gets its LaTeX spelling. Null when there is none. */
function spelling(char: string): string | null {
  const [base, mark, ...more] = char.normalize('NFD');
  const accent = mark && more.length === 0 && /[a-z]/i.test(base) ? ACCENTS[mark] : undefined;
  return accent ? `\\${accent}{${base}}` : OTHER[char] ?? null;
}

/** The choices of the last code box, so the next one looks the same. */
const kept = new Map<string, string | boolean>();

export function openCodeGenerator(onInsert: (latex: string) => void): void {
  const color = (id: string, label: string, value: string): string =>
    `<div class="field color-field"><label for="code-${id}">${label}</label><input id="code-${id}" type="color" value="${value}" data-keep /></div>`;
  const find = openInsertDialog({
    id: 'code-generator',
    title: 'Insert Code',
    isEmpty: () => !code.value.trim(),
    onInsert,
    body: `
      <div class="field-row">
        <div class="field">
          <label for="code-language">Language</label>
          <select id="code-language" data-keep>${Object.keys(LANGUAGES).map((name) => `<option>${name}</option>`).join('')}</select>
        </div>
      </div>
      <div class="field">
        <label for="code-text">Code</label>
        <textarea class="formula-input" id="code-text" spellcheck="false"></textarea>
      </div>
      <div class="check-row" style="margin-top:12px">
        <label><input type="checkbox" id="code-numbers" checked data-keep /> Line numbers</label>
        <label><input type="checkbox" id="code-frame" checked data-keep /> Frame</label>
        <label><input type="checkbox" id="code-colors" checked data-keep /> Colors</label>
      </div>
      <div class="field-row">
        ${color('background', 'Background', '#f6f8fa')}
        ${color('keywords', 'Keywords', '#0550ae')}
        ${color('comments', 'Comments', '#3d7a3d')}
        ${color('strings', 'Strings', '#a31515')}
      </div>
      ${captionFields('lst:example')}`,
    build: () => {
      const text = code.value.normalize('NFC').replace(/^(?:[ \t]*\r?\n)+|\s+$/g, '');
      if (!text) return { error: 'Type or paste some code.' };
      if (text.includes('\\end{lstlisting}')) return { error: 'The code contains \\end{lstlisting}, which would end the box too early.' };
      const special = [...new Set(text.match(/[^\u0000-\u007f]/gu) ?? [])];
      const unknown = special.filter((char) => spelling(char) === null);
      if (unknown.length > 0) return { error: `LaTeX code boxes cannot show ${unknown.slice(0, 5).join(' ')}` };
      kept.clear();
      keep.forEach((input) => kept.set(input.id, input instanceof HTMLInputElement && input.type === 'checkbox' ? input.checked : input.value));

      const on = (id: string): boolean => kept.get(`code-${id}`) === true;
      const paint = (id: string): string => `{\\color[HTML]{${String(kept.get(`code-${id}`)).slice(1).toUpperCase()}}}`;
      const caption = captionInput.value.trim();
      const label = sanitizeLabel(labelInput.value);
      const options = [
        ...LANGUAGES[String(kept.get('code-language'))],
        'basicstyle=\\ttfamily\\small',
        'columns=fullflexible',
        'keepspaces=true',
        'breaklines=true',
        'showstringspaces=false',
        'tabsize=4',
        ...(on('numbers') ? ['numbers=left', 'numberstyle=\\tiny'] : []),
        ...(on('frame') ? ['frame=single'] : []),
        ...(on('colors') ? [
          `backgroundcolor=${paint('background')}`,
          `keywordstyle=${paint('keywords')}`,
          `commentstyle=${paint('comments')}`,
          `stringstyle=${paint('strings')}`,
        ] : []),
        ...(special.length > 0 ? [`literate=${special.map((char) => `{${char}}{{${spelling(char)}}}1`).join(' ')}`] : []),
        ...(caption ? [`caption={${textLatex(caption)}}`] : []),
        ...(label ? [`label={${label}}`] : []),
      ];
      return { latex: `\\begin{lstlisting}[\n${options.map((option) => `  ${option},`).join('\n')}\n]\n${text}\n\\end{lstlisting}` };
    },
  });
  if (!find) return;
  const code = find<HTMLTextAreaElement>('#code-text');
  const captionInput = find<HTMLInputElement>('#insert-caption');
  const labelInput = find<HTMLInputElement>('#insert-label');
  const colors = find<HTMLInputElement>('#code-colors');
  const keep = document.querySelectorAll<HTMLInputElement | HTMLSelectElement>('#code-generator [data-keep]');
  keep.forEach((input) => {
    const value = kept.get(input.id);
    if (typeof value === 'boolean' && input instanceof HTMLInputElement) input.checked = value;
    else if (typeof value === 'string') input.value = value;
  });
  const showColors = (): void => {
    document.querySelectorAll<HTMLInputElement>('#code-generator input[type="color"]').forEach((input) => { input.disabled = !colors.checked; });
  };
  colors.addEventListener('change', showColors);
  showColors();
  code.focus();
}
