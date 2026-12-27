// AKTeX — code box generator, written for the listings package.
import { inBraces, textLatex, typedText } from '../editor/insertions';
import { sanitizeLabel } from './image-insert';
import { InsertTarget, captionFields, openInsertDialog } from './insert-dialog';

/**
 * Name in the menu → options for listings. It has no Arduino or JavaScript, so those
 * build on C++ and Java. A value with a ] needs braces, or it would end the list of options.
 */
const LANGUAGES: Record<string, string[]> = {
  'Plain text': [],
  Arduino: ['language=C++', `morekeywords={${[
    'setup', 'loop', 'pinMode', 'digitalWrite', 'digitalRead', 'analogRead', 'analogWrite', 'analogReference', 'tone', 'noTone', 'pulseIn', 'shiftIn', 'shiftOut',
    'delay', 'delayMicroseconds', 'millis', 'micros', 'map', 'constrain', 'random', 'randomSeed', 'attachInterrupt', 'detachInterrupt', 'digitalPinToInterrupt',
    'interrupts', 'noInterrupts', 'Serial', 'Wire', 'SPI', 'Servo', 'String', 'boolean', 'byte', 'word',
    'HIGH', 'LOW', 'INPUT', 'OUTPUT', 'INPUT_PULLUP', 'LED_BUILTIN', 'RISING', 'FALLING', 'CHANGE',
  ].join(',')}}`],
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

/** The colors of a code box, and the option that holds each. */
const COLORS: Record<string, string> = {
  plain: 'basicstyle', background: 'backgroundcolor', keywords: 'keywordstyle', comments: 'commentstyle', strings: 'stringstyle',
};

/** Black text is left to LaTeX, which also knows the color of the text around the box. */
const DEFAULT_TEXT = '#000000';

export function openCodeGenerator(target: InsertTarget): void {
  const color = (id: string, label: string, value: string): string =>
    `<div class="field color-field"><label for="code-${id}">${label}</label><input id="code-${id}" type="color" value="${value}" data-keep /></div>`;
  const dialog = openInsertDialog({
    ...target,
    id: 'code-generator',
    name: 'Code',
    isEmpty: () => !code.value.trim(),
    onInsert: (latex) => {
      kept.clear();
      keep.forEach((input) => kept.set(input.id, choice(input)));
      target.onInsert(latex);
    },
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
        ${color('plain', 'Text', DEFAULT_TEXT)}
        ${color('background', 'Background', '#f6f8fa')}
        ${color('keywords', 'Keywords', '#0550ae')}
        ${color('comments', 'Comments', '#3d7a3d')}
        ${color('strings', 'Strings', '#a31515')}
      </div>
      ${captionFields('lst:example')}`,
    build: () => {
      const typed = code.value.normalize('NFC');
      // Empty lines around pasted code go; in a box that is edited they were left on purpose.
      const text = target.original === undefined ? typed.replace(/^(?:[ \t]*\r?\n)+|\s+$/g, '') : typed;
      if (!text.trim()) return { error: 'Type or paste some code.' };
      if (text.includes('\\end{lstlisting}')) return { error: 'The code contains \\end{lstlisting}, which would end the box too early.' };
      const special = [...new Set(text.match(/[^\u0000-\u007f]/gu) ?? [])];
      const unknown = special.filter((char) => spelling(char) === null);
      if (unknown.length > 0) return { error: `LaTeX code boxes cannot show ${unknown.slice(0, 5).join(' ')}` };

      const on = (id: string): boolean => find<HTMLInputElement>(`#code-${id}`).checked;
      const hex = (id: string): string => find<HTMLInputElement>(`#code-${id}`).value;
      const paint = (id: string): string => `{\\color[HTML]{${hex(id).slice(1).toUpperCase()}}}`;
      const paintsText = on('colors') && hex('plain') !== DEFAULT_TEXT;
      const caption = captionInput.value.trim();
      const label = sanitizeLabel(labelInput.value);
      const options = [
        ...LANGUAGES[language.value],
        // In braces, because of the [HTML].
        paintsText ? `basicstyle={\\ttfamily\\small${paint('plain').slice(1, -1)}}` : 'basicstyle=\\ttfamily\\small',
        'columns=fullflexible',
        'keepspaces=true',
        'breaklines=true',
        'showstringspaces=false',
        'tabsize=4',
        // The numbers are outside the box, so light text must not make them light too.
        ...(on('numbers') ? ['numbers=left', `numberstyle=\\tiny${paintsText ? '\\normalcolor' : ''}`] : []),
        ...(on('frame') ? ['frame=single', ...(paintsText ? ['rulecolor=\\normalcolor'] : [])] : []),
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
  if (!dialog) return;
  const { find } = dialog;
  const language = find<HTMLSelectElement>('#code-language');
  const code = find<HTMLTextAreaElement>('#code-text');
  const captionInput = find<HTMLInputElement>('#insert-caption');
  const labelInput = find<HTMLInputElement>('#insert-label');
  const colors = find<HTMLInputElement>('#code-colors');
  const keep = document.querySelectorAll<HTMLInputElement | HTMLSelectElement>('#code-generator [data-keep]');
  const choice = (input: HTMLInputElement | HTMLSelectElement): string | boolean =>
    (input instanceof HTMLInputElement && input.type === 'checkbox' ? input.checked : input.value);
  if (target.original === undefined) keep.forEach((input) => {
    const value = kept.get(input.id);
    if (typeof value === 'boolean' && input instanceof HTMLInputElement) input.checked = value;
    else if (typeof value === 'string') input.value = value;
  });
  const showColors = (): void => {
    document.querySelectorAll<HTMLInputElement>('#code-generator input[type="color"]').forEach((input) => { input.disabled = !colors.checked; });
  };
  colors.addEventListener('change', showColors);
  dialog.showOriginal((original) => {
    const box = /^\\begin\{lstlisting\}\[\n([^]*?)\n\s*\]\n([^]*)\n[ \t]*\\end\{lstlisting\}$/.exec(original);
    if (!box) return false;
    const options = box[1].split('\n').map((line) => line.trim().replace(/,$/, ''));
    const value = (name: string): string => options.find((option) => option.startsWith(`${name}=`))?.slice(name.length + 1) ?? '';
    // Arduino has all options of C++ and more, so the longest list that fits is the right one.
    const fitting = Object.entries(LANGUAGES).filter(([, list]) => list.every((option) => options.includes(option)));
    language.value = fitting.sort(([, left], [, right]) => right.length - left.length)[0][0];
    code.value = box[2];
    find<HTMLInputElement>('#code-numbers').checked = value('numbers') !== '';
    find<HTMLInputElement>('#code-frame').checked = value('frame') !== '';
    colors.checked = value('backgroundcolor') !== '';
    for (const [id, option] of Object.entries(COLORS)) {
      const painted = /\[HTML\]\{([0-9A-F]{6})\}/.exec(value(option));
      if (painted) find<HTMLInputElement>(`#code-${id}`).value = `#${painted[1].toLowerCase()}`;
    }
    captionInput.value = typedText(inBraces(value('caption')) ?? '');
    labelInput.value = inBraces(value('label')) ?? '';
    return true;
  });
  showColors();
  code.focus();
}
