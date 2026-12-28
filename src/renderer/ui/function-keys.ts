// AKTeX — buttons that write math in the functions of a plot: x², √, sin, cos, π, fractions and powers.
import { safeRender } from './formula';

/** What a button writes. `|` is where the cursor goes. */
interface Key {
  name: string;
  picture: string;
  /** Around the selected text, `chosen`. */
  around: (chosen: string) => string;
  /** At the cursor. `isAfter`: right after something it can work on, such as x or a “)”. */
  alone: (isAfter: boolean) => string;
  /** Works on what is before the cursor. */
  isSign?: boolean;
}

const call = (name: string, picture: string, word: string): Key => ({
  name, picture, around: (chosen) => `${word}(${chosen})|`, alone: (isAfter) => `${isAfter ? ' ' : ''}${word}(|)`,
});

/** With parentheses, unless it is one name or number. */
const whole = (text: string): string => (/^(?:[a-z]+|[\d.]+)$/i.test(text) ? text : `(${text})`);

const KEYS: Key[] = [
  { name: 'Square', isSign: true, picture: 'x^2', around: (chosen) => `${whole(chosen)}^2|`, alone: (isAfter) => `${isAfter ? '' : 'x'}^2|` },
  { name: 'Power', isSign: true, picture: 'x^n', around: (chosen) => `${whole(chosen)}^(|)`, alone: (isAfter) => `${isAfter ? '' : 'x'}^(|)` },
  call('Square root', '\\sqrt{x}', 'sqrt'),
  { name: 'Fraction', isSign: true, picture: '\\frac{a}{b}', around: (chosen) => `${whole(chosen)}/(|)`, alone: (isAfter) => (isAfter ? '/(|)' : '(|)/()') },
  call('Sine', '\\sin', 'sin'),
  call('Cosine', '\\cos', 'cos'),
  // The space keeps a letter typed next from joining it.
  { name: 'Pi', picture: '\\pi', around: () => 'pi |', alone: (isAfter) => `${isAfter ? ' ' : ''}pi |` },
];

/** Puts the buttons in `host`. They write in `text`; `isExample` says that it still holds the example, which they replace. */
export function createFunctionKeys(host: HTMLElement, text: HTMLTextAreaElement, isExample: () => boolean): void {
  host.replaceChildren(...KEYS.map((key) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'snippet-btn';
    button.title = key.name;
    button.setAttribute('aria-label', key.name);
    button.innerHTML = safeRender(key.picture);
    button.addEventListener('mousedown', (event) => event.preventDefault()); // the cursor stays in the text
    button.addEventListener('click', () => {
      let { selectionStart: from, selectionEnd: to } = text;
      let chosen = text.value.slice(from, to).trim();
      if (isExample()) [from, to, chosen] = [0, text.value.length, ''];
      else if (!chosen) from = to;
      else if (chosen.includes('\n')) [from, chosen] = [to, '']; // several lines are not one thing: write after them
      if (key.isSign && !chosen && /\bpi $/.test(text.value.slice(0, from))) from -= 1; // the π button writes a space
      // Without the spaces and line ends around it.
      if (chosen) [from, to] = [text.value.indexOf(chosen, from), text.value.indexOf(chosen, from) + chosen.length];
      const before = text.value.slice(0, from);
      let written = chosen ? key.around(chosen) : key.alone(/[\w).]$/.test(before));
      if (chosen && key.isSign && /[\^/]\s*$/.test(before)) written = `(${written})`; // e^x becomes e^(x/2), not e^x/2
      text.focus();
      text.setSelectionRange(from, to);
      // The only way to write that Ctrl+Z can take back. It gives an input event.
      document.execCommand('insertText', false, written.replace('|', ''));
      const cursor = from + written.indexOf('|');
      text.setSelectionRange(cursor, cursor);
    });
    return button;
  }));
}
